import { describe, expect, it } from "vitest";
import { inspectorBootstrapJson, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { VALUE_ANCHOR_SUFFIX, classifiedTextRows, valueAnchorBindings } from "../src/admin/leadgen/inspector/value-fields";

// X7 / ruling C-30, catalogue 50-funnel.js:292 "Values from answers": "“+ Value” beside every text box puts an
// answer, calculation or timer into the text. It shows as a chip, never as code."
const rows = classifiedTextRows();
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));

function flat(controls: readonly { id: string; t: string; items?: readonly unknown[] }[]): { id: string; t: string }[] {
  return controls.flatMap(c => c.items ? [c, ...flat(c.items as typeof controls)] : [c]);
}

describe("X7 value text box classification", () => {
  it("classifies every catalogue text row exactly once", () => {
    const textRows = CATALOGUE.flatMap(entry => flat(entry.controls).filter(c => c.t === "text" || c.t === "area").map(c => c.id));
    expect(rows.map(row => row.control).sort()).toEqual([...textRows].sort());
    // #11: the split's Card look loses Headline, Subheadline, Logo link and Small print, and the rule form swaps
    // Card match (raw data) for Companies (a screen field, no + Value): 537 - 4.
    // F4 (CR-S7-3): + the Pixel tab's Name, Script address and Pixel ID: 533 + 3.
    // B5 (84d81d62b, approved): + Question label on Choice, Picture cards, Multi-select, Yes/No and Tick box: 536 + 5.
    expect(rows.length).toBe(541);
    expect(rows.every(row => ["value", "internal", "screen", "attribute"].includes(row.class.kind))).toBe(true);
  });

  it("names the internal part fields that never get + Value", () => {
    const internal = [...new Set(rows.filter(row => row.class.kind === "internal").map(row => row.label))].sort();
    expect(internal).toEqual([
      "Android link", "Custom pair: first unit (saved), second unit", "Custom pair: first unit (saved), second unit, 1 first = ? second",
      "Custom pattern", "Custom rule", "Describe the picture", "Describe the set", "Icon (emoji or symbol)",
      "Icon for Yes · Icon for No", "Link elsewhere (required)", "Link on Android", "Link on iPhone", "Look up a make",
      "Name in reports", "One picture per answer, changing only", "Or a web address", "Other devices link", "Part id",
      "Pauses while open", "Save the answer as", "Saved as", "Score", "iPhone link",
    ].sort());
  });

  it("gives + Value to the visitor words of parts (headlines, labels, answers, buttons, messages, placeholders)", () => {
    const value = new Set(rows.filter(row => row.class.kind === "value").map(row => row.control));
    for (const id of [
      "part-number/style/second-unit-switch-label", "part-line-chart/content/point-unit", "part-line-chart/content/fixed-bottom-labels",
      "part-headline/content/headline", "part-subheadline/content/subheadline", "part-text/content/text", "part-trust/content/text",
      "part-button/content/label", "part-button/content/small-line-under-the-label", "part-name/content/first-name/label",
      "part-phone/content/help-line-under-the-box", "part-choice/action/if-it-is-not-answered-say",
      "part-timer/action/message-at-zero", "part-dropdown/content/question-label", "part-yes-no/content/yes-label",
      "part-checkout/content/guarantee-and-legal/guarantee-line", "part-button/action/settings-for-the-chosen-action/value-to-copy",
    ]) expect(value.has(id), id).toBe(true);
    for (const id of ["part-button/content/advanced/part-id", "part-button/action/name-in-reports", "part-free-text/action/save-the-answer-as",
      "part-get-app/content/iphone-link", "part-phone/content/custom-pattern"]) expect(value.has(id), id).toBe(false);
  });

  it("keeps placeholders and screen-reader text out: visitors get them from an attribute, where values are not drawn", () => {
    const attribute = rows.filter(row => row.class.kind === "attribute");
    expect([...new Set(attribute.map(row => row.label))].sort()).toEqual([
      "Described for screen readers as", "Description for screen readers", "Descriptions for screen readers",
      "Picture description", "Picture description for screen readers", "Placeholder",
      "Plans label (read aloud by screen readers)", "Screen-reader label",
    ].sort());
    expect(attribute.every(row => row.entry.startsWith("part-"))).toBe(true);
  });

  it("marks the boxes in the new editor and gives a part without a value store one hidden values slot", () => {
    const html = renderInspectorV2({ live: false, sectionPublicId: null, quoteId: 17 }, { entries: ["part-button", "part-email", "part-headline"] });
    expect(html).toContain('data-insp-control="part-button/content/label" data-insp-type="text" data-insp-values="part"');
    expect(html).toContain('data-insp-control="part-headline/content/headline" data-insp-type="area" data-insp-values="section"');
    expect(html).not.toMatch(/data-insp-control="part-button\/content\/advanced\/part-id"[^>]*data-insp-values/);
    expect(html).not.toMatch(/data-insp-control="part-button\/action\/name-in-reports"[^>]*data-insp-values/);
    expect(html).toContain(`data-insp-control="part-button${VALUE_ANCHOR_SUFFIX}" data-insp-values-anchor hidden><div data-insp-widget-slot="values"`);
    // part-email binds the catalogue's own "Values from answers" row; part-headline stores its spans on the section.
    expect(html).not.toContain("part-email" + VALUE_ANCHOR_SUFFIX);
    expect(html).not.toContain("part-headline" + VALUE_ANCHOR_SUFFIX);
    const boot = JSON.parse(inspectorBootstrapJson());
    expect(boot.bindings["part-button" + VALUE_ANCHOR_SUFFIX]).toEqual({
      kind: "widget", owner: "part", widget: "values", covers: ["part-button" + VALUE_ANCHOR_SUFFIX], owns: ["props.dyn.vars"],
    });
    // The spec files themselves stay the catalogue's own rows (coverage counts them).
    expect(Object.keys(bindings).some(id => id.endsWith(VALUE_ANCHOR_SUFFIX))).toBe(false);
    expect(Object.keys(valueAnchorBindings(bindings)).length).toBeGreaterThan(20);
  });
});
