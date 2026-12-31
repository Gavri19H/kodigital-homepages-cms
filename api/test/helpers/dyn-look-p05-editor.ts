// The real editor over the P05 fixture funnel, in one process: a fresh database, the admin router and Chromium.
// Every request of the page is answered here; nothing leaves this machine.
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { LEADGEN_FONT_FILES } from "../../src/public/leadgen/designs/fonts.generated";
import admin from "../../src/admin/router";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { loadFixture, type AdminCall, type Fixture, type FixtureIds } from "./dyn-look-p05-fixture-load";
import { makeKvStub } from "./leadgen-analytics-harness";
import { saveSection } from "./dyn-look-section-save";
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
  /** The screen of a part's map entry, with that part picked; fails when the editor shows another part's settings.
   *  `from` = the quote it is opened from (the fixture's own when not given); null = from the Sections list. */
  open(entry: string, width: number, from?: string | null): Promise<void>;
  tab(name: string): Promise<void>;
  /** Save in the top bar, with the question it asks when a live funnel uses the section. */
  save(): Promise<void>;
  /** The stored part of a map entry's screen. */
  part(entry: string): Obj;
  /** Puts another part in its place; it keeps the question id, so `open` finds it. */
  setPart(entry: string, part: Obj): void;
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
  const ids = await loadFixture(call, fixture(), id => markOlderEngine(db, id));
  const browser: Browser = await chromium.launch();
  const page = await browser.newPage(), writes: Editor["writes"] = [], errors: string[] = [];
  page.setDefaultTimeout(30_000); // Save loads the page again; the busy complete run needed more than 10 s
  page.on("pageerror", e => errors.push(e.message));
  // The old document still reports "load" until the reload commits. Arm the
  // wait before delivering the successful Use reply, even on the same URL.
  let reloading = false;
  let lookSave: Promise<void> | undefined;
  page.on("request", req => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) reloading = true;
  });
  page.on("load", () => { reloading = false; });
  // Leaving the editor sends one request with keepalive, the removal of an empty pop-up. It reaches a real server: 200 of 200
  // departures. This stand-in for the network goes with the page and handed on 4 of 200, so that one is handed on here.
  const sent = new Set<unknown>();
  await page.addInitScript(() => {
    const { fetch } = globalThis as any;
    (globalThis as any).fetch = (url: any, init?: any) => fetch(url, init?.keepalive ? { ...init, headers: { ...init.headers, "x-test-keepalive": "1" } } : init);
  });
  page.on("requestfailed", req => {
    const url = new URL(req.url());
    if (sent.has(req) || url.origin !== ORIGIN || !url.pathname.endsWith("/dyn/l7/new-popup/remove") || !req.headers()["x-test-keepalive"]) return;
    sent.add(req);
    writes.push({ method: req.method(), path: url.pathname, body: req.postData() ?? "" });
    void request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
  });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml", body: PICTURE });
    const font = url.origin === ORIGIN && LEADGEN_FONT_FILES.get(url.pathname);
    if (font) return route.fulfill({ contentType: "font/woff2", body: Buffer.from(font, "base64") });
    if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    if (sent.has(req)) return route.abort();
    sent.add(req);
    if (req.method() !== "GET") writes.push({ method: req.method(), path: url.pathname, body: req.postData() ?? "" });
    const use = req.method() === "POST" && url.pathname === "/api/admin/leadgen/dyn/r6-m02/funnel-look" && req.postDataJSON().save;
    const answer = async () => {
      const res = await request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());
      if (use && res.ok && JSON.parse(body.toString()).ok === true) reloading = true;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    };
    const pending = answer();
    if (use) lookSave = pending;
    return pending;
  });
  const section = (entry: string) => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(ids.sections[entry]!) as Obj).content_json) as { components: Obj[] };
  return {
    part: entry => section(entry).components[1]!,
    setPart(entry, part) {
      const content = section(entry);
      content.components[1] = part;
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), ids.sections[entry]!);
    },
    save: () => saveSection(page),
    db, ids, page, writes, errors, call,
    async open(entry, width, from = ids.quote) {
      await page.setViewportSize({ width, height: 1000 });
      await lookSave;
      if (reloading) await page.waitForEvent("load");
      await page.waitForLoadState("load");
      await page.goto(`${ORIGIN}/admin/leadgen/sections/${ids.sections[entry]}/edit${from ? `?quote_id=${from}` : ""}`);
      const part = JSON.parse((await call("GET", `/sections/${ids.sections[entry]}`)).text).content_json.components[1];
      // Pressed by script: at 375 Layers stands behind its own tab, and this is not a test of Layers.
      const press = (row: string) => page.locator(row).first().evaluate(el => (el as unknown as { click(): void }).click());
      // The pop-up, the exit offer, the account form, the answers table and the toast have a row of their own.
      const view = `[data-outline-view="${entry}"]`;
      let shown: string | null = null;
      // A press can come before the editor listens, so it is repeated for a while.
      for (let i = 0; i < 20 && shown !== entry; i++) {
        await press(`[data-outline-qid="${part.question_id}"] [data-outline-row]`);
        if (await page.locator(view).count()) await press(view);
        shown = await page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
        if (shown !== entry) await page.waitForTimeout(100);
      }
      if (shown !== entry) throw new Error(`the editor shows ${shown}, not ${entry}`);
    },
    async tab(name) { await page.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click(); },
    async stop() { await browser.close(); db.close(); },
  };
}
