// The bar over the funnel editor's tabs (design F23/F24, proto-1280-quote.png, proto-375-quote.png), in the real editor in Chromium.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { launch, quoteEditor, type QuoteEditor } from "./helpers/quote-editor-page";
import { addSite, hasSqlite } from "./helpers/x06-a2-sqlite";

const KEYS = ["builder", "templates", "themes", "ab", "activation", "analytics", "dyn-variables", "dyn-flow", "dyn-popups", "dyn-connectors"];
const LONG = "Harbour walking challenge for the early summer with a second landing page and a long name";
const PICTURES = process.env.QBAR_PICTURES;
let browser: Browser, editor: QuoteEditor;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("the funnel editor's bar, at %i", width => {
  beforeAll(async () => { browser = await launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => { editor = await quoteEditor(browser, width); });
  afterEach(async () => { await editor?.stop(); });
  const at = (selector: string) => editor.page.locator(selector);
  const picture = async (name: string) => { if (PICTURES) await editor.page.screenshot({ path: `${PICTURES}/${name}-${width}.png` }); };
  /** The bar's parts as they stand: rows from top to bottom, each from left to right. */
  const bar = () => editor.page.evaluate(() => {
    const w = globalThis as any, head = w.document.querySelector(".lg-editor-head");
    const parts = [...head.children].filter((el: any) => el.getBoundingClientRect().height > 0).map((el: any) => {
      const b = el.getBoundingClientRect(), look = w.getComputedStyle(el);
      return { words: el.innerText.trim().split("\n")[0], x: b.left, right: b.right, mid: b.top + b.height / 2, h: b.height, radius: look.borderRadius, cut: el.scrollWidth > el.clientWidth + 1 };
    });
    const rows: any[][] = [];
    for (const part of parts) (rows.at(-1) && Math.abs(rows.at(-1)![0].mid - part.mid) < 8 ? rows.at(-1)! : (rows.push([]), rows.at(-1)!)).push(part);
    return { rows, sideways: w.document.documentElement.scrollWidth > w.innerWidth, wide: w.innerWidth };
  });
  const orderly = (seen: Awaited<ReturnType<typeof bar>>) => {
    expect(seen.sideways).toBe(false);
    for (const row of seen.rows) row.forEach((part, i) => {
      expect(part.cut, part.words + " is whole").toBe(false);
      expect(part.x, part.words + " after its neighbour").toBeGreaterThanOrEqual(i ? row[i - 1].right : 0);
      expect(part.right).toBeLessThanOrEqual(seen.wide);
    });
  };

  it("‹ Quotes, the name, the state; then ▶ Preview, Publish, Save; what has no place is behind ⋯", async () => {
    addSite(editor.db, "second", "Second", "finance");
    for (const site of ["main", "second"]) editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT ?, id, 1, 'harbour' FROM leadgen_quotes").run(site);
    await editor.open();
    const seen = await bar(), parts = seen.rows.flat(), words = parts.map(part => part.words);
    await picture("bar");
    expect(words.slice(0, 3)).toEqual(["‹ Quotes", "Harbour quote", "active"]);
    expect(words.slice(-4)).toEqual(["⋯", "▶ Preview", "Publish", "Save"]);
    expect(words).toHaveLength(8);
    expect(parts.slice(-3).map(part => [part.h, part.radius])).toEqual([[25, "7px"], [25, "7px"], [23, "7px"]]);
    const check = at(".lg-editor-head [data-checklist-show]");
    expect((await check.boundingBox())!.height).toBe(25);
    expect(await check.evaluate((el: any) => { const c = (globalThis as any).getComputedStyle(el); return [c.fontSize, c.borderRadius]; })).toEqual(["11.5px", "7px"]);
    if (width === 1280) expect(seen.rows).toHaveLength(1); else expect(seen.rows.length).toBeLessThanOrEqual(3);
    orderly(seen);
    await at(".lg-editor-head .builder-context > summary").click();
    for (const inside of ["#lg-site-select", "#lg-quote-rename", "[data-quote-activity]", ".builder-navigation", ".lg-editor-pubid"]) {
      expect(await at(".builder-context " + inside).first().isVisible(), inside).toBe(true);
    }
    const box = (await at(".builder-context > .builder-pop").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await picture("more");
    await at("#lg-publish-goto").click();
    expect(await at(".lg-qpanel.active").getAttribute("data-panel")).toBe("activation");
    expect(editor.errors).toEqual([]);
  }, 60_000);

  it("every control behind ⋯ works and is whole; Publish leads to today's own way and its question, with two sites", async () => {
    addSite(editor.db, "second", "Second", "finance");
    const entry = await editor.send("POST", "/sections", { section_name: "Entry", activity: "quote_funnel", vertical: "finance", headline_text: "Entry", status: "active",
      continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "q_go", props: { label: "Go" } }] } });
    await editor.send("POST", `/quotes/${editor.quote.id}/shared-page`, { name: "Entry", sections: [{ section_id: entry.id }] });
    for (const site of ["main", "second"]) editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT ?, id, 1, 'harbour' FROM leadgen_quotes").run(site);
    await editor.open();
    const menu = at(".lg-qbar > .builder-context"), more = menu.locator(":scope > summary"), pop = menu.locator(":scope > .builder-pop");
    await more.click();
    expect(await at("#lg-site-select option").allInnerTexts()).toHaveLength(3);
    for (const site of ["main", "second"]) { await at("#lg-site-select").selectOption(site); expect(await at("#lg-site-select").inputValue()).toBe(site); }
    await pop.locator(".builder-why > summary").click();
    await pop.locator(".builder-navigation > summary").click();
    expect(await pop.locator(".builder-navigation a").first().getAttribute("href")).toMatch(/^\/admin\//);
    await at("#lg-quote-rename").click();
    const cut = await pop.evaluate((el: any) => { const w = globalThis as any; return [...el.querySelectorAll("a,button,select,input,summary,span")].filter((x: any) => {
      const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > w.innerWidth + 1); }).map((x: any) => x.outerHTML.slice(0, 90)); });
    expect(cut, "cut off at the side").toEqual([]);
    const last = pop.locator(".lg-editor-pubid");
    await last.scrollIntoViewIfNeeded();
    const foot = (await last.boundingBox())!;
    expect(foot.y + foot.height, "the last line can be reached").toBeLessThanOrEqual(900);
    await picture("more-open");
    await at("#lg-quote-rename-input").fill("Harbour renamed");
    await at("#lg-quote-rename-save").click();
    await expect.poll(() => at("#lg-quote-title").innerText()).toBe("Harbour renamed");
    await editor.open();
    await at("#lg-publish-goto").click();
    await at("[data-site-slug]:visible").first().fill("harbour-new");
    editor.writes.length = 0;
    await at("[data-save-activation]:visible").first().click();
    await at("#lg-publish-confirm").waitFor();
    expect(await at("#lg-publish-confirm-title").innerText()).toBe("Before publishing this live funnel");
    expect(editor.writes, "asked before anything is sent").toEqual([]);
    await picture("publish");
    await at("[data-publish-cancel]").click();
    expect(await at("#lg-publish-confirm").isVisible()).toBe(false);
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("a long name, an archived quote and no screen: whole, in order, and Preview says what to do", async () => {
    editor.db.prepare("UPDATE leadgen_quotes SET quote_name = ?, status = 'archived'").run(LONG);
    editor.db.prepare("DELETE FROM leadgen_funnel_variant_sections").run();
    editor.db.prepare("DELETE FROM leadgen_funnel_page_slots").run();
    await editor.open();
    const seen = await bar();
    await picture("long");
    orderly(seen);
    expect(seen.rows.flat().map(part => part.words)).toEqual(expect.arrayContaining([LONG, "archived"]));
    await at("#lg-quote-preview").click();
    expect(await at("#lg-quote-error").innerText()).toBe("Add a screen first, then open Preview.");
  }, 60_000);

  it("every old address, #tab= and ?tab=", async () => {
    const opened: string[] = [];
    for (const key of KEYS) for (const query of ["#tab=", "?tab="]) {
      await editor.open(query + key);
      if (await at(".lg-qpanel.active").getAttribute("data-panel") !== key) opened.push(query + key);
    }
    expect(opened, "addresses that open another tab").toEqual([]);
  }, 120_000);

  it("▶ Preview opens the Studio's own overlay for this quote, saves nothing, and closes", async () => {
    await editor.open();
    editor.writes.length = 0;
    await at("#lg-quote-preview").click();
    const studio = editor.page.frameLocator("iframe.lg-quote-preview"), overlay = studio.locator("[data-preview-overlay]");
    await overlay.locator('[data-overlay-page="phone"] iframe').waitFor();
    expect(await overlay.locator("[data-overlay-name]").innerText()).toBe("Harbour quote");
    expect(await overlay.locator("[data-overlay-theme] option:checked").innerText()).toContain("Harbour quote ·");
    expect(await overlay.locator("[data-overlay-page] iframe").count()).toBe(2);
    await overlay.frameLocator('[data-overlay-page="phone"] iframe').getByText("Your day").first().waitFor();
    await editor.page.waitForTimeout(500);
    await picture("preview");
    await overlay.locator("[data-overlay-replay]").click();
    expect(editor.writes.filter(write => !/\/(preview|check-save)$/.test(write)), "only drawn and checked").toEqual([]);
    await editor.page.keyboard.press("Escape");
    await at("iframe.lg-quote-preview").waitFor({ state: "detached" });
    expect(await editor.page.evaluate(() => (globalThis as any).document.activeElement.id)).toBe("lg-quote-preview");
    await at("#lg-quote-preview").click();
    await overlay.locator("[data-overlay-close]").click();
    await at("iframe.lg-quote-preview").waitFor({ state: "detached" });
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("‹ Quotes asks first when something is not saved, and goes to the list when nothing is", async () => {
    const asked: string[] = [];
    editor.page.on("dialog", dialog => { asked.push(dialog.type()); });
    await editor.open();
    await at('.lg-qareas [data-tab-area="logic"]').click();
    await at("[data-l1-new-timer]").click();
    await at("[data-l1-timer-editor]").getByLabel("Timer name").fill("Harbour offer");
    await at(".lg-editor-head > a").click();
    await editor.page.waitForURL("**/admin/leadgen/quotes");
    expect(asked).toEqual(["beforeunload"]);
    await editor.open();
    await at(".lg-editor-head > a").click();
    await editor.page.waitForURL("**/admin/leadgen/quotes");
    expect(asked).toHaveLength(1);
  }, 60_000);
});
