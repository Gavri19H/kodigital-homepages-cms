import { studioPatchReply } from "./helpers/studio-patch-reply";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDynInspectorGroup } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import type { InspectorContext } from "../src/admin/leadgen/inspector/types";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, STUDIO_INSPECTOR_ENTRIES, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const view: StudioSectionView = {
  public_id: "section_hook", section_name: "Hook", status: "active", activity: "Insurance", vertical: "Car",
  headline_text: "Question", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
  content: { components: [{ type: "Stack", question_id: "parent", children: [{ type: "TextBlock", question_id: "child" }] }] },
};
const inspector: InspectorContext = { sectionPublicId: view.public_id, quoteId: 17, live: true };
const modules = [outline, addPart, libraryBox, preview, play];
const originals = modules.map(mod => ({ ...mod }));
const engineScript = "window.__LG_INSPECTOR__ = testEngine;";

function page(ctx?: InspectorContext) {
  const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
  const html = renderSectionStudio(view, summary, "", false, 0, false, [], ctx);
  return { html, script: SECTION_STUDIO_SCRIPT };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  vi.spyOn(engine, "inspectorClientScript").mockReturnValue(engineScript);
  for (const mod of modules) {
    mod.html = (ctx: InspectorContext) => `<span>${mod.key}/${ctx.quoteId}</span>`;
    mod.css = `.${mod.key}{display:block}`;
    mod.script = `window.__LG_INSPECTOR__.module('${mod.key}', { mount: mounts['${mod.key}'] });`;
  }
});
afterEach(() => {
  modules.forEach((mod, i) => Object.assign(mod, originals[i]));
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
});

it.each([false, true])("keeps V2 out of both flag-off outputs across requests (dynamic groups %s)", dynamic => {
  if (dynamic) registerDynInspectorGroup({
    lane: "f", key: "hook", title: "Hook", tab: "content", target: { kind: "section" }, html: () => "", script: "",
  });
  const off = page();
  expect(off.html + off.script).not.toMatch(/data-insp-|__LG_INSPECTOR__|data-studio-module/);
  expect(engine.inspectorClientScript).not.toHaveBeenCalled();
  const on = page(inspector);
  expect(on.html).toContain("data-insp-root");
  expect(on.script).toContain(engineScript);
  if (dynamic) {
    expect(on.script).toContain("window.__LG_STUDIO_DYN__ =");
    expect(on.script.indexOf("window.__LG_STUDIO_DYN__ =")).toBeLessThan(on.script.indexOf(engineScript));
  }
  expect(page()).toEqual(off);
});

it("places the form sources, inspector and modules in a single workspace", () => {
  const render = vi.spyOn(engine, "renderInspectorV2").mockReturnValue('<div data-insp-root>Settings</div>');
  const doc = miniDocument(page(inspector).html);
  // INT-M18 ruling: one entries list = R1-order's part panels + section-settings, united with R1-scr's screen
  // entries (screen-settings, section-settings, existing-funnels); R1-scr's screen switcher lives beside the outline.
  expect(render).toHaveBeenCalledWith(inspector, { entries: STUDIO_INSPECTOR_ENTRIES });
  const cell = doc.querySelector(".studio-cell-inspector")!;
  const legacy = cell.querySelector("[data-insp-legacy]"), root = cell.querySelector("[data-insp-root]");
  const nav = doc.querySelector(".studio-cell-library [data-insp-screens]");
  expect(nav!.hasAttribute("data-insp-screens")).toBe(true); // INT-M18 ruling: int/scr switcher kept
  expect(legacy!.hidden && legacy!.hasAttribute("data-insp-legacy")).toBe(true);
  expect(legacy!.querySelector("#lg-studio-inspector")).toBeTruthy();
  expect(root!.textContent).toBe("Settings");
  expect(doc.querySelectorAll("[data-insp-root]")).toEqual([root]);
  const top = doc.querySelector(".studio-root")!.children;
  expect(top[0]!.hasAttribute("data-studio-topbar")).toBe(true);
  expect(top[0]!.querySelectorAll("[data-studio-module]").map(el => el.getAttribute("data-studio-module"))).toEqual(["preview"]);
  expect(doc.querySelector('.builder-desk [data-studio-module="play"]')).toBeTruthy();
  expect(doc.querySelector(".studio-cell-library")!.querySelectorAll("[data-studio-module]").map(el => el.getAttribute("data-studio-module")))
    .toEqual(["outline", "copy-look", "add-part", "library-box"]);
  expect(doc.querySelectorAll("[data-studio-module]")).toHaveLength(7);
  for (const mod of modules) {
    const root = doc.querySelector(`[data-studio-module="${mod.key}"]`)!;
    // P07 WI-03: the play module's tools stand on the developer page, so the Studio keeps its place and draws nothing in it.
    if (mod.key === "play") { expect([root.getAttribute("data-studio-module-region"), root.textContent, root.children.length]).toEqual([mod.region, "", 0]); continue; }
    expect([root.getAttribute("data-studio-module-region"), root.textContent]).toEqual([mod.region, `${mod.key}/17`]);
  }
  expect(doc.querySelectorAll("style[data-studio-modules]").map(el => el.textContent.match(/^(.*?)\n\[data-studio-module="different-here"\].*?\n\[data-studio-module="copy-look"\]/s)?.[1])).toEqual([modules.map(mod => mod.css).join("\n")]);
  expect(doc.querySelectorAll(".studio-cell-canvas")).toHaveLength(1);
  expect(doc.querySelector(".studio-cell-canvas [data-studio-canvas]")).toBeTruthy();
});

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return script.slice(from, to);
}
function islandFunction(script: string, name: string) {
  const start = "  function " + name + "(";
  const first = between(script, start, "\n");
  return first.endsWith("}") ? first : between(script, start, "\n  }") + "\n  }";
}

// Execute the actual registration, model functions, Save click and end of boot.
// The canvas painters, module implementations and HTTP response are stand-ins.
function island() {
  const { html, script } = page(inspector);
  const answer_maps = [{ question_id: "child" }];
  const blob = JSON.stringify({ public_id: view.public_id, revision: "rev-opened", content: view.content, answer_maps });
  const document = miniDocument(html + `<p id="lg-section-error" hidden></p><div data-studio-save-problems hidden></div><script id="lg-section-data" type="application/json">${blob}</script>`);
  Object.assign(document, { activeElement: document.body });
  const mounts = Object.fromEntries(modules.map(mod => [mod.key, vi.fn()]));
  const testEngine = { select: vi.fn(), collect: vi.fn(record => ({ record, changed: false })) };
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(), runPreview = vi.fn();
  const deleteSelectedWithUndo = vi.fn(), computeIssues = vi.fn(() => ["issue"]);
  const functions = ["renderSaveProblems", "componentByProblemPath", "saveProblemFocusHandler", "clearChildren",
    "cloneJson", "visibleRows", "nodeRowId", "clearNodeRow", "cleanupLayout", "selectedNode", "findRef", "findRefIn", "selectComponent", "markDirty", "afterModelChange",
    "addComponentAt", "insertRelative", "collectSection", "trimStr", "renderDirtyIndicator", "refusedLine"];
  const paint = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping",
    "renderScopeHeader", "updateCanvasToolbar", "historyPush", "clearRefusal", "renderIssues", "renderMapsBanner",
    "renderMapsJobRiskBanner", "renderBoundChips", "updatePaletteBindItems", "renderBindBanner", "renderOverrideDecorations",
    "scheduleCanvasRender", "renderZeroOffersWarning", "historyReset", "loadOffers"];
  let nextId = 0;
  const location = {};
  const controls = runInNewContext(`(function () {
    ${between(script, "  var dataEl =", "  var componentSeeds =")}
    ${between(script, "  var inlineEditing =", "\n")}
    ${functions.map(name => islandFunction(script, name)).join("\n")}
    ${between(script, "  var SAVE_FIELD_CONTROL_IDS =", "  function routeSaveFieldErrors(")}
    ${between(script, "  var saveBtn =", "  var archiveBtn =")}
    ${script.slice(script.lastIndexOf("  runPreview();"), script.lastIndexOf("}());"))}
    return { api: window.__LG_INSPECTOR__, markDirty: markDirty, collectSection: collectSection };
  }())`, {
    document, window: { location, addEventListener() {} }, reopenQuery: () => "", mounts, testEngine, fetch, runPreview, computeIssues, deleteSelectedWithUndo,
    ...Object.fromEntries(paint.map(name => [name, vi.fn()])), selectedQuestionId: null, pendingInsert: null,
    confirmSaveMigrationLoss: () => true, isContainerType: (type: string) => type === "Stack", typeMeta: () => ({}),
    MAX_DEPTH: 4, bindForType: () => null, makeNode: (type: string) => ({ type, question_id: "new_" + ++nextId }),
  });
  return { ...controls, studio: controls.api.studio, document, mounts, testEngine, fetch, runPreview, deleteSelectedWithUndo, answer_maps, location };
}

it("keeps a stored dead pop-up warning until the link is fixed", async () => {
  const ui = island();
  const warning = { severity: "warning", scope: "component", path: "components[0].props.dyn.button_action.popup",
    message: "A button opens a deleted pop-up. Choose another." };
  ui.fetch.mockImplementationOnce(async (_: unknown, init: RequestInit) => studioPatchReply(view.public_id!, init, [warning]))
    .mockImplementationOnce(async (_: unknown, init: RequestInit) => studioPatchReply(view.public_id!, init));
  const save = ui.document.getElementById("lg-section-save")!;
  const box = ui.document.querySelector("[data-studio-save-problems]")!;
  save.click();
  await vi.waitFor(() => expect(box.textContent).toContain(warning.message));
  expect(ui.location).not.toHaveProperty("href");
  save.click();
  await vi.waitFor(() => expect(box.hidden).toBe(true));
});

it("marks the refused headline on replay of an unanswered Save", async () => {
  const ui = island(), refused = vi.fn();
  ui.studio.on("save-refused", refused);
  const title = ui.document.getElementById("lg-section-headline")!;
  title.value = "";
  ui.fetch.mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(Response.json({}, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ fields: { headline_text: "Required" } }, { status: 422 }));
  const save = ui.document.getElementById("lg-section-save")!;
  save.click();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  save.click();
  await vi.waitFor(() => expect(refused).toHaveBeenCalledWith({ status: 422, fields: { headline_text: "Check this part." } }));
  expect(title.className).toContain("studio-control-invalid");
});

it("shows the save warning and stays open without exposing private diagnostics", async () => {
  const ui = island();
  const warning = { severity: "warning", scope: "component", path: "components[2]", message: "This Section has more than one Continue button — only the first one is shown. Remove the extra ones." };
  ui.fetch.mockImplementationOnce(async (_: unknown, init: RequestInit) => studioPatchReply(view.public_id!, init, [
    warning, { ...warning, path: "content.components[0].props.text", message: "ServerPrivateProblem".padEnd(200, "p") },
  ]));
  ui.document.getElementById("lg-section-save")!.click();
  const box = ui.document.querySelector("[data-studio-save-problems]")!;
  await vi.waitFor(() => expect(box.textContent).toContain(warning.message));
  expect(box.hidden).toBe(false);
  expect(box.textContent).not.toContain("ServerPrivate");
  expect(ui.location).not.toHaveProperty("href");
});

it("mounts once after boot and uses the Studio insertion, removal and issue functions", () => {
  const ui = island(), studio = ui.studio;
  for (const mod of modules) {
    const mount = ui.mounts[mod.key]!;
    ui.api.module(mod.key, { mount });
    expect(mount).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledWith(ui.document.querySelector(`[data-studio-module="${mod.key}"]`), studio);
    expect(mount.mock.invocationCallOrder[0]!).toBeGreaterThan(ui.runPreview.mock.invocationCallOrder[0]!);
  }
  expect(studio.state()).toEqual({ content: view.content, public_id: view.public_id, answer_maps: ui.answer_maps });
  const before = studio.insert("TextBlock", { where: "before", ref: "child" });
  const after = studio.insert("TextBlock", { where: "after", ref: "child" });
  const inside = studio.insert("Stack", { where: "inside", ref: "parent" }, ["TextBlock"], { padding: "small" });
  const end = studio.insert("TextBlock", { where: "end", ref: null });
  const [parent, last] = studio.state().content.components;
  expect(parent.children).toEqual([before, view.content.components[0]!.children![0], after, inside]);
  expect(inside).toMatchObject({ children: [{ type: "TextBlock" }], props: { padding: "small" } });
  expect(last).toBe(end);
  studio.remove("child");
  expect(ui.deleteSelectedWithUndo).toHaveBeenCalledWith("child");
  expect(studio.issues()).toEqual(["issue"]);
});

it("publishes the selected qid and one change per dirty or model notification", () => {
  const ui = island(), select = vi.fn(), change = vi.fn();
  ui.studio.on("select", select);
  ui.studio.on("change", change);
  ui.studio.select("child");
  expect(select).toHaveBeenCalledWith({ qid: "child" });
  expect(ui.testEngine.select).toHaveBeenCalledWith(ui.studio.selected());
  ui.studio.select(null);
  expect(select).toHaveBeenLastCalledWith({ qid: null });
  ui.markDirty();
  ui.studio.afterModelChange();
  expect(change).toHaveBeenCalledTimes(2);
});

it("writes back only a changed inspector record at the selected nested position", () => {
  const ui = island();
  ui.studio.select("child");
  const child = ui.studio.selected(), record = { ...child, props: { text: "Edited" } };
  ui.testEngine.collect.mockReturnValue({ record, changed: false });
  expect(JSON.parse(ui.collectSection().content_json)).toEqual(view.content);
  expect(ui.studio.selected()).toBe(child);
  ui.testEngine.collect.mockReturnValue({ record, changed: true });
  const body = ui.collectSection();
  expect(ui.testEngine.collect).toHaveBeenCalledWith(child);
  expect(ui.studio.selected()).toBe(record);
  expect(JSON.parse(body.content_json).components[0].children).toEqual([record]);
  expect(body).toMatchObject({ answer_maps: ui.answer_maps, selected_offers: [] });
});

it("carries HTTP status and field errors through the refused Save and publishes the successful retry", async () => {
  const ui = island(), refused = vi.fn(), saved = vi.fn();
  ui.studio.on("save-refused", refused);
  ui.studio.on("saved", saved);
  const fields = { headline_text: "Required" }, error = "Invalid section";
  ui.fetch.mockResolvedValueOnce(Response.json({ error, fields }, { status: 422 }))
    .mockImplementationOnce(async (_: string, init: RequestInit) => studioPatchReply(view.public_id!, init));
  const save = ui.document.getElementById("lg-section-save")!;
  save.click();
  await vi.waitFor(() => expect(refused).toHaveBeenCalledWith({ status: 422, fields: { headline_text: "Check this part." } }));
  expect(ui.document.getElementById("lg-section-headline")!.className).toContain("studio-control-invalid");
  expect(ui.document.getElementById("lg-section-error")!.textContent).toBe("Not saved. Check the marked part.");
  expect(saved).not.toHaveBeenCalled();
  save.click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  const retry = ui.fetch.mock.calls[1]![1];
  expect(retry.headers["If-Match"]).toBe("rev-opened");
  const body = { ...JSON.parse(retry.body), public_id: view.public_id, content_json: view.content, answer_maps: ui.answer_maps };
  expect(saved).toHaveBeenCalledWith({ body, sectionId: view.public_id, revision: '"saved"' });
  expect(refused).toHaveBeenCalledTimes(1);
});
