import { recordFailure, pruneDelivery } from "../src/public/leadgen/dynamic/l11/server/outbox";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultGet, vaultPut, type VaultOwner } from "../src/leadgen/dyn-vault";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const prefix = "/api/admin/leadgen/dyn";
describe("piece 1", () => {
const owner: VaultOwner = { kind: "product_offer", id: "shared-id" };
const name = "partner_key";
const ownerPath = `${prefix}/vault/${owner.kind}/${owner.id}`;
const dedicatedKey = "test-dedicated-encryption-key";

let sqlite: SqliteDb;
let noKeys: Env;
let signing: Env & { LEADGEN_CONFIG_SIGNING_KEY: string };
let db: D1Database;

beforeEach(() => {
  sqlite = createDb("0084");
  noKeys = sqliteEnv(sqlite);
  signing = { ...noKeys, LEADGEN_CONFIG_SIGNING_KEY: "test-config-signing-key" };
  db = signing.DB;
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

function put(path: string, input: unknown, bindings: Env = signing) {
  return admin.request(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: input }),
  }, bindings);
}

  it("T451.1-2 P01:R8-101 seed explains the attempt ID fallback", () => {
    const comments = readFileSync(new URL("../test-ui/dyn-l11-seed.ts", import.meta.url), "utf8")
      .split("\n").filter(line => line.trimStart().startsWith("//")).join(" ");
    expect(comments, "Read L11 seed → expected the fallback for browsers without randomUUID").toMatch(/getRandomValues/i);
    expect(comments).not.toMatch(/(?:needs?|requires?) a secure context/i);
  });
  it("T451.1-3 P07:R7-254 retired option and slot", () => {
    const tab = readFileSync(new URL("../src/admin/leadgen/dynamic/l11/tab.ts", import.meta.url), "utf8");
    expect(tab.match(/data-l11-test-link|testLinkHtml/g) ?? [], "Render Connections → expected no slot or unused option").toEqual([]);
  });
  it("T451.1-4 P09:R7-263 Save and reopen a PayPro PEM alongside an old key", async () => {
    expect((await put(ownerPath + "/old_key", "previous")).status).toBe(204);
    const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const bindings = { ...signing, LEADGEN_OFFER_TOKEN_KEY: dedicatedKey };
    const path = ownerPath + "/" + name;
    const saved = await put(path, pem, bindings);
    expect(saved.status, "Save 2048-bit PEM → expected 204").toBe(204);
    expect((await put(path, pem, bindings)).status).toBe(204);
    expect((await put(path, "", bindings)).ok).toBe(false);
    expect(await vaultGet(db, bindings, owner, name) === pem, "Reopen → expected the complete PEM").toBe(true);
    expect(await vaultGet(db, bindings, owner, "old_key")).toBe("previous");
    await expect((await admin.request(ownerPath, {}, bindings)).text().then(s => s.includes("PRIVATE KEY"))).resolves.toBe(false);
  });
});
import type { BuiltRequest } from "../src/public/leadgen/dynamic/l11/server/build";
const minute = 60_000;
const day = 24 * 60 * minute;
const now = Date.UTC(2026, 11, 7, 10);
const deliveryOwner = { connectorId: "connector-1" };
const plainRequest: BuiltRequest = {
  method: "POST",
  url: "https://partner.example/events",
  headers: { "content-type": "application/json" },
  body: '{"event":"test"}',
  contentType: "application/json",
  key: "request-1",
};

function failure(key: string, request: BuiltRequest = { ...plainRequest, key }) {
  return {
    quoteId: 41,
    ...deliveryOwner,
    connectorName: "Partner events",
    moment: "quote_completed" as const,
    eventId: "event-1",
    reqKey: key,
    request,
    status: 503,
    error: "503 Service Unavailable",
    test: true,
  };
}

describe("piece 2", () => {
  let sqlite: SqliteDb;
  let bindings: Env;
  let db: D1Database;

  beforeEach(() => {
    sqlite = createDb("0092");
    bindings = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "test-outbox-vault-encryption" };
    db = bindings.DB;
  });

  afterEach(() => sqlite.close());
  it("T451.4-14 S0:RETRY-KEEPS-BROWSER prune pending and dead delivery data seven days after Pay", async () => {
    const privateBody = JSON.stringify({ ip: "192.0.2.145", ua: "TestAgent451", cookie: "_fbp=browser451" });
    for (const key of ["pending", "dead", "recent"]) {
      await recordFailure(db, { ...failure(key, { ...plainRequest, key, body: privateBody }), moment: "purchase", test: false },
        key === "recent" ? now - minute : now - 7 * day);
    }
    await db.prepare("UPDATE leadgen_dyn_event_retries SET status='dead' WHERE req_key='dead'").run();
    const retained = async () => (await db.prepare("SELECT req_key FROM leadgen_dyn_event_retries WHERE request_json LIKE '%browser451%' ORDER BY req_key").all()).results.map(r => r.req_key);
    expect(await retained()).toEqual(["dead", "pending", "recent"]);
    await pruneDelivery(db, now);
    expect(await retained(), "Prune after Pay → expected only the recent retry to keep browser data").toEqual(["recent"]);
  });
});
import { Hono } from "hono";
import { mintPublicId } from "../src/leadgen/ids";
import { loadConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import type { EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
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
const partner: Connector = {
  id: crypto.randomUUID(), name: "Other partner", kind: "web",
  web: { method: "POST", url: "https://custom.example/events", body: "json", headers: [] },
};
const ampHost = "api2.amplitude.com", fbHost = "graph.facebook.com", loopsHost = "app.loops.so";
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
const testPartners = area([amplitude, facebook], [ampCell, { ...fbCell, rules: { only_if_browser_fired: true } }]);

interface Payload {
  envelope: Omit<DynEventEnvelope, "test"> & { test?: boolean };
  cells: string[];
  values: Record<string, unknown>;
  formatContexts?: EventContext["formatContexts"];
  fb_fired?: string[];
  page: { url: string; referrer: string };
  test_token?: string;
}

describe("piece 3", () => {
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
    sqlite = createDb("0092");
    bindings = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-events-signing-key" };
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

  async function submit(body: Payload, headers?: Record<string, string>) {
    const res = await raw(JSON.stringify(body), headers);
    expect(res.status).toBe(202);
    await Promise.all(pending);
    return res.json();
  }

  async function token(id = quoteId, test = true) {
    const secret = await testVisitSecret(bindings);
    if (!secret) throw new Error("Fixture needs a test signing key");
    return mintTestToken(secret, id, { test, forceOffer: test ? undefined : "forced-offer" }, Math.floor(Date.now() / 1000));
  }
const google: Connector = { id: crypto.randomUUID(), kind: "web", name: "Google", preset: "ga4_server",
  web: { ...PRESETS.ga4_server.defaults, url: "https://collector.example/g/collect" } };
  it("T451.4-15 P09:R6B-26 signed test visit marks Google Analytics server events", async () => {
    const target = cell("signup", google);
    await save(area([google], [target]));
    for (const test of [false, true]) {
      expect(await submit(visit([target.key]), test ? { "x-lg-test": await token() } : {})).toEqual({ accepted: 1 });
    }
    // The GA4 transport is /g/collect. Its event parameters travel in the URL.
    const sent = fetchPartner.mock.calls.map(([url]) => new URL(String(url))).filter(u => u.hostname === "collector.example");
    expect(sent).toHaveLength(2);
    const debug = sent.map(({ searchParams: q }) => q.get("_dbg") ?? q.get("ep.debug_mode") ?? q.get("debug_mode"));
    expect(debug[0], "Ordinary GA4 send → expected no debug marker").toBeNull();
    expect(["1", "true"], "Signed test GA4 send → expected a debug marker").toContain(debug[1]);
  });
});

import { startT40, cell as planRow, post, value, type Obj } from "./helpers/dyn-t40-kit";
describe("piece 4", () => {
  let t: Awaited<ReturnType<typeof startT40>>;
  beforeEach(async () => { t = await startT40(); });
  afterEach(async () => { await t?.close(); });
  const write = (path: string, body: unknown, extra = {}) => t.ask("/api/admin/leadgen" + path, {
    method: "PUT", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(body),
  });

  it("T451.2-6 S0:VALUE-DELETED-WHILE-USED Delete names the dependent event and preserves its value", async () => {
    const q = await t.funnel({ password: false });
    const path = "/dyn/l1/variables?quote_id=" + q.id;
    const empty = { v: 1, timers: [], samples: {}, calcs: [] };
    const calc = { id: "c1", label: "Pace", tree: { op: "div", args: [{ num: 10 }, { num: 5 }] } };
    const loaded = await t.ask("/api/admin/leadgen" + path, { method: "GET" });
    const first = await write(path, { ...empty, calcs: [calc] }, { "X-L1-Revision": loaded.headers.get("X-L1-Revision") });
    expect(first.status, await first.text()).toBe(200);
    t.put(q, [post], [planRow("email_given", "JoinNewsletter", [value("speed", "calc:c1")])]);
    const headers = { "X-L1-Removed-Variables": "calc:c1", "X-L1-Revision": first.headers.get("X-L1-Revision")! };
    const res = await write(path, empty, headers);
    const message = await res.text();
    expect.soft(res.status, "Delete Pace → expected a conflict").toBe(409);
    expect.soft(message, "Delete Pace → expected the event name").toMatch(/JoinNewsletter/);
    expect((await t.send("GET", path)).settings.calcs).toContainEqual(calc);
    t.put(q, [post], []);
    expect((await write(path, empty, headers)).status).toBe(200);
  });

  it("T451.2-7 S0:HIDDEN-NAME-IN-REPORTS list keeps the public question with the hidden field's name", async () => {
    const q = await t.funnel({ lists: true });
    const row = t.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(q.screens.Details) as Obj;
    expect(row.content_json).toContain('"nickname"');
    t.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(
      row.content_json.replace(/"question_key":"nick"/g, '"question_key":"stored_pin"'), q.screens.Details);
    const path = "/dyn/l1/variables?quote_id=" + q.id;
    const data = await t.send("GET", path);
    const refs = (await t.send("GET", path + "&answer_refs=1")).groups[0].items;
    const labels = refs.filter((r: Obj) => r.id === "answer:stored_pin").map((r: Obj) => r.questionId);
    expect.soft(labels, "Load Answers → expected Nickname alone").toEqual(["q_nick"]);
    expect.soft(data.answers.map((a: Obj) => a.id)).toContain("answer:stored_pin");
    expect.soft(data.rule_fields.map((a: Obj) => a.internal_field)).toContain("nickname");
    expect.soft(data.answers.filter((a: Obj) => !a.readOnly).map((a: Obj) => a.id)).toContain("answer:stored_pin");
    expect.soft(data.answers.filter((a: Obj) => !a.readOnly).map((a: Obj) => a.id)).not.toContain("answer:lock");
  });

  it("T451.2-10 S0:FUNNEL-SOURCE-CAPITALS Save refuses every case of the reserved field", async () => {
    const q = await t.funnel({ password: false });
    const path = "/dyn/l11/quotes/" + q.id + "/connectors";
    const body = (name: string) => ({ v: 1, connectors: [post], plan: [planRow("email_given", "join",
      [{ name, source: { const: "custom" } }])] });
    const good = await write(path, body("my_funnel_source"));
    expect(good.status, await good.text()).toBe(200);
    for (const field of ["Funnel_Source", "FUNNEL_SOURCE", "fUnNeL_sOuRcE", "funnel_source"]) {
      const res = await write(path, body(field));
      expect.soft(res.status, "Save " + field + " → expected a field error").toBe(400);
      expect.soft(await res.text()).toMatch(/funnel_source|reserved/i);
    }
    expect(JSON.stringify(await t.stored(q))).toContain("my_funnel_source");
  });
});
import { beforeAll, afterAll } from "vitest";
import { runInNewContext } from "node:vm";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, env } from "./helpers/x06-a2-sqlite";
type Node = { type: string; question_id: string; props?: Record<string, any>; children?: Node[]; [key: string]: unknown };
type Row = { id: number | string; public_id: string; section_name: string; content_json: string };
describe("piece 7", () => {
let db: SqliteDb;
beforeAll(() => {
  ensureDynamicRegistered();
  db = createDb();
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });
  const sectionId = "lgs_00000000000000000000000125";
  const entry = "part-scratch";
  const savedAs = entry + "/action/saved-as";
  const name = "gift_revealed";
  let bindings: ReturnType<typeof env>;
  function scratchCard(): Node {
    const sections = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8")) as Row[];
    const row = sections.find(r => Number(r.id) === 125)!;
    let found: Node | undefined;
    (function walk(nodes: Node[]) {
      for (const node of nodes) { if (node.props?.dyn?.scratch) found = node; if (node.children) walk(node.children); }
    })((JSON.parse(row.content_json) as { components: Node[] }).components);
    // The stored card has no Saved as; this one records its reveal as gift_revealed.
    found!.props!.dyn.scratch.saved_as = name;
    return found!;
  }
  beforeAll(() => {
    addSite(db, "test", "Test", "finance");
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (125, ?, 'WF P2 scratch_gift', 'quote_funnel', 'finance', 'Scratch to get your gift!', ?)`)
      .run(sectionId, JSON.stringify({ components: [scratchCard()] }));
    for (const sql of [
      `INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
        VALUES (1, 'lgq_00000000000000000000000001', 'Walk-fit', 'quote_funnel', '["finance"]', 'active')`,
      "INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, 'lgf_00000000000000000000000001', 1, 'Main', 'active')",
      "INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, 'lgn_00000000000000000000000001', 1)",
      "INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (1, 'p', 1, 0)",
      "INSERT INTO leadgen_funnel_variant_sections (quote_id, page_id, section_id, position) VALUES (1, 1, 125, 0)",
      "INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('test', 1, 1)",
    ]) db.prepare(sql).run();
    const rule = db.prepare(`INSERT INTO leadgen_quote_routing_rules (public_id, quote_id, rule_name, conditions_json, conditions_hash, feed_name)
      VALUES (?, 1, ?, ?, ?, 'gifts')`);
    rule.run("lgqr_00000000000000000000000001", "Gift winners", JSON.stringify({ groups: [{ field: name, op: "eq", value: true }] }), "h1");
    rule.run("lgqr_00000000000000000000000002", "Other answer", JSON.stringify({ groups: [{ field: "plan", op: "eq", value: "family" }] }), "h2");
    bindings = env(db);
  });

  it.each([390, 1280])("T451.2-5 S0:VARIABLES-LOAD-AND-ROW Scratch card Unlock shows only Gift winners %i", async width => {
    const response = await admin.request("/admin/leadgen/sections/" + sectionId + "/edit?inspector=2", {}, bindings);
    expect(response.status).toBe(200);
    const document = miniDocument(await response.text());
    const script = document.querySelectorAll("script").at(-1)!.textContent;
    const start = script.indexOf("  var dataEl =");
    const end = script.indexOf("  var componentSeeds =", start);
    expect(start).toBeGreaterThanOrEqual(0);
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    const own = [["  function typeMeta(", "  // --- §6.1.3 undo/redo"], ["  function findBoundNode(", "  // The FIRST (top-most) unbound node"],
      ["  function walkTree(", "  function findRefIn("]].map(([from, to]) => {
      const at = script.indexOf(from!), stop = script.indexOf(to!, at);
      expect(at, from).toBeGreaterThanOrEqual(0);
      expect(stop, to).toBeGreaterThan(at);
      return script.slice(at, stop);
    }).join("\n");
    const viewport = Object.assign(new EventTarget(), { innerWidth: width, innerHeight: 900, matchMedia });
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
    const chunk = await servedWidgetChunk(document, bindings);
    runInNewContext(`${chunk}
    (function () {
      ${script.slice(start, end)}
      ${own}
      function selectedNode() { return state.content.components[0]; }
      inspectorApi.select(selectedNode());
    }());`, { document, window: viewport, matchMedia, fetch, setTimeout, MutationObserver: class { observe() {} disconnect() {} },
      selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {}, studioMeta: { types: {} },
    });
    const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
    panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
    const field = panel.querySelector(`[data-insp-control="${savedAs}"]`)!;
    expect(field.querySelector("input")!.value).toBe(name);
    expect(field.querySelector("input")!.disabled).toBe(true);
    field.querySelector("[data-insp-lock] button")!.click();
    await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
    const dialog = field.querySelector("dialog[open]")!;
    expect(dialog.getAttribute("aria-label")).toBe("Unlock this field?");
    const items = dialog.querySelectorAll("li").map(li => li.textContent);
    expect(items).toEqual(["Routing rule · Gift winners"]);
    expect(dialog.querySelector("p")!.textContent).not.toContain("No offer maps");
 
function matchMedia(media:string) {
  const matches=[...media.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([,edge,n])=>
    edge==="min" ? width>=Number(n) : width<=Number(n))
  return Object.assign(new EventTarget(),{media,matches,onchange:null,addListener(){},removeListener(){}})
}
  }, 30000);
});

import { googleWarnings } from "./helpers/dyn-t451-google";
describe("piece 8", () => {
  it("T451.3-12 P09:R8-061 check Google Ads for the same offer and label only", async () => {
    const results = await googleWarnings();
    expect(results.map(r => r.status), "Check Google Ads → expected three accepted comparisons").toEqual([200, 200, 200]);
    expect(results[0]!.body).toMatchObject({ warnings: [{ offer_id: "lgo_a", message: expect.stringMatching(/Google Ads/i) }] });
    for (const control of results.slice(1)) expect(control.body).toEqual({ warnings: [] });
  });
});
