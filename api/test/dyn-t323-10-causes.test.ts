// @ts-nocheck -- execute the Studio's embedded JS with port doubles, without a browser.
// Red assertions express the disputed behaviour as expectations. No persistence outside memory.
// T323_COPY=base or probe selects files copied into test/.try/{base,probe} by the investigator.
// The shared Look key list is supplied to the embedded scripts when present.
// From api, run node_modules/.bin/vitest run test/dyn-t323-10-causes.test.ts --configLoader runner --no-cache
//
// Scratch observations, one switch at a time. Each original result returned on restoration.
// A1/2: letting the incomplete-image branch collect the still-selected colour gave accent
// and 2 steps. Early return gave Theme and 3 steps. Base also lost accent, with no steps
// and no unsaved canvas projection. A saved accent survived in both versions.
// A3/4: returning unread() on refusal restored only the empty-colour warning. Counting
// draft.halfFilled restored only the empty-image warning. Base lost both warnings too.
// A5/6: restricting registration to Look did nothing. Look itself owns screens. Suppressing
// the report-name push kept Alpha on Undo alone but THEN Header Undo lost Alpha. With the
// original push Header Undo keeps Alpha and the report's own Undo drops it. Base had neither.
// B: comparing fresh Back with both original and submitted refused Arrow and kept Hide.
// Bypassing the section guard removed both 412s. With two GETs held before either write,
// delaying one GET still lost Back. Re-reading after the first PUT kept Back and Logo.
// C: withholding the static header row for a draft pop-up removed both display:none rules.
// Supplying the missing sheet parent matched Roboto. Explicit Poppins needed no parent.
// D: admitting backdrop_ms to the exit branch produced 920/920 instead of 920/no local
// exit and changed the timer from 400 to 920. The order does not name the fade direction.
// B-D behaved the same on the base. E's longest verdict did not exist on the base.
// E: 4px block captions with overflow hidden and nowrap in renderControlRow produced
// OLD twice, zero failures. 90px instead of 55px in section-view's important width rule
// failed the size check but was filtered out. Our probes went red then green on restoration.
// Browser evidence still required at both widths: full-panel text/control rectangles,
// actual beforeunload UI and panel repaint, header/logo visibility and computed font,
// and opening/closing opacity, transform, elapsed times and removal of the dialog.
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { screenLookKeys } from "../src/admin/leadgen/inspector/screen-settings";
import { collect, load, touch, resolveRowPath, isUnchanged } from "../src/admin/leadgen/inspector/binder";
import { sectionRevision, sectionPartsFor, sectionPartsMatch, SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import { escapeHtml } from "../src/admin/templates/layout";
import { BACK_ARROW_SVG } from "../src/public/leadgen/dynamic/l6/back-arrow";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { effectiveThemeDyn } from "../src/public/leadgen/designs/theme-dyn";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { headerScreenFor } from "../src/public/leadgen/dynamic/l6/progress-types";
import { sheetField, sheetFontCss } from "../src/public/leadgen/dynamic/l7/sheet";
import { popupThemeValues, popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { isPopupShape } from "../src/public/leadgen/dynamic/l7/popups-model";
import { isSheetDuration } from "../src/public/leadgen/dynamic/l7/sheet-settings";
import * as colours from "../src/public/leadgen/designs/colour";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets/flow-settings";

const file = path => readFileSync(new URL(path, import.meta.url), "utf8");
const copy = process.env.T323_COPY;
const source = (name, side = "admin") => file((copy ? "./.try/" + copy : "../src") + "/" + side + "/leadgen/" + name + ".ts");
const visitor = name => source(name, "public");
function cut(text, start, end) {
  const i = text.indexOf(start), j = text.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw Error("Missing source boundary " + start + " … " + end);
  return text.slice(i, j);
}
// The whole bracketed term around one call, whatever its condition says.
function around(text, call) {
  const at = text.indexOf(call);
  if (at < 0 || text.indexOf(call, at + 1) >= 0) throw Error("Missing source boundary, wanted once: " + call);
  const edge = (i, step, open, close) => {
    for (let depth = 0; text[i]; i += step) {
      if (text[i] === close) depth++;
      else if (text[i] === open && depth-- === 0) return i;
    }
    throw Error("Missing source boundary around " + call);
  };
  return text.slice(edge(at - 1, -1, "(", ")"), edge(at, 1, ")", "(") + 1);
}
function run(code, scope = {}) {
  return Function(...Object.keys(scope), '"use strict";\n' + code)(...Object.values(scope));
}
// Only strip TS syntax from private functions. Never load the application entry point.
function ts(code, scope = {}) {
  const js = transformSync("function probe() {\n" + code.replace(/^export /gm, "") + "\n}", { loader: "ts" }).code;
  return run(js + "\nreturn probe()", scope);
}
const eng = source("inspector/engine"), ui = source("ui-section-studio"), records = source("inspector/studio-records");
const handler = source("sections-handlers");
const frame = visitor("designs/frame"), popup = visitor("dynamic/l7/client/popup");
const prior = !eng.includes("function screenSettings()");
const part = (a, b) => cut(eng, "function " + a + "(", "function " + b + "(");
const panel = (a, b) => cut(ui, "function " + a + "(", "function " + b + "(");
const template = text => run("return " + "`" + text + "`", { inspector: true });
const id = "lgs_second", first = "lgs_first", flow = "quote-area:flow";
const controls = CATALOGUE.find(e => e.id === "screen-settings").controls;
const control = label => controls.find(c => c.label === label);
const render = source("inspector/render");
const renderRow = ts(cut(render, "const fixedChoicesInRecordPickers", "export function multiChoiceLabels") +
  cut(render, "function choiceOptions", "const fixedActionCaptions") +
  cut(render, "const shortLabels", "export function createControlRenderer") +
  cut(render, "function renderControlRow", "const displayScript") + "return renderControlRow",
  { escapeHtml, FUNNEL_LOOK_HEADING: "", followRows: new Set() });

// The same server-rendered button order drives both a click and the readback.
const widgetCode = inspectorWidgets().find(widget => widget.id === "flow-screen").source.script;
function element() {
  const nodes = new Map(), buttons = [];
  return {
    buttons, style: {}, closest: () => null, getAttribute(key) { return this[key]; },
    setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
    appendChild(n) { return n; }, addEventListener(k, f) { this[k] = f; },
    querySelector(k) { if (!nodes.has(k)) nodes.set(k, element()); return nodes.get(k); },
    querySelectorAll(k) { if (k !== "[data-insp-option]") throw Error(k); return buttons; },
    set innerHTML(html) {
      const child = this.firstChild = element();
      for (const [, label] of html.matchAll(/data-insp-option="([^"]*)"/g)) child.buttons.push(Object.assign(element(), { label }));
    },
  };
}
const document = { createElement: element };
const routes = source("dynamic/l12/flow-routes");
const encodeFlow = ts(cut(source("offers-handlers"), "function parseJsonColumn", "export async function readJsonBody") +
  "return (text) => {" + cut(routes, "const settings = parseJsonColumn(text)", "  const { links, screens:") +
  cut(routes, "const json = JSON.stringify(settings);", "  const stored =") + "return json; }",
  { flowArea, c: { json(body) { throw Error(JSON.stringify(body)); } } });
// Wire boundary: accept a validated PUT's actual encoded column and supply it on GET.
// No SQL, placement queries, authentication or engine-switch checks are simulated.
function store(initial = { v: 1 }) {
  let json = encodeFlow(JSON.stringify(initial));
  const writes = [];
  return { writes, read: () => JSON.parse(json), async request(_url, options) {
    if (options) {
      expect(options.method).toBe("PUT");
      const match = options.headers?.["If-Match"];
      if (match && match !== json) throw Object.assign(new Error("stale"), { status: 412 });
      json = encodeFlow(options.body);
      writes.push(json);
    }
    return { etag: json, body: { settings: JSON.parse(json), screens: [], rule_fields: [] } };
  } };
}

const providerCode = cut(records, "function own(object, key)", "var lookVersion =") +
  cut(records, "register('quote-area:flow'", "}());");
const departure = template(cut(ui, "window.addEventListener('beforeunload'", "  var watched ="));
const history = template(cut(ui, "function historyState()", "\n${inspector ? `") +
  panel("typingFocus", "historyAbsorb") + panel("historyPush", "refreshAfterHistory"));
const engine = part("cloneRecord", "populateWidget") + part("ownedPath", "availability") +
  part("acceptsType", "press") + part("scalarValue", "listedOption") + part("unmatchedPreset", "dropUnmatchedLook") +
  part("inputValue", "syncTextBackground") +
  part("providerSession", "rulePath") + part("flushSession", "populate") + part("onInput", "repaintAbsentRows") +
  part("removeEmptyAnswerLook", "enqueue") +
  part("publishChanges", "clearPaths") + panel("paint", "holdPage") +
  (prior ? "" : cut(ui, "function canvasScreen(id)", "  inspectorApi.studio.canvasScreen"));
// Isolate unrelated part painting, button chrome and focus. Input, draft, changes, dirty,
// history, save queue and fresh GET/merge/PUT all run the shipped functions.
async function open(db = store(), screenId = id, copyId) {
  const studioState = { public_id: copyId ?? screenId };
  const inspector = { screenId: copyId && screenId, studio: { state: () => studioState },
    records(_name, provider) { inspector.provider = provider; } };
  const window = { __LG_INSPECTOR__: inspector, addEventListener(key, fn) { this[key] = fn; } };
  const widgets = {}, fields = {}, providers = {}, sessions = {}, inputs = {};
  inspector.widget = (key, impl) => { widgets[key] = impl; };
  run(widgetCode, { window, document });
  if (copyId) run(panel("cloneJson", "trimStr") +
    cut(ui, "var copyProviders =", "    inspectorApi.records('section', sectionProvider);") + "}", {
      inspectorApi: inspector, state: studioState, recordLabels: {},
    });
  run(providerCode, { inspector, quote: 1, openFromFunnel: "", openRequest: db.request, request: db.request,
    funnelContext: async () => ({ quote_id: 1 }) });
  const owner = providers[flow] = { name: flow, provider: inspector.provider, record: null, paths: new Map() };
  const noop = () => {};
  const api = run(engine + history + departure + String.raw`
    var primary, activeRecord = {}, activeRow, lastCollected, swatchPath, rememberId, daysId, panel, published, changeList, popupOwner,
        primaryOwner = 'part', state = {content:{}}, selectedQuestionId = null, inspectorApi = window.__LG_INSPECTOR__,
        live = false, populating = false, quote = 1, coveredFields = {}, inputSessions = {}, labels = {},
        opened = new Map(), historyWrites = new Map(), listeners = [paint], saveQueue = Promise.resolve(),
        redoBeforePush, undoStack = [], redoStack = [], UNDO_LIMIT = 50, lastPushFocus = null, drawingCanvasDraft = false,
        studioSaveButton = document.createElement(), dirty = false, saveRunning = false, typingHere = false, error, cancel = {}, picker = {},
        justSaved = '', uncertainSection = false, uncertainCreation = false;
    if (typeof screenSettings === 'function') Object.assign(inspectorApi, {screenSettings, restoreScreenSettings, forgetScreenSettings, drawnOwner});
    inspectorApi.onInput = onInput;
    var lastSnapshot = historyState();
    function showOwner(name, session) { sessions[name] = session; Object.keys(inputs).forEach(show); }
    showOwner(owner.name, providerSession(owner.name));
    return {get session() { return sessions[owner.name]; }, widgetContext, bindField, changes, unread, saveOwners, historyUndo, historyRedo, providerDraft,
      historyReset, flushReadable, startSession, overtake, step: () => JSON.parse(lastSnapshot).o,
      canvas: typeof canvasScreen === 'function' && canvasScreen, dirty: () => dirty, steps: () => undoStack.length};
  `, {
    widgets, fields, providers, sessions, window, document, data: spec, owner, screenLookKeys, inputs, show,
    load, touch, resolveRowPath, isUnchanged, binderCollect: collect,
    allowScreenHide: () => true, syncPair: noop, updateVisibility: noop, repaintSharedRows: noop, updateScalarSource: noop,
    refreshHiddenPart: noop, markStoredRows: noop, renderDirtyIndicator: noop, saveBusy: () => false,
    updateHistoryButtons: noop, restoreMappings: noop, refreshAfterHistory: noop,
  });
  await owner.loading;
  function show(name) {
    const c = control(name), slot = element(), field = fields[c.id] = element();
    const ctx = api.widgetContext(c.id);
    slot.screenView = { controls: { [ctx.config.field]: renderRow(c, undefined, c.id) } };
    field.querySelector = () => slot;
    api.bindField(c.id, api.session);
    widgets["flow-screen"].populate(owner.record, slot, ctx);
    return inputs[name] = slot.screenView;
  }
  return {
    db, ...api, show,
    switchScreen(to) {
      api.flushReadable(api.session);
      studioState.public_id = to;
      for (const key of Object.keys(inputs)) delete inputs[key];
    },
    sheet(record) {
      const section = providers.section = { name: "section", record, paths: new Map() };
      const session = sessions.section = api.startSession(section);
      return {
        set(label, value) {
          const c = control(label), field = fields[c.id] ??= element();
          field["data-insp-type"] = c.t;
          document.activeElement = Object.assign(field.querySelector("[data-insp-input]"), { tagName: "INPUT", type: "number", value });
          api.bindField(c.id, session);
          try { inspector.onInput(c.id); } finally { delete document.activeElement; }
        },
        draft: () => api.providerDraft(section),
      };
    },
    warned() {
      let prevented = false;
      window.beforeunload({ preventDefault() { prevented = true; } });
      return prevented;
    }, draft: () => api.providerDraft(owner), view: name => inputs[name] ?? show(name),
    pick(name, label) {
      const v = this.view(name);
      const b = v.field.buttons.find(b => b.label === label);
      if (!b) throw Error(name + " options " + v.field.buttons.map(b => b.label));
      b.click();
    },
    image(key) {
      const v = this.view("Background");
      v.media.value = key;
      inspector.onInput(v.controlId);
    },
    type(name, value) {
      const v = this.view(name);
      (v.role ?? v.input).value = value;
      inspector.onInput(v.controlId);
    },
    pressed(name) { return this.view(name).field.buttons.find(b => b["aria-pressed"] === "true")?.label; },
  };
}

const bg = source("studio/screen-background");
const background = ts(bg.slice(bg.indexOf("const css =")) +
  "\nreturn {screenBackgroundCss, withScreenLook: typeof withScreenLook === 'function' && withScreenLook, hidden: typeof screenHiddenCss === 'function' && screenHiddenCss}",
  { ...colours, flowArea });
const applyFrame = ts(cut(visitor("dynamic/l3/client/stick"), "function applyScreenFrame", "function hasTransparentBackground") +
  "return applyScreenFrame", { ...colours, CSS: { escape: encodeURIComponent }, document });
const config = (db, section = {}) => ({
  sections: [{ section_public_id: first }, { section_public_id: id, ...section }],
  dyn: { quote: { flow: flowArea.project(db.read()) } },
});
function canvasColour(editor) {
  const frame = { liveConfig: config(editor.db), quoteId: 1 };
  if (!prior) ts(cut(handler, "function isRecord(", "function trimmedString") +
    cut(handler, "if (canvasScreen && isRecord", "// The canvas can echo"), {
      frame, canvasScreen: editor.canvas(id), body: { section_public_id: id }, withScreenLook: background.withScreenLook,
    });
  return background.screenBackgroundCss(frame.liveConfig.dyn.quote.flow);
}
function visitorColour(db) {
  const row = config(db).dyn.quote.flow.screens?.find(r => r.section === id);
  const styles = [];
  document.head = { appendChild: el => styles.push(el.textContent) };
  if (row) applyFrame(row, { closest: () => ({ querySelector: () => null }) });
  return styles.join("");
}
async function waiting() {
  const e = await open();
  e.pick("Header", "Hide on this screen");
  e.pick("Background", "A theme colour");
  e.type("Background", "accent");
  expect(e.draft().screens[0].background_role).toBe("accent");
  const before = { steps: e.steps(), canvas: canvasColour(e) };
  e.pick("Background", "An image");
  return { e, before };
}
it("A1 unfinished image retains the last complete colour on canvas and Save", async () => {
  const { e, before } = await waiting();
  if (!prior) expect(before.canvas).toContain("accent");
  const canvas = canvasColour(e), draft = e.draft(), chip = e.pressed("Background");
  expect((await e.saveOwners()).failed).toEqual([]);
  const reloaded = await open(e.db), page = visitorColour(e.db);
  const read = reloaded.pressed("Background");
  console.log("A1", { before, chip, draft: JSON.stringify(draft), canvas, stored: e.db.read().screens, read, page });
  expect({ canvas, read, page }).toMatchObject({ canvas: expect.stringContaining("accent"), read: "A theme colour", page: expect.stringContaining("accent") });
});
it("A2 choosing an empty picker adds no reversal step", async () => {
  const { e, before } = await waiting();
  const steps = e.steps(), undo = e.historyUndo(), restored = e.draft();
  const saved = await e.saveOwners();
  expect(saved.failed).toEqual([]);
  console.log("A2", before.steps, steps, undo, restored, e.pressed("Background"), e.db.read());
  expect(steps).toBe(before.steps);
  expect(e.db.read()).toEqual({ v: 1, screens: [{ section: id, header: "hide" }] });
});
it("A3 a refused colour cannot cancel the departure warning for Header", async () => {
  const e = await open();
  e.pick("Header", "Hide on this screen");
  expect(e.dirty()).toBe(true);
  e.pick("Background", "A theme colour");
  const dirty = e.dirty(), warned = e.warned();
  console.log("A3", { changes: e.changes(), unread: e.unread(), dirty, warned, save: await e.saveOwners(), stored: e.db.read() });
  expect([dirty, warned]).toEqual([true, true]);
});
it("A4 a pending picture alone is unsaved work", async () => {
  const e = await open();
  e.pick("Background", "An image");
  console.log("A4", e.pressed("Background"), e.dirty(), e.warned(), e.unread(), e.changes(), e.db.read());
  expect([e.dirty(), e.warned()]).toEqual([true, true]);
});
// A3 of the repair. Repopulate the actual widget from the restored owner and
// again from the encoded PUT. Save at the end of each route clears both stacks.
const hide = "Hide on this screen", reports = "Name in reports";
const keep = 'Keep on top while scrolling (this screen overrides the funnel’s "Stays on top")';
function panelValues(e, expected) {
  for (const [key, value] of Object.entries(expected)) {
    const view = e.show(key);
    const shown = view.field.buttons.length ? e.pressed(key) : view.input.value;
    expect(shown, key).toBe(value);
  }
}
async function saved(e, rows, shown, target = id) {
  expect((await e.saveOwners()).failed).toEqual([]);
  e.historyReset();
  expect(e.db.read()).toStrictEqual({ v: 1, screens: rows });
  panelValues(await open(e.db, target), shown);
}
for (const redo of [false, true]) it("A3 A5 Name in reports, Header, Undo" + (redo ? ", Redo" : "") + " keep Alpha", async () => {
  const e = await open();
  e.type(reports, "Alpha");
  const steps = e.steps();
  e.pick("Header", hide);
  expect(e.historyUndo()).toBe(true);
  expect(e.draft()).toStrictEqual({ v: 1, screens: [{ section: id, report_name: "Alpha" }] });
  panelValues(e, { Header: "Theme", [reports]: "Alpha" });
  if (redo) {
    expect(e.historyRedo()).toBe(true);
    panelValues(e, { Header: hide, [reports]: "Alpha" });
    await saved(e, [{ section: id, report_name: "Alpha", header: "hide" }], { Header: hide, [reports]: "Alpha" });
  } else {
    await saved(e, [{ section: id, report_name: "Alpha" }], { Header: "Theme", [reports]: "Alpha" });
  }
  expect(steps).toBe(0);
});
it("A3 A6 Flow alone should stay outside screen history", async () => {
  const e = await open();
  e.type(reports, "Alpha");
  const steps = e.steps(), undo = e.historyUndo();
  await saved(e, [{ section: id, report_name: "Alpha" }], { [reports]: "Alpha" });
  expect([steps, undo]).toEqual([0, false]);
});
it("A3 Header then Name in reports undoes only Header", async () => {
  const e = await open();
  e.pick("Header", hide);
  e.type(reports, "Alpha");
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { Header: "Theme", [reports]: "Alpha" });
  await saved(e, [{ section: id, report_name: "Alpha" }], { Header: "Theme", [reports]: "Alpha" });
});
it("A3 two settings on one screen keep Counter number and Keep on top", async () => {
  const e = await open();
  e.pick("Logo", hide);
  e.pick("Logo alignment", "Centre");
  e.type("Counter number", "7");
  e.pick(keep, "Timer bar");
  const rest = { "Counter number": "7", [keep]: "Timer bar" };
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { ...rest, Logo: hide, "Logo alignment": "Theme" });
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { ...rest, Logo: "Theme", "Logo alignment": "Theme" });
  e.type(reports, "Alpha");
  expect(e.historyRedo()).toBe(true);
  await saved(e, [{ section: id, logo: "hide", counter_number: 7, keep_on_top: "timer_bar", report_name: "Alpha" }],
    { ...rest, Logo: hide, "Logo alignment": "Theme", [reports]: "Alpha" });
});
it("A3 Back button on two screens is keyed by section, even after switching back", async () => {
  const e = await open(store({ v: 1, screens: [{ section: id, report_name: "Alpha" }] }));
  e.pick("Back button", hide);
  e.switchScreen(first);
  e.pick("Back button", "Arrow only");
  const step = e.step();
  e.switchScreen(id);
  // Studio's outside edit changes the same field on the other row after capture.
  e.overtake(flow, "screens.0.back_button", "arrow_only");
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { "Back button": "Arrow only" });
  e.switchScreen(first);
  panelValues(e, { "Back button": "Theme" });
  expect(e.historyRedo()).toBe(true);
  await saved(e, [{ section: id, report_name: "Alpha", back_button: "arrow_only" }, { section: first, back_button: "arrow_only" }],
    { "Back button": "Arrow only" }, first);
  panelValues(await open(e.db), { "Back button": "Arrow only" });
  expect(JSON.stringify(step)).not.toContain(id);
});
it("A3 after Save, undoing an image restores the saved background keys together", async () => {
  const e = await open();
  e.pick("Background", "A theme colour");
  e.type("Background", "accent");
  const row = { section: id, background: "role", background_role: "accent" };
  await saved(e, [row], { Background: "A theme colour" });
  expect([e.historyUndo(), e.historyRedo()]).toEqual([false, false]);
  e.pick("Background", "An image");
  e.image("2026/12/walk.webp");
  e.type("Address name", "next");
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { Background: "A theme colour", "Address name": "next" });
  expect(e.view("Background").role.value).toBe("accent");
  expect(e.historyRedo()).toBe(true);
  panelValues(e, { Background: "An image", "Address name": "next" });
  expect(e.view("Background").media.value).toBe("2026/12/walk.webp");
  expect(e.draft().screens).toStrictEqual([{ section: id, background: "image", background_media: "2026/12/walk.webp", address: "next" }]);
  expect(e.historyUndo()).toBe(true);
  await saved(e, [{ ...row, address: "next" }], { Background: "A theme colour", "Address name": "next" });
  expect((await open(e.db)).view("Background").role.value).toBe("accent");
});
it("A3 a copied section edits the source row in the panel and writes only the copy", async () => {
  const original = { section: id, report_name: "Original", logo: "hide" };
  const db = store({ v: 1, screens: [original] }), copied = "lgs_copy";
  const e = await open(db, id, copied);
  e.pick("Header", hide);
  e.type(reports, "Copy");
  expect(e.historyUndo()).toBe(true);
  panelValues(e, { Header: "Theme", Logo: hide, [reports]: "Copy" });
  expect(e.historyRedo()).toBe(true);
  await saved(e, [original, { section: copied, header: "hide", logo: "hide", report_name: "Copy" }],
    { Header: hide, Logo: hide, [reports]: "Copy" }, copied);
  panelValues(await open(db), { Header: "Theme", Logo: hide, [reports]: "Original" });
});
it("A3 sheet steps keep adjacent durations and a later Flow edit", async () => {
  const e = await open(), sheet = e.sheet({ display_mode: "popup" });
  sheet.set("Sheet slides up", "450");
  sheet.set("Backdrop fade", "9");
  sheet.set("Backdrop fade", "920");
  expect(e.steps()).toBe(2);
  e.type(reports, "Alpha");
  expect(e.historyUndo()).toBe(true);
  const restored = section({}, sheet.draft());
  expect(restored.read.dyn.popup_sheet).toStrictEqual({ enter_ms: 450 });
  expect([restored.shown("Sheet slides up"), restored.shown("Backdrop fade")]).toEqual([450, ""]);
  panelValues(e, { [reports]: "Alpha" });
  expect(e.historyRedo()).toBe(true);
  const again = section({}, sheet.draft());
  expect(again.read.dyn.popup_sheet).toStrictEqual({ enter_ms: 450, backdrop_ms: 920 });
  expect([again.shown("Sheet slides up"), again.shown("Backdrop fade")]).toEqual([450, 920]);
});

it("A7 a saved colour survives an empty picker, and Header still counts", async () => {
  const a = await open();
  a.pick("Background", "A theme colour");
  a.type("Background", "accent");
  expect((await a.saveOwners()).failed).toEqual([]);
  const e = await open(a.db);
  e.pick("Header", "Hide on this screen");
  e.pick("Background", "An image");
  expect([e.warned(), e.dirty()]).toEqual([true, true]);
  expect((await e.saveOwners()).failed).toEqual([]);
  const next = await open(a.db);
  expect(next.pressed("Header")).toBe("Hide on this screen");
  expect(next.view("Background").role.value).toBe("accent");
  expect(visitorColour(a.db)).toContain("accent");
});

function bands(config, current) {
  const header = element(), logo = element(), back = element(), button = element();
  header.querySelector = () => logo;
  Object.assign(back, { className: "lg-frame-back--text", classList: { contains: () => false }, querySelector: () => button });
  button.childNodes = [];
  const doc = { ...document, head: element(), querySelector: () => header,
    querySelectorAll: selector => selector.includes('region="back"') ? [back] : [] };
  const progress = visitor("dynamic/l6/client/progress");
  const hooks = ts(progress.slice(progress.indexOf("function screenHeaderVisibility")) + "\nreturn progressHooks()", {
    document: doc, window: {}, matchMedia: () => ({ matches: false }), BACK_ARROW_SVG,
  });
  hooks.boot({ config, current: () => current });
  return { header: header["data-lg-screen-hidden"] !== undefined, logo: logo["data-lg-screen-hidden"] !== undefined,
    back: back["data-lg-screen-hidden"] !== undefined, arrow: back.className.includes("arrow_only") };
}
async function pair(other) {
  const db = store(), a = await open(db), b = await open(db);
  a.pick("Back button", "Hide on this screen");
  b.pick(other, other === "Back button" ? "Arrow only" : "Hide on this screen");
  expect((await a.saveOwners()).failed).toEqual([]);
  expect(bands(config(db), 1).back).toBe(true);
  const report = await b.saveOwners(), reloaded = await open(db), drawn = bands(config(db), 1);
  console.log("B", db.writes, report, reloaded.pressed("Back button"), reloaded.pressed("Logo"), drawn);
  return { report, drawn };
}
it("B1 stale Back button should be refused", async () => {
  const { report, drawn } = await pair("Back button");
  expect([report.failed.length, drawn.back, drawn.arrow]).toEqual([1, true, false]);
});
it("B2 independent Logo and Back button survive sequential saves", async () => {
  const { report, drawn } = await pair("Logo");
  expect([report.failed, drawn.logo, drawn.back]).toEqual([[], true, true]);
});

it("B4 separate screens can both keep their Back button edits", async () => {
  const db = store(), a = await open(db), b = await open(db, first);
  a.pick("Back button", "Hide on this screen");
  b.pick("Back button", "Arrow only");
  for (const e of [a, b]) expect((await e.saveOwners()).failed).toEqual([]);
  expect((await open(db)).pressed("Back button")).toBe("Hide on this screen");
  expect((await open(db, first)).pressed("Back button")).toBe("Arrow only");
});
it("B5 overlapping fresh reads can lose even a different field in the outgoing PUT", async () => {
  const db = store();
  // Let both GETs finish before either editor receives its fresh data.
  const send = db.request;
  let release;
  const both = new Promise(resolve => { release = resolve; });
  let count = 0;
  const transport = { ...db, async request(url, options) {
    const reply = await send(url, options);
    if (!options && ++count > 2) {
      if (count === 4) release();
      await both;
    }
    return reply;
  } };
  const left = await open(transport), right = await open(transport);
  left.pick("Back button", "Hide on this screen");
  right.pick("Logo", "Hide on this screen");
  const reports = await Promise.all([left.saveOwners(), right.saveOwners()]);
  console.log("B overlapping", db.writes, reports);
  const drawn = bands(config(db), 1);
  expect([drawn.back, drawn.logo]).toEqual([true, true]);
});

const sectionFns = ts(cut(handler, "function isRecord(", "function trimmedString") +
  cut(handler, "function parseObjectColumn(", "function parseTransformColumn") +
  cut(source("offers-handlers"), "function parseJsonColumn", "export async function readJsonBody") +
  cut(handler, "function sectionRowToApi", "function availableOfferRowToApi") +
  cut(handler, "function hasButtonTimingFields", "// Omitted settings keep") +
  cut(handler, "function sectionChanged(", "async function prepareSectionPatch") +
  cut(handler, "function previewObject(", "// A binding can create") +
  cut(handler, "const SECTION_PATCH_FIELDS =", "] as const;") + "];" +
  "async function guard(existing, body, tag) { const c = {req:{header:()=>tag},json:(value,status)=>({value,status})};" +
  cut(handler, "const provided = SECTION_PATCH_FIELDS", "  if (stale && checkOnly)") +
  cut(handler, "if (stale) return sectionChanged(c);", "// Slice 3.1c") +
  "} return {sectionRowToApi, parseDynamicSectionFields, guard, previewObject, isRecord}", {
    dynSectionFields: () => [sheetField], SECTION_CHANGED_MESSAGE, sectionPartsFor, sectionPartsMatch,
  });
const scalar = run(part("cloneRecord", "put") + part("scalarValue", "listedOption") +
  "return scalarValue", { resolveRowPath, activeRow: undefined });
function section(picks, opened = {}) {
  const state = load(opened, { live: false }), values = {};
  for (const [label, value] of Object.entries(picks)) {
    const { id } = control(label);
    touch(state, id);
    values[id] = value;
  }
  const draft = collect(state, spec.bindings, key => values[key], () => { throw Error("unexpected widget"); });
  const errors = {}, stored = sectionFns.parseDynamicSectionFields(draft.record, errors);
  expect(errors).toEqual({});
  const read = sectionFns.sectionRowToApi(stored);
  return { draft, stored, read, shown(label) {
    const binding = spec.bindings[control(label).id];
    return scalar(binding, read, binding.path).value;
  } };
}
const asPopup = { "Show as": "A pop-up" };
it("B3 section revision protects the sent column, even for two distinct sheet fields", async () => {
  const initial = section(asPopup), tag = await sectionRevision(initial.read);
  const a = section({ "Sheet font": "Roboto" }, initial.read);
  const b = section({ "Sheet font": "Poppins" }, initial.read);
  const c = section({ "Backdrop fade": 820 }, initial.read);
  const guard = body => sectionFns.guard(a.stored, body, tag);
  expect(sectionPartsFor(["screens"])).toEqual([]);
  const same = await guard({ dyn: b.read.dyn }), sibling = await guard({ dyn: c.read.dyn });
  const other = await guard({ display_mode: "screen" });
  console.log("B3", a.stored, a.shown("Sheet font"), b.shown("Sheet font"), same, sibling, other);
  expect([same?.status, sibling?.status, other]).toEqual([412, 412, undefined]);
});

// Static quote frame, including both the frame's own style and the Studio-only rule.
const headerStyle = ts(cut(visitor("designs/frames"), "export const HEADER_ROW_MIN_PX", "const FRAME_GROUP_SPECS") +
  cut(frame, "function headerGrid", "// Screen ids") +
  cut(frame, "function headerRowStyle", "function renderHeaderRegion") + "return headerRowStyle");
const pageFont = ts("return (config, dyn) => " + cut(visitor("serve"), "sheetFontCss(config.sections,", " +\n"), { sheetFontCss });
// The page's own decision whether it draws a pop-up, and all that asks it. canvas() always passes canvas_screen,
// so the saved row is never read: its await goes, and a read would fail on the missing name.
const preview = ts("return (body, frame, canvasScreen) => {\n" +
  (prior ? "" : cut(handler, "const pageFrame =", "const drawing =").replace(/\bawait /g, "") +
    cut(handler, "const theme = pickedThemeRecord", "\n") + "\n" +
    cut(handler, "const drawsDraft =", "// --- v2.5 13")) +
  cut(handler, "const sectionPublicId =\n      typeof body", "    const composed = withPlainMediaUrls") +
  cut(handler, (prior ? "const" : "let") + " liveConfig = frame.liveConfig ??", "// C-37: the funnel") +
  "return { liveConfig, sectionsHtml, headerScreen, " + (prior ? "" : "sheetCss, extra: " +
    around(handler, "screenBackgroundCss(") + " + " + around(handler, "screenHiddenCss(")) + "}; }", {
    ...sectionFns, headerScreenFor, sheetFontCss, escapeHtml, ...colours, screenHiddenCss: background.hidden,
    screenBackgroundCss: background.screenBackgroundCss, effectiveThemeDyn, popupThemeValues, isPopupShape,
    themeFrame: null, pickedThemeRecord: null, pickedFunnelDyn: undefined, renderFrame: {},
    inspector: true, sectionCtx: { headline_text: "Example" }, draftInHeader: false, rendered: "Example",
  });
function canvas(db, saved, draft, edit = false, header = {}, theme = undefined) {
  const body = { section_public_id: id, studio_preview: !edit, display_mode: draft.display_mode, dyn: draft.dyn };
  if (edit) {
    delete body.display_mode;
    body.picture_editor = true;
    if (!prior) run(cut(ui, "if (previewBody.canvas_screen && draft", "// match_live draws"), {
      previewBody: Object.assign(body, { canvas_screen: {} }), draft,
    });
  }
  const view = preview(body, { liveConfig: config(db, saved), themeRecord: { dyn: theme } }, body.canvas_screen ?? {});
  const css = headerStyle({ headerScreen: view.headerScreen, frame: { header, back: {}, section_slot: {}, progress: {} } }, { content: { maxWidth: "600px" } }, false) + (view.extra ?? "");
  return { ...view, css };
}
for (const name of ["Header", "Logo"]) it("C " + name + " Hide + Right should stop hiding on switching to pop-up", async () => {
  const e = await open();
  e.pick(name, "Hide on this screen");
  e.pick("Logo alignment", "Right");
  expect((await e.saveOwners()).failed).toEqual([]);
  const reloaded = await open(e.db), popup = section(asPopup);
  const hides = view => view.css.includes(name === "Header" ? ".lg-frame-header{display:none" : ".lg-frame-logo-fallback){display:none");
  const staticScreen = hides(canvas(e.db, {}, {}));
  const draft = [true, false].map(edit => hides(canvas(e.db, {}, popup.draft.record, edit)));
  const saved = hides(canvas(e.db, popup.read, popup.read)), page = bands(config(e.db, popup.read), 0);
  console.log("C", name, e.db.read().screens, reloaded.pressed(name), popup.shown("Show as"), { staticScreen, draft, saved, page });
  expect(staticScreen).toBe(true);
  expect([draft, saved, page[name.toLowerCase()]]).toEqual([[false, false], false, false]);
});
it("C a draft pop-up keeps the header with and without the compact row, a screen's draft loses it", async () => {
  const e = await open();
  e.pick("Header", "Hide on this screen");
  expect((await e.saveOwners()).failed).toEqual([]);
  const popup = section(asPopup).draft.record, screen = { display_mode: "screen" }, compact = { row_height_px: 48 };
  const row = ".lg-frame-header{display:none}", canvasRule = ".lg-frame-header{display:none!important}";
  for (const edit of [false, true]) {
    for (const header of [{}, compact]) expect(canvas(e.db, {}, popup, edit, header).css).not.toContain("display:none");
    // Control: a plain frame has only the canvas rule, the compact row brings the frame's own rule as well.
    expect(canvas(e.db, {}, screen, edit).css).toContain(canvasRule);
    expect(canvas(e.db, {}, screen, edit).css).not.toContain(row);
    for (const rule of [row, canvasRule]) expect(canvas(e.db, {}, screen, edit, compact).css).toContain(rule);
  }
});

// Run the actual L7 theme reader, shape selection, host attachment, generated motion
// rules and close timer. CSSOM and time are input ports, not browser measurements.
function dialogFor(data, theme = {}) {
  const fallbackSeconds = parseFloat(motionThemeCssVars({})["--lg-dyn-motion-ms"]) / 1000 + "s";
  const settings = { shape: "sheet", ...theme }, vars = popupsThemeGroup.cssVars(settings);
  let ms;
  const host = Object.assign(element(), { children: [], appendChild(child) { this.children.push(child); return child; },
    classList: { add(name) { host.className += " " + name; } } });
  const el = Object.assign(element(), { style: {} });
  const doc = { ...document, getElementById: () => element(), body: { style: {} }, createComment: element };
  const getComputedStyle = () => ({ getPropertyValue: key => vars[key] ?? "", animationDuration: fallbackSeconds });
  const window = { getComputedStyle, clearTimeout() {}, setTimeout(_fn, time) { ms = time; } };
  const section = { ...data, section_public_id: id };
  const result = ts(cut(popup, "const closeMs =", "function dialog(") +
    cut(popup, "const corners =", "function desktopQuery") + cut(popup, "function lookMotion(", "function revealComponents") +
    cut(popup, "export function close(reason", "export function closeFromAction") +
    "let active, under, rule; " + cut(popup, "const settings = theme();", "  const space = ") +
    "close('escape'); return {styles, popup, shape}", {
      isPopupShape, isSheetDuration, document: doc, getComputedStyle, window, dialog: () => host, engine: { current: () => 0, config: {} },
      index: 1, source: "manual", section, sectionPublicId: id, el, parent: { replaceChild() {} }, CSS: { escape: encodeURIComponent },
      finishClose() { ms = 0; },
    });
  const css = host.children.map(el => el.textContent).join("");
  return { ...result, host, el, css, ms };
}
for (const font of ["Theme", "Poppins"]) it("C " + font + " sheet font reaches both drawings", () => {
  const db = store(), s = section({ ...asPopup, "Sheet font": font });
  const dyn = { popups: popupThemeValues({ shape: "sheet", font: "roboto" }) };
  const view = canvas(db, s.read, s.read, false, {}, dyn), dialog = dialogFor(s.read, dyn.popups);
  const visitorCss = pageFont(config(db, s.read), dyn), canvasCss = pageFont(view.liveConfig, dyn) + (view.sheetCss ?? "");
  // Check presence of the emitted selector and its required parent, not computed style.
  const rule = css => css.match(/(?:\.lg-dyn-popup--sheet > )?\[data-lg-section-id="lgs_second"\][^{}]*\{font-family:[^}]+}/g)?.at(-1);
  const selector = rule(canvasCss), live = rule(visitorCss);
  const targeted = !!selector && (!selector.startsWith(".lg-dyn-popup--sheet >") || /lg-dyn-popup--sheet[^>]*>\s*<section/.test(view.sectionsHtml));
  expect(dialog.host.children).toContain(dialog.el);
  expect(dialog.host.className).toContain("lg-dyn-popup--sheet");
  expect(live).toContain(font === "Theme" ? "Roboto" : font);
  console.log("C font", s.stored, s.shown("Sheet font"), selector?.slice(0, 65), targeted, dialog.host.className);
  expect(s.shown("Sheet font")).toBe(font);
  expect(selector).toContain(font === "Theme" ? "Roboto" : font);
  expect(targeted).toBe(true);
});

function motion(picks, theme = {}) {
  const s = section({ ...asPopup, ...picks });
  const d = dialogFor(s.read, theme);
  const times = [...d.css.matchAll(/backdrop\{animation:(\S+) (\d+)ms/g)].map(m => [m[1], Number(m[2])]);
  console.log("D", s.stored, s.shown("Backdrop fade"), times, d.ms);
  return { d, times };
}
it("D1 standalone fade controls opening and (if intended) closing", () => {
  const { times, d } = motion({ "Backdrop fade": "920" });
  expect(times[0]).toEqual(["lg-dyn-l7-shade-in", 920]);
  expect([times[1], d.ms]).toEqual([["lg-dyn-l7-out", 920], 920]);
});
it("D2 explicit or inherited exit gives a closing fade and waits for the longer animation", () => {
  for (const args of [[{ "Backdrop fade": 920, "Sheet slides down": 600 }], [{ "Backdrop fade": 920 }, { exit_ms: 600 }]]) {
    const { times, d } = motion(...args);
    expect([times[1], d.ms]).toEqual([["lg-dyn-l7-out", 920], 920]);
  }
});
it("D3 no overrides retain the host fade, exit alone supplies its own closing shade", () => {
  const { d, times } = motion({});
  expect(times).toEqual([]);
  expect(d.styles).toContain(".lg-dyn-popup-closing { animation:lg-dyn-l7-out var(--lg-dyn-motion-ms, 200ms)");
  expect(d.styles).toContain("lg-dyn-l7-sheet-in var(--lg-dyn-motion-ms, 350ms)");
  expect(d.popup.closeTarget).toBe(d.host);
  expect(motion({ "Sheet slides down": 600 }).times).toEqual([["lg-dyn-l7-out", 600]]);
  expect(motion({ "Backdrop fade": 920 }, { shape: "card" }).times).toEqual([]);
});

// E: run only the measuring and verdict expressions, never import the browser suites.
// Supply a text range wider than the clipping box. No assertion about actual pixels.
const longest = file("./dyn-t323-6-longest.test.ts"), look = file("./helpers/dyn-t323-look.ts");
const measure = run("return function(R, document, getComputedStyle, innerWidth) {" +
  cut(look, "const flat = t =>", "const isSearch =") +
  cut(look, "function measure()", "    if (clipped) continue;") + "} return out; } return measure(); }");
const verdict = ts(cut(look, "export const FIVE:", "export const control =") +
  cut(longest, "const RULES =", "async function longest") +
  "return async (screen, width, ids, m) => { const wrong=[], logs=[], say=t=>logs.push(t), N=JSON.stringify, state='words', id=screen, s={};" +
  "const control=(_, name)=>({count:()=>ids.filter(k=>k.endsWith('/'+slug(name))).length});" +
  cut(longest, "const line =", "  const run =") +
  cut(longest, "const held:", "  const choose =") +
  cut(longest, "line(`${state}: there is something", "// Each of the nine") +
  "return {wrong,logs,held}; }");
for (const [screen, entry, name] of [
  ["screen-settings-funnel", "screen-settings", "Counter number"],
  ["panel-section", "section-settings", "Vertical position"],
]) it("E " + screen + " must reject a clipped " + name, async () => {
  const rows = CATALOGUE.find(c => c.id === entry).controls;
  const row = rows.find(c => c.label === name);
  const html = renderRow(row, entry === "screen-settings" ? undefined : spec.bindings[row.id], entry === "screen-settings" ? row.id : undefined);
  const [, attrs, text] = html.match(/<span class="form-label"([^>]*)>([^<]+)</);
  const rect = width => ({ left: 0, top: 0, width, height: 16, bottom: 16, right: width });
  // The 4px fixture can also be supplied by the scratch renderer itself.
  const productWidth = attrs.match(/width:(\d+)px/)?.[1];
  let clip = 4;
  const label = { childNodes: [{ nodeType: 3, data: text }], matches: () => false, closest: () => null,
    checkVisibility: () => true, getBoundingClientRect: () => rect(clip) };
  const R = { querySelectorAll: () => [label], getBoundingClientRect: () => rect(280) };
  const doc = { createRange: () => ({ selectNodeContents() {}, getClientRects: () => [rect(90)] }) };
  const style = () => ({ display: "block", overflowX: "hidden" });
  for (const width of [390, 1280]) {
    clip = 4;
    const faults = measure(R, doc, style, width);
    expect(faults[0].rule).toBe("cut");
    const ids = rows.map(c => c.id);
    const result = await verdict(screen, width, ids, { out: faults, controls: ids.length, texts: 1, boxes: [] });
    console.log("E", width, attrs, faults[0].what, result.held.length, result.logs.find(x => x.includes("cut:")), result.wrong.length);
    expect(result.wrong).toHaveLength(0);
    expect(result.logs.some(line => line.startsWith("OLD |"))).toBe(true);
    if (entry === "screen-settings") {
      const named = await verdict(screen, width, ids, { out: measure({ ...R, querySelectorAll: () => [
        { ...label, childNodes: [{ nodeType: 3, data: control("Header").label }] },
      ] }, doc, style, width), controls: ids.length, texts: 1, boxes: [] });
      expect(named.wrong).toHaveLength(1);
    }
    expect(result.held).toHaveLength(entry === "screen-settings" ? 9 : 0);
    clip = Number(productWidth ?? 150);
    const actual = measure(R, doc, style, width);
    const decision = await verdict(screen, width, ids, { out: actual, controls: ids.length, texts: 1, boxes: [] });
    expect.soft(decision.wrong).toHaveLength(actual.length);
  }
});
it("E longest drops the width failure even when the number and unit fit", () => {
  const css = source("studio/section-view");
  const width = css.match(/\${sheetTimes} input\[type=number\]\{width:(\d+)px!important/)?.[1];
  const check = width => {
    const size = run("const out=[], is=(what,wanted,saw,ok)=>out.push({what,wanted,saw,ok});" +
      cut(look, "is(\"the box's width\"", "is(\"the box's height\"") + "return out", { b: { width } });
    const selected = run("return size" + cut(longest, ".filter(x => /cut|uncut", "));\n"), { size });
    return { size, selected };
  };
  const wide = check(90);
  expect(wide.size[0].ok).toBe(false);
  expect(wide.selected).toEqual([]);
  console.log("E width", width, wide);
  if (!prior) {
    expect(width).toBeDefined();
    const { size, selected } = check(Number(width));
    expect(selected.filter(x => !x.ok)).toEqual(size.filter(x => !x.ok));
  }
});
