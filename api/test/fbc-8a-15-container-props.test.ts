import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  LEADGEN_GAP_TOKENS, LEADGEN_IMAGE_FIT_MODES, LEADGEN_PANEL_BACKGROUNDS,
  LEADGEN_PANEL_PADDINGS, LEADGEN_PANEL_SHADOWS, LEADGEN_STACK_ALIGNS,
  type LeadgenComponentNode, validateSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import liveSections from "./fixtures/fbc-8a-live-sections.json";

// Match the production registrations used to capture the a1019481 results.
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const settings = [
  {
    type: "Stack", key: "background", values: LEADGEN_PANEL_BACKGROUNDS, invalid: "red",
    message: "'Background' on the Stack must be one of: Card background, Soft fill, Faint fill or Transparent. Pick one of those.",
  },
  {
    type: "Stack", key: "shadow", values: LEADGEN_PANEL_SHADOWS, invalid: "huge",
    message: "'Shadow' on the Stack must be one of: None, Small, Medium, Large or Extra large. Pick one of those.",
  },
  {
    type: "Stack", key: "padding", values: LEADGEN_PANEL_PADDINGS, invalid: "xl",
    message: "'Padding' on the Stack must be one of: Small, Medium or Large. Pick one of those.",
  },
  {
    type: "Columns", key: "align", values: LEADGEN_STACK_ALIGNS, invalid: "middle",
    message: "'Align' on the Two columns must be one of: Start, Center, End or Stretch to fill. Pick one of those.",
  },
  {
    type: "Columns", key: "gap", values: LEADGEN_GAP_TOKENS, invalid: "xxl",
    message: "'Gap' on the Two columns must be one of: Extra small, Small, Medium, Large or Extra large. Pick one of those.",
  },
  {
    type: "ImageBlock", key: "image_fit", values: LEADGEN_IMAGE_FIT_MODES, invalid: "fill",
    message: "'Image fit' on the Image / Logo must be one of: cover or contain. Pick one of those.",
  },
] as const;

function part(type: (typeof settings)[number]["type"], props: Record<string, unknown> = {}): LeadgenComponentNode {
  if (type === "ImageBlock") {
    return { type, question_id: "picture", props: { source: "media", logoMediaId: "photo", alt: "Garden", ...props } };
  }
  return {
    type, question_id: type, props,
    children: [{ type: "TextBlock", question_id: `${type}_text`, props: { role: "body", text: "Details" } }],
  };
}

function insideStack(child: LeadgenComponentNode) {
  return { components: [{ type: "Stack", question_id: "outer", children: [child] }] };
}

describe.each(settings)("$type $key", ({ type, key, values, invalid, message }) => {
  it.each([...values])("accepts %s", (value) => {
    const node = part(type, { [key]: value });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    if (type === "Stack") {
      expect(validateSectionContent(insideStack(node)).errors).toEqual([]);
    }
  });

  it.each([invalid, 42])("refuses %j with the operator sentence at the stored field", (value) => {
    const node = part(type, { [key]: value });
    const error = { code: "container_prop_invalid", path: `components[0].props.${key}`, message };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([error]);
    if (type === "Stack") {
      expect(validateSectionContent(insideStack(node)).errors).toEqual([
        { ...error, path: `components[0].children[0].props.${key}` },
      ]);
    }
  });
});

it("accepts Group, Columns and Picture with the optional settings omitted", () => {
  expect(validateSectionContent({ components: [part("Stack"), part("Columns"), part("ImageBlock")] }).errors).toEqual([]);
});

it("leaves background on Columns and align on ImageBlock unchecked", () => {
  const components = [part("Columns", { background: "red" }), part("ImageBlock", { align: "middle" })];
  expect(validateSectionContent({ components }).errors).toEqual([]);
});

it("matches the full a1019481 validation result for each of the 64 live sections", () => {
  expect(liveSections).toHaveLength(64);
  for (const row of liveSections) {
    const result = validateSectionContent(JSON.parse(row.content_json));
    expect(result, `section ${row.id} (${row.public_id})`).toStrictEqual(row.validation_at_a1019481);
  }
});
