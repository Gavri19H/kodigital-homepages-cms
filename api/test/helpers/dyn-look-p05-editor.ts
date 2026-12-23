// The real editor over the P05 fixture funnel, in one process: a fresh database, the admin router and Chromium.
// Every request of the page is answered here; nothing leaves this machine.
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../../src/admin/router";
import { loadFixture, type AdminCall, type Fixture, type FixtureIds } from "./dyn-look-p05-fixture-load";
import { makeKvStub } from "./leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./x06-a2-sqlite";

const ORIGIN = "https://studio.test";
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#ccc"/></svg>';
export type Obj = Record<string, any>;
export const fixture = () => JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;

export interface Editor {
  db: SqliteDb;
  ids: FixtureIds;
  page: Page;
  /** Every write the page sent, in order. */
  writes: { method: string; path: string; body: string }[];
  errors: string[];
  call: AdminCall;
  /** The screen of a part's map entry, with that part picked; fails when the editor shows another part's settings. */
  open(entry: string, width: number): Promise<void>;
  tab(name: string): Promise<void>;
  stop(): Promise<void>;
}

export async function startEditor(): Promise<Editor> {
  const db = createDb(), { kv, store } = makeKvStub();
  // A theme save empties whole groups of cached pages, found through this list.
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const request = async (path: string, init: RequestInit) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const call: AdminCall = async (method, path, body) => {
    const res = await request(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  const ids = await loadFixture(call, fixture());
  const browser: Browser = await chromium.launch();
  const page = await browser.newPage(), writes: Editor["writes"] = [], errors: string[] = [];
  page.setDefaultTimeout(10_000);
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
    if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    if (req.method() !== "GET") writes.push({ method: req.method(), path: url.pathname, body: req.postData() ?? "" });
    const res = await request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
  });
  return {
    db, ids, page, writes, errors, call,
    async open(entry, width) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${ORIGIN}/admin/leadgen/sections/${ids.sections[entry]}/edit?quote_id=${ids.quote}`);
      const part = JSON.parse((await call("GET", `/sections/${ids.sections[entry]}`)).text).content_json.components[1];
      // Pressed by script: at 375 Layers stands behind its own tab, and this is not a test of Layers.
      const press = (row: string) => page.locator(row).first().evaluate(el => (el as unknown as { click(): void }).click());
      await press(`[data-outline-qid="${part.question_id}"] [data-outline-row]`);
      // The pop-up, the exit offer, the account form, the answers table and the toast have a row of their own.
      const view = `[data-outline-view="${entry}"]`;
      if (await page.locator(view).count()) await press(view);
      const shown = await page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
      if (shown !== entry) throw new Error(`the editor shows ${shown}, not ${entry}`);
    },
    async tab(name) { await page.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click(); },
    async stop() { await browser.close(); db.close(); },
  };
}
