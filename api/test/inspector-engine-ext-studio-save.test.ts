import { studioPatchReply } from "./helpers/studio-patch-reply";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionAnswerMapRow } from "../src/admin/leadgen/db-types";
import { showAsGroup } from "../src/admin/leadgen/dynamic/l7/show-as";
import { registerDynInspectorGroup } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSection } from "../src/leadgen/sections";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, page } from "./helpers/x06-a2-sqlite";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const emailId = "q_msygrr88_5u7q"; // section 43, components[2].children[1]
const emailLabel = "part-email/content/question-label";
const sectionControl = "part-email/content/help-line-under-the-box";
const themeControl = "part-email/content/if-the-answer-is-wrong-say";
const widgetControl = "part-email/content/emails-that-are-never-accepted";
type Row = Omit<StudioSectionView, "content" | "address_validation_enabled"> & {
  id: number; public_id: string; content_json: string; address_validation_enabled: number; design_overrides_json: string | null;
};
type Funnel = { id: number; public_id: string; quote_id: number; theme_json: string };
function rows<T>(file: string): T[] { return JSON.parse(readFileSync(new URL(file, copy), "utf8")); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}
function scalar(owner: ScalarBinding["owner"], path: string, seed?: "drawn"): ScalarBinding {
  return { kind: "scalar", owner, key: "existing:" + path, path, absentOption: "", seed };
}
const realClient = engine.inspectorClientScript;
afterEach(() => { vi.restoreAllMocks(); __resetDynamicRegistryForTests(); });

it("matches the complete flag-off Studio golden", async () => {
  const db = createDb();
  try {
    const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url), "utf8");
    expect(await page(db, "/admin/leadgen/sections/new?inspector=1") === golden).toBe(true);
  } finally { db.close(); }
});

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}

function studio({ v2 = true, oldParts = false, sectionGroup = true } = {}) {
  const row = rows<Row>("sections.json").find(item => item.id === 43)!;
  const content: StudioSectionView["content"] = JSON.parse(row.content_json);
  const answerMaps = rows<LeadgenSectionAnswerMapRow>("section_answer_maps.json")
    .filter(map => map.section_id === row.id).map(({ output_value_map_json, transform_json, ...map }) => ({
      ...map, output_value_map: output_value_map_json && JSON.parse(output_value_map_json),
      value_transform: transform_json && JSON.parse(transform_json), required_for_offer: !!map.required_for_offer,
    }));
  const selectedOffers = rows<{ section_id: number; selected: number; offer_id: number }>("section_available_offers.json")
    .filter(offer => offer.section_id === row.id && offer.selected).map(offer => offer.offer_id);
  const funnel = rows<Funnel>("funnels.json").find(item => item.id === 12)!;
  const theme = JSON.parse(funnel.theme_json);
  if (oldParts) {
    const children = content.components[2]!.children!;
    children[2]!.props!.helper_text = "Stored helper";
    children.push({ type: "DisclosureLink", question_id: "old_disclosure", props: { html: "Stored disclosure" } },
      { type: "LogoStrip", question_id: "old_logos", props: { logos: ["one", "two"] } });
  }
  const view = { ...row, content, address_validation_enabled: !!row.address_validation_enabled };
  const blob = { public_id: row.public_id, content, answer_maps: answerMaps, selected_offers: selectedOffers,
    continue_mode: row.continue_mode, address_validation_enabled: view.address_validation_enabled, offer_values: [],
    design_overrides: row.design_overrides_json && JSON.parse(row.design_overrides_json) };
  registerDynamicLanes([]);
  if (sectionGroup) registerDynInspectorGroup(showAsGroup);
  const typeMap = { EmailInputQuestion: "part-email", PhoneInputQuestion: "part-phone", NameFieldsGroup: "part-name",
    Stack: "part-group", TextBlock: "part-text" };
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([typeMap]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: Object.values(typeMap), pending: [], bindings: {
    [emailLabel]: scalar("part", "props.label", "drawn"),
    [sectionControl]: scalar("section", "display_mode"),
    [themeControl]: scalar("funnel-theme", "button_defaults.fill"),
    [widgetControl]: { kind: "widget", widget: "test-email-list", covers: [widgetControl], owns: ["props.blocked"] },
    "part-email/content/placeholder": scalar("part", "props.placeholder", "drawn"),
    "part-phone/content/placeholder": scalar("part", "props.placeholder", "drawn"),
    "part-name/content/first-name/placeholder": scalar("part", "props.firstPlaceholder", "drawn"),
    "part-group/style/space-between-parts": { ...scalar("part", "props.gap", "drawn"), valueMap: [{ option: "Small", stored: "s" }] },
    "part-text/content/text": scalar("part", "props.text", "drawn"),
  } }]);
  // Observe registrations and seed calls BEFORE the island loads/selects its first part.
  vi.spyOn(engine, "inspectorClientScript").mockImplementation(() => realClient() + "\n  observe(window.__LG_INSPECTOR__);");
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_missing_total: 0, required_mapped_total: 0 }, "", false, answerMaps.length, false, [],
  v2 ? { live: true, sectionPublicId: row.public_id, quoteId: funnel.quote_id } : undefined);
  const document = miniDocument(html + '<p id="lg-section-error" hidden></p><script id="lg-section-data" type="application/json">'
    + JSON.stringify(blob).replace(/</g, "\\u003c") + "</script>");
  const sectionUrl = "/api/admin/leadgen/sections/" + row.public_id;
  const funnelUrl = "/api/admin/leadgen/funnels/" + funnel.public_id;
  const sectionLoad = deferred<Response>();
  const patch = vi.fn(async (init: RequestInit) => studioPatchReply(row.public_id, init));
  const put = vi.fn<(record: object) => Promise<Response>>().mockImplementation(async record => Response.json({ theme: record }));
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    if (url === sectionUrl) return init?.method === "PATCH" ? patch(init) : sectionLoad.promise;
    if (url === funnelUrl) return Promise.resolve(Response.json(funnel));
    if (url === funnelUrl + "/theme") return init?.method === "PUT"
      ? put(JSON.parse(String(init.body)).theme_json) : Promise.resolve(Response.json({ theme }));
    throw new Error("Unexpected request " + url);
  });
  const location = { search: "?inspector=2&funnel=" + funnel.public_id, href: "", reload: vi.fn() };
  const confirm = vi.fn(() => true), widgetCollect = vi.fn();
  const providers = new Map<string, { label: string; read(): object | null; write: ReturnType<typeof vi.fn> }>();
  let seed = vi.fn();
  const painters = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping", "renderScopeHeader",
    "updateCanvasToolbar", "deleteSelectedWithUndo", "computeIssues", "afterModelChange", "renderSaveProblems",
    "renderZeroOffersWarning", "historyReset", "loadOffers", "routeSaveFieldErrors", "showRefusal"];
  const script = SECTION_STUDIO_SCRIPT;
  const ui = runInNewContext([
    "(function () {",
    between(script, "  var dataEl =", "  function segStyle("),
    between(script, "  function cloneJson(", "  // --- FIX 4b:"),
    between(script, "  function bindForType(", "  function internalFieldsOf("),
    between(script, "  function slugify(", "  function moveNodeTo("),
    between(script, "  function removeNode(", "  function wrapSelection("),
    between(script, "  function nodeRowId(", "  // A node LEAVES its row"),
    between(script, "  function reopenQuery(", "  // Set at boot when the link"),
    between(script, "  function selectComponent(", "  // §6.2/§6.4 per-choice selection:"),
    between(script, "  function showMoveNote(", "  function doMoveToFrame("),
    between(script, "  function addFromLibrary(", "  // --- canvas events:"),
    between(script, "  var LOSSY_LOGOSTRIP_SAVE_CONFIRM =", "  // §8.2 save-time warning"),
    between(script, "  var SAVE_FIELD_CONTROL_IDS =", "  function markSaveFieldControl("),
    between(script, v2 ? "  function refusedLine(" : "  var saveBtn =", "  var archiveBtn ="),
    // The section header starts disabled. Include the editor's own change listeners in this partial mount.
    v2 ? between(script, "  // Save stays off while nothing has changed", "  // --- first paint") : "",
    "  selectComponent('" + emailId + "');",
    "  return { state: state, collect: collectSection, api: window.__LG_INSPECTOR__, move: finishMoveToFrame,",
    "    ready: function () { return typeof dynSectionReady !== 'undefined' && dynSectionReady; } }; }());",
  ].join("\n"), { document, window: { addEventListener() {}, location, confirm }, URLSearchParams, fetch, setTimeout, clearTimeout,
    ...Object.fromEntries(painters.map(name => [name, vi.fn()])),
    observe(api: { records(name: string, provider: { label: string; read(): object | null; write(): void }): void;
      seedNewPart(type: string): object; widget(id: string, impl: object): void }) {
      const register = api.records;
      api.records = (name, provider) => {
        const write = vi.spyOn(provider, "write");
        providers.set(name, { ...provider, write });
        register(name, provider);
      };
      seed = vi.spyOn(api, "seedNewPart");
      api.widget("test-email-list", { collect: widgetCollect });
    },
  });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  function edit(id: string, value: string) { input(id).value = value; input(id).fire("input"); }
  function writes() { return fetch.mock.calls.filter(([, init]) => init?.method === "PATCH" || init?.method === "PUT"); }
  const save = document.getElementById("lg-section-save")!;
  if (v2) {
    expect(ui.api.collect(ui.api.studio.selected())).toEqual({ record: ui.api.studio.selected(), changed: false });
    expect(ui.api.collectOwners()).toEqual([]);
    expect(ui.api.changes()).toEqual([]);
    expect(seed).not.toHaveBeenCalled();
    expect(widgetCollect).not.toHaveBeenCalled();
  }
  return { state: ui.state, api: ui.api, ready: ui.ready, collect: ui.collect, move: ui.move, document, field, input, edit,
    row, answerMaps, selectedOffers, theme, sectionUrl, funnelUrl, seed,
    providers, widgetCollect, save, location, confirm, writes, patch, put, content,
    loaded(columns = {}) { sectionLoad.resolve(Response.json(columns)); },
  };
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("Studio save on the live copy", () => {
  it("accepts every stored section without a client migration in the real save validator", () => {
    const failures = rows<Row>("sections.json").flatMap(row => {
      const result = validateSection({ ...row, subheadline_text: row.subheadline_text || null,
        address_validation_enabled: !!row.address_validation_enabled });
      return result.value ? [] : [{ id: row.id, fields: result.errors }];
    });
    expect(failures).toEqual([]);
  });

  it.each([false, true])("saves the other part and preserves the correct legacy representation (V2 %s)", async v2 => {
    const ui = studio({ v2, oldParts: true });
    ui.loaded();
    const before = JSON.stringify(ui.content.components[2]!.children!.slice(2));
    if (v2) ui.edit(emailLabel, "");
    else delete ui.state.content.components[2].children[1].props.label;
    ui.save.click();
    await vi.waitFor(() => expect(ui.patch).toHaveBeenCalledOnce());
    const saved = JSON.parse(JSON.parse(String(ui.writes()[0]![1]!.body)).content_json).components[2].children;
    expect(saved[1].props).toEqual({}); // The email's loaded props parent survives clearing its only field.
    if (v2) {
      expect(JSON.stringify(saved.slice(2))).toBe(before);
      expect(ui.confirm).not.toHaveBeenCalled();
      expect(ui.seed).not.toHaveBeenCalled();
      expect(ui.widgetCollect).not.toHaveBeenCalled();
    } else {
      expect(saved[2].props.helper).toBe("Stored helper");
      expect(saved[2].props).not.toHaveProperty("helper_text");
      expect(saved[3].props).toEqual({ panelHtml: "Stored disclosure" });
      expect(saved[4]).toMatchObject({ type: "ImageBlock", props: { source: "auto_logo" } });
      expect(ui.confirm).toHaveBeenCalledOnce();
    }
  });

  it("keeps the base flag-on PATCH body byte for byte, including the four answer maps, without a provider write or seed", async () => {
    const ui = studio(), row = ui.row;
    ui.loaded();
    await vi.waitFor(() => expect(ui.ready()).toBe(true));
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    expect(ui.answerMaps.map(map => map.id)).toEqual([383, 384, 385, 386]);
    expect(ui.writes()).toHaveLength(1);
    expect(ui.writes()[0]![1]!.body).toBe(JSON.stringify({
      section_name: row.section_name, activity: row.activity, vertical: row.vertical, headline_text: row.headline_text,
      subheadline_text: row.subheadline_text || null, continue_mode: row.continue_mode, address_validation_enabled: false,
      content_json: row.content_json, answer_maps: ui.answerMaps, selected_offers: ui.selectedOffers, design_overrides: null,
    }));
    for (const provider of ui.providers.values()) expect(provider.write).not.toHaveBeenCalled();
    expect(ui.api.collectOwners()).toEqual([]);
    expect(ui.widgetCollect).not.toHaveBeenCalled();
    expect(ui.seed).not.toHaveBeenCalled();
  });

  it("unlocks the section controls after the detail arrives and sends just the edited column with the section", async () => {
    const ui = studio(), provider = ui.providers.get("section")!;
    expect(provider.read()).toBeNull();
    expect(ui.field(sectionControl).getAttribute("data-insp-unavailable")).toBe("Loading the section settings…");
    ui.loaded({ display_mode: "popup", dyn: { saved: {} } });
    await vi.waitFor(() => expect(ui.input(sectionControl).value).toBe("popup"));
    expect(ui.input(sectionControl).disabled).toBe(false);
    ui.edit(sectionControl, ""); // Reset a stored popup to the ordinary screen.
    expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["display_mode"] }]);
    ui.state.answer_maps[0].fallback_value = "Another Studio control";
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    const body = JSON.parse(String(ui.writes()[0]![1]!.body));
    expect(body).toMatchObject({ display_mode: "screen", dyn: { saved: {} }, content_json: ui.row.content_json });
    expect(body.answer_maps[0].fallback_value).toBe("Another Studio control");
    expect(ui.api.collectOwners()).toEqual([]);
    expect(ui.writes()).toHaveLength(1);
  });

  it("loads section-owned controls without a classic section group and PATCHes only the edited optional column", async () => {
    const ui = studio({ sectionGroup: false });
    expect(ui.field(sectionControl).getAttribute("data-insp-unavailable")).toBe("Loading the section settings…");
    ui.loaded({ display_mode: "popup", continue_timing: { mode: "timer", seconds: 3 } });
    await vi.waitFor(() => expect(ui.input(sectionControl).value).toBe("popup"));
    expect(ui.collect()).not.toHaveProperty("display_mode");
    expect(ui.api.collectOwners()).toEqual([]);
    ui.edit(sectionControl, "");
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    const body = JSON.parse(String(ui.writes()[0]![1]!.body));
    expect(body.display_mode).toBe("screen");
    expect(body).not.toHaveProperty("continue_timing");
    expect(ui.providers.get("section")!.write).toHaveBeenCalledOnce();
  });

  it("keeps a section edit pending through a move-to-frame content-only PATCH", async () => {
    const ui = studio();
    ui.loaded({ display_mode: "popup" });
    await vi.waitFor(() => expect(ui.input(sectionControl).value).toBe("popup"));
    ui.edit(sectionControl, "");
    ui.edit(emailLabel, "Contact email");
    ui.state.content.components.push({ type: "HeaderLogo", question_id: "frame_logo", props: { logoMediaId: "saved_logo" } });
    ui.move("frame_logo", { name: "Funnel layout" }, true);
    const partial = JSON.parse(String(ui.writes()[0]![1]!.body));
    expect(Object.keys(partial)).toEqual(["content_json"]);
    const parts = JSON.parse(partial.content_json).components;
    expect(parts).toHaveLength(ui.content.components.length);
    expect(parts[2].children[1].props).toEqual({ label: "Contact email" });
    expect(ui.state.display_mode).toBe("popup");
    expect(ui.providers.get("section")!.write).not.toHaveBeenCalled();
    expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["display_mode"] }]);
  });

  it("waits for the section PATCH, keeps a failed theme PUT pending, and retries before navigating", async () => {
    const ui = studio(), sectionReply = deferred<Response>(), themeReply = deferred<Response>();
    const status = ui.document.querySelector("[data-insp-save-status]")!;
    ui.loaded();
    await vi.waitFor(() => expect(ui.input(themeControl).value).toBe("fill"));
    ui.edit(themeControl, "");
    ui.patch.mockReturnValueOnce(sectionReply.promise);
    ui.put.mockReturnValueOnce(themeReply.promise);
    ui.save.click();
    expect(ui.writes().map(([, init]) => init!.method)).toEqual(["PATCH"]);
    sectionReply.resolve(studioPatchReply(ui.row.public_id, ui.patch.mock.calls[0]![0]));
    await vi.waitFor(() => expect(ui.put).toHaveBeenCalledOnce());
    expect(ui.location.href).toBe("");
    expect(status.hidden).toBe(true);
    expect(ui.save.disabled).toBe(true);
    expect(ui.put).toHaveBeenCalledWith({ ...ui.theme, button_defaults: {} });
    themeReply.resolve(Response.json({ error: "Version conflict." }, { status: 412 }));
    const error = ui.document.getElementById("lg-section-error")!;
    await vi.waitFor(() => expect(error.textContent).toBe("Changed in another window. Copy your change, reload, then save again."));
    expect(status.hidden).toBe(true);
    expect(error.hidden).toBe(false);
    expect(ui.location.href).toBe("");
    expect(ui.save.disabled).toBe(false);
    expect(ui.api.collectOwners()).toMatchObject([{ owner: "funnel-theme", paths: ["button_defaults.fill"] }]);
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe("Saved.");
    expect(new URL(ui.location.href, "https://studio.test").searchParams.get("funnel")).toBe(ui.funnelUrl.split("/").pop());
    expect(ui.writes().map(([url, init]) => [init!.method, url])).toEqual([
      ["PATCH", ui.sectionUrl], ["PUT", ui.funnelUrl + "/theme"], ["PATCH", ui.sectionUrl], ["PUT", ui.funnelUrl + "/theme"],
    ]);
    expect(ui.api.collectOwners()).toEqual([]);
    expect(ui.seed).not.toHaveBeenCalled();
  });

  it("keeps both edits on a refused PATCH and honors a section revert before the theme retry", async () => {
    const ui = studio();
    ui.loaded({ display_mode: "popup" });
    await vi.waitFor(() => expect(ui.input(sectionControl).value).toBe("popup"));
    await vi.waitFor(() => expect(ui.input(themeControl).value).toBe("fill"));
    ui.edit(sectionControl, "");
    ui.edit(themeControl, "");
    ui.patch.mockResolvedValueOnce(Response.json({ error: "Review this section" }, { status: 422 }));
    ui.save.click();
    const error = ui.document.getElementById("lg-section-error")!;
    await vi.waitFor(() => expect(error.textContent).toBe("Not saved. Try again."));
    expect(ui.document.querySelector("[data-insp-save-status]")!.hidden).toBe(true);
    expect(ui.put).not.toHaveBeenCalled();
    expect(ui.location.href).toBe("");
    expect(ui.api.collectOwners()).toMatchObject([
      { owner: "section", paths: ["display_mode"] }, { owner: "funnel-theme", paths: ["button_defaults.fill"] },
    ]);
    ui.edit(sectionControl, "popup");
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    const writes = ui.writes();
    expect(writes.map(([, init]) => init!.method)).toEqual(["PATCH", "PATCH", "PUT"]);
    expect(writes.slice(0, 2).map(([, init]) => JSON.parse(String(init!.body)).display_mode)).toEqual(["screen", "popup"]);
    expect(ui.api.collectOwners()).toEqual([]);
  });

  it("keeps a newer section edit on screen when the submitted section and theme both succeed", async () => {
    const ui = studio(), themeReply = deferred<Response>();
    ui.loaded({});
    await vi.waitFor(() => expect(ui.input(themeControl).value).toBe("fill"));
    ui.edit(sectionControl, "popup");
    ui.edit(themeControl, "");
    ui.put.mockReturnValueOnce(themeReply.promise);
    ui.save.click();
    await vi.waitFor(() => expect(ui.put).toHaveBeenCalledOnce());
    expect(JSON.parse(String(ui.writes()[0]![1]!.body)).display_mode).toBe("popup");
    ui.edit(sectionControl, "screen");
    themeReply.resolve(Response.json({ theme: { ...ui.theme, button_defaults: {} } }));
    await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
    expect(ui.location.href).toBe("");
    expect(ui.document.querySelector("[data-insp-save-status]")!.hidden).toBe(true);
    expect(ui.api.collectOwners()).toMatchObject([{ owner: "section", paths: ["display_mode"] }]);
    expect(ui.providers.get("funnel-theme")!.write).toHaveBeenCalledOnce();
  });

  it("seeds a new Contact and its children through the library and relative insert, never through duplicate or save", async () => {
    const ui = studio();
    ui.loaded();
    // The Add part menu now owns the Contact tile. Feed its real seed to the
    // same Studio insertion API as the menu (this harness omits module mounts).
    const tile = ui.document.querySelector('[data-part-id="part-contact"]')!;
    const seed = JSON.parse(tile.getAttribute("data-part-seed")!);
    expect(seed.childTypes).toEqual(["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"]);
    const node = ui.api.studio.insert(seed.type, { where: "end" }, seed.childTypes, seed.defaultProps);
    ui.api.studio.select(node.question_id);
    const added = ui.api.studio.selected();
    expect(added.type).toBe("Stack");
    expect(added.props).toMatchObject({ gap: "s" });
    expect(added.children.map((part: { props: object }) => part.props)).toMatchObject([
      { firstPlaceholder: "Anna" }, { placeholder: "name@example.com" }, { placeholder: "(555) 123-4567" },
    ]);
    expect(validateSection({ ...ui.row, content_json: { components: [added] } }).errors).toEqual({});
    expect(ui.seed.mock.calls.flat()).toEqual(["Stack", "NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"]);
    const part = ui.api.studio.insert("EmailInputQuestion", { where: "before", ref: emailId }, undefined, { placeholder: "Tile default" });
    expect(part.props.placeholder).toBe("Tile default");
    const text = ui.api.studio.insert("TextBlock", { where: "end" });
    expect(text.props.text).toBe("New text"); // makeNode's own text wins over the drawn binding.
    ui.seed.mockClear();
    const clone = ui.api.studio.duplicate(emailId);
    expect(clone.props).toEqual({ label: "E-mail" });
    ui.save.click();
    await vi.waitFor(() => expect(ui.location.href).toContain("/edit"));
    expect(ui.seed).not.toHaveBeenCalled();
    expect(ui.widgetCollect).not.toHaveBeenCalled();
  });
});
