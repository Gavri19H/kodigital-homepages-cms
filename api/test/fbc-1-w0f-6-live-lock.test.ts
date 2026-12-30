import { studioPatchReply } from "./helpers/studio-patch-reply";
import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { groups } from "../src/admin/leadgen/dynamic/l2/choice-look";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { std } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import * as ui from "../src/admin/leadgen/ui";
import admin from "../src/admin/router";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
const choice = "part-choice";
const reportName = choice + "/action/name-in-reports";
const answers = choice + "/content/answers";
const raw = choice + "/content/advanced/raw-part-data";
let db: SqliteDb;

// local-only proof: production-copy data is not committed
describe.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("W0 live-copy Choice report-key lock", () => {
beforeAll(() => {
  const seeded = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
  db = seeded;
  seeded.exec("PRAGMA foreign_keys = ON; BEGIN");
  seeded.exec(snapshotToSql(fileURLToPath(liveCopy)));
  seeded.exec("COMMIT");
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => db.close());

function section(id: number) {
  const row = db.prepare("SELECT public_id FROM leadgen_sections WHERE id = ?").get(id) as { public_id: string };
  return {
    edit: "/admin/leadgen/sections/" + row.public_id + "/edit",
    usage: "/api/admin/leadgen/sections/" + row.public_id + "/usage",
  };
}

function between(script: string, start: string, end: string) {
  const from = script.indexOf(start);
  const to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio script at " + start);
  return script.slice(from, to);
}

async function openChoice(id: number, confirmSaveMigrationLoss = () => true) {
  // contract W0F-6, L1-33/L3-17 (L1-INT3-1)
  // Supply the W0 bindings until Choice binds Raw part data. Shipped bindings take precedence.
  if (!specs.SPEC_FILES.some(file => file.bindings[raw])) {
    const files = specs.SPEC_FILES;
    const typeMaps = specs.TYPE_MAPS;
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([
      { lane: "3", entries: [choice], pending: [], bindings: std(choice) }, ...files,
    ]);
    vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: choice }, ...typeMaps]);
  }
  const path = section(id);
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, env(db)));
  const document = miniDocument(await page(db, path.edit + "?inspector=2"));
  const save = document.getElementById("lg-section-save")!;
  // Use native event cancellation and record anything escaping a served listener.
  const clicks = new EventTarget();
  const listenerErrors: unknown[] = [];
  save.addEventListener = (type, listener, capture = false) => {
    clicks.addEventListener(type, event => {
      try { listener.call(save, event as unknown as MiniEvent); }
      catch (error) { listenerErrors.push(error); }
    }, capture);
  };
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const chunk = await servedWidgetChunk(document, env(db));
  // Run the served Studio island's bootstrap, part lookup, collector and Save listener.
  const { client, part, editors } = runInNewContext([
    // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
    chunk,
    "(function () {",
    between(script, "  var dataEl =", "  var ROLE_VALUES ="),
    between(script, "  function cloneJson(", "  function clearChildren("),
    between(script, "  function typeMeta(", "  function isQuestionGroupType("),
    between(script, "  function findRefIn(", "  function breadcrumbText("),
    between(script, "  function cleanupEmpty(", "  function showRenameWarning("),
    between(script, "  function walkTree(", "  function internalFieldsOf("),
    between(script, "  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    between(script, "  function nodeRowId(", "  function countRowMembersInList("),
    between(script, "  function collectSection()", "  // §8.2 save-time warning"),
    "  var inlineEditing = false;", // no text is being typed on the canvas
    between(script, "  var saveBtn =", "  var archiveBtn ="),
    "var part = state.content.components.find(function (node) { return node.type === 'ButtonAnswerGroup'; });",
    "var selectedQuestionId = part.question_id;",
    "inspectorApi.select(selectedNode());",
    "return { part: part, client: inspectorApi, editors: window.__LG_STUDIO_DYN__ && window.__LG_STUDIO_DYN__._groups };",
    "}());",
  ].join("\n"), {
    document, fetch, URL, URLSearchParams, window: { addEventListener() {}, location: { href: "https://studio.test" + path.edit } }, reopenQuery: () => "", console: { error: vi.fn() },
    selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {},
    confirmSaveMigrationLoss, renderSaveProblems() {}, renderZeroOffersWarning() {},
    renderDirtyIndicator() {}, historyReset() {}, loadOffers() {},
  }) as {
    part: LeadgenComponentNode;
    client: {
      collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
      onInput(id: string): void;
    };
    editors: Record<string, { collect(draft: LeadgenComponentNode, slot: MiniNode): void }>;
  };
  const panel = document.querySelector(`[data-insp-entry="${choice}"]`)!;
  expect(panel.hidden).toBe(false);
  panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
  const field = panel.querySelector(`[data-insp-tab="Content"] [data-insp-control="${reportName}"]`)!;
  const input = field.querySelector("[data-insp-input]")!;
  expect(input.getAttribute("aria-label")).toBe("Name in reports");
  // The choice panel reads destinations on selection. Check those GETs separately from Unlock and Save.
  const usage = await admin.request(path.usage, {}, env(db));
  const { usage: { variants } } = await usage.json() as { usage: { variants: { quote_public_id: string }[] } };
  const quotes = [...new Set(variants.map(row => row.quote_public_id).filter(Boolean))];
  const opening = [path.usage, ...quotes.map(id => "/api/admin/leadgen/dyn/screens?quote_id=" + encodeURIComponent(id))];
  await vi.waitFor(() => expect(fetch.mock.calls.map(([url]) => url)).toEqual(opening));
  expect(fetch.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(opening.map(() => "GET"));
  fetch.mockClear();
  function clickSave() {
    if (!save.disabled) clicks.dispatchEvent(new Event("click"));
    expect(listenerErrors).toEqual([]);
  }
  return { path, fetch, document, field, input, client, part, editors, clickSave };
}

it("locks Funding's Choice report key until Unlock shows the section's actual offer maps and usage", async () => {
  const { path, fetch, document, field, input, client, part } = await openChoice(12);
  expect(document.querySelector("[data-insp-root]")!.getAttribute("data-insp-live")).toBe("true");
  expect(field.getAttribute("data-insp-lock-path")).toBe("question_key");
  expect(input.disabled).toBe(true);
  input.value = "revised_name";
  client.onInput(reportName);
  expect(client.collect(part)).toEqual({ record: part, changed: false });

  const unlock = field.querySelector("[data-insp-lock] button")!;
  expect(unlock.textContent).toBe("Unlock…");
  unlock.click();
  await vi.waitFor(() => expect(field.querySelector("dialog[open]")).not.toBeNull());
  // contract part-answers-table#A1, L1-22 (re-applied by L1-INT2-1)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([path.usage, path.usage.replace(/\/usage$/, "")]);
  expect(fetch.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET", "GET"]);
  const dialog = field.querySelector("dialog[open]")!;
  expect(dialog.textContent).toContain("company.loan_amount");
  expect(dialog.textContent).toContain("CashOut");
  // contract C28, W0F-7
  expect(dialog.textContent).toContain("Used in 3 live funnels.");
  dialog.querySelector("[data-insp-lock-confirm]")!.click();
  expect(input.disabled).toBe(false);
  input.fire("input");
  expect(client.collect(part)).toEqual({ record: { ...part, question_key: "revised_name" }, changed: true });
});

it("keeps Age's Choice report key editable despite its non-serving quote placements", async () => {
  const { path, fetch, document, field, input, client, part } = await openChoice(3);
  const response = await fetch(path.usage);
  expect(response.status).toBe(200);
  const usage = await response.json() as { live_funnels: number; usage: { variants: unknown[] } };
  expect(usage.usage.variants.length).toBeGreaterThan(0);
  expect(usage.live_funnels).toBe(0);
  expect(document.querySelector("[data-insp-root]")!.getAttribute("data-insp-live")).toBe("false");
  expect(input.hasAttribute("disabled")).toBe(false);
  expect(field.querySelector("[data-insp-lock]")).toBeNull();
  input.value = "age_in_reports";
  input.fire("input");
  expect(client.collect(part)).toEqual({ record: { ...part, question_key: "age_in_reports" }, changed: true });
});

it("reads subsequent edits afresh after the Studio migration confirmation cancels a Save", async () => {
  const confirm = vi.fn(() => false);
  const { input, clickSave, fetch, client, part } = await openChoice(3, confirm);
  input.value = "cancelled_edit";
  input.fire("input");
  clickSave();
  expect(confirm).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(part.question_key).toBeUndefined();
  input.value = "revised_edit";
  input.fire("input");
  expect(client.collect(part).record.question_key).toBe("revised_edit");
});

it("leaves the flag-off Studio bytes independent of the live site link and skips the usage read", async () => {
  const { edit, usage } = section(12);
  const api = vi.spyOn(ui, "apiJson");
  const classic = await page(db, edit + "?inspector=1");
  expect(classic.includes("data-insp-root")).toBe(false);
  db.prepare("SAVEPOINT disable_site_link").run();
  try {
    db.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE quote_id = 13").run();
    expect(Buffer.from(await page(db, edit + "?inspector=1")).equals(Buffer.from(classic))).toBe(true);
    expect(api.mock.calls.some(([, url]) => url === usage)).toBe(false);
  } finally {
    db.prepare("ROLLBACK TO disable_site_link").run();
    db.prepare("RELEASE disable_site_link").run();
  }
});

it("keeps a new section editable and refuses to open saved keys when usage is unavailable", async () => {
  const path = section(12);
  const original = ui.apiJson;
  const api = vi.spyOn(ui, "apiJson").mockImplementation((bindings, url) => url === path.usage
    ? Promise.resolve({ ok: false, error: "Usage unavailable" }) : original(bindings, url));
  const fresh = miniDocument(await page(db, "/admin/leadgen/sections/new?inspector=2"));
  expect(fresh.querySelector("[data-insp-root]")!.getAttribute("data-insp-live")).toBe("false");
  expect(api.mock.calls.some(([, url]) => url.endsWith("/usage"))).toBe(false);

  const response = await admin.request(path.edit + "?inspector=2", {}, env(db));
  // contract m-d, W0F-7
  expect(response.status).toBe(200);
  const editor = miniDocument(await response.text());
  expect(editor.querySelector('[role="alert"]')?.textContent).toBe("Could not check where this section is used — keys stay locked.");
  expect(editor.querySelector("[data-insp-root]")?.getAttribute("data-insp-live")).toBe("true");
});

it("gives disabled action buttons the muted fill and text, including the primary in each pending row", async () => {
  // contract W0F-6, L1-33/L3-17 (L1-INT3-1)
  // FULL-INT2: the full editor binds every catalogue action row (coverage: pending 0; FH gives each action button a
  // handler), so the shipped page draws no pending action row. X6 (ruling C-19, never narrow a test): the page is
  // drawn with the action bindings withheld, so the renderer's own pending path draws those rows, and the original
  // pin (at least two pending rows, each with disabled buttons) is kept.
  const files = specs.SPEC_FILES;
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue(files.map(file => ({
    ...file, bindings: Object.fromEntries(Object.entries(file.bindings).filter(([, binding]) => binding.kind !== "action")),
  })));
  const document = miniDocument(await page(db, section(12).edit + "?inspector=2"));
  const rows = document.querySelectorAll("[data-insp-pending] .lg-insp-buttons");
  expect(rows.length).toBeGreaterThanOrEqual(2);
  for (const row of rows) {
    expect(row.children[0]?.tagName).toBe("BUTTON");
    expect(row.children.every(button => button.hasAttribute("disabled"))).toBe(true);
  }
  const css = document.querySelector("style[data-insp-styles]")!.textContent;
  const disabled = css.match(/\[data-insp-root\] \.lg-insp-buttons > button:disabled\s*\{([^}]+)\}/)![1]!;
  expect(disabled).toContain("background: var(--insp-line)");
  expect(disabled).toContain("color: var(--insp-muted)");
  expect(disabled).toContain("cursor: not-allowed");
});

it("shows the control and reason for a blocked Save and collects its draft once on retry", async () => {
  const group = groups[0]!;
  const widget = "w0f-6-choice-look";
  const owns = ["props.dyn.choice_look"];
  registerInspectorWidget({ id: widget, lane: "1", owns, source: { kind: "dyn-group", groupKey: group.key } });
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([group]);
  const files = specs.SPEC_FILES;
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([...files, {
    lane: "3", entries: [choice], pending: [],
    bindings: { [answers]: { kind: "widget", widget, owns, covers: [answers] } },
  }]);
  const { document, fetch, part, editors, clickSave } = await openChoice(12);
  const before = JSON.stringify(part);
  const columns = document.querySelector(`[data-insp-control="${answers}"] [data-l2="look-phone-cols"]`)!;
  columns.value = "2";
  columns.fire("change");
  const collect = vi.spyOn(editors[group.key]!, "collect").mockImplementationOnce(draft => {
    draft.props = {};
    throw new Error("The column count could not be read.");
  });
  const save = document.getElementById("lg-section-save")!;
  expect(clickSave).not.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  const error = document.getElementById("lg-section-error")!;
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe("Could not save “Answers”. The column count could not be read.");
  expect(save.disabled).toBe(false);
  expect(JSON.stringify(part)).toBe(before);
  expect(columns.value).toBe("2");

  fetch.mockImplementationOnce(async (url, init) => studioPatchReply(url.split("/").pop()!, init!, [{ message: "Review" }]));
  clickSave();
  const slot = columns.closest("[data-insp-widget-slot]")!;
  expect(collect.mock.calls.filter(([, target]) => target === slot)).toHaveLength(2);
  expect(fetch).toHaveBeenCalledOnce();
  const [, init] = fetch.mock.calls[0]!;
  expect(init?.method).toBe("PATCH");
  const saved = JSON.parse(JSON.parse(String(init?.body)).content_json) as { components: LeadgenComponentNode[] };
  expect(saved.components.find(node => node.question_id === part.question_id)?.props?.dyn).toMatchObject({
    choice_look: { phone_cols: 2 },
  });
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(error.hidden).toBe(true);
});

it("also identifies the failing control when a script widget blocks Save", async () => {
  const { document, client, clickSave, fetch } = await openChoice(12);
  const slot = document.querySelector(`[data-insp-control="${raw}"] [data-insp-widget-slot]`)! as MiniNode & {
    inspectorCollectRaw(record: LeadgenComponentNode): void;
  };
  vi.spyOn(slot, "inspectorCollectRaw").mockImplementationOnce(() => { throw new Error("The raw edit is incomplete."); });
  client.onInput(raw);
  clickSave();
  expect(fetch).not.toHaveBeenCalled();
  const error = document.getElementById("lg-section-error")!;
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe("Could not save “Raw part data”. The raw edit is incomplete.");
});
});
