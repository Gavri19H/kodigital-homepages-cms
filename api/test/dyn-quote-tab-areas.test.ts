// R8-045 (a): two levels of tabs in the funnel editor (design F23, proto-1280-quote.png). Five areas in build order, under them
// the tabs of the open one; today's keys, links and jumps stay. In the real editor in Chromium at 390 and 1280.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { launch, quoteEditor, type QuoteEditor } from "./helpers/quote-editor-page";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

/** The design's order: area, then [key of the link, words on the tab]. */
const AREAS: Record<string, [string, string][]> = {
  Screens: [["builder", "Board"]],
  Look: [["templates", "Templates"], ["themes", "Themes"]],
  Logic: [["dyn-variables", "Variables"], ["dyn-flow", "Flow"], ["dyn-popups", "Pop-ups"]],
  Data: [["dyn-connectors", "Connectors"]],
  Launch: [["ab", "A/B"], ["activation", "Activation"], ["analytics", "Analytics"]],
};
const ALL = Object.entries(AREAS).flatMap(([area, tabs]) => tabs.map(([key]) => [area, key] as const));
let browser: Browser, editor: QuoteEditor;

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("two levels of tabs, at %i", width => {
  beforeAll(async () => { browser = await launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeEach(async () => { editor = await quoteEditor(browser, width); });
  afterEach(async () => { await editor?.stop(); });

  const areas = () => editor.page.locator(".lg-qareas button");
  const area = (name: string) => editor.page.locator(`.lg-qareas [data-tab-area="${name.toLowerCase()}"]`);
  /** What a person sees: the chosen area, the tabs under it, and the one panel that is open. */
  const seen = () => editor.page.evaluate(() => {
    const d = (globalThis as any).document, shown = (el: any) => el.getClientRects().length > 0;
    return {
      area: [...d.querySelectorAll(".lg-qareas [aria-current=true]")].map((b: any) => b.textContent),
      tabs: [...d.querySelectorAll(".lg-qtabs .lg-qtab")].filter(shown).map((b: any) => b.textContent),
      panel: [...d.querySelectorAll(".lg-qpanel.active")].map((p: any) => p.getAttribute("data-panel")),
    };
  });
  const expected = (name: string, key: string) => ({ area: [name], tabs: AREAS[name]!.length > 1 ? AREAS[name]!.map(([, words]) => words) : [], panel: [key] });
  const mark = (selector: string) => editor.page.locator(selector).getAttribute("data-mark");
  const noSideways = async () => expect(await editor.page.evaluate(() => {
    const d = (globalThis as any).document;
    return [...d.querySelectorAll(".lg-qareas,.lg-qtabs")].filter((nav: any) => nav.scrollWidth > nav.clientWidth + 1 || nav.getBoundingClientRect().right > (globalThis as any).innerWidth + 1).map((nav: any) => nav.className);
  }), "no row is wider than the screen").toEqual([]);

  it("the five areas in the design's order; each opens its first tab, and again the one left open there", async () => {
    await editor.open();
    expect(await areas().allInnerTexts()).toEqual(Object.keys(AREAS));
    expect(await seen()).toEqual(expected("Screens", "builder"));
    for (const [name, tabs] of Object.entries(AREAS)) {
      await area(name).click();
      expect(await seen()).toEqual(expected(name, tabs[0]![0]));
      await noSideways();
      if (width === 390) expect((await area(name).boundingBox())!.height, "a finger finds it").toBeGreaterThanOrEqual(34);
    }
    await editor.page.locator('.lg-qtab[data-tab="analytics"]').click();
    await area("Look").click();
    await area("Launch").click();
    expect(await seen()).toEqual(expected("Launch", "analytics"));
    expect(await areas().evaluateAll(all => all.map((b: any) => b.getAttribute("data-mark"))), "opening marks nothing").toEqual([null, null, null, null, null]);
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("every old #tab= link opens its tab under its area; an unknown one stays on the Board", async () => {
    for (const [name, key] of ALL) {
      await editor.open("#tab=" + key);
      await expect.poll(seen, { message: key }).toEqual(expected(name, key));
    }
    await editor.open("#tab=dyn-gone");
    expect(await seen()).toEqual(expected("Screens", "builder"));
  }, 120_000);

  it("a jump from the page, a reload and the browser's Back land on the same tab", async () => {
    await editor.open();
    await editor.page.locator("[data-goto-tab=activation]").first().evaluate((b: any) => b.click());
    await expect.poll(seen).toEqual(expected("Launch", "activation"));
    await area("Logic").click();
    await editor.page.locator('.lg-qtab[data-tab="dyn-flow"]').click();
    await editor.page.reload();
    await expect.poll(seen).toEqual(expected("Logic", "dyn-flow"));
    await editor.page.goto(new URL("/admin/leadgen/quotes", editor.page.url()).href);
    await editor.page.goBack();
    await expect.poll(seen).toEqual(expected("Logic", "dyn-flow"));
  }, 90_000);

  it("by keyboard: Tab reaches the areas and the tabs that are shown, Enter opens", async () => {
    await editor.open();
    await area("Look").focus();
    await editor.page.keyboard.press("Enter");
    expect(await seen()).toEqual(expected("Look", "templates"));
    const focused = () => editor.page.evaluate(() => (globalThis as any).document.activeElement.textContent.trim());
    const order: string[] = [];
    for (let i = 0; i < 5; i++) { await editor.page.keyboard.press("Tab"); order.push(await focused()); }
    expect(order).toEqual(["Logic", "Data", "Launch", "Templates", "Themes"]);
    await editor.page.keyboard.press("Enter");
    expect(await seen()).toEqual(expected("Look", "themes"));
  }, 90_000);

  it("a tab with unsaved changes is marked on both levels, also when another area is open; saved, the mark goes", async () => {
    await editor.open("#tab=dyn-flow");
    const name = editor.page.locator('[data-l12-screen] [name="report_name"]').first();
    await name.fill("Day one");
    await area("Screens").click();
    await expect.poll(() => mark('.lg-qareas [data-tab-area="logic"]')).toBe("unsaved");
    expect(await area("Logic").getAttribute("aria-label")).toBe("Logic, has unsaved changes");
    expect(await mark('.lg-qareas [data-tab-area="look"]')).toBeNull();
    await area("Logic").click();
    expect([await mark('.lg-qtab[data-tab="dyn-flow"]'), await mark('.lg-qtab[data-tab="dyn-variables"]')]).toEqual(["unsaved", null]);
    await noSideways();
    await editor.page.locator("[data-l12-save]").click();
    await expect.poll(() => mark('.lg-qareas [data-tab-area="logic"]')).toBeNull();
    // A change taken back is no change.
    await name.fill("Day two");
    await expect.poll(() => mark('.lg-qareas [data-tab-area="logic"]')).toBe("unsaved");
    await name.fill("Day one");
    await expect.poll(() => mark('.lg-qareas [data-tab-area="logic"]')).toBeNull();
  }, 90_000);

  it("a change in the settings panel and one on Templates are marked until the top Save took them", async () => {
    await editor.open();
    await editor.page.locator('[data-insp-entry="fn-board"] [data-insp-tab-btn="Name and activity"]').click();
    const name = editor.page.locator('[data-insp-control="fn-board/name-and-activity/name"] input').first();
    await expect.poll(() => name.inputValue()).toBe("Harbour quote");
    await name.fill("Lagoon quote");
    await expect.poll(() => mark('.lg-qareas [data-tab-area="screens"]')).toBe("unsaved");
    await editor.page.locator('[data-frame-key="header.tagline"]').first().evaluate((field: any) => {
      field.value = "Open all day";
      for (const kind of ["input", "change"]) field.dispatchEvent(new field.ownerDocument.defaultView.Event(kind, { bubbles: true }));
    });
    await expect.poll(() => mark('.lg-qareas [data-tab-area="look"]')).toBe("unsaved");
    expect(await editor.save()).toEqual({ ok: "Saved.", error: "" });
    await expect.poll(() => areas().evaluateAll(all => all.map((b: any) => b.getAttribute("data-mark")))).toEqual([null, null, null, null, null]);
  }, 90_000);

  it("an error on a tab is marked on both levels, before unsaved changes", async () => {
    await editor.open("#tab=dyn-popups");
    await editor.page.locator('[data-panel="dyn-popups"]').evaluate((panel: any) => {
      const line = panel.ownerDocument.createElement("div");
      line.setAttribute("role", "alert");
      line.textContent = "Rule 1: Choose a pop-up section.";
      panel.appendChild(line);
    });
    await area("Screens").click();
    await expect.poll(() => mark('.lg-qareas [data-tab-area="logic"]')).toBe("error");
    expect(await mark('.lg-qtab[data-tab="dyn-popups"]')).toBe("error");
    expect(await area("Logic").getAttribute("aria-label")).toBe("Logic, has an error");
  }, 90_000);
});

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("the older editor", () => {
  it("keeps its one row of tabs", async () => {
    const own = await launch(), classic = await quoteEditor(own, 1280);
    try {
      await classic.open("?inspector=1");
      expect(await classic.page.locator(".lg-qareas").count()).toBe(0);
      expect(await classic.page.locator(".lg-qtabs .lg-qtab:visible").count()).toBe(10);
    } finally { await classic.stop(); await own.close(); }
  }, 60_000);
});
