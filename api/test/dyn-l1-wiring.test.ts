import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dynInspectorGroups, dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { l1VariableSource } from "../src/public/leadgen/dynamic/l1/source";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynCloneSteps, dynOptionGroups, dynPublicRoutes,
  dynQuoteAreas, dynReadyVariables, dynRuleFieldProviders, dynSectionFields, dynVariableSources,
  packsFor, usesDynamic, type DynLane,
} from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function fromL1({ lane }: { lane: DynLane }): boolean {
  return lane === "l1";
}

it("registers the variable spans, quote settings, picker entries, rule fields and copy step", () => {
  // contract K5b-26, L5b-09
  // contract K5b-04, L5b-12
  // contract K5b-19, L5b-13
  // contract K5b-32, L5b-26
  // contract K5b-13, L5b-27
  // contract K5b-28, L5b-31
  // contract K5b-21, L5b-16
  // contract K5b-06, L5b-22
  // contract K5b-22, L5b-24
  expect(dynOptionGroups().filter(fromL1).map(group => group.key)).toEqual(["vars", "input_look", "messages", "date_look", "live_line", "group_look", "slider_look", "zip_town", "email_check", "phone_country"]);
  expect(dynQuoteAreas().filter(fromL1).map(area => area.area)).toEqual(["variables"]);
  expect(dynReadyVariables().filter(fromL1).map(variable => variable.id)).toEqual([
    "ready:today", "ready:current_year", "ready:visitor_country", "ready:visitor_region", "ready:visitor_region_name", "ready:visitor_city",
    "ready:device", "ready:device_type", "ready:os", "ready:language", "ready:page_url", "ready:referrer", "ready:user_agent",
    "ready:ab_variant", "ready:screen_number", "ready:screen_id", "ready:questions_answered",
    "ready:seconds_on_screen", "ready:seconds_in_quote",
  ]);
  expect(dynVariableSources().filter(fromL1)).toEqual([l1VariableSource]);
  expect(dynSectionFields().filter(fromL1).map(field => field.key)).toEqual(["vars_section"]);
  expect(dynRuleFieldProviders().filter(fromL1).map(provider => provider.lane)).toEqual(["l1"]);
  expect(dynCloneSteps().filter(fromL1).map(step => step.name)).toEqual(["l1-variables"]);
});

it("registers the visitor and admin routes, Variables quote tab and both studio inspectors", () => {
  expect(dynPublicRoutes().filter(fromL1).map(({ method, path }) => `${method} ${path}`)).toEqual([
    "GET l1/visitor", "GET l1/zip-town",
  ]);
  expect(dynAdminRoutes().filter(fromL1).map(({ method, path }) => `${method} ${path}`)).toEqual([
    "GET l1/variables", "PUT l1/variables", "POST l1/variables/example",
  ]);
  expect(dynQuoteTabs().filter(fromL1).map(tab => tab.key)).toEqual(["variables"]);
  expect(dynInspectorGroups().filter(fromL1).map(group => group.key)).toEqual(["vars", "vars_section"]);
});

function goldenConfig(shell: string): LeadgenPublicConfig {
  const path = new URL(`./fixtures/dyn-f-shell-golden/${shell}.html`, import.meta.url);
  const root = parseHtml(readFileSync(path, "utf8"));
  return JSON.parse(root.querySelector("#lg-config")!.textContent);
}

it.each(["legacy", "centered", "full-background"])("keeps the %s quote on the existing runtime", shell => {
  const config = goldenConfig(shell);
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
});

it("loads the variables pack when a regular quote uses a variable in its headline", () => {
  const config = goldenConfig("legacy");
  const section = config.sections[0]!;
  section.headline = "Today is {{v:s1}}";
  section.dyn = { vars_section: { spans: { s1: { var: "ready:today" } } } };
  expect(usesDynamic(config)).toBe(true);
  expect(packsFor(config).first).toContain("l1");
});
