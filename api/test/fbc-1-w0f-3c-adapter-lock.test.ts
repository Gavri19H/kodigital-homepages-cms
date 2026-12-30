import { studioPatchReply } from "./helpers/studio-patch-reply";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { groups } from "../src/admin/leadgen/dynamic/l2/choice-look";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const group = groups[0]!;
const answers = "part-choice/content/answers";
const reportName = "part-choice/action/name-in-reports";
const widget = "review-choice-look";
const path = "props.dyn.choice_look";
const sectionId = "lgs_00000000000000000000000001";
const choice = { type: "ButtonAnswerGroup" as const, question_id: "q_choice", question_key: "saved_key",
  props: { dyn: { choice_look: { phone_cols: 1 } } } };

beforeAll(() => registerInspectorWidget({
  id: widget, lane: "1", owns: [path], source: { kind: "dyn-group", groupKey: group.key },
}));
afterEach(() => { vi.restoreAllMocks(); });

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start);
  const to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio script at " + start);
  return script.slice(from, to);
}

function studio() {
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([group]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: "part-choice" }]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: ["part-choice"], pending: [], bindings: {
    [answers]: { kind: "widget", widget, covers: [answers], owns: [path] },
    [reportName]: { kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
      lock: { when: "live", fields: ["question_key"] } },
  } }]);
  const view: StudioSectionView = {
    public_id: sectionId, section_name: "Choices", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Pick one", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [choice] },
  };
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0,
    required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
  { sectionPublicId: sectionId, quoteId: null, live: true });
  const document = miniDocument("<html><body>" + html + '<p id="lg-section-error" role="alert" hidden></p>' +
    '<script type="application/json" id="lg-section-data">' + JSON.stringify(view) + '</script></body></html>');
  // contract N3, W0F-6: use native cancellation for the Save listeners (mini-dom only bubbles).
  const saveButton = document.getElementById("lg-section-save")!;
  const clicks = new EventTarget();
  saveButton.addEventListener = clicks.addEventListener.bind(clicks) as unknown as typeof saveButton.addEventListener;
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const confirm = vi.fn();
  const script = SECTION_STUDIO_SCRIPT;
  // Run the Studio boot for the real group, inspector and binder, then its
  // selected-node lookup, request serializer and Save click handler.
  const island = runInNewContext([
    "(function () {",
    between(script, "  var dataEl =", "  var componentSeeds ="),
    between(script, "  var inlineEditing =", "\n"),
    between(script, "  function cloneJson(", "  function clearChildren("),
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    between(script, "  function typeMeta(", "  // R2 P1 §① — the QUESTION GROUP"),
    between(script, "  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    between(script, "  function walkTree(", "  function findRefIn("),
    between(script, "  function findRefIn(", "  function breadcrumbText("),
    between(script, "  function cleanupEmpty(", "  function showRenameWarning("),
    between(script, "  function nodeRowId(", "  function setRowPhones("),
    between(script, "  function clearNodeRow(", "  function countRowMembersInList("),
    between(script, "  function collectSection()", "  // §8.2 save-time warning"),
    "  var inlineEditing = false;", // no text is being typed on the canvas
    between(script, "  var saveBtn =", "  var archiveBtn ="),
    "inspectorApi.select(selectedNode());",
    "return { state: state, groups: window.__LG_STUDIO_DYN__._groups, inspector: inspectorApi,",
    "select: function (qid) { selectedQuestionId = qid; inspectorApi.select(selectedNode()); } };",
    "}());",
  ].join("\n"), {
    document, window: { addEventListener() {}, location: {}, confirm }, reopenQuery: () => "", fetch, selectedQuestionId: choice.question_id, console: { error: vi.fn() },
    selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {},
    confirmSaveMigrationLoss: () => true, renderSaveProblems() {}, renderZeroOffersWarning() {},
    renderDirtyIndicator() {}, historyReset() {}, loadOffers() {},
    studioMeta: { types: {} }, // walkTree asks which types hold parts; the one part here holds none
  }) as {
    state: { content: { components: (typeof choice)[] } };
    groups: Record<string, { collect(draft: typeof choice): void; populate(): void }>;
    inspector: { select(part: typeof choice): void; onInput(id: string): void };
    select(qid: string | null): void;
  };
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return { ...island, document, fetch, confirm, field, group: island.groups[group.key]!,
    save: {
      get disabled() { return saveButton.disabled; },
      click() { if (!saveButton.disabled) clicks.dispatchEvent(new Event("click")); },
    },
    error: document.getElementById("lg-section-error")!,
    columns: field(answers).querySelector('[data-l2="look-phone-cols"]')! };
}

it("stops the Studio save request on a partial collect, shows the control name and retries the edit", async () => {
  const ui = studio();
  ui.columns.value = "2";
  ui.columns.fire("change");
  vi.spyOn(ui.group, "collect").mockImplementationOnce(draft => {
    draft.props.dyn.choice_look.phone_cols = 3;
    throw new Error("Collector failed after its first write");
  });
  const before = JSON.stringify(ui.state.content);
  // contract N3, W0F-6
  expect(() => ui.save.click()).not.toThrow();
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.error.hidden).toBe(false);
  expect(ui.error.textContent).toBe("Could not save “Answers”. Collector failed after its first write.");
  expect(JSON.stringify(ui.state.content)).toBe(before);
  expect(ui.columns.value).toBe("2");
  expect(ui.save.disabled).toBe(false);

  ui.fetch.mockImplementationOnce(async (_, init) => studioPatchReply(sectionId, init, [{ message: "Review" }]));
  ui.save.click();
  expect(ui.fetch).toHaveBeenCalledTimes(1);
  const [url, init] = ui.fetch.mock.calls[0]!;
  expect([url, init.method]).toEqual(["/api/admin/leadgen/sections/" + sectionId, "PATCH"]);
  expect(JSON.parse(JSON.parse(String(init.body)).content_json)).toEqual({
    components: [{ ...choice, props: { dyn: { choice_look: { phone_cols: 2 } } } }],
  });
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.error.hidden).toBe(true);
});

it("blocks Save after a failed collect while leaving the part, until the outgoing edit can be collected", () => {
  const ui = studio();
  ui.columns.value = "2";
  ui.columns.fire("change");
  vi.spyOn(ui.group, "collect").mockImplementationOnce(() => { throw new Error("Incomplete group"); });
  // contract N3, W0F-6
  expect(() => ui.select(null)).not.toThrow();
  expect(ui.error.textContent).toBe("Could not save “Answers”. Incomplete group. Reselect the part to try again.");
  expect(ui.error.hidden).toBe(false);
  expect(ui.save.disabled).toBe(true);
  ui.save.click();
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.state.content.components).toEqual([choice]);
  ui.select(choice.question_id);
  expect(ui.save.disabled).toBe(false);
  expect(ui.state.content.components[0]!.props.dyn.choice_look.phone_cols).toBe(2);
});

it("keeps a touched group with an unsuccessful populate out of the save request", () => {
  const ui = studio();
  vi.spyOn(ui.group, "populate").mockImplementationOnce(() => { throw new Error("Incomplete group"); });
  ui.inspector.select(ui.state.content.components[0]!);
  // contract N3, W0F-6
  expect(ui.field(answers).querySelector('[role="alert"]')?.textContent).toBe("Could not load “Answers”. Incomplete group.");
  ui.columns.fire("input");
  expect(() => ui.save.click()).not.toThrow();
  expect(ui.error.textContent).toBe("Could not save “Answers”. The settings did not load. Incomplete group.");
  expect(ui.error.hidden).toBe(false);
  expect(ui.fetch).not.toHaveBeenCalled();
});

// contract part-answers-table#A1, L1-22 (re-applied by L1-INT2-1)
async function queueUnlockReplies(ui: ReturnType<typeof studio>) {
  const db = createDb();
  try {
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, 'Choices', 'quote_funnel', 'finance', 'Pick one', ?)`).run(sectionId, JSON.stringify(ui.state.content));
    const bindings = env(db);
    const sectionPath = "/api/admin/leadgen/sections/" + sectionId;
    for (const url of [sectionPath + "/usage", sectionPath]) {
      const reply = await admin.request(url, { method: "GET" }, bindings);
      expect(reply.status, url).toBe(200);
      ui.fetch.mockResolvedValueOnce(reply);
    }
  } finally {
    db.close();
  }
}

it("dismisses the in-page Unlock dialog on Escape and ignores approval from the dismissed dialog", async () => {
  const ui = studio();
  const create = ui.document.createElement;
  const showModal = vi.fn(function (this: MiniNode) { this.setAttribute("open", ""); });
  vi.spyOn(ui.document, "createElement").mockImplementation(tag => {
    const element = create(tag);
    if (tag === "dialog") Object.assign(element, { showModal });
    return element;
  });
  // contract C28, W0F-7
  await queueUnlockReplies(ui);
  const touched = vi.spyOn(ui.inspector, "onInput");
  const field = ui.field(reportName);
  const opener = field.querySelector("button")!;
  opener.click();
  await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
  const dialog = field.querySelector("dialog[open]")!;
  expect(showModal).toHaveBeenCalledOnce();
  expect(dialog.textContent).toContain("No offer maps or routing rules reference this field.");
  expect(dialog.textContent).toContain("Used in 0 live funnels.");
  const buttons = dialog.querySelectorAll("button");
  expect(buttons.map(btn => btn.textContent)).toEqual(["Keep locked", "Unlock"]);
  expect(buttons[0]!.focused).toBe(true);
  dialog.fire("cancel");
  buttons[1]!.click();
  expect(field.querySelector("dialog")).toBeNull();
  expect(opener.focused).toBe(true);
  expect(field.querySelector("input")!.disabled).toBe(true);
  expect(touched).not.toHaveBeenCalled();
  expect(ui.confirm).not.toHaveBeenCalled();
  expect(ui.state.content.components).toEqual([choice]);
});

it("checks the current selection again when approving an open Unlock dialog", async () => {
  const ui = studio();
  // contract C28, W0F-7
  await queueUnlockReplies(ui);
  const touched = vi.spyOn(ui.inspector, "onInput");
  const field = ui.field(reportName);
  field.querySelector("button")!.click();
  await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
  ui.select(null);
  field.querySelector("[data-insp-lock-confirm]")!.click();
  expect(field.querySelector("dialog")).toBeNull();
  expect(field.querySelector("input")!.disabled).toBe(true);
  expect(touched).not.toHaveBeenCalled();
  expect(ui.confirm).not.toHaveBeenCalled();
  expect(ui.state.content.components).toEqual([choice]);
});
