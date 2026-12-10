// R5-G regressions on the stored walk shapes (quote 16 "Walk challenge"): side-media answer
// cards, the age tiles on a wide screen, the Now/Goal columns in the card slot, the
// answer button font, and the number bound of a greater/less show rule.
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { registerDynamicLanes, registerDynThemeGroup } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([l2]));

// Stored walk 01 answers (section lgs_01M99E1RJ2A2A406MGG7TPTZ4Z, prod snapshot 3).
const walk01 = {
  internal_field: "motivation", required: true, answer_type: "enum", type: "IconCardAnswerGrid", question_id: "q_mxdwxekv_9b73",
  choices: [
    { label: "Walking with a community", value: "community", analytics_id: "community", icon: "🤝" },
    { label: "Earning gift cards while I walk", value: "gift_cards", analytics_id: "gift_cards", icon: "🎁" },
    { label: "Personalized guidance", value: "guidance", analytics_id: "guidance", icon: "🧭" },
    { label: "All of the above", value: "all", analytics_id: "all", icon: "✨" },
  ],
  props: { label: "Motivation", dyn: { answer_media: { place: "left", size: "m" }, choice_look: { label: "hidden" } } },
  design_overrides: { columns: 1 },
};
// Stored walk 04 age tiles, with the fill-the-row tile the live page serves (2026-12-10).
const walk04 = {
  internal_field: "ageGroup", required: true, answer_type: "enum", type: "ImageCardAnswerGrid", question_id: "q_mxdwzz9f_khjl",
  choices: ["30-39", "40-49", "50-59", "60+"].map(value => ({
    label: value, value, analytics_id: value, imageMediaId: "2026/12/07/d0280c04-e833-439b-bc40-a1a87fa76cc8.png", image_alt: `Age ${value}`,
  })),
  props: { label: "Age group", dyn: { choice_look: { label: "hidden", phone_cols: 2 }, answer_media: { tile_size: "fill_row" } } },
  design_overrides: { columns: 2 },
};
// Stored walk 18 Now/Goal columns (section lgs_01M99G4H2C6S9KE7EA7W3QMGYP).
const walk18 = {
  type: "Columns", question_id: "q_mxdy7dye_59p8", children: [
    { type: "TextBlock", question_id: "q_mxdy7eiq_a2sy", props: { role: "heading", text: "Now 80 kg" } },
    { type: "TextBlock", question_id: "q_mxdy7h2m_7k8j", props: { role: "heading", text: "Goal 65 kg" } },
  ],
};

function render(node: object) {
  const components = parseSectionComponents(JSON.stringify({ components: [node] }));
  return parseHtml(renderComponent(components[0]!, getFunnelDesign("default")));
}

// "selector {declarations}" pairs; a media block's inner rule keeps its own selector.
function rules(css: string): Array<{ selector: string; body: string }> {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1]!.trim(), body: m[2]!.trim() }));
}
const decl = (css: string, selectorPart: string, declaration: string) =>
  rules(css).some(rule => rule.selector.includes(selectorPart) && rule.body.split(";").map(s => s.trim()).includes(declaration));

describe("walk 01 side-media cards", () => {
  it("serves the attributes the row rules key on", () => {
    const grid = render(walk01).querySelector(".lg-card-grid")!;
    expect(grid.getAttribute("data-l2-place")).toBe("left");
    expect(grid.querySelectorAll("button.lg-card").length).toBe(4);
  });
  for (const [name, css] of [["visitor pack", mediaCss()], ["Studio canvas", answerMediaPreviewCss([walk01])]] as const) {
    it(`${name}: a side-media card is a compact row that starts at the left`, () => {
      const side = ":is([data-l2-place=left],[data-l2-place=right]) > .lg-card[data-lg-choice]";
      expect(decl(css, side, "justify-content:flex-start")).toBe(true);
      expect(decl(css, side, "min-height:0")).toBe(true);
      expect(decl(css, side, "text-align:start")).toBe(true);
    });
    it(`${name}: placed answer buttons take the theme font`, () => {
      expect(decl(css, "[data-l2-place] > button[data-lg-choice]", "font-family:inherit")).toBe(true);
    });
  }
});

describe("walk 04 age tiles", () => {
  it("keeps the stored 2 per row beside a phone under a list button style", () => {
    const grid = render(walk04).querySelector(".lg-card-grid")!;
    expect(grid.getAttribute("style")).toContain("--lg-cols:2");
    expect(grid.getAttribute("data-l2-tile")).toBe("fill_row");
    const css = mediaCss(true);
    expect(css).toContain("@media (min-width:481px){:is(.lg-answer-group,.lg-card-grid)[data-l2-tile][data-btn-layout=list][data-btn-layout=list]"
      + "{grid-template-columns:repeat(var(--lg-cols,1),minmax(0,1fr))}}");
    expect(decl(css, "[data-l2-tile] > button[data-lg-choice]", "font-family:inherit")).toBe(true);
    // Pages without a photo tile keep a sheet that never names tiles.
    expect(mediaCss()).not.toContain("data-l2-tile");
  });
});

describe("dynamic theme sheet", () => {
  // Any dynamic page has at least one theme group; a bare one keeps the sheet to the fixed rules.
  registerDynThemeGroup({ lane: "f", key: "r5g_probe", defaults: {}, validate: () => [], cssVars: () => ({}) });
  const css = dynThemeCss();
  const slot = "#lg-funnel-root .lg-frame-slot--card .lg-question-card :is(.lg-columns,.lg-grid-container)";
  it("keeps the walk 18 columns inside a card slot", () => {
    expect(render(walk18).querySelector(".lg-columns")).not.toBeNull();
    expect(decl(css, slot, "margin-inline:0")).toBe(true);
    expect(decl(css, slot, "width:auto")).toBe(true);
  });
  it("gives every answer button the theme font, without media", () => {
    expect(decl(css, ":where(#lg-funnel-root) button[data-lg-choice]", "font-family:inherit")).toBe(true);
  });
});

function slice(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf(`function ${name}(`);
  expect(start, `function ${name}`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = SECTION_STUDIO_SCRIPT.indexOf("{", start); i < SECTION_STUDIO_SCRIPT.length; i += 1) {
    if (SECTION_STUDIO_SCRIPT[i] === "{") depth += 1;
    else if (SECTION_STUDIO_SCRIPT[i] === "}" && --depth === 0) return SECTION_STUDIO_SCRIPT.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${name}`);
}

describe("walk 16 Age line rule (birth year dropdown, greater than 1900)", () => {
  const sandbox: Record<string, unknown> = { dynRuleInfo: {} };
  const names = ["trimStr", "typedScalar", "splitTypedList", "buildConditional"];
  if (SECTION_STUDIO_SCRIPT.includes("function dynTypedCondition(")) names.push("dynTypedCondition");
  runInNewContext(names.map(slice).join("\n"), sandbox);
  const build = (op: string, value: string, type = "string") =>
    runInNewContext(`buildConditional("birthYear", ${JSON.stringify(op)}, { value: ${JSON.stringify(value)} }, ${JSON.stringify(type)})`, sandbox);

  it("saves a greater/less bound typed on a text answer as a number", () => {
    expect(build("gt", "1900")).toEqual({ when: "birthYear", op: "gt", value: 1900 });
    for (const op of ["lt", "gte", "lte"]) expect(build(op, " 2000 ")).toEqual({ when: "birthYear", op, value: 2000 });
  });
  it("leaves other rules and non-numbers as typed, so rebuilding an unchanged rule writes the same value", () => {
    expect(build("eq", "1982")).toEqual({ when: "birthYear", op: "eq", value: "1982" });
    expect(build("gt", "")).toEqual({ when: "birthYear", op: "gt", value: "" });
    expect(build("gt", "abc")).toEqual({ when: "birthYear", op: "gt", value: "abc" });
    expect(JSON.stringify(build("gt", "1900"))).toBe(JSON.stringify(build("gt", "1900")));
  });
});
