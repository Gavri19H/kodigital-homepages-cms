import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, renderStudioInspector, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const entry = CATALOGUE.find(item => item.id === "part-car")!;
const ids = allControlsOf([entry.id]);
const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => ids.includes(id)));
const pending = spec.pending.filter(id => ids.includes(id));

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const drawn = leaves(entry.controls);
function idOf(label: string, tab?: string): string {
  const matches = drawn.filter(c => c.label === label && (!tab || c.tab === tab));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
type CopiedRow = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & {
  id: number; public_id: string; content_json: string; address_validation_enabled?: number;
};
const rows: CopiedRow[] = JSON.parse(readFileSync(existsSync(copy) ? copy : checkedInCopy, "utf8"));
const cars = rows.flatMap(row => {
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  return flattenComponents(content.components).filter(node => node.props?.choice_source === "vehicle")
    .map(node => ({ section: row.id, question: node.question_id, json: row.content_json }));
});

function openCopy({ question, json }: typeof cars[number]) {
  const section: LeadgenSectionContent = JSON.parse(json);
  const node = flattenComponents(section.components).find(n => n.question_id === question)!;
  return { section, node };
}

function unexpected(id: string): never {
  throw new Error(`Untouched control or widget was read: ${id}`);
}

it(`accounts for all 68 catalogue rows (${ids.length - pending.length} bound, ${pending.length} pending) and keeps all shared bindings`, () => {
  expect(ids).toHaveLength(68); // R7 K2 adds Exact answer text size. LIVEFIX-14 adds card width, height and colour.
  expect(drawn.map(c => c.id)).toEqual(ids);
  const claims = Object.entries(bindings).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers.filter(covered => covered !== id)] : [id]);
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(id => ids.includes(id)).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(std(entry.id))) expect(bindings[id], id).toEqual(shared);
  for (const control of drawn) {
    const binding = bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options?.length) continue;
    const mapped = (binding.valueMap ?? []).map(item => item.option);
    expect(new Set(mapped).size, control.id).toBe(mapped.length);
    if (binding.absentOption !== undefined && !mapped.includes(binding.absentOption)) mapped.push(binding.absentOption);
    expect(mapped.sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("uses the registered part paths for every car key, including prerequisites", () => {
  const paths = {
    "K5a-05": "props.dyn.limit.reveal", "K5a-06": "props.dyn.limit.gap_s",
    "K5a-08": "props.dyn.answer_motion.picked", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-22": "props.dyn.choice_look.car_look",
    "K5b-04": "props.dyn.messages.if_not_answered", "K6a-01": "props.dyn.spacing.space_above_below",
    "KR7-PART-01": "props.dyn.choice_look.card_width",
    "KR7-PART-02": "props.dyn.choice_look.card_height",
    "KR7-PART-03": "props.dyn.choice_look.card_colour",
  };
  for (const [label, key] of [
    ["Exact card width", "KR7-PART-01"], ["Exact card height", "KR7-PART-02"], ["Card colour", "KR7-PART-03"],
  ] as const) {
    const controlId = idOf(label);
    expect(bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  for (const binding of Object.values(bindings)) {
    if (binding.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key)).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
  // C1 (S0-0067): a press makes the question the kind that draws the look, so a widget owns the row.
  expect(bindings[idOf("Look")]).toMatchObject({ kind: "widget", widget: "r6-p01", owns: [paths["K5a-22"]], config: { use: "car-look" } });
  expect(bindings[idOf("If it is not answered, say")]).toMatchObject({ key: "K5b-04", path: paths["K5b-04"], absentOption: "" });
});

const panelHtml = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry.id] });
const clientScript = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");

it("draws the eight vehicle settings and preview rows against the two real Studio roots", () => {
  const source = idOf("Answers come from");
  const widget = inspectorWidgets().find(w => w.id === "vehicle")!;
  const binding = bindings[source];
  if (binding?.kind !== "widget" || widget.source.kind !== "legacy-dom") throw new Error("Missing vehicle editor");
  const use = widget.source.uses!.vehicle!;
  expect(binding).toMatchObject({ widget: "vehicle", owns: widget.owns, config: { use: "vehicle" } });
  const studio = miniDocument(renderStudioInspector(getFunnelDesign(null), null));
  const roots = use.roots.map(selector => studio.querySelector(selector)!);
  const panel = miniDocument(panelHtml);
  const vehicleRows = drawn.filter(c => c.tab === "Content" && !c.groupPath.includes("Advanced") && c.id !== source);
  expect(vehicleRows).toHaveLength(8);
  expect(binding.covers).toEqual([source, ...vehicleRows.map(c => c.id)]);
  for (const { id } of vehicleRows) {
    const selector = binding.config!.rows![id]!;
    expect(roots.flatMap(root => root.querySelectorAll(selector)), id).toHaveLength(1);
    const row = panel.querySelector(`[data-insp-control="${id}"]`)!;
    expect(row.getAttribute("data-insp-covered-by"), id).toBe(source);
    expect(row.hasAttribute("aria-disabled"), id).toBe(false);
  }
  const mapping = idOf("Where the answer goes");
  const sendAs = idOf("Send the make to offers as");
  expect(bindings[mapping]).toMatchObject({
    kind: "widget", widget: "offer-map", owner: "section", owns: ["answer_maps"], covers: [mapping, sendAs],
    config: { use: "offer-map", rows: { [sendAs]: "[data-quickmap-sendas]" } },
  });
  expect(bindings[idOf("Must be answered only when")]).toMatchObject({ widget: "rules", owns: ["props.requiredWhen"], config: { use: "required-when" } });
});

type Studio = { document: MiniNode; section: LeadgenSectionContent; node: LeadgenComponentNode;
  ui: { select(qid: string): void; collectSection(): { content_json: string } } };
async function inStudio(car: typeof cars[number], change: (node: LeadgenComponentNode) => void, work: (studio: Studio) => void) {
  const { section, node } = openCopy(car);
  change(node);
  const row = rows.find(item => item.id === car.section)!;
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Car year", status: row.status ?? "active",
    activity: row.activity ?? "quote_funnel", vertical: row.vertical ?? "auto", headline_text: row.headline_text ?? "",
    subheadline_text: row.subheadline_text ?? null, continue_mode: row.continue_mode ?? "button",
    address_validation_enabled: !!row.address_validation_enabled, content: section,
  };
  const panel = vi.spyOn(engine, "renderInspectorV2").mockReturnValue(panelHtml);
  // The legacy adapter replaces the lookup drawing with Studio's select and dispatches native events.
  Object.assign(MiniNode.prototype, {
    replaceChild(this: MiniNode, next: MiniNode, prev: MiniNode) {
      const index = this.childNodes.indexOf(prev);
      if (index < 0) throw new Error("Missing child to replace");
      next.parentNode?.removeChild(next);
      this.childNodes[index] = next;
      next.parentNode = this;
      prev.parentNode = null;
      return prev;
    },
    dispatchEvent(this: MiniNode, event: Event) { this.fire(event.type); return true; },
  });
  try {
    const html = renderSectionStudio(view, {
      status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
    }, "", false, 0, false, [], { live: true, quoteId: null, sectionPublicId: row.public_id });
    const data = JSON.stringify(view).replace(/</g, "\\u003c");
    const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
    const fetch = async (url: string) => {
      if (url === "/api/admin/leadgen/vehicles/live") return Response.json({ snapshot: "copied", makes: [], make_count: 0, default_featured: [448, 474] });
      if (url === `/api/admin/leadgen/sections/${row.public_id}/vehicle-fields`) return Response.json({ fields: [] });
      throw new Error(`Unexpected Studio request ${url}`);
    };
    const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
    expect(firstPaint).toBeGreaterThan(0);
    const ui = new Script(SECTION_STUDIO_SCRIPT.slice(0, firstPaint)
      + "return { select: inspectorApi.studio.select, collectSection: collectSection }; }());").runInNewContext({
      document, fetch, URL, URLSearchParams, Event, setTimeout: vi.fn(), clearTimeout: vi.fn(),
      window: { location: { search: "?inspector=2", href: "https://studio.test/?inspector=2" }, addEventListener() {} },
    });
    ui.select(node.question_id);
    await vi.waitFor(() => expect(document.querySelector("[data-vehicle-live-line]")?.textContent).toContain("copied"));
    work({ document: document as unknown as MiniNode, section, node, ui });
  } finally {
    panel.mockRestore();
    Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent");
    Reflect.deleteProperty(MiniNode.prototype, "replaceChild");
  }
}

it("edits the copied year-card count from its catalogue row through Studio's vehicle editor", async () => {
  const car = cars.find(item => item.question === "q_year")!;
  await inStudio(car, () => {}, ({ document, section, node, ui }) => {
    const count = document.querySelector(`[data-insp-control="${idOf("Show the newest years as cards")}"] [data-insp-input]`)!;
    expect(count.closest("[hidden]")).toBeNull();
    expect(count.value).toBe(String(node.props!.vehicle_year_cards));
    expect(ui.collectSection().content_json).toBe(car.json);
    count.value = "4";
    count.fire("change");
    const saved: LeadgenSectionContent = JSON.parse(ui.collectSection().content_json);
    node.props!.vehicle_year_cards = 4;
    expect(saved).toEqual(section);
    expect(validateSectionContent(saved).errors).toEqual([]);
  });
});

const LOOKS = { "Logo tiles": "logo_tiles", Buttons: "buttons", Dropdown: "dropdown", "List with circles": "list_circles" } as const;
const KIND = { logo_tiles: "ImageCardAnswerGrid", buttons: "ButtonAnswerGroup", dropdown: "DropdownQuestion", list_circles: "" } as const;
const ofKind = { DropdownQuestion: "dropdown", SearchableDropdownQuestion: "dropdown", ButtonAnswerGroup: "buttons" } as Record<string, string>;

it.each(cars.flatMap(car => Object.keys(LOOKS).map(option => ({ ...car, option: option as keyof typeof LOOKS }))))(
  "pressing $option on $question makes the question that kind and saves", async ({ option, ...car }) => {
    await inStudio(car, node => { node.props!.dyn = { choice_look: { car_look: "dropdown" } }; }, ({ document, node, ui }) => {
      const row = () => document.querySelector(`[data-insp-control="${idOf("Look")}"]`)!;
      const button = (name: string) => row().querySelector(`[data-insp-option="${name}"]`)!;
      const pressed = () => Object.keys(LOOKS).filter(name => button(name).getAttribute("aria-pressed") === "true");
      const read = () => flattenComponents((JSON.parse(ui.collectSection().content_json) as LeadgenSectionContent).components)
        .find(item => item.question_id === car.question)!;
      // An old stored look that never changed the drawing stays, and the panel names what the page draws.
      const before = JSON.stringify(read());
      expect(before).toBe(JSON.stringify(node));
      const asks = node.props!.vehicle_asks;
      const drawnNow = asks === "model" ? "dropdown" : ofKind[node.type] ?? (asks === "year" ? "buttons" : "logo_tiles");
      expect(pressed().map(name => LOOKS[name as keyof typeof LOOKS])).toEqual([drawnNow]);
      const off = asks === "model" ? option !== "Dropdown" : asks === "year" && option === "Logo tiles";
      expect(!!button(option).disabled, "switched off").toBe(off);
      if (off) { expect(button(option).getAttribute("title")).toBeTruthy(); return; }
      button(option).click();
      const saved = read();
      if (LOOKS[option] === drawnNow) { expect(JSON.stringify(saved)).toBe(before); return; }
      expect(pressed()).toEqual([option]);
      const type = KIND[LOOKS[option]] || (ofKind[node.type] === "dropdown" ? "ButtonAnswerGroup" : node.type);
      expect(saved.type).toBe(type);
      expect(saved.props!.dyn).toEqual(option === "List with circles" ? { choice_look: { car_look: "list_circles" } } : undefined);
      const rest = ({ dyn: _dyn, ...props }: Record<string, unknown>) => props;
      const expected = rest(node.props!);
      // A dropdown has no answer cards to style; a make question with cards starts with the live list's featured makes.
      if (option === "Dropdown") for (const key of ["choice_text", "selected_marker"]) delete expected[key];
      else if (asks === "make") expected.vehicle_featured_makes ??= [448, 474];
      expect(rest(saved.props!)).toEqual(expected);
      expect(validateSectionContent(JSON.parse(ui.collectSection().content_json)).errors).toEqual([]);
      // Back to a look with cards: the parked settings are there again.
      if (option === "Dropdown" && asks !== "model") {
        button(drawnNow === "buttons" ? "Buttons" : "Logo tiles").click();
        expect(read().props!.choice_text).toEqual(node.props!.choice_text);
        expect(read().type).toBe(drawnNow === "buttons" ? "ButtonAnswerGroup" : "ImageCardAnswerGrid");
      }
    });
  });

it("includes all six W0 vehicle questions across the grid, buttons and dropdowns", () => {
  expect(cars.map(car => car.question).sort()).toEqual(["q_make", "q_make2", "q_model", "q_model2", "q_year", "q_year2"]);
});

it.each(cars)("preserves section $section/$question byte for byte", car => {
  const { section, node } = openCopy(car);
  expect(entryForNode(node)).toBe(entry.id);
  const state = load(node, { live: true });
  const untouched = collect(state, bindings, unexpected, unexpected);
  expect(untouched).toEqual({ record: node, changed: false, paths: [] });
  Object.assign(node, untouched.record);
  expect(JSON.stringify(section)).toBe(car.json);
});

it("locks the saved answer key and report name on live cars and clears a part override without touching its siblings", () => {
  const { section, node } = openCopy(cars.find(car => car.question === "q_make")!);
  const live = load(node, { live: true });
  touch(live, idOf("Save the answer as"));
  touch(live, idOf("Name in reports"));
  expect(collect(live, bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });

  node.design_overrides = { ...node.design_overrides, corners: "pill" };
  const border = node.design_overrides.border_color;
  const state = load(node, { live: true });
  const corners = idOf("Corners", "Style");
  touch(state, corners);
  const edited = collect(state, bindings, id => id === corners ? "Funnel default" : unexpected(id), unexpected);
  expect(edited.paths).toEqual(["design_overrides.corners"]);
  Object.assign(node, edited.record);
  expect(node.design_overrides).not.toHaveProperty("corners");
  expect(node.design_overrides?.border_color).toBe(border);
  expect(validateSectionContent(section).errors).toEqual([]);
});

it("saves message appearance on the theme while the selected car stays byte-identical", () => {
  const { node } = openCopy(cars[0]!);
  const original = JSON.stringify(node);
  const document = miniDocument(panelHtml);
  const client = clientScript.runInNewContext({ document, window: {} });
  client.records("theme", { read: () => ({ dyn: { toast: { corner: "pill" } } }) });
  client.select(node);
  expect(client.collectOwners()).toEqual([]);
  const look = idOf("Message look");
  document.querySelector(`[data-insp-control="${look}"] [data-insp-option="Solid"]`)!.click();
  expect(client.collectOwners()).toMatchObject([{
    owner: "theme", paths: ["dyn.toast.style"], record: { dyn: { toast: { corner: "pill", style: "solid" } } },
  }]);
  const saved = client.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(original);
});

it("preserves a custom grid gap until a catalogue size is picked", () => {
  const { node, section } = openCopy(cars.find(car => car.question === "q_make")!);
  node.design_overrides = { ...node.design_overrides, gridGap: "17px" };
  expect(validateSectionContent(section).errors).toEqual([]);
  const document = miniDocument(panelHtml);
  const client = clientScript.runInNewContext({ document, window: {} });
  client.select(node);
  const gap = document.querySelector(`[data-insp-control="${idOf("Gap between answers", "Style")}"]`)!;
  expect(gap.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(client.collect(node).record)).toBe(JSON.stringify(node));
  gap.querySelector('[data-insp-option="Large"]')!.click();
  const saved = client.collect(node);
  expect(client.changes().map((edit: { path: string }) => edit.path)).toEqual(["design_overrides.gridGap"]);
  expect(saved.record).toEqual({ ...node, design_overrides: { ...node.design_overrides, gridGap: getFunnelDesign(null).spacing.lg } });
  Object.assign(node, saved.record);
  expect(validateSectionContent(section).errors).toEqual([]);
});
