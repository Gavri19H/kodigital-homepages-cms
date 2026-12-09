// L5b-INT4-1: the l1 input pack is split so a funnel downloads only the input
// features it stores. l1-inputs stays the base; the stepper and live line,
// the phone country picker, the Name looks and the slider looks load in
// their own packs.
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildDynamicRuntime, LG_DYN_PACK_MAX_BYTES } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";

const { config: legacy } = JSON.parse(readFileSync(new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url), "utf8")) as
  { config: LeadgenPublicConfig };

const SPLIT = ["l1-stepper", "l1-phone", "l1-text", "l1-slider"];
const BASE_MAX_BYTES = 40960;

function number(dyn?: Record<string, unknown>): LeadgenComponentNode {
  return { type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight", internal_field: "weight_kg",
    props: { label: "Weight", min: 30, max: 250, step: 1, ...(dyn && { dyn }) } };
}
function email(dyn: Record<string, unknown>): LeadgenComponentNode {
  return { type: "EmailInputQuestion", question_id: "q_email", internal_field: "email", props: { dyn } };
}
function zip(dyn: Record<string, unknown>): LeadgenComponentNode {
  return { type: "ZIPInputQuestion", question_id: "q_zip", question_key: "home_zip", internal_field: "postal",
    answer_type: "string", props: { dyn } };
}
function name(look: Record<string, unknown>): LeadgenComponentNode {
  return { type: "NameFieldsGroup", question_id: "contact", question_key: "visitor_name", props: { dyn: { input_look: look } } };
}
function phone(starts_in: string): LeadgenComponentNode {
  const countries_offered = [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }];
  return { type: "PhoneInputQuestion", question_id: "q_phone", question_key: "callback", internal_field: "phone",
    props: { dyn: { phone_country: { country: { picker: "flag_and_code", starts_in, countries_offered } } } } };
}
const slider: LeadgenComponentNode = { type: "NumberRangeQuestion", question_id: "q_range", internal_field: "range",
  props: { slider_type: "single", min: 0, max: 100, step: 1, dyn: { slider_look: { while_dragging: "handle_grows" } } } };

function packsOf(parts: LeadgenComponentNode[]): string[] {
  expect(validateSectionContent({ components: parts }).errors).toEqual([]);
  const config = { ...legacy, sections: [{ ...legacy.sections[0]!, components: projectSectionComponents(parts) }] };
  expect(usesDynamic(config)).toBe(true);
  return packsFor(config).first;
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l2]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

it("requests only l1-inputs for a funnel that uses only the base input looks", () => {
  const packs = packsOf([
    number({ input_look: { text_box: "centre" } }),
    email({ email_check: { blocked_domains: ["example.com"], suggest_fix_common: true } }),
    zip({ zip_town: { show_town_under: true } }),
    name({ text_box: "centre" }),
  ]);
  expect(packs).toEqual(["l1-inputs"]);
  for (const pack of SPLIT) expect(packs).not.toContain(pack);
});

it("requests l1-stepper for a Number stepper, without the l1-inputs base", () => {
  const packs = packsOf([number({ number_look: { look: "stepper" } })]);
  expect(packs).toContain("l1-stepper");
  expect(packs).not.toContain("l1-inputs");
  // A base look on the same part loads both packs.
  expect(packsOf([number({ number_look: { look: "stepper" }, input_look: { text_box: "centre" } })]))
    .toEqual(expect.arrayContaining(["l1-inputs", "l1-stepper"]));
});

it("requests each split pack only for the setting that draws in it", () => {
  expect(packsOf([phone("united_states")])).toEqual(["l1-phone"]);
  expect(packsOf([phone("visitors_country")])).toEqual(["l1", "l1-phone"]);
  expect(packsOf([name({ name_full: true })])).toEqual(["l1-text"]);
  expect(packsOf([name({ name_layout: "stacked" })])).toEqual(["l1-text"]);
  expect(packsOf([slider])).toEqual(["l1-slider"]);
});

it("builds every split pack within budget with the base at most 40 KB, each holding only its own feature", () => {
  const base = assets.packs["l1-inputs"]!;
  expect(base.bytes).toBeLessThanOrEqual(BASE_MAX_BYTES);
  const markers: Record<string, string> = {
    "l1-stepper": "data-l1-number-stepper", "l1-phone": "l1-phone-country", "l1-text": "Full name", "l1-slider": "l1-slider-bubbles",
  };
  for (const [pack, marker] of Object.entries(markers)) {
    const asset = assets.packs[pack]!;
    expect(asset.bytes).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
    expect(asset.js).toContain(marker);
    expect(base.js).not.toContain(marker);
    for (const other of SPLIT.filter(name => name !== pack)) expect(assets.packs[other]!.js).not.toContain(marker);
  }
});

it("registers each split pack under its own name with its own style element", () => {
  for (const pack of ["l1-inputs", ...SPLIT]) {
    const ids: string[] = [];
    const registered: string[] = [];
    const element = () => ({ setAttribute(key: string, value: string) { if (key === "id") ids.push(value); }, textContent: "" });
    const context = createContext({
      document: { getElementById: () => null, createElement: element, head: { appendChild() {} } },
      window: { __LG_DYN__: { register(name: string) { registered.push(name); } } },
    });
    runInContext(assets.packs[pack]!.js, context);
    expect(registered).toEqual([pack]);
    expect(ids).toEqual(["lg-dyn-" + pack]);
  }
});
