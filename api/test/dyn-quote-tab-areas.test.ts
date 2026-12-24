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

  it("A/B asks to load the page with another funnel and the person stays: Launch still shows its tabs, and they open", async () => {
    const other = await editor.send("POST", `/quotes/${editor.quote.public_id}/funnels`, { funnel_name: "Lagoon funnel" });
    await editor.open("#tab=dyn-flow&funnel=" + other.public_id);
    await editor.page.locator('[data-l12-screen] [name="report_name"]').first().fill("Day one"); // something to lose
    const asked: string[] = [];
    editor.page.removeAllListeners("dialog");
    editor.page.on("dialog", dialog => { asked.push(dialog.type()); void dialog.dismiss(); });
    // The page always asks here, whatever today's editor counts as unsaved.
    await editor.page.evaluate(() => (globalThis as any).addEventListener("beforeunload", (event: any) => { event.preventDefault(); event.returnValue = ""; }));
    const launch = { area: ["Launch"], tabs: AREAS.Launch!.map(([, words]) => words), panel: ["dyn-flow"] };
    await area("Launch").click();
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    expect(await seen()).toEqual(launch);
    await editor.page.locator('.lg-qtab[data-tab="ab"]').click();
    await expect.poll(() => asked.length).toBe(2);
    expect(await seen(), "asked again, the row stays").toEqual(launch);
    await noSideways();
    await editor.page.locator('.lg-qtab[data-tab="activation"]').click();
    expect(await seen()).toEqual(expected("Launch", "activation"));
    await area("Logic").click();
    expect(await seen()).toEqual(expected("Logic", "dyn-flow"));
    expect(await editor.page.locator('[data-l12-screen] [name="report_name"]').first().inputValue(), "nothing typed is lost").toBe("Day one");
  }, 90_000);

  it("the board's A/B badge of another funnel, and the person stays: the Board and its area stay", async () => {
    const other = await editor.send("POST", `/quotes/${editor.quote.public_id}/funnels`, { funnel_name: "Lagoon funnel" });
    await editor.open();
    editor.page.removeAllListeners("dialog");
    const asked: string[] = [];
    editor.page.on("dialog", dialog => { asked.push(dialog.type()); void dialog.dismiss(); });
    await editor.page.evaluate(() => (globalThis as any).addEventListener("beforeunload", (event: any) => { event.preventDefault(); event.returnValue = ""; }));
    await editor.page.locator(`[data-funnel-col][data-funnel-public-id="${other.public_id}"] [data-ab-badge]`).click();
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    expect(await seen()).toEqual(expected("Screens", "builder"));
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
