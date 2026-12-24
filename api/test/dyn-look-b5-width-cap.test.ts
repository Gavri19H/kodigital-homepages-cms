// B5, P01's terms for its file look/css.ts (REQUESTS 3657): a field's own width in px never makes it wider than its place, and
// a maximum width of its own still decides, also one stored for every screen beside a width for the phone.
import { describe, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { partLookSheet } from "../src/public/leadgen/look";

const rules = (type: string, look: Record<string, unknown>) => {
  const css = partLookSheet("", [{ type, question_id: "q_a", look }] as never, getFunnelDesign().breakpoints);
  // Feet and inches side by side carry a maximum of their own at every width (look/css.ts, sizedItem "pair"): not this limit.
  return [...css.matchAll(/([^{}]+)\{([^{}]*width[^{}]*)\}/g)].map(m => ({ on: m[1]!, says: m[2]! })).filter(r => !/data-l2-proxy=ft/.test(r.on));
};

describe("a field's own width and its maximum", () => {
  it.each(["EmailInputQuestion", "PhoneInputQuestion", "NumberInputQuestion"])("%s: a width in px brings the limit along, Full and the content's width don't", type => {
    const px = rules(type, { input: { "size.width": "384px" } });
    expect(px.length).toBeGreaterThan(0);
    for (const rule of px) expect(rule.says, rule.on).toMatch(/width:384px!important;max-width:100%!important/);
    for (const width of ["fill", "fit"]) for (const rule of rules(type, { input: { "size.width": width } })) expect(rule.says, rule.on).not.toContain("max-width");
  });
  it.each(["EmailInputQuestion", "PhoneInputQuestion", "NumberInputQuestion"])("%s: its own maximum decides, on every element that has its width", type => {
    for (const look of [{ "size.width": "384px", "size.max_width": 200 }, { "size.max_width": 200, "size.width@phone": "300px" }, { "size.max_width": 200, "size.width@desktop": "300px" }]) {
      const seen = rules(type, { input: look });
      expect(seen.some(rule => rule.says.includes("max-width:200px"))).toBe(true);
      for (const rule of seen) expect(rule.says, JSON.stringify(look) + " " + rule.on).not.toContain("max-width:100%");
    }
  });
  it.each(["TwoButtonYesNo", "SingleChoiceQuestion", "MultiSelectQuestion"])("%s: the answer list's width in px brings the limit along, its own maximum decides, Full has none", type => {
    const px = rules(type, { answer_list: { "size.width": "480px" } });
    expect(px.length).toBeGreaterThan(0);
    for (const rule of px) expect(rule.says, rule.on).toMatch(/width:480px!important;max-width:100%!important/);
    for (const look of [{ "size.width": "fill" }, { "size.width": "480px", "size.max_width": 200 }])
      for (const rule of rules(type, { answer_list: look })) expect(rule.says, rule.on).not.toContain("max-width:100%");
  });
  it("another role's width is written as before", () => {
    for (const rule of rules("ContinueButton", { button: { "size.width": "384px" } })) expect(rule.says).not.toContain("max-width");
  });
});
