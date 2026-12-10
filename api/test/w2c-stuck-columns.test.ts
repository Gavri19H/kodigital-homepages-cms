// W2-C (4): walk 38 at 1280 — the timer Columns sit in a Group stuck to the top; the desktop page-width rule
// stretched them to 1280 px, so "09 / minutes" were drawn at the page's left edge outside the 430 px card.
import { expect, it } from "vitest";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as theme from "../src/public/leadgen/designs/theme";

const tokens = theme.resolveTokens(getFunnelDesign(), { palette: { page_background: "#1C1F2F" } });

it("keeps Columns inside a part stuck to the screen at that part's width on desktop", () => {
  expect(theme.followTheme(tokens)).toBe(true);
  const css = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  const desktop = css.split("\n").find(line => line.startsWith("@container lg-page "))!;
  const selector = desktop.slice(desktop.indexOf("{") + 1, desktop.indexOf("{width:100cqi"));
  expect(selector).toContain(":not([data-lg-stick] *)");
  // Top-level Columns keep the catalogue's full page width.
  expect(desktop).toContain("width:100cqi");
});
