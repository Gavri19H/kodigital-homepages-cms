// R6 M03 — Style › More placement / More style › "Side by side with the next part" (catalogue 0-shared.js:54:
// No · Yes (up to 3 in a row), drawn No) on every part entry that has it. FULL-INT ruling C-13: the Button
// (ContinueButton) takes it too — the section validator accepts layout.row (with width) on it and a Continue in a row
// stays in its row under a below-content Continue placement.
//
// Driven in the REAL Studio island (SECTION_STUDIO_SCRIPT up to first paint, inspector=2) on real stored parts read
// from the repo's production fixtures (walk / walk-fit sections and screens). Entries with no stored instance in any
// fixture are added through the Studio's own Add-part path (studio.insert with ADD_PART_TYPES, the tile the operator
// clicks). The edit runs through the Studio's own row helpers; the saved model is checked by the section validator.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { SIDE_BY_SIDE_ACTION, SIDE_BY_SIDE_ENTRIES } from "../src/admin/leadgen/inspector/spec/std/M03";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { M03_WIDGET_ID, SIDE_BY_SIDE_TEXT } from "../src/admin/leadgen/inspector/widgets/r6/m03";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { matchMedia, MutationObserver } from "./helpers/compact-panel-dom";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

afterEach(() => { vi.restoreAllMocks(); });

const LABEL = "Side by side with the next part";
const YES = "Yes (up to 3 in a row)";
const KEEP = "Keep side by side on phones";
type Node = LeadgenComponentNode & { layout?: Record<string, unknown>; children?: Node[] };

const controlOf = (entry: string): string => {
  const ids = engine.allControlsOf([entry]).filter(id => id.endsWith("/side-by-side-with-the-next-part"));
  expect(ids, entry).toHaveLength(1);
  return ids[0]!;
};

// ---- real stored parts ------------------------------------------------------------------------------------------
const FIXTURES = ["wc-3-walk-sections.json", "dyn-g-t10-walk-screens.json", "fbc-8a-live-sections.json",
  "w2b-prod-parts.json", "wc-3-button-sections.json", "r5a2-walk-multi.json"];
function storedParts(): Map<string, Node> {
  const found = new Map<string, Node>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (typeof node.type === "string" && typeof node.question_id === "string") {
      const entry = engine.entryForNode(node as never);
      if (entry && !found.has(entry) && !JSON.stringify(node).includes('"layout"')) found.set(entry, structuredClone(node) as Node);
    }
    for (const item of Object.values(node)) {
      if (typeof item === "string" && item.startsWith("{") && item.includes('"components"')) visit(JSON.parse(item));
      else visit(item);
    }
  };
  for (const file of FIXTURES) visit(JSON.parse(readFileSync(new URL("./fixtures/" + file, import.meta.url), "utf8")));
  return found;
}
const STORED = storedParts();
const textNode = (qid: string): Node => ({ ...structuredClone(STORED.get("part-text")!), question_id: qid });

// ---- the real Studio ----------------------------------------------------------------------------------------------
interface Island {
  select(qid: string): void;
  selected(): Node;
  components(): Node[];
}
interface Inspector {
  studio: { insert(type: string, target: unknown, childTypes?: unknown, defaultProps?: unknown): Node | null;
    undo(): void; draftSection(): { content: { components: Node[] } } };
  changes(): unknown[];
  collect(node: Node): { changed: boolean };
  populate(entry: string, node: Node, target?: unknown, selecting?: boolean): void;
}
function openStudio(components: Node[], added: readonly string[] = []) {
  const view: StudioSectionView = {
    public_id: "lgs_r6m03", section_name: "Walk M03", status: "active", activity: "walk", vertical: "walk",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components },
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  const document = miniDocument("<html><body>" + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const window = { location: { search: "?inspector=2" }, addEventListener() {}, matchMedia } as unknown as { __LG_INSPECTOR__: Inspector };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, components: function () { return state.content.components; } };
  }());`, {
    document, window, MutationObserver, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    fetch: vi.fn(() => new Promise(() => {})), // background reads; this test drives the model and the inspector
  }) as Island;
  const inspector = window.__LG_INSPECTOR__;
  // Parts with no stored instance: the Studio's own Add-part tile (studio/add-part.ts).
  for (const entry of added) {
    const part = ADD_PART_TYPES[entry]!;
    const node = inspector.studio.insert(part.type, { where: "end" }, part.childTypes, part.defaultProps);
    expect(node, entry).toBeTruthy();
  }
  const field = (entry: string) => {
    const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
    expect(panel.hidden, entry).toBe(false);
    return panel.querySelector(`[data-insp-control="${controlOf(entry)}"]`)!;
  };
  const chip = (entry: string, caption: string) =>
    field(entry).querySelectorAll(`[data-insp-action="${SIDE_BY_SIDE_ACTION}"]`).find(b => b.getAttribute("data-insp-option") === caption)!;
  const pressed = (entry: string) => field(entry).querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"));
  const note = (entry: string) => field(entry).querySelector("[data-m03-note]") as MiniNode | null;
  return { island, inspector, document, field, chip, pressed, note };
}
const snapshot = (island: Island) => JSON.stringify(island.components());
const rowOf = (node: Node | undefined) => node?.layout?.row as string | undefined;
const placementErrors = (components: Node[]) =>
  validateSectionContent({ components }).errors.filter(error => error.code === "invalid_placement" || /row/i.test(error.path));

// ---- bindings -----------------------------------------------------------------------------------------------------
describe("binding", () => {
  const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings)) as Record<string, { kind: string; action?: string }>;
  const withControl = CATALOGUE.filter(entry => engine.allControlsOf([entry.id]).some(id => id.endsWith("/side-by-side-with-the-next-part")));

  it("binds the catalogue control on the 52 part entries as the Studio row action (the Button too, C-13)", () => {
    expect(SIDE_BY_SIDE_ENTRIES).toHaveLength(52);
    for (const entry of SIDE_BY_SIDE_ENTRIES) {
      const id = controlOf(entry);
      const control = engine.allControlsOf([entry]).includes(id) && CATALOGUE.find(item => item.id === entry)!;
      expect(control, entry).toBeTruthy();
      expect(bindings[id], id).toEqual({ kind: "action", action: SIDE_BY_SIDE_ACTION });
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
      for (const file of SPEC_FILES) {
        expect(file.pending, id).not.toContain(id);
        expect(file.pendingReasons?.[id], id).toBeUndefined();
      }
    }
    expect(bindings["part-button/style/more-style/side-by-side-with-the-next-part"]).toEqual({ kind: "action", action: SIDE_BY_SIDE_ACTION });
    // Entries owned by other slices keep their own binding or reason.
    const others = withControl.map(entry => entry.id).filter(id => !SIDE_BY_SIDE_ENTRIES.includes(id));
    expect(others.sort()).toEqual(["part-answer-toast", "part-checkout", "part-create-account",
      "part-exit-offer", "part-get-app", "part-plan-cards", "part-popup"]);
    for (const entry of ["part-checkout", "part-plan-cards", "part-get-app"]) {
      expect(bindings[controlOf(entry)]).toEqual({ kind: "action", action: "plan-side-by-side" });
    }
  });

  it("draws the catalogue options No / Yes (up to 3 in a row) / Keep side by side on phones and registers the script widget", () => {
    const html = engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-text"] });
    const document = miniDocument(html);
    const buttons = document.querySelectorAll(`[data-insp-action="${SIDE_BY_SIDE_ACTION}"]`);
    expect(buttons.map(button => button.getAttribute("data-insp-option"))).toEqual(["No", YES, KEEP]);
    const widget = inspectorWidgets().find(item => item.id === M03_WIDGET_ID)!;
    expect(widget.owns).toEqual(["layout.row"]);
    expect(widget.source.kind).toBe("script");
    expect(engine.inspectorClientScript()).toContain(`api.action(ACTION`);
  });
});

// ---- the validator: what a row may hold -----------------------------------------------------------------------------
describe("stored shape", () => {
  const a = () => textNode("q_m03_a"), b = () => textNode("q_m03_b"), c = () => textNode("q_m03_c"), d = () => textNode("q_m03_d");
  const inRow = (node: Node, row: string) => ({ ...node, layout: { row } });

  it("accepts two or three contiguous parts in one row (the Continue button too, C-13) and refuses four, a gap and a bad id", () => {
    expect(placementErrors([inRow(a(), "r1"), inRow(b(), "r1")])).toEqual([]);
    expect(placementErrors([inRow(a(), "r1"), inRow(b(), "r1"), inRow(c(), "r1")])).toEqual([]);
    expect(placementErrors([inRow(a(), "r1"), inRow(b(), "r1"), inRow(c(), "r1"), inRow(d(), "r1")])).not.toEqual([]);
    expect(placementErrors([inRow(a(), "r1"), b(), inRow(c(), "r1")])).not.toEqual([]);
    expect(placementErrors([inRow(a(), "r 1;color:red"), inRow(b(), "r 1;color:red")])).not.toEqual([]);
    const button = { type: "ContinueButton", question_id: "q_m03_continue", props: { label: "Continue" } } as Node;
    expect(placementErrors([inRow(a(), "r1"), inRow(button, "r1")])).toEqual([]);
    // Only row + width on the Button: any other placement key stays the Quote Builder's.
    expect(placementErrors([inRow(a(), "r1"), { ...button, layout: { row: "r1", width: "m" } } as Node])).toEqual([]);
    expect(placementErrors([inRow(a(), "r1"), { ...button, layout: { row: "r1", align: "center" } } as Node])).not.toEqual([]);
  });
});

// ---- every entry, in the real Studio ---------------------------------------------------------------------------------
describe("Studio row action on every entry", () => {
  const stored = SIDE_BY_SIDE_ENTRIES.filter(entry => STORED.has(entry));
  const added = SIDE_BY_SIDE_ENTRIES.filter(entry => !STORED.has(entry));

  it("finds a real stored part for most entries and adds the rest through the Studio's Add-part tiles", () => {
    expect(stored.length + added.length).toBe(52);
    expect(stored.length).toBeGreaterThanOrEqual(36);
    for (const entry of added) expect(ADD_PART_TYPES[entry], entry).toBeTruthy();
  });

  // Six small sections (the Studio work per click grows with the section), together every entry once.
  const CHUNKS = Array.from({ length: 6 }, (_, k) => SIDE_BY_SIDE_ENTRIES.filter((_, i) => i % 6 === k));
  const done: string[] = [];
  it.each(CHUNKS.map((chunk, k) => [k + 1, chunk] as const))(
    "section %i: shows No, Yes pairs the part with the next one in one row, No restores the bytes; opening writes nothing",
    (_k, chunk) => {
      const parts: Node[] = chunk.filter(entry => STORED.has(entry)).map(entry => structuredClone(STORED.get(entry)!));
      // Parts come from several sections: keep every question id unique in this one section.
      const seen = new Set<string>();
      const unique = (node: Node): void => {
        while (seen.has(node.question_id!)) node.question_id += "_m03";
        seen.add(node.question_id!);
        (node.children ?? []).forEach(unique);
      };
      parts.forEach(unique);
      const { island, inspector, chip, pressed, note } = openStudio(parts, chunk.filter(entry => !STORED.has(entry)));
      island.components().push(textNode("q_m03_tail"));
      const list = island.components();
      const contactTypes = JSON.stringify(ADD_PART_TYPES["part-contact"]!.childTypes);
      // A Contact block is stored as a plain Stack (it opens as Group); its own panel is opened on the same part.
      const order = list.map(node => node.type === "Stack" && JSON.stringify((node.children ?? []).map(child => child.type)) === contactTypes
        ? "part-contact" : engine.entryForNode(node as never));
      const baseline = snapshot(island);
      const results: string[] = [];
      for (let i = 0; i < list.length - 1; i++) {
        const entry = order[i]!;
        if (!chunk.includes(entry)) continue;
        const node = list[i]!, next = list[i + 1]!;
        const open = () => {
          island.select(node.question_id!);
          if (entry === "part-contact") inspector.populate(entry, node, undefined, true);
        };
        open();
        // Shows the stored value; opening writes nothing.
        expect(pressed(entry), entry).toEqual(["No"]);
        expect(chip(entry, YES).disabled, entry).toBe(false);
        expect(note(entry)!.hidden, entry).toBe(true);
        expect(snapshot(island), entry).toBe(baseline);
        expect(inspector.collect(node).changed, entry).toBe(false);
        // Yes: both neighbours carry one new row id; nothing else changes.
        chip(entry, YES).click();
        const after = island.components();
        expect(rowOf(after[i]), entry).toMatch(/^row_[a-z0-9_]+$/);
        expect(rowOf(after[i + 1]), entry).toBe(rowOf(after[i]));
        const stripped = JSON.parse(snapshot(island)) as Node[];
        for (const k of [i, i + 1]) {
          expect(Object.keys(stripped[k]!.layout!), entry).toEqual(["row"]);
          delete stripped[k]!.layout;
        }
        expect(JSON.stringify(stripped), entry).toBe(baseline);
        expect(placementErrors(after), entry).toEqual([]);
        expect(after[i], entry).toBe(node);
        expect(after[i + 1], entry).toBe(next);
        open();
        expect(pressed(entry), entry).toEqual([YES]);
        // No: the row is undone, the section returns to its stored bytes.
        chip(entry, "No").click();
        open();
        expect(snapshot(island), entry).toBe(baseline);
        expect(pressed(entry), entry).toEqual(["No"]);
        results.push(entry);
      }
      expect(results.sort()).toEqual([...chunk].sort());
      done.push(...results);
    }, 900_000);

  it("drove every entry", () => {
    expect(done.sort()).toEqual([...SIDE_BY_SIDE_ENTRIES].sort());
  });
});

// ---- stored rows, the three-part limit, the last part, Undo, untouched save -----------------------------------------
describe("rows already stored", () => {
  const four = () => ["q_m03_a", "q_m03_b", "q_m03_c", "q_m03_d"].map(textNode);

  it("shows Yes for a part already beside its next part and No for the last member of the row", () => {
    const parts = four();
    parts[0]!.layout = { row: "row_walk" };
    parts[1]!.layout = { row: "row_walk" };
    const { island, pressed, chip } = openStudio(parts);
    island.select("q_m03_a");
    expect(pressed("part-text")).toEqual([YES]);
    island.select("q_m03_b");
    expect(pressed("part-text")).toEqual(["No"]);
    expect(chip("part-text", YES).disabled).toBe(false);
  }, 600_000);

  it("adds the next part to an existing row, stops at three, and splits a row of three in the right place", () => {
    const parts = four();
    const { island, chip, pressed, note } = openStudio(parts);
    island.select("q_m03_a");
    chip("part-text", YES).click();
    island.select("q_m03_b");
    chip("part-text", YES).click();
    const rows = () => island.components().map(rowOf);
    const row = rows()[0]!;
    expect(rows()).toEqual([row, row, row, undefined]);
    expect(placementErrors(island.components())).toEqual([]);
    // Full: C cannot take D into the row.
    island.select("q_m03_c");
    expect(pressed("part-text")).toEqual(["No"]);
    expect(chip("part-text", YES).disabled).toBe(true);
    expect((chip("part-text", YES) as MiniNode & { title: string }).title).toBe(SIDE_BY_SIDE_TEXT.full);
    expect(note("part-text")!.textContent).toBe(SIDE_BY_SIDE_TEXT.full);
    expect(note("part-text")!.hidden).toBe(false);
    // B · No: A and B stay together, C leaves.
    island.select("q_m03_b");
    chip("part-text", "No").click();
    expect(rows()).toEqual([row, row, undefined, undefined]);
    expect(placementErrors(island.components())).toEqual([]);
    // A · No: the one-member remainder dissolves; nothing is left behind.
    island.select("q_m03_a");
    chip("part-text", "No").click();
    expect(rows()).toEqual([undefined, undefined, undefined, undefined]);
    expect(island.components().every(node => !("layout" in node))).toBe(true);
  }, 600_000);

  it("refuses a pair across two rows and disables Yes on the last part with the reason shown", () => {
    const parts = four();
    parts[0]!.layout = { row: "row_one" };
    parts[1]!.layout = { row: "row_one" };
    parts[2]!.layout = { row: "row_two" };
    parts[3]!.layout = { row: "row_two" };
    const { island, chip, note } = openStudio(parts);
    island.select("q_m03_b");
    expect(chip("part-text", YES).disabled).toBe(true);
    expect(note("part-text")!.textContent).toBe(SIDE_BY_SIDE_TEXT.otherRow);
    island.select("q_m03_d");
    expect(chip("part-text", YES).disabled).toBe(true);
    expect((chip("part-text", YES) as MiniNode & { title: string }).title).toBe(SIDE_BY_SIDE_TEXT.last);
    expect(note("part-text")!.textContent).toBe(SIDE_BY_SIDE_TEXT.last);
    expect(note("part-text")!.textContent).not.toContain("Not available yet");
  }, 600_000);

  it("pairs a part with the Continue button that follows it (C-13) and the saved section validates", () => {
    const button = { type: "ContinueButton", question_id: "q_m03_continue", props: { label: "Continue" } } as Node;
    const { island, chip, note } = openStudio([textNode("q_m03_a"), button]);
    island.select("q_m03_a");
    expect(chip("part-text", YES).disabled).toBe(false);
    expect(note("part-text")!.hidden).toBe(true);
    chip("part-text", YES).click();
    const after = island.components();
    expect(rowOf(after[0])).toMatch(/^row_[a-z0-9_]+$/);
    expect(rowOf(after[1])).toBe(rowOf(after[0]));
    expect(placementErrors(after)).toEqual([]);
  }, 600_000);

  it("is one Undo step, and an untouched open-and-save sends the stored content unchanged", () => {
    const parts = four();
    const { island, inspector, chip } = openStudio(parts);
    const baseline = snapshot(island);
    for (const qid of ["q_m03_a", "q_m03_b", "q_m03_c", "q_m03_d"]) island.select(qid);
    expect(inspector.changes()).toEqual([]);
    expect(JSON.stringify(inspector.studio.draftSection().content.components)).toBe(baseline);
    island.select("q_m03_c");
    chip("part-text", "No").click(); // the option already shown: no write
    expect(snapshot(island)).toBe(baseline);
    chip("part-text", YES).click();
    expect(snapshot(island)).not.toBe(baseline);
    inspector.studio.undo();
    expect(snapshot(island)).toBe(baseline);
  }, 600_000);
});

it("X4 A12 Walk 43 can keep both store buttons beside each other on phones and restore stacking", async () => {
  const { renderSectionComponents } = await import("../src/public/leadgen/components/presets");
  const { getFunnelDesign } = await import("../src/public/leadgen/designs/registry");
  const rows = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
  const view = JSON.parse(rows.find((row: { id: number }) => row.id === 109).content_json);
  const buttons = view.components.filter((node: Node) => node.type === "ContinueButton").slice(0, 2);
  const ui = openStudio(buttons);
  ui.island.select(buttons[0].question_id);
  ui.chip("part-button", YES).click();
  const render = () => renderSectionComponents(ui.island.components(), getFunnelDesign(), {
    picture_branding: null, headline_text: "", subheadline_text: null, continue_placement: "below_unit",
  });
  expect(render()).toContain('class="lg-el-row" data-row-cols="2"');
  expect(render()).not.toContain('data-mobile="keep"');
  ui.chip("part-button", KEEP).click();
  expect(placementErrors(ui.island.components())).toEqual([]);
  expect(render()).toMatch(/class="lg-el-row"[^>]*data-mobile="keep"/);
  expect(render()).toContain("App Store");
  expect(render()).toContain("Google Play");
  const saved = JSON.parse(snapshot(ui.island));
  expect(saved[0].layout.mobile).toBe("keep");
  expect(saved[1].layout.mobile).toBe("keep");
  ui.island.select(buttons[1].question_id);
  ui.island.select(buttons[0].question_id);
  expect(ui.pressed("part-button")).toEqual([KEEP]);
  ui.chip("part-button", YES).click();
  expect(render()).not.toContain('data-mobile="keep"');
  expect(ui.island.components().map(node => Object.keys(node.layout!))).toEqual([["row"], ["row"]]);
  ui.chip("part-button", "No").click();
  const unpaired = snapshot(ui.island);
  ui.chip("part-button", KEEP).click();
  expect(render()).toMatch(/class="lg-el-row"[^>]*data-mobile="keep"/);
  expect(placementErrors(ui.island.components())).toEqual([]);
  ui.chip("part-button", "No").click();
  expect(snapshot(ui.island)).toBe(unpaired);
}, 600_000);
