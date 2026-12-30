// S0-0933: opening the section editor is slow in live because its reads wait for each other. The waits are counted, not
// timed: every trip to the database or KV is held until the page can start no other, then all the held ones are let go
// together. One such round is one wait, whatever the computer's speed.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withRequestReadCache } from "../src/admin/leadgen/request-read-cache";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

/** The most waits one opening may take. */
const LIMIT = 11;

const run = hasSqlite ? it : it.skip;
const THEME = {
  name: "Sample theme",
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#0F1F3D",
    success: "#2BAE8E", error: "#B23A2C" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const text = (id: string, props: object = {}) =>
  ({ type: "TextBlock", question_id: id, props: { role: "body", text: "Words of " + id, ...props } });
let db: SqliteDb;
let e: Env;
let opened: string;

async function send(method: string, path: string, body: unknown) {
  const res = await admin.request("/api/admin/leadgen" + path,
    { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, e);
  expect(res.status, path + ": " + (await res.clone().text()).slice(0, 300)).toBeLessThan(300);
  return await res.json() as Record<string, any>;
}
const open = (environment: Env) => admin.request(`/admin/leadgen/sections/${opened}/edit`, {}, environment);

/** The same environment with every trip held; `rounds` lists the trips of each wait. */
function held(from: Env) {
  const rounds: string[][] = [];
  let waiting: { name: string; go: () => void }[] = [];
  let busy = 0; // checksums run outside the page's own thread: nothing is let go while one is being made
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, "digest").mockImplementation((...args) => { busy++; return digest(...args).finally(() => { busy--; }); });
  const trip = async <T>(name: string, ask: () => Promise<T>): Promise<T> => {
    await new Promise<void>(go => { waiting.push({ name: name.replace(/\s+/g, " ").trim().slice(0, 70), go }); });
    return ask();
  };
  const real = new WeakMap<object, D1PreparedStatement>();
  const statement = (sql: string, inner: D1PreparedStatement): D1PreparedStatement => {
    const asks = inner as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const ask = (method: string) => (...args: unknown[]) => trip(sql, () => asks[method]!(...args));
    const outer = { bind: (...values: unknown[]) => statement(sql, from.DB.prepare(sql).bind(...values)),
      first: ask("first"), all: ask("all"), run: ask("run"), raw: ask("raw") } as unknown as D1PreparedStatement;
    real.set(outer, inner);
    return outer;
  };
  const DB = { prepare: (sql: string) => statement(sql, from.DB.prepare(sql)),
    batch: (list: D1PreparedStatement[]) => trip("batch", () => from.DB.batch(list.map(one => real.get(one)!))) } as unknown as D1Database;
  const CACHE = new Proxy(from.CACHE, { get: (kv, method) => (...args: unknown[]) =>
    trip(`KV ${String(method)} ${String(args[0])}`, () => (kv as unknown as Record<PropertyKey, (...a: unknown[]) => Promise<unknown>>)[method]!(...args)) });
  /** Lets the trips go, round by round, until the answer is there. */
  async function finish<T>(answer: Promise<T>): Promise<T> {
    let done = false;
    const end = answer.finally(() => { done = true; });
    end.catch(() => {});
    while (!done) {
      for (let quiet = 0, seen = waiting.length; quiet < 20 && !done; quiet++) {
        await new Promise(resolve => setImmediate(resolve));
        if (busy > 0 || waiting.length !== seen) { quiet = 0; seen = waiting.length; }
      }
      const together = waiting;
      waiting = [];
      if (together.length) rounds.push(together.map(one => one.name));
      together.forEach(one => one.go());
    }
    return end;
  }
  return { env: { ...from, DB, CACHE } as Env, rounds, finish };
}

beforeEach(async () => {
  if (!hasSqlite) return;
  (globalThis as { __LG_DYN_LANES_OFF__?: boolean }).__LG_DYN_LANES_OFF__ = false; // as in live
  ensureDynamicRegistered();
  db = createDb();
  const store = new Map<string, string>();
  e = { ...env(db), CACHE: {
    async get(key: string, type?: string) { const v = store.get(key) ?? null; return v !== null && type === "json" ? JSON.parse(v) : v; },
    async put(key: string, value: string) { store.set(key, value); },
    async delete(key: string) { store.delete(key); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cacheStatus: null }; },
  } as unknown as KVNamespace };
  // One funnel of four pages with a saved theme. The opened section is plain; a part of another page is what makes the
  // whole funnel draw with the newer engine.
  const ids: string[] = [];
  for (const [n, props] of [{}, {}, { dyn: { text_look: { size_px: 20 } } }, {}].entries()) {
    ids.push((await send("POST", "/sections", { section_name: "Sample " + n, activity: "Sample", vertical: "Sample",
      headline_text: "Headline " + n, content_json: { components: [text("q_" + n, props)] } })).public_id);
  }
  opened = ids[1]!;
  const quote = await send("POST", "/quotes", { quote_name: "Sample quote", funnel_name: "Sample funnel", activity: "Sample",
    verticals: ["Sample"], status: "active" });
  await send("PUT", `/variants/${quote.funnels[0].variants[0].public_id}`, { pages: ids.map((section_id, n) =>
    ({ name: "Page " + (n + 1), slots: [{ kind: "fixed", section_id }] })) });
  const theme = (await send("POST", "/themes", THEME)).item.id as string;
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(JSON.stringify({ theme_id: theme }));
});
afterEach(() => { vi.restoreAllMocks(); if (hasSqlite) db.close(); });

run(`opening a section of one funnel waits at most ${LIMIT} times`, async () => {
  await (await open(e)).text(); // what a new process loads once is not counted
  const h = held(e);
  const res = await h.finish(Promise.resolve(open(h.env)));
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(html.includes(`data-section-public-id="${opened}"`), "the page holds the section").toBe(true);
  const canvas = /id="lg-studio-canvas-frame"[^>]*srcdoc="([^"]*)"/.exec(html)?.[1];
  expect({ words: canvas?.includes("Words of q_1"), engine: /--lg-dyn-role-[\w-]+:/.test(canvas ?? ""), theme: canvas?.includes("#369FFF") },
    "the first picture: the section's words, the funnel's engine, its theme").toEqual({ words: true, engine: true, theme: true });
  expect(h.rounds.length, `${h.rounds.length} waits, ${h.rounds.flat().length} trips:\n`
    + h.rounds.map((round, n) => `${n + 1}. ${round.join(" | ")}`).join("\n")).toBeLessThanOrEqual(LIMIT);
});

run("the next opening shows a name changed in between: nothing read is kept after the request", async () => {
  const shows = async () => { const html = await (await open(e)).text(); return ["Sample 1", "Renamed meanwhile"].map(name => html.includes(name)); };
  expect(await shows()).toEqual([true, false]);
  db.prepare("UPDATE leadgen_sections SET section_name = 'Renamed meanwhile' WHERE public_id = ?").run(opened);
  expect(await shows()).toEqual([false, true]);
});

run("within one request the same read is asked once, and again after a write", async () => {
  let trips = 0;
  const counted = { ...e.DB, prepare: (sql: string) => { const s = e.DB.prepare(sql); const first = s.first.bind(s);
    s.first = ((...args: []) => { trips++; return first(...args); }) as typeof s.first; return s; } } as D1Database;
  const cached = withRequestReadCache(counted);
  const name = () => cached.prepare("SELECT section_name FROM leadgen_sections WHERE public_id = ?").bind(opened)
    .first<{ section_name: string }>().then(row => row?.section_name);
  const rename = (to: string) => cached.prepare("UPDATE leadgen_sections SET section_name = ? WHERE public_id = ?").bind(to, opened);
  expect([await name(), await name(), trips]).toEqual(["Sample 1", "Sample 1", 1]);
  await rename("By run").run();
  expect([await name(), trips]).toEqual(["By run", 2]);
  await cached.batch([rename("By batch")]);
  expect([await name(), trips]).toEqual(["By batch", 3]);
});
