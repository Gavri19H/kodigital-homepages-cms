import { afterEach, beforeEach, expect, it } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { register } from "../src/public/leadgen/dynamic/highlight";
import { __resetDynamicRegistryForTests, dynComponents, type DynComponentDef } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";

let part: DynComponentDef;
beforeEach(() => {
  register();
  part = dynComponents().find(def => def.type === "BigNumber")!;
});
afterEach(__resetDynamicRegistryForTests);

const number = { num: 15 };
const limits = [["before", 8], ["after", 8], ["label", 120], ["small_line", 160]] as const;

function stat(props: Record<string, unknown>) {
  return { type: "BigNumber", question_id: "result", props: { number, ...props } };
}

function section(node: unknown) {
  return parseSectionComponents(JSON.stringify({ components: [node] }));
}

it.each(limits)("accepts and publishes %s on its own at its trimmed limit", (key, limit) => {
  const value = "🌱".repeat(limit);
  const node = stat({ [key]: ` \t${value}\n` });
  expect(part.validate(node)).toEqual([]);
  expect(part.project(node)).toEqual({ props: { number, [key]: value } });
});

it.each(limits)("gives one issue at %s for a wrong type or an extra character", (key, limit) => {
  for (const value of [null, 12, {}, ["text"], "a".repeat(limit + 1)]) {
    const node = stat({ [key]: value });
    expect(part.validate(node)).toEqual([{
      path: key, code: expect.any(String), message: expect.stringMatching(/text|characters/i),
    }]);
    expect(part.project(node)).toEqual({ props: { number } });
  }
});

it("reports independent errors and publishes the valid siblings", () => {
  const node = stat({ before: " − ", after: false, label: "x".repeat(121), small_line: " Source ", suffix: "kg" });
  expect(part.validate(node).map(issue => issue.path).sort()).toEqual(["after", "label", "suffix"]);
  expect(part.project(node)).toEqual({ props: { number, before: "− ", small_line: "Source" } });
  expect(part.validate(stat({ number: {}, before: 0 })).map(issue => issue.path).sort()).toEqual(["before", "number"]);
});

it("keeps a typed separator next to a unit at its eight-character limit", () => {
  const node = stat({ before: "At least ", after: " thousand" });
  expect(part.validate(node)).toEqual([]);
  expect(part.project(node)).toEqual({ props: { number, before: "At least ", after: " thousand" } });
});

it("keeps the number-only projection byte-identical and omits blank fields", () => {
  const picked = { var: "answer:age", format: "whole" };
  const conditional = { when: "age", op: "gt", value: 35 };
  const original = { ...stat({ number: picked }), conditional };
  const blank = { ...stat({ number: picked, before: " ", after: "", label: "\t", small_line: "\n" }), conditional };
  for (const node of [original, blank]) {
    expect(part.validate(node)).toEqual([]);
    expect(JSON.stringify(part.project(node))).toBe(JSON.stringify({ props: { number: picked }, conditional }));
  }
  const design = getFunnelDesign();
  expect(renderSectionComponents(section(blank), design)).toBe(renderSectionComponents(section(original), design));
});

it.each([["−", "kg", ""], ["<em>", "&<i>", ""], ["−", "kg", " "], ["<em>", "&<i>", " "]])(
  "renders %s, the number and %s with the authored separator %j above the escaped caption", (prefix, suffix, space) => {
    const before = prefix + space;
    const after = space + suffix;
    const label = "<b>fewer calories</b> burned per day after 35";
    const smallLine = "Published in <cite>Journal of Sports Medicine</cite> & reviewed";
    const node = stat({ before: ` ${before}`, after: `${after} `, label: ` ${label} `, small_line: ` ${smallLine} ` });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const saved = section(node);
    const [published] = projectSectionComponents(saved);
    expect(published?.props).toEqual({ number, before, after, label, small_line: smallLine });
    for (const nodes of [saved, section(published)]) {
      const html = renderSectionComponents(nodes, getFunnelDesign());
      const figure = parseHtml(html).querySelector('[data-lg-dyn="BigNumber"] figure');
      expect(figure?.children.map(child => child.tagName)).toEqual(["STRONG", "FIGCAPTION"]);
      expect(figure?.querySelector("strong")?.textContent).toBe(before + "15" + after);
      expect(figure?.querySelector("strong [data-hl-value]")?.textContent).toBe("15");
      expect(figure?.querySelector("figcaption div")?.textContent).toBe(label);
      expect(figure?.querySelector("figcaption small")?.textContent).toBe(smallLine);
      expect(figure?.querySelector("em, i, b, cite")).toBeNull();
    }
  },
);
