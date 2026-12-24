// Item 71, S0-0167: the box around a chart stays painted in the area colour whenever a colour of the words is set, on any level and width,
// or a gradient lets the first colour through. Otherwise the area colour reaches the drawing alone. A label background always stays.
import { describe, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, partLookSheet, themeLookSheet, type Looks } from "../src/public/leadgen/look/index";
import type { LookLevels } from "../src/public/leadgen/look/css";

const design = getFunnelDesign(), bp = design.breakpoints;
const AREA = { "box.fill.colour": "#12AB34" }, HOST = "div.lg-dyn-visual--line", PAINTED = "background-color:#12AB34", VARIABLE = "--lg-dyn-visuals-fill:#12AB34";
const looks = (value: object) => value as unknown as Looks;
const theme = (levels: LookLevels) => themeLookSheet(LOOK_SCOPE, levels, bp, { design });
const part = (look: object, levels: LookLevels = {}) => partLookSheet(LOOK_SCOPE, [{ type: "LineChart", look }], bp, { design, levels });
/** The rules that end on the box around the line chart. */
const box = (css: string) => css.split("}").filter(rule => rule.split("{").at(-2)?.split(",").some(sel => sel.includes(HOST) && !sel.slice(sel.indexOf(HOST)).includes(" "))).join("}");
const painted = (css: string) => { expect(css).toContain(VARIABLE); return box(css).includes(PAINTED); };

describe("the box around a chart", () => {
  it("the area colour alone reaches the drawing only, from every level", () => {
    expect(painted(part({ chart_drawing: AREA }))).toBe(false);
    expect(painted(theme({ saved: looks({ chart_drawing: AREA }) }))).toBe(false);
    expect(painted(theme({ funnel: looks({ chart_drawing: AREA }) }))).toBe(false);
  });

  const WORDS: [string, object][] = [
    ["label colour", { chart_label: { "text.colour": "#FFFFFF" } }],
    ["label colour on a phone", { chart_label: { "text.colour@phone": "#FFFFFF" } }],
    ["the drawing's own text colour", { chart_drawing: { "text.colour": "#FFFFFF" } }],
    ["a label background with a label colour", { chart_label: { "box.fill.colour": "#000000", "text.colour": "#FFFFFF" } }],
    ["a gradient without a second colour", { chart_drawing: { "box.fill.type": "gradient" } }],
    ["a gradient with a see-through second colour", { chart_drawing: { "box.fill.type": "gradient", "box.fill.colour2": { colour: "accent", strength: "light" } } }],
  ];
  const both = (words: object) => {
    const own = words as Record<string, object>;
    return { ...own, chart_drawing: { ...AREA, ...own.chart_drawing } };
  };
  it.each(WORDS)("%s keeps it painted, whichever level holds it", (_name, words) => {
    expect(painted(part(both(words))), "both on the part").toBe(true);
    expect(painted(theme({ saved: looks(both(words)) })), "both on the saved theme").toBe(true);
    expect(painted(theme({ saved: looks({ chart_drawing: AREA }), funnel: looks(words) })), "area on the theme, words on the funnel").toBe(true);
    expect(painted(part({ chart_drawing: AREA }, { saved: looks(words) })), "area on the part, words on the theme").toBe(true);
    expect(painted(part(words, { saved: looks({ chart_drawing: AREA }) }) + ` ${VARIABLE}`), "area on the theme, words on the part").toBe(true);
  });

  it("the theme's older Charts > Labels keeps it painted", () => {
    const dyn = { visuals: { labels: "card_background" } };
    for (const levels of [{ theme: { dyn } }, { funnelTheme: { dyn } }, { dyn }] as unknown as LookLevels[]) {
      expect(painted(part({ chart_drawing: AREA }, levels))).toBe(true);
      expect(painted(theme({ ...levels, saved: looks({ chart_drawing: AREA }) }))).toBe(true);
    }
  });

  it("a part's own area colour is not covered by the page's, and one for a phone stays there", () => {
    const own = part({ chart_drawing: { "box.fill.colour": "#AB1234" }, chart_label: { "text.colour": "#FFFFFF" } }, { saved: looks({ chart_drawing: AREA }) });
    expect(own).not.toContain("#12AB34");
    const phone = part({ chart_label: { "text.colour": "#FFFFFF" } }, { saved: looks({ chart_drawing: { "box.fill.colour@phone": "#12AB34" } }) });
    expect(phone.indexOf(PAINTED)).toBeGreaterThan(phone.indexOf("(max-width:"));
    expect(phone).toContain("(max-width:");
  });

  it("a label background stays without any area colour, and the box hands on the label colour", () => {
    const css = box(part({ chart_label: { "box.fill.colour": "#12AB34", "text.colour": "#FFFFFF" } }));
    expect(css).toContain(PAINTED);
    expect(css).toContain("color:#FFFFFF");
  });
});
