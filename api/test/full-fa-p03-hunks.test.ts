import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";

// FULL-FA: P03 integrator hunks 1-3 (B/R6/full-editor-plan/run/P03/integrator-hunks.md), each on the real save/serve path.
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());

const number = (dyn: Record<string, unknown>): LeadgenComponentNode => ({
  type: "NumberInputQuestion", question_id: "q_height", internal_field: "height", answer_type: "number", required: true,
  props: { label: "Height", min: 100, max: 250, dyn },
});
const packs = (node: LeadgenComponentNode) =>
  packsFor({ sections: [{ components: projectSectionComponents([node]) }] } as LeadgenPublicConfig).first;

it("hunk 1: a Number whose live line shows after Continue is served the r6-p03 pack", () => {
  const under = { title: "Height {{v:n}}", spans: { n: { var: "answer:height" } } };
  const now = number({ live_line: { live_line_under: under } });
  const later = number({ live_line: { live_line_under: { ...under, shows_when: "after_continue" } } });
  expect(validateSectionContent({ components: [later] }).errors).toEqual([]);
  expect(packs(now)).not.toContain("r6-p03");
  expect(packs(later)).toContain("r6-p03");
});

it("hunk 2: a Unit switch look saves on a Number with no unit pair yet and draws nothing until a pair exists", () => {
  for (const look of ["hidden", "segmented", "text_links"]) {
    const node = number({ units: { switch_look: look } });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]?.dyn?.units).toBeUndefined();
  }
  expect(validateSectionContent({ components: [number({ units: { switch_look: "wavy" } })] }).ok).toBe(false);
  expect(validateSectionContent({ components: [number({ units: { switch_look: "segmented", other: 1 } })] }).ok).toBe(false);
});

it("hunk 3: the server refuses a bad Allowed preset, a bad custom rule and an out-of-range slider start", () => {
  const free = (props: Record<string, unknown>): LeadgenComponentNode =>
    ({ type: "FreeTextQuestion", question_id: "q_note", internal_field: "note", required: false, props: { label: "Note", ...props } });
  const slider = (props: Record<string, unknown>): LeadgenComponentNode =>
    ({ type: "NumberRangeQuestion", question_id: "q_range", internal_field: "range", required: true, props: { label: "Range", min: 0, max: 10, ...props } });
  const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors.map(issue => issue.path);
  expect(errors(free({ pattern_preset: "letters" }))).toEqual([]);
  expect(errors(free({ pattern_preset: "custom", pattern: "^[a-z]+$" }))).toEqual([]);
  expect(errors(free({ pattern_preset: "emoji" })).join()).toContain("props.pattern_preset");
  expect(errors(free({ pattern: "[" })).join()).toContain("props.pattern");
  expect(errors(slider({ defaultValue: 4 }))).toEqual([]);
  expect(errors(slider({ defaultValue: 40 })).join()).toContain("props.defaultValue");
  expect(errors(slider({ default: "four" })).join()).toContain("props.default");
});
