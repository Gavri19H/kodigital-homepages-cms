import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent, type DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderTable } from "../src/public/leadgen/dynamic/table/render";
import { miniDocument } from "./helpers/mini-dom";

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function render(...parts: DynamicComponentNode[]): string {
  const nodes = parseSectionComponents(JSON.stringify({ components: parts }));
  return renderSectionComponents(nodes, getFunnelDesign());
}

function config(...parts: DynamicComponentNode[]): LeadgenPublicConfig {
  const nodes = parseSectionComponents(JSON.stringify({ components: parts }));
  return { sections: [{ components: nodes.map((node, index) => toPublicComponent(node, index)) }] } as LeadgenPublicConfig;
}

const table = (props: Record<string, unknown>) => ({ type: "Table", question_id: "comparison", props });
const comparison = table({
  columns: ["Now", "Goal"], heading_row: true,
  rows: [
    [{ text: "Now {{v:goal}} kg", spans: { goal: { var: "answer:now_weight", format: "whole" } } },
      { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight" } } }],
    [{ text: "<i>{{v:goal}}</i>", spans: { goal: { var: "answer:caption" } } },
      { text: "Screen {{v:goal}} / {{v:unknown}}", spans: { goal: { var: "ready:screen_number" } } }],
    [{ text: "Unpicked {{v:goal}}" }, { text: "Keep & compare" }],
  ],
});

it("removes tokens from the first paint and keeps the picked templates in the public Table config", () => {
  expect(validateSectionContent({ components: [comparison] }).errors).toEqual([]);
  expect(toPublicComponent(comparison).props).toEqual(comparison.props);
  const doc = miniDocument(render(comparison));
  expect(doc.querySelectorAll("tbody th,tbody td").map(cell => cell.textContent))
    .toEqual(["Now  kg", " kg", "<i></i>", "Screen  / ", "Unpicked ", "Keep & compare"]);
  expect(doc.querySelector("tbody i")).toBeNull();
  expect(packsFor(config(comparison)).first).toEqual(expect.arrayContaining(["table", "l1"]));
});

const weight = (key: string, field: string) => ({
  type: "NumberInputQuestion", question_id: field, question_key: key, internal_field: field, props: { label: "Weight" },
});
const questions = [weight("now_weight", "current_mass"), weight("goal_weight", "target_mass"), {
  type: "FreeTextQuestion", question_id: "note", question_key: "caption", internal_field: "note", props: { label: "Caption" },
}];

it.each(["l1 first", "l1 after Table boot"])("fills and refills each cell as text with the actual packs (%s)", async order => {
  const sections = [...config(...questions).sections, ...config(comparison).sections];
  const doc = miniDocument(`<html><body><section>${render(...questions)}</section><section hidden>${render(comparison)}</section></body></html>`);
  const screens = doc.querySelectorAll("section");
  for (const host of doc.querySelectorAll("[data-question-id],[data-lg-dyn-id]")) {
    Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });
  }
  const win = new EventTarget() as EventTarget & { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (order === "l1 first") await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/table/client/pack");

  const answers: Record<string, unknown> = { current_mass: 81.6, note: "<b>Now & later</b>" };
  const runtime = win.__LG_DYN__;
  let current = 0;
  runtime.c("boot", { config: { sections }, sectionEl: (i: number) => screens[i], answers: () => answers, current: () => current });
  if (order !== "l1 first") await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
  await Promise.resolve(); // l1 publishes its initial lg:dyn-vars after boot.
  const cells = doc.querySelectorAll("tbody th,tbody td");
  const texts = () => cells.map(cell => cell.textContent);
  expect(texts()).toEqual(["Now 82 kg", " kg", "<i><b>Now & later</b></i>", "Screen 1 / ", "Unpicked ", "Keep & compare"]);
  expect(cells[2]!.innerHTML).toBe("&lt;i&gt;&lt;b&gt;Now &amp; later&lt;/b&gt;&lt;/i&gt;");
  expect(doc.querySelectorAll("thead th").map(cell => cell.textContent)).toEqual(["Now", "Goal"]);

  answers.target_mass = 72;
  runtime.c("answer", "goal_weight", 72);
  expect(texts().slice(0, 2)).toEqual(["Now 82 kg", "72 kg"]);
  answers.target_mass = 0;
  runtime.c("answer", "goal_weight", 0);
  expect(cells[1]!.textContent).toBe("0 kg");
  delete answers.target_mass;
  runtime.c("answer", "goal_weight", undefined);
  expect(cells[1]!.textContent).toBe(" kg");

  current = 1;
  screens[current]!.hidden = false;
  runtime.c("screenEnter", current, sections[current], screens[current]);
  await Promise.resolve();
  expect(cells[3]!.textContent).toBe("Screen 2 / ");
});

it("keeps the existing Table renderer and projection byte-for-byte for rows without spans", () => {
  const props = { columns: ["Now", "Goal"], rows: [[{ text: "Literal {{v:goal}}" }, { text: "<b>75</b> & 80" }]] };
  const part = table(props);
  expect(render(part)).toBe(`<div class="lg-question-card"><div data-lg-dyn="Table" data-lg-dyn-id="comparison">${renderTable(props)}</div></div>`);
  expect(JSON.stringify(toPublicComponent(part))).toBe(JSON.stringify({ type: "Table", question_id: "comparison", props, dyn_id: "comparison" }));
});

const logoRow = { type: "LogoStrip", question_id: "partners", props: { logos: [
  { mediaId: "partners/one.png", alt: "One", size: "s" }, { mediaId: "partners/two.png", alt: "Two", size: "l" },
] } };
const trustPoints = { type: "TrustBar", question_id: "points", props: { items: [{ text: "Accredited" }] } };
function withLook(part: typeof logoRow | typeof trustPoints, trust_look: unknown) {
  return { ...part, props: { ...part.props, dyn: { trust_look } } };
}

it("scopes the pack's greyscale rule to every image of the opted-in Logo row, preserving image dimensions", async () => {
  const grey = withLook(logoRow, { logo_colour: "greyed_out" });
  const original = { ...logoRow, question_id: "original" };
  expect(dynOptionGroups().find(group => group.key === "trust_look"))
    // Slice P06 (r6-p06/trust.ts) extends the group to a reassurance / secure badge TextBlock.
    .toMatchObject({ lane: "trust", forTypes: ["TrustBar", "LogoStrip", "TextBlock"], packs: ["trust"] });
  for (const part of [grey, withLook(trustPoints, { logo_colour: "greyed_out" })]) {
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    expect(toPublicComponent(part).dyn).toEqual({ trust_look: { logo_colour: "greyed_out" } });
  }
  expect(packsFor(config(grey)).first).toContain("trust");
  const doc = miniDocument(`<html><head></head><body>${render(grey, original, trustPoints)}</body></html>`);
  vi.stubGlobal("document", doc);
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/trust/client/pack");
  const css = doc.head!.querySelector("style")!.textContent;
  const rule = /([^{}]+)\{\s*filter:\s*grayscale\((?:1|100%)\);?\s*\}/.exec(css);
  expect(rule?.[1]).toMatch(/\[data-[\w-]+=["']?greyed_out/);
  const greyImages = doc.querySelectorAll('[data-question-id="partners"] img');
  expect(greyImages).toHaveLength(2);
  expect(doc.querySelectorAll(rule![1]!.trim())).toEqual(greyImages);
  expect(doc.querySelector('[data-question-id="partners"]')!.innerHTML).toBe(doc.querySelector('[data-question-id="original"]')!.innerHTML);
});

it("keeps original colours, classic markup and the public config bytes for unconfigured Trust points and Logo rows", () => {
  const bytes = (part: DynamicComponentNode) => [render(part), JSON.stringify(toPublicComponent(part))];
  const before = [bytes(logoRow), bytes(trustPoints)];
  for (const part of [logoRow, trustPoints]) {
    const original = withLook(part, { logo_colour: "original" });
    expect(validateSectionContent({ components: [original] }).errors).toEqual([]);
    expect(bytes(original)).toEqual(bytes(part));
    for (const content of [part, original]) {
      expect(usesDynamic(config(content))).toBe(false);
      expect(packsFor(config(content))).toEqual({ first: [], later: [] });
    }
  }
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect([bytes(logoRow), bytes(trustPoints)]).toEqual(before);
});

it.each([
  [null, ""], ["greyed_out", ""], [{ logo_colour: "blue" }, ".logo_colour"],
  [{ logo_colour: "greyed_out", other: "value" }, ".other"],
])("rejects an invalid Trust setting at its own field (case %#)", (look, suffix) => {
  const part = withLook(logoRow, look);
  expect(validateSectionContent({ components: [part] }).errors).toContainEqual({
    path: "components[0].props.dyn.trust_look" + suffix, code: "invalid_trust_look", message: expect.stringMatching(/\S/),
  });
  expect(toPublicComponent(part).dyn).toBeUndefined();
  expect(render(part)).toBe(render(logoRow));
  expect(packsFor(config(part)).first).not.toContain("trust");
});
