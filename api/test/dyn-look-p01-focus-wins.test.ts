import { describe, expect, it } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, lookAttrs, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import type { Looks } from "../src/public/leadgen/look/shape";
import { computedStyle, parseDom, rulesFor, specIfMatches } from "./helpers/leadgen-visible-paint";

const design = getFunnelDesign();
const bp = design.breakpoints;
const root = "#lg-funnel-root";
const chrome = funnelChromeCss(design, root).split("\n").filter(line => line.startsWith(root + " .lg-input")).join("\n");
const input = (base: string, phone: string): Looks =>
  ({ input: { "box.border.colour": base, "box.border.colour@phone": phone } });
const theme = input("#111111", "#222222");
const funnel = input("#333333", "#444444");
const part = input("#555555", "#666666");

function field(saved?: Looks, local?: Looks, look?: Looks) {
  const node = { look };
  const tag = lookAttrs(node)["data-lg-look"];
  const css = themeLookSheet(LOOK_SCOPE, { saved, funnel: local }, bp) + partLookSheet(LOOK_SCOPE, node, bp);
  return (phone: boolean, focus: boolean, wrong: boolean) => {
    const els = parseDom(`<div id="lg-funnel-root"><div data-lg-look="${tag}">
      <input class="lg-input" aria-invalid="${wrong}" ${focus ? "data-focus" : ""}></div></div>`);
    const el = els.find(e => e.tag === "input")!;
    // The paint helper reads flat rules. Resolve the phone block and the matching :is branch,
    // and evaluate :where separately so its contents contribute no specificity.
    const flat = css.replace(/@container lg-page \(max-width: ([^)]+)\)\{((?:[^{}]+\{[^{}]*\})+)\}/g,
      (_, max, rules) => phone && max === bp.mobileMax ? rules : "").replaceAll("}", "}\n").replaceAll(LOOK_SCOPE, root);
    const rules = (chrome + "\n" + flat).replaceAll(":focus", "[data-focus]")
      .replace(/:where\(:not\(([^()]+)\)\)/g, (_, list: string) =>
        list.split(",").some(s => specIfMatches(s, el, els)) ? "[excluded]" : "");
    return computedStyle(rulesFor(rules, "desktop"), el, els);
  };
}

const plain = field();
for (const [level, draw, base, mobile] of [
  ["theme", field(theme), "#111111", "#222222"],
  ["funnel", field(undefined, funnel), "#333333", "#444444"],
  ["part", field(undefined, undefined, part), "#555555", "#666666"],
] as const) for (const phone of [false, true]) {
  describe(level + (phone ? " @phone" : " base"), () => {
    const border = (focus: boolean, wrong: boolean) => draw(phone, focus, wrong).get("border-color")?.value;
    it("shows focus", () => expect(border(true, false)).toBe(design.input.focusBorderColor));
    it("shows an invalid entry", () => expect(border(false, true)).toBe(design.input.errorBorderColor));
    it("keeps the stored colour at rest", () => expect(border(false, false)).toBe(phone ? mobile : base));
    it("matches the base when focused and invalid", () => {
      const both = plain(phone, true, true).get("border-color")?.value;
      expect(both).toBe(design.input.errorBorderColor);
      expect(border(true, true)).toBe(both);
    });
  });
}

it("keeps part over funnel over theme, including a part base over a funnel phone value", () => {
  for (const phone of [false, true]) {
    expect(field(theme, funnel)(phone, false, false).get("border-color")?.value).toBe(phone ? "#444444" : "#333333");
    expect(field(theme, funnel, part)(phone, false, false).get("border-color")?.value).toBe(phone ? "#666666" : "#555555");
  }
  expect(field(theme, funnel, { input: { "box.border.colour": "#777777" } })(true, false, false)
    .get("border-color")?.value).toBe("#777777");
});

const box = { "box.fill.colour": "#ABCDEF", "box.border.width": 3, "box.border.style": "solid",
  "box.corners.all": 9, "box.shadow.blur": 6 };
const unchanged = LOOK_SCOPE + " .lg-input{background-color:#ABCDEF!important;border-width:3px!important;" +
  "border-style:solid!important;border-radius:9px!important;box-shadow:0px 0px 6px 0px currentColor!important}";

it("keeps the original input rule byte for byte without a border colour", () => {
  expect(themeLookSheet(LOOK_SCOPE, { saved: { input: box } }, bp)).toBe(unchanged.repeat(15));
});
it("keeps all other box declarations unconditional when a colour is stored", () => {
  expect(themeLookSheet(LOOK_SCOPE, { saved: { input: { ...box, "box.border.colour": "#123456" } } }, bp))
    .toContain(unchanged);
});
it("keeps another role's border rule byte for byte", () => {
  expect(themeLookSheet(LOOK_SCOPE, { saved: { headline: { "box.border.colour": "#123456" } } }, bp))
    .toBe(LOOK_SCOPE + " h1.lg-headline{border-color:#123456!important}" + LOOK_SCOPE + " h2.lg-text-heading{border-color:#123456!important}");
});
