// WC-3: walk-critical lane-3 parts-questions rows, driven on the walk / walk-fit records copied
// verbatim from the production snapshot (F/prod-snapshot-3 leadgen_sections, quotes 16 walk and 17 walkfit).
import { readFileSync } from "node:fs";
import { runInNewContext, Script } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type SectionRow = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & {
  id: number; public_id: string; content_json: string; address_validation_enabled?: number;
};
const sections: SectionRow[] = JSON.parse(readFileSync(new URL("./fixtures/wc-3-walk-sections.json", import.meta.url), "utf8"));
const realInspector = engine.renderInspectorV2;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function find(nodes: LeadgenComponentNode[], field: string): LeadgenComponentNode | undefined {
  for (const node of nodes) {
    if (node.internal_field === field) return node;
    const child = node.children && find(node.children, field);
    if (child) return child;
  }
  return undefined;
}

function copyPart(id: number, field: string) {
  const row = sections.find(item => item.id === id)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const part = find(content.components, field)!;
  expect(part.internal_field).toBe(field);
  return { row, content, part };
}

type Client = {
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
};

function openStudio({ row, content, part }: ReturnType<typeof copyPart>, entry: string) {
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => realInspector(ctx, { entries: [entry] }));
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: row.section_name ?? "Answers", status: row.status ?? "active",
    activity: row.activity ?? "Walk", vertical: row.vertical ?? "Walk", headline_text: row.headline_text ?? "Choose",
    subheadline_text: row.subheadline_text ?? null, continue_mode: row.continue_mode ?? "button",
    address_validation_enabled: !!row.address_validation_enabled, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void; __LG_INSPECTOR__?: Client;
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode, collectSection: collectSection };
  }());`, { document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn() }) as {
    select(id: string): void; selected(): LeadgenComponentNode; collectSection(): { content_json: string };
  };
  island.select(part.question_id!);
  const control = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    document, control, selected: island.selected,
    collect: () => window.__LG_INSPECTOR__!.collect(island.selected()),
    paths: () => window.__LG_INSPECTOR__!.changes().map(change => change.path),
    contentJson: () => island.collectSection().content_json,
  };
}

function edit(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
}

function tick(box: MiniNode, checked: boolean) {
  box.checked = checked;
  box.fire("input");
  box.fire("change");
}

const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
const pending = new Set(SPEC_FILES.flatMap(file => file.pending));

// ---- part-multi-select/content/answers (Walk 07, 10, 11) ----
const multiAnswers = "part-multi-select/content/answers";
const multiParts = [[91, "stressSymptoms"], [96, "physicalBarriers"], [97, "targetZones"]] as const;

it("binds Multi-select Answers to the answer rows plus only_this", () => {
  expect(pending.has(multiAnswers)).toBe(false);
  expect(bindings[multiAnswers]).toMatchObject({
    kind: "widget", widget: "answers-table", owns: ["choices", "props.dyn.only_this"], config: { use: "multi" },
  });
});

it.each(multiParts)("opens and saves walk section %i (%s) byte-for-byte", (id, field) => {
  const copy = copyPart(id, field);
  const ui = openStudio(copy, "part-multi-select");
  const slot = ui.control(multiAnswers).querySelector('[data-insp-widget-slot="answers-table"]')!;
  const rows = slot.querySelectorAll("[data-choice-row]");
  expect(rows).toHaveLength(copy.part.choices!.length);
  const only = (copy.part.props?.dyn as { only_this?: { values: string[] } } | undefined)?.only_this?.values ?? [];
  expect(rows.map(row => row.querySelector("[data-only-this]")!.checked))
    .toEqual(copy.part.choices!.map(choice => only.includes(String(choice.value))));
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(ui.paths()).toEqual([]);
  expect(ui.contentJson()).toBe(copy.row.content_json);
});

it("Walk 10: un-ticking None of these writes only props.dyn.only_this", () => {
  const copy = copyPart(96, "physicalBarriers");
  const ui = openStudio(copy, "part-multi-select");
  const rows = ui.control(multiAnswers).querySelectorAll("[data-choice-row]");
  const none = rows.find(row => row.querySelector('[data-choice-field="value"]')!.value === "none")!;
  tick(none.querySelector("[data-only-this]")!, false);
  delete (copy.part.props!.dyn as Record<string, unknown>).only_this;
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["props.dyn.only_this"]);
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

it("Walk 07: ticking an answer adds it to only_this; a label edit alone writes only choices", () => {
  const copy = copyPart(91, "stressSymptoms");
  const ui = openStudio(copy, "part-multi-select");
  const rows = ui.control(multiAnswers).querySelectorAll("[data-choice-row]");
  const last = rows.at(-1)!;
  const value = last.querySelector('[data-choice-field="value"]')!.value;
  tick(last.querySelector("[data-only-this]")!, true);
  (copy.part.props!.dyn as Record<string, unknown>).only_this = { values: [value] };
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["props.dyn.only_this"]);
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));

  const fresh = copyPart(91, "stressSymptoms");
  const again = openStudio(fresh, "part-multi-select");
  edit(again.control(multiAnswers).querySelector('[data-choice-field="label"]')!, "Belly fat");
  fresh.part.choices![0]!.label = "Belly fat";
  expect(again.collect()).toEqual({ changed: true, record: fresh.part });
  expect(again.paths()).toEqual(["choices"]);
});

it("Walk 10: a label edit keeps the stored only_this untouched", () => {
  const copy = copyPart(96, "physicalBarriers");
  const ui = openStudio(copy, "part-multi-select");
  edit(ui.control(multiAnswers).querySelector('[data-choice-field="label"]')!, "Knees");
  copy.part.choices![0]!.label = "Knees";
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["choices"]);
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

// ---- part-free-text/content/longest-answer (Walk 40 create_account, Full name maxLen 200) ----
const longest = "part-free-text/content/longest-answer";

it("Walk 40: Longest answer shows the stored 200, saves untouched, and an edit writes only props.maxLen", () => {
  expect(pending.has(longest)).toBe(false);
  const copy = copyPart(100, "fullName");
  const ui = openStudio(copy, "part-free-text");
  const input = ui.control(longest).querySelector("[data-insp-input]")!;
  expect(input.value).toBe("200");
  expect(ui.collect().changed).toBe(false);
  expect(ui.paths()).toEqual([]);
  expect(ui.contentJson()).toBe(copy.row.content_json);
  edit(input, "120");
  (copy.part.props as Record<string, unknown>).maxLen = 120;
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.paths()).toEqual(["props.maxLen"]);
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
  // Studio deletes a blank limit; the new editor does the same.
  edit(input, "");
  delete (copy.part.props as Record<string, unknown>).maxLen;
  expect(ui.collect()).toEqual({ changed: true, record: copy.part });
  expect(ui.contentJson()).toBe(JSON.stringify(copy.content));
});

// ---- Pictures and icons on the answers: Place / Size (Choice Walk 01, Multi-select Walk 07) ----
const mediaCases = [
  ["part-choice", 84, "motivation"],
  ["part-multi-select", 91, "stressSymptoms"],
] as const;
type Media = { place?: string; size?: string; bleed?: boolean };

it.each(mediaCases)("%s: Place and Size are bound to the answer_media editor", entry => {
  const place = `${entry}/style/pictures-and-icons-on-the-answers/place`;
  const size = `${entry}/style/pictures-and-icons-on-the-answers/size`;
  expect(pending.has(place)).toBe(false);
  expect(pending.has(size)).toBe(false);
  expect(bindings[place]).toMatchObject({
    kind: "widget", widget: "dyn-group", config: { groupKey: "answer_media" }, owns: ["props.dyn.answer_media"],
  });
  expect(bindings[place].covers).toContain(size);
});

// The new editor with the real Studio answer_media group script (dynamic/l2/media.ts), as fbc-3-21 does.
type Inspector = Client & { select(node: LeadgenComponentNode): void; studio?: unknown };
function openInspector({ row, part }: ReturnType<typeof copyPart>, entry: string, groupKeys: readonly string[] = ["answer_media"],
  studio: Record<string, unknown> = {}) {
  // The served Studio registers every dynamic lane (setup-dyn-lanes.ts turns them off by default in tests).
  // These cases run last in this file: the full-Studio cases above keep the default.
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const groupScripts = dynInspectorGroups().filter(item => groupKeys.includes(item.key))
    .map(item => `(function () { ${item.script} }());`).join("\n");
  const html = engine.renderInspectorV2({ sectionPublicId: row.public_id, quoteId: null, live: true }, { entries: [entry] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { public_id: row.public_id, content: { components: [part] }, continue_mode: "button" };
  const context = {
    document, selectedNode: () => part, state, CHOICE_EMOJI_PALETTE: [], openMediaPicker() {},
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
  };
  const inspector = new Script(`${groupScripts}\n${engine.inspectorClientScript()}\nwindow.__LG_INSPECTOR__`)
    .runInNewContext(context) as Inspector;
  Object.assign(inspector, { studio: { selected: () => part, state: () => state, on() {}, ...studio } });
  inspector.select(part);
  const control = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    control,
    collect: () => inspector.collect(part),
    paths: () => inspector.changes().map(change => change.path),
  };
}

it.each(mediaCases)("%s on section %i (%s): shows the stored left / Medium, saves untouched, edits write only answer_media", (entry, id, field) => {
  const placeId = `${entry}/style/pictures-and-icons-on-the-answers/place`;
  const sizeId = `${entry}/style/pictures-and-icons-on-the-answers/size`;
  const copy = copyPart(id, field);
  const saved = JSON.stringify(copy.part);
  const expected: LeadgenComponentNode = JSON.parse(saved);
  const media = (expected.props!.dyn as { answer_media: Media }).answer_media;
  const ui = openInspector(copy, entry);
  const radios = ui.control(placeId).querySelectorAll('[data-l2="media-place"]');
  expect(radios.filter(radio => radio.checked).map(radio => radio.value)).toEqual(["left"]);
  const chips = ui.control(sizeId).querySelectorAll("[data-insp-option]");
  expect(chips.map(chip => chip.getAttribute("data-insp-option"))).toEqual(["Small", "Medium", "Large", "Extra large"]);
  expect(chips.filter(chip => chip.getAttribute("aria-pressed") === "true").map(chip => chip.getAttribute("data-insp-option")))
    .toEqual(["Medium"]);
  const untouched = ui.collect();
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(saved);
  expect(ui.paths()).toEqual([]);

  chips[2]!.click();
  media.size = "l";
  expect(ui.collect()).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.dyn.answer_media"]);

  const right = radios.find(radio => radio.value === "right")!;
  for (const radio of radios) radio.checked = radio === right;
  right.fire("input");
  right.fire("change");
  media.place = "right";
  expect(ui.collect()).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.dyn.answer_media"]);
  // The edge switch drawn in its own row drives the same editor.
  const edge = ui.control(`${entry}/style/pictures-and-icons-on-the-answers/picture-reaches-the-card-edge`)
    .querySelector('input[type="checkbox"]')!;
  expect(edge.checked).toBe(false);
  edge.checked = true;
  edge.fire("change");
  media.bleed = true;
  expect(ui.collect()).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.dyn.answer_media"]);
  const content: LeadgenSectionContent = JSON.parse(copy.row.content_json);
  content.components = content.components.map(node => node.question_id === expected.question_id ? ui.collect().record : node);
  expect(validateSectionContent(content).errors).toEqual([]);
});

function validSection(copy: ReturnType<typeof copyPart>, record: LeadgenComponentNode) {
  const content: LeadgenSectionContent = JSON.parse(copy.row.content_json);
  const swap = (nodes: LeadgenComponentNode[]): LeadgenComponentNode[] => nodes.map(node =>
    node.question_id === record.question_id ? record : node.children ? { ...node, children: swap(node.children) } : node);
  content.components = swap(content.components);
  return validateSectionContent(content).errors;
}

function pick(select: MiniNode, value: string) {
  select.value = value;
  select.fire("input");
  select.fire("change");
}

// ---- Yes / No button colours (WF 11 email_consent) ----
const yesColour = "part-yes-no/style/yes-button/colour";
const yesText = "part-yes-no/style/yes-button/text-colour";
const noColour = "part-yes-no/style/no-button/colour";
type ButtonStyle = Record<string, string>;

it("WF 11: the three button colours show the stored roles, save untouched, and a pick writes only that role", () => {
  for (const id of [yesColour, yesText, noColour]) expect(pending.has(id), id).toBe(false);
  const copy = copyPart(120, "marketing_optin");
  const saved = JSON.stringify(copy.part);
  const ui = openInspector(copy, "part-yes-no", []);
  const select = (id: string) => ui.control(id).querySelector("select[data-insp-input]")!;
  expect([select(yesColour).value, select(yesText).value, select(noColour).value])
    .toEqual(["button_primary_bg", "button_primary_text", "page_background"]);
  const untouched = ui.collect();
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(saved);
  expect(ui.paths()).toEqual([]);

  const expected: LeadgenComponentNode = JSON.parse(saved);
  pick(select(noColour), "card_background");
  (expected.props!.noStyle as ButtonStyle).color_role = "card_background";
  const edited = ui.collect();
  expect(edited).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.noStyle.color_role"]);
  expect(validSection(copy, edited.record)).toEqual([]);
});

it("a stored off-theme hex shows as Custom (kept), saves untouched, and picking a role removes that hex in the same edit", () => {
  const copy = copyPart(120, "marketing_optin");
  const props = copy.part.props as Record<string, unknown>;
  props.yesStyle = { color_hex: "#123456", text_color_hex: "#FFFFFF", emphasis: "strong" };
  const saved = JSON.stringify(copy.part);
  const ui = openInspector(copy, "part-yes-no", []);
  const colour = ui.control(yesColour).querySelector("select[data-insp-input]")!;
  expect(colour.value).toBe("Custom (kept)");
  expect(ui.control(yesColour).querySelector("[data-insp-custom-kept]")!.getAttribute("title")).toBe("#123456");
  const untouched = ui.collect();
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(saved);
  expect(ui.paths()).toEqual([]);

  pick(colour, "brand_primary");
  const expected: LeadgenComponentNode = JSON.parse(saved);
  expected.props!.yesStyle = { text_color_hex: "#FFFFFF", emphasis: "strong", color_role: "brand_primary" };
  const edited = ui.collect();
  expect(edited).toEqual({ changed: true, record: expected });
  expect(ui.paths().sort()).toEqual(["props.yesStyle.color_hex", "props.yesStyle.color_role"]);
  expect(validSection(copy, edited.record)).toEqual([]);
});

// ---- Number Look (Walk 13 height, WF 05 height: number_look big) ----
const numberLook = "part-number/style/look";

// Slice P03 makes Box and Label above working looks (no "Not available yet" anywhere, integration brief 5).
it.each([[71, "heightCm"], [127, "height_cm"]] as const)("Number look on section %i (%s): Big number shown, every look offered, Stepper writes only the look", (id, field) => {
  expect(pending.has(numberLook)).toBe(false);
  const copy = copyPart(id, field);
  const saved = JSON.stringify(copy.part);
  const ui = openInspector(copy, "part-number", []);
  const chips = ui.control(numberLook).querySelectorAll("[data-insp-option]");
  expect(chips.map(chip => [chip.getAttribute("data-insp-option"), chip.getAttribute("aria-pressed"), chip.hasAttribute("disabled")]))
    .toEqual([["Big number", "true", false], ["Box", "false", false], ["Underline", "false", false],
      ["Label above", "false", false], ["Stepper − 3 +", "false", false]]);
  expect(chips.map(chip => chip.getAttribute("title")).filter(title => title === "Not available yet")).toEqual([]);
  const untouched = ui.collect();
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(saved);

  chips[4]!.click();
  const expected: LeadgenComponentNode = JSON.parse(saved);
  (expected.props!.dyn as { number_look: { look: string } }).number_look.look = "stepper";
  const edited = ui.collect();
  expect(edited).toEqual({ changed: true, record: expected });
  expect(ui.paths()).toEqual(["props.dyn.number_look.look"]);
  expect(validSection(copy, edited.record)).toEqual([]);
});

// ---- Choice Look (Walk 01 motivation, Icon cards). The type switch is the Studio hook (WC-1b, lane 1). ----
const choiceLook = "part-choice/style/look";

// Slice P01 makes Tall cards a working look.
it("Walk 01: Look shows Icon cards, every look offered, open + save writes nothing, a pick goes to the Studio hook", () => {
  expect(pending.has(choiceLook)).toBe(false);
  const copy = copyPart(84, "motivation");
  const saved = JSON.stringify(copy.part);
  const swapType = vi.fn(() => false);
  const ui = openInspector(copy, "part-choice", [], { swapType });
  const chips = ui.control(choiceLook).querySelectorAll("[data-insp-option]");
  expect(chips.map(chip => [chip.getAttribute("data-insp-option"), chip.getAttribute("aria-pressed"), chip.hasAttribute("disabled")]))
    .toEqual([
      ["Buttons", "false", false], ["List with circles", "false", false], ["Tall cards", "false", false],
      ["Icon cards", "true", false], ["Picture on the right", "false", false], ["Pills", "false", false],
    ]);
  const untouched = ui.collect();
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(saved);

  chips[5]!.click();
  expect(swapType).toHaveBeenCalledTimes(1);
  expect(swapType.mock.calls[0]).toEqual([copy.part, { option: "Pills", type: "IconCardAnswerGrid", look: "pills" }]);
  // A refused switch (no WC-1b hook) repaints the stored look and writes nothing.
  expect(chips.filter(chip => chip.getAttribute("aria-pressed") === "true").map(chip => chip.getAttribute("data-insp-option")))
    .toEqual(["Icon cards"]);
  const after = ui.collect();
  expect(after.changed).toBe(false);
  expect(ui.paths()).toEqual([]);
  chips[3]!.click();
  expect(swapType).toHaveBeenCalledTimes(1);
});

it("a Buttons part with a stored K5a-13 look shows that look", () => {
  const copy = copyPart(84, "motivation");
  copy.part.type = "ButtonAnswerGroup";
  (copy.part.props!.dyn as { choice_look: Record<string, string> }).choice_look.look = "list_circles";
  const ui = openInspector(copy, "part-choice", []);
  const pressed = ui.control(choiceLook).querySelectorAll('[data-insp-option][aria-pressed="true"]');
  expect(pressed.map(chip => chip.getAttribute("data-insp-option"))).toEqual(["List with circles"]);
  expect(ui.collect().changed).toBe(false);
});
