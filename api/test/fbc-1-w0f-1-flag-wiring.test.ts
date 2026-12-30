import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CLASSIC_VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { inspectorWidgets, isLazyWidget, lazyWidgetChunk, lazyWidgetChunkFile, lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, inspectorClientScriptLazy } from "../src/admin/leadgen/inspector/engine";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Slow on purpose: these cases need more than the 5 s a run without CI gives (S0, REQUESTS line 2602).
vi.setConfig({ testTimeout: 60_000 });

const sections = "/admin/leadgen/sections";
const publicId = "lgs_01JF100000000000000000000S";
const edit = `${sections}/${publicId}/edit`;
const question = { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "currently_insured", answer_type: "boolean" };
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Coverage', 'quote_funnel', 'life', 'Are you insured?', ?)`)
    .run(publicId, JSON.stringify({ components: [question] }));
});

afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("serves the three Studio panes and the real engine by default on a saved section", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const classic = await page(db, edit + "?inspector=1");
  const classicMarkup = classic.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script\s*>)/gi, "$1$2");
  expect(classicMarkup.includes("data-insp-root")).toBe(false); // contract fn-values-picker, L1-INT3-2
  expect(classicMarkup.includes("data-insp-entry")).toBe(false); // contract fn-values-picker, L1-INT3-2
  expect(classicMarkup.match(/__LG_INSPECTOR__/g) ?? []).toHaveLength(0); // contract fn-values-picker, L1-INT3-2
  expect(classic.includes(inspectorClientScript())).toBe(false);
  expect(/\b__LG_INSPECTOR__\s*=(?!=)/.test(classic)).toBe(false);
  const classicDoc = miniDocument(classic);
  expect(classicDoc.querySelector("[data-insp-root]")).toBeNull(); // contract fn-values-picker, L1-INT3
  expect(classicDoc.querySelector("[data-insp-entry]")).toBeNull(); // contract fn-values-picker, L1-INT3

  const current = await page(db, edit);
  const doc = miniDocument(current);
  expect(doc.getElementById("lg-section-editor")!.getAttribute("data-section-public-id")).toBe(publicId);
  expect(doc.querySelector('.studio-cell-library [data-studio-module="outline"]')).not.toBeNull();
  expect(doc.querySelector(".studio-cell-canvas #lg-studio-canvas-frame")).not.toBeNull();
  expect(doc.querySelector(".studio-cell-inspector [data-insp-root] [data-insp-entry]")).not.toBeNull();
  expect(doc.querySelector(".studio-cell-inspector [data-insp-legacy]")!.hidden).toBe(true);
  const script = doc.querySelectorAll("script").at(-1)!.textContent;
  // FULL-FK (ruling C-25): the real engine is served as the inline core plus the full-editor widget chunk file the
  // page loads first; together they carry every widget of the all-inline engine (inspectorClientScript()).
  expect(script.includes(inspectorClientScriptLazy(lazyWidgetChunkUrl()))).toBe(true);
  const chunk = await servedWidgetChunk(doc, env(db));
  expect(chunk).toBe(lazyWidgetChunkFile());
  const chunkCode = runInNewContext(chunk + "\nwindow.__LG_INSPECTOR_WIDGETS__;", { window: {} }) as string;
  expect(chunkCode).toBe(lazyWidgetChunk());
  const inline = inspectorClientScript();
  const lazy = inspectorWidgets().filter(isLazyWidget);
  expect(lazy.length).toBeGreaterThan(40);
  for (const def of lazy) {
    const registration = `(function () {\n${(def.source as { script: string }).script.replace(/<\/script/gi, "<\\/script")}\n}());`;
    expect(inline.includes(registration), def.id).toBe(true);
    expect(chunkCode.includes(registration), def.id).toBe(true);
    expect(script.includes(registration), def.id).toBe(false);
  }

  for (const suffix of ["?inspector=2", "?inspector=02", "?inspector=0", "?inspector=", "?inspector=01"]) {
    expect((await page(db, edit + suffix)) === current, edit + suffix).toBe(true);
  }
});

it("requests variables with only the quote ID when the classic Studio picker opens", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const document = miniDocument(await page(db, edit + "?inspector=1&quote_id=17"));
  const studioScript = document.querySelectorAll("script").at(-1)!.textContent;
  const start = studioScript.indexOf(CLASSIC_VAR_PICKER_SCRIPT);
  expect(start, "value picker in the served Studio script").toBeGreaterThanOrEqual(0);
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ groups: [] }));
  runInNewContext(studioScript.slice(start, start + CLASSIC_VAR_PICKER_SCRIPT.length), { document, window: {}, fetch });

  const button = document.querySelector("button[data-dyn-var-target]")!;
  const field = document.getElementById(button.getAttribute("data-dyn-var-target")!)!;
  Object.assign(field, { insertAdjacentElement: (_where: string, row: MiniNode) => field.parentNode!.appendChild(row) });
  const dialog = document.getElementById("lg-dyn-var-picker")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", "") });
  button.click();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/variables?quote_id=17");
  await vi.waitFor(() => expect(dialog.querySelector('[role="status"]')!.textContent).toBe("No matching variables."));
});

it("serves the complete flag-off new-section page from the a1019481 Studio golden", async () => {
  const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url));
  expect(Buffer.from(await page(db, sections + "/new?inspector=1")).equals(golden)).toBe(true);
});

function between(script: string, start: string, end: string): string {
  const from = script.indexOf(start);
  const to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio script at " + start);
  return script.slice(from, to);
}

// Run the served Save listener and both navigation paths. Only the form value
// and unrelated Studio painters are supplied here. Fetch uses the admin router.
it.each(["clean update", "first save with warnings"])("reopens the V2 editor after a %s", async scenario => {
  const creating = scenario === "first save with warnings";
  const path = creating ? sections + "/new?inspector=2" : edit + "?quote_id=17&inspector=2";
  const document = miniDocument(await page(db, path));
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const chunk = await servedWidgetChunk(document, env(db));
  const state = JSON.parse(document.getElementById("lg-section-data")!.textContent);
  const address = new URL(path, "https://cms.test");
  const location = { href: address.href, search: address.search, hash: "" }, listen = vi.fn();
  const replaceState = vi.fn();
  let problems: unknown[] = [];
  const body = creating ? {
    section_name: "New coverage", activity: "quote_funnel", vertical: "life", headline_text: "Are you insured?",
    content_json: JSON.stringify({ components: [question, { type: "HeaderBar", question_id: "header" }] }),
  } : { section_name: "Updated coverage" };
  document.getElementById("lg-section-name")!.value = body.section_name;
  runInNewContext([
    // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
    chunk,
    // contract ENGINE-EXT C12, L1-X12 (adapted by L1-INT2-1)
    between(script, "  var studioListeners =", "  var studioBooted ="),
    between(script, "  function nodeRowId(", "  function setRowPhones("),
    between(script, "  function clearNodeRow(", "  function countRowMembersInList("),
    between(script, "  function cloneJson(", "  function clearChildren("),
    between(script, "  function findRefIn(", "  function breadcrumbText("),
    between(script, "  function reopenQuery()", "  // Set at boot"),
    // Save reconciles the entire submitted tree, even on a name-only update.
    // Only the first-save scenario needs a planted form with warnings.
    creating ? "" : between(script, "  function collectSection()", "  function renderZeroOffersWarning()"),
    between(script, "  function appendContinueToSectionLink(", "  // Scalar strip fields"),
    "  var inlineEditing = false;", // no text is being typed on the canvas
    between(script, "  var saveBtn =", "  var archiveBtn ="),
  ].join("\n"), {
    document, window: { location, history: { replaceState }, addEventListener: listen, AbortSignal }, state, URL, URLSearchParams,
    selectedQuestionId: creating ? null : question.question_id, currentInspectorTab: creating ? "none" : "style",
    fetch: async (url: string, init: RequestInit) => {
      const response = await admin.request(url, init, env(db));
      const saved = await response.clone().json() as { problems?: unknown[] };
      problems = saved.problems ?? [];
      return response;
    },
    ...(creating && { collectSection: () => ({ ...body }) }), confirmSaveMigrationLoss: () => true,
    renderSaveProblems() {}, renderZeroOffersWarning() {}, renderDirtyIndicator() {},
    selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {},
    historyReset() {}, loadOffers() {},
  });
  const save = document.getElementById("lg-section-save")!;
  save.click();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(document.getElementById("lg-section-error")!.textContent).toBe("");
  expect(listen.mock.calls.map(([event]) => event)).toEqual(creating ? [] : ["pagehide"]);
  if (creating) {
    expect(problems.length).toBeGreaterThan(0);
    const proceed = document.querySelector("[data-continue-to-section]");
    // Warnings keep the editor open until the operator explicitly continues.
    expect(location.href).toBe(address.href);
    expect(proceed).not.toBeNull();
    proceed!.click();
    expect(state.public_id).toBe(state.creation_id);
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(undefined, "", sections + "/" + state.public_id + "/edit?inspector=2");
  } else {
    expect(replaceState).not.toHaveBeenCalled();
    expect(db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(publicId))
      .toEqual({ section_name: body.section_name });
  }
  const destination = new URL(location.href, "https://cms.test");
  expect(destination.pathname).toBe(`${sections}/${state.public_id}/edit`);
  expect(Object.fromEntries(destination.searchParams)).toEqual(creating ? { inspector: "2" }
    : { quote_id: "17", q: question.question_id, tab: "style" });
  const reopened = miniDocument(await page(db, location.href));
  expect(reopened.querySelector("[data-insp-root]")).not.toBeNull(); // contract fn-values-picker, L1-INT3
});
