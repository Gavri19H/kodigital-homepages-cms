import { panelNote } from "../src/admin/leadgen/studio/messages";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONDITION_CONVERSION_SCRIPT } from "../src/admin/leadgen/dynamic/l7/condition-editor";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { parseStoredConditions, RULES_BUILDER_OPS, RULES_BUILDER_SCRIPT, serializeRows } from "../src/admin/leadgen/ui-rules-builder";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as popups from "../src/public/leadgen/dynamic/l7";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider, registerDynVariableSource,
} from "../src/public/leadgen/dynamic/registry";
import { conditionMet } from "../src/public/leadgen/runtime/dependencies";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type RuntimeCondition = Parameters<typeof conditionMet>[0];

describe("rules builder and pop-up condition storage", () => {
  const convert = runInNewContext(CONDITION_CONVERSION_SCRIPT + "\n;({toBuilderConditions, fromBuilderConditions})") as {
    toBuilderConditions(stored: unknown): { groups: unknown[] } | null;
    fromBuilderConditions(builder: { groups: unknown[] }, match?: "any" | "all"): RuntimeCondition | undefined;
  };

  const operators = [
    { ui: "eq", op: "eq", value: false }, { ui: "neq", op: "neq", value: "guest" },
    { ui: "gt", op: "gt", value: 0 }, { ui: "lt", op: "lt", value: -2 },
    { ui: "gte", op: "gte", value: 1.5 }, { ui: "lte", op: "lte", value: 0 },
    { ui: "range", op: "range", from: 0, to: 30 },
    { ui: "in", op: "in", values: [false, 0, "member"] }, { ui: "not_in", op: "not_in", values: ["0", true] },
    { ui: "is_empty", op: "eq", value: "" }, { ui: "not_empty", op: "neq", value: "" },
  ];

  it("round-trips every operator through the CMS parser and serializer without changing value types", () => {
    expect(operators.map(test => test.ui).sort()).toEqual(RULES_BUILDER_OPS.map(meta => meta.ui).sort());
    for (const { ui, ...predicate } of operators) {
      const stored = { when: "response", ...predicate };
      const builder = convert.toBuilderConditions(stored);
      expect(builder, ui).toEqual({ groups: [{ field: "response", ...predicate }] });
      const parsed = parseStoredConditions(builder);
      if (!parsed.ok) throw new Error(parsed.reason);
      expect(parsed.rows[0]?.op).toBe(ui);
      expect(convert.fromBuilderConditions(JSON.parse(serializeRows(parsed.rows))), ui).toEqual(stored);
    }
    expect(convert.fromBuilderConditions({ groups: [] })).toBeUndefined();
  });

  it("preserves '+ or', same-field alternatives, and the top-level match across storage and reopening", () => {
    const groups = [
      { field: "member", op: "eq", value: true, or_group: "g1" },
      { field: "paid", op: "gt", value: 0, or_group: "g1" },
      { field: "region", op: "eq", value: "CA" },
      { field: "region", op: "eq", value: "NY" },
    ];
    for (const match of ["all", "any"] as const) {
      const condition = convert.fromBuilderConditions({ groups }, match)!;
      const reopened = convert.toBuilderConditions(condition);
      expect(reopened).not.toBeNull();
      const again = convert.fromBuilderConditions(reopened!, match)!;
      for (const member of [true, false]) {
        for (const paid of [0, 10]) {
          for (const region of ["CA", "NY", "MA"]) {
            const values = { member, paid, region };
            const first = member || paid > 0;
            const second = region === "CA" || region === "NY";
            const expected = match === "all" ? first && second : first || second;
            expect(conditionMet(condition, values)).toBe(expected);
            expect(conditionMet(again, values)).toBe(expected);
          }
        }
      }
    }
  });
});

const id = 17;
const publicId = mintPublicId("quote");
const popup = mintPublicId("section");
const settingsUrl = "/api/admin/leadgen/dyn/l7/settings?quote=" + publicId;
const variablesUrl = "/api/admin/leadgen/dyn/variables?quote_id=" + publicId;
const field = "membership_status";
const condition = { when: field, op: "eq", value: "member" };
const customer = "dyn:l11:customer";
const timer = "timer:offer";
const timerLabel = "Offer timer";

function rule(ruleId: string, trigger: PopupRule["trigger"]): PopupRule {
  return { id: ruleId, popup, trigger, where: [], once: false };
}

function change(control: MiniNode, value: string) {
  control.value = value;
  expect(control.value).toBe(value);
  control.fire("change");
}

function pickAnswer(box: MiniNode, key: string, label: string) {
  change(box.querySelector(".lg-rb-field")!, key);
  change(box.querySelector(".lg-rb-op")!, "eq");
  const answer = box.querySelector(".lg-rb-answer")!;
  const option = answer.querySelectorAll("option").find(item => item.textContent === label);
  expect(option, label).toBeDefined();
  change(answer, option!.value);
}

function button(container: MiniNode, name: RegExp): MiniNode {
  const candidates = container.querySelectorAll("button").filter(node =>
    !node.closest("[hidden]") && name.test(node.getAttribute("aria-label") ?? node.textContent.trim()));
  expect(candidates.map(node => node.textContent), String(name)).toHaveLength(1);
  return candidates[0]!;
}

// The shared script emits real DOM input/change events on its hidden output.
// Connect that DOM interface to mini-dom's existing bubbling event dispatcher.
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
      initCustomEvent(type: string, _bubbles: boolean, _cancelable: boolean, detail: unknown) {
        this.type = type;
        this.detail = detail;
      },
    }),
  });
}

describe("Pop-ups tab trigger pickers", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;
  let screen: string;

  beforeEach(async () => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, popups]);
    const db = bindings.DB;
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
      .bind(id, publicId).run();
    await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, ?, 'Funnel')")
      .bind(mintPublicId("funnel"), id).run();
    await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)")
      .bind(mintPublicId("funnel_variant")).run();
    screen = mintPublicId("section");
    const question = { type: "ButtonAnswerGroup", question_id: "member", question_key: "membership",
      internal_field: field, answer_type: "enum", props: { label: "Are you already a member?" },
      choices: [{ value: "new", label: "New visitor" }, { value: "member", label: "Already a member" },
        { value: "0", label: "No membership" }] };
    for (const [section, mode, components, variant, owner, position] of [
      [screen, null, [question], null, id, 0],
      [mintPublicId("section"), "screen", [{ type: "FreeTextQuestion", internal_field: "state", props: { label: "Your home state" } }], 1, null, 0],
      [popup, "popup", [{ type: "FreeTextQuestion", internal_field: "popup_only" }], 1, null, 1],
    ] as const) {
      await db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
        VALUES (?, 'Section', 'quote_funnel', 'life', 'Details', ?, ?)`)
        .bind(section, JSON.stringify({ components }), mode).run();
      await db.prepare(`INSERT INTO leadgen_funnel_variant_sections (section_id, variant_id, quote_id, position)
        SELECT id, ?, ?, ? FROM leadgen_sections WHERE public_id = ?`).bind(variant, owner, position, section).run();
    }
  });

  afterEach(() => {
    sqlite.close();
    __resetDynamicRegistryForTests();
  });

  const request = (url: string, init?: RequestInit) => admin.request(url, init, bindings);
  async function put(rules: PopupRule[]) {
    return request(settingsUrl, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules }) });
  }
  async function storedRules() {
    const response = await request(settingsUrl);
    expect(response.status).toBe(200);
    return ((await response.json()) as { rules: PopupRule[] }).rules;
  }
  async function openTab() {
    const response = await request("/admin/leadgen/quotes/" + publicId + "/edit?inspector=1"); // the older editor: its own script
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html.split(RULES_BUILDER_SCRIPT)).toHaveLength(2);
    expect(html.indexOf((popupsQuoteTab.classicScript ?? popupsQuoteTab.script!))).toBeGreaterThan(html.indexOf(RULES_BUILDER_SCRIPT));
    const document = editorDocument(html);
    const panel = document.querySelector('[data-panel="dyn-popups"]')!;
    panel.hidden = false;
    const box = panel.querySelector("#lg-l7-cond")!;
    expect(box.hidden).toBe(true);
    expect(box.querySelectorAll("#lg-rules-builder-root")).toHaveLength(1);
    expect(panel.querySelectorAll("#lg-l7-cond-input")).toHaveLength(1);
    const fetch = vi.fn(request);
    runInNewContext(RULES_BUILDER_SCRIPT + (popupsQuoteTab.classicScript ?? popupsQuoteTab.script!), { document, window: { __studio: { messages: { panelNote } } }, fetch });
    const save = panel.querySelector("[data-l7-save]")!;
    // Loaded once the rule fields are on (INT-F10: Save itself stays off until a change).
    await vi.waitFor(() => expect(save.closest("[data-l7-quote]")!.querySelector("[data-l7-fields]")!.disabled).toBe(false));
    const rows = () => panel.querySelectorAll("[data-l7-rule]");
    const saveRules = async () => {
      save.click();
      await vi.waitFor(() => expect(panel.querySelector("[data-l7-status]")!.textContent).toBe("Saved"));
      return storedRules();
    };
    // INT-F10 ruling: no-op save writes nothing — an untouched Save stays off and sends no request.
    const saveUnchanged = async () => {
      const puts = fetch.mock.calls.filter(([, init]) => init?.method === "PUT").length;
      expect(save.disabled).toBe(true);
      save.click();
      await Promise.resolve();
      expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(puts);
      return storedRules();
    };
    return { panel, box, rows, saveRules, saveUnchanged, fetch };
  }

  it("opens the shared builder when When changes, then saves the chosen question and answer without Done", async () => {
    registerDynRuleFieldProvider({ lane: "l11", async fields({ db, quoteId }) {
      const owner = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(quoteId).first<{ public_id: string }>();
      if (owner?.public_id !== publicId) return [];
      return [{ internal_field: customer, label: "Email is already a customer", group: "visitor",
        choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
        stored_choices: [{ stored: true, label: "Yes" }, { stored: false, label: "No" }] }];
    } });
    const ui = await openTab();
    button(ui.panel, /add a pop-up rule/i).click();
    const row = ui.rows()[0]!;
    change(row.querySelector('[name="popup"]')!, popup);
    change(row.querySelector('[name="kind"]')!, "condition");
    expect(ui.box.hidden).toBe(false);
    if (!ui.box.querySelector(".lg-rb-field")) button(ui.panel, /add condition/i).click();
    const fieldSelect = ui.box.querySelector(".lg-rb-field")!;
    const options = fieldSelect.querySelectorAll("option");
    expect(options.map(option => option.textContent)).toEqual(expect.arrayContaining([
      "Are you already a member?", "Your home state", "Email is already a customer", "Device",
    ]));
    expect(options.filter(option => option.value === "state")).toHaveLength(1);
    expect(options.map(option => option.value)).not.toContain("popup_only");
    expect(options.filter(option => !option.disabled && !option.hidden).map(option => option.value)).not.toContain("__lgcustom__");
    pickAnswer(ui.box, field, "Already a member");
    const where = row.querySelector(`input[value="${screen}"]`)!;
    where.checked = true;
    where.fire("change");
    const [saved] = await ui.saveRules();
    expect(saved).toMatchObject({ popup, where: [screen], trigger: { kind: "condition", condition } });
    if (saved?.trigger.kind !== "condition") throw new Error("Expected a saved condition trigger");
    expect(conditionMet(saved.trigger.condition as RuntimeCondition, { [field]: "new" })).toBe(false);
    expect(conditionMet(saved.trigger.condition as RuntimeCondition, { [field]: "member" })).toBe(true);
    button(row, /set condition/i).click();
    pickAnswer(ui.box, customer, "No");
    expect((await ui.saveRules())[0]?.trigger).toEqual({ kind: "condition", condition: { when: customer, op: "eq", value: false } });
  });

  it("stores the values a visitor's native select and choice buttons emit", async () => {
    const choices = [{ value: 0, label: "Zero" }, { value: 1, label: "One" }];
    const components = [
      { type: "DropdownQuestion", question_key: "level", internal_field: "level", answer_type: "enum",
        props: { label: "Level" }, choices },
      { type: "ButtonAnswerGroup", question_key: "tier", internal_field: "tier", answer_type: "string",
        props: { label: "Tier" }, choices },
    ];
    await bindings.DB.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
      .bind(JSON.stringify({ components }), screen).run();
    const ui = await openTab();
    button(ui.panel, /add a pop-up rule/i).click();
    const row = ui.rows()[0]!;
    change(row.querySelector('[name="popup"]')!, popup);
    change(row.querySelector('[name="kind"]')!, "condition");
    if (!ui.box.querySelector(".lg-rb-field")) button(ui.panel, /add condition/i).click();
    for (const [key, expected] of [["level", "0"], ["tier", 0]] as const) {
      if (ui.box.hidden) button(row, /set condition/i).click();
      pickAnswer(ui.box, key, "Zero");
      expect((await ui.saveRules())[0]?.trigger).toEqual({ kind: "condition", condition: { when: key, op: "eq", value: expected } });
    }
  });

  it("keeps an explicit number distinct from a listed text answer when the operator later adds another condition", async () => {
    const ui = await openTab();
    button(ui.panel, /add a pop-up rule/i).click();
    const row = ui.rows()[0]!;
    change(row.querySelector('[name="popup"]')!, popup);
    change(row.querySelector('[name="kind"]')!, "condition");
    if (!ui.box.querySelector(".lg-rb-field")) button(ui.box, /add condition/i).click();
    pickAnswer(ui.box, field, "No membership");
    change(ui.box.querySelector(".lg-rb-vtype")!, "number");
    const explicitNumber = { when: field, op: "eq", value: 0 };
    expect((await ui.saveRules())[0]?.trigger).toEqual({ kind: "condition", condition: explicitNumber });
    button(row, /set condition/i).click();
    button(ui.box, /add condition/i).click();
    const added = ui.box.querySelectorAll(".lg-rb-row")[1]!;
    change(added.querySelector(".lg-rb-field")!, "state");
    const state = ui.box.querySelectorAll(".lg-rb-row")[1]!.querySelector("input.lg-rb-value")!;
    state.value = "CA";
    state.fire("input");
    expect((await ui.saveRules())[0]?.trigger).toEqual({ kind: "condition", condition: {
      match: "all", conditions: [explicitNumber, { when: "state", op: "eq", value: "CA" }],
    } });
  });

  it("opens and finishes a stored group unchanged, and Cancel restores only that row's previous condition", async () => {
    const group = { match: "any", conditions: [condition, { when: "state", op: "in", values: ["CA", "NY"] }] };
    const original = [rule("first", { kind: "condition", condition: group }), rule("second", { kind: "condition", condition })];
    expect((await put(original)).status).toBe(200);
    const ui = await openTab();
    button(ui.rows()[0]!, /set condition/i).click();
    expect(ui.box.hidden).toBe(false);
    expect(ui.box.querySelectorAll(".lg-rb-field")).toHaveLength(2);
    button(ui.box, /^Done$/i).click();
    expect(ui.box.hidden).toBe(true);
    expect(ui.rows()[0]!.textContent).toContain("Are you already a member?");
    expect(ui.rows()[0]!.textContent).toContain("Already a member");
    expect(await ui.saveUnchanged()).toEqual(original);
    button(ui.rows()[1]!, /set condition/i).click();
    const answer = ui.box.querySelector(".lg-rb-answer")!;
    change(answer, answer.querySelectorAll("option").find(option => option.textContent === "New visitor")!.value);
    button(ui.box, /^Cancel$/i).click();
    expect(ui.box.hidden).toBe(true);
    expect(await ui.saveUnchanged()).toEqual(original);
  });

  it("preserves two required bounds on one field when the builder would otherwise show them as alternatives", async () => {
    const original = [rule("bounds", { kind: "condition", condition: { conditions: [
      { when: "count", op: "gt", value: 3 }, { when: "count", op: "lt", value: 9 },
    ] } })];
    expect((await put(original)).status).toBe(200);
    const ui = await openTab();
    const open = () => button(ui.rows()[0]!, /set condition/i).click();
    open();
    expect(ui.box.querySelector(".lg-rb-field")).toBeNull();
    button(ui.box, /^Done$/i).click();
    expect(await ui.saveUnchanged()).toEqual(original);
    open();
    button(ui.box, /replace condition/i).click();
    button(ui.box, /add condition/i).click();
    pickAnswer(ui.box, field, "Already a member");
    button(ui.box, /^Cancel$/i).click();
    expect(await ui.saveUnchanged()).toEqual(original);
  });

  it("offers only listed timers with their group labels and saves the selected timer ID", async () => {
    registerDynVariableSource({ lane: "l1", list: async () => [
      { id: "calc:offer", group: "Offers", label: "Price", valueType: "money" },
      { id: timer, group: "Offers", label: timerLabel, valueType: "number" },
      { id: "timer:sale", group: "Sales", label: "Sale deadline", valueType: "number" },
    ] });
    expect((await put([rule("sale", { kind: "timer_end", timer })])).status).toBe(200);
    const ui = await openTab();
    const row = ui.rows()[0]!;
    await vi.waitFor(() => expect(row.textContent).toContain("When Offer timer ends"));
    button(row, /set timer/i).click();
    const select = () => row.querySelectorAll("select").find(node => node.querySelector('option[value="timer:sale"]'));
    await vi.waitFor(() => expect(select()).toBeDefined());
    const picker = select()!;
    expect(picker.querySelectorAll("option").filter(option => option.value).map(option => [option.value, option.textContent]))
      .toEqual([[timer, timerLabel], ["timer:sale", "Sale deadline"]]);
    expect(picker.querySelectorAll("optgroup").map(node => node.getAttribute("label"))).toEqual(["Offers", "Sales"]);
    expect(ui.fetch.mock.calls.some(([path]) => path === variablesUrl)).toBe(true);
    change(picker, "timer:sale");
    expect(row.textContent).toContain("When Sale deadline ends");
    expect(await ui.saveRules()).toEqual([rule("sale", { kind: "timer_end", timer: "timer:sale" })]);
  });

  it("explains an empty timer list and preserves a well-formed unlisted timer through PUT and Save", async () => {
    const rules = [rule("condition", { kind: "condition", condition }), rule("sale", { kind: "timer_end", timer })];
    expect((await put(rules)).status).toBe(200);
    const ui = await openTab();
    const row = ui.rows()[1]!;
    button(row, /set timer/i).click();
    // contract C28, L10-02
    await vi.waitFor(() => expect(row.textContent).toContain("This funnel has no timers yet. Add one in Funnel › Variables."));
    expect(row.querySelector('option[value="timer:offer"]')).toBeNull();
    expect(await ui.saveUnchanged()).toEqual(rules);
    expect((await put([rule("bad", { kind: "timer_end", timer: "offer" })])).status).toBe(400);
  });
});
