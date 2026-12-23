// P05 refile, row screen-settings/look/show-as (REQUESTS.csv, S0's answer to line 2067): "Show as" is behaviour. dyn-l7-show-as
// proves that the choice is stored and shown again. This file proves what a visitor gets, in Chromium on the real visitor page
// with the product's own runtime: one placed section, once as a screen and once as a pop-up, nothing else changed between the two.
// The pop-up opens by a rule of the quote (after a second on the first screen). The rule stands in both runs.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { renderers } from "./helpers/dyn-look-base";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const ORIGIN = "https://p05.invalid";

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("Show as, on the visitor page", () => {
  let db: SqliteDb, browser: Browser, quote: Obj, first = "", notice = "", last = "";
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const { status, json } = await call(db, method, `/api/admin/leadgen${path}`, body);
    if (status >= 400) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 300)}`);
    return json;
  };
  beforeAll(async () => {
    db = createDb();
    const section = async (name: string) => String((await send("POST", "/sections", { section_name: name, activity: "Sample", vertical: "Sample",
      headline_text: name, subheadline_text: null, status: "active", continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "TextBlock", question_id: "q_text", props: { text: `Text of ${name}` } },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id);
    [first, notice, last] = [await section("First screen"), await section("Notice"), await section("Last screen")];
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "Sample", verticals: ["Sample"], status: "active" });
    const funnel = quote.funnels[0], { token } = await send("GET", `/dyn/looks-move/${funnel.public_id}/compare`);
    await send("POST", `/dyn/looks-move/${funnel.public_id}`, { token });
    await send("PUT", `/variants/${funnel.variants[0].public_id}`, { pages: [first, notice, last].map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES ((SELECT id FROM leadgen_quotes WHERE public_id = ?), 'popups', ?)")
      .run(quote.public_id, JSON.stringify({ rules: [{ id: "r1", popup: notice, trigger: { kind: "time_on_screen", seconds: 1 }, where: [first], once: false }] }));
    browser = await chromium.launch();
  }, 180_000);
  afterAll(async () => { await browser?.close(); db?.close(); });

  /** The visitor page of the funnel as it is stored now. */
  const visitor = async () => {
    const { today } = await renderers(), row = (sql: string, id: string) => db.prepare(sql).get(id) as Obj;
    const funnel = row("SELECT * FROM leadgen_funnels WHERE public_id = ?", quote.funnels[0].public_id);
    const version = row("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?", quote.funnels[0].variants[0].public_id);
    return today.page(await today.resolve(env(db).DB, { site_id: "p05", quote_id: funnel.quote_id, enabled: 1, settings_overrides_json: null }, funnel, version), null);
  };
  const scripts = new Map([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const]);
  const open = async (html: string, width: number): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(8_000);
    // Answered here, so nothing leaves this machine.
    await page.route("**/*", route => {
      const { origin, pathname } = new URL(route.request().url()), name = pathname.split("/").pop()!;
      if (origin !== ORIGIN) return route.abort();
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      // Without an answer Next waits; after "not found" the page gives up after 3.2 seconds, shows its error notice and starts the screen again.
      if (pathname === "/lg/attempt") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ funnel_attempt_id: "p05-visit" }) });
      const js = scripts.get(name) ?? [...scripts].find(([file]) => name.endsWith(".__HASH__.js") && file.startsWith(name.replace("__HASH__.js", "")))?.[1];
      return js === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: js });
    });
    await page.goto(`${ORIGIN}/`, { waitUntil: "load" });
    return page;
  };
  /** What stands on the page: the sections a visitor sees, and for the notice whether it lies in a dialog over the page. */
  const seen = async (page: Page) => {
    expect(await page.locator(".lg-runtime-notice").count(), "the page works, it shows no error notice").toBe(0);
    return onPage(page);
  };
  const onPage = (page: Page) => page.evaluate(([first, notice, last]) => {
    const w = globalThis as any, el = (id: string) => w.document.querySelector(`[data-lg-section-id="${id}"]`), box = (n: any) => n.getBoundingClientRect();
    const shown = (n: any) => !!n && n.checkVisibility({ visibilityProperty: true }) && box(n).height > 0;
    const it = el(notice), dialog = it?.closest('[role="dialog"]'), names = { [first]: "first", [notice]: "notice", [last]: "last" };
    const back = dialog?.querySelector(".lg-dyn-popup-backdrop"), top = w.document.elementFromPoint(w.innerWidth / 2, box(it).top + box(it).height / 2);
    return { shown: [first, notice, last].filter(id => shown(el(id))).map(id => names[id]),
      dialog: !!dialog && shown(it) && { modal: dialog.getAttribute("aria-modal"), fixed: w.getComputedStyle(dialog).position === "fixed",
        coversPage: !!back && box(back).width >= w.innerWidth && box(back).height >= w.innerHeight, onTop: it.contains(top) } };
  }, [first, notice, last] as [string, string, string]);
  const POPUP = { shown: ["first", "notice"], dialog: { modal: "true", fixed: true, coversPage: true, onTop: true } };
  const next = async (page: Page, id: string) => {
    await page.locator(`[data-lg-section-id="${id}"] [data-lg-continue]`).first().click();
    await page.waitForTimeout(1_000);
  };
  /** The write of the control: display_mode of the section (binding in look/map/screen-settings.json). */
  const showAs = (mode: "screen" | "popup") => send("PATCH", `/sections/${notice}`, { display_mode: mode });

  it.each([390, 1280])("the same section as a screen and as a pop-up at %i: a step of its own, then a dialog over the first screen and no step any more", async width => {
    await showAs("screen");
    let page = await open(await visitor(), width);
    await page.waitForTimeout(2_500); // past the second of the rule
    expect(await seen(page), "a screen: the first screen stands alone, no dialog opens").toEqual({ shown: ["first"], dialog: false });
    await next(page, first);
    expect(await seen(page), "a screen: Next shows it in the page").toEqual({ shown: ["notice"], dialog: false });
    await next(page, notice);
    expect(await seen(page), "a screen: Next goes on").toEqual({ shown: ["last"], dialog: false });
    await page.close();

    await showAs("popup");
    page = await open(await visitor(), width);
    expect((await seen(page)).shown, "a pop-up: not there at first").toEqual(["first"]);
    await page.waitForTimeout(2_500);
    expect(await seen(page), "a pop-up: a dialog over the first screen").toEqual(POPUP);
    await page.locator("[data-lg-dyn-popup-x]").click();
    await page.waitForTimeout(1_000);
    expect(await seen(page), "closed: the first screen is still there").toEqual({ shown: ["first"], dialog: false });
    await next(page, first);
    expect(await seen(page), "a pop-up is no step: Next goes to the last screen").toEqual({ shown: ["last"], dialog: false });
    await page.close();
  }, 90_000);

  it("planted: a page that loses the setting shows no pop-up", async () => {
    await showAs("popup");
    const html = await visitor(), without = html.replaceAll('"display_mode":"popup"', '"display_mode_lost":"popup"');
    expect(without, "the setting is on the page").not.toBe(html);
    const page = await open(without, 390);
    await page.waitForTimeout(2_500);
    expect(await seen(page)).not.toEqual(POPUP);
    await page.close();
  }, 60_000);
});
