import type { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { std } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import admin from "../src/admin/router";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sectionId = "lgs_00000000000000000000000001";
const editPath = "/admin/leadgen/sections/" + sectionId + "/edit";
const sectionPath = "/api/admin/leadgen/sections/" + sectionId;
const usagePath = sectionPath + "/usage";
const entry = "part-choice";
const reportName = entry + "/action/name-in-reports";
const answerKey = entry + "/action/save-the-answer-as";
const notice = "Could not check where this section is used — keys stay locked.";
const part: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_revenue", question_key: "revenue_report", internal_field: "revenue",
  choices: [
    { label: "Under 50k", value: "low", analytics_id: "under_50k" },
    { label: "50k or more", value: "high", analytics_id: "over_50k" },
  ],
};
let db: SqliteDb & Pick<DatabaseSync, "exec">;
let bindings: ReturnType<typeof env>;

beforeAll(async () => {
  db = createDb() as typeof db;
  addSite(db, "test", "Test", "finance");
  db.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Revenue', 'quote_funnel', 'finance', 'Monthly revenue?', ?)`)
    .run(sectionId, JSON.stringify({ components: [part,
      { type: "TextInputQuestion", question_id: "q_other", question_key: "other_report", internal_field: "other" },
    ] }));
  // One shared first page produces one placement row across three live funnels.
  db.exec(`
    INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, 'lgq_00000000000000000000000001', 'Business', 'quote_funnel', '["finance"]', 'active');
    INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES
      (1, 'f1', 1, 'Main', 'active'), (2, 'f2', 1, 'Renewal', 'active'), (3, 'f3', 1, 'Referral', 'active');
    INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES
      (1, 'lgn_00000000000000000000000001', 1), (2, 'lgn_00000000000000000000000002', 2),
      (3, 'lgn_00000000000000000000000003', 3);
    INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (1, 'p', 1, 0);
    INSERT INTO leadgen_funnel_variant_sections (quote_id, page_id, section_id, position) VALUES (1, 1, 1, 0);
    INSERT INTO leadgen_funnel_rules (public_id, variant_id, rule_type, conditions_json, conditions_hash, target_section_id)
      VALUES ('r', 1, 'eligibility', '{"groups":[]}', 'test', 1);
    INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type)
      VALUES (1, 'o', 'Funding', 'quote_funnel', 'finance', 's2s_postback', 'cpl');
    INSERT INTO leadgen_offer_payload_schemas (id, public_id, offer_id, version, schema_json) VALUES (1, 's', 1, 1, '{}');
  `);
  const map = db.prepare(`INSERT INTO leadgen_section_answer_maps
    (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id,
     payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type)
    VALUES (?, 1, ?, ?, ?, 'string', 1, 1, 's', ?, 'string')`);
  map.run("m1", part.question_id, part.question_key, part.internal_field, "company.revenue");
  map.run("m2", "q_other", "other_report", "other", "company.other");
  const rule = await call(db, "POST", "/api/admin/leadgen/quotes/1/routing-rules", {
    rule_name: "High revenue", target_funnel_id: 1,
    conditions_json: { groups: [{ field: part.internal_field, op: "eq", value: "high" }] },
  });
  expect(rule.status, JSON.stringify(rule.json)).toBe(201);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('test', 1, 1)").run();
});
beforeEach(() => {
  db.exec("SAVEPOINT lock_polish");
  bindings = env(db);
  // Fill the pending question bindings as in the W0 review. Installed specs take precedence.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: [entry], pending: [], bindings: {
      ...std(entry),
      [answerKey]: { kind: "scalar", owner: "part", key: "existing:internal_field", path: "internal_field",
        lock: { when: "live", fields: ["internal_field"] } },
    },
  }, ...specs.SPEC_FILES]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ButtonAnswerGroup: entry }, ...specs.TYPE_MAPS]);
});
afterEach(() => {
  vi.restoreAllMocks();
  db.exec("ROLLBACK TO lock_polish; RELEASE lock_polish");
});
afterAll(() => db.close());

async function openEditor() {
  const response = await admin.request(editPath + "?inspector=2", {}, bindings);
  expect(response.status).toBe(200);
  const document = miniDocument(await response.text());
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("  var dataEl =");
  const end = script.indexOf("  var componentSeeds =", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
  const own = [["  function typeMeta(", "  // R2 P1 §① — the QUESTION GROUP"], ["  function findBoundNode(", "  // The FIRST (top-most) unbound node"],
    ["  function walkTree(", "  function findRefIn("]].map(([from, to]) => {
    const at = script.indexOf(from!), stop = script.indexOf(to!, at);
    expect(at, from).toBeGreaterThanOrEqual(0);
    expect(stop, to).toBeGreaterThan(at);
    return script.slice(at, stop);
  }).join("\n");
  const viewport = Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 900 });
  const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
  // FULL-FK (ruling C-25): the page's widget chunk file runs first, as in the browser.
  const chunk = await servedWidgetChunk(document, bindings);
  // Execute the served inspector, binder, widget and Studio state bridge for the selected part.
  const api = runInNewContext(`${chunk}
  (function () {
    ${script.slice(start, end)}
    ${own}
    function selectedNode() { return state.content.components[0]; }
    inspectorApi.select(selectedNode());
    return inspectorApi;
  }());`, { document, window: viewport, fetch,
    selectComponent() {}, deleteSelectedWithUndo() {}, afterModelChange() {}, computeIssues() {},
    studioMeta: { types: {} }, // walkTree asks which types hold parts; the one part here holds none
  }) as {
    studio: { selected(): LeadgenComponentNode };
    onInput(id: string): void;
    collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  };
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
  const field = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
  const report = field(reportName);
  async function openDialog(target = report) {
    target.querySelector("[data-insp-lock] button")!.click();
    await vi.waitFor(() => expect(target.querySelector("dialog[open]")).not.toBeNull());
    return target.querySelector("dialog[open]")!;
  }
  return { document, viewport, fetch, api, panel, field, report, openDialog };
}

it("lists this answer's maps, the routing rules and the current number of live funnels", async () => {
  const response = await admin.request(usagePath, {}, bindings);
  expect(response.status).toBe(200);
  const reply = await response.json() as { live_funnels: number; usage: { variants: unknown[]; rules: { name: string }[] } };
  expect(reply.usage.variants).toHaveLength(1);
  expect(reply.live_funnels).toBe(3);
  expect(reply.usage.rules).toHaveLength(1);
  const editor = await openEditor();
  const dialog = await editor.openDialog();
  // contract part-answers-table#A1, L1-22 (re-applied by L1-INT2-1)
  expect(dialog.querySelector("p")!.textContent).toBe("Question name");
  expect(dialog.querySelectorAll("li").map(row => row.textContent)).toEqual(["Offer map · Offer 1 · company.revenue"]);
  expect(dialog.querySelectorAll("a").map(link => [link.textContent, link.getAttribute("href")])).toEqual([
    ["Offer 1 · company.revenue", "/admin/leadgen/offers/1/edit#payload"],
  ]);
  expect(dialog.textContent).not.toContain(reply.usage.rules[0]!.name);
  expect(dialog.querySelector("[data-insp-lock-scope]")!.textContent).toContain("Used in 3 live funnels.");
  dialog.querySelector("[data-insp-lock-cancel]")!.click();
  expect(editor.report.querySelector("input")!.disabled).toBe(true);
  db.prepare("UPDATE leadgen_funnels SET status = 'archived' WHERE id IN (2, 3)").run();
  const next = await editor.openDialog();
  expect(next.querySelector("[data-insp-lock-scope]")!.textContent).toContain("Used in 1 live funnel.");
  // The part also preloads popup destinations on selection, independently of Unlock.
  expect(editor.fetch.mock.calls.filter(([, init]) => !init).map(([url]) => url)).toEqual([
    usagePath, "/api/admin/leadgen/dyn/screens?quote_id=lgq_00000000000000000000000001",
  ]);
  expect(editor.fetch.mock.calls.filter(([, init]) => init).map(([url]) => url))
    .toEqual([usagePath, sectionPath, usagePath, sectionPath]);
  next.querySelector("[data-insp-lock-confirm]")!.click();
  expect(editor.report.querySelector("input")!.disabled).toBe(false);

  const key = editor.field(answerKey);
  expect(key.getAttribute("data-insp-lock-path")).toBe("internal_field");
  expect(key.querySelector("input")!.disabled).toBe(true);
  const keyDialog = await editor.openDialog(key);
  expect(keyDialog.querySelector("p")!.textContent).toBe("Answer key");
  expect(keyDialog.querySelectorAll("li").map(row => row.textContent)).toEqual([
    "Offer map · Offer 1 · company.revenue", "Routing rule · High revenue",
  ]);
  expect(editor.fetch.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  keyDialog.querySelector("[data-insp-lock-cancel]")!.click();
  expect(key.querySelector("input")!.disabled).toBe(true);
});

it("keeps the field locked when the Unlock reply omits the live count", async () => {
  const { fetch, report } = await openEditor();
  const response = await admin.request(usagePath, {}, bindings);
  const { usage } = await response.json() as { usage: unknown };
  fetch.mockResolvedValueOnce(Response.json({ usage }));
  const unlock = report.querySelector("[data-insp-lock] button")!;
  unlock.click();
  await vi.waitFor(() => expect(report.querySelector('[role="status"]')!.textContent).toContain("This field is still locked"));
  expect(report.querySelector("dialog")).toBeNull();
  expect(report.querySelector("input")!.disabled).toBe(true);
  expect(unlock.disabled).toBe(false);
});

function rect(left: number, top: number, width: number, height: number) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

it("anchors the open dialog to the desktop field and keeps it in view above the phone field", async () => {
  const { document, viewport, report, openDialog } = await openEditor();
  let fieldBox = rect(961, 468, 294, 80);
  let panelBox = rect(0, 0, 360, 286);
  const measureField = vi.spyOn(report, "getBoundingClientRect").mockImplementation(() => fieldBox);
  const create = document.createElement;
  vi.spyOn(document, "createElement").mockImplementation(tag => {
    const node = create(tag);
    if (tag === "dialog") {
      Object.assign(node, { showModal: () => node.setAttribute("open", "") });
      vi.spyOn(node, "getBoundingClientRect").mockImplementation(() => {
        expect(node.hasAttribute("open")).toBe(true);
        return panelBox;
      });
    }
    return node;
  });
  const dialog = await openDialog();
  expect(dialog.style.position).toBe("fixed");
  const left = () => parseFloat(dialog.style.left!);
  const top = () => parseFloat(dialog.style.top!);
  expect(top() - fieldBox.bottom).toBeGreaterThanOrEqual(0);
  expect(top() - fieldBox.bottom).toBeLessThanOrEqual(12);
  expect(left() + panelBox.width).toBeGreaterThan(fieldBox.left);
  expect(left() + panelBox.width).toBeLessThanOrEqual(viewport.innerWidth);
  fieldBox = rect(961, 400, 294, 80);
  viewport.dispatchEvent(new Event("scroll"));
  expect(top() - fieldBox.bottom).toBeGreaterThanOrEqual(0);
  expect(top() - fieldBox.bottom).toBeLessThanOrEqual(12);

  Object.assign(viewport, { innerWidth: 375, innerHeight: 812 });
  fieldBox = rect(25, 594, 325, 80);
  panelBox = rect(0, 0, 359, 286);
  viewport.dispatchEvent(new Event("resize"));
  expect(left()).toBeGreaterThanOrEqual(0);
  expect(left() + panelBox.width).toBeLessThanOrEqual(viewport.innerWidth);
  expect(top()).toBeGreaterThanOrEqual(0);
  expect(fieldBox.top - (top() + panelBox.height)).toBeGreaterThanOrEqual(0);
  expect(fieldBox.top - (top() + panelBox.height)).toBeLessThanOrEqual(12);
  dialog.querySelector("[data-insp-lock-cancel]")!.click();
  expect(report.querySelector("dialog")).toBeNull();
  expect(report.querySelector("input")!.disabled).toBe(true);
  measureField.mockClear();
  viewport.dispatchEvent(new Event("scroll"));
  expect(measureField).not.toHaveBeenCalled();
});

it("keeps lockable keys locked after a failed usage read while accepting a non-key edit", async () => {
  const classic = await (await admin.request(editPath + "?inspector=1", {}, bindings)).text();
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  const usageReads = vi.fn(() => { throw new Error("Usage unavailable"); });
  vi.spyOn(bindings.DB, "prepare").mockImplementation(sql =>
    sql.includes(" AS live_funnels") ? usageReads() : prepare(sql));
  vi.spyOn(console, "error").mockImplementation(() => {}); // Expected error from the real usage handler.

  const { api, document, field, panel, fetch } = await openEditor();
  // Settle the popup picker's initial usage read before testing the disabled buttons.
  expect(fetch.mock.calls).toEqual([[usagePath, undefined]]);
  expect((await fetch.mock.results[0]!.value).ok).toBe(false);
  expect(usageReads).toHaveBeenCalledTimes(2);
  fetch.mockClear();
  const warning = document.getElementById("lg-section-usage-warning")!;
  expect(warning.textContent).toBe(notice);
  expect(warning.getAttribute("role")).toBe("alert");
  expect(warning.closest("[hidden]")).toBeNull();
  expect(document.querySelector("[data-insp-root]")!.getAttribute("data-insp-live")).toBe("true");
  for (const id of [reportName, answerKey]) {
    const row = field(id);
    const input = row.querySelector("input")!;
    expect(input.disabled).toBe(true);
    const unlock = row.querySelector("[data-insp-lock] button")!;
    expect(unlock.disabled).toBe(true);
    unlock.click();
    expect(row.querySelector("dialog")).toBeNull();
    input.value = "changed_key";
    api.onInput(id);
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(api.collect(api.studio.selected())).toEqual({ record: part, changed: false });
  panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const width = field(entry + "/style/more-style/width-in-its-row").querySelector('[data-insp-option="Small"]')!;
  expect(width.disabled).toBe(false);
  width.click();
  expect(api.collect(api.studio.selected())).toEqual({ record: { ...part, layout: { width: "s" } }, changed: true });

  const flagOff = await admin.request(editPath + "?inspector=1", {}, bindings);
  expect(flagOff.status).toBe(200);
  expect(Buffer.from(await flagOff.text()).equals(Buffer.from(classic))).toBe(true);
  expect(usageReads).toHaveBeenCalledTimes(2);
});
