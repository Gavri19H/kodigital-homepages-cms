// W2-C (4): walk 38 at 1280 — the timer Columns sit in a Group stuck to the top; the desktop page-width rule
// stretched them to 1280 px, so "09 / minutes" were drawn at the page's left edge outside the 430 px card.
// R6-INT: the reset is served on dynamic pages only (serve.ts, after the chrome), so the classic stylesheet
// keeps its pinned bytes (fbc-8a-* saved-theme pins).
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss, stuckLayoutResetCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as theme from "../src/public/leadgen/designs/theme";

// The page callback runs in Chromium; the test program has no DOM library.
type Box = { left: number; right: number; width: number };
declare const document: { querySelector(selector: string): { getBoundingClientRect(): Box } | null; documentElement: { clientWidth: number } };

const tokens = theme.resolveTokens(getFunnelDesign(), { palette: { page_background: "#1C1F2F" } });
const chrome = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });

// Chromium runs only where its browser is installed (the local gate); the CI runner installs none, so the
// Chromium checks skip there, as every other resource-gated test here does (describe/it.skipIf on existsSync).
const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser;
beforeAll(async () => { if (hasBrowser) browser = await chromium.launch(); });
afterAll(async () => { await browser?.close(); });

it("keeps the classic stylesheet free of the dynamic-only stuck-part rule", () => {
  expect(theme.followTheme(tokens)).toBe(true);
  expect(chrome).not.toContain("data-lg-stick");
  expect(stuckLayoutResetCss(getFunnelDesign().breakpoints)).toContain("[data-lg-stick]");
});

it.skipIf(!hasBrowser)("Chromium 1280px: Columns inside a part stuck to the screen keep the card's width; top-level Columns take the page", async () => {
  const cols = (id: string) => `<div class="lg-columns" id="${id}" style="grid-template-columns:1fr 1fr"><div>09</div><div>minutes</div></div>`;
  // Walk 38: the stuck Group is a stretched vertical stack, which the page-width rule otherwise reaches through.
  const body =
    `<div id="lg-funnel-root" data-funnel-design="default-funnel" class="lg-frame">` +
    `<div class="lg-frame-slot lg-frame-slot--w-m"><div class="lg-question-card">` +
    `<div class="lg-stack" data-direction="vertical" data-align="stretch" data-lg-stick="top">${cols("stuck")}</div>` +
    cols("top") + `</div></div></div>`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.setContent(`<!doctype html><html><head><style>${chrome}</style>` +
      `<style>${stuckLayoutResetCss(getFunnelDesign().breakpoints)}</style></head><body>${body}</body></html>`);
    const m = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      return { card: box(".lg-question-card"), stuck: box("#stuck"), top: box("#top"),
        page: document.documentElement.clientWidth };
    });
    expect(m.stuck.left).toBeGreaterThanOrEqual(m.card.left);
    expect(m.stuck.right).toBeLessThanOrEqual(m.card.right);
    expect(m.top.width).toBeGreaterThan(m.card.width);
  } finally {
    await page.close();
  }
});
