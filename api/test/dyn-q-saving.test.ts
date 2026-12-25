// What the funnel editor must keep when a person saves, written from the demands S1, S3 and S4 before the repair.
// Real controls in Chromium over a fresh in-memory database; the stored rows and a reload are the proof.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test", API = "/api/admin/leadgen";
type Obj = Record<string, any>;

let db: SqliteDb, ask: (path: string, init: RequestInit) => Promise<Response>;
let browser: Browser, context: BrowserContext, page: Page, quote: Obj;
/** Every write the page sent, in order; `hold` lets a test answer one of them itself. */
let writes: string[] = [], hold: ((route: Route, answer: () => Promise<void>) => Promise<void> | undefined) | null = null;

async function send(method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await ask(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as Obj;
}

async function start(width: number) {
  writes = []; hold = null;
  ensureDynamicRegistered();
  db = createDb();
  addSite(db, "main", "Main", "finance");
  const { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  ask = async (path, init) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const section = (section_name: string, more: Obj = {}) => send("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
    headline_text: section_name, status: "active", continue_mode: "button", content_json: { components: [
      { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] }, ...more });
  const day = await section("Your day"), popup = await section("Wait a moment", { display_mode: "popup" });
  quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: day.id }] });
  const { token } = await send("GET", `/dyn/looks-move/${quote.funnels[0].public_id}/compare`).catch(() => ({ token: null }));
  if (token) await send("POST", `/dyn/looks-move/${quote.funnels[0].public_id}`, { token });
  await send("PUT", `/dyn/l7/settings?quote=${quote.public_id}`, { rules: [{ id: "abcdefgh", popup: popup.public_id, trigger: { kind: "leave" }, where: [], once: true }] });
  context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  context.setDefaultTimeout(20_000);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    const answer = async () => {
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    };
    if (req.method() !== "PUT") return answer();
    writes.push(url.pathname);
    return hold?.(route, answer) ?? answer();
  });
  page = await context.newPage();
  page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
}
const stop = async () => { await context?.close(); db?.close(); };

const top = () => page.locator("#lg-variant-save");
const said = async () => ({ ok: await page.locator("#lg-quote-ok:visible").allInnerTexts(), error: (await page.locator("#lg-quote-error:visible").allInnerTexts()).join() });
/** What the browser asks the page before it leaves. */
const asksToStay = () => page.evaluate(() => !(globalThis as any).dispatchEvent(new (globalThis as any).Event("beforeunload", { cancelable: true })));
const stored = (area: string): Obj | null => {
  const row = db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = ?").get(area) as { json: string } | undefined;
  return row ? JSON.parse(row.json) as Obj : null;
};
async function open(tab?: string) {
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit${tab ? "#tab=" + tab : ""}`);
  await page.locator(`.lg-qpanel.active[data-panel="${tab ?? "builder"}"]`).waitFor({ state: "attached" });
}
/** Opens the tab and waits until its script put it on the top Save's list, or, before there was one, its fields are on. */
async function show(tab: string) {
  await page.locator(`.lg-qtab[data-tab="${tab}"]`).click();
  await page.locator({ "dyn-variables": "[data-l1-new-timer]:enabled", "dyn-popups": '[data-l7-rule] [name="once"]:enabled', "dyn-connectors": "[data-l11-add]:enabled",
    "dyn-flow": "[data-l12-screen]" }[tab] ?? `[data-panel="${tab}"]`).first().waitFor({ state: "attached" });
  if (tab === "dyn-flow") await page.locator("[data-l12-flow] > fieldset:not([disabled])").waitFor({ state: "attached" });
}
const pressAndWait = async () => { await top().click(); await expect.poll(async () => { const s = await said(); return (s.ok.length > 0 || s.error !== "") && await top().isEnabled(); }).toBe(true); };

const flowRow = () => JSON.stringify(stored("flow"));
const palette = () => (JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels").get() as { theme_json: string | null }).theme_json ?? "{}") as Obj).palette ?? {};
const isStored = async (want: () => unknown, value: unknown, why: string) => expect.poll(want, { message: why, timeout: 5000 }).toEqual(value);

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("saving in the funnel editor", () => {
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(() => start(1280));
  afterEach(stop);

  describe("S1: a theme colour that is emptied is saved as empty, and its swatch shows the design's own colour after a reload", () => {
    it.each(["accent", "brand_primary", "page_background"])("%s", async role => {
      const reset = page.locator(`[data-role-reset="${role}"]`), row = page.locator('[data-panel="themes"] details').filter({ has: reset });
      const swatch = () => page.locator(`[data-role-pick="${role}"][data-role-pick-for="palette.${role}"]`).evaluate((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor);
      const enter = async () => { await open("themes"); await row.locator("summary").click(); await reset.waitFor(); };
      await enter();
      const own = await swatch();
      await row.locator(`[data-role-pick="error"]`).click();
      await pressAndWait();
      expect(palette()[role], "set-up: a colour is stored").toBe("error");
      await enter();
      expect(await asksToStay(), "set-up: nothing is open").toBe(false);
      await reset.click();
      expect.soft(await asksToStay(), "emptying is a change").toBe(true);
      expect(await top().isEnabled(), "Save is active").toBe(true);
      const before = writes.length;
      await pressAndWait();
      expect.soft(writes.length, "Save sends it").toBeGreaterThan(before);
      expect(palette()[role] ?? "", "stored empty").toBe("");
      await enter();
      expect(await swatch()).toBe(own);
    }, 120_000);
  });

  describe("S4: a change of the test visits or test links is sent and stored, and 'Saved.' is never said when nothing was sent", () => {
    const TOGGLES = ["Treat every visit as a test", "Mark as a test visit", "Reset progress, answers & timers"];
    const toggle = (name: string) => page.locator('[data-insp-control^="scr-test-links/"]').getByLabel(name, { exact: true });
    const enter = async () => { await open(); await show("dyn-flow"); await toggle(TOGGLES[0]!).waitFor(); };
    it.each(TOGGLES)("%s", async name => {
      await enter();
      const was = await toggle(name).isChecked(), row = flowRow();
      await toggle(name).click();
      expect(await toggle(name).isChecked(), "set-up: the switch turned").toBe(!was);
      await pressAndWait();
      expect.soft({ sent: writes.length > 0, said: (await said()).ok }, "sent, and only then Saved.").toEqual({ sent: true, said: ["Saved."] });
      expect.soft(flowRow(), "the stored record changed").not.toBe(row);
      await enter();
      await expect.poll(() => toggle(name).isChecked(), { message: "after a reload", timeout: 5000 }).toBe(!was);
    }, 60_000);
    it("Save pressed with nothing changed does not say 'Saved.'", async () => {
      await enter();
      if (await top().isEnabled()) await top().click();
      await page.waitForTimeout(1500);
      expect(writes, "set-up: nothing was sent").toEqual([]);
      expect((await said()).ok.join()).not.toContain("Saved.");
    }, 60_000);
  });

  describe("S3: a dialog opened while a slow Save runs stays open with its text when the answer comes", () => {
    interface Dialog { root: string; field: string; text: string; before?(): Promise<unknown>; open(): Promise<unknown> }
    const DIALOGS: Record<string, Dialog> = {
      "a connector": { root: "[data-l11-editor]", field: '[name="url"]', text: "https://second.invalid/events", before: () => connector("https://first.invalid/events"),
        async open() { await page.locator("[data-l11-add]").click(); await page.locator('[data-l11-choice="web"]').click(); } },
    };
    async function connector(url: string) {
      await show("dyn-connectors");
      await page.locator("[data-l11-add]").click();
      await page.locator('[data-l11-choice="web"]').click();
      await page.locator('[data-l11-editor] [name="url"]').fill(url);
      await page.locator("[data-l11-done]").click();
    }
    it.each(Object.keys(DIALOGS))("%s", async kind => {
      const dialog = DIALOGS[kind]!, field = page.locator(dialog.root).locator(dialog.field).first();
      context.setDefaultTimeout(6000);
      await open();
      await type("Open all day");
      await dialog.before?.();
      const waiting: (() => void)[] = [];
      hold = (_, answer) => new Promise<void>(done => { waiting.push(() => { void answer().then(done); }); });
      await top().click();
      await expect.poll(() => waiting.length, { message: "set-up: the Save waits" }).toBeGreaterThan(0);
      await dialog.open();
      await field.fill(dialog.text);
      expect(await said(), "set-up: no answer yet").toEqual({ ok: [], error: "" });
      hold = null;
      waiting.forEach(go => go());
      await expect.poll(async () => { const s = await said(); return s.ok.length > 0 || s.error !== ""; }, { message: "set-up: the answer came", timeout: 10_000 }).toBe(true);
      await page.waitForTimeout(1000);
      expect(tagline(), "set-up: the Save was stored").toBe("Open all day");
      expect(await field.isVisible(), "the dialog is still open").toBe(true);
      expect(await field.inputValue(), "with its text").toBe(dialog.text);
    }, 60_000);
  });
});

async function type(text: string) {
  await page.locator('[data-frame-key="header.tagline"]').first().evaluate((field: any, value) => {
    field.value = value;
    for (const kind of ["input", "change"]) field.dispatchEvent(new field.ownerDocument.defaultView.Event(kind, { bubbles: true }));
  }, text);
}
function tagline(): unknown {
  const { frame_config_json } = db.prepare("SELECT frame_config_json FROM leadgen_funnels").get() as { frame_config_json: string | null };
  return (JSON.parse(frame_config_json ?? "{}") as Obj).header?.tagline;
}
