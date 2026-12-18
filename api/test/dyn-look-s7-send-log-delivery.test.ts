// S7-2 (F7): every server send writes one connection-log row and delivery stays exactly as before.
// Drives the real eventsHandler and runDeliveryRetries on node:sqlite with every migration (same harness as
// dyn-l11-events / dyn-l11-retry), with a fake fetch.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { postDynAlert } from "../src/admin/leadgen/dynamic/slack";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import { runDeliveryRetries } from "../src/public/leadgen/dynamic/l11/server/retry";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
const quoteId = 41;
const minute = 60_000;

function web(name: string, host: string, headers: NonNullable<Connector["web"]>["headers"] = []): Connector {
  return { id: crypto.randomUUID(), name, kind: "web", web: { method: "POST", url: `https://${host}/events`, body: "json", headers } };
}

function picked(name: string, ref: string): CellField {
  return { name, source: { template: "{{v:pick}}", spans: { pick: { var: ref } } } };
}

function cellOf(connector: Connector, event: string, fields: CellField[] = []): Cell {
  return { key: event.toLowerCase() + "-cell", connector_id: connector.id, event, rules: {}, fields };
}

const ok = web("Accepts", "ok.example");
const bad = web("Refuses", "bad.example");
const busy = web("Busy", "busy.example");
const hang = web("Hangs", "hang.example");
const nokey = web("No key", "key.example", [{ name: "Authorization", vault: "missing_key" }]);
const privateFields = [picked("email", "answer:email"), picked("phone", "answer:phone"), picked("why", "answer:why")];
const cells = {
  ok: cellOf(ok, "OkEvent"), bad: cellOf(bad, "BadEvent", privateFields), busy: cellOf(busy, "BusyEvent"),
  hang: cellOf(hang, "HangEvent"), nokey: cellOf(nokey, "KeyEvent"),
};
const planted = { email: "planted.s7@example.com", phone: "+15550009876", answer: "planted-answer-s7" };
const oauthBody = JSON.stringify({ error: {
  code: 100, type: "OAuthException",
  message: `Invalid parameter ${planted.email} ${planted.phone} ${planted.answer}`, fbtrace_id: planted.answer,
} });

function area(connectors: Connector[], plan: Cell[]): ConnectorsArea {
  return { v: 1, connectors, plan: [{ moment: "purchase", cells: plan }] };
}

type LogRow = { quote_id: number; connector_id: string; moment: string; event: string; outcome: string;
  http_status: number | null; reason: string | null; attempt: number; test: number };

describe.skipIf(!hasSqlite)("S7 connection log: server sends", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let quote: string;
  let pending: Promise<unknown>[];
  let dbs: SqliteDb[] = [];
  const fetchPartner = vi.fn<typeof fetch>();

  async function open(publicId = mintPublicId("quote")) {
    sqlite = createDb();
    dbs.push(sqlite);
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-s7-send-log", SLACK_BOT_TOKEN: "fixture-bot",
      SLACK_ALERT_CHANNEL: "fixture-channel" };
    quote = publicId;
    await bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Send log', 'quote_funnel', '[]')`).bind(quoteId, quote).run();
  }

  function save(json: ConnectorsArea | string, settingsArea: "connectors" | "flow" = "connectors") {
    return bindings.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
      ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`)
      .bind(quoteId, settingsArea, typeof json === "string" ? json : JSON.stringify(json)).run();
  }

  function partners(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const host = new URL(String(input)).hostname;
    if (host === "slack.com") return Promise.resolve(new Response('{"ok":true}'));
    if (host === "bad.example") return Promise.resolve(new Response(oauthBody, { status: 400 }));
    if (host === "busy.example") return Promise.resolve(new Response("busy", { status: 503 }));
    if (host === "hang.example") {
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    return Promise.resolve(new Response(null, { status: 200 }));
  }

  beforeEach(async () => {
    // A fixed clock (S1-11 date scan, X23): every Date.now() below reads the same instant on every run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    await open();
    pending = [];
    fetchPartner.mockReset().mockImplementation(partners);
    vi.stubGlobal("fetch", fetchPartner);
    // The send's 8 s timeout fires at once so a hanging partner times out within the test.
    const realTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) =>
      realTimeout(fn, ms === 8_000 ? 1 : ms)) as typeof setTimeout);
  });

  afterEach(async () => {
    try { await Promise.all(pending); }
    finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      for (const db of dbs) db.close();
      dbs = [];
    }
  });

  function visit(keys: string[], eventId = "evt-s7-delivery"): Record<string, unknown> {
    return {
      envelope: { moment: "purchase", event_id: eventId, quote_id: quote, variant_id: "fv-fixture",
        visitor_id: "lgv-s7-visitor", ts: Date.UTC(2026, 11, 17, 9), props: {} } satisfies Omit<DynEventEnvelope, "test">,
      cells: keys, values: { "answer:email": planted.email, "answer:phone": planted.phone, "answer:why": planted.answer },
      page: { url: "https://quote.example/buy", referrer: "https://quote.example/" },
    };
  }

  async function submit(body: Record<string, unknown>, headers: Record<string, string> = {}) {
    const res = await router.request("/lg/dyn/events", { method: "POST", body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers } },
    bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
    const status = res.status;
    const json = await res.json();
    await Promise.allSettled(pending);
    pending = [];
    return { status, json };
  }

  function logRows(): LogRow[] {
    return sqlite.prepare(`SELECT quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test
      FROM leadgen_dyn_send_log ORDER BY id`).all() as LogRow[];
  }

  const rowFor = (connector: Connector) => logRows().filter(row => row.connector_id === connector.id);

  async function testToken() {
    const secret = await testVisitSecret(bindings);
    if (!secret) throw new Error("Fixture needs a test signing key");
    return mintTestToken(secret, quoteId, { test: true }, Math.floor(Date.now() / 1000));
  }

  function retries(when: number, fetchImpl: typeof fetch, alert = vi.fn<typeof postDynAlert>(async () => true)) {
    return runDeliveryRetries(bindings, new Date(when), { fetchImpl, alert });
  }

  it("stores no private value", async () => {
    await save(area([bad], [cells.bad]));
    const body = visit([cells.bad.key]);
    expect((await submit(body)).json).toEqual({ accepted: 1 });
    const sent = fetchPartner.mock.calls.filter(([url]) => new URL(String(url)).hostname === "bad.example");
    expect(String(sent[0]![1]?.body)).toContain(planted.email);
    const all = sqlite.prepare("SELECT * FROM leadgen_dyn_send_log").all() as Array<Record<string, unknown>>;
    expect(all).toHaveLength(1);
    for (const row of all) {
      for (const value of Object.values(row)) {
        for (const secret of [...Object.values(planted), "evt-s7-delivery", "lgv-s7-visitor"]) {
          expect(String(value)).not.toContain(secret);
        }
      }
    }
    expect(all[0]).toMatchObject({ outcome: "refused", http_status: 400, reason: "HTTP 400 · 100 · OAuthException",
      event: "BadEvent", moment: "purchase", attempt: 1, test: 0 });
  });

  it("delivery is unchanged", async () => {
    const publicId = mintPublicId("quote");
    const settings = area([ok, bad, busy], [cells.ok, cells.bad, cells.busy]);
    async function scenario(breakLog: boolean) {
      await open(publicId);
      fetchPartner.mockClear();
      if (breakLog) sqlite.prepare("DROP TABLE leadgen_dyn_send_log").run();
      await save(settings);
      const response = await submit(visit([cells.ok.key, cells.bad.key, cells.busy.key]));
      const eventCalls = fetchPartner.mock.calls.map(([url, init]) => ({
        url: String(url), method: init?.method, headers: Object.fromEntries(new Headers(init?.headers)), body: init?.body,
      }));
      if (breakLog) sqlite.prepare("DROP TABLE leadgen_dyn_quote_settings").run();
      const retryFetch = vi.fn<typeof fetch>(async () => new Response(oauthBody, { status: 400 }));
      const alert = vi.fn<typeof postDynAlert>(async () => true);
      const counts = await retries(Date.now() + 2 * minute, retryFetch, alert);
      const retryRows = sqlite.prepare("SELECT * FROM leadgen_dyn_event_retries ORDER BY req_key").all()
        .map(row => { const { id, created_at, next_at, ...rest } = row as Record<string, unknown>; return rest; });
      const logged = breakLog ? 0 : logRows().length;
      return { response, eventCalls, retryCalls: retryFetch.mock.calls.map(([url, init]) => [String(url), init?.method, init?.body]),
        // The alert's first-failure time is the wall clock of each run; everything else must match.
        alerts: alert.mock.calls.map(([, text, context]) => [text, { ...context, first_failed_at: undefined }]), counts, retryRows, logged };
    }
    const working = await scenario(false);
    const broken = await scenario(true);
    expect(working.logged).toBe(4);
    expect(working.eventCalls.filter(call => call.url.includes("slack.com"))).toHaveLength(1);
    expect(working.retryRows).toHaveLength(1);
    const { logged: _w, ...left } = working;
    const { logged: _b, ...right } = broken;
    expect(right).toEqual(left);
  });

  it("every outcome is labelled", async () => {
    const all = [ok, bad, busy, hang, nokey];
    await save(area(all, Object.values(cells)));
    expect((await submit(visit(Object.values(cells).map(cell => cell.key)))).json).toEqual({ accepted: 5 });
    const pick = ({ outcome, http_status, reason, attempt, event, test }: LogRow) => ({ outcome, http_status, reason, attempt, event, test });
    expect(rowFor(ok).map(pick)).toEqual([{ outcome: "accepted", http_status: 200, reason: "HTTP 200", attempt: 1, event: "OkEvent", test: 0 }]);
    expect(rowFor(bad).map(pick)).toEqual([{ outcome: "refused", http_status: 400, reason: "HTTP 400 · 100 · OAuthException", attempt: 1, event: "BadEvent", test: 0 }]);
    expect(rowFor(busy).map(pick)).toEqual([{ outcome: "retrying", http_status: 503, reason: "HTTP 503", attempt: 1, event: "BusyEvent", test: 0 }]);
    expect(rowFor(hang).map(pick)).toEqual([{ outcome: "retrying", http_status: null, reason: "timed out", attempt: 1, event: "HangEvent", test: 0 }]);
    expect(rowFor(nokey).map(pick)).toEqual([{ outcome: "not_sent", http_status: null, reason: "missing key", attempt: 1, event: "KeyEvent", test: 0 }]);
    expect(logRows()).toHaveLength(5);

    // Retries: busy now answers 200, hang now answers 503 (still pending), then 400 (dead).
    const first = vi.fn<typeof fetch>(async input => new URL(String(input)).hostname === "busy.example"
      ? new Response(null, { status: 200 }) : new Response("still busy", { status: 503 }));
    expect(await retries(Date.now() + 2 * minute, first)).toEqual({ sent: 1, failed: 1, dead: 0 });
    expect(rowFor(busy).map(pick).at(-1)).toEqual({ outcome: "accepted", http_status: 200, reason: "HTTP 200", attempt: 2, event: "BusyEvent", test: 0 });
    expect(rowFor(hang).map(pick).at(-1)).toEqual({ outcome: "retrying", http_status: 503, reason: "HTTP 503", attempt: 2, event: "HangEvent", test: 0 });
    const second = vi.fn<typeof fetch>(async () => new Response(oauthBody, { status: 400 }));
    expect(await retries(Date.now() + 10 * minute, second)).toEqual({ sent: 0, failed: 1, dead: 1 });
    expect(rowFor(hang).map(pick).at(-1)).toEqual({ outcome: "refused", http_status: 400, reason: "HTTP 400 · 100 · OAuthException", attempt: 3, event: "HangEvent", test: 0 });

    // A retry that runs out of attempts is refused; a broken stored request is not sent; an unknown cell has no event name.
    expect((await submit(visit([cells.busy.key], "evt-s7-second"))).json).toEqual({ accepted: 1 });
    expect((await submit(visit([cells.busy.key], "evt-s7-third"))).json).toEqual({ accepted: 1 });
    expect((await submit(visit([cells.busy.key], "evt-s7-fourth"))).json).toEqual({ accepted: 1 });
    sqlite.prepare("UPDATE leadgen_dyn_event_retries SET attempts = 5 WHERE event_id = 'evt-s7-second'").run();
    sqlite.prepare("UPDATE leadgen_dyn_event_retries SET request_json = '{broken' WHERE event_id = 'evt-s7-third'").run();
    sqlite.prepare("UPDATE leadgen_dyn_event_retries SET req_key = 'evt-s7-fourth:' || connector_id || ':ghost-cell' WHERE event_id = 'evt-s7-fourth'").run();
    const before = logRows().length;
    const busyAgain = vi.fn<typeof fetch>(async () => new Response("busy", { status: 503 }));
    expect(await retries(Date.now() + 2 * minute, busyAgain)).toEqual({ sent: 0, failed: 3, dead: 1 });
    const added = logRows().slice(before).map(pick);
    expect(added).toHaveLength(3);
    expect(added).toContainEqual({ outcome: "refused", http_status: 503, reason: "HTTP 503", attempt: 6, event: "BusyEvent", test: 0 });
    expect(added).toContainEqual({ outcome: "not_sent", http_status: null, reason: "invalid stored request", attempt: 2, event: "BusyEvent", test: 0 });
    expect(added).toContainEqual({ outcome: "retrying", http_status: 503, reason: "HTTP 503", attempt: 2, event: "", test: 0 });
  });

  it("every outcome is labelled: could not build, and the test label follows the envelope", async () => {
    await save(area([ok], [cells.ok]));
    const real = crypto.getRandomValues.bind(crypto);
    const spy = vi.spyOn(crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint32Array && array.length === 4) throw new Error("build broke");
      return real(array as never) as T;
    });
    expect((await submit(visit([cells.ok.key], "evt-s7-build"))).json).toEqual({ accepted: 1 });
    spy.mockRestore();
    expect(rowFor(ok).at(-1)).toMatchObject({ outcome: "not_sent", http_status: null, reason: "could not build", event: "OkEvent", test: 0 });

    expect((await submit(visit([cells.ok.key], "evt-s7-token"), { "x-lg-test": await testToken() })).json).toEqual({ accepted: 1 });
    expect(rowFor(ok).at(-1)).toMatchObject({ outcome: "accepted", test: 1 });
    expect(logRows()).toHaveLength(2);
    await open();
    await save(area([bad], [cells.bad]));
    await save('{"test_all":true}', "flow");
    expect((await submit(visit([cells.bad.key], "evt-s7-all"))).json).toEqual({ accepted: 1 });
    expect(logRows().map(({ outcome, test }) => ({ outcome, test }))).toEqual([{ outcome: "refused", test: 1 }]);
  });
});
