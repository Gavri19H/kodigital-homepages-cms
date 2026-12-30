import { studioControl } from "./helpers/part-style";
// Card 025's loading bar, set by hand (S0 row 3426): Words and percent, Percent, Exact bar height. In the real editor in Chromium over a fresh in-memory
// database: pressed, on the canvas, Undo, saved, on the visitor's page, opened again, and back to nothing stored.
// How it is drawn in every place and with every look: dyn-look-b3-loading-bar-under.test.ts.
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the loading bar in the editor, at %i", width => {
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, variant = "", screen = "";
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeEach(async () => {
    browser = await chromium.launch({ args: browserArgs }); // one each: on this Mac it ends with its last page
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const bindings = { ...env(db), CACHE: kv };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {} } as never);
      await Promise.all(later);
      return res;
    };
    const here = await send("POST", "/sections", { section_name: "New section", headline_text: "New section", activity: "quote_funnel", vertical: "finance",
      continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "LoadingSteps", question_id: "q_load", id: "q_load", props: { steps: ["Reading the answers"], fill: { seconds: 60 } }, look: { chart_label: { "text.colour": "#7a90ab" } } },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    screen = here.public_id;
    const quote = await send("POST", "/quotes", { quote_name: "Loading quote", funnel_name: "Loading funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    variant = quote.funnels[0].variants[0].id;
    await send("PUT", `/variants/${variant}`, { sections: [{ section_id: here.id }] });
    await markNewerEngine(db, quote.funnels[0].public_id);
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(20_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { d.accept().catch(() => {}); }));
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${screen}/edit?quote_id=${quote.public_id}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500); // the panels read their records first
  }, 60_000);
  afterEach(async () => { await browser?.close(); db?.close(); });

  const rows = { words: "part-loading-steps/style/words-and-percent", percent: "part-loading-steps/style/percent", height: "part-loading-steps/style/exact-bar-height", look: "part-loading-steps/style/look" };
  const row = (name: keyof typeof rows) => page.locator(`[data-insp-control="${rows[name]}"]`);
  const press = (name: keyof typeof rows, option: string) => studioControl(row(name)).pick(option);
  const type = async (px: string) => { await row("height").locator("input").fill(px); await row("height").locator("input").blur(); };
  const pressed = async () => Promise.all((["words", "percent"] as const).map(n => studioControl(row(n)).selected().then(words => words.join(","))));
  const open = async () => {
    await page.locator('[data-outline-qid="q_load"] [data-outline-row="part"]').first().click();
    await page.locator('[data-insp-entry="part-loading-steps"] [data-insp-tab-btn="Style"]').click();
    // T115 splits the bar controls across Style disclosures.
    for (const key of ["percent", "words", "height", "look"] as const) await studioControl(row(key)).reveal();
  };
  /** Which of the two lines stands first, and how the percent is written beside its words. */
  const drawn = (list: any) => {
    const w = list.ownerDocument.defaultView, at = (q: string) => list.querySelector(q), top = (q: string) => at(q).getBoundingClientRect().top;
    const css = w.getComputedStyle(at("[data-lg-step-status]"));
    return { first: top("[data-lg-step-track]") < top("[data-lg-step-label]") ? "bar" : "words", weight: css.fontWeight, dark: css.color === w.getComputedStyle(list).color, bar: at("[data-lg-step-track]").getBoundingClientRect().height };
  };
  const canvas = () => page.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-loading-steps]").first().evaluate(drawn);
  const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as Obj).content_json).components.find((c: Obj) => c.question_id === "q_load").props;
  const save = async () => {
    const done = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(screen));
    await page.locator("#lg-section-save").click();
    expect((await done).status()).toBe(200);
  };
  const visitor = async () => {
    const { preview } = await send("POST", `/variants/${variant}/preview`, { mode: "all", width }), tab = await context.newPage();
    await tab.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>${preview.css}</style>${preview.pages[0].html ?? preview.pages[0]}`, { waitUntil: "domcontentloaded" });
    try { return await tab.locator("[data-lg-loading-steps]").first().evaluate(drawn); } finally { await tab.close(); }
  };

  it("set, undone, saved, opened again and taken back", async () => {
    const plain = { first: "words", weight: "400", dark: false, bar: 6 }, card = { first: "bar", weight: "700", dark: true, bar: 8 };
    const before = stored(), soon = (read: () => Promise<unknown>, want: unknown, message: string) => expect.poll(read, { message, timeout: 8_000 }).toEqual(want);
    await open();
    expect(await pressed()).toEqual(["Above the bar", "Like the words"]);
    await soon(canvas, plain, "canvas, untouched");
    expect(await visitor(), "page, untouched").toEqual(plain);

    await press("words", "Under the bar");
    await soon(canvas, { ...plain, first: "bar" }, "canvas, Under the bar");
    await type("8");
    await soon(canvas, { ...plain, first: "bar", bar: 8 }, "canvas, 8 px");
    await press("percent", "Bold and dark");
    await soon(canvas, card, "canvas, all three");
    await page.locator('[data-studio-act="undo"]').first().evaluate(b => (b as unknown as { click(): void }).click()); // it stands in a menu
    await soon(canvas, { ...plain, first: "bar", bar: 8 }, "canvas, one Undo");
    await press("percent", "Bold and dark");
    await soon(canvas, card, "canvas, set again");

    await Promise.all([waitForSectionSaved(page, 20_000, true), save()]);
    expect(stored().bars).toEqual({ words: "under", height_px: 8, percent: "bold_dark" });
    expect(await visitor(), "page, saved").toEqual(card);
    await page.reload();
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500);
    await open();
    expect(await pressed(), "opened again").toEqual(["Under the bar", "Bold and dark"]);
    expect(await row("height").locator("input").inputValue(), "opened again, the height").toBe("8");

    // A ring has no bar: its two rows go away, the percent stays.
    await press("look", "Ring");
    await expect.poll(() => row("words").isVisible()).toBe(false);
    expect(await row("height").isVisible()).toBe(false);
    expect(await row("percent").isVisible()).toBe(true);
    await press("look", "Bar under label");
    await expect.poll(() => row("words").isVisible()).toBe(true);

    await type("");
    await press("words", "Above the bar");
    await press("percent", "Like the words");
    await soon(canvas, plain, "canvas, taken back");
    await save();
    const { bars = {}, look, ...rest } = stored();
    expect([bars, look ?? "bar_under_label", rest], "nothing of the three is left").toEqual([{}, "bar_under_label", before]);
    expect(await visitor(), "page, taken back").toEqual(plain);
  }, 120_000);
});
