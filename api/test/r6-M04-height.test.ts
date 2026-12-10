// R6 M04 — "Height" (Auto / Small / Medium / Large / Custom (drag the edge)) on 50 part entries, bound through the
// M04 std() hook to the r6-m04 widget on today's stored field design_overrides.size.height.
// Real stored shapes: prod-snapshot-3 leadgen_sections.json (Walk 13 = row 71, funnel 41; row 82 for containers, Visual,
// Rating, Checkout, ImageBlock). The Studio drive is the wc-4 harness (real flag-on Studio island + real PATCH body).
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { HEIGHT_CONTROLS, HEIGHT_WIDGET } from "../src/admin/leadgen/inspector/spec/std/M04";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { HEIGHT_OPTIONS } from "../src/admin/leadgen/inspector/widgets/r6/m04";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { CLASSIC_SIZED_TYPES, partHeightCss, withPartHeight } from "../src/public/leadgen/dynamic/r6-m04/height";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { miniDocument } from "./helpers/mini-dom";

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
type Node = { type: string; question_id?: string; design_overrides?: Record<string, unknown>; children?: Node[]; [key: string]: unknown };
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const walk13 = rows.find(item => item.id === 71)!;

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
// No registry reset between tests: it would also empty the inspector widget registry (adapter.ts uses createDynRegistry),
// and the widget modules register once per file.
afterEach(() => { vi.restoreAllMocks(); });

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? [control, ...flatten(control.items)] : [control]);
}
const catalogueControl = new Map(CATALOGUE.flatMap(entry => flatten(entry.controls)).map(control => [control.id, control]));
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));
const pendingIds = new Set(SPEC_FILES.flatMap(file => file.pending));
const reasons = Object.assign({}, ...SPEC_FILES.map(file => file.pendingReasons ?? {}));

// The real section save validator with every visitor lane registered as on the server (no reset: see afterEach).
function saveErrors(body: Record<string, unknown>) {
  ensureDynamicRegistered();
  return validateSection(body).errors;
}
function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}
function nodesOf(content: { components: Node[] }): Node[] {
  const out: Node[] = [];
  const visit = (list: Node[] | undefined) => (list ?? []).forEach(node => { out.push(node); visit(node.children); });
  visit(content.components);
  return out;
}
function withHeight(row: Row, qid: string, size: unknown): Row {
  const content = JSON.parse(row.content_json) as { components: Node[] };
  const node = nodesOf(content).find(item => item.question_id === qid)!;
  node.design_overrides = { ...(node.design_overrides ?? {}), size };
  return { ...row, content_json: JSON.stringify(content) };
}

// The wc-3-parts-questions harness: the real flag-on Studio island up to its first paint, the real specs, one entry
// panel, and the Studio's own collectSection() (the content_json Save sends).
const realInspector = engine.renderInspectorV2;
function studio(row: Row, qid: string, entry: string) {
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => realInspector(ctx, { entries: [entry] }));
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name, status: row.status ?? "active", activity: row.activity,
    vertical: row.vertical, headline_text: row.headline_text, subheadline_text: row.subheadline_text ?? null,
    continue_mode: row.continue_mode, address_validation_enabled: !!row.address_validation_enabled, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  type Client = { collect(node: unknown): { changed: boolean; record: Node }; changes(): { path: string }[] };
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void; __LG_INSPECTOR__?: Client;
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, collectSection: collectSection };
  }());`, { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    // Boot asks for the section's columns; the island's own record is what this harness edits.
    fetch: () => new Promise(() => {}) }) as {
    select(id: string): void; selected(): Node; collectSection(): { content_json: string };
  };
  island.select(qid);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    field,
    option: (id: string, caption: string) => field(id).querySelector(`[data-insp-option="${caption}"]`)!,
    pressed: (id: string) => field(id).querySelectorAll("[data-insp-option]")
      .filter(button => button.getAttribute("aria-pressed") === "true").map(button => button.getAttribute("data-insp-option")),
    collect: () => window.__LG_INSPECTOR__!.collect(island.selected()),
    paths: () => window.__LG_INSPECTOR__!.changes().map(change => change.path),
    contentJson: () => island.collectSection().content_json,
  };
}
const sectionBody = (row: Row, content_json: string) => ({
  section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
  subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode, address_validation_enabled: false,
  content_json, answer_maps: [], selected_offers: [], design_overrides: null,
});
function nodeIn(content_json: string, qid: string): Node {
  return nodesOf(JSON.parse(content_json)).find(node => node.question_id === qid)!;
}

const number = "part-number/style/more-style/height";
const headline = "part-headline/style/more-placement/height";
const qNumber = "q_mxdwn3xs_iijc";
const qHeadline = "q_bound_headline";

describe("M04 binding: 50 Height controls, one widget, no pending reason", () => {
  it("binds exactly the 50 slice controls to the r6-m04 widget on design_overrides.size, with all five catalogue options", () => {
    expect(HEIGHT_CONTROLS).toHaveLength(50);
    const widget = inspectorWidgets().find(def => def.id === HEIGHT_WIDGET)!;
    expect(widget).toMatchObject({ id: "r6-m04", owns: ["design_overrides.size"], source: { kind: "script" } });
    const html = widget.source.kind === "script" ? widget.source.html() : "";
    expect(html).not.toContain("Not available yet");
    expect(html).not.toContain("disabled");
    for (const id of HEIGHT_CONTROLS) {
      const control = catalogueControl.get(id)!;
      expect(control, id).toBeDefined();
      expect(control.options!.map(option => option.label), id).toEqual([...HEIGHT_OPTIONS]);
      for (const option of HEIGHT_OPTIONS) expect(html).toContain(`data-insp-option="${option}"`);
      expect(bindings[id], id).toEqual({ kind: "widget", widget: "r6-m04", covers: [id], owns: ["design_overrides.size"] });
      expect(pendingIds.has(id), id).toBe(false);
      expect(reasons[id], id).toBeUndefined();
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
    }
    // The other parts' Height rows belong to their own slices.
    for (const id of ["part-popup/style/more-placement/height", "part-checkout/style/more-placement/height"]) {
      expect(bindings[id]?.kind === "widget" && bindings[id].widget === "r6-m04", id).toBe(false);
    }
  });
});

describe("M04 editor on Walk 13 (prod-snapshot-3 row 71, funnel 41)", () => {
  it.each([[qNumber, number, "part-number"], [qHeadline, headline, "part-headline"]] as const)(
    "%s shows Auto on the stored row and an untouched open writes nothing", (qid, id, entry) => {
      const ui = studio(walk13, qid, entry);
      expect(ui.pressed(id)).toEqual(["Auto"]);
      expect(ui.field(id).hasAttribute("data-insp-pending")).toBe(false);
      expect(ui.collect().changed).toBe(false);
      expect(ui.paths()).toEqual([]);
      expect(ui.contentJson()).toBe(walk13.content_json);
    });

  it("shows a stored custom height as Custom (drag the edge) with its pixels, and an untouched open keeps it byte for byte", () => {
    const row = withHeight(walk13, qNumber, { height: { custom_px: 120 } });
    const ui = studio(row, qNumber, "part-number");
    expect(ui.pressed(number)).toEqual(["Custom (drag the edge)"]);
    expect(ui.field(number).querySelector("[data-m04-height-note]")!.textContent).toContain("120 px");
    expect(ui.collect().changed).toBe(false);
    expect(ui.contentJson()).toBe(row.content_json);
  });

  it("Large on the Number box writes only design_overrides.size on that part", () => {
    const ui = studio(walk13, qNumber, "part-number");
    ui.option(number, "Large").click();
    expect(ui.pressed(number)).toEqual(["Large"]);
    expect(ui.collect().changed).toBe(true);
    expect(ui.paths()).toEqual(["design_overrides.size"]);
    const expected = withHeight(walk13, qNumber, { height: "large" }).content_json;
    expect(ui.contentJson()).toBe(expected);
    expect(saveErrors(sectionBody(walk13, expected))).toEqual({});
  });

  it("Small on the bound headline adds only its height (a part type the classic renderer does not size)", () => {
    const ui = studio(walk13, qHeadline, "part-headline");
    ui.option(headline, "Small").click();
    expect(ui.paths()).toEqual(["design_overrides.size"]);
    const expected = withHeight(walk13, qHeadline, { height: "small" }).content_json;
    expect(ui.contentJson()).toBe(expected);
    expect(saveErrors(sectionBody(walk13, expected))).toEqual({});
  });

  it("Auto removes the height and keeps a stored width; an emptied size is removed", () => {
    const both = withHeight(walk13, qNumber, { width: "s", height: { custom_px: 120 } });
    let ui = studio(both, qNumber, "part-number");
    ui.option(number, "Auto").click();
    expect(ui.contentJson()).toBe(withHeight(walk13, qNumber, { width: "s" }).content_json);

    const only = withHeight(walk13, qNumber, { height: "small" });
    ui = studio(only, qNumber, "part-number");
    expect(ui.pressed(number)).toEqual(["Small"]);
    ui.option(number, "Auto").click();
    const node = nodeIn(ui.contentJson(), qNumber);
    expect(node.design_overrides).toEqual({});
    expect(saveErrors(sectionBody(walk13, ui.contentJson()))).toEqual({});
  });

  it("pressing Custom (drag the edge) without a canvas drag writes nothing and points to the canvas edge", () => {
    const ui = studio(walk13, qHeadline, "part-headline");
    ui.option(headline, "Custom (drag the edge)").click();
    const note = ui.field(headline).querySelector("[data-m04-height-note]")!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("Drag the bottom edge of the part on the canvas.");
    expect(ui.collect().changed).toBe(false);
    expect(ui.paths()).toEqual([]);
    expect(ui.contentJson()).toBe(walk13.content_json);
  });
});

// Real stored nodes of the bound part types (prod-snapshot-3), one per type.
const typesOfSlice = ["QuestionHeadline", "Subheadline", "TextBlock", "ContinueButton", "NumberInputQuestion", "EmailInputQuestion",
  "PhoneInputQuestion", "FreeTextQuestion", "DateQuestion", "ZIPInputQuestion", "AddressAutocompleteQuestion", "DropdownQuestion",
  "ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup", "NameFieldsGroup",
  "NumberRangeQuestion", "ImageBlock", "Visual", "Rating", "Checkout", "Stack", "CardPanel", "Columns", "GridContainer"];
const samples = typesOfSlice.map(type => {
  for (const row of rows) {
    let content: { components: Node[] };
    try { content = JSON.parse(row.content_json); } catch { continue; }
    const node = nodesOf(content).find(item => item.type === type && content.components.includes(item));
    if (node) return { type, row, qid: node.question_id! };
  }
  throw new Error("No stored " + type);
});

describe("M04 storage: the save validator on real stored parts", () => {
  it.each(samples)("accepts every Height value on a stored $type", ({ row, qid }) => {
    for (const size of [{ height: "small" }, { height: "medium" }, { height: "large" }, { height: { custom_px: 120 } },
      { height: { custom_px: 4 } }, { height: { custom_px: 600 } }]) {
      const sized = withHeight(row, qid, size);
      expect(saveErrors(sectionBody(sized, sized.content_json)), JSON.stringify(size)).toEqual({});
    }
  });
  // The save validator checks design_overrides only on classic leaf parts (content-schema.ts validateDesignOverridesBag).
  // Dyn parts (Visual, Rating, Checkout, …) return from their own reader and layout containers from the container
  // branch before that check: integrator hunk H4 (run/M04/integrator-hunks.md). The drawing ignores such values.
  const unchecked = new Set(["Visual", "Rating", "Checkout", "Stack", "CardPanel", "Columns", "GridContainer"]);
  const bad = [{ height: "huge" }, { height: { custom_px: 2 } }, { height: { custom_px: 601 } }, { height: { custom_px: 122 } },
    { height: { custom_px: 120.5 } }, { height: { px: 120 } }];
  it.each(samples.filter(sample => !unchecked.has(sample.type)))("rejects a Height outside the stored vocabulary on a stored $type",
    ({ row, qid }) => {
      for (const size of bad) {
        const sized = withHeight(row, qid, size);
        expect(saveErrors(sectionBody(sized, sized.content_json)), JSON.stringify(size)).not.toEqual({});
      }
    });
  it.each(samples.filter(sample => unchecked.has(sample.type)))("H4 gap: a stored $type is saved without a size check; nothing is drawn",
    ({ row, qid }) => {
      for (const size of bad) {
        const sized = withHeight(row, qid, size);
        expect(saveErrors(sectionBody(sized, sized.content_json)), JSON.stringify(size)).toEqual({});
        if (typeof size.height === "string" || "px" in size.height) expect(partHeightCss({ design_overrides: { size } })).toBeUndefined();
      }
    });
});

describe("M04 drawing (dynamic/r6-m04/height.ts) on real stored parts", () => {
  it("resolves the stored vocabulary to the classic ladder and snaps a custom height to the validator's grid", () => {
    expect(partHeightCss({})).toBeUndefined();
    expect(partHeightCss({ design_overrides: { size: { width: "s" } } })).toBeUndefined();
    expect(partHeightCss({ design_overrides: { size: { height: "small" } } })).toBe("44px");
    expect(partHeightCss({ design_overrides: { size: { height: "medium" } } })).toBe("52px");
    expect(partHeightCss({ design_overrides: { size: { height: "large" } } })).toBe("60px");
    expect(partHeightCss({ design_overrides: { size: { height: { custom_px: 120 } } } })).toBe("120px");
    expect(partHeightCss({ design_overrides: { size: { height: { custom_px: 9999 } } } })).toBe("600px");
    expect(partHeightCss({ design_overrides: { size: { height: "huge" } } })).toBeUndefined();
  });

  it.each(samples)("draws a stored height on a $type's root, and leaves it byte-identical without one", ({ type, row, qid }) => {
    ensureDynamicRegistered();
    const node = nodesOf(JSON.parse(row.content_json)).find(item => item.question_id === qid)!;
    const plain = renderComponent(node as never, defaultFunnelDesign);
    expect(withPartHeight(node, plain)).toBe(plain);
    const sized = { ...node, design_overrides: { ...(node.design_overrides ?? {}), size: { height: { custom_px: 120 } } } };
    const html = renderComponent(sized as never, defaultFunnelDesign);
    const drawn = withPartHeight(sized, html);
    if (CLASSIC_SIZED_TYPES.has(type)) {
      // presets.ts already draws it on these: never a second height.
      expect(drawn).toBe(html);
      expect(html).toContain("120px");
    } else {
      const root = drawn.match(/<[a-z][^<>]* data-(?:component-type|lg-dyn)="[^"]+"[^<>]*>/)![0];
      expect(root, type).toMatch(/ style="[^"]*min-height:120px;box-sizing:border-box"/);
      expect(drawn.replace(root, "")).toBe(html.replace(html.match(/<[a-z][^<>]* data-(?:component-type|lg-dyn)="[^"]+"[^<>]*>/)![0], ""));
    }
  });
});
