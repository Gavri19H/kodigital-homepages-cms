import { expect, it, vi } from "vitest";
import { inspectorBootstrapJson, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";
import { resolveRowPath, collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { lookPlanHandler } from "../src/admin/leadgen/look-panel/plan-route";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { fakeDocument, one, walk } from "./helpers/dyn-look-s6-dom";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { herePlan, hereView } from "../src/admin/leadgen/looks-copy/here";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { PART_ENTRIES, saveLooks } from "../src/public/leadgen/look/save";
import { partReadBack, partLookRows } from "../src/public/leadgen/look/write-through";
import { rowFor } from "../src/public/leadgen/look/project";
import { partLookSheet } from "../src/public/leadgen/look/css";
import { answerCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { l3OptionGroups } from "../src/public/leadgen/dynamic/l3/options";
import { readStoryProps } from "../src/public/leadgen/dynamic/story/model";
import { renderStory } from "../src/public/leadgen/dynamic/story/render";
import { readStorySettings } from "../src/public/leadgen/dynamic/r6-p08/story";
import { funnelLookRoute } from "../src/public/leadgen/dynamic/r6-m02/press-route";
import { READER } from "../scripts/dyn-look/map-gen/spec";

import { draftAsStored } from "../src/admin/leadgen/sections-handlers";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { markupRecord, setField } from "../src/public/leadgen/look/reader";
import { lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { renderLoadingSteps } from "../src/public/leadgen/dynamic/loading-steps/render";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { picturePixels, pictureWidths, pictureHeights } from "../src/public/leadgen/dynamic/r6-p05/picture-size";
import * as project from "../src/public/leadgen/look/project";

type Obj = Record<string, any>;
const note = (tag: string, ...facts: unknown[]) => console.log(tag, JSON.stringify(facts));
const content = (node: Obj) => ({ components: [node] });
const part = (node: Obj) => ({ partType: node.type, partIndex: 0 });
const read = (node: Obj) => (partReadBack(content(node)) as Obj).components[0];
const css = (node: Obj) => partLookSheet("#lg-funnel-root", [node], { desktopMin: "768px" });

// Only the I/O boundaries are fixtures. Feed each planner's PATCH body straight back through the section reader.
vi.mock("../src/admin/leadgen/sections-handlers", async importOriginal => ({
  ...await importOriginal<object>(),
  resolveSectionRow: (db: Obj) => db.section,
  sectionOnNewerEngine: () => true, funnelRunsDynEngine: () => true,
}));
vi.mock("../src/admin/leadgen/quotes-handlers", async importOriginal => ({
  ...await importOriginal<object>(), resolveFunnelRow: () => ({ id: 1, public_id: "f", theme_json: null, frame_config_json: null }),
}));
vi.mock("../src/public/leadgen/look/engine-guard", async importOriginal => ({
  ...await importOriginal<object>(), affectedFunnels: () => [1], funnelEngines: () => new Map([[1,"dyn"]]),
}));
function context(node: Obj, body: Obj) {
  const section = { public_id: "s", content_json: JSON.stringify(content(node)), image_json: null, design_overrides_json: null };
  return { env: { DB: { section } }, req: { json: async () => body }, json: (v: Obj, status = 200) => {
    if (status !== 200) throw Error(JSON.stringify(v));
    return v;
  } } as never;
}
async function storeDraft(before: Obj, after: Obj) {
  const c = context(before, {});
  const stored = await draftAsStored(c, (c as Obj).env.DB.section, content(after));
  return (stored.components as Obj[])[0]!;
}
async function panel(node: Obj, role: string, changes?: Obj): Promise<Obj> {
  const result = await lookPlanHandler(context(node, { scope: "part", targetId: "s", part: part(node), role, changes, draft: content(read(node)) })) as Obj;
  if (result.refused) throw Error(JSON.stringify(result.refused));
  return result;
}

// Execute the shipped shell up to DOM construction. Keep its actual rival/companion events.
const shell = lookTabs.toString();
const edit = new Function("host", "o", shell.slice(shell.indexOf("{")+1, shell.indexOf("function track(")) + "return set;");
async function pick(node: Obj, role: string, key: string, value: unknown) {
  const { model, values } = await panel(node, role);
  const changes: Obj = {};
  edit({ closest: () => true }, { model, values, onChange: (k: string, v: unknown) => changes[k] = v })(key, value);
  const reply = await panel(node, role, changes);
  const saved = await storeDraft(node, reply.node);
  return { values, changes, saved, reload: (await panel(saved, role)).values };
}

it("A – no conditional second source in a shipped row or a resolved part", () => {
  const nodes = Object.keys(PART_ENTRIES).map(type => ({ type, props: {} }));
  const resolved = nodes.flatMap(n => partLookRows(n));
  const roles = MAP_ROWS.flatMap(r => Object.keys(r.role_by_node ?? {}).map(role => rowFor(r, { type: "TextBlock", props: { role } })));
  note("A", MAP_ROWS.length, resolved.length, roles.length, READER);
  expect(MAP_ROWS.length).toBeGreaterThan(1000);
  expect([...MAP_ROWS, ...roles, ...resolved].filter(r => Object.hasOwn(r, "with"))).toEqual([]);
  expect(READER.with).toBe(false);
});

const boot = JSON.parse(inspectorBootstrapJson());
const client = inspectorClientScript();
const studio = buildSectionStudioScript(false, undefined, false, false, false, { live: false, sectionPublicId: "s", quoteId: 1 });
const snapshots = studio.slice(studio.indexOf("  function updateHistoryButtons()"), studio.indexOf("  // The DOM refresh after a history restore"));

// Run the inspector with Studio's draft snapshots. Only the tree lookup and repaint are local.
function heightPanel(entry: string, node: Obj) {
  const ctx = { live: false, sectionPublicId: "s", quoteId: null };
  const doc = miniDocument(renderInspectorV2(ctx, { entries: [entry] }));
  const ui = new Function("document", "window", "state", `
    var undoStack = [], redoStack = [], selectedQuestionId = null, UNDO_LIMIT = 50;
    function findRef() { var list = state.content.components; return { list, index: 0, node: list[0] }; }
    function refreshAfterHistory() { window.__LG_INSPECTOR__.select(findRef().node); }
    ${snapshots}
    var lastSnapshot = historyState();
    ${client}
    refreshAfterHistory();
    return { undo: historyUndo, draft: () => window.__LG_INSPECTOR__.collect(findRef().node).record };
  `)(doc, {}, { content: content(read(node)) }) as { undo(): boolean; draft(): Obj };
  doc.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const field = (id: string) => doc.querySelector(`[data-insp-control="${entry}/style/${id}"]`)!;
  const height = field("more-style/height");
  return {
    ...ui, large: () => height.querySelector('[data-insp-option="Large"]')!.click(),
    picked: () => height.querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option")),
    input: (id: string) => field(id).querySelector("[data-insp-input]")!,
  };
}

it.each([
  ["part-multi-select", "exact-card-height", "card_height", 150],
  ["part-multi-select", "minimum-answer-height", "min_height", 150],
  ["part-picture-answers", "exact-card-height", "card_height", 260],
  ["part-picture-answers", "minimum-answer-height", "min_height", 260],
] as const)("%s Answer height and %s replace each other through Save, reload and Undo", async (entry, id, key, px) => {
  const base = fixture(entry);
  base.internal_field = "fruit";
  Object.assign(base.choices[0], { analytics_id: "yes", ...(entry === "part-picture-answers" && { image_alt: "Pear" }) });
  function type(panel: ReturnType<typeof heightPanel>) {
    const input = panel.input(id);
    input.value = String(px);
    input.fire("input");
  }
  const ui = heightPanel(entry, base);
  const shown = (panel: ReturnType<typeof heightPanel>) => [panel.picked(), panel.input(id).value];
  const large = [["Large"], ""], exact = [[], String(px)];
  ui.large();
  await Promise.resolve();
  expect(shown(ui)).toEqual(large);
  type(ui);
  expect.soft(shown(ui)).toEqual(exact);
  const number = await storeDraft(base, ui.draft());
  expect(number).toEqual({ ...base, props: { dyn: { choice_look: { [key]: px } } } });
  expect(validateSectionContent(content(number)).errors).toEqual([]);
  expect(sizes(cardCss(number))).toEqual(key === "card_height"
    ? [`height:${px}px!important`, "min-height:0!important"] : [`min-height:${px}px!important`, "height:auto!important"]);
  const reload = heightPanel(entry, number);
  expect(shown(reload)).toEqual(exact);
  reload.large();
  await Promise.resolve();
  expect(shown(reload)).toEqual(large);
  const named = await storeDraft(number, reload.draft());
  expect(named).toEqual({ ...base, design_overrides: { size: {} },
    look: { answer_card: { "size.min_height": 96 } } });
  expect(validateSectionContent(content(named)).errors).toEqual([]);
  expect(sizes(css(named))).toEqual(["min-height:96px!important"]);
  const reopened = heightPanel(entry, named);
  expect(shown(reopened)).toEqual(large);
  type(reopened);
  expect(shown(reopened)).toEqual(exact);
  expect(await storeDraft(named, reopened.draft())).toEqual({ ...number, design_overrides: { size: {} } });

  ui.large();
  await Promise.resolve();
  expect(shown(ui)).toEqual(large);
  for (const previous of [exact, large, [["Auto"], ""]]) {
    expect(ui.undo()).toBe(true);
    expect(shown(ui)).toEqual(previous);
  }
  expect(ui.undo()).toBe(false);
});

function fn(name: string) {
  const start = client.indexOf("  function " + name + "(");
  if (start < 0) throw Error(name);
  return client.slice(start, client.indexOf("\n  }", start) + 4);
}
function box(id: string, node: Obj) {
  const binding = boot.bindings[id];
  const input = { value: "unfilled", hasAttribute: () => false };
  const field = { querySelector: () => input, getAttribute: () => "number" };
  const limits = client.includes("  var leavesOut =") ? client.slice(client.indexOf("  var leavesOut ="), client.indexOf("  function populateScalar(")) : "";
  const populate = new Function("data", "resolveRowPath", `
    var activeRow, live = false, daysId, primary = { owner: { name: "part" } };
    function updateScalarSource() {}
    ${["own","readPath","restorePlainField","scalarValue","unmatchedPreset","pairStored","pairName",
      ...(limits ? ["setsSize","sizeTyped"] : [])].map(fn).join("\n")}
    ${limits}
    ${fn("populateScalar")}
    return (id,field,binding,record) => populateScalar(id,field,binding,record,binding.path,primary);
  `)(boot, resolveRowPath);
  populate(id, field, binding, read(node));
  return input.value;
}
// Run the merged Text control with the original scalar input and a minimal empty look field.
function mergedBox(key: string, id: string, node: Obj) {
  const source = partPanel.toString();
  const input = { value: "", hidden: true };
  const holder = { children: [], before() {}, querySelector: (s: string) => s === "input" ? input : null, querySelectorAll: () => [] };
  const reset = { ...element(), hidden: true };
  const row = { ...element(), dataset: { lookEditing: key }, prepend() {},
    querySelector: (s: string) => s === "[data-look-input]" ? holder : s === "[data-look-reset]" ? reset : null };
  const doc = { createElement: () => ({ ...element(), options: [], replaceChildren() {} }) };
  const old = { ...element(), querySelector: () => ({ value: box(id, node) }) };
  const mount = new Function("doc", "row", "old", "key", "numberId", `
    const keys = new Map([[key, row]]), names = new Map(), single = new Set(), restore = [];
    const entry = "part-text", data = {values:{}}, original = () => old;
    function hold() {} function keepFocus() {}
    ${source.slice(source.indexOf("function oneControl("), source.indexOf('if (entry === "part-text" && data.kind)'))}
    oneControl(key, key, "", numberId);
  `);
  mount(doc, row, old, key, id.split("/").at(-1));
  return input;
}

it.each([
  ["exact-size", "size_px", "text.size", 171, "171", 31, "font-size:31px"],
  ["line-height", "line_height_pct", "text.line_height", 350, "3.5", 150, "line-height:150%"],
] as const)("B – Text %s shows the stored number across a neighbouring edit, without changing visitor or Save limits", async (field, path, key, bad, shown, good, style) => {
  const id = "part-text/style/" + field;
  const text = (value: number) => ({ type: "TextBlock", question_id: "q", props: { text: "A line", role: "body", dyn: { text_look: { [path]: value } } } });
  const group = l3OptionGroups.find(g => g.key === "text_look")!;
  const draw = (n: ReturnType<typeof text>) => group.serverAttrs!(n.props.dyn.text_look, n);
  const old = text(bad);
  if (path === "size_px") {
    const title = { type: "QuestionHeadline", props: { dyn: { title_appearance: { size_px: bad } } } };
    expect(box("part-headline/style/exact-size", title)).toBe(String(bad));
  }
  expect(draw(old)).toEqual({});
  expect(draw(text(good))).toEqual({ style });
  expect(box(id, text(good))).toBe(String(good));
  expect(box("part-trust/style/" + field, old)).toBe("");
  const errors = (value: number) => validateSectionContent(content(text(value))).errors.map(e => e.path);
  expect(errors(bad)).toContain("components[0].props.dyn.text_look." + path);
  expect(errors(bad + 1)).toContain("components[0].props.dyn.text_look." + path);
  expect(errors(good)).not.toContain("components[0].props.dyn.text_look." + path);
  const next = read(old);
  next.props.text = "Another line";
  const saved = await storeDraft(old, next);
  expect(saved).toEqual({ ...old, props: { ...old.props, text: "Another line" } });
  for (const n of [old, saved]) {
    expect.soft(box(id, n)).toBe(String(bad));
    expect.soft(mergedBox(key, id, n)).toEqual({ hidden: false, value: shown });
  }
});

const markup = (n: Obj) => markupRecord(n, n.look, partLookRows(n));
const cardCss = (n: Obj) => answerCardCss(projectSectionComponents([markup(n) as never]));
const answer = (type: string) => ({ type, question_id: "q", choices: [{ value: "yes", label: "Yes" }], props: {
  dyn: { choice_look: { card_height: 210, min_height: 130 } } } });
const sizes = (s: string) => [...new Set(s.match(/(?:min-height|height|width|font-size|gap):[^;}]+/g))];
function slide(n: Obj) {
  const html = renderStory(readStoryProps(n.props), undefined, readStorySettings(n.props.dyn?.story_settings));
  return { p: html.match(/<p [^>]+>/)![0], rules: css(n).split("}").filter(s => s.includes("story-own-size")).map(s => s.slice(-145)) };
}
const BASE = "text.size", PHONE = "text.size@phone", DESKTOP = "text.size@desktop";
const XL = "clamp(2.25rem,7vw,4.5rem)", LARGE = "clamp(1.75rem,5vw,3rem)";
const storyHtml = (n: Obj, preview = false) => renderStory(readStoryProps(n.props), { mode: "slides" }, readStorySettings(n.props.dyn?.story_settings), preview);

// Compare all slide elements with the actual rules that can reach them. An unmarked old rule has no target.
function drawing(n: Obj, inline: string, expected: Obj) {
  for (const preview of [false, true]) {
    const slides = storyHtml(n, preview).match(/<p [^>]+>/g)!;
    expect(slides).toHaveLength(n.props.slides.length);
    for (const p of slides) {
      expect(p).toContain("font-size:" + inline + ";");
      expect(p.includes("data-lg-story-own-size")).toBe(Object.keys(expected).length > 0);
    }
  }
  const sheet = partLookSheet("#lg-funnel-root", [n], { desktopMin: "768px", mobileMax: "767px" });
  const rules = sheet.split("@container lg-page ");
  const sizes = (s: string) => [...s.matchAll(/\[data-lg-story-own-size\][^{}]*\{font-size:([\d.]+)px!important/g)].map(m => Number(m[1]));
  for (const [key, block] of [[BASE, rules[0]], [PHONE, rules.find(r => r.startsWith("(max-width: 767px)"))],
    [DESKTOP, rules.find(r => r.startsWith("(min-width: 768px)"))]] as const) {
    const value = n.look?.picture?.[key];
    expect(sizes(block ?? ""), key).toEqual(value == null ? [] : [value]);
    if (n.props.text_size_drawn) expect(value, key).toBe(expected[key]);
  }
}

async function storyRow(n: Obj) {
  const { model, values, grey } = await panel(n, "picture");
  const host = fakeDocument().createElement("div"), changes: Obj = {};
  hereTabs(host, { role: "picture", model, view: { values, grey, dots: Object.keys(values) },
    onChange: (key, value) => changes[key] = value }, lookTabs);
  const row = one(host, "data-look-key", BASE);
  const input = () => walk(row).find(node => node.tagName === "INPUT")!;
  const box = () => input().value;
  return { changes, box, input, monitor: () => one(row, "data-look-desktop").fire("click"),
    reset: () => one(row, "data-look-reset").fire("click") };
}
async function named(n: Obj, label: string) {
  const w = widget(n, storyId);
  w.slot.children.find((b: Obj) => b.textContent === label).events.click();
  return w.save();
}

it("D – desktop 31 keeps Extra large on the phone. Picking it again clears the override", async () => {
  const n = await extraLarge(), x = await pick(n, "picture", DESKTOP, 31);
  expect(x.saved).toEqual({ ...n, props: { ...n.props, text_size_drawn: true }, look: { picture: { [DESKTOP]: 31 } } });
  expect(x.reload).toEqual({ [DESKTOP]: 31 });
  drawing(x.saved, XL, { [DESKTOP]: 31 });
  const row = await storyRow(x.saved);
  expect(row.box()).toBe("");
  expect(storyPicked(x.saved)).toEqual(["Extra large"]);
  row.monitor();
  expect(row.box()).toBe("31");
  row.monitor();
  expect(row.box()).toBe("");
  expect(await named(x.saved, "Extra large")).toEqual(n);
});

it("D – phone 23 leaves the desktop name. Reset gives back just one width at a time", async () => {
  const n = await extraLarge();
  const phone = (await pick(n, "picture", PHONE, 23)).saved;
  drawing(phone, XL, { [PHONE]: 23 });
  expect(storyPicked(phone)).toEqual([]);
  const first = await storyRow(phone);
  expect(first.box()).toBe("23");
  first.monitor();
  expect(first.box()).toBe("");
  expect(first.input().getAttribute("placeholder")).toBe("Extra large");
  first.monitor();
  first.input().value = "25";
  first.input().fire("change");
  expect(first.changes).toEqual({ [PHONE]: 25 });
  const both = (await pick(phone, "picture", DESKTOP, 31)).saved;
  drawing(both, XL, { [PHONE]: 23, [DESKTOP]: 31 });
  const row = await storyRow(both);
  expect(row.box()).toBe("23");
  row.monitor();
  expect(row.box()).toBe("31");
  row.reset();
  expect(row.changes).toEqual({ [DESKTOP]: null });
  const reset = (await panel(both, "picture", row.changes)).node;
  expect(reset).toEqual(phone);
  const other = await storyRow(reset);
  other.reset();
  expect(other.changes).toEqual({ [PHONE]: null });
  expect((await panel(reset, "picture", other.changes)).node).toEqual(n);
});

// Studio's own hold, settle, snapshot, Undo and Redo. Only the surrounding page and its repaints are absent.
function history(n: Obj) {
  const methods = studio.slice(studio.indexOf("    hold: function (list, join)"), studio.indexOf("    duplicate: function (qid)"));
  return new Function("state", `
    var UNDO_LIMIT = 50, undoStack = [], redoStack = [], hereWaiting = [], lastSnapshot, selectedQuestionId = null;
    var document = {querySelector: () => null}, inspectorApi = { draftInPlace: f => f() };
    function hasOwn(o,k) { return Object.hasOwn(o,k); }
    function selectedNode() { return state.content.components[0]; }
    function findRef() { return {node:selectedNode()}; }
    function hideUndoToast() {} function renderIssues() {} function scheduleCanvasRender() {} function markDirty() {} function refreshAfterHistory() {}
    ${snapshots}
    historyReset();
    return { ${methods} current: selectedNode, press(part) { state.content.components[0] = part; historyPush(); } };
  `)({ content: content(structuredClone(n)) });
}

it("D – desktop, base, name. Undo and Redo restore one complete size edit at a time", async () => {
  const n = await extraLarge(), h = history(n);
  const step = (changes: Obj, saved: Obj) => { h.hold([{ edits: changes }]); h.settle([], "q", structuredClone(saved)); };
  const desktop = await pick(n, "picture", DESKTOP, 31);
  step(desktop.changes, desktop.saved);
  const base = await pick(h.current(), "picture", BASE, 27);
  step(base.changes, base.saved);
  expect(base.saved.props.dyn?.story_settings?.text_size).toBeUndefined();
  expect(storyPicked(base.saved)).toEqual([]);
  drawing(base.saved, LARGE, { [BASE]: 27, [DESKTOP]: 31 });
  const again = await named(h.current(), "Extra large");
  h.press(structuredClone(again));
  expect(again).toEqual(n);
  for (const want of [base.saved, desktop.saved, n]) {
    expect(h.undo()).toBe(true);
    expect(h.current()).toEqual(want);
    expect(storyPicked(h.current())).toEqual(want === base.saved ? [] : ["Extra large"]);
  }
  expect(h.undo()).toBe(false);
  for (const want of [desktop.saved, base.saved, again]) {
    expect(h.redo()).toBe(true);
    expect(h.current()).toEqual(want);
  }
  expect(h.redo()).toBe(false);
});

it.each([
  { marked: false, name: "Large", inline: LARGE },
  { marked: false, name: "Extra large", inline: XL },
  { marked: true, name: "Extra large", inline: XL },
])("D – old $name Story, drawing mark $marked – no size change on a neighbouring edit, then desktop only", async ({ marked, name, inline }) => {
  const old = { type: "Story", question_id: "q", props: { slides: [{ text: "Once" }, { text: "Twice" }], text_comes: "fades_up_after",
    dyn: { story_settings: { ...(inline === XL && { text_size: "extra_large" }), last_slide: "loop" } }, ...(marked && { text_size_drawn: true }) },
    look: { picture: { [BASE]: 23 } } };
  const original = structuredClone(old);
  const neighbour = await pick(old, "picture", "box.corners.all", 9);
  expect(old).toEqual(original);
  expect(neighbour.saved).toEqual({ ...old, look: { picture: { [BASE]: 23, "box.corners.all": 9 } } });
  for (const n of [old, neighbour.saved]) {
    drawing(n, inline, marked ? { [BASE]: 23 } : {});
    expect(storyPicked(n)).toEqual(marked ? [] : [name]);
    expect((await storyRow(n)).box()).toBe(marked ? "23" : "");
    for (const preview of [true, false]) expect(storyHtml(n, preview)).toBe(storyHtml(original, preview));
  }
  const desktop = (await pick(neighbour.saved, "picture", DESKTOP, 31)).saved;
  expect(desktop.props.dyn).toEqual(old.props.dyn);
  drawing(desktop, inline, { ...(marked && { [BASE]: 23 }), [DESKTOP]: 31 });
  expect(storyPicked(desktop)).toEqual(marked ? [] : [name]);
});

it("D – a refused base size beside an accepted desktop edit cannot take the name or wake an old phone size", async () => {
  const n: Obj = await extraLarge();
  n.look = { picture: { [PHONE]: 22 } };
  const result = saveLooks([{
    scope: "part", targetId: "s", part: part(n), role: "picture", changes: { [BASE]: 5000, [DESKTOP]: 31 },
  }], { scope: "part", dryRun: true, rows: MAP_ROWS, current: { node: n, nodePath: [0], section: { content_json: content(n) } } });
  expect(result.refused.map(r => r.key)).toEqual([BASE]);
  const saved = (result.requests[0]!.body as Obj).content_json.components[0];
  expect(saved.props.dyn).toEqual(n.props.dyn);
  expect(storyPicked(saved)).toEqual(["Extra large"]);
  drawing(saved, XL, { [DESKTOP]: 31 });
});

it("E – the cited whole-funnel press takes the fallback before any save", async () => {
  const n = await extraLarge();
  const press = await funnelLookRoute.handler(context(n, { funnel: "f", section: "s", entry: "part-story", question_id: "q", look: { picture: { "text.size": 31 } }, save: true }));
  note("E press", press);
  expect(press).toEqual({ today: true });
});
it("E – shared part save draws Story 31 like the panel", async () => {
  const n = await extraLarge();
  const target = { section: { public_id: "s", revision: "s", content_json: content(n) }, part: part(n), role: "picture" };
  const body = herePlan(target, { "text.size": 31 })[0]!.body as Obj;
  // In-memory transport only. Capture the actual batch PATCH without constructing any of its fields.
  let sent: Obj | undefined;
  const result = await saveLooks([{ scope: "part", targetId: "s", role: target.role, part: part(n), changes: { "text.size": 31 } }], {
    scope: "part", admin: "", fetch: async (_, init) => {
      if (init?.method === "PATCH") sent = JSON.parse(String(init.body));
      return Response.json(sent ?? target.section, { headers: { ETag: sent ? '"v2"' : '"v1"' } });
    },
  });
  expect(result.refused).toEqual([]);
  expect(sent?.content_json).toEqual(body.content_json);
  const saved = sent!.content_json.components[0];
  const normal = await pick(n, "picture", "text.size", 31);
  const dormant = { ...n, look: { picture: { [BASE]: 31 } } };
  const accepted = await pick(dormant, "picture", BASE, 31);
  expect(accepted.saved).toEqual(normal.saved);
  note("E", saved, storyPicked(saved), hereView({ ...target, section: body }), (await panel(saved, "picture")).values, slide(saved), slide(normal.saved));
  expect(saved.look.picture["text.size"]).toBe(31);
  expect(saved).toEqual(normal.saved);
  expect(saved.props.dyn?.story_settings?.text_size).toBeUndefined();
  expect(storyPicked(saved)).toEqual([]);
  drawing(saved, LARGE, { [BASE]: 31 });
  expect(await named(saved, "Extra large")).toEqual(n);
  expect((await pick(saved, "picture", BASE, null)).saved).toEqual({ type: "Story", question_id: "q", props: { slides: n.props.slides } });
});

// Inspector controls outside the look tabs. Get the shipped script's path and size handling,
// leaving only event input and the field surface to the test.
const pathFns = ["own", "cloneRecord", "put", "readPath", "writePath",
  ...(client.includes("  function dropTypedSize(") ? ["setsSize", "sizeTyped", "dropTypedSize"] : [])].map(fn).join("\n");
const paths = new Function("data", "resolveRowPath", `var activeRow; ${pathFns}
 return {readPath, drop: typeof dropTypedSize === 'function' && dropTypedSize};`)(boot, resolveRowPath);
async function scalar(n: Obj, id: string, value: number) {
  const state = load(read(n), { live: false });
  touch(state, id);
  const result = collect(state, boot.bindings, () => value, () => { throw Error(id); }).record as Obj;
  if (paths.drop) paths.drop(result, state.touched);
  return storeDraft(n, result);
}
const style = MAP_ROWS.filter(r => r.binding.owner === "part" && r.control.includes("/style/"));
const short = (r: MapRow) => r.control.split("/").at(-1)!;
const names: Record<string, string> = {
  "exact-card-height": "answer-height", "minimum-answer-height": "answer-height",
  "exact-tile-width": "tile-size", "exact-tile-height": "tile-size",
  "exact-bar-height": "bar-thickness", "exact-gap": "space-between-parts",
};
const pairs = style.flatMap(exact => {
  if (!/^(exact-|minimum-answer-height)/.test(short(exact))) return [];
  const label = names[short(exact)] ?? short(exact).slice(6);
  const name = style.find(r => r.control === exact.entry + "/style/" + label);
  return name && (name.binding.valueMap.length || name.binding.kind === "widget") ? [{name,exact}] : [];
});
function fixture(entry: string): Obj {
  const type = Object.keys(PART_ENTRIES).find(k => !/[?:]/.test(k) && PART_ENTRIES[k as keyof typeof PART_ENTRIES] === entry);
  const n: Obj = { type, question_id: "q", props: {} };
  if (entry === "part-car") Object.assign(n, answer("ButtonAnswerGroup"), {props:{choice_source:"vehicle"}});
  if (entry === "part-trust" || entry === "part-text") Object.assign(n, {type:"TextBlock",props:{role:entry==="part-trust"?"reassurance":"body"}});
  if (entry === "part-foldout") Object.assign(n,{type:"Stack",props:{dyn:{show_as:{mode:"collapsible"}}}});
  if (entry === "part-ring-loader") Object.assign(n,{type:"Visual",props:{kind:"ring"}});
  if (entry === "part-loading-steps") n.props.steps = ["One"];
  if (entry === "part-group") n.children = [];
  if (["part-choice","part-multi-select","part-picture-answers","part-car"].includes(entry)) n.choices = answer("").choices;
  if (entry === "part-picture-answers") n.choices[0].imageMediaId = "fruit.png";
  expect(lookEntryOf(PART_ENTRIES,n)).toBe(entry);
  return n;
}
function legacy(n: Obj, entry: string) {
  const p = markup(n);
  if (entry === "part-loading-steps") return sizes(renderLoadingSteps(p.props));
  if (entry === "part-picture-answers") return sizes(cardCss(p));
  const group = dynOptionGroups().find(g => g.key === Object.keys(p.props.dyn ?? {}).find(k => k !== "show_as"));
  return group?.serverAttrs?.(p.props.dyn[group.key],p);
}
// Minimal event/attribute sinks. Mount, populate and collect come from the registered widget scripts.
function element(): Obj {
  const attrs: Obj = {}, events: Obj = {}, children: Obj[] = [];
  return { children, events, setAttribute(k:string,v:string) {attrs[k]=v;}, getAttribute:(k:string)=>attrs[k],
    addEventListener(k:string,f:Function) { events[k]=f; }, appendChild(c:Obj) {children.push(c);},
    closest:()=>null, querySelector:()=>null, querySelectorAll:()=>children };
}
function widget(n: Obj, id: string, slot = element()) {
  const state = load(read(n),{live:false});
  const b = boot.bindings[id], ctx = {controlId:id, config:b.config};
  const source = inspectorWidgets().find(w => w.id === b.widget)!.source;
  if (source.kind !== "script") throw Error(id);
  let impl: Obj;
  const input = (k:string) => touch(state,k);
  const inspector = {widget:(key:string,w:Obj)=>{ if(key===b.widget) impl=w; },onInput:input};
  new Function("window","document","data","resolveRowPath","onInput","on",
    "var activeRow;\n"+pathFns+"\n"+source.script)({__LG_INSPECTOR__:inspector},{createElement:element},boot,resolveRowPath,input,()=>{});
  impl!.mount(slot,ctx);
  const populate = (node:Obj) => impl.populate(read(node),slot,ctx);
  populate(n);
  return {slot,populate, async save(){
    const result = collect(state,boot.bindings,()=>undefined,(_,record)=>impl.collect(record,slot,ctx)).record as Obj;
    if (paths.drop) paths.drop(result,state.touched);
    return storeDraft(n,result);
  }};
}
const storyId = MAP_ROWS.find(r=>r.entry==="part-story" && short(r)==="text-size")!.control;
function storyPicked(n: Obj) {
  return widget(n,storyId).slot.children.filter((b:Obj)=>b.getAttribute("aria-pressed")==="true").map((b:Obj)=>b.textContent);
}
async function extraLarge(){
  const start = { type:"Story",question_id:"q",props:{ slides:[{text:"Once"}] } };
  const w = widget(start,storyId);
  w.slot.children.find((b:Obj)=>b.textContent==="Extra large").events.click();
  const n = await w.save();
  expect(storyPicked(n)).toEqual(["Extra large"]);
  return n;
}
async function picture(name: MapRow, exact: MapRow, n: Obj) {
  const axis = short(name);
  setField(n,"design_overrides.size."+axis,axis==="width"?"s":"small");
  const w = widget(n,name.control);
  const px = widget(n,exact.control,{...element(),closest:()=>({querySelector:()=>w.slot})});
  const input = w.slot.picturePixels;
  input.value = "112";
  input.events.input();
  const saved = await w.save();
  input.value = "";
  px.populate(saved);
  const drawn = picturePixels(saved.design_overrides.size[axis],axis==="width"?pictureWidths:pictureHeights);
  note("F",name.control,exact.control,saved,input.value,drawn);
  expect(input.value).toBe("112");
  expect(drawn).toBe(112);
}
