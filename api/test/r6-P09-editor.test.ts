// P09 (full editor): drive the real flag-on Studio island (wc-4-walk-headline harness) on the saved walk-fit pop-up
// "WF P5 loader_q1" (prod-snapshot-3 section 133, quote 17), open the Pop-up view as the outline does, and check the
// real PATCH body / pop-up rules PUT: untouched Save writes nothing new, each edit writes only its own key.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

// X7 (ruling C-30: "+ Value" beside every visitor text box, "It shows as a chip, never as code"): the editor places
// "+ Value", "Format of a value…" and the chip cover right after the box with insertAdjacentElement("afterend"),
// which mini-dom lacks; give the boxes and created elements the browser's method (only "afterend" is used).
function placeAfter(document: MiniDocument): void {
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    sibling.parentNode?.removeChild(sibling);
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
    return sibling;
  }
  for (const box of document.querySelectorAll("input, textarea")) Object.assign(box, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
}

const root = "./fixtures/prod-config-fixture/";
const read = (file: string) => {
  const url = new URL(root + file, import.meta.url);
  return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null;
};
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
  display_mode: string | null; dyn_json: string | null;
};
const loaderQ1 = {
  id: 133, public_id: "lgs_01M9B070HTZ5X67TMQZZR5MCEV", section_name: "WF P5 loader_q1", activity: "Walk challenge", vertical: "Walking",
  headline_text: "Have you found it hard to stick to an exercise routine?", subheadline_text: null, continue_mode: "button",
  design_overrides_json: null, address_validation_enabled: 0, display_mode: "popup", dyn_json: null,
  content_json: JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" },
    { type: "Subheadline", question_id: "q_bound_subheadline", bind: "section_subheadline" },
    { type: "Columns", question_id: "q_mxes8v80_h7z5", children: [
      { type: "ContinueButton", question_id: "q_mxes8vxw_ycy", props: { label: "NO", dyn: { button_action: { do: "popup_close" } } } },
      { type: "ContinueButton", question_id: "q_mxes9yfz_hqh0", props: { label: "YES", dyn: { button_action: { do: "popup_close" } } } },
    ] },
  ] }),
} as unknown as Row;
const row: Row = (read("leadgen_sections.json") as Row[] | null)?.find(item => item.id === 133) ?? loaderQ1;
const storedRules: string = (read("leadgen_dyn_quote_settings.json") as { quote_id: number; area: string; json: string }[] | null)
  ?.find(item => item.quote_id === 17 && item.area === "popups")?.json ??
  JSON.stringify({ rules: [{ id: "crvvvtxe", popup: row.public_id, trigger: { kind: "time_on_screen", seconds: 3 },
    where: ["lgs_01M9B02DRBMZ4VQ2PCVJHZFXV9"], once: "screen_visit", shape: "card" }] });

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
vi.setConfig({ testTimeout: 120_000 });
afterAll(() => vi.unstubAllGlobals());
const realClient = engine.inspectorClientScript;
// The inspector widget registry shares the dyn registry reset; reset once at the end so every test keeps the widgets.
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => __resetDynamicRegistryForTests());

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

function studio(quoteId: number | null, lost = false) {
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = { public_id: row.public_id, content, answer_maps: [], selected_offers: [], continue_mode: row.continue_mode,
    address_validation_enabled: view.address_validation_enabled, offer_values: [], design_overrides: null };
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient() + "\n  observe(window.__LG_INSPECTOR__);");
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: row.public_id, quoteId: quoteId ?? (null as unknown as number) });
  const document = miniDocument(html + '<p id="lg-section-error" hidden></p><script id="lg-section-data" type="application/json">'
    + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script>");
  placeAfter(document);
  const api = "/api/admin/leadgen";
  const sectionUrl = api + "/sections/" + row.public_id;
  let rules = storedRules;
  const settings = () => Response.json({ ...JSON.parse(rules), popups: [], part_popups: [], questions: [],
    screens: [{ section_public_id: "lgs_01M9B02DRBMZ4VQ2PCVJHZFXV9", name: "WF loader" }] });
  const patch = vi.fn(async () => Response.json({ public_id: row.public_id }));
  const put = vi.fn(async (body: string) => { rules = body; return Response.json({ saved: true }); });
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    if (url === sectionUrl) {
      return init?.method === "PATCH" ? patch() : Promise.resolve(Response.json({ display_mode: "popup", dyn: null }));
    }
    if (url === `${api}/sections/${row.public_id}/usage`) {
      return Promise.resolve(Response.json({ usage: { variants: [{ quote_id: 17 }], rules: [] }, live_funnels: 1 }));
    }
    if (url === `${api}/dyn/l7/settings?quote=17`) return init?.method === "PUT" ? put(String(init.body)) : Promise.resolve(settings());
    if (url.startsWith(`${api}/dyn/l12/flow`)) return Promise.resolve(Response.json({ rule_fields: [] }));
    // FULL-FD (C-18, step 16): the pop-up's saved looks are M01's component-presets list, its funnel look M02's part_looks.
    if (url === `${api}/component-presets`) return Promise.resolve(init?.method === "POST"
      ? Response.json({ item: JSON.parse(String(init.body)), items: [] }, { status: 201 })
      : Response.json({ items: [{ name: "Soft pop-up", component_type: "part-popup", overrides: {}, props_subset: {}, look: { button_look: "soft" } },
        { name: "Wide grid", component_type: "GridContainer", overrides: { gridGap: "lg" }, props_subset: {} }] }));
    if (url.startsWith(`${api}/dyn/r6-m02/part-looks?`)) {
      const looks = init?.method === "PUT" ? { "part-popup": JSON.parse(String(init.body)).look } : {};
      return Promise.resolve(Response.json({ funnels: [{ quote_id: 17, quote_public_id: "lgq_x", name: "Walk-fit", looks }] }));
    }
    if (url === `${api}/dyn/r6-m02/popup-press?quote=17`) {
      if (lost) return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(Response.json({ funnels: [{ quote_id: 17, quote_public_id: "lgq_x", name: "Walk-fit", looks: {} }] }));
    }
    // FULL-INT: other merged mechanisms read in the background on the same panel (M08 funnel links).
    if (/^\/api\/admin\/leadgen\/quotes\/\d+/.test(url)) return Promise.resolve(Response.json({ funnels: [] }));
    throw new Error("Unexpected request " + url);
  });
  const location = { search: "?inspector=2", href: "", reload: vi.fn() };
  const providers = new Map<string, { read(): unknown; write: ReturnType<typeof vi.fn> }>();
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
    "  selectComponent('q_bound_headline');",
    "  return { api: window.__LG_INSPECTOR__ }; }());",
  ].join("\n"), { document, window: { location, confirm: () => true }, URLSearchParams, fetch,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
    observe(inspector: { records(name: string, provider: { read(): unknown; write(): void }): void }) {
      const register = inspector.records;
      inspector.records = (name, provider) => {
        providers.set(name, { ...provider, write: vi.spyOn(provider, "write") });
        register(name, provider);
      };
    },
  });
  // ui-section-studio.ts:5164 inspectorApi.studio (state / select / duplicate): its real state() reads Studio inputs
  // outside this harness's slices, so the same API shape serves the saved row here.
  const real = ui.api.studio;
  ui.api.studio = { ...real, select: vi.fn(), duplicate: vi.fn(), state: () => {
    let open: Record<string, unknown> = {};
    try { open = real?.state?.() ?? {}; } catch { open = {}; }
    return { ...open, public_id: row.public_id, content: open.content ?? JSON.parse(row.content_json) };
  } };
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
  const save = document.getElementById("lg-section-save")!;
  async function openPopup() {
    await vi.waitFor(() => expect(providers.get("section")!.read()).toBeTruthy(), wait);
    const section = providers.get("section")!.read() as Record<string, unknown>;
    expect(section.display_mode).toBe("popup");
    // outline.ts openView(...) = populate + a Back button (mini-dom has no insertBefore); populate is the same panel.
    ui.api.populate("part-popup", section, { owner: "section" });
  }
  async function saved() {
    save.click();
    await vi.waitFor(() => expect(location.href).toContain("/edit"), wait);
  }
  return { api: ui.api, document, field, writes, put, save, openPopup, saved, providers, rules: () => rules, fetch };
}

const control = (name: string) => "part-popup/" + name;
const wait = { timeout: 60_000, interval: 50 };
const chip = (field: { querySelectorAll(s: string): { getAttribute(n: string): string | null; click(): void }[] }, label: string) =>
  [...field.querySelectorAll("[data-insp-option]"), ...field.querySelectorAll("[data-r6p09-option]")].find(button =>
    (button.getAttribute("data-insp-option") ?? button.getAttribute("data-r6p09-option")) === label)!;

let untouchedBody: Record<string, unknown>;

it("open + Save with no edit: one ordinary section PATCH, no pop-up_part, no rules PUT", async () => {
  const ui = studio(17);
  await ui.openPopup();
  await vi.waitFor(() => expect(ui.field(control("style/shape")).textContent).toContain("Card over dimmed page"), wait);
  expect(ui.api.collectOwners()).toEqual([]);
  await ui.saved();
  expect(ui.writes()).toHaveLength(1);
  untouchedBody = JSON.parse(String(ui.writes()[0]![1]!.body));
  expect(JSON.stringify(untouchedBody)).not.toContain("popup_part");
  expect(ui.put).not.toHaveBeenCalled();
  expect(ui.rules()).toBe(storedRules);
});

it("shows the stored values: the question headline, the NO / YES answers, side-by-side buttons and the rule", async () => {
  const ui = studio(17);
  await ui.openPopup();
  expect(ui.field(control("content/question")).querySelector("[data-insp-input]")!.value).toBe(row.headline_text);
  const answers = ui.field(control("content/answers")).querySelectorAll("[data-r6p09-answer]").map(b => b.textContent);
  expect(answers).toEqual(["NO", "YES"]);
  const draft = structuredClone(ui.providers.get("section")!.read());
  expect(ui.field(control("content/save-the-answer-as")).querySelector("[data-r6p09-save-as]")!.textContent).toBeTruthy();
  const events = ui.field(control("action/events-it-sends")).querySelectorAll("[data-r6p09-event]");
  expect(events.map(item => item.getAttribute("data-r6p09-event"))).toEqual(["popup_shown","popup_answered","popup_closed"]);
  await vi.waitFor(() => expect(ui.field(control("action/pauses-while-open")).querySelector("[data-r6p09-pauses]")?.textContent).toBe("Nothing on its screen"), wait);
  const add = ui.document.getElementById("lg-add-parts-tab")!;
  const opened = vi.fn();
  add.addEventListener("click", opened);
  ui.field(control("content/other-parts-in-the-pop-up")).querySelector("button")!.click();
  expect(opened).toHaveBeenCalled();
  expect(ui.providers.get("section")!.read()).toEqual(draft);
  expect(ui.api.collectOwners()).toEqual([]);
  expect(ui.writes()).toEqual([]);
  expect(chip(ui.field(control("style/buttons-in-the-pop-up")), "Side by side").getAttribute("aria-pressed")).toBe("true");
  expect(chip(ui.field(control("style/button-look")), "Filled").getAttribute("aria-pressed")).toBe("true");
  await vi.waitFor(() => expect(chip(ui.field(control("action/how-often")), "Once per screen visit").getAttribute("aria-pressed")).toBe("true"), wait);
  expect(ui.field(control("action/opens-when")).querySelector("select")!.value).toBe("time_on_screen");
  expect(ui.field(control("content/advanced/part-id")).querySelector("[data-insp-input]")!.value).toBe(row.public_id);
});

it("Button look › Outline writes only dyn.popup_part.button_look", async () => {
  const ui = studio(17);
  await ui.openPopup();
  chip(ui.field(control("style/button-look")), "Outline").click();
  expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["dyn.popup_part.button_look"] }]);
  await ui.saved();
  const body = JSON.parse(String(ui.writes()[0]![1]!.body));
  const { dyn, display_mode: mode, ...rest } = body;
  expect(dyn).toEqual({ popup_part: { button_look: "outline" } });
  expect([undefined, "popup"]).toContain(mode);
  const { dyn: untouchedDyn, display_mode: _mode, ...untouchedRest } = untouchedBody;
  expect(untouchedDyn ?? null).toBeNull();
  expect(rest).toEqual(untouchedRest);
  expect(ui.put).not.toHaveBeenCalled();
});

it("Name in reports writes only dyn.popup_part.name", async () => {
  const ui = studio(17);
  await ui.openPopup();
  const input = ui.field(control("action/name-in-reports")).querySelector("[data-insp-input]")!;
  input.value = "Loader question 1";
  input.fire("input");
  expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["dyn.popup_part.name"] }]);
});

it("Fine-tune › → 4 px twice writes only dyn.popup_part.nudge", async () => {
  const ui = studio(17);
  await ui.openPopup();
  const right = ui.field(control("style/more-placement/fine-tune-position-up-to-48-px-each-way"))
    .querySelectorAll("[data-r6p09-step]").find(b => b.textContent === "→ 4 px")!;
  right.click();
  right.click();
  const owners = ui.api.collectOwners();
  expect(owners).toMatchObject([{ owner: "section" }]);
  expect(owners[0].record.dyn.popup_part).toEqual({ nudge: { x: 8 } });
});

it("Shape › Sheet from bottom PUTs the pop-up rules with only this rule's shape changed", async () => {
  const ui = studio(17);
  await ui.openPopup();
  await vi.waitFor(() => expect(chip(ui.field(control("style/shape")), "Sheet from bottom")).toBeTruthy(), wait);
  chip(ui.field(control("style/shape")), "Sheet from bottom").click();
  await ui.saved();
  await vi.waitFor(() => expect(ui.put).toHaveBeenCalledTimes(1), wait);
  const expected = JSON.parse(storedRules);
  const at = expected.rules.findIndex((rule: { popup: string }) => rule.popup === row.public_id);
  expected.rules[at].shape = "sheet";
  expect(ui.rules()).toBe(JSON.stringify(expected));
  expect(JSON.stringify(JSON.parse(String(ui.writes()[0]![1]!.body)))).not.toContain("popup_part");
});

it("Sections-list path (no quote_id): finds the rule through the funnels that use the section (C-9)", async () => {
  const ui = studio(null);
  await ui.openPopup();
  await vi.waitFor(() => expect(chip(ui.field(control("action/how-often")), "Once per screen visit").getAttribute("aria-pressed")).toBe("true"), wait);
  expect(ui.field(control("action/opens-when")).textContent).not.toContain("Not available");
});

it("FULL-FD: Look for the whole funnel stores this pop-up's look in part_looks (M02) and shows its row", async () => {
  const ui = studio(17);
  await ui.openPopup();
  chip(ui.field(control("style/button-look")), "Outline").click();
  const look = ui.field(control("style/look-for-the-whole-funnel"));
  expect(look.hidden).toBe(false);
  await vi.waitFor(() => expect(look.textContent).toContain("Parts with their own look keep it."), wait);
  look.querySelectorAll("button").find(b => b.textContent === "Use for whole funnel")!.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true), wait);
  const put = ui.fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(put.map(([url]) => url)).toEqual(["/api/admin/leadgen/dyn/r6-m02/part-looks?quote=17"]);
  expect(JSON.parse(String(put[0]![1]!.body))).toEqual({ entry: "part-popup", look: { "dyn.popup_part.button_look": "outline" } });
  // The funnel look is never stored on the pop-up section.
  expect(JSON.stringify(ui.api.collectOwners())).not.toContain("funnel_look");
});

// U346: the Panel colour stands in the pop-up's rule, not on the pop-up, so the press said "Set this pop-up's look first".
it("U346: the press takes the panel colour along, unsaved too, in one request with the rest, and says what stays", async () => {
  for (const more of [false, true]) {
    const ui = studio(17);
    await ui.openPopup();
    await vi.waitFor(() => expect(ui.field(control("style/panel-colour")).querySelector("select")).toBeTruthy(), wait);
    const select = ui.field(control("style/panel-colour")).querySelector("select")!;
    select.value = "button_primary_bg";
    select.fire("change");
    if (more) {
      chip(ui.field(control("style/button-look")), "Outline").click();
      chip(ui.field(control("style/shape")), "Sheet from bottom").click();
    }
    const look = ui.field(control("style/look-for-the-whole-funnel"));
    await vi.waitFor(() => expect(look.textContent).toContain("Parts with their own look keep it."), wait);
    look.querySelectorAll("button").find(b => b.textContent === "Use for whole funnel")!.click();
    await vi.waitFor(() => expect(look.textContent).toContain("Saved as the funnel default"), wait);
    const sent = ui.fetch.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PUT");
    expect(sent.map(([url, init]) => [url, JSON.parse(String(init!.body))])).toEqual([["/api/admin/leadgen/dyn/r6-m02/popup-press?quote=17",
      { colour: "button_primary_bg", look: more ? { "dyn.popup_part.button_look": "outline" } : {} }]]);
    if (more) expect(look.textContent).toContain("The shape stays on this pop-up only.");
  }
});

it("U346: an answer that never comes is said as that, in both directions", async () => {
  for (const button of ["Use for whole funnel", "Take the colour back"]) {
    const ui = studio(17, true);
    await ui.openPopup();
    await vi.waitFor(() => expect(ui.field(control("style/panel-colour")).querySelector("select")).toBeTruthy(), wait);
    const select = ui.field(control("style/panel-colour")).querySelector("select")!;
    select.value = "button_primary_bg";
    select.fire("change");
    const look = ui.field(control("style/look-for-the-whole-funnel"));
    await vi.waitFor(() => expect(look.textContent).toContain("Parts with their own look keep it."), wait);
    look.querySelectorAll("button").find(b => b.textContent === button)!.click();
    await vi.waitFor(() => expect(look.textContent).toContain("No answer came, so it may be saved or not."), wait);
  }
});

it("U346: Take the colour back says first that it is for every funnel, and sends no look", async () => {
  const ui = studio(17);
  await ui.openPopup();
  const look = ui.field(control("style/look-for-the-whole-funnel"));
  await vi.waitFor(() => expect(look.textContent).toContain("Parts with their own look keep it."), wait);
  look.querySelectorAll("button").find(b => b.textContent === "Take the colour back")!.click();
  await vi.waitFor(() => expect(look.textContent).toContain("Taken back in all funnels of Walk-fit."), wait);
  const sent = ui.fetch.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(sent.map(([url, init]) => [url, JSON.parse(String(init!.body))])).toEqual([["/api/admin/leadgen/dyn/r6-m02/popup-press?quote=17", { look: {}, colour: null }]]);
});

it("FULL-FD: Saved looks use the component-presets list (M01): Save posts the look, Apply lists only pop-up looks", async () => {
  const ui = studio(17);
  await ui.openPopup();
  chip(ui.field(control("style/button-look")), "Outline").click();
  const saved = ui.field(control("content/advanced/saved-looks"));
  saved.querySelectorAll("button").find(b => b.textContent === "Save this look")!.click();
  const name = saved.querySelector("input")!;
  name.value = "Outline pop-up";
  saved.querySelectorAll("button").find(b => b.textContent === "Save look")!.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true), wait);
  const post = ui.fetch.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(post[0]).toBe("/api/admin/leadgen/component-presets");
  expect(JSON.parse(String(post[1]!.body))).toEqual({ name: "Outline pop-up", component_type: "part-popup", look: { button_look: "outline" } });
  saved.querySelectorAll("button").find(b => b.textContent === "Apply a saved look")!.click();
  await vi.waitFor(() => expect(saved.querySelector("select")).toBeTruthy(), wait);
  expect(saved.querySelector("select")!.querySelectorAll("option").map(o => o.textContent)).toEqual(["Soft pop-up"]);
  saved.querySelectorAll("button").find(b => b.textContent === "Apply")!.click();
  const owners = ui.api.collectOwners();
  expect(owners[0].record.dyn.popup_part).toEqual({ button_look: "soft" });
});
