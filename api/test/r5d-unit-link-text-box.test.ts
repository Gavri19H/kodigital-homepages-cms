// R5-D fail-before/pass-after on the stored shapes of the Walk hand build (quote lgq_01M99DB8M0K7Y53H7NS2S9TE17).
// 1. Walk 15's unit link opened from the Sections list (no quote on the page) lists Walk 14 by name and keeps it.
// 2. The BMI badge Text part: Background None / Soft box / Soft pill (ruling C-5), drawn filled for visitors.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { groups as adminGroups } from "../src/admin/leadgen/dynamic/l2/units";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { spec as partsContent } from "../src/admin/leadgen/inspector/spec/parts-content";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
ensureDynamicRegistered();

type Part = { type: string; question_id: string; internal_field?: string; props: Record<string, unknown> & { dyn?: Record<string, unknown> } };
interface Inspector { select(node: Part | null): void; collect(node: Part): { record: Part; changed: boolean } }

// Walk 15 as stored (editor form of q_mxdwpvrh_6db9).
function walk15(): Part {
  return {
    type: "NumberInputQuestion", question_id: "q_mxdwpvrh_6db9", internal_field: "goalWeightKg", answer_type: "number",
    required: true, client_validation: { required: true, min: 30, max: 300 },
    props: { label: "Goal weight", min: 30, max: 300, dyn: {
      units: { pair: "kg_lbs", start: "a", follow: "currentWeightKg" }, number_look: { look: "big" }, choice_look: { label: "hidden" },
    } },
  } as Part;
}

const numberControl = "part-number/content/units/units";
const unitsWidget = inspectorWidgets().find(def => def.id === "units")!;
function unitsPage() {
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ NumberInputQuestion: "part-number" }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: ["part-number"], pending: [],
    bindings: { [numberControl]: { kind: "widget", widget: "units", covers: [numberControl], owns: unitsWidget.owns } },
  }]);
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue(adminGroups);
  try {
    // The Sections list opens the studio without a quote: quoteId null, the editor carries the section id.
    const inspector = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "lgs_walk15" });
    const html = `<div id="lg-section-editor" data-section-public-id="lgs_walk15"><main id="lg-studio-inspector">` +
      `<div data-insp-legacy hidden>${studioDynInspectorPanels(true).content}</div>${inspector}</main></div>`;
    // X5: the full editor (?inspector=2) draws this group with its v2 script; the flag-off Studio keeps its bytes.
    return { html, script: `${studioDynClient(true)!.script}\n${inspectorClientScript()}` };
  } finally {
    vi.restoreAllMocks();
  }
}

// The real reply shapes: GET /sections/:id/usage (sections-handlers.ts) and GET /dyn/variables (l1/samples.ts).
function api(url: string) {
  if (url === "/api/admin/leadgen/sections/lgs_walk15/usage") {
    return { usage: { variants: [{ quote_id: 16, quote_public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", quote_name: "Walk challenge (CMS build)",
      quote_status: "active", funnel_public_id: "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4", funnel_name: "Funnel A",
      variant_public_id: "lgn_01M99DB8M0R6TJ3R8Q7C8YP40A", variant_label: "A", variant_status: "active", position: 15 }], rules: [] },
    live_funnels: 1 };
  }
  if (url === "/api/admin/leadgen/dyn/variables?quote_id=lgq_01M99DB8M0K7Y53H7NS2S9TE17") {
    return { groups: [{ group: "Ready-made", items: [
      { id: "ready:unitlabel_currentWeightKg", label: "Current weight · unit chosen", group: "Ready-made", valueType: "text",
        choices: [{ label: "kg", value: "kg" }, { label: "lbs", value: "lbs" }], defaultSample: "kg", example: "kg" },
      { id: "ready:unitlabel_goalWeightKg", label: "Goal weight · unit chosen", group: "Ready-made", valueType: "text",
        choices: [{ label: "kg", value: "kg" }, { label: "lbs", value: "lbs" }], defaultSample: "kg", example: "kg" },
      { id: "ready:unitlabel_heightCm", label: "Height · unit chosen", group: "Ready-made", valueType: "text",
        choices: [{ label: "cm", value: "cm" }, { label: "ft + in", value: "ft + in" }], defaultSample: "cm", example: "cm" },
    ] }] };
  }
  throw new Error("unexpected " + url);
}

it("lists Walk 14 by name on Walk 15's unit link with no quote on the page, and never rewrites the link on open", async () => {
  const fetch = vi.fn(async (url: string) => ({ ok: true, json: async () => api(url) }));
  const { html, script } = unitsPage();
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  runInNewContext(script, { document, window, fetch });
  const node = walk15();
  const original = JSON.stringify(node);
  window.__LG_INSPECTOR__.select(node);
  const slot = document.querySelector(`[data-insp-control="${numberControl}"] [data-insp-widget-slot="units"]`)!;
  const follow = slot.querySelector('[data-l2="units-follow"]')!;
  await vi.waitFor(() => expect(follow.querySelector('option[value="currentWeightKg"]')?.textContent).toBe("Current weight"));
  expect(follow.value).toBe("currentWeightKg");
  const labels = follow.querySelectorAll("option").map((option: MiniNode) => option.textContent);
  expect(labels).toEqual(["No other question", "Current weight"]);
  expect(labels).not.toContain("Custom (kept)");
  expect(fetch).toHaveBeenCalledWith("/api/admin/leadgen/sections/lgs_walk15/usage");
  const untouched = window.__LG_INSPECTOR__.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);
});

// The Healthy range badge as stored (editor form of q_mxdxcvf7_gc2e).
function badge(dyn: Record<string, unknown> = {}): Part {
  return {
    type: "TextBlock", question_id: "q_mxdxcvf7_gc2e",
    props: { role: "heading", text: "BMI {{v:s1}} · Healthy range", dyn: {
      vars: { spans: { s1: { var: "calc:c1", format: "dec1" } } }, ...dyn,
    } },
    design_overrides: { featureColor: "#2FA66A" },
  } as Part;
}

function openText(node: Part) {
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: ["part-text"] });
  const document = miniDocument(`<html><head></head><body><aside id="lg-studio-inspector" hidden></aside>${html}</body></html>`);
  const implementations: Record<string, unknown> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: implementations, group: (key: string, group: unknown) => { implementations[key] = group; } } };
  const scope = { document, window, selectedNode: () => node, Event, URL, MutationObserver: class { observe() {} } };
  const definition = dynInspectorGroups().find(group => group.key === "text_look")!;
  expect(definition).toBeDefined();
  runInNewContext("(function () {" + definition.script + "}());", scope);
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  Object.assign(client, { studio: { selected: () => node, state: () => ({}), on() {} } });
  client.select(node);
  // C-11: catalogue soft box model — a Background row (None / Soft box in a theme colour) and a Box shape row (Box / Pill).
  const field = document.querySelector('[data-insp-control="part-text/style/background"]')!;
  const shapeRow = document.querySelector('[data-insp-control="part-text/style/box-shape"]')!;
  const pressed = (row: MiniNode) => row.querySelector('[aria-pressed="true"]')?.textContent;
  const choose = (value: string) => {
    if (value === "none") { field.querySelector('[data-insp-option="None"]')!.click(); return; }
    if (pressed(field) !== "Soft box in a theme colour") field.querySelector('[data-insp-option="Soft box in a theme colour"]')!.click();
    shapeRow.querySelector('[data-insp-option="' + (value === "pill" ? "Pill" : "Box") + '"]')!.click();
  };
  const shown = () => pressed(field) === "None" ? "none" : pressed(shapeRow) === "Pill" ? "pill" : "box";
  return { client, choose, shown, field, shapeRow };
}

// C-11: catalogue soft box model (20-content.js:139-141). The combined Soft pill radio (C-5) is withdrawn.
it("offers Background None / Soft box and a separate Box shape row; a shape is never stored without the box", () => {
  expect(partsContent.pending).not.toContain("part-text/style/background");
  // C-11: catalogue soft box model. Box shape is its own row, shown only beside the soft box (a bare shape still fails).
  expect(partsContent.pending).not.toContain("part-text/style/box-shape");
  const node = badge();
  const original = JSON.stringify(node);
  const { client, choose, shown, field, shapeRow } = openText(node);
  expect(field.querySelectorAll("[data-insp-option]").map((chip: MiniNode) => chip.getAttribute("data-insp-option")))
    .toEqual(["None", "Soft box in a theme colour"]);
  expect(shapeRow.hidden).toBe(true);
  expect(shown()).toBe("none");
  expect(JSON.stringify(client.collect(node).record)).toBe(original);
  choose("none");
  expect(client.collect(node).changed).toBe(false);
  choose("pill");
  const edited = client.collect(node);
  expect(edited.changed).toBe(true);
  expect(edited.record.props.dyn).toEqual({ ...node.props.dyn, text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
  expect(validateSectionContent({ components: [edited.record] } as never).errors).toEqual([]);
});

it("reads a stored pill, writes nothing on open or re-pick, Soft box drops the shape and None clears both", () => {
  const stored = badge({ text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
  const original = JSON.stringify(stored);
  const pill = openText(stored);
  expect(pill.shown()).toBe("pill");
  pill.choose("pill");
  expect(JSON.stringify(pill.client.collect(stored).record)).toBe(original);
  pill.choose("box");
  const box = pill.client.collect(stored).record;
  expect(box.props.dyn!.text_look).toEqual({ background: "soft_box_theme_colour" });
  expect(validateSectionContent({ components: [box] } as never).errors).toEqual([]);

  const again = badge({ text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
  const none = openText(again);
  none.choose("none");
  const cleared = none.client.collect(again).record;
  // C-11: catalogue soft box model. Each row deletes only its own leaf; the emptied look object stays (draws nothing).
  expect(cleared.props.dyn).toEqual({ vars: again.props.dyn!.vars, text_look: {} });
  expect(validateSectionContent({ components: [cleared] } as never).errors).toEqual([]);
});

it("draws a stored Soft pill as a filled pill for visitors", () => {
  const text = badge({ text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
  const html = renderComponent(text as never, defaultFunnelDesign);
  // C-11: catalogue soft box model. Outside a Card the tint is the Brand role (inside one it follows the Card's colour).
  // FULL-INT: P06 hunk H4 names the inherited card tint --lg-text-box-tint.
  expect(html).toMatch(/background:color-mix\(in srgb,var\((?:--lg-text-box-tint,var\()?--lg-dyn-role-brand_primary,transparent\)\)? 8%,/);
  expect(html).toContain("border-radius:var(--lg-radius-full)");
});
