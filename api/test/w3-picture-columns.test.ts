// W3 item 2 (B/R4/B4-wf2 gaps.md): Picture answers "Look" and "Width" were "Not available yet" (walk-fit 07 wants the
// picture on the right of a small card), and the Columns part listed both of its parts under "Left column" with no way
// to put one in the right column (walk-fit 09: model picture beside the list). Real stored shapes: walk-fit 03 body
// type, 09 picture and 09 target zones (fixtures/w3-walkfit-parts.json; node.dyn is the stored props.dyn), placed in a
// Columns part with the settings the builder saved (40 / 60, keep side by side, align start).
import { studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Live = { section: string; node: Record<string, unknown> & { dyn?: Record<string, unknown>; props: Record<string, unknown> } };
const parts = (JSON.parse(readFileSync(new URL("./fixtures/w3-walkfit-parts.json", import.meta.url), "utf8")) as {
  parts: Record<string, Live>;
}).parts;

function stored(name: string, edit?: (node: Record<string, unknown> & { props: Record<string, unknown> }) => void): LeadgenComponentNode {
  const { dyn, client_validation: _v, ...node } = structuredClone(parts[name]!.node);
  const props: Record<string, unknown> = { ...node.props };
  if (dyn && Object.keys(dyn).length) props.dyn = dyn;
  const out = { ...node, props };
  edit?.(out);
  return out as unknown as LeadgenComponentNode;
}

function open(entry: string, node: LeadgenComponentNode) {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    select(node: LeadgenComponentNode): void; collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    studio?: Record<string, unknown>;
  };
  return { document, inspector };
}

function row(document: ReturnType<typeof miniDocument>, id: string) {
  const field = document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    field,
    options: () => field.querySelectorAll("[data-insp-option]").map(b => [b.getAttribute("data-insp-option"), b.hasAttribute("disabled")]),
    pressed: () => field.querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option")),
    pick: (option: string) => field.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === option)!.click(),
  };
}

const look = "part-picture-answers/style/look";
const width = "part-picture-answers/style/width";

it("Picture answers Look and Width are bound (not pending) with the catalogue options", () => {
  const { document, inspector } = open("part-picture-answers", stored("body_type"));
  inspector.select(stored("body_type"));
  for (const id of [look, width]) expect(row(document, id).field.querySelector("[data-insp-pending-note]"), id).toBeNull();
  expect(row(document, look).options()).toEqual([
    // FULL-INT2: slice P01 draws every picture look (KR6-P01-06 answer_style.look), so none is "Not available yet".
    ["Photo with label bar", false], ["Round photo rising above", false], ["Label on the photo", false],
    // FULL-INT: catalogue cc14a126 lists 'Picture on the right' after the approved 'Small icon'.
    ["Label under the photo", false], ["Small icon", false], ["Picture on the right", false],
  ]);
  // X9 (C-33): no catalogue look draws today's plain tile, so with no look stored no Look chip is pressed.
  expect(row(document, look).pressed()).toEqual([]);
  expect(row(document, width).options()).toEqual([
    // FULL-INT: the M05 width widget makes Custom (drag the edge) available (no "Not available yet" option).
    ["Small", false], ["Medium", false], ["Large", false], ["Full", false], ["Custom (drag the edge)", false],
  ]);
});

it("Look: untouched writes nothing; Photo with label bar writes it and clearing restores the bytes; Picture on the right writes only choice_look.look", () => {
  const node = stored("body_type");
  const before = JSON.stringify(node);
  const untouched = open("part-picture-answers", node);
  untouched.inspector.select(node);
  expect(untouched.inspector.collect(node).changed).toBe(false);
  // X9 (C-33): with no look stored, picking Photo with label bar writes answer_style.look photo_band (and only that).
  row(untouched.document, look).pick("Photo with label bar");
  expect(row(untouched.document, look).pressed()).toEqual(["Photo with label bar"]);
  const band = untouched.inspector.collect(node);
  expect(band.changed).toBe(true);
  expect(band.record).toEqual(stored("body_type", n => { n.props.dyn = { ...(n.props.dyn as object), answer_style: { look: "photo_band" } }; }));
  expect(validateSectionContent({ components: [band.record] }).errors).toEqual([]);
  // Clearing (the picked chip again) shows no look pressed and gives back the original record bytes.
  row(untouched.document, look).pick("Photo with label bar");
  expect(row(untouched.document, look).pressed()).toEqual([]);
  expect(JSON.stringify(untouched.inspector.collect(node).record)).toBe(before);

  const right = open("part-picture-answers", node);
  right.inspector.select(node);
  row(right.document, look).pick("Picture on the right");
  const saved = right.inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual(stored("body_type", n => { n.props.dyn = { ...(n.props.dyn as object), choice_look: { look: "picture_right" } }; }));
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);

  // Back to Photo with label bar: it is written (X9, C-33: absent is the plain tile), the right look goes, a hidden
  // label stays; picking the stored look again restores the original bytes.
  const withLabel = stored("body_type", n => { n.props.dyn = { ...(n.props.dyn as object), choice_look: { look: "picture_right", label: "hidden" } }; });
  const back = open("part-picture-answers", withLabel);
  back.inspector.select(withLabel);
  expect(row(back.document, look).pressed()).toEqual(["Picture on the right"]);
  row(back.document, look).pick("Photo with label bar");
  const cleared = back.inspector.collect(withLabel).record;
  expect(cleared).toEqual(stored("body_type", n => {
    n.props.dyn = { ...(n.props.dyn as object), choice_look: { label: "hidden" }, answer_style: { look: "photo_band" } };
  }));
  expect(validateSectionContent({ components: [cleared] }).errors).toEqual([]);
  row(back.document, look).pick("Picture on the right");
  expect(row(back.document, look).pressed()).toEqual(["Picture on the right"]);
  expect(JSON.stringify(back.inspector.collect(withLabel).record)).toBe(JSON.stringify(withLabel));

  // Clearing a stored look (its pressed chip again): nothing pressed, the look goes (the plain tile), the hidden label
  // stays; clicking it once more restores the stored look's bytes.
  const clear = open("part-picture-answers", withLabel);
  clear.inspector.select(withLabel);
  row(clear.document, look).pick("Picture on the right");
  expect(row(clear.document, look).pressed()).toEqual([]);
  const plain = clear.inspector.collect(withLabel);
  expect(plain.changed).toBe(true);
  expect(plain.record).toEqual(stored("body_type", n => { n.props.dyn = { ...(n.props.dyn as object), choice_look: { label: "hidden" } }; }));
  expect(validateSectionContent({ components: [plain.record] }).errors).toEqual([]);
  row(clear.document, look).pick("Picture on the right");
  expect(row(clear.document, look).pressed()).toEqual(["Picture on the right"]);
  expect(JSON.stringify(clear.inspector.collect(withLabel).record)).toBe(JSON.stringify(withLabel));
  // A stored Photo with label bar cleared gives back the record with no look (absent -> photo -> saved -> cleared).
  const bandStored = stored("body_type", n => { n.props.dyn = { ...(n.props.dyn as object), answer_style: { look: "photo_band" } }; });
  const bandView = open("part-picture-answers", bandStored);
  bandView.inspector.select(bandStored);
  expect(row(bandView.document, look).pressed()).toEqual(["Photo with label bar"]);
  row(bandView.document, look).pick("Photo with label bar");
  expect(JSON.stringify(bandView.inspector.collect(bandStored).record)).toBe(before);
});

it("Look: a newly added picture-answers part is created with Photo with label bar written (C-31), and shows it pressed", () => {
  const { document, inspector } = open("part-picture-answers", stored("body_type")) as ReturnType<typeof open> & {
    inspector: { seedNewPart(type: string): Record<string, unknown> };
  };
  const props = inspector.seedNewPart("ImageCardAnswerGrid") as { dyn?: Record<string, unknown> };
  expect(props.dyn?.answer_style).toEqual({ look: "photo_band" });
  const fresh = { type: "ImageCardAnswerGrid", question_id: "q_x9_new", props } as unknown as LeadgenComponentNode;
  inspector.select(fresh);
  expect(row(document, look).pressed()).toEqual(["Photo with label bar"]);
  expect(inspector.collect(fresh).changed).toBe(false);
  // Only picture answers: a new Choice part gets no picture look.
  expect((inspector.seedNewPart("ButtonAnswerGroup") as { dyn?: Record<string, unknown> }).dyn?.answer_style).toBeUndefined();
});

it("Width: Small writes design_overrides.size.width only, and the grid draws that max-width", () => {
  const node = stored("body_type");
  const { document, inspector } = open("part-picture-answers", node);
  inspector.select(node);
  row(document, width).pick("Small");
  const saved = inspector.collect(node).record;
  expect(saved).toEqual(stored("body_type", n => { n.design_overrides = { ...(n.design_overrides as object), size: { width: "s" } }; }));
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  const html = renderComponent(saved as never, getFunnelDesign("default"));
  expect(html).toMatch(/<div class="lg-card-grid"[^>]*style="[^"]*max-width:/);
  expect(renderComponent(node as never, getFunnelDesign("default"))).not.toMatch(/<div class="lg-card-grid"[^>]*style="[^"]*max-width:/);
});

// The walk-fit 09 Columns as the builder saved it (col7-saved.png): Picture then Multi-select.
function columns(order: ("target_picture" | "target_zones")[]): LeadgenComponentNode {
  return {
    type: "Columns", question_id: "q_w3_columns", props: { ratio: "40/60", mobile: "keep", align: "start" },
    children: order.map(name => stored(name)),
  } as unknown as LeadgenComponentNode;
}

it("Columns: the Left column row lists the first part, the Right column row the second, each with a move", () => {
  const node = columns(["target_picture", "target_zones"]);
  const { document, inspector } = open("part-columns", node);
  const moves: [string, number][] = [];
  inspector.studio = { ...studioEvents, state: () => ({ public_id: "lgs_01M9FE8JBFYAJVGKV975MP307B" }), selected: () => node, select() {}, move(qid: string, delta: number) { moves.push([qid, delta]); return true; } };
  inspector.select(node);
  const text = (id: string) => document.querySelector(`[data-insp-control="part-columns/content/${id}"]`)!
    .querySelectorAll("li").map(li => li.childNodes[0]!.textContent);
  expect(text("left-column")).toHaveLength(1);
  expect(text("right-column")).toHaveLength(1);
  const right = document.querySelector('[data-insp-control="part-columns/content/right-column"]')!;
  expect(right.querySelector("li")!.textContent).toContain("Move to the left column");
  right.querySelector("li")!.querySelectorAll("button").find(b => b.textContent === "Move to the left column")!.click();
  expect(moves).toEqual([["q_mxh8x9by_24a7", -1]]);
  // Opening and listing write nothing.
  expect(inspector.collect(node).changed).toBe(false);
});

it("Columns: the Studio move puts the list in the left column and the picture in the right (one swap, nothing else)", () => {
  const section = { components: [columns(["target_picture", "target_zones"])] };
  const view: StudioSectionView = {
    public_id: "lgs_01M9FE8JBFYAJVGKV975MP307B", section_name: "WF 09 target zones", status: "active", activity: "Walk challenge",
    vertical: "Walking", headline_text: "Choose your target zones", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content: section as never,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const source = SECTION_STUDIO_SCRIPT;
  const firstPaint = source.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as Record<string, unknown> & {
    __LG_INSPECTOR__?: { studio: { move(qid: string, delta: number): boolean } };
  };
  const island = runInNewContext(source.slice(0, firstPaint) + `
    return { select: selectComponent, state: function () { return state; } };
  }());`, {
    document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})),
  }) as { select(id: string): void; state(): { content: { components: LeadgenComponentNode[] } } };
  island.select("q_w3_columns");
  expect(window.__LG_INSPECTOR__!.studio.move("q_mxh8x9by_24a7", -1)).toBe(true);
  const after = island.state().content.components[0]!;
  expect(after).toEqual(columns(["target_zones", "target_picture"]));
  // The ends refuse.
  expect(window.__LG_INSPECTOR__!.studio.move("q_mxh8x9by_24a7", -1)).toBe(false);
}, 120_000);

// X9 (conductor item 3): the Studio's makeInspectorNode merges the inspector's new-part seeds DEEPLY under the part
// type's own starting props, so a type whose own starting props include dyn keeps both (its own value wins a clash).
it("Studio new part: the inspector seeds and the type's own starting dyn are merged deeply", () => {
  const view: StudioSectionView = {
    public_id: "lgs_01M9FE8JBFYAJVGKV975MP307B", section_name: "X9", status: "active", activity: "Walk challenge",
    vertical: "Walking", headline_text: "Pick one", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content: { components: [] } as never,
  };
  let html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  // A part type whose own starting props include dyn: the real Picture answers seed plus a starting dyn.
  const seedsTag = /(<script[^>]*id="lg-component-seeds"[^>]*>)([\s\S]*?)(<\/script>)/;
  const match = seedsTag.exec(html)!;
  expect(match).not.toBeNull();
  const seeds = JSON.parse(match[2]!.replace(/\\u003c/g, "<")) as Record<string, { props?: Record<string, unknown> }>;
  const own = seeds.ImageCardAnswerGrid ?? {};
  own.props = { ...own.props, dyn: { answer_style: { picked: "outline" }, motion: { enter: "pop" }, limit: { reveal: "one_by_one" } } };
  seeds.ImageCardAnswerGrid = own;
  html = html.replace(seedsTag, (_all, open: string, _body: string, close: string) => open + JSON.stringify(seeds).replace(/</g, "\\u003c") + close);
  const document = miniDocument("<html><body>" + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as Record<string, unknown> & {
    __LG_INSPECTOR__?: { seedNewPart(type: string): Record<string, unknown> };
  };
  const context = { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})) };
  runInNewContext(engine.inspectorClientScript(), context);
  const engineSeed = window.__LG_INSPECTOR__!.seedNewPart("ImageCardAnswerGrid") as { dyn: Record<string, Record<string, unknown>> };
  expect(engineSeed.dyn.answer_style).toEqual({ look: "photo_band" });
  const source = SECTION_STUDIO_SCRIPT;
  const firstPaint = source.indexOf("  // --- first paint");
  const island = runInNewContext(source.slice(0, firstPaint) + `
    return { make: makeInspectorNode };
  }());`, context) as { make(type: string): { props: { dyn: Record<string, Record<string, unknown>> } & Record<string, unknown> } };
  const node = island.make("ImageCardAnswerGrid");
  // Both kept: the seeded Look beside the type's own picked look; the type's own motion wins the clash on "enter",
  // the seeded motion keys it does not set stay; the type's own other groups stay.
  expect(node.props.dyn.answer_style).toEqual({ look: "photo_band", picked: "outline" });
  expect(node.props.dyn.motion).toEqual({ ...engineSeed.dyn.motion, enter: "pop" });
  expect(node.props.dyn.limit).toEqual({ reveal: "one_by_one" });
  for (const [key, value] of Object.entries(own.props!)) if (key !== "dyn") expect(node.props[key]).toEqual(value);
}, 120_000);
