// INT-F11b (D13 "A test-visit flag … marks every event"): partner events carried
// test:true, but the CMS's own /lg/track copy did not, so test visits were
// counted in the quote analytics and A/B reports. Now the dyn engine's beacon
// marks a test visit, the ingest confirms it (signed token for this quote, or
// the quote's "every visit is a test" setting) and stores the event with the
// quality flag "test" — every report view counts only traffic_quality_flag='clean'.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leadgenTrackRouter } from "../src/analytics/leadgen-track";
import type { Env } from "../src/env";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { LgBeaconClient } from "../src/public/leadgen/runtime/events";

const KEY = "fixture-only-track-signing-key";
const QUOTE = { id: 16, public_id: "lgq_walk" };
let flowJson: string | null = null;
let sent: Array<Record<string, unknown>> = [];
let realFetch: typeof fetch;

function env(): Env {
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { binds = a; return stmt; },
        async first() {
          if (sql.includes("FROM leadgen_quotes q") && binds[0] === QUOTE.public_id) return { id: QUOTE.id, flow_json: flowJson };
          return null;
        },
        async all() { return { results: [], success: true, meta: {} }; },
        async run() { return { success: true, meta: {} }; },
      };
      return stmt;
    },
  } as unknown as D1Database;
  const store = new Map<string, string>();
  const kv = { async get(k: string) { return store.get(k) ?? null; }, async put(k: string, v: string) { store.set(k, v); } } as unknown as KVNamespace;
  return {
    DB: db, CACHE: kv, APP_ENV: "test", LEADGEN_CONFIG_SIGNING_KEY: KEY,
    AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s", LEADGEN_EVENTS_FIREHOSE_STREAM: "leadgen-events",
  } as unknown as Env;
}

beforeEach(() => {
  sent = [];
  flowJson = null;
  realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes("firehose")) return realFetch(input as RequestInfo, init);
    const text = input instanceof Request ? await input.clone().text() : String(init?.body ?? "{}");
    for (const r of (JSON.parse(text) as { Records: Array<{ Data: string }> }).Records) {
      sent.push(JSON.parse(Buffer.from(r.Data, "base64").toString("utf8")));
    }
    return new Response(JSON.stringify({ FailedPutCount: 0, RequestResponses: [] }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

async function track(events: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  const app = new Hono<{ Bindings: Env }>().route("/", leadgenTrackRouter);
  const promises: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => promises.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const res = await app.request(new Request("https://walk.example.com/lg/track", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }),
  }), undefined, env(), ctx);
  expect(res.status).toBe(204);
  for (let i = 0; i < 2; i++) await Promise.all(promises.map(p => p.catch(() => undefined)));
  return sent.filter(r => r["record_kind"] === "event");
}

let n = 0;
const view = (extra: Record<string, unknown> = {}) => ({
  event_type: "quote_view", event_id: "ev-" + ++n, session_id: "s", quote_id: QUOTE.public_id,
  funnel_id: "lgf_1", url: "https://walk.example.com/walk", timestamp: Date.now(), ...extra,
});
async function signed(q = QUOTE.id, test = true) {
  return mintTestToken((await testVisitSecret(env()))!, q, { test }, Math.floor(Date.now() / 1000));
}

describe("the CMS analytics copy of a test visit", () => {
  it("stores a signed test visit's events as test traffic, which the reports leave out", async () => {
    const rows = await track([view({ test: await signed() }), view()]);
    expect(rows.map(r => r["traffic_quality_flag"])).toEqual(["test", "clean"]);
  });

  it("marks every visit of a quote whose Flow says every visit is a test", async () => {
    flowJson = JSON.stringify({ v: 1, test_all: true });
    const rows = await track([view({ test: true })]);
    expect(rows.map(r => r["traffic_quality_flag"])).toEqual(["test"]);
  });

  it("counts a claim the server cannot confirm as a real visit", async () => {
    const rows = await track([
      view({ test: true }),
      view({ test: "forged.token" }),
      view({ test: await signed(99) }),
      view({ test: await signed(QUOTE.id, false) }),
    ]);
    expect(rows.map(r => r["traffic_quality_flag"])).toEqual(["clean", "clean", "clean", "clean"]);
  });

  it("every report view counts only clean traffic", () => {
    const ddl = readFileSync(resolve(__dirname, "../../infra/leadgen/clickhouse-ddl.sql"), "utf8");
    const views = ddl.split("CREATE MATERIALIZED VIEW").slice(1);
    expect(views.length).toBeGreaterThan(0);
    for (const v of views) expect(v).toContain("traffic_quality_flag='clean'");
  });
});

describe("the dyn engine's beacon", () => {
  function client() {
    const bodies: string[] = [];
    const beacon = new LgBeaconClient({
      send: (_url, body) => { bodies.push(body); return true; },
      now: () => 1, rand: k => new Uint8Array(k), schedule: () => 0, cancel: () => undefined,
    });
    return { beacon, events: () => bodies.flatMap(b => (JSON.parse(b) as { events: Array<Record<string, unknown>> }).events) };
  }
  afterEach(() => vi.unstubAllGlobals());

  it("marks every event of a test visit with its signed token, or true when every visit is a test", () => {
    vi.stubGlobal("__LG_DYN__", true);
    vi.stubGlobal("__LG_DYN_READY__", { "ready:test_visit": true, "ready:test_token": "tok" });
    const { beacon, events } = client();
    beacon.enqueue("quote_view");
    beacon.enqueue("section_view");
    beacon.flush();
    expect(events().map(e => e.test)).toEqual(["tok", "tok"]);
    vi.stubGlobal("__LG_DYN_READY__", { "ready:test_visit": true });
    beacon.enqueue("quote_view");
    beacon.flush();
    expect(events().map(e => e.test)).toEqual(["tok", "tok", true]);
  });

  it("leaves an ordinary visit unmarked", () => {
    vi.stubGlobal("__LG_DYN__", true);
    vi.stubGlobal("__LG_DYN_READY__", { "ready:test_visit": false });
    const { beacon, events } = client();
    beacon.enqueue("quote_view");
    beacon.flush();
    expect(events()[0]).not.toHaveProperty("test");
  });
});
