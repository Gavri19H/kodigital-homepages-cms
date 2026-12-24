import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, expect, it, vi } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { THEME_BUTTON_LAYOUTS } from "../src/public/leadgen/designs/theme";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";

// B4 (CONTRACT §8): an explicit Yes/No "Side by side" draws side by side in every theme.
vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
ensureDynamicRegistered();
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
const group = dynOptionGroups().find(def => def.key === "choice_look")!;
const { css } = await vi.importActual<{ css: string }>("../src/public/leadgen/dynamic/l2/client/choice-look");
const card = resolveTokens(defaultFunnelDesign, { button_defaults: { layout: "card", selected: "mark" } }).design as typeof defaultFunnelDesign;
const yesNo = (dyn?: object) => ({ type: "TwoButtonYesNo", question_id: "q_yes", props: { question: "Ready?", ...(dyn && { dyn }) } });

it("explicit side_by_side draws two columns under a card theme; absent look unchanged", () => {
  const value = { look: "side_by_side" };
  const node = yesNo({ choice_look: value });
  expect(group.serverAttrs!(value, node)).toEqual({ "data-l2-look": "side_by_side" });
  expect(renderComponent(node as never, card)).toContain('data-l2-look="side_by_side"');
  expect(css).toContain('.lg-answer-group.lg-yesno[data-l2-look="side_by_side"][data-l2-look]{grid-template-columns:repeat(2,minmax(0,1fr))}');
  // Nothing stored: no marker, the drawing stays as today.
  expect(renderComponent(yesNo() as never, card)).not.toContain("data-l2-look");
  expect(group.serverAttrs!({ look: "pills" }, yesNo({ choice_look: { look: "pills" } }))).toEqual({});
});

// Every theme answer layout (grid, list, card), phone and desktop: drawn in a real browser.
it.skipIf(!existsSync(chromium.executablePath()))("explicit side_by_side draws side by side in every theme layout", async () => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => route.abort());
    const drawn: Record<string, unknown> = {};
    for (const layout of THEME_BUTTON_LAYOUTS) {
      const design = resolveTokens(defaultFunnelDesign, { button_defaults: { layout } }).design as typeof defaultFunnelDesign;
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const look of ["side_by_side", undefined]) {
          const markup = renderComponent(yesNo(look ? { choice_look: { look } } : undefined) as never, design);
          await page.setContent(`<!doctype html><style>body{margin:0}${funnelChromeCss(design)}${css}</style><div data-funnel-design="default-funnel">${markup}</div>`);
          const [yes, no] = await page.locator(".lg-yesno > button").evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
          drawn[`${layout}/${width}/${look ?? "absent"}`] = yes.top === no.top && yes.left !== no.left ? "side" : "stacked";
        }
      }
    }
    expect(drawn).toEqual({
      "grid/390/side_by_side": "side", "grid/390/absent": "side", "grid/1280/side_by_side": "side", "grid/1280/absent": "side",
      "list/390/side_by_side": "side", "list/390/absent": "stacked", "list/1280/side_by_side": "side", "list/1280/absent": "stacked",
      "card/390/side_by_side": "side", "card/390/absent": "stacked", "card/1280/side_by_side": "side", "card/1280/absent": "stacked",
    });
  } finally {
    await browser.close();
  }
}, 60_000);
