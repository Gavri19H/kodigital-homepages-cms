import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { validateSection } from "../src/leadgen/sections";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents, renderSectionComponentsVisible } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, parseSectionDesignOverrides, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { countUpInTurn, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import { parseHtml } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

ensureDynamicRegistered();
const design = getFunnelDesign();
const bindings: Record<string, Binding> = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
const sections: { id: number; content_json: string; headline_text: string; public_id: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));

function section(id: number) {
  const row = sections.find(s => s.id === id)!;
  const components: LeadgenComponentNode[] = JSON.parse(row.content_json).components;
  return { row, components };
}

function edit<T>(record: T, id: string, value: string | number): T {
  const state = load(record, { live: true });
  expect(bindings[id], id).toMatchObject({ kind: "scalar" });
  const unexpected = () => { throw new Error("Unexpected widget"); };
  expect(collect(state, bindings, unexpected, unexpected)).toEqual({ changed: false, record, paths: [] });
  touch(state, id);
  const result = collect(state, bindings, () => value, unexpected);
  return result.record as T;
}

function style(node: LeadgenComponentNode, field: string, value: string | number) {
  return edit(node, entryForNode(node) + "/style/" + field, value);
}

describe("R7 K2 · A1", () => {
  it("Large respects the heading role's h2 size while body Large stays unchanged", () => {
    const { components } = section(95);
    const heading = components[1]!;
    expect(renderComponent(heading, design)).not.toContain("font-size:");
    expect(renderComponent(style(heading, "size", "Large"), design)).toContain("font-size:max(1.25rem,1.5em)");
    expect(renderComponent(style(components[2]!, "size", "Large"), design)).toContain("font-size:1.25rem");
  });

  it.each([
    [84, 2, 32, "Black", 900], [98, 1, 34, "Black", 900], [74, 0, 26, "Extra bold", 800],
    [95, 1, 60, "Bold", 700], [104, 1, 72, "Bold", 700], [95, 4, 18, "Semi-bold", 600],
    [119, 2, 28, "Extra bold", 800],
  ] as const)("section %i part %i accepts %ipx and %s", (id, index, size, weight, numeric) => {
    const { row, components } = section(id);
    const original = components[index]!;
    const node = style(style(original, "exact-size", size), "weight", weight);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const html = renderSectionComponents([node], design, { headline_text: row.headline_text, subheadline_text: null });
    expect(html).toContain("font-size:" + size + "px");
    expect(html).toContain("font-weight:" + numeric);
    const reset = style(style(original, "exact-size", size), "exact-size", "");
    expect(reset).not.toHaveProperty("props.dyn.text_look.size_px");
    expect(reset).not.toHaveProperty("props.dyn.title_appearance.size_px");
    expect(toPublicComponent(reset)).toEqual(toPublicComponent(original));
    expect(renderComponent(reset, design)).toBe(renderComponent(original, design));
  });

  it.each([[74, 2], [91, 3], [119, 3]])("section %i draws 14.5px semi-bold answer labels", (id, index) => {
    const original = section(id!).components[index!]!;
    const node = style(style(original, "answer-text-weight", "Semi-bold"), "exact-answer-text-size", 14.5);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const labels = parseHtml(renderComponent(node, design)).querySelectorAll(".lg-card-title");
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label.getAttribute("style")).toContain("font-size:14.5px");
      expect(label.getAttribute("style")).toContain("font-weight:600");
    }
  });

  it("rejects out-of-range and non-numeric exact sizes before they can reach CSS", () => {
    for (const size_px of ["26px", "20;color:red", 0, -1, 145, Infinity]) {
      const original = section(95).components[1]!;
      const node = { ...original, props: { ...original.props, dyn: { text_look: { size_px } } } };
      expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.dyn.text_look.size_px",
      }));
      expect(renderComponent(node, design)).not.toContain("font-size:");
    }
  });
});

// The snapshot predates BWF3's Add part on the final ring screen. Repeat the same Highlight and suffix edits here.
const stat = parseSectionComponents(JSON.stringify({ components: [{ type: "BigNumber", question_id: "stat", props: {
  number: { num: 36 }, label: "users have chosen us", look: "plain",
} }] }))[0]!;

it("A1 · exact Highlight number size and weight reach the figure", () => {
  const heavy = { ...stat, props: { ...stat.props, dyn: { highlight_style: { number_weight: "black", number_size: "large" } } } };
  const node = style(heavy, "exact-number-size", 72);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(renderComponent(node, design)).toContain("--lg-dyn-number-size:72px");
  expect(renderComponent(node, design)).toContain("--lg-dyn-number-weight:900");
});

it.each([" ", "\u00a0"])("A44 · WF48 keeps the typed space %j next to the number in projection and HTML", space => {
  const { components } = section(136);
  const after = space + "million";
  const suffix = edit(stat, "part-highlight/content/after-the-number", after);
  const node = edit(suffix, "part-highlight/content/before-the-number", "Over" + space);
  components.splice(3, 1, node);
  expect(validateSectionContent({ components }).errors).toEqual([]);
  expect(toPublicComponent(node).props).toMatchObject({ before: "Over" + space, after });
  expect(parseHtml(renderSectionComponents(components, design)).querySelector("figure strong")?.textContent)
    .toBe("Over" + space + "36" + after);
  expect(parseHtml(renderComponent(stat, design)).querySelector("strong")?.textContent).toBe("36");
});

it("A32 · Walk 06 offers Steady so the two halves of the saved two-second count take one second each", () => {
  const node = section(95).components[1]!;
  const original = String(node.props!.text);
  const texts = [{ original, tokens: parseNumberTokens(original) }];
  const count = toPublicComponent(node).dyn?.count_up;
  expect(count).toEqual({ on: true, seconds: 2, in_turn: true });
  expect(countUpInTurn(texts, 0, 0.3)).toEqual(["150–153"]); // existing easing
  const speed = bindings["part-text/animation/speed"];
  expect(speed).toMatchObject({ kind: "widget", owns: ["props.dyn.count_up.speed"] });
  const saved = { ...node, props: { ...node.props, dyn: { count_up: { seconds: 2, in_turn: true, speed: "steady" } } } };
  const projected = toPublicComponent(saved).dyn?.count_up as { seconds: number; speed: "steady" };
  expect([0, 0.5, 1, 1.5, 2].map(t => countUpInTurn(texts, 0, t / projected.seconds, projected.speed)[0]))
    .toEqual(["0", "75", "150–150", "150–225", "150–300"]);
});

it.each([98, 95, 104])("A17 · section %i centres only on request in the shared visitor and preview renderers", id => {
  const { row, components } = section(id);
  const path = "section-settings/order-and-timing/vertical-position";
  const edited = edit({ design_overrides: { columnsDefault: 1 } }, path, "Centre");
  const result = validateSection({ ...row, design_overrides_json: JSON.stringify(edited.design_overrides) });
  expect(result.errors).toEqual({});
  const overrides = parseSectionDesignOverrides(result.value!.design_overrides_json);
  expect(overrides).toEqual({ columnsDefault: 1, verticalAlign: "center" });
  const context = { headline_text: row.headline_text, subheadline_text: null, design_overrides: overrides };
  const html = renderSectionComponents(components, design, context);
  expect(html).toContain('data-lg-vertical="center"');
  expect(html).toContain("min-height:100dvh");
  expect(renderSectionComponentsVisible(components, design, new Set(components.map(c => c.question_id)), context))
    .toContain('data-lg-vertical="center"');
  expect(edit(edited, path, "Top")).toEqual({ design_overrides: { columnsDefault: 1 } });
  expect(renderSectionComponents(components, design)).not.toContain("data-lg-vertical");
  expect(parseSectionDesignOverrides('{"verticalAlign":"other"}')).toBeNull();
  expect(validateSection({ ...row, design_overrides_json: '{"verticalAlign":"other"}' }).errors)
    .toHaveProperty(["design_overrides.verticalAlign"]);
});

it("X2 A1 Walk 01 can match the original system headline at 32/900 with 115% leading", () => {
  const original = section(84).components[2]!;
  const sized = style(style(original, "exact-size", 32), "weight", "Black");
  const edited = style(style(sized, "line-height", 115), "font", "System sans");
  const saved = JSON.parse(JSON.stringify(edited));
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  expect(toPublicComponent(saved).dyn?.text_look).toMatchObject({ line_height_pct: 115, font: "system_sans" });
  const html = renderComponent(saved, design);
  expect(html).toContain("What would motivate your weight loss journey more?");
  expect(html).toContain("font-size:32px");
  expect(html).toContain("font-weight:900");
  expect(html).toContain("font-family:ui-sans-serif,system-ui,sans-serif");
  expect(html).toContain("line-height:115%");
  expect(renderSectionComponents([saved], design)).toContain(html);
  const reset = style(style(saved, "line-height", ""), "font", "Theme");
  expect(reset).toEqual(sized);
  for (const [key, value] of [["line_height_pct", 0], ["line_height_pct", 301], ["line_height_pct", "115%"], ["font", "url(x)"]] as const) {
    const invalid = { ...original, props: { ...original.props, dyn: { text_look: { [key]: value } } } };
    expect(validateSectionContent({ components: [invalid] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.text_look." + key,
    }));
    expect(renderComponent(invalid, design)).toBe(renderComponent(original, design));
  }
});
