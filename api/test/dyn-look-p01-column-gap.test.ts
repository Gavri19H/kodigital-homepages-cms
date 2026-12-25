import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LOOK_SCOPE, lookSideCss, themeLookSheet } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";

const bp = { desktopMin: "640px", mobileMax: "480px" };
const slot = '.lg-frame-region[data-frame-region="section_slot"]';
const card = ".lg-question-card:not(.lg-frame-region .lg-question-card)";
const open = ":not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan])";
const painted = ".lg-question-card:not(.lg-frame-slot--bare *)";
const outside = `:not(${painted} *)`;
const keys = ["place.above", "place.below", "place.above_after.progress_row"];
const side = (key: string) => key === "place.below" ? "bottom" : "top";
const paint: LookValues[] = [{ "box.fill.colour": "#123456" }, { "box.border.width": 2 }, { "box.shadow.step": "md" }];
const pad = (key: string) => ({ [`box.pad.${side(key)}`]: 11 });
const sheet = (role: string, key: string, extra: LookValues = {}) => themeLookSheet(LOOK_SCOPE, {
  saved: { [role]: { [`${key}@phone`]: 17, [`${key}@desktop`]: 29, ...extra } },
}, bp);

for (const key of keys) describe(`column ${key}`, () => {
  const edge = side(key);
  const conditional = key.startsWith("place.above_after.");
  const target = `:is(${slot},${card})${open}:not(${painted}):has(> *)${outside}`;
  const reset = `${LOOK_SCOPE} :where(${target})${conditional ? ":where(:scope,:scope *)" : ""}{padding-${edge}:0!important}`;

  for (const [width, value] of [["max-width: 480px", 17], ["min-width: 640px", 29]] as const) {
    it(`resets the column's own ${edge} padding at ${width}`, () => {
      const blocks = sheet("column", key).split("@container lg-page ").filter(s => s.startsWith(`(${width}){`));
      expect(blocks).toHaveLength(2);
      const [values, sides] = blocks;
      expect(values!.includes(`margin-${edge}:${value}px!important`)).toBe(true);
      expect(sides!.includes(reset)).toBe(true);
      // X30(b) also applies to the first/last descendants in the conditional gap scope.
      const within = conditional ? ":where(:scope,:scope *)" : "";
      for (const property of ["margin", "padding"]) {
        const end = property === "padding" ? ":has(> *)" : "";
        expect(sides!.includes(`${end}${outside})${within}{${property}-${edge}:0!important}`)).toBe(true);
      }
      expect(sides!.includes(`padding-${edge === "top" ? "bottom" : "top"}:0!important`)).toBe(false);
    });
  }

  for (const extra of paint) it(`keeps padding with ${Object.keys(extra)[0]}`, () => {
    const css = sheet("column", key, extra);
    expect(css.includes(reset)).toBe(false);
    expect(css.includes(`margin-${edge}:17px!important`)).toBe(true);
    expect(css.includes(`margin-${edge}:29px!important`)).toBe(true);
  });

  it("gives stored padding higher specificity than the :where reset", () => {
    const css = sheet("column", key, pad(key));
    for (const selector of [slot, card]) {
      expect(css.includes(`${LOOK_SCOPE} ${selector}{padding-${edge}:11px!important}`)).toBe(true);
    }
    expect(css.split(reset).length - 1).toBe(2);
  });
});

it("excludes nested controls, cards, badges and their contents from the column reset", () => {
  const css = lookSideCss(LOOK_SCOPE, { column: { "place.above": 17 } }, bp);
  const inner = css.split("}").find(rule => rule.endsWith(`:has(> *)${outside}){padding-top:0!important`) && rule.includes(":nth-child("));
  expect(inner).toBeDefined();
  const boxes = inner!.split(`):not(${slot},`)[1]?.split("):not(:is(")[0];
  for (const selector of [".lg-btn.lg-continue", ".lg-input", ".lg-card-panel", ".lg-get-app > .lg-get-app-badge",
    "[data-l9-badge]", ".lg-card-grid > .lg-card[data-lg-choice]"]) {
    expect(boxes?.split(","), selector).toContain(selector);
  }
  expect(inner!.includes(`:not(:is(${slot},${card})${open} :is(${slot},${boxes}) *)`)).toBe(true);
});

// Full theme sheets from 58199a345, in key order, for the same responsive gaps and box settings.
const unchanged = {
  button: "44f62d780dfa44bacac0d781e34851cbe3cda736871e627d0fd54be45e9eb01a",
  // Ruling: the space of a question with a field stands around the whole question; only its space rules moved.
  input: "8de10b3f04833af1da53ecbbd72f451617db87c0a029200176a50f3227689efc",
  info_card: "adfa706420086996551e4e526a647877de4612dae0c3d7517fcff9ea610f4d0e",
  chip: "5150d45dd7216366771ea2f5348b8d5934f5a1e1adeb618106efc635d169470d",
  answer_card: "87d5aafee91f6534fcc6a0417e85b3f659d4d3ab89c599df6c1dc43f2b1d482b",
};
for (const [role, hash] of Object.entries(unchanged)) it(`${role} keeps its sheet byte for byte`, () => {
  const css = keys.flatMap(key => [{}, ...paint, pad(key)].map(extra => sheet(role, key, extra))).join("");
  expect(createHash("sha256").update(css).digest("hex")).toBe(hash);
});

const keepPadding = [
  "progress_row", "footer_row", "field_label",
  "header_row", "pinned_bar", "popup", "back_button", "headline", "body_text", "helper_text", "legal_text",
  "big_number", "chart_label", "answer_text", "answer_picture", "answer_tick", "unit_switch", "info_card_text",
  "group_box", "review_card",
];
for (const role of keepPadding) it(`${role} keeps its own padding`, () => {
  const css = lookSideCss(LOOK_SCOPE, { [role]: { "place.above": 17 } }, bp);
  expect(css.includes("{row-gap:0!important}")).toBe(true);
  expect(css.includes(`${open}:has(> *)){padding-top:0!important}`)).toBe(false);
});
