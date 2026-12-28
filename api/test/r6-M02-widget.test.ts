// M02: drive the real flag-on Studio island (the wc-4 harness) on the saved Walk 38 paywall (prod-snapshot-3 section
// 82, quote 16) with the real spec files: the Text part's "Whole funnel look" (PLAN-P05 W27) has one hint and names no
// funnel, "Use for whole funnel" sends only this kind's look to the chosen funnel, "Reset to theme" clears only the
// part's own look on Save, and open + Save without an edit changes nothing. Both editor paths: from the funnel
// (quote_id) and from the Sections list (no quote_id; ruling C-9). How the box is drawn: dyn-look-p05-box.test.ts.
import { saveInStudio, studioPatchReply } from "./helpers/studio-patch-reply";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";

// The row is on screen when the panel opens (the widget reads the funnels once it is shown).
class ShownAtOnce {
  constructor(private readonly cb: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
}
import { supportQuestions } from "./helpers/s0-mini-question";
import { miniDocument } from "./helpers/mini-dom";

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number;
};
const haveSnapshot = existsSync(snapshot);
const row: Row | undefined = haveSnapshot
  ? (JSON.parse(readFileSync(snapshot, "utf8")) as Row[]).find(item => item.id === 82) : undefined;
const control = "part-text/style/look-for-the-whole-funnel";
const muted = "q_mxegnrrk_e9yq"; // a Text part with its own colour (design_overrides.featureColor "text_muted")
const plain = "q_mxdwyq5l_ev6x"; // a Text part with no look of its own
const walk = { quote_id: 16, quote_public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", name: "Walk challenge (CMS build)" };
const fit = { quote_id: 17, quote_public_id: "lgq_01M9AX1KXYHGXDQWSVBRFYKE31", name: "Walk-fit style (CMS build)" };

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
vi.setConfig({ testTimeout: 30000 });
afterAll(() => vi.unstubAllGlobals());
const realClient = engine.inspectorClientScript;
// The inspector widget registry shares the dynamic registry reset; keep the registered widgets between tests.
afterEach(() => { vi.restoreAllMocks(); });

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

function studio(select: string, quoteId: number | null, funnels: object[]) {
  const content: StudioSectionView["content"] = JSON.parse(row!.content_json);
  const view = { ...row!, content, address_validation_enabled: !!row!.address_validation_enabled };
  const blob = { public_id: row!.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row!.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [], design_overrides: null };
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient() + "\n  observe(window.__LG_INSPECTOR__);");
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: row!.public_id, quoteId });
  const document = miniDocument("<body>" + html + '<p id="lg-section-error" hidden></p><script id="lg-section-data" type="application/json">'
    + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script>");
  Object.assign(document, { activeElement: document.body });
  for (const panel of document.querySelectorAll("[data-insp-entry]")) {
    Object.assign(panel, { contains: (node: typeof panel) => node === panel || panel.all().includes(node) });
  }
  const questions = supportQuestions(document);
  function confirmUse() {
    expect(questions).toHaveLength(1);
    const dialog = questions[0]!;
    expect(dialog.hasAttribute("open")).toBe(true);
    const use = dialog.querySelector("button.is-main")!;
    expect(use.textContent).toBe("Use");
    use.click();
  }
  const sectionUrl = "/api/admin/leadgen/sections/" + row!.public_id;
  let loadSection!: (columns: object) => void;
  const sectionLoad = new Promise<Response>(resolve => { loadSection = columns => resolve(Response.json(columns)); });
  const api = "/api/admin/leadgen";
  const looksUrl = api + "/dyn/r6-m02/part-looks?";
  // Keep the quote's defaults separate
  // from the look saved for that particular funnel.
  type Looks = Record<string, Record<string, unknown>>;
  type Target = typeof walk & { looks: Looks };
  const quotes = funnels as Target[];
  const targets = quotes.map(quote => ({
    ...quote, own: {} as Looks, revision: "1",
    funnel_public_id: quote.quote_public_id.replace(/^lgq_/, "lgf_"),
  }));
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === sectionUrl && init?.method === "PATCH") return studioPatchReply(row!.public_id, init);
    if (method === "GET") {
      if (url === sectionUrl) return sectionLoad;
      if (url === sectionUrl + "/usage") return Response.json({ usage: {
        variants: targets.map(({ quote_id, quote_public_id, funnel_public_id }) => ({ quote_id, quote_public_id, funnel_public_id })),
      } });
      for (const target of targets) {
        const { quote_id, quote_public_id, name, funnel_public_id } = target;
        const quoteUrl = api + "/quotes/" + quote_id;
        const funnel = { public_id: funnel_public_id, quote_id, funnel_name: name, theme_json: {} };
        if (url === quoteUrl) return Response.json({ id: quote_id, public_id: quote_public_id, quote_name: name, funnels: [funnel] });
        if (url === quoteUrl + "/funnels") return Response.json({ items: targets.filter(t => t.quote_id === quote_id)
          .map(t => ({ ...funnel, public_id: t.funnel_public_id, funnel_name: t.name })) });
      }
    }
    if (url.startsWith(looksUrl)) {
      const query = new URLSearchParams(url.slice(looksUrl.length));
      const selected = targets.filter(t =>
        (!query.has("quote") || String(t.quote_id) === query.get("quote")) &&
        (!query.has("funnel") || t.funnel_public_id === query.get("funnel")));
      if (method === "GET") return Response.json({ funnels: selected });
      if (init?.method === "PUT" && query.has("quote") && selected.length === 1) {
        const target = selected[0]!;
        const { entry, look } = JSON.parse(String(init.body));
        const defaults = quotes.find(q => q.quote_id === target.quote_id)!.looks[entry];
        target.own[entry] = look;
        target.looks = { ...target.looks, [entry]: { ...defaults, ...look } };
        target.revision = String(Number(target.revision) + 1);
        return Response.json({ funnels: [target] });
      }
    }
    console.error("Unexpected request", method, url);
    throw new Error("Unexpected request " + url);
  });
  const location = { search: quoteId === null ? "?inspector=2" : `?inspector=2&quote_id=${quoteId}`, href: "", reload: vi.fn(),
    pathname: `/admin/leadgen/sections/${row!.public_id}/edit` };
  const confirm = vi.fn(() => true);
  const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping", "renderScopeHeader",
    "updateCanvasToolbar", "deleteSelectedWithUndo", "computeIssues", "afterModelChange", "renderSaveProblems",
    "renderZeroOffersWarning", "historyReset", "loadOffers", "routeSaveFieldErrors", "showRefusal", "scheduleCanvasRender"];
  const script = SECTION_STUDIO_SCRIPT;
  const ui = runInNewContext([
    "(function () {",
    between(script, "  var dataEl =", "  function segStyle("),
    between(script, "  function cloneJson(", "  // --- FIX 4b:"),
    between(script, "  function bindForType(", "  function internalFieldsOf("),
    between(script, "  function slugify(", "  function moveNodeTo("),
    between(script, "  function removeNode(", "  function wrapSelection("),
    between(script, "  function nodeRowId(", "  // A row-id worn by exactly ONE"),
    between(script, "  function reopenQuery(", "  // Set at boot when the link"),
    between(script, "  function selectComponent(", "  // §6.2/§6.4 per-choice selection:"),
    between(script, "  function showMoveNote(", "  function doMoveToFrame("),
    between(script, "  function addFromLibrary(", "  // --- canvas events:"),
    between(script, "  var LOSSY_LOGOSTRIP_SAVE_CONFIRM =", "  // §8.2 save-time warning"),
    between(script, "  var SAVE_FIELD_CONTROL_IDS =", "  function markSaveFieldControl("),
    between(script, "  var saveBtn =", "  var archiveBtn ="),
    "  selectComponent('" + select + "');",
    "  var saveOffUnchanged = false;",
    "  return { api: window.__LG_INSPECTOR__, refreshSave: function () {",
    "    saveOffUnchanged = saveBtn.disabled = !window.__LG_INSPECTOR__.canSave() && !window.__LG_INSPECTOR__.collectOwners().length;",
    "  } }; }());",
  ].join("\n"), { document, window: { addEventListener() {}, location, confirm, IntersectionObserver: ShownAtOnce }, URLSearchParams, fetch,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
    observe() {},
  });
  const field = () => document.querySelector(`[data-insp-control="${control}"]`)!;
  const part = (selector: string) => field().querySelector(selector)!;
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
  const save = document.getElementById("lg-section-save")!;
  // The button waits for the funnels, so an enabled button = they are read.
  const ready = () => vi.waitFor(() => expect(part("[data-m02-use]").hasAttribute("disabled")).toBe(false));
  // T334 checks for an unsaved section. This sliced island omits the top bar's
  // refreshSaveEnabled, so supply its untouched state only after checking the model.
  function useSavedPart() {
    expect(ui.api.canSave()).toBe(false);
    expect(ui.api.collectOwners()).toEqual([]);
    ui.refreshSave();
    part("[data-m02-use]").click();
  }
  return { api: ui.api, useSavedPart, questions, confirmUse, field, part, ready, writes, puts, save, location, confirm, loaded: () => loadSection({}) };
}

const base = () => ({
  section_name: row!.section_name, activity: row!.activity, vertical: row!.vertical, headline_text: row!.headline_text,
  subheadline_text: row!.subheadline_text || null, continue_mode: row!.continue_mode, address_validation_enabled: false,
  content_json: row!.content_json, answer_maps: [], selected_offers: [], design_overrides: null,
});
function nodeIn(json: string, id: string): Record<string, any> {
  const found: Record<string, any>[] = [];
  const walk = (list: any[]) => list.forEach(node => { if (node.question_id === id) found.push(node); walk(node.children ?? []); });
  walk(JSON.parse(json).components);
  return found[0]!;
}

it.skipIf(!haveSnapshot)("has its two buttons and one short hint, and names no funnel (from the funnel)", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: { "part-text": { "design_overrides.featureColor": "success" } } }]);
  ui.loaded();
  await ui.ready();
  expect(ui.field().hidden).toBe(false);
  expect(ui.part("[data-m02-use]").textContent).toBe("Use for whole funnel");
  expect(ui.part("[data-m02-reset]").textContent).toBe("Reset to theme");
  expect(ui.part("[data-m02-pick-label]").hidden).toBe(true);
  const hints = ui.field().querySelectorAll("p").filter(p => !p.hidden && p.textContent);
  expect(hints).toHaveLength(1);
  expect(hints[0]!.textContent.split(/\s+/).length).toBeLessThanOrEqual(12);
  expect(hints[0]!.textContent).not.toContain(walk.name);
  expect(ui.field().innerHTML).not.toContain("Not available yet");
});

it.skipIf(!haveSnapshot)("open + Save without an edit changes nothing and sends no funnel look", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: {} }]);
  ui.loaded();
  await ui.ready();
  expect(ui.api.collectOwners()).toEqual([]);
  await saveInStudio(ui.api.studio, ui.save);
  expect(ui.writes()).toHaveLength(1);
  expect(ui.writes()[0]![1]!.body).toBe(JSON.stringify(base()));
  expect(ui.puts()).toHaveLength(0);
});

it.skipIf(!haveSnapshot)("Use for whole funnel sends only the Text look of this part to this funnel, and the part is unchanged", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: {} }]);
  ui.loaded();
  await ui.ready();
  ui.useSavedPart();
  ui.confirmUse();
  await vi.waitFor(() => expect(ui.part("[data-m02-note]").textContent).toContain("Saved for the whole funnel"));
  expect(ui.questions).toHaveLength(1);
  expect(ui.puts()).toHaveLength(1);
  const [url, init] = ui.puts()[0]!;
  expect(url).toBe("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=16&funnel=" + walk.quote_public_id.replace(/^lgq_/, "lgf_"));
  expect(JSON.parse(String(init!.body))).toEqual({ entry: "part-text", revision: "1", previous: null, look: { "design_overrides.featureColor": "text_muted" } });
  expect(ui.api.collectOwners()).toEqual([]);
});

it.skipIf(!haveSnapshot)("a part with no look of its own sends nothing", async () => {
  const ui = studio(plain, 16, [{ ...walk, looks: {} }]);
  ui.loaded();
  await ui.ready();
  ui.useSavedPart();
  expect(ui.part("[data-m02-note]").textContent, "it says why nothing was sent").toBe("Change the style of this part first.");
  expect(ui.puts()).toHaveLength(0);
  expect(ui.confirm).not.toHaveBeenCalled();
  expect(ui.questions).toHaveLength(0);
});

it.skipIf(!haveSnapshot)("Reset to theme clears only this part's own look on Save", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: {} }]);
  ui.loaded();
  await ui.ready();
  ui.part("[data-m02-reset]").click();
  await saveInStudio(ui.api.studio, ui.save);
  expect(ui.writes()).toHaveLength(1);
  const body = JSON.parse(String(ui.writes()[0]![1]!.body));
  const { content_json: saved, ...rest } = body;
  const { content_json: _was, ...wasRest } = base();
  expect(rest).toEqual(wasRest);
  const before = nodeIn(row!.content_json, muted);
  const after = nodeIn(saved, muted);
  expect(before.design_overrides).toEqual({ featureColor: "text_muted" });
  const { design_overrides: _d, ...beforeRest } = before;
  const { design_overrides: left, ...afterRest } = after;
  expect(left?.featureColor).toBeUndefined();
  expect(afterRest).toEqual(beforeRest);
  // Every other part is byte-identical.
  const strip = (json: string) => JSON.stringify(JSON.parse(json), (key, value) =>
    value && value.question_id === muted ? "(the reset part)" : value);
  expect(strip(saved)).toBe(strip(row!.content_json));
  expect(ui.puts()).toHaveLength(0);
});

it.skipIf(!haveSnapshot)("from the Sections list with one funnel, that funnel is the target", async () => {
  const ui = studio(muted, null, [{ ...walk, looks: {} }]);
  ui.loaded();
  await ui.ready();
  expect(ui.part("[data-m02-pick-label]").hidden).toBe(true);
  ui.useSavedPart();
  ui.confirmUse();
  await vi.waitFor(() => expect(ui.puts()).toHaveLength(1));
  expect(ui.puts()[0]![0]).toBe("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=16&funnel=" + walk.quote_public_id.replace(/^lgq_/, "lgf_"));
});

it.skipIf(!haveSnapshot)("from the Sections list with several funnels, the person picks the funnel before anything is written", async () => {
  const ui = studio(muted, null, [{ ...walk, looks: {} }, { ...fit, looks: { "part-text": { "design_overrides.featureColor": "accent" } } }]);
  ui.loaded();
  await vi.waitFor(() => expect(ui.part("[data-m02-pick-label]").hidden).toBe(false));
  expect(ui.part("[data-m02-use]").hasAttribute("disabled")).toBe(true);
  ui.part("[data-m02-use]").click();
  expect(ui.puts()).toHaveLength(0);
  const picker = ui.part("[data-m02-funnel]");
  expect(picker.querySelectorAll("option").map(option => option.textContent))
    .toEqual(["Pick a funnel", "Walk challenge (CMS build)", "Walk-fit style (CMS build)"]);
  picker.value = fit.quote_public_id.replace(/^lgq_/, "lgf_");
  picker.fire("change");
  ui.useSavedPart();
  ui.confirmUse();
  await vi.waitFor(() => expect(ui.puts()).toHaveLength(1));
  expect(ui.puts()[0]![0]).toBe("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=17&funnel=" + fit.quote_public_id.replace(/^lgq_/, "lgf_"));
  expect(ui.api.collectOwners()).toEqual([]);
});

it.skipIf(!haveSnapshot)("two funnels of one quote require a choice and name the chosen funnel before and after Use", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: {} }, { ...fit, quote_id: 16, looks: {} }]);
  ui.loaded();
  const picker = ui.part("[data-m02-funnel]");
  await vi.waitFor(() => expect(picker.querySelectorAll("option")).toHaveLength(3));
  ui.part("[data-m02-use]").click();
  expect(ui.questions).toHaveLength(0);
  expect(ui.puts()).toHaveLength(0);
  picker.value = fit.quote_public_id.replace(/^lgq_/, "lgf_");
  picker.fire("change");
  ui.useSavedPart();
  expect(ui.questions[0]!.textContent).toContain(fit.name);
  ui.confirmUse();
  await vi.waitFor(() => expect(ui.part("[data-m02-note]").textContent).toContain(fit.name));
  expect(ui.puts().map(([url]) => url)).toEqual(["/api/admin/leadgen/dyn/r6-m02/part-looks?quote=16&funnel=" + picker.value]);
});

// Order 95 (S0, REQUESTS row 2427): the button keeps its words; the sentence after it names what the part follows now:
// the whole funnel look when the funnel has one for this kind of part, else the theme.
const withLook = { "part-text": { "design_overrides.featureColor": "accent" } };
it.skipIf(!haveSnapshot).each([
  ["the whole funnel look", withLook],
  ["the theme", {}],
  ["the theme", { "part-button": { "design_overrides.corners": "sharp" }, "part-text": {} }],
])("after Reset the sentence says the part follows %s", async (follows, looks) => {
  const ui = studio(muted, 16, [{ ...walk, looks }]);
  ui.loaded();
  await ui.ready();
  ui.part("[data-m02-reset]").click();
  expect(ui.part("[data-m02-note]").textContent).toBe(`Follows ${follows} now. Save to keep it.`);
  ui.part("[data-m02-reset]").click();
  expect(ui.part("[data-m02-note]").textContent).toBe(`This part already follows ${follows}.`);
});

it.skipIf(!haveSnapshot)("Reset pressed before the funnel is read says no more than it knows, then names what the part follows", async () => {
  const ui = studio(muted, 16, [{ ...walk, looks: withLook }]);
  ui.loaded();
  await vi.waitFor(() => expect(ui.part("[data-m02-reset]").hasAttribute("disabled")).toBe(false));
  ui.part("[data-m02-reset]").click();
  expect(ui.part("[data-m02-note]").textContent).not.toContain("the theme");
  await ui.ready();
  expect(ui.part("[data-m02-note]").textContent).toBe("Follows the whole funnel look now. Save to keep it.");
});

it.skipIf(!haveSnapshot)("with several funnels and none picked, the sentence names both when they differ", async () => {
  const ui = studio(muted, null, [{ ...walk, looks: {} }, { ...fit, looks: withLook }]);
  ui.loaded();
  await vi.waitFor(() => expect(ui.part("[data-m02-pick-label]").hidden).toBe(false));
  ui.part("[data-m02-reset]").click();
  expect(ui.part("[data-m02-note]").textContent)
    .toBe("Follows the whole funnel look, or the theme in a funnel without one, now. Save to keep it.");
});
