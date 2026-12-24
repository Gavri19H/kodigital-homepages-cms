// Five small look groups: what the old setting draws and its look has to draw too. The drawn proof, old field beside look
// in a browser, is dyn-look-p05-asold; these are the rules behind it, without a browser.
import { expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { renderCheckoutSkeleton } from "../src/public/leadgen/dynamic/l9/model";
import { lookCss } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";

ensureDynamicRegistered();
const css = (looks: object, partScope?: string) => lookCss("#lg-funnel-root", looks as never, { desktopMin: "768px" } as never, { partScope });
const PART = '[data-lg-look="p1"]';
const addon = (extra: object = {}) => renderCheckoutSkeleton({ type: "Checkout", props: { mode: "one_tap", show: { plans: true }, products: ["a"] }, ...extra });

it.each(["part-line-chart/style/running-value-size", "part-plan-cards/animation/plans-come-in", "part-columns/style/on-phones", "part-columns/style/align-parts"])(
  "%s keeps its own save: no look, and the reason is written down", control => {
    const row = MAP_ROWS.find(r => r.control === control)!;
    expect(row).toMatchObject({ kind: "", look_kind: "", role: "", look: [], options: {} });
    expect(row.why).toMatch(/^Keeps its own save/);
    expect(row.binding.path).not.toBe(""); // the old field is still the one that is written
  });

it("plan columns follow their name: stacked everywhere, or side by side from the computer width only", () => {
  const row = MAP_ROWS.find(r => r.control === "part-plan-cards/style/columns-on-desktop")!;
  expect(row.desktop).toBe(false);
  expect(row.options).toEqual({
    one_under_another: { "place.layout": "stack" }, side_side: { "place.layout": "stack", "place.layout@desktop": "row" } });
});

it("the plans' own grid draws the columns: stacked cards keep their height, a heading stands above its own plan", () => {
  const sheet = css({ answer_list: { "place.layout": "stack", "place.layout@desktop": "row" } }, PART);
  const [base, desktop] = sheet.split("@container lg-page (min-width:640px)");
  expect(base).toMatch(/\.l9-cards:not\(\[hidden\]\)\{display:grid;grid-template-columns:minmax\(0,1fr\);grid-auto-flow:row\}/);
  expect(desktop).toMatch(/\.l9-cards:not\(\[hidden\]\)\{display:grid;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax\(0,1fr\)\}/);
  expect(desktop).toContain("> [data-l9-heading]{grid-column:auto;grid-row:1}");
  expect(desktop).toContain("> [data-l9-plan]{grid-row:2}");
  expect(css({ answer_list: { "place.layout": "stack" } }, PART)).not.toContain("grid-auto-flow:column");
  expect(css({ answer_list: { "place.gap": 8 } }, PART)).not.toContain("l9-cards");
});

it("the editor draws an add-on's real button only when the part has a look for it", () => {
  const plain = addon();
  expect(plain).not.toContain("data-l9-add");
  expect(addon({ look: { button: {} } })).toBe(plain);
  expect(addon({ look: { headline: { "text.size": 20 } } })).toBe(plain);
  expect(addon({ look: { button: { "box.corners.all": 4 } } })).toContain('data-l9-add style="display:block;box-sizing:border-box"');
});

it("plan corners reach the plan card the editor draws without prices", () => {
  expect(css({ answer_card: { "box.corners.all": 0 } })).toContain("[data-l9-plan]{border-radius:0px");
});

it("a chart's fill colours the drawing and the bubble's words, and for now the chart's box as on live", () => {
  const sheet = css({ chart_drawing: { "box.fill.colour": "#336699" } });
  expect(sheet).toContain("--lg-dyn-visuals-fill:#336699");
  expect(sheet).toContain("--lg-dyn-ink-on-scale-fill:#fff");
  // Until order 71 (crew D) joins, the box is painted as on live. With it this turns round: never the chart's box.
  expect(sheet).toContain("background-color:#336699");
  expect(css({ info_card: { "box.fill.colour": "#336699" } })).toContain("background-color:#336699");
});

it("a chart's label colour leaves the box and the scale's bubble alone; their other settings still reach the bubble", () => {
  const sheet = css({ chart_label: { "text.colour": "#336699" } });
  expect(sheet).toMatch(/div\.lg-dyn-visual--scale\.lg-dyn-visual[^}]*\{color:inherit!important\}/);
  expect(sheet).not.toContain("scale-pill");
  expect(css({ chart_label: { "text.size": 14 } })).toContain("scale-pill]{font-size:14px");
});

it("a badge colour of the plans themselves brings its words' colour, after a badge text colour of their own; a theme's badge colour stays as it was", () => {
  const ink = "--lg-dyn-ink-checkout-badge";
  expect(css({ chip: { "box.fill.colour": "#111111" } }, PART)).toMatch(new RegExp(ink + ":var\\(--lg-dyn-own-badge-ink,#fff(fff)?\\)", "i"));
  expect(css({ chip: { "box.fill.colour": "accent" } }, PART)).toContain(ink + ":var(--lg-dyn-own-badge-ink,var(--lg-dyn-ink-on-accent))");
  expect(css({ chip: { "box.fill.colour": "#111111", "text.colour": "#EEEEEE" } }, PART)).not.toContain(ink);
  expect(css({ chip: { "box.fill.colour": "#111111" } })).not.toContain(ink);
});

it("a trust badge's words and its icon take one size and weight", () => {
  const sheet = css({ body_text: { "text.size": 20 } }, PART);
  expect(sheet).toMatch(/div\.lg-badge[^-\w][^}]*\{font-size:20px/);
  expect(css({ body_text: { "place.align": "center" } }, PART)).not.toMatch(/div\.lg-badge[^-\w]/);
});
