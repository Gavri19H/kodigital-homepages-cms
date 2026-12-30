import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "part-trust";
const badges = entry + "/content/badges";
const bar = {
  type: "TrustBar", question_id: "trust_points", props: { layout: "stacked", items: [
    { text: "  Verified  ", icon: "✓" },
    { icon: "★", text: "Rated locally", source: { name: "Directory", edition: 2 } },
    { text: "No spam" },
  ] },
} satisfies LeadgenComponentNode;
const strip = {
  type: "LogoStrip", question_id: "partners", props: { logos: [
    { mediaId: "first.svg", alt: "First partner", size: "l" },
    { mediaId: "second.svg", alt: "Second partner" },
  ] },
} satisfies LeadgenComponentNode;
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const rows: { content_json: string }[] = existsSync(copy) ? JSON.parse(readFileSync(copy, "utf8")) : [];
const copied = rows.flatMap(row => flattenComponents((JSON.parse(row.content_json) as LeadgenSectionContent).components));
const examples: LeadgenComponentNode[] = [bar, strip].map(fallback => copied.find(node => node.type === fallback.type) ?? fallback);

interface Inspector {
  select(node: LeadgenComponentNode): void;
  onInput(id: string): void;
  canSave(): boolean;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
}

function openTrust(node: LeadgenComponentNode) {
  expect(entryForNode(node)).toBe(entry);
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const document = miniDocument(html);
  const api: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  api.select(node);
  const panel = document.querySelector('[data-insp-entry="part-trust"]')!;
  expect(panel.hidden).toBe(false);
  return { api, panel };
}

function expectUnchanged(api: Inspector, node: LeadgenComponentNode, bytes: string) {
  const saved = api.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(bytes);
  expect(JSON.stringify(node)).toBe(bytes);
  expect(api.canSave()).toBe(false);
}

it.each(examples)("opens $type as Trust and keeps both stored lists untouched", node => {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const bytes = JSON.stringify(node);
  const { api, panel } = openTrust(node);
  expectUnchanged(api, node, bytes);
  expect(spec.pending).not.toContain(badges);
  expect(panel.querySelector('[data-insp-control="' + badges + '"]')!.hidden).toBe(false);
  const logos = panel.querySelector('[data-insp-control="' + entry + '/content/logos"]')!;
  const descriptions = Array.isArray(node.props?.logos) ? node.props.logos.map(logo => logo.alt || "") : [];
  expect(logos.querySelectorAll("[data-p06-logo-alt]").map(input => input.value)).toEqual(descriptions);
  const show = panel.querySelector('[data-insp-control="' + entry + '/content/show"]')!;
  expect(show.querySelector('[aria-pressed="true"]')?.textContent).toBe("Both");
  expectUnchanged(api, node, bytes);
});

it("renders a one-text edit from the pair widget mounted on a TrustBar fixture", () => {
  // Exercise the real list and binder on a TrustBar alone while the shared production entry awaits its type guard.
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ TrustBar: entry }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "4", entries: [entry], pending: [], bindings: {
    [badges]: { kind: "widget", widget: "list", covers: [badges], owns: ["props.items"],
      config: { mode: "values", path: "props.items", row: "pair" } },
  } }]);
  const bytes = JSON.stringify(bar);
  const { api, panel } = openTrust(bar);
  expectUnchanged(api, bar, bytes);
  const input = panel.querySelectorAll('[data-insp-widget-slot="list"] input')
    .find(field => field.getAttribute("aria-label") === "Text 2")!;
  expect(input.value).toBe(bar.props.items[1]!.text);
  input.value = "Rated by customers & partners";
  input.fire("input");
  const saved = api.collect(bar);
  const expected = structuredClone(bar);
  expected.props.items[1]!.text = input.value;
  expect(saved.changed).toBe(true);
  expect(JSON.stringify(saved.record)).toBe(JSON.stringify(expected));
  expect(JSON.stringify(bar)).toBe(bytes);

  const content = { components: [saved.record, strip] };
  expect(validateSectionContent(content).errors).toEqual([]);
  const { sections } = makeResolved([{ public_id: "trust_section", content_version: 1 }]);
  sections[0]!.section.content_json = JSON.stringify(content);
  sections[0]!.section.headline_text = "Our partners";
  sections[0]!.section.continue_mode = "button";
  for (const frame of [null, effectiveFrame("centered").frame]) {
    const visitor = miniDocument(renderVariantSectionsHtml(sections, getFunnelDesign(), frame));
    expect(visitor.querySelectorAll(".lg-trustbar-stacked .lg-trustbar-text").map(el => el.textContent))
      .toEqual(expected.props.items.map(item => item.text));
    expect(visitor.querySelectorAll(".lg-logo-strip-img").map(el => el.getAttribute("alt")))
      .toEqual(strip.props.logos.map(logo => logo.alt));
  }
});
