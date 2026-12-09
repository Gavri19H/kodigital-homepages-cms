import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const weight = { var: "answer:weight", format: "unit_visitor" };
const spans = {
  whole: { ...weight, round: "whole" },
  tenths: { ...weight, round: "dec1" },
  hundredths: { ...weight, round: "dec2" },
  legacy: weight,
};
const text = "{{v:whole}} / {{v:tenths}} / {{v:hundredths}} / {{v:legacy}}";
const components: LeadgenComponentNode[] = [
  { type: "NumberInputQuestion", question_id: "weight", question_key: "weight", internal_field: "weight",
    props: { label: "Weight", step: 0.01, dyn: { units: { pair: "kg_lbs", start: "a" } } } },
  { type: "Subheadline", question_id: "summary", props: { text, dyn: { vars: { spans } } } },
];

beforeAll(() => registerDynamicLanes([l1, l2]));
afterAll(__resetDynamicRegistryForTests);

it("keeps each authored precision alongside its unit format and leaves the old span byte-identical", () => {
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const summary = projectSectionComponents(components)[1]!;
  expect(JSON.stringify(summary.dyn?.vars)).toBe(JSON.stringify({ spans }));
});

it.each(["dec3", "constructor", "", 1, null])("rejects unsupported rounding %j at the span", round => {
  const value = { spans: { weight: { ...weight, round } } };
  expect(varsOption.validate(value, {})).toContainEqual(expect.objectContaining({ path: "spans.weight.round" }));
  expect(varsOption.project(value, {})).toBeUndefined();
});

it("keeps rounding through an untouched Studio save and a change to the unit format", () => {
  const group = dynInspectorGroups().find(entry => entry.key === "vars")!;
  const node = { type: "Subheadline", props: { text, dyn: { vars: { spans } } } };
  const document = miniDocument(`<body><aside id="lg-studio-inspector"><textarea data-inspector-field="text"></textarea>
    <div data-dyn-group="vars">${group.html()}</div></aside></body>`);
  document.readyState = "loading";
  const field = document.querySelector("textarea")!;
  function insertAfter(this: MiniNode, _position: string, next: MiniNode) {
    next.parentNode = this.parentNode;
    this.parentNode!.childNodes.splice(this.parentNode!.childNodes.indexOf(this) + 1, 0, next);
  }
  Object.assign(field, { getClientRects: () => [field.getBoundingClientRect()], insertAdjacentElement: insertAfter });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement: insertAfter });
  type Binding = { populate(n: typeof node, root: MiniNode): void; collect(n: typeof node, root: MiniNode): void };
  const register = vi.fn<(key: string, binding: Binding) => void>();
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group: register } }, MutationObserver: class { observe() {} },
    state: { content: { components } },
    walkTree(nodes: LeadgenComponentNode[], _depth: number, visit: (node: LeadgenComponentNode) => void) { nodes.forEach(visit); },
  });
  const binding = register.mock.calls[0]![1];
  const root = document.querySelector('[data-dyn-group="vars"]')!;
  field.value = text;
  const saved = JSON.stringify(node);
  binding.populate(node, root);
  binding.collect(node, root);
  expect(JSON.stringify(node)).toBe(saved);
  root.querySelector('[data-l1-span="tenths"]')!.querySelector("select")!.value = "kg_lbs";
  binding.collect(node, root);
  expect(node.props.dyn.vars.spans).toEqual({ ...spans, tenths: { ...spans.tenths, format: "kg_lbs" } });
});

it("renders 72 kg and 72.0 kg from one answer and retains each chip's precision when the answer changes", async () => {
  const projected = projectSectionComponents(components);
  const html = renderSectionComponents(components, getFunnelDesign());
  const document = miniDocument(`<html><body><section>${html}</section></body></html>`);
  document.readyState = "loading";
  const section = document.querySelector("section")!;
  const summary = section.querySelector(".lg-subheadline")!;
  for (const el of document.querySelectorAll("[data-question-id]")) Object.assign(el, { dataset: {} });
  const { engine, packs } = await buildDynamicRuntime();
  const runtime = runInNewContext(engine.js + "\n" + packs.l1!.js + "\nwindow.__LG_DYN__", {
    window: new EventTarget(), document, CustomEvent, Element: MiniNode, HTMLElement: MiniNode,
    Node: { TEXT_NODE: 3 }, CSS: { escape: String },
  });
  const answers = { weight: 72 };
  runtime.c("boot", { config: { sections: [{ components: projected }] }, answers: () => answers,
    current: () => 0, sectionEl: () => section });
  function shows(expected: string) {
    expect(summary.textContent).toBe(expected);
    expect(runtime.c("formatText", text, projected[1])).toBe(expected);
  }
  shows("72 kg / 72.0 kg / 72.00 kg / 72 kg");
  answers.weight = 71.96;
  runtime.c("answer", "weight", answers.weight);
  shows("72 kg / 72.0 kg / 71.96 kg / 72 kg");
});

it("rounds in the visitor's chosen unit and keeps trailing zeroes without unit metadata", () => {
  const unit = { base: "kg", alt: "lbs", factor: 2.205, chosen: "alt" } as const;
  const ctx = { locale: "en-US", unit, round: "dec2" } as const;
  expect(formatValue(71.6, "unit_visitor", ctx)).toBe("157.88 lbs");
  expect(formatValue(72, "unit_visitor", { ...ctx, unit: undefined })).toBe("72.00");
  expect(formatValue(Number.MAX_VALUE, "unit_visitor", ctx)).toBe("");
  expect(formatValue(71.6, "unit_visitor", { locale: ctx.locale, unit })).toBe("158 lbs");
  expect(formatValue(71.6, "unit_visitor", { locale: ctx.locale })).toBe("71.6");
});

it.each([
  ["kg_lbs", 71.6, "157.9 lbs"],
  ["lbs_kg", 158.76, "72.0 kg"],
  ["cm_in", 30.48, "12.0 in"],
  ["cm_ftin", 181.61, "5 ft 11.5 in"],
  ["cm_ftin", 182.85, "6 ft 0.0 in"],
] as const)("applies one decimal to %s of %s", (format, value, expected) => {
  expect(formatValue(value, format, { locale: "en-US", round: "dec1" })).toBe(expected);
});
