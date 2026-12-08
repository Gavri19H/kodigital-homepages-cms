import { afterEach, beforeEach, expect, it } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { resolveFunnelIdentity } from "../src/leadgen/funnel";
import type { LeadgenPublicConfig, PublicSectionConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { l12VariableSource } from "../src/public/leadgen/dynamic/l12/ready";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynAlwaysPacks, dynCloneSteps, dynQuoteAreas,
  dynReadyVariables, dynVariableSources, packsFor, usesDynamic, type DynLane,
} from "../src/public/leadgen/dynamic/registry";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function fromL12({ lane }: { lane: DynLane }): boolean {
  return lane === "l12";
}

it("registers the Flow area, variables, copy step, admin routes, quote tab and always pack", () => {
  expect(dynQuoteAreas().filter(fromL12)).toMatchObject([{ area: "flow", packs: ["l12"] }]);
  expect(dynReadyVariables().filter(fromL12).map(({ id }) => id)).toEqual([
    "ready:ad_first_source", "ready:ad_first_medium", "ready:ad_first_campaign", "ready:ad_first_content", "ready:ad_first_term",
    "ready:ad_latest_source", "ready:ad_latest_medium", "ready:ad_latest_campaign", "ready:ad_latest_content", "ready:ad_latest_term",
    "ready:click_fbclid", "ready:click_gclid", "ready:click_ttclid", "ready:click_aleid", "ready:click_alart",
    "ready:fbp", "ready:fbc", "ready:visitor_id", "ready:test_visit", "ready:link_discount_code", "ready:link_referral_code",
    "ready:screen_report_name", "ready:ab_report_name",
  ]);
  expect(dynVariableSources().filter(fromL12)).toEqual([l12VariableSource]);
  expect(dynCloneSteps().filter(fromL12).map(({ name }) => name)).toEqual(["l12-flow"]);
  expect(dynAdminRoutes().filter(fromL12).map(({ method, path }) => `${method} ${path}`).sort()).toEqual([
    "GET l12/flow", "PUT l12/flow",
  ]);
  expect(dynQuoteTabs().filter(fromL12).map(({ key }) => key)).toEqual(["flow"]);
  expect(dynAlwaysPacks().filter(fromL12)).toEqual([{ lane: "l12", pack: "l12" }]);
});

const id = "00000000000000000000000001";
const firstSection: PublicSectionConfig = {
  section_index: 0, section_public_id: `lgs_${id}`, headline: "Welcome", continue_mode: "button",
  address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
  components: [{ type: "QuestionHeadline", question_id: "intro", props: { text: "Welcome" } }],
};
const legacy: LeadgenPublicConfig = {
  ...resolveFunnelIdentity(`lgq_${id}`, `lgf_${id}`, `lgn_${id}`),
  funnel_name: "Quote", content_version: 1, funnel_design_id: "default-funnel", design_tokens: {},
  section_order_hash: "hash", ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0,
  variant_label: "A", traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [firstSection],
};

it("keeps a legacy quote on the existing engine with both pack lists empty", () => {
  expect(usesDynamic(legacy)).toBe(false);
  expect(packsFor(legacy)).toEqual({ first: [], later: [] });
});

it.each<[string, LeadgenPublicConfig]>([
  ["Flow settings", { ...legacy, dyn: { quote: { flow: { v: 1, remember: { days: 30 } } } } }],
  ["a later popup screen without Flow settings", {
    ...legacy,
    sections: [firstSection, {
      ...firstSection, section_index: 1, section_public_id: "lgs_00000000000000000000000002", display_mode: "popup",
    }],
  }],
])("loads L12 in the first pack list only for a quote with %s", (_name, config) => {
  expect(usesDynamic(config)).toBe(true);
  const { first, later } = packsFor(config);
  expect(first.filter(pack => pack === "l12")).toEqual(["l12"]);
  expect(later).not.toContain("l12");
});
