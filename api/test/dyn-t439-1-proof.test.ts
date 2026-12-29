// The server half of T77, using the L11 events fixture and both Facebook destinations.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import type { EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
const quoteId = 41;
const pixels = ["123456", "987654"];
const amplitude: Connector = {
  id: crypto.randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude", web: PRESETS.amplitude.defaults,
};
const facebook: Connector = {
  id: crypto.randomUUID(), name: "Facebook", kind: "facebook", preset: "facebook_server",
  facebook: { browser: true, server: true, api_version: "v20.0", pixel_ids: pixels },
};
const loops: Connector = {
  id: crypto.randomUUID(), name: "Loops", kind: "web", preset: "loops", web: PRESETS.loops.defaults,
};
const fbHost = "graph.facebook.com";
const capiKey = "fixture-capi-access-key", testCode = "fixture-fb-test-code";

function picked(name: string, ref: string, group?: CellField["group"]): CellField {
  return { name, group, source: { template: "{{v:pick}}", spans: { pick: { var: ref } } } };
}

function cell(key: string, connector: Connector, rules: Cell["rules"] = {}, fields: CellField[] = []): Cell {
  return { key, connector_id: connector.id, event: key, rules, fields };
}

function area(connectors: Connector[], cells: Cell[], moment: DynEventEnvelope["moment"] = "purchase"): ConnectorsArea {
  return { v: 1, connectors, plan: [{ moment, cells }] };
}

const ampCell = cell("analytics", amplitude, {}, [picked("amount", "calc:price")]);
const fbCell = cell("conversion", facebook);

interface Payload {
  envelope: Omit<DynEventEnvelope, "test"> & { test?: boolean };
  cells: string[];
  values: Record<string, unknown>;
  formatContexts?: EventContext["formatContexts"];
  fb_fired?: string[];
  page: { url: string; referrer: string };
  test_token?: string;
}

describe("piece 6", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let quote: string;
  let pending: Promise<unknown>[];
  const fetchPartner = vi.fn<typeof fetch>();

  function addQuote(id: number, publicId: string) {
    return bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Event delivery', 'quote_funnel', '[]')`).bind(id, publicId).run();
  }

  function save(settings: ConnectorsArea | string, settingsArea: "connectors" | "flow" = "connectors") {
    return bindings.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
      ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`)
      .bind(quoteId, settingsArea, typeof settings === "string" ? settings : JSON.stringify(settings)).run();
  }

  beforeEach(async () => {
    sqlite = createDb();
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-events-signing-key" };
    quote = mintPublicId("quote");
    await addQuote(quoteId, quote);
    for (const [connector, name, value] of [
      [amplitude, "api_key", "fixture-amplitude-key"], [facebook, "capi_token", capiKey],
      [facebook, "test_event_code", testCode], [loops, "api_key", "fixture-loops-key"],
    ] as const) {
      await vaultPut(bindings.DB, bindings, { kind: "connector", id: connector.id }, name, value);
    }
    pending = [];
    fetchPartner.mockReset().mockImplementation(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchPartner);
  });

  afterEach(async () => {
    try { await Promise.all(pending); }
    finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    }
  });

  function visit(cells = [ampCell.key, fbCell.key]): Payload {
    return {
      envelope: { moment: "purchase", event_id: crypto.randomUUID(), quote_id: quote, variant_id: mintPublicId("funnel_variant"),
        visitor_id: "lgv-fixture", ts: Date.now(), props: {} },
      cells, values: { "calc:price": 37 }, page: { url: "https://quote.example/buy", referrer: "https://quote.example/" },
    };
  }

  function raw(body: string, headers: Record<string, string> = {}) {
    return router.request("/lg/dyn/events", { method: "POST", body, headers: { "content-type": "application/json", ...headers } },
      bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
  }

  function receipts(host: string) {
    return fetchPartner.mock.calls.map(([input, init]) => ({
      url: new URL(String(input)), body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    })).filter(call => call.url.hostname === host);
  }

  it("T439.1-5 S0:PAYPRO-PURCHASE-PROOF", async () => {
    await save(area([facebook], [{ ...fbCell, event: "Purchase", fields: [
      picked("value", "ready:m_amount", "custom"), picked("currency", "ready:m_currency", "custom"),
    ] }]));
    for (const [provider, kind, id] of [["paypro", "plan", "91356"], ["stripe", "addon", "pi_unverified"]] as const) {
      fetchPartner.mockClear();
      const body = visit([fbCell.key]);
      body.envelope.event_id = id;
      body.envelope.props = { transaction_id: id, provider, kind, purchase_kind: kind, amount: 24.99, currency: "USD" };
      body.values = { "ready:m_amount": 24.99, "ready:m_currency": "USD" };
      const response = await raw(JSON.stringify(body));
      await Promise.all(pending);
      const sent = receipts(fbHost).length;
      expect.soft(response.status, "Submit " + provider + " receipt, expected acknowledgement or a request to retry proof").toBeLessThan(500);
      expect.soft(sent, "Submit unverified " + provider + " " + kind + ", saw " + sent + " Facebook posts, expected none until paid").toBe(0);
    }
  });
});

describe("piece 8", () => {
  it("T439.2-9 P07:R7-312 ORIGIN_FORBIDDEN uses its own editable message", async () => {
    const { paymentErrorKey, paymentText } = await import("../src/public/leadgen/dynamic/l10/shared/texts");
    const key = paymentErrorKey("ORIGIN_FORBIDDEN", "prepare_failed");
    expect(key, "Refuse payment origin, saw " + key + ", expected its own editable message").not.toBe("prepare_failed");
    expect(paymentText({ [key]: "No se puede pagar aquí." })(key)).toBe("No se puede pagar aquí.");
  });
  for (const width of [390, 1280]) {
    it(`T439.4-15 S0:RETURN-FRAME-BLANK ${width}`, async () => {
      const postMessage = vi.fn();
      const origin = "https://quote.example";
      vi.stubGlobal("window", { innerWidth: width, history: { state: null, replaceState: vi.fn() }, location: { href: origin + "/start?lg_pp_return=1&outcome=declined", origin },
        get sessionStorage() { throw new Error("Storage blocked"); }, parent: { postMessage } });
      try {
        const path = "../src/public/leadgen/dynamic/l10/client/paypro";
        const { consumePayProReturn }: { consumePayProReturn(quote: string): unknown } = await import(path);
        const result = consumePayProReturn("lgq_checkout");
        expect(postMessage, "Return declined with storage blocked, saw " + result + " and " + postMessage.mock.calls.length + " messages, expected decline in parent")
          .toHaveBeenCalledWith(expect.objectContaining({ type: "returned", outcome: "declined" }), origin);
      } finally { vi.unstubAllGlobals(); }
    });
  }
});
