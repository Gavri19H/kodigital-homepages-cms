// WC-10 (walk-critical): the walk (quote 16) and walk-fit (quote 17) funnels' own stored records from
// the production snapshot drive the real admin routes, the real quote editor page and the shipped specs.
// 1. The Flow scalars (remember, remember.days, ads, codes; links.$row.who moved to the Flow form, WC-10c): conformance check 4
//    passes on the walk's stored Flow record; open + save writes nothing; one edit writes only its path.
// 2. Pop-ups "Condition (for “a condition is true”)" and "Only when" are covered by the moved Pop-ups panel,
//    whose condition editor edits only the chosen rule's trigger.condition on the walk's stored rules.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
const hasSnapshot = existsSync(new URL("leadgen_dyn_quote_settings.json", snapshot));
const WALK = 16;
const WALKFIT = 17;
type Row = Record<string, unknown>;
const table = (name: string): Row[] => JSON.parse(readFileSync(new URL(name + ".json", snapshot), "utf8"));
const area = (quote: number, key: string): string =>
  String(table("leadgen_dyn_quote_settings").find(row => row.quote_id === quote && row.area === key)!.json);

// Copies the snapshot rows into the migrated schema, column by column.
function loadSnapshot(db: SqliteDb): void {
  (db["exec"] as (sql: string) => void)("PRAGMA foreign_keys = OFF");
  for (const name of ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages",
    "leadgen_funnel_page_slots", "leadgen_funnel_variant_sections", "leadgen_sections", "leadgen_section_answer_maps",
    "leadgen_dyn_quote_settings"]) {
    const columns = new Set((db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map(c => c.name));
    for (const row of table(name)) {
      const keys = Object.keys(row).filter(key => columns.has(key));
      db.prepare(`INSERT INTO ${name} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
        .run(...keys.map(key => row[key] as never));
    }
  }
}

const flowIds = {
  remember: "fn-visits/progress/remember-progress",
  days: "fn-visits/progress/keep-progress-for",
  ads: "fn-visits/from-the-link/keep-ad-details-for-90-days",
  codes: "fn-visits/from-the-link/apply-codes-from-the-link-promo-coupon-ref",
};

function unexpected(): never { throw new Error("Untouched control was collected"); }

describe.skipIf(!hasSnapshot)("walk Flow settings on the stored walk record (prod snapshot 3, quote 16)", () => {
  it("passes conformance check 4 on the walk and walk-fit Flow records; an empty sample is what refused them", () => {
    const base = { catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [] };
    const stored = [WALK, WALKFIT].map(quote => ({ area: "flow", json: area(quote, "flow") }));
    const problems = checkConformance({ ...base, liveQuoteAreas: stored });
    expect(problems, formatProblems(problems)).toEqual([]);
    // The coverage run passes no quote-area records. Check 4 once edited {} there — a record the Flow GET never
    // returns — and refused each Flow control for the missing version. INT-M19 gate fix (INT-F7j d7642af5): the
    // empty fallback is now the real GET's { v: 1 } with one saved link, so the empty sample refuses none of them.
    const empty = checkConformance(base).filter(problem => Object.values(flowIds).includes(problem.control ?? ""));
    expect(empty, formatProblems(empty)).toEqual([]);
  });

  let db: SqliteDb;
  let environment: ReturnType<typeof env>;
  const url = "/api/admin/leadgen/dyn/l12/flow?quote_id=" + WALK;
  beforeEach(() => {
    db = createDb();
    loadSnapshot(db);
    environment = env(db);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });
  const raw = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'flow'")
    .get(WALK) as { json: string }).json;
  async function open() {
    const response = await admin.request(url, {}, environment);
    expect(response.status).toBe(200);
    return (await response.json() as { settings: Record<string, unknown> }).settings;
  }
  async function put(record: unknown) {
    const response = await admin.request(url, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(record),
    }, environment);
    expect(response.status, await response.text()).toBe(200);
  }

  it("opens and saves the walk's Flow record without a database write or a byte change", async () => {
    const before = raw();
    expect(before).toBe(area(WALK, "flow"));
    const record = await open();
    expect(JSON.stringify(record)).toBe(before);
    const sql = vi.spyOn(db, "prepare");
    const result = collect(load(record, { live: true }), spec.bindings, unexpected, unexpected);
    expect(result).toMatchObject({ changed: false, paths: [] });
    await put(result.record);
    expect(sql.mock.calls.filter(([query]) => /\b(?:INSERT|UPDATE|DELETE)\b/i.test(query))).toEqual([]);
    expect(raw()).toBe(before);
  });

  const walk = () => JSON.parse(area(WALK, "flow")) as Record<string, unknown> & { links: Row[]; remember: Row };
  const without = (key: string) => { const next = walk(); delete next[key]; return next; };
  const edits = [
    { id: flowIds.remember, input: false, path: "remember", expected: () => without("remember") },
    { id: flowIds.days, input: 31, path: "remember.days", expected: () => ({ ...walk(), remember: { days: 31 } }) },
    { id: flowIds.ads, input: false, path: "ads", expected: () => without("ads") },
    { id: flowIds.codes, input: false, path: "codes", expected: () => without("codes") },
  ];

  it.each(edits)("saves only $path when $id is edited on the walk's record", async ({ id, input, path, expected }) => {
    const record = await open();
    const binding = spec.bindings[id];
    if (binding?.kind !== "scalar" || binding.owner !== "quote-area:flow") throw new Error("Missing Flow scalar for " + id);
    const state = load(record, { live: true });
    touch(state, id);
    const result = collect(state, { [id]: { ...binding, row: 1 } }, read => {
      expect(read).toBe(id);
      return input;
    }, unexpected);
    expect(result.changed).toBe(true);
    expect(result.paths).toEqual([path]);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected()));
    await put(result.record);
    expect(raw()).toBe(JSON.stringify(expected()));
  });
});

const condition = "fn-popups/when/condition-for-a-condition-is-true";
const onlyWhen = "fn-popups/when/only-when";

function change(control: MiniNode, value: string) {
  control.value = value;
  control.fire("change");
}

function editorDocument(html: string) {
  const document = miniDocument(html);
  const createElement = document.createElement;
  const withDispatch = (node: MiniNode) => Object.assign(node, {
    dispatchEvent(event: { type: string; detail?: unknown }) { return !node.fire(event.type, event).defaultPrevented; },
  });
  document.root.all().forEach(withDispatch);
  return Object.assign(document, {
    createElement: (tag: string) => withDispatch(createElement(tag)),
    createEvent: () => ({
      type: "", detail: undefined as unknown,
      initEvent(type: string) { this.type = type; },
      initCustomEvent(type: string, _b: boolean, _c: boolean, detail: unknown) { this.type = type; this.detail = detail; },
    }),
  });
}

describe.skipIf(!hasSnapshot)("walk Pop-ups condition through the covered Pop-ups panel (prod snapshot 3)", () => {
  let db: SqliteDb;
  let environment: ReturnType<typeof env>;
  beforeEach(() => {
    db = createDb();
    loadSnapshot(db);
    environment = env(db);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });
  const raw = (quote: number) => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'popups'")
    .get(quote) as { json: string }).json;
  const request = (url: string, init?: RequestInit) => admin.request(url, init, environment);
  const host = () => Object.values(spec.bindings).find((b): b is WidgetBinding => b.kind === "widget" && b.covers.includes(condition));

  it("covers Condition and Only when with the Pop-ups panel binding instead of leaving them pending", () => {
    const binding = host();
    expect(binding).toMatchObject({ widget: "funnel-board", owner: "quote-area:popups", config: { selector: "[data-l7-quote]" } });
    expect(binding!.covers).toContain(onlyWhen);
    expect(spec.pending).not.toContain(condition);
    expect(spec.pending).not.toContain(onlyWhen);
  });

  async function openTab(quote: number) {
    const publicId = String(table("leadgen_quotes").find(row => row.id === quote)!.public_id);
    const html = await (await request("/admin/leadgen/quotes/" + publicId + "/edit")).text();
    // The real editor page ships the shared rules builder that the condition editor mounts (window.lgRulesBuilder).
    expect(html).toContain(RULES_BUILDER_SCRIPT.slice(-400));
    const document = editorDocument(html);
    const panel = document.querySelector(String(host()?.config?.selector ?? "[data-l7-quote]"))!;
    expect(panel).toBeTruthy();
    const fetch = vi.fn(request);
    runInNewContext(RULES_BUILDER_SCRIPT + popupsQuoteTab.script!, { document, window: {}, fetch });
    const save = panel.querySelector("[data-l7-save]")!;
    // INT-M19 gate fix (INT-F10 9a3a7d73): Save stays off until a change, so the rule fields are the loaded signal.
    await vi.waitFor(() => expect(panel.querySelector("[data-l7-fields]")!.disabled).toBe(false));
    const saveRules = async () => {
      save.click();
      await vi.waitFor(() => expect(panel.querySelector("[data-l7-status]")!.textContent).toBe("Saved"));
    };
    // INT-M19 gate fix (INT-F10 9a3a7d73): an untouched Save stays off and sends no request.
    const saveUnchanged = async () => {
      const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT").length;
      const before = puts();
      expect(save.disabled).toBe(true);
      save.click();
      await Promise.resolve();
      expect(puts()).toBe(before);
    };
    return { panel, box: panel.querySelector("#lg-l7-cond")!, saveRules, saveUnchanged };
  }

  it.each([WALK, WALKFIT])("quote %i: open, open the condition editor, Done and Save keep the stored rules byte-identical", async quote => {
    const before = raw(quote);
    expect(before).toBe(area(quote, "popups"));
    const ui = await openTab(quote);
    const rule = (JSON.parse(before) as { rules: Row[] }).rules.find(r => (r.trigger as Row).kind === "condition")!;
    const row = ui.panel.querySelector(`[data-l7-rule="${rule.id}"]`)!;
    const set = row.querySelector("[data-l7-trigger-set]")!;
    expect(set.disabled).toBe(false);
    set.click();
    expect(ui.box.hidden).toBe(false);
    ui.box.querySelector("[data-l7-cond-done]")!.click();
    await ui.saveUnchanged();
    expect(raw(quote)).toBe(before);
  });

  it("walk: edits only the back-from-payment rule's trigger.condition through the condition editor", async () => {
    const before = raw(WALK);
    const ui = await openTab(WALK);
    const row = ui.panel.querySelector('[data-l7-rule="ug7zjtjk"]')!;
    expect(row.querySelector("[data-l7-trigger-summary]")!.textContent).not.toBe("");
    row.querySelector("[data-l7-trigger-set]")!.click();
    // The operator picks the field, the comparison and the answer (Came back from payment … is No).
    const field = ui.box.querySelector(".lg-rb-field")!;
    expect(field.querySelectorAll("option").map(o => o.textContent)).toContain("Came back from payment without paying");
    change(field, "dyn:l9:back_from_payment");
    change(ui.box.querySelector(".lg-rb-op")!, "eq");
    const answer = ui.box.querySelector(".lg-rb-answer")!;
    change(answer, answer.querySelectorAll("option").find(o => o.textContent === "No")!.value);
    ui.box.querySelector("[data-l7-cond-done]")!.click();
    await ui.saveRules();
    const expected = JSON.parse(before) as { rules: Row[] };
    expected.rules[1] = { ...expected.rules[1], trigger: { kind: "condition",
      condition: { when: "dyn:l9:back_from_payment", op: "eq", value: "no" } } };
    expect(raw(WALK)).toBe(JSON.stringify(expected));
  });
});
