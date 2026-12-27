// B5 · "no way from the board to the section placed there" (operator cards 001 and 006; S0, 23 Dec). The approved prototype's
// board has a pencil, "Edit screen", on every placed section. In the real quote editor in Chromium over a fresh in-memory
// database; every request is answered here. Made-up names only.
//   Pencil   each placed section opens its own editor; a place that shows one of two sections asks which one.
//   Placed   "Open in the editor" opens the section just placed, not a new blank one.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the board opens the section placed there, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, quote: Obj;
  let first: Obj, day: Obj, night: Obj, spare: Obj;
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => {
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
    const section = (section_name: string) => send("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
      headline_text: section_name, status: "active", continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    [first, day, night, spare] = [await section("First screen"), await section("Your day"), await section("Your night"), await section("Your week")];
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width === 390, serviceWorkers: "block" });
    context.setDefaultTimeout(10_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
  });
  afterEach(async () => { await context?.close(); db?.close(); });

  const variant = () => quote.funnels[0].variants[0].id as string;
  const funnel = () => quote.funnels[0].public_id as string;
  const board = async () => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit`);
    await page.locator("[data-funnel-col]").first().waitFor();
    await page.waitForTimeout(1_000); // the board binds its presses
  };
  const back = async () => { await page.goBack(); await page.locator("[data-funnel-col]").first().waitFor(); await page.waitForTimeout(1_000); };
  const editor = async (of: Obj) => {
    await page.waitForURL(url => url.pathname === `/admin/leadgen/sections/${of.public_id}/edit`);
    await page.locator("[data-outline-path]").first().waitFor();
    return new URL(page.url()).searchParams;
  };
  const pencil = (scope: string, nth = 0) => page.locator(`${scope} [data-sec-chip] [title="Edit screen"]`).nth(nth);

  it("Pencil: a section on the shared page, one on a funnel page, and a place with two sections", async () => {
    await send("PUT", `/quotes/${quote.id}/shared-page`, { sections: [{ section_id: first.id }] });
    await send("PUT", `/variants/${variant()}`, { pages: [
      { slots: [{ kind: "fixed", section_id: day.public_id }] },
      { slots: [{ kind: "ab", allocations: [{ section_id: day.public_id, bp: 5000 }, { section_id: night.public_id, bp: 5000 }] }] }] });
    await board();
    expect(await page.locator('[data-sec-chip] [title="Edit screen"]').count(), "one pencil on each placed section").toBe(3);

    await pencil("[data-shared-col]").click();
    expect((await editor(first)).get("quote_id")).toBe(quote.public_id);
    await back();

    await pencil("[data-funnel-col]").click();
    const from = await editor(day);
    expect([from.get("quote_id"), from.get("funnel")]).toEqual([quote.public_id, funnel()]);
    await back();

    await pencil("[data-funnel-col]", 1).focus();
    await page.keyboard.press("Enter");
    const choices = page.locator("[data-template-menu] [role=menuitem]");
    expect(await choices.allInnerTexts(), "which of the two").toEqual(["Your day", "Your night"]);
    await choices.nth(1).click();
    expect((await editor(night)).get("funnel")).toBe(funnel());
  }, 90_000);

  it("Placed: a section placed a moment ago has its pencil, and Open in the editor opens it", async () => {
    await send("PUT", `/variants/${variant()}`, { pages: [{ slots: [] }] });
    await board();
    const card = page.locator("[data-funnel-col] [data-page-card]").filter({ visible: true }).first();
    const number = card.locator(".lg-page-num");
    if (width === 390) await number.tap();
    else await number.hover();
    await card.locator("[data-add-section]").click();
    await page.locator("[data-template-menu] [role=menuitem]", { hasText: "Your week" }).click();
    await page.locator("[data-funnel-col] [data-sec-chip]").first().waitFor();
    await pencil("[data-funnel-col]").waitFor();
    await page.evaluate(() => (globalThis as any).window.__LG_INSPECTOR__.screens?.open("fn-board"));
    await page.locator('[data-insp-control="fn-board/funnel/btns-7"] button', { hasText: "Open in the editor" }).click();
    await editor(spare);
  }, 60_000);
});
