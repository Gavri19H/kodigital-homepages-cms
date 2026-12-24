// One admin with its own database for the action table (dyn-look-flow-table.ts): the admin router over an in-memory
// database with every migration, a small funnel loaded through the product's own routes, and Chromium. Several windows can
// be open at once. Every request is answered here, so nothing leaves this machine; one request can be answered badly.
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import today from "../../src/admin/router";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { fixture } from "./dyn-look-p05-editor";
import { loadFixture, type FixtureIds } from "./dyn-look-p05-fixture-load";
import { makeKvStub } from "./leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./x06-a2-sqlite";

export type Obj = Record<string, any>;
export const ORIGIN = "https://studio.test", API = "/api/admin/leadgen";
/** The screens of the shared test funnel this world uses: a question, texts, a button, a pop-up and what they name. */
const SCREENS = ["part-choice", "part-headline", "part-text", "part-button", "part-timer", "screen-settings", "part-popup", "part-exit-offer", "theme-popups"];
export const SITE = "flow-site";

/** How the server answers the action: as it is, with a refusal and its reason, with a crash (a plain-text 500), or not at all. */
export type Fault = "refused" | "crashed" | "silent";
export const REASON = "This is not allowed on this funnel.";
/** Words that only a machine says. */
export const MACHINE = /Unexpected token|not valid JSON|Internal Server Error|TypeError|SyntaxError|Failed to fetch|\[object |undefined|\bnull\b/;

export interface Write { method: string; path: string; body: string; status: number | "none" }
export interface Win {
  page: Page;
  /** Every native question or message, in order. */
  asked: string[];
  /** What the person answers to a question. */
  yes: boolean;
}
export type Router = Pick<typeof today, "request">;
export interface World {
  db: SqliteDb; ids: FixtureIds & { second: string; secondVariant: string };
  writes: Write[];
  /** The requests the fault is for, "METHOD /path" after /api/admin/leadgen. */
  fault: { on: RegExp; how: Fault } | null;
  /** Holds the answer to a matching request until `free` is called. */
  hold: { on: RegExp; until: Promise<void> } | null;
  api(method: string, path: string, body?: unknown): Promise<Obj>;
  try(method: string, path: string, body?: unknown): Promise<{ status: number; text: string }>;
  sql(text: string, ...args: (string | number)[]): Obj[];
  open(address: string, width?: number): Promise<Win>;
  /** Requests under way. */
  busy(): number;
  /** Every stored value, one line per field: "table/row/field" → value. */
  stored(): Map<string, string>;
  stop(): Promise<void>;
}

export async function startWorld(router: Router = today): Promise<World> {
  const db = createDb(), { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const request = async (path: string, init: RequestInit) => {
    const later: Promise<unknown>[] = [];
    const res = await router.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await request(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  const api = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await call(method, path, body);
    if (res.status > 299) throw new Error(`SETUP (not a red): ${method} ${path} ${res.status} ${res.text.slice(0, 400)}`);
    return res.text ? JSON.parse(res.text) as Obj : {};
  };
  const whole = fixture();
  addSite(db, SITE, "Sample site", "finance");
  const ids = await loadFixture(call, { ...whole, screens: whole.screens.filter(s => SCREENS.includes(s.entry)) }, id => markOlderEngine(db, id));
  const made = await api("POST", `/quotes/${ids.quote}/funnels`, { funnel_name: "Second funnel" });
  const { token } = await api("GET", `/dyn/looks-move/${made.public_id}/compare`).catch(() => ({ token: null }));
  if (token) await api("POST", `/dyn/looks-move/${made.public_id}`, { token });
  await api("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "one", slots: [{ kind: "fixed", section_id: ids.sections["part-text"] }] }] });

  let browser: Browser | undefined, context: BrowserContext | undefined, under = 0;
  const answer = async (route: Route): Promise<void> => {
      const req = route.request(), url = new URL(req.url());
      if (url.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="32"/>' });
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/")) return route.abort();
      const method = req.method(), path = url.pathname.replace(API, ""), name = `${method} ${path}`;
      const write: Write | null = method === "GET" ? null : { method, path, body: req.postData() ?? "", status: "none" };
      if (write) world.writes.push(write);
      if (world.hold?.on.test(name)) await world.hold.until;
      if (world.fault?.on.test(name)) {
        if (world.fault.how === "silent") return route.abort("connectionreset");
        const refused = world.fault.how === "refused";
        if (write) write.status = refused ? 409 : 500;
        return refused ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: REASON }) })
          : route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" });
      }
      const res = await request(url.pathname + url.search, { method, headers: req.headers(), body: req.postData() ?? undefined });
      if (write) write.status = res.status;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
  };
  const world: World = {
    db, ids: { ...ids, second: made.public_id, secondVariant: made.variants[0].public_id }, writes: [], fault: null, hold: null, api, try: call,
    sql: (text, ...args) => db.prepare(text).all(...args) as Obj[], busy: () => under,
    async open(address, width = 1280) {
      browser ??= await chromium.launch();
      if (!context) {
        context = await browser.newContext();
        context.setDefaultTimeout(10_000);
        await context.route("**/*", async route => { under++; try { await answer(route); } finally { under--; } });
      }
      const page = await context.newPage(), win: Win = { page, asked: [], yes: true };
      await page.setViewportSize({ width, height: 1000 });
      page.on("dialog", d => {
        if (d.type() === "beforeunload") return void d.accept().catch(() => {});
        win.asked.push(d.message());
        (win.yes ? d.accept(d.type() === "prompt" ? d.defaultValue() || "Flow check" : undefined) : d.dismiss()).catch(() => {});
      });
      await page.goto(ORIGIN + address, { waitUntil: "load" });
      return win;
    },
    stored() {
      const out = new Map<string, string>();
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) {
        for (const row of db.prepare(`SELECT rowid AS __row, * FROM "${name}"`).all() as Obj[]) {
          for (const [k, v] of Object.entries(row)) if (k !== "__row" && !/_at$/.test(k)) out.set(`${name}/${row.__row}/${k}`, v === null ? "null" : String(v));
        }
      }
      for (const [k, v] of store) if (/^lg-funnel-themes$|^lg-.*(theme|template|look)/.test(k)) out.set(`kv/${k}`, v);
      return out;
    },
    async stop() { await browser?.close(); db.close(); },
  };
  return world;
}

/** The stored fields that differ, as "table/row/field: before → after" (rows added or gone are named once). */
export function changed(before: Map<string, string>, after: Map<string, string>): string[] {
  const out: string[] = [], rows = new Set<string>();
  const row = (key: string) => key.split("/").slice(0, 2).join("/");
  const had = new Set([...before.keys()].map(row)), has = new Set([...after.keys()].map(row));
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) === after.get(key)) continue;
    const r = row(key);
    if (!key.startsWith("kv/") && (!had.has(r) || !has.has(r))) {
      if (!rows.has(r)) { rows.add(r); out.push(`${r}: ${had.has(r) ? "gone" : "new"}`); }
    } else out.push(`${key}: ${cut(before.get(key), after.get(key))}`);
  }
  return out;
}
/** Both values around the first place where they differ. */
function cut(a = "nothing", b = "nothing"): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 25);
  return `${a.slice(from, i + 45)} → ${b.slice(from, i + 45)}`;
}
