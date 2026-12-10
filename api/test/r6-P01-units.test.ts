import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { groups } from "../src/admin/leadgen/dynamic/l2/units";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const haveSnapshot = existsSync(snapshot);
const rows: { id: number; public_id: string; content_json: string }[] = JSON.parse(readFileSync(
  haveSnapshot ? snapshot : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url), "utf8",
));
const examples = [
  { type: "ButtonAnswerGroup", entry: "part-choice", row: haveSnapshot ? 123 : 5 },
  { type: "IconCardAnswerGrid", entry: "part-choice", row: haveSnapshot ? 72 : 6 },
  { type: "ImageCardAnswerGrid", entry: "part-picture-answers", row: haveSnapshot ? 85 : 22 },
] as const;

type Example = typeof examples[number];
type Units = {
  pair: "kg_lbs" | "custom"; start: "a" | "b" | "country"; labels: Record<string, string>;
  custom?: { a: string; b: string }; follow?: string; b_countries?: string[];
  switch_look?: string; switch_place?: string;
};
function stored(example: Example) {
  const row = rows.find(r => r.id === example.row)!;
  const part: LeadgenComponentNode = JSON.parse(row.content_json).components.find((item: LeadgenComponentNode) => item.type === example.type);
  return { row, part };
}
const saved: Units = {
  pair: "custom", custom: { a: "km", b: "miles" }, follow: "old_distance", start: "country", b_countries: ["US", "GB"],
  labels: {}, switch_place: "under_headline", switch_look: "text_links",
};
function withSettings(part: LeadgenComponentNode, units: Units) {
  return { ...part, props: { ...part.props, dyn: { ...(part.props?.dyn as Record<string, unknown> | undefined), choice_units: units } } };
}

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  seedNewPart(type: string): unknown;
};
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const group = groups.find(item => item.key === "choice_units")!;
  script = new Script("(function(){" + group.script + "}());\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function open(example: Example, settings: Units | null = saved, quoteId: number | null = null, previewQuote = "", canvas = false) {
  const { row, part } = stored(example);
  const node = settings ? withSettings(part, structuredClone(settings)) : part;
  const html = renderInspectorV2({ sectionPublicId: row.public_id, quoteId, live: false }, { entries: [example.entry] });
  const document = miniDocument('<html><body><iframe id="lg-studio-canvas-frame"></iframe><main data-section-public-id="' + row.public_id + '">' + html +
    '</main><select data-frame-pick-quote><option value="' + previewQuote + '" selected>Preview</option></select></body></html>');
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_public_id: "one" }, { quote_public_id: "two" }] } });
    const quote = new URL(url, "http://local.test").searchParams.get("quote_id");
    return Response.json({ groups: [{ items: [{ id: "ready:unitlabel_distance_" + quote, label: "Distance " + quote + " · unit chosen" }] }] });
  });
  const registered: Record<string, unknown> = {};
  const state = { public_id: row.public_id, content: { components: [node] } };
  const canvasDoc = miniDocument('<html><head></head><body><div id="lg-studio-canvas-render">' + (canvas ? studioCanvasDocument({ components: [
    { type: "QuestionHeadline", question_id: "unit_title", props: { text: "Pick a goal" } },
    { type: "Subheadline", question_id: "hint", props: { text: "For this month" } }, node,
  ] }, getFunnelDesign()) : "") + '</div></body></html>');
  if (canvas) {
    for (const element of canvasDoc.root.all()) {
      // The shared mini-DOM implements Element.textContent; a browser Text node replaces its own data.
      for (const child of element.childNodes.filter(node => node.nodeType === 3)) {
        Object.defineProperty(child, "textContent", { get: () => child.text, set: (value: string) => { child.text = value; } });
      }
      Object.assign(element, { insertBefore(child: MiniNode, next: MiniNode | null) {
        child.parentNode?.removeChild(child);
        element.childNodes.splice(next ? element.childNodes.indexOf(next) : element.childNodes.length, 0, child);
        child.parentNode = element;
      } });
      Object.defineProperty(element, "nextSibling", { get() {
        const siblings = element.parentNode?.childNodes ?? [];
        return siblings[siblings.indexOf(element) + 1] ?? null;
      } });
    }
    Object.assign(document.getElementById("lg-studio-canvas-frame")!, { contentDocument: canvasDoc });
  }
  const window = { location: { search: quoteId === null ? "?inspector=2" : "?inspector=2&quote_id=" + quoteId },
    __LG_STUDIO_DYN__: { _groups: registered, group(key: string, group: unknown) { registered[key] = group; } } };
  const client = script.runInNewContext({ document, window, state, fetch, URL, URLSearchParams, navigator: { language: "en-US" }, selectedNode: () => node }) as Inspector;
  Object.assign(client, { studio: { state: () => state, selected: () => node, on() {} } });
  client.select(node);
  const fields = (name: string) => document.querySelector('[data-insp-control="' + example.entry + '/content/units-for-these-answers/' + name + '"]')!;
  return { document, canvasDoc, client, node, row, fields, fetch };
}

function element(root: MiniNode, selector: string) {
  const item = root.querySelector(selector);
  expect(item, selector).toBeTruthy();
  return item!;
}
const lookup = "follow-the-unit-picked-on";
const countryList = "countries-that-start-in-the-second-unit";
const customPair = "custom-pair-first-unit-saved-second-unit";
function edits() {
  return [
    { name: customPair, field: "custom", bad: { a: "", b: "ft" }, after: { ...saved, custom: { a: "km", b: "yards" } },
      drive(row: MiniNode) {
        const b = element(row, '[data-l2="units-b"]');
        expect([element(row, '[data-l2="units-a"]').value, b.value]).toEqual(["km", "miles"]);
        b.value = "yards"; b.fire("input");
      } },
    { name: lookup, field: "follow", bad: "/invalid", after: { ...saved, follow: "distance_17" },
      drive(row: MiniNode) {
        const match = element(row, '[data-l2="units-follow"]');
        expect(match.value).toBe("old_distance");
        match.value = "distance_17"; match.fire("change");
      } },
    { name: "start-in", field: "start", bad: "metric", after: Object.fromEntries(Object.entries({ ...saved, start: "b" }).filter(([key]) => key !== "b_countries")),
      drive(row: MiniNode) {
        expect(element(row, '[data-insp-option="By the visitor’s country"]').getAttribute("aria-pressed")).toBe("true");
        element(row, '[data-insp-option="Second unit"]').click();
      } },
    { name: countryList, field: "b_countries", bad: ["ZZ"], after: { ...saved, b_countries: ["US", "GB", "CA"] },
      drive(row: MiniNode) {
        expect(element(row, '[data-l2="units-country"][value="GB"]').checked).toBe(true);
        const ca = element(row, '[data-l2="units-country"][value="CA"]');
        ca.checked = true; ca.fire("change");
      } },
    { name: "switch-sits", field: "switch_place", bad: "below", after: { ...saved, switch_place: "above_answers" },
      drive(row: MiniNode) {
        expect(element(row, '[data-insp-option="Under the headline"]').getAttribute("aria-pressed")).toBe("true");
        element(row, '[data-insp-option="Above the answers"]').click();
      } },
    { name: "unit-switch-on-the-page", field: "switch_look", bad: "tabs", after: { ...saved, switch_look: "hidden" },
      drive(row: MiniNode) {
        expect(element(row, '[data-insp-option="Text links"]').getAttribute("aria-pressed")).toBe("true");
        element(row, '[data-insp-option="Hidden"]').click();
      } },
  ];
}

describe.each(examples)("$type units from a saved section", example => {
  it.each(edits())("$name reads, writes just its setting, validates and projects on reload", async edit => {
    const ui = open(example, saved, 17);
    const field = ui.fields(edit.name);
    expect(field.hasAttribute("data-insp-pending")).toBe(false);
    expect(ui.client.collect(ui.node)).toEqual({ changed: false, record: ui.node });
    if (edit.name === lookup) {
      await vi.waitFor(() => expect(field.querySelector('option[value="distance_17"]')).toBeTruthy());
    }
    edit.drive(field);
    const result = ui.client.collect(ui.node);
    expect(result.changed).toBe(true);
    expect(result.record).toEqual(withSettings(ui.node, edit.after as Units));
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
    expect(dynOptionGroups().find(group => group.key === "choice_units")!.project(edit.after, result.record)).toEqual(edit.after);
    const invalid = withSettings(ui.node, { ...saved, [edit.field]: edit.bad });
    expect(validateSectionContent({ components: [invalid] }).errors.length).toBeGreaterThan(0);
    ui.client.select(result.record);
    expect(ui.client.collect(result.record)).toEqual({ changed: false, record: result.record });
  });

  it("collects the complete saved record byte-for-byte and keeps unconfigured keys absent on a new part", () => {
    const ui = open(example, null);
    expect(JSON.stringify(ui.client.collect(ui.node))).toBe(JSON.stringify({ record: ui.node, changed: false }));
    expect(ui.client.seedNewPart(example.type)).not.toHaveProperty("dyn.choice_units");
    const stored = withSettings(ui.node, saved);
    const without = structuredClone(stored) as LeadgenComponentNode;
    delete (without.props!.dyn as Record<string, unknown>).choice_units;
    function packs(part: LeadgenComponentNode) {
      const resolved = makeResolved([{ public_id: ui.row.public_id, content_version: 1 }]);
      const walkFit = example.entry === "part-choice" && example.type === "ButtonAnswerGroup";
      resolved.quote.public_id = walkFit ? "lgq_01M9AX1KXYHGXDQWSVBRFYKE31" : "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
      resolved.funnel.public_id = walkFit ? "lgf_01M9AX1KXYK1F486JY30EEF17K" : "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4";
      resolved.variant.public_id = walkFit ? "lgn_01M9AX1KXY9SQSSP4HAYR48G8F" : "lgn_01M99DB8M0R6TJ3R8Q7C8YP40A";
      resolved.sections[0]!.section.content_json = JSON.stringify({ components: [part] });
      return packsFor(buildPublicConfig(resolved, getFunnelDesign())).first;
    }
    expect(packs(stored)).toContain("l2-units");
    expect(packs(without)).not.toContain("l2-units");
  });

  it("loads unit sources from every using funnel when a different preview funnel is selected", async () => {
    const ui = open(example, saved, null, "unrelated");
    const follow = ui.fields(lookup);
    await vi.waitFor(() => {
      expect(follow.querySelector('option[value="distance_one"]')).toBeTruthy();
      expect(follow.querySelector('option[value="distance_two"]')).toBeTruthy();
    });
    expect(follow.querySelector('option[value="distance_unrelated"]')).toBeNull();
    expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/sections/" + ui.row.public_id + "/usage");
    expect(ui.client.collect(ui.node)).toEqual({ changed: false, record: ui.node });
  });
});

it.each(examples)("draws the saved switch under the headline and second-unit labels in the $type Studio canvas", async example => {
  const { part } = stored(example);
  const value = String(part.choices![0]!.value);
  const settings = { ...saved, labels: { [value]: "Three miles" } };
  const ui = open(example, settings, 17, "", true);
  await vi.waitFor(() => expect(ui.canvasDoc.querySelector('[data-l2-units="text_links"]')).toBeTruthy());
  const wrap = ui.canvasDoc.querySelector('[data-l2-choice-units]')!;
  const headline = ui.canvasDoc.querySelector(".lg-headline")!;
  const siblings = headline.parentNode!.children;
  expect(siblings[siblings.indexOf(headline) + 1]).toBe(wrap);
  expect(element(wrap, '[aria-pressed="true"]').textContent).toBe("miles");
  expect(element(ui.canvasDoc.root, '[data-lg-choice="' + value + '"]').textContent).toContain("Three miles");
  element(ui.fields("unit-switch-on-the-page"), '[data-insp-option="Hidden"]').click();
  await vi.waitFor(() => expect(ui.canvasDoc.querySelector("[data-l2-choice-units]")).toBeNull());
});
