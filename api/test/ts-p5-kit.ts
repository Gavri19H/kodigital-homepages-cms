// P5's stage: one database, the real admin router, the real visitor routes and one Chromium. Partners are a local stand-in.
import { appendFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import admin from "../src/admin/router";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../src/leadgen/vehicles/format";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";

export type Obj = Record<string, any>;
export const EDITOR = "https://studio.test", SITE = "https://visitor.example";
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#ccc"/></svg>';

// ---- the one list -----------------------------------------------------------------------------------------------------
export type Answer = "RIGHT" | "WRONG" | "NOT CHECKED" | "TOO SLOW";
export interface Row { script: "P5"; setting: string; start: unknown; value: unknown; width: number | null; place: string; expected: unknown; got: unknown; line: string; answer: Answer; why?: string; ms: number }
export const rows: Row[] = [];
const short = (v: unknown) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s === undefined ? null : s.length > 300 ? s.slice(0, 300) + "…" : s; };
let last = Date.now();
export function put(setting: string, answer: Answer, o: Partial<Row> = {}) {
  const now = Date.now(), ms = o.ms ?? now - last;
  last = now;
  const row: Row = { script: "P5", setting, start: short(o.start), value: short(o.value), width: o.width ?? null, place: o.place ?? "stored", expected: short(o.expected), got: short(o.got), line: o.line ?? "", answer, ...(o.why && { why: o.why }), ms };
  rows.push(row);
  console.log("TS|" + JSON.stringify(row));
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, JSON.stringify(row) + "\n");
}
/** One check: the expected value beside the one that was got. */
export const same = (setting: string, line: string, expected: unknown, got: unknown, o: Partial<Row> = {}) =>
  put(setting, isDeepStrictEqual(expected, got) ? "RIGHT" : "WRONG", { ...o, line, expected, got });
/** A group of checks; whatever breaks in it becomes a row, and the script goes on. */
export async function flow(name: string, line: string, run: () => Promise<void>) {
  last = Date.now();
  try { await run(); } catch (e) { put(name, "NOT CHECKED", { line, why: "the script could not go on: " + String((e as Error).message).slice(0, 1200) }); }
}
export function close() {
  const count: Obj = {};
  for (const r of rows) count[r.answer] = (count[r.answer] ?? 0) + 1;
  const end = { script: "P5", end: true, ...count, not_reached: rows.filter(r => r.answer === "NOT CHECKED").map(r => `${r.setting} (${r.why ?? "no contract line"})`) };
  console.log("TS|" + JSON.stringify(end));
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, JSON.stringify(end) + "\n");
}
export const begin = () => { if (process.env.TS_OUT) writeFileSync(process.env.TS_OUT, ""); };

/** Deep differences as "path: a -> b". */
export function diff(a: any, b: any, path = ""): string[] {
  if (isDeepStrictEqual(a, b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diff(a[k], b[k], path ? `${path}.${k}` : k));
  return [`${path}: ${short(a)} -> ${short(b)}`];
}

// ---- the stage --------------------------------------------------------------------------------------------------------
const CARS = "2026-01-01", files: Obj = { [VEHICLE_LIVE_KEY]: { snapshot: CARS },
  [vehicleMakesKey(CARS)]: { snapshot: CARS, makes: [{ make_id: 448, name: "Make A", slug: "make-a" }, { make_id: 474, name: "Make B", slug: "make-b" }] } };

export async function stage() {
  ensureDynamicRegistered();
  const db = createDb(), { kv, store } = makeKvStub(), purged: string[] = [];
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }) as never;
  const bindings = { ...env(db), CACHE: kv, LEADGEN_CONFIG_SIGNING_KEY: "local-example", EDGE_INNER: "1",
    AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s", LEADGEN_EVENTS_FIREHOSE_STREAM: "events",
    MEDIA: { get: async (key: string) => files[key] ? { text: async () => JSON.stringify(files[key]), httpEtag: '"1"' } : null } } as never;
  // One batch at a time, as D1 does it.
  const d1 = (bindings as Obj).DB, batch = d1.batch.bind(d1);
  let turn: Promise<unknown> = Promise.resolve();
  // The test database's batch gives no rows back for a SELECT; the real one does.
  const prepare = d1.prepare.bind(d1), mark = (q: Obj, reads: boolean): Obj => { const bind = q.bind?.bind(q); if (bind) q.bind = (...v: unknown[]) => mark(bind(...v), reads); if (reads) q.reads = true; return q; };
  d1.prepare = (sql: string) => mark(prepare(sql), /^\s*(SELECT|WITH)\b/i.test(sql));
  d1.batch = (list: Obj[]) => { const run = turn.then(() => batch(list.map(q => q.reads ? { run: () => q.all() } : q))); turn = run.catch(() => {}); return run; };
  const send = async (path: string, init: RequestInit = {}) => {
    const later: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => { later.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async (t: unknown) => { purged.push(JSON.stringify(t)); return { success: true, errors: [] }; } } } } as never;
    const url = new URL(path, EDITOR);
    const res = url.origin === SITE ? await leadgenPublicRouter.request(url.href, init, bindings, ctx) : await admin.request(url.pathname + url.search, init, bindings, ctx);
    while (later.length) await Promise.all(later.splice(0));
    return res;
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; etag: string | null }> => {
    const res = await send("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, json, etag: res.headers.get("etag") };
  };
  const ok = async (method: string, path: string, body?: unknown, headers?: Record<string, string>) => {
    const r = await call(method, path, body, headers);
    if (r.status > 299) throw new Error(`${method} ${path} refused (${r.status}): ${JSON.stringify(r.json).slice(0, 1200)}`);
    return r.json;
  };
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();

  /** Everything that leaves for a partner lands here; `answer` says what the partner replies. */
  const partner = { got: [] as { url: string; method: string; headers: Obj; body: any }[], events: [] as Obj[], answer: (_url: string): Response => new Response(JSON.stringify({ ok: true }), { status: 200 }) };
  globalThis.fetch = (async (input: any, init?: any) => {
    const req = new Request(input, init), text = await req.text();
    let body: any; try { body = JSON.parse(text); } catch { body = text; }
    if (/firehose/.test(req.url)) { for (const r of body.Records ?? []) partner.events.push(JSON.parse(Buffer.from(r.Data, "base64").toString("utf8"))); return new Response('{"FailedPutCount":0,"RequestResponses":[]}'); }
    partner.got.push({ url: req.url, method: req.method, headers: Object.fromEntries(req.headers), body });
    return partner.answer(req.url);
  }) as never;

  /** The first screen is the quote's shared first page, the others are the version's own pages. */
  const screens = async (quote: string, variant: string, list: Obj[]) => {
    const slot = (x: Obj) => [{ kind: "fixed", section_id: x.public_id }], had = await call("PUT", `/quotes/${quote}/shared-page`, { slots: slot(list[0]!) });
    if (had.status > 299) await ok("POST", `/quotes/${quote}/shared-page`, { slots: slot(list[0]!) });
    await ok("PUT", `/variants/${variant}`, { pages: list.slice(1).map(x => ({ name: x.section_name, slots: slot(x) })) });
  };
  let browser: Browser | undefined;
  const errors: string[] = [], hold: { match?: RegExp; wait?: Promise<void> } = {};
  /** A window of its own (own cookies), 1600 wide unless told otherwise. */
  async function open(width = 1600): Promise<Page> {
    browser ??= await chromium.launch();
    const context: BrowserContext = await browser.newContext({ viewport: { width, height: 1000 } });
    context.setDefaultTimeout(8000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
      if (url.origin !== EDITOR && url.origin !== SITE) return route.abort();
      if (hold.match?.test(req.method() + " " + url.pathname)) await hold.wait;
      try {
        const res = await send(url.href, { method: req.method(), headers: await req.allHeaders().then(h => Object.fromEntries(Object.entries(h).filter(([k]) => !k.startsWith(":")))), body: req.postData() ?? undefined, redirect: "manual" });
        const headers = Object.fromEntries(res.headers);
        const cookies = res.headers.getSetCookie?.() ?? [];
        if (cookies.length) headers["set-cookie"] = cookies.join("\n");
        await route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
      } catch { await route.abort().catch(() => {}); }
    });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    page.on("dialog", d => { void d.accept().catch(() => {}); });
    return page;
  }
  return { db, screens, store, purged, send, call, ok, partner, open, errors, hold, bindings,
    row: (sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as Obj,
    all: (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args) as Obj[],
    async stop() { await browser?.close(); db.close(); } };
}
export type Stage = Awaited<ReturnType<typeof stage>>;
