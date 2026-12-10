import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { KEYS_6A } from "../src/public/leadgen/dynamic/keys/6a";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import liveSections from "./fixtures/fbc-8a-live-sections.json";
import { parseHtml } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([l3]));
afterAll(__resetDynamicRegistryForTests);

const fields = [
  { type: "EmailInputQuestion", caption: "Email", inputType: "email" },
  { type: "PhoneInputQuestion", caption: "Phone", inputType: "tel" },
] as const;

function part(type: (typeof fields)[number]["type"], props: Record<string, unknown> = {}): LeadgenComponentNode {
  return { type, question_id: "q_contact", internal_field: "contact", required: true, props };
}

function withSetting(node: LeadgenComponentNode, value: unknown): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { label_for_input: value } } };
}

function render(node: LeadgenComponentNode) {
  return renderComponent(node, defaultFunnelDesign);
}

describe.each(fields)("$caption field", ({ type, caption, inputType }) => {
  it("adds a visible, associated caption only to an opted-in bare field", () => {
    const original = part(type);
    const optedIn = withSetting(original, true);
    const saved = structuredClone(optedIn);
    const bare = render(original);
    const root = parseHtml(render(optedIn));
    const input = root.querySelector("input")!;
    const label = root.querySelector(".lg-field-boxed .lg-label");
    expect(label?.textContent).toBe(caption);
    expect(label?.tagName).toBe("LABEL");
    expect(input.id).not.toBe("");
    expect(label!.getAttribute("for")).toBe(input.id);
    expect(input.getAttribute("type")).toBe(inputType);
    expect(input.getAttribute("autocomplete")).toBe(inputType);
    expect(input.getAttribute("inputmode")).toBe(inputType);
    input.removeAttribute("id");
    expect(input.attrs).toEqual(parseHtml(bare).querySelector("input")!.attrs);
    expect(bare).not.toContain("lg-label");
    expect(render(withSetting(original, false))).toBe(bare);
    expect(toPublicComponent(optedIn).client_validation).toEqual(toPublicComponent(original).client_validation);
    expect(optedIn).toEqual(saved);
  });

  it("treats blank author text as unnamed", () => {
    const node = withSetting(part(type, { label: "", placeholder: "  ", ariaLabel: "" }), true);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(parseHtml(render(node)).querySelector(".lg-label")?.textContent).toBe(caption);
  });

  it.each([
    { placeholder: "Enter your contact detail" },
    { ariaLabel: "Contact detail" },
  ])("preserves the exact field markup with %j", props => {
    const node = part(type, props);
    const optedIn = withSetting(node, true);
    expect(validateSectionContent({ components: [optedIn] }).errors).toEqual([]);
    expect(render(optedIn)).toBe(render(withSetting(node, false)));
    expect(render(node)).toBe(render(withSetting(node, false)));
  });

  it("preserves an authored label without opting in", () => {
    const node = part(type, { label: "Work " + caption });
    expect(render(withSetting(node, false))).toBe(render(node));
    expect(parseHtml(render(node)).querySelector(".lg-label")?.textContent).toBe("Work " + caption);
  });

  it("associates an opted-in author's caption without adding a second label", () => {
    const authored = "Work & personal " + caption;
    const node = withSetting(part(type, { label: authored, placeholder: "Type here" }), true);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const root = parseHtml(render(node));
    expect(root.querySelectorAll(".lg-label")).toHaveLength(1);
    const label = root.querySelector("label")!;
    expect(label?.textContent).toBe(authored);
    expect(label.getAttribute("for")).toBe(root.querySelector("input")!.id);
  });

  it("accepts both booleans and rejects other stored values", () => {
    const node = part(type);
    for (const value of [true, false]) {
      expect(validateSectionContent({ components: [withSetting(node, value)] }).errors).toEqual([]);
    }
    for (const value of ["true", 1, null, {}]) {
      const malformed = withSetting(node, value);
      expect(validateSectionContent({ components: [malformed] }).errors).toEqual([
        expect.objectContaining({ path: "components[0].props.dyn.label_for_input" }),
      ]);
      expect(render(malformed)).toBe(render(node));
    }
  });
});

it("registers K6a-50 for contact fields only", () => {
  expect(KEYS_6A.find(key => key.id === "K6a-50")).toMatchObject({
    record: "part", path: "props.dyn.label_for_input", type: "boolean", owner: "6a", status: "new",
  });
  const text = { ...part("EmailInputQuestion"), type: "FreeTextQuestion" } as const;
  expect(validateSectionContent({ components: [withSetting(text, true)] }).errors).toContainEqual(
    expect.objectContaining({ code: "unknown_dynamic_option", path: "components[0].props.dyn.label_for_input" }),
  );
});

it("labels a masked phone and keeps its typing scaffold and error slot", () => {
  const phone = part("PhoneInputQuestion", { phone_format: { mask: { pattern: "(3) 3-4" } } });
  const node = withSetting(phone, true);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const root = parseHtml(renderSectionComponents([node], defaultFunnelDesign));
  const box = root.querySelector(".lg-field-boxed")!;
  const input = box.querySelector("input")!;
  expect(box.children[0]?.textContent).toBe("Phone");
  expect(box.children[0]?.getAttribute("for")).toBe(input.id);
  expect(input.getAttribute("placeholder")).toBe("(___) ___-____");
  expect(input.getAttribute("data-lg-mask-scaffold")).toBe("(___) ___-____");
  expect(input.getAttribute("data-lg-mask-digits")).toBe("10");
  expect(box.children.at(-1)?.getAttribute("data-lg-error-for")).toBe(phone.internal_field);
  expect(toPublicComponent(node).client_validation).toEqual(toPublicComponent(phone).client_validation);
});

it("associates each label with its own input when sections reuse a question ID", () => {
  const node = withSetting(part("EmailInputQuestion"), true);
  const one = renderSectionComponents([node], defaultFunnelDesign);
  const two = renderSectionComponents([structuredClone(node)], defaultFunnelDesign);
  const root = parseHtml(one + two);
  const ids = root.querySelectorAll("input").map(input => input.id);
  expect(ids).not.toContain("");
  expect(new Set(ids).size).toBe(2);
  expect(root.querySelectorAll("label").map(label => label.getAttribute("for"))).toEqual(ids);
});

it("keeps the eight copied live fields byte-identical to the renderer with the setting off", () => {
  const seen: number[] = [];
  for (const section of liveSections) {
    for (const node of flattenComponents(parseSectionComponents(section.content_json))) {
      if (node.type !== "EmailInputQuestion" && node.type !== "PhoneInputQuestion") continue;
      seen.push(section.id);
      expect(node.props?.dyn).toBeUndefined();
      expect(render(node)).toBe(render(withSetting(node, false)));
    }
  }
  expect(seen).toEqual([21, 21, 43, 43, 50, 50, 62, 62]);
});
