import { afterEach, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import {
  parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig,
} from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { register } from "../src/public/leadgen/dynamic/highlight";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function stat(props: Record<string, unknown>) {
  return { type: "BigNumber", question_id: "result", props };
}

function section(node: unknown) {
  return parseSectionComponents(JSON.stringify({ components: [node] }));
}

function render(node: unknown) {
  return renderSectionComponents(section(node), getFunnelDesign());
}

function registeredPart() {
  register();
  const part = dynComponents().find(def => def.type === "BigNumber");
  expect(part, "The BigNumber part must be registered").toBeDefined();
  return part!;
}

it("registers one BigNumber and a Highlight tile with the catalogue search words and new-part start", () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  expect(dynComponents().filter(part => part.type === "BigNumber")).toMatchObject([{ lane: "highlight", packs: ["highlight"] }]);
  const tiles = dynLibraryTiles().filter(tile => tile.defaultType === "BigNumber");
  expect(tiles).toMatchObject([{ label: "Highlight", lane: "highlight", defaultProps: { number: { num: 150 } } }]);
  expect(tiles[0]!.dataName).toBe("stat number big figure count up count-up counter percent fact metric highlight stat panel tiles figures age current goal metabolism");
  for (const query of ["stat", "number", "highlight"]) {
    expect(dynLibraryTiles().filter(tile => tile.dataName.includes(query))).toContain(tiles[0]);
  }
  expect(register).toThrow(/duplicate dynamic component "BigNumber"/i);
});

it("validates and publishes a finite number or one picked value with its optional format and show-when rule", () => {
  const part = registeredPart();
  const conditional = { when: "age", op: "gt", value: 35 };
  for (const number of [{ num: 0 }, { num: -3.5 }, { var: "answer:age" }, { var: "calc:savings", format: "thousands" }]) {
    const node = { ...stat({ number }), conditional };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(part.project(node)).toEqual({ props: { number }, conditional });
    expect(projectSectionComponents(section(node))[0]).toMatchObject({ type: "BigNumber", props: { number }, conditional });
  }
  expect(part.project(stat({ number: { num: 0 } }))).toEqual({ props: { number: { num: 0 } } });
});

it("gives one issue at number for each missing, malformed or ambiguous value", () => {
  const part = registeredPart();
  const invalid = [undefined, null, [], 7, "7", {}, { num: "7" }, { num: NaN }, { num: Infinity },
    { var: "age" }, { var: "answer:" }, { var: "answer:age", num: 7 }, { num: 7, format: "whole" },
    { var: "answer:age", format: 2 }, { var: "answer:age", format: "unlisted" }, { num: 7, extra: true }];
  const nodes = [{ type: "BigNumber" }, ...invalid.map(number => stat({ number }))];
  for (const node of nodes) {
    expect(part.validate(node)).toEqual([{ path: "number", code: expect.any(String), message: expect.stringMatching(/number|pick/i) }]);
    expect(part.project(node)).toEqual({ props: {} });
  }
});

it("server-renders the new tile's number once in the theme's type scale and Text colour", () => {
  register();
  const tile = dynLibraryTiles().find(tile => tile.defaultType === "BigNumber");
  expect(tile?.defaultProps).toBeDefined();
  const html = render(stat(tile!.defaultProps!));
  const hosts = parseHtml(html).querySelectorAll("[data-lg-dyn]");
  expect(hosts).toHaveLength(1);
  expect(hosts[0]!.getAttribute("data-lg-dyn")).toBe("BigNumber");
  expect(hosts[0]!.children).toHaveLength(1);
  expect(hosts[0]!.querySelector("strong")?.textContent).toBe("150");
  expect(hosts[0]!.textContent.trim()).toBe("150");
  expect(html).toContain("var(--lg-dyn-role-text_primary,");
  expect(html).toContain("var(--lg-dyn-number-size,");
  expect(html).not.toMatch(/data-hl-look|data-hl-tiles|data-lg-node=|#[\da-f]{3,8}\b|\dpx|font-family:/i);
});

it("leaves a picked answer empty on the server and exposes the part's show-when target", () => {
  register();
  const node = { ...stat({ number: { var: "answer:age", format: "whole" } }), conditional: { when: "age", op: "gt", value: 35 } };
  const root = parseHtml(render(node)).querySelector('[data-lg-node="result"]');
  expect(root).toBeTruthy();
  expect(root!.querySelector('[data-lg-var="answer:age"]')?.textContent).toBe("");
  expect(root!.textContent.trim()).toBe("");
});

it("draws optional signs, label and small line in order as escaped text", () => {
  register();
  const props = { number: { num: 15 }, before: "$<", after: "&+", label: 'A "<b>fact</b>"', small_line: "<em>Source</em>" };
  const root = parseHtml(render(stat(props))).querySelector('[data-lg-dyn="BigNumber"]');
  expect(root?.querySelector("strong")?.textContent).toBe("$<15&+");
  expect(root?.textContent).toContain(props.label + props.small_line);
  expect(root?.querySelector("small")?.textContent).toBe(props.small_line);
  expect(root?.querySelector("b")).toBeNull();
  expect(root?.querySelector("em")).toBeNull();
});

it("emits the stored look and tile count on the same root and uses Brand for a solid panel", () => {
  register();
  const looks = ["plain", "card", "soft_tint", "circle", "solid_panel", "tiles_row", "number_and_tiles"];
  for (const [index, look] of looks.entries()) {
    const tiles = index % 4 + 1;
    const html = render(stat({ number: { num: 150 }, look, tiles_per_row: tiles }));
    const root = parseHtml(html).querySelector('[data-lg-dyn="BigNumber"]')?.children[0];
    expect(root?.getAttribute("data-hl-look")).toBe(look);
    expect(root?.getAttribute("data-hl-tiles")).toBe(String(tiles));
    if (look === "solid_panel") expect(html).toContain("var(--lg-dyn-role-brand_primary,");
  }
  const bad = render(stat({ number: { num: 150 }, look: 'card" extra="value', tiles_per_row: 5 }));
  expect(bad).not.toMatch(/data-hl-look|data-hl-tiles|extra=/);
});

it("keeps existing sections byte-identical and selects the highlight pack only for BigNumber", () => {
  l3.register();
  function delivery(node: unknown) {
    const config = { sections: [{ components: projectSectionComponents(section(node)) }] } as LeadgenPublicConfig;
    return { html: render(node), dynamic: usesDynamic(config), packs: packsFor(config) };
  }
  const classic = { type: "TextBlock", question_id: "fact", props: { text: "150 days" } };
  const highlightedText = { ...classic, props: { ...classic.props, dyn: { highlight: { words: ["days"] }, count_up: {} } } };
  const before = [classic, highlightedText].map(delivery);
  expect(before.map(page => page.dynamic)).toEqual([false, true]);
  register();
  expect([classic, highlightedText].map(delivery)).toEqual(before);
  const added = delivery(stat({ number: { num: 150 } }));
  expect(added.dynamic).toBe(true);
  expect(added.packs.first).toContain("highlight");
  expect(added.packs.later).toEqual([]);
});
