// o103 and o104, in a browser: (1) the old list "Changes" is on no editor page to be seen, also after an edit; it stays in the page, because other
// code reads it. (2) The switches in the funnel's Activation tab and in a screen's Screen look: name left, switch right, a line below.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderActivationPanel } from "../src/admin/leadgen/quotes-tabs/activation";
import { LG_QUOTES_STYLES } from "../src/admin/leadgen/quotes-tabs/shared";
import { leadgenPageShell } from "../src/admin/leadgen/ui";
import { browserArgs } from "./helpers/browser-args";

const NAMES = ["Site one", "A second site with a much longer name than the first one"];
const sites = NAMES.map((site_name, i) => ({ site_id: "s" + i, site_name, enabled: i === 0, slug: "a" + i, preview_url: "https://example.com/a" + i }));
const activation = renderActivationPanel({ sites, activation_preflight: null } as never).replace('class="lg-qpanel"', 'class="lg-qpanel active"');
const panel = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: ["section-settings"] });

describe.skipIf(!existsSync(chromium.executablePath())).each([390, 1280])("at %i", width => {
  let browser: Browser, page: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ args: browserArgs });
    page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/*", route => route.abort());
    const html = leadgenPageShell({ builder: true, activePath: "", conversionsUiEnabled: false, styles: LG_QUOTES_STYLES, content: `<div id="lg-quote-editor">${activation}</div>${panel}` });
    // The page's own drawing only: its scripts would ask a server.
    await page.setContent(html.replace(/<script\b[\s\S]*?<\/script>/g, ""), { waitUntil: "domcontentloaded" });
    await page.evaluate(() => { for (const el of (globalThis as any).document.querySelectorAll("[data-insp-entry],[data-insp-tab],[data-insp-entry] [hidden]")) el.hidden = false; for (const el of (globalThis as any).document.querySelectorAll("details")) el.open = true;
      // Include in progress: the editor's script puts the panel's ordinary switch into the row's slot (flow-settings.ts viewFor). Here by hand, from a row that has it.
      const d = (globalThis as any).document, row = d.querySelector('[data-insp-control^="screen-settings/look/count-this-screen"]');
      row.querySelector("[data-insp-widget-slot]").append(d.querySelector('[data-insp-tab="Timing"] .lg-insp-toggle').cloneNode(true)); row.querySelector(".form-label").hidden = true; });
  }, 120_000);
  afterAll(() => browser?.close());

  it("Changes is not shown, with and without a change, and is still in the page", async () => {
    const list = page.locator('section[aria-labelledby="lg-insp-changes-title"]'), none = list.locator("[data-insp-no-changes]");
    expect(await list.count()).toBe(1);
    for (const changed of [true, false]) {
      await none.evaluate((el, on) => { (el as unknown as { hidden: boolean }).hidden = on; }, changed);
      expect(await list.isVisible(), changed ? "after an edit" : "without one").toBe(false);
    }
    expect(await list.locator("[data-insp-changes],[data-insp-save-label]").count()).toBe(2);
  });

  it.each([["Activation", "#lg-activation-list label:has([data-site-enabled])", 2],
    ["Screen look", '[data-insp-group="section-settings/content/screen-look"] .lg-insp-toggle', 1]] as const)("%s: name left, switch right, a line below", async (_, css, count) => {
    const drawn = await page.locator(css).evaluateAll(els => els.map(el => {
      const w = globalThis as any, row = el as any, range = w.document.createRange();
      const name = [...row.childNodes].find((n: any) => n.nodeType === 3 ? n.data.trim() : n.tagName !== "INPUT");
      range.selectNodeContents(name);
      const words = range.getBoundingClientRect(), input = row.querySelector("input"), control = input.getBoundingClientRect(), all = row.getBoundingClientRect(), outer = row.parentNode.getBoundingClientRect();
      return { nameFirst: words.right <= control.left, atTheEdges: words.left - all.left < 1 && all.right - control.right < 1, wide: outer.width - all.width < 40, switch: control.width > control.height * 1.4, line: w.getComputedStyle(row).borderBottomWidth, inPage: all.right <= w.innerWidth };
    }));
    expect(drawn.length).toBeGreaterThanOrEqual(count);
    for (const row of drawn) expect(row).toEqual({ nameFirst: true, atTheEdges: true, wide: true, switch: true, line: "1px", inPage: true });
  });
});
