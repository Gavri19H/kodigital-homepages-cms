import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenContinueMode } from "../src/admin/leadgen/db-types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynComponents, registerDynComponent } from "../src/public/leadgen/dynamic/registry";

const age = {
  type: "NumberRangeQuestion", question_id: "age_slider", question_key: "visitor_age",
  internal_field: "age", answer_type: "number", props: { min: 18, max: 90 },
};
const ageRule = { when: "age", op: "gte", value: 40 };
const missingRule = { ...ageRule, when: "missing_age" };
const secondBarRule = "components[1].props.bars.items[1].conditional";

function chart(conditional: unknown) {
  return {
    type: "Visual", question_id: "chart",
    props: {
      kind: "bars", fill: { mode: "value", seconds: 1, show: "percent" },
      bars: { direction: "across", shares: true, items: [
        { label: "First", value: { num: 20 } },
        { label: "Second", value: { num: 50 }, conditional },
      ] },
    },
  };
}

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("accepts Age ≥ 40 on the second bar when the section contains the Age question", () => {
  expect(validateSectionContent({ components: [age, chart(ageRule)] })).toEqual({ ok: true, errors: [], warnings: [] });
});

it("refuses a missing field at the second bar's Show when control", () => {
  const result = validateSectionContent({ components: [age, chart(missingRule)] });
  expect(result.ok).toBe(false);
  expect(result.errors).toMatchObject([
    { code: "conditional_unknown_field", path: secondBarRule, message: expect.stringContaining("missing_age") },
  ]);
});

it("keeps the bar reader's single issue for a malformed rule", () => {
  const result = validateSectionContent({ components: [age, chart({ ...ageRule, op: "over" })] });
  expect(result.errors).toMatchObject([{ code: "conditional_invalid", path: secondBarRule }]);
});

it("checks each field of a grouped rule at the registered Reviews item path", () => {
  // Supply the registration until the Reviews component (L7a-22) lands on this lane.
  if (!dynComponents().some(def => def.type === "Reviews")) {
    registerDynComponent({
      type: "Reviews", lane: "reviews", packs: [],
      catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
      validate: () => [], project: node => node,
    });
  }
  const review = { stars: 5, text: "Helpful", name: "Alex" };
  const reviews = { type: "Reviews", question_id: "reviews", props: { reviews: [
    { ...review, conditional: ageRule },
    { ...review, conditional: { match: "any", conditions: [ageRule, { conditions: [missingRule] }] } },
  ] } };
  const result = validateSectionContent({ components: [reviews, age] });
  // The real Reviews reader (L7a-22, merged) still refuses a rule on a review until K7a-23 lands
  // (part-reviews spec: "NEEDS: K7a-23. reviews/model.ts:12,85–88 rejects conditional on a review.").
  // The item field check still reports the missing field at the registered item path.
  expect(result.errors).toMatchObject([
    { code: "invalid_reviews", path: "components[0].props.reviews[0].conditional" },
    { code: "invalid_reviews", path: "components[0].props.reviews[1].conditional" },
    { code: "conditional_unknown_field", path: "components[0].props.reviews[1].conditional", message: expect.stringContaining("missing_age") },
  ]);
});

it("preserves the full validation result of every W0 live-copy section", () => {
  const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
  const rows: { id: number; content_json: string; continue_mode?: LeadgenContinueMode }[] =
    JSON.parse(readFileSync(existsSync(copy) ? copy : fixture, "utf8"));
  expect(rows).toHaveLength(64);
  // Measured at 37b82fb5 with each section's stored Continue mode.
  for (const row of rows) {
    expect(validateSectionContent(JSON.parse(row.content_json), row.continue_mode), `section ${row.id}`)
      .toEqual({ ok: true, errors: [], warnings: [] });
  }
});
