import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { part } from "../src/admin/leadgen/inspector/spec/questions/part-picture-answers";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { cardLookCss, validateCardLook } from "../src/public/leadgen/dynamic/l5/card-look";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-picture-answers")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const controls = leaves(entry.controls);
function idFor(label: string, tab?: string) {
  const found = controls.filter(c => c.label === label && (!tab || c.tab === tab));
  expect(found, label).toHaveLength(1);
  return found[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: (Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; content_json: string; address_validation_enabled: number;
})[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));

function copiedGrid() {
  const row = rows.find(item => item.id === 22)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = content.components.findIndex(node => node.type === "ImageCardAnswerGrid");
  const node = content.components[index]!;
  expect(engine.entryForNode(node)).toBe(entry.id);
  return { row, content, index, node };
}

function unexpected(): never { throw new Error("The binder read an untouched control."); }

interface Inspector {
  changes(): { path: string }[];
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  seedNewPart(type: string): Record<string, unknown>;
  records(owner: string, provider: { read(): unknown }): void;
  collectOwners(): { owner: string; record: { dyn: { card_look: Record<string, unknown> } }; paths: string[] }[];
}

// Run the served Studio island through its event wiring. First paint would start the preview.
function openStudio(copy = copiedGrid(), aiPictures = true) {
  const { row, content, node } = copy;
  const view: StudioSectionView = { ...row, status: "active", content, address_validation_enabled: !!row.address_validation_enabled };
  const render = engine.renderInspectorV2;
  const panel = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry.id] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 1,
      required_mapped_total: 1, required_missing_total: 0 }, "", false, 0, aiPictures, [],
    { sectionPublicId: row.public_id, live: true, quoteId: null });
  } finally { panel.mockRestore(); }
  const json = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${json}</script></body></html>`);
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(stop).toBeGreaterThan(0);
  const window = { location: { search: "?inspector=2", href: "https://studio.test/" }, addEventListener() {} } as {
    location: { search: string; href: string }; addEventListener(): void; __LG_INSPECTOR__?: Inspector;
  };
  const fetch = vi.fn(async () => Response.json({}));
  const studio = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    return { select: selectComponent, selectChoice: selectChoice, selected: selectedNode, collect: collectSection };
  }());`, { document, window, URL, URLSearchParams, fetch, setTimeout() {}, clearTimeout() {} }) as {
    select(id: string): void; selectChoice(id: string, value: unknown, index: number, fromCanvas: boolean): void;
    selected(): LeadgenComponentNode; collect(): { content_json: string };
  };
  studio.select(node.question_id);
  expect(document.querySelector(`[data-insp-entry="${entry.id}"]`)!.hidden).toBe(false);
  const field = (label: string, tab?: string) => document.querySelector(`[data-insp-control="${idFor(label, tab)}"]`)!;
  return { document, studio, inspector: window.__LG_INSPECTOR__!, field };
}

it("accounts for all 103 real controls exactly once, including every shared widget cover", () => {
  const ids = controls.map(c => c.id);
  expect(engine.allControlsOf([entry.id])).toEqual(ids);
  expect(ids).toHaveLength(103); // CR-S8-12 (CONTRACT §8 F8); +1 B5: the approved setting content/question-label (S0, REQUESTS.csv lines 2794 and 4075)
  expect(ids).toContain("part-picture-answers/style/minimum-answer-height");
  expect(ids).toContain("part-picture-answers/style/corner-radius");
  expect(ids).toContain("part-picture-answers/style/card-shadow");
  for (const row of ["place", "size", "picture-reaches-the-card-edge"]) {
    expect(ids).toContain("part-picture-answers/style/pictures-and-icons-on-the-answers/" + row);
  }
  const claims = Object.entries(part.bindings).flatMap(([id, binding]) => {
    expect(spec.bindings[id]).toEqual(binding);
    if (binding.kind !== "widget") return [id];
    expect(new Set(binding.covers).size).toBe(binding.covers.length);
    expect(inspectorWidgets().some(widget => widget.id === binding.widget)).toBe(true);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => ids.includes(id));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(part.pendingReasons).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(engine.std(entry.id))) expect(spec.bindings[id], id).toEqual(shared);
  for (const c of controls) {
    const b = spec.bindings[c.id];
    if (b?.kind !== "scalar" || !c.options) continue;
    const labels = (b.valueMap ?? []).map(pair => pair.option);
    labels.push(...(b.unavailable ?? []));
    expect(new Set(labels).size, c.id).toBe(labels.length);
    if (b.absentOption !== undefined) labels.push(b.absentOption);
    // W3: Look and Width draw their storage-less catalogue options disabled ("Not available yet").
    labels.push(...(b.unavailable ?? []));
    expect(new Set(labels), c.id).toEqual(new Set(c.options.map(o => o.label)));
  }
});

it("uses registered part keys at their exact paths and assigns cross-record edits to their owners", () => {
  const paths: Record<string, string> = {
    "K5a-01": "props.dyn.answer_order.order", "K5a-02": "props.dyn.answer_order.keep_special_last",
    "K5a-03": "props.dyn.units.switch_place", "K5a-04": "props.dyn.units.switch_look",
    "K5a-05": "props.dyn.limit.reveal", "K5a-06": "props.dyn.limit.gap_s",
    "K5a-08": "props.dyn.answer_motion.picked", "K5a-09": "props.dyn.answer_motion.ticked",
    "K5a-10": "props.dyn.answer_motion.wrong", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K5b-04": "props.dyn.messages.if_not_answered",
    "K6a-01": "props.dyn.spacing.space_above_below", "K6b-01": "props.dyn.answer_media.tile_size",
    // R6 P01 answer looks (keys/r6-p01.ts).
    "KR6-P01-10": "props.dyn.answer_style.search", "KR6-P01-11": "props.dyn.answer_style.picked_colour",
    "KR6-P01-12": "props.dyn.answer_style.band_colour",
    "KFB3-I-29": "props.dyn.answer_media.tile_width", "KFB3-I-30": "props.dyn.answer_media.tile_height",
    "KR7-K2-04": "props.choice_text.size_px",
    "KR7-PART-01": "props.dyn.choice_look.card_width",
    "KR7-PART-02": "props.dyn.choice_look.card_height",
    "KR7-PART-03": "props.dyn.choice_look.card_colour",
  };
  for (const [label, key] of [
    ["Exact card width", "KR7-PART-01"], ["Exact card height", "KR7-PART-02"], ["Card colour", "KR7-PART-03"],
  ] as const) {
    const controlId = idFor(label);
    expect(part.bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  for (const [id, binding] of Object.entries(part.bindings)) {
    if (binding.kind !== "scalar" || !binding.key.startsWith("K")) continue;
    expect(binding.path, id).toBe(paths[binding.key]);
    expect(ALL_KEYS.find(key => key.id === binding.key), id).toMatchObject({
      record: binding.owner, path: binding.path, backs: expect.arrayContaining([id]),
    });
  }
  expect(part.bindings[idFor("Answers come from")]).toMatchObject({ widget: "vehicle", config: { use: "vehicle" } });
  expect(part.bindings[idFor("Where the answer goes")]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"] });
  expect(part.bindings[idFor("Must be answered only when")]).toMatchObject({ widget: "rules", owns: ["props.requiredWhen"] });
  expect(part.bindings[idFor("Values from answers")]).toMatchObject({ widget: "values", owns: ["props.dyn.vars"] });
});

it("preserves the copied section byte for byte and saves only the tile-size chip that was picked", () => {
  const copy = copiedGrid();
  const { node, row, index, content } = copy;
  expect(node.props?.dyn).toBeUndefined();
  const untouched = collect(load(node, { live: true }), part.bindings, unexpected, unexpected);
  expect(untouched).toEqual({ record: node, changed: false, paths: [] });
  expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(node));

  const ui = openStudio(copy);
  expect(ui.studio.collect().content_json).toBe(row.content_json);
  expect(ui.inspector.changes()).toEqual([]);
  const tiles = ui.field("Tile size");
  expect(tiles.querySelector('[aria-pressed="true"]')).toBeNull();
  expect(ui.inspector.seedNewPart(node.type)).toMatchObject({ dyn: { answer_order: { order: "as_listed" }, answer_media: { tile_size: "fill_row" } } });
  expect(ui.studio.collect().content_json).toBe(row.content_json);

  // mini-dom's attribute selector cannot match a value with spaces, so find the chip by its label.
  tiles.querySelectorAll("button").find(chip => chip.getAttribute("data-insp-option") === "Fill the row")!.click();
  expect(ui.inspector.changes().map(c => c.path)).toEqual(["props.dyn.answer_media.tile_size"]);
  const expected = { ...node, props: { ...node.props, dyn: { answer_media: { tile_size: "fill_row" } } } };
  content.components[index] = expected;
  expect(ui.studio.collect().content_json).toBe(JSON.stringify(content));
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(answerMediaPreviewCss([expected])).toContain("--lg-l2-tile-width:100%");
});

it("saves every tile size on a native grid and preserves existing media settings and answer identities", () => {
  const { node, content, index } = copiedGrid();
  const media = dynOptionGroups().find(group => group.key === "answer_media")!;
  const base = { place: "top", size: "l", bleed: true };
  const grid = { ...node, props: { ...node.props, dyn: { answer_media: base } } };
  const id = idFor("Tile size");
  for (const [label, tile_size] of Object.entries({ Small: "small", Medium: "medium", Large: "large", "Fill the row": "fill_row" })) {
    const state = load(grid, { live: true });
    touch(state, id);
    const result = collect(state, part.bindings, () => label, unexpected);
    const expected = { ...node, props: { ...grid.props, dyn: { answer_media: { ...base, tile_size } } } };
    expect(result).toEqual({ record: expected, paths: ["props.dyn.answer_media.tile_size"], changed: true });
    content.components[index] = result.record as LeadgenComponentNode;
    expect(validateSectionContent(content).errors).toEqual([]);
    expect(media.serverAttrs!(expected.props.dyn.answer_media, expected)).toMatchObject({ "data-l2-tile": tile_size });
  }
});

it.each([[true, "on"], [false, "off"]])("mounts bulk upload and matching in their catalogue rows; with an answer picked and AI pictures available: %s, Create with AI is %s", (aiPictures) => {
  const copy = copiedGrid();
  const { studio, inspector, field } = openStudio(copy, aiPictures);
  const widget = inspectorWidgets().find(def => def.id === "ai-pictures")!;
  for (const label of ["Pictures", "Upload several", "Match pictures to answers"]) {
    // L6b-31 (e23e97f6) added the Picture part's crop paths to the widget; crop is edited only on an ImageBlock,
    // so the answers grid owns just the answer-row picture fields.
    expect(part.bindings[idFor(label)]).toMatchObject({
      widget: widget.id, owns: widget.owns.filter(path => path.startsWith("choices.$row.")),
    });
  }
  expect(field("Upload several").querySelector("input[multiple]")).toBeTruthy();
  expect(field("Match pictures to answers").querySelector("tbody")).toBeTruthy();
  const { node } = copy;
  // The panel follows the picked answer (WI-10a), so its picture can be made; without AI pictures on the site the button stays off.
  const create = field("Pictures").querySelector("[data-ai-create]")!;
  expect(create.disabled).toBe(true);
  studio.selectChoice(node.question_id, node.choices![1]!.value, 1, true);
  expect(create.disabled).toBe(!aiPictures);
  expect(inspector.collect(studio.selected())).toEqual({ changed: false, record: node });
  expect(studio.collect().content_json).toBe(copy.row.content_json);
});

it("writes card and toast edits to the saved theme, preserves the question, and limits the band picker to theme roles", () => {
  const copy = copiedGrid();
  const { inspector, field, studio } = openStudio(copy);
  const theme = { dyn: { card_look: { picture: "round" }, toast: { corner: "pill" } } };
  inspector.records("theme", { read: () => theme });
  expect(inspector.collectOwners()).toEqual([]);
  field("Label style").querySelector('[data-insp-option="Band"]')!.click();
  const band = field("Band colour when picked").querySelector("select")!;
  expect(band.querySelectorAll("option").map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES, "Same as the band"]);
  band.value = "accent";
  band.fire("change");
  field("Message look").querySelector('[data-insp-option="Outline"]')!.click();
  const owners = inspector.collectOwners();
  expect(owners).toHaveLength(1);
  expect(owners[0]).toMatchObject({ owner: "theme", paths: ["dyn.card_look.label", "dyn.card_look.selected_band", "dyn.toast.style"],
    record: { dyn: { card_look: { picture: "round", label: "band", selected_band: "accent" }, toast: { corner: "pill", style: "outline" } } } });
  expect(validateCardLook(owners[0]!.record.dyn.card_look)).toEqual([]);
  expect(cardLookCss(owners[0]!.record.dyn.card_look)).toContain("var(--lg-dyn-role-accent)");
  expect(studio.collect().content_json).toBe(copy.row.content_json);
});

it("changes the visitor's picture fit and restores an inherited corner without editing a neighbour or saved answer", () => {
  const { node, content, index } = copiedGrid();
  const grid = { ...node, design_overrides: { columns: 3, corners: "rounded" } };
  const id = idFor("Picture fit");
  const state = load(grid, { live: true });
  touch(state, id);
  const fitted = collect(state, part.bindings, () => "Show whole picture", unexpected);
  expect(fitted).toEqual({ paths: ["props.image_fit"], changed: true, record: { ...grid, props: { ...node.props, image_fit: "contain" } } });
  content.components[index] = fitted.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(renderComponent(content.components[index]!, defaultFunnelDesign)).toContain("object-fit:contain");
  const clear = load(fitted.record, { live: true });
  touch(clear, idFor("Corners", "Style"));
  const result = collect(clear, part.bindings, () => "Funnel default", unexpected);
  expect(result.paths).toEqual(["design_overrides.corners"]);
  expect(result.record).toEqual({ ...content.components[index], design_overrides: { columns: 3 } });
  content.components[index] = result.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("locks the saved field and report name on live parts and permits a one-field draft rename", () => {
  const { node, content, index } = copiedGrid();
  const live = load(node, { live: true });
  for (const label of ["Save the answer as", "Name in reports"]) touch(live, idFor(label));
  expect(collect(live, part.bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });
  const draft = load(node, { live: false });
  touch(draft, idFor("Save the answer as"));
  const result = collect(draft, part.bindings, () => "picture_choice", unexpected);
  expect(result).toEqual({ record: { ...node, internal_field: "picture_choice" }, changed: true, paths: ["internal_field"] });
  content.components[index] = result.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});
