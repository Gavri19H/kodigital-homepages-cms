// S7-9 (D11): every fired browser send becomes a note {k: cell key, m: moment, a: script answered} that rides a
// server POST which already happens; the server logs each known note as a browser row.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Fields = Record<string, unknown>;
type Note = { k: string; m: string; a: boolean };

// Fixture addresses and ids only.
const snap = { c: "snap", u: "https://snap.example/px.js?id=p1", id: "p1",
  call: { global: "snaptr", style: "fn" as const, init: "init", track: "track" } };
const bing = { c: "bing", u: "https://bing.example/bat.js", id: "p2",
  call: { global: "uetq", style: "push" as const, init: "UET", track: "event", id_key: "ti" } };
const FB_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const GADS_SRC = "https://www.googletagmanager.com/gtag/js?id=AW-1234";
const AXON_SRC = "https://s.axon.ai/pixel.js";
const fixed = (n: string, value: string | number) => ({ n, s: { const: value } });
const px = (k: string, x: string, e = "Lead"): ProjectedCell => ({ k, c: "px", x, e });
const server = (k: string): ProjectedCell => ({ k, c: "s" });

async function visit(m: PublicConnectorsPlan["m"], options: { notes?: boolean; ready?: Fields } = {}) {
  vi.resetModules();
  const ready: Fields = { ...options.ready };
  const events = new EventTarget();
  const emit = (name: string, props: Fields = {}) => events.dispatchEvent(new CustomEvent(name, { detail: props }));
  let hooks!: { boot(engine: unknown): void };
  const actions: Record<string, (arg: unknown) => void> = {};
  const runtime = { emit, actions, vars: (ref: string) => ready[ref],
    register(_lane: string, registered: typeof hooks) { hooks = registered; } };
  const win = Object.assign(events, { __LG_DYN__: runtime, [DYN_READY_GLOBAL]: ready,
    location: new URL("https://quote.example/visit") });
  const doc = Object.assign(miniDocument("<html><head></head><body></body></html>"), { cookie: "", referrer: "" });
  const post = vi.fn(async (_url: string, _init: { body: string }) => ({ ok: true }));
  const beacon = vi.fn(() => true);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", post);
  vi.stubGlobal("navigator", { sendBeacon: beacon });
  const packPath = "../src/public/leadgen/dynamic/l11/client/pack";
  await import(packPath);
  await import(packPath + "-pixels");
  if (options.notes === false) {
    // The same visit with notes disabled: the pixel pack registers its runner without the drain.
    const register = actions["l11-pixels"]!;
    actions["l11-pixels"] = set => register((fn: unknown, parts: unknown) => (set as (a: unknown, b: unknown) => void)(fn, parts));
  }
  const connectors: PublicConnectorsPlan = { fb: { pixel_ids: ["111"] }, gads: { tag_id: "AW-1234" },
    al: { event_key: "sample" }, px: [snap, bing], m };
  hooks.boot({ config: { quote_id: "quote", funnel_variant_id: "variant", sections: [], dyn: { quote: { connectors } } },
    current: () => 0, answers: () => ({}) });
  const script = (src: string) => (doc.querySelectorAll("script") as MiniNode[]).find(s => s.getAttribute("src") === src)!;
  return {
    emit, win: win as unknown as Record<string, any>, ready, beacon,
    requests: () => post.mock.calls.length + beacon.mock.calls.length,
    posts: () => post.mock.calls.map(([, init]) => JSON.parse(init.body) as Fields & { notes?: Note[] }),
    srcs: () => (doc.querySelectorAll("script") as MiniNode[]).map(s => s.getAttribute("src")),
    settle: (src: string, ok: boolean) => script(src).fire(ok ? "load" : "error"),
  };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("S7 browser notes (client)", () => {
  const moments = (): PublicConnectorsPlan["m"] => ({
    screen_seen: [px("snap-view", "snap", "PAGE_VIEW")],
    quote_completed: [px("snap-done", "snap", "done"), server("srv-done")],
  });

  it("browser notes add no request", async () => {
    async function run(notes: boolean) {
      const b = await visit(moments(), { notes });
      b.emit("screen_seen");
      expect(b.srcs()).toEqual([snap.u]);
      b.settle(snap.u, true);
      b.emit("screen_seen");
      // Only browser cells: nothing is sent to the server, not even the notes.
      expect(b.requests()).toBe(0);
      b.emit("quote_completed");
      await Promise.resolve();
      expect(b.requests()).toBe(1);
      return b.posts();
    }
    const withNotes = await run(true);
    expect(withNotes[0]!.notes).toEqual([
      { k: "snap-view", m: "screen_seen", a: true }, { k: "snap-view", m: "screen_seen", a: true },
      { k: "snap-done", m: "quote_completed", a: true },
    ]);
    const without = await run(false);
    expect(without).toHaveLength(withNotes.length);
    expect(without[0]).not.toHaveProperty("notes");
    const { notes: _notes, ...rest } = withNotes[0]!;
    const strip = (body: Fields) => JSON.parse(JSON.stringify(body, (key, value) =>
      key === "event_id" || key === "ts" || key === "visitor_id" || key === "session_id" ? undefined : value)) as Fields;
    expect(strip(rest)).toEqual(strip(without[0]!));
  });

  it("notes say whether the network answered", async () => {
    const b = await visit({
      screen_seen: [px("snap-view", "snap"), px("bing-view", "bing", "page_view")],
      answer: [server("srv-answer")],
      quote_completed: [
        { k: "fb-done", c: "fb", e: "Lead" },
        { k: "gads-skip", c: "gads", e: "label" },
        { k: "gads-done", c: "gads", e: "label", f: [fixed("transaction_id", "order-1")] },
        { k: "al-done", c: "al", e: "page_view", f: [fixed("currency", "USD"), fixed("value", 1)] },
        server("srv-done"),
      ],
      popup_shown: [server("srv-popup")],
    });
    b.emit("screen_seen");
    // Both scripts are still loading: their notes wait.
    b.emit("answer");
    expect(b.posts()).toHaveLength(1);
    expect(b.posts()[0]).not.toHaveProperty("notes");
    b.settle(snap.u, true);
    b.settle(bing.u, false);
    b.emit("quote_completed");
    expect(b.srcs()).toEqual([snap.u, bing.u, FB_SRC, GADS_SRC, AXON_SRC]);
    // Fired before this moment's POST, but their scripts are still loading.
    expect(b.posts()[1]!.notes).toEqual([{ k: "snap-view", m: "screen_seen", a: true }, { k: "bing-view", m: "screen_seen", a: false }]);
    b.settle(FB_SRC, true);
    b.settle(GADS_SRC, false);
    b.settle(AXON_SRC, true);
    b.emit("popup_shown");
    // Google Ads without a transaction id returned before calling the vendor: no note for gads-skip.
    expect(b.posts()[2]!.notes).toEqual([
      { k: "fb-done", m: "quote_completed", a: true },
      { k: "gads-done", m: "quote_completed", a: false },
      { k: "al-done", m: "quote_completed", a: true },
    ]);
    b.emit("popup_shown");
    expect(b.posts()[3]).not.toHaveProperty("notes");

    // At most 50 per POST, oldest first; the rest ride the next POST.
    for (let i = 0; i < 60; i++) b.emit("screen_seen");
    b.emit("answer");
    b.emit("answer");
    const [first, second] = b.posts().slice(4);
    expect(first!.notes).toHaveLength(50);
    expect(second!.notes).toHaveLength(50);
    expect(first!.notes!.slice(0, 2)).toEqual([{ k: "snap-view", m: "screen_seen", a: true }, { k: "bing-view", m: "screen_seen", a: false }]);
  });

  it("nothing is noted on a test visit", async () => {
    for (const ready of [{ "ready:test_visit": true }, { "ready:test_token": "fixture-test-token" }]) {
      const b = await visit({ screen_seen: [px("snap-view", "snap")], answer: [server("srv-answer")] }, { ready });
      b.emit("screen_seen");
      expect(b.srcs()).toEqual([]);
      b.emit("answer");
      await Promise.resolve();
      expect(b.posts()).toHaveLength(1);
      expect(b.posts()[0]).not.toHaveProperty("notes");
    }
  });
});

const quoteId = 43;
function id(n: number): string {
  return "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
}
const pixel: Connector = { id: id(1), name: "Snap", kind: "pixel", pixel: { script_url: snap.u, pixel_id: "p1", call: snap.call } };
const ads: Connector = { id: id(2), name: "Google Ads", kind: "google_ads", google_ads: { tag_id: "AW-1234" } };
const web: Connector = { id: id(3), name: "Partner", kind: "web",
  web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] } };
const cellOf = (key: string, connector: Connector, event: string): Cell => ({ key, connector_id: connector.id, event, rules: {},
  fields: connector.kind === "google_ads" ? [{ name: "transaction_id", source: { event: "event_id" } }] : [] });
const area: ConnectorsArea = { v: 1, connectors: [pixel, ads, web], plan: [
  { moment: "screen_seen", cells: [cellOf("px-view", pixel, "PAGE_VIEW"), cellOf("web-view", web, "View")] },
  { moment: "purchase", cells: [cellOf("ads-buy", ads, "label"), cellOf("web-buy", web, "Buy")] },
] };

describe.skipIf(!hasSqlite)("S7 browser notes (server)", () => {
  const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
  let sqlite: SqliteDb;
  let bindings: Env;
  let quote: string;
  let pending: Promise<unknown>[];

  beforeEach(async () => {
    // A fixed clock (S1-11 date scan, X23): every Date.now() below reads the same instant on every run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    sqlite = createDb();
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-s7-notes" };
    quote = mintPublicId("quote");
    pending = [];
    await bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Notes', 'quote_funnel', '[]')`).bind(quoteId, quote).run();
    await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)")
      .bind(quoteId, JSON.stringify(area)).run();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
  });

  afterEach(() => { vi.useRealTimers(); sqlite.close(); });

  function body(cells: string[], notes: unknown, eventId = "evt-s7-notes"): Fields {
    return {
      envelope: { moment: "purchase", event_id: eventId, quote_id: quote, variant_id: "fv-fixture",
        visitor_id: "lgv-s7-visitor", ts: Date.UTC(2026, 11, 17, 9), props: {} } satisfies Omit<DynEventEnvelope, "test">,
      cells, values: {}, page: { url: "https://quote.example/buy", referrer: "" }, ...(notes === undefined ? {} : { notes }),
    };
  }

  async function submit(json: Fields, headers: Record<string, string> = {}) {
    const res = await router.request("/lg/dyn/events", { method: "POST", body: JSON.stringify(json),
      headers: { "content-type": "application/json", ...headers } },
    bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
    const out = { status: res.status, json: await res.json() };
    await Promise.allSettled(pending);
    pending = [];
    return out;
  }

  const rows = () => sqlite.prepare(`SELECT connector_id, moment, event, outcome, http_status, reason, attempt, test
    FROM leadgen_dyn_send_log ORDER BY connector_id, id`).all();

  it("the server logs notes as browser rows", async () => {
    const notes: Note[] = [
      { k: "px-view", m: "screen_seen", a: true },
      { k: "ads-buy", m: "purchase", a: false },
      { k: "px-view", m: "purchase", a: true }, // wrong moment: ignored
      { k: "unknown", m: "screen_seen", a: true }, // unknown key: ignored
      { k: "web-view", m: "screen_seen", a: true }, // a server cell is never a browser send: ignored
    ];
    expect(await submit(body(["web-buy"], notes))).toEqual({ status: 202, json: { accepted: 1 } });
    expect(rows()).toEqual([
      { connector_id: pixel.id, moment: "screen_seen", event: "PAGE_VIEW", outcome: "browser_sent", http_status: null,
        reason: "network answered", attempt: 1, test: 0 },
      { connector_id: ads.id, moment: "purchase", event: "label", outcome: "browser_failed", http_status: null,
        reason: "network failed", attempt: 1, test: 0 },
      expect.objectContaining({ connector_id: web.id, outcome: "accepted" }),
    ]);

    // Also logged when no server cell is queued; the same event id again is a duplicate and logs nothing.
    sqlite.prepare("DELETE FROM leadgen_dyn_send_log").run();
    expect(await submit(body([], [notes[0]], "evt-s7-notes-2"))).toEqual({ status: 202, json: { accepted: 0 } });
    expect(await submit(body([], [notes[0]], "evt-s7-notes-2"))).toEqual({ status: 202, json: { duplicate: true } });
    expect(rows()).toHaveLength(1);

    // test = this POST's test.
    const secret = await testVisitSecret(bindings);
    const token = await mintTestToken(secret!, quoteId, { test: true }, Math.floor(Date.now() / 1000));
    await submit(body([], [notes[1]], "evt-s7-notes-3"), { "x-lg-test": token });
    expect(rows()[1]).toMatchObject({ connector_id: ads.id, outcome: "browser_failed", test: 1 });

    // Bad note shapes refuse the whole body, as validBody refuses any other bad shape.
    sqlite.prepare("DELETE FROM leadgen_dyn_send_log").run();
    const bad: unknown[] = [
      Array.from({ length: 51 }, () => notes[0]),
      [{ ...notes[0], extra: 1 }],
      [{ ...notes[0], a: "true" }],
      [{ ...notes[0], m: "not_a_moment" }],
      [{ k: 5, m: "screen_seen", a: true }],
      [{ k: "px-view", a: true }],
      { k: "px-view", m: "screen_seen", a: true },
    ];
    for (const [i, value] of bad.entries()) {
      expect(await submit(body(["web-buy"], value, "evt-s7-bad-" + i))).toEqual({ status: 400, json: { error: "Invalid event" } });
    }
    expect(rows()).toEqual([]);
    // Exactly 50 is accepted.
    expect((await submit(body([], Array.from({ length: 50 }, () => notes[0]), "evt-s7-fifty"))).status).toBe(202);
    expect(rows()).toHaveLength(50);
  });
});
