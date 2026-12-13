import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider, registerDynServerRuleEvaluator,
} from "../src/public/leadgen/dynamic/registry";
import { EVENT_PART_ENTER, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN, GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const newPage = "/admin/leadgen/sections/new";
const sectionApi = "/api/admin/leadgen/sections";
const purchased: RuleBuilderField = {
  internal_field: "dyn:l9:has_purchased", label: "Has purchased", group: "visitor",
  stored_choices: [{ label: "Already purchased", stored: true }, { label: "No purchase yet", stored: false }],
};
const startTime: RuleBuilderField = { internal_field: "dyn:l1:start", label: "Start time", group: "question", input: "time" };
const target = { type: "FreeTextQuestion", question_id: "q_name", internal_field: "name", answer_type: "string" };
const section = { section_name: "Customer", activity: "quote_funnel", vertical: "life", headline_text: "Your name" };
let db: SqliteDb;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb("0084");
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

it("exports the event and global names used across dynamic lanes", () => {
  expect([EVENT_PART_ENTER, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN, GLOBAL_TEXT]).toEqual([
    "lg:part-enter", "__LG_DYN_ACCOUNT__", "__LG_DYN_TEST_TOKEN__", "__LG_DYN_TEXT__",
  ]);
});

it("keeps the complete Studio page byte-identical when providers return no fields", async () => {
  const original = await page(db, newPage + "?inspector=1");
  const fields = vi.fn(async () => []);
  registerDynRuleFieldProvider({ lane: "l1", fields });
  expect(Buffer.from(await page(db, newPage + "?inspector=1&quote_id=17")).equals(Buffer.from(original))).toBe(true);
  expect(fields).toHaveBeenCalledWith({ db: expect.anything(), quoteId: 17 });
});

it("awaits every provider with the current quote or zero, including links from the quote editor", async () => {
  const bindings = env(db);
  const quote = mintPublicId("quote");
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Health', 'quote_funnel', '[]')").run(quote);
  const fields = vi.fn(async () => [purchased]);
  registerDynRuleFieldProvider({ lane: "l9", fields });
  registerDynRuleFieldProvider({ lane: "l1", fields: async ({ quoteId }) => quoteId ? [{ ...startTime, label: "Before < noon" }] : [] });
  const quoteUrl = "https://cms.example/admin/leadgen/quotes/" + quote + "/edit?tab=funnel";
  for (const [query, referer, expected] of [
    ["", undefined, 0], ["?quote_id=17", undefined, 17], ["?quote_id=" + quote, undefined, 17],
    ["", quoteUrl, 17], ["", quoteUrl.replace("cms.example", "other.example"), 0],
  ] as const) {
    const res = await admin.request("https://cms.example" + newPage + query, { headers: referer ? { referer } : {} }, bindings);
    expect(res.status).toBe(200);
    const doc = miniDocument(await res.text());
    const meta = doc.getElementById("lg-studio-meta")!.textContent;
    expect(JSON.parse(meta).dyn_rule_fields).toEqual(expected ? [purchased, { ...startTime, label: "Before < noon" }] : [purchased]);
    expect(meta).not.toContain("Before < noon");
    expect(doc.getElementById("lg-section-editor")!.getAttribute("data-lg-quote-id")).toBe(expected ? String(expected) : null);
    expect(fields).toHaveBeenLastCalledWith({ db: bindings.DB, quoteId: expected });
  }
});

type Surface = "cond" | "reqcond" | "continuecond";

// Run the served island through its metadata bootstrap. Exercise its real picker,
// collection and serialization functions without starting the canvas preview.
function picker(html: string) {
  const document = miniDocument(html);
  const served = document.querySelectorAll("script").at(-1)!.textContent;
  const start = served.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
  expect(start).toBeGreaterThanOrEqual(0);
  const script = served.slice(start);
  const marker = "  var ROLE_VALUES =";
  expect(script).toContain(marker);
  const controls = runInNewContext(script.replace(marker, `
    afterModelChange = function () {};
    return {
      select: function (node) {
        selectedQuestionId = node.question_id;
        populateConditional(node);
        populateRequiredWhen(node);
        populateContinueVisibility();
      },
      nodes: state.content.components,
      collect: { cond: collectConditional, reqcond: collectRequiredWhen, continuecond: collectContinueVisibility },
      save: collectSection, reopen: reopenQuery, issues: computeIssues
    };
    ` + marker), { document }) as {
    select(node: typeof target): void; nodes: (typeof target)[]; collect: Record<Surface, () => void>;
    save(): { content_json: string }; reopen(): string; issues(): Array<{ message: string }>;
  };
  const control = (surface: Surface, key: string) => document.querySelector(`[data-inspector-${surface}="${key}"]`)!;
  return { ...controls, document, control };
}

it("picks, saves and reopens provider values on show-when, required-when and Continue visibility", async () => {
  registerDynRuleFieldProvider({ lane: "l9", fields: async () => [purchased] });
  const plan: RuleBuilderField = {
    internal_field: "dyn:l1:plan", label: "Plan", group: "question",
    stored_choices: [{ label: "Free", stored: 0 }, { label: "Annual", stored: "001" }],
  };
  registerDynRuleFieldProvider({ lane: "l1", fields: async ({ quoteId }) => quoteId === 17 ? [plan, startTime] : [] });
  for (const lane of ["l9", "l1"] as const) {
    registerDynServerRuleEvaluator({ lane, prefix: "dyn:" + lane + ":", value: () => undefined });
  }
  const ui = picker(await page(db, newPage + "?inspector=1&quote_id=17"));
  const question = { ...target };
  ui.nodes.push(question);
  ui.select(question);
  const surfaces = ["cond", "reqcond", "continuecond"] as const;
  for (const surface of surfaces) {
    const when = ui.control(surface, "when");
    const group = when.children.at(-1)!;
    expect([when.hidden, group.tagName, group.getAttribute("label")]).toEqual([false, "OPTGROUP", "Dynamic"]);
    expect(group.children.map(o => [o.value, o.textContent])).toEqual([purchased, plan, startTime].map(f => [f.internal_field, f.label]));
    expect(when.children.slice(0, -1).map(o => o.value)).toEqual(surface === "continuecond" ? ["", "name"] : [""]);
    expect(ui.control(surface, "op").children.map(o => o.value)).toEqual(["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"]);
  }
  for (const key of ["rules", "reqcond", "continuecond"]) {
    expect(ui.document.querySelector(`[data-${key}-source-empty-hint]`)!.hidden).toBe(true);
  }

  ui.control("cond", "when").value = purchased.internal_field;
  ui.collect.cond();
  const choice = ui.control("cond", "value-enum");
  expect(choice.hidden).toBe(false);
  expect(choice.children.map(o => [o.value, o.textContent])).toEqual([["true", "Already purchased"], ["false", "No purchase yet"]]);
  choice.value = "false";
  ui.collect.cond();
  expect(ui.document.querySelector("[data-cond-sentence]")!.textContent).toBe("Show this question when Has purchased is No purchase yet");
  ui.control("reqcond", "when").value = plan.internal_field;
  ui.control("reqcond", "op").value = "in";
  ui.control("reqcond", "values").value = "0, 001";
  ui.collect.reqcond();
  ui.control("continuecond", "when").value = startTime.internal_field;
  ui.control("continuecond", "op").value = "gte";
  ui.control("continuecond", "value").value = "0930";
  ui.collect.continuecond();

  expect(ui.issues()).toEqual([]);
  const payload = ui.save();
  const created = await call(db, "POST", sectionApi, { ...payload, ...section });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  expect(created.json.content_json).toMatchObject({
    components: expect.arrayContaining([expect.objectContaining({
      question_id: target.question_id, conditional: { when: purchased.internal_field, op: "eq", value: false },
      props: { requiredWhen: { when: plan.internal_field, op: "in", values: [0, "001"] } },
    })]),
    continue_visible_when: { when: startTime.internal_field, op: "gte", value: 930 },
  });
  const reopened = picker(await page(db, "/admin/leadgen/sections/" + created.json.public_id + "/edit" + ui.reopen() + "&inspector=1"));
  reopened.select(reopened.nodes.find(n => n.question_id === target.question_id)!);
  expect(surfaces.map(surface => reopened.control(surface, "when").value)).toEqual([purchased.internal_field, plan.internal_field, startTime.internal_field]);
  expect(reopened.control("cond", "value-enum").value).toBe("false");
  expect(reopened.control("reqcond", "values").value).toBe("0, 001");
  expect(reopened.control("continuecond", "value").value).toBe("930");
});

it("validates nested rules synchronously by evaluator prefix and preserves native field and operator errors", () => {
  const fields = vi.fn(async () => [purchased]);
  const value = vi.fn(() => undefined);
  registerDynRuleFieldProvider({ lane: "l9", fields });
  const check = (when: string, op = "eq") => validateSectionContent({
    components: [{ ...target, conditional: { match: "all", conditions: [{ match: "any", conditions: [{ when, op, value: false }] }] } }],
  }).errors;
  const path = "components[0].conditional.conditions[0].conditions[0]";
  expect(check(purchased.internal_field)).toMatchObject([{ code: "conditional_unknown_field", path: path + ".when" }]);
  registerDynServerRuleEvaluator({ lane: "l9", prefix: "dyn:l9:", value });
  expect(check("dyn:l9:unlisted")).toEqual([]);
  expect(check("dyn:l90:has_purchased")).toMatchObject([{ code: "conditional_unknown_field", path: path + ".when" }]);
  expect(check("missing")).toMatchObject([{ code: "conditional_unknown_field", path: path + ".when" }]);
  expect(check("name")).toEqual([]);
  expect(check(purchased.internal_field, "invalid")).toMatchObject([{ code: "conditional_invalid", path: path + ".op" }]);
  expect(fields).not.toHaveBeenCalled();
  expect(value).not.toHaveBeenCalled();
});

it("allows a Section show-when rule on a grouped question while checking its sibling answer dependencies", () => {
  registerDynServerRuleEvaluator({ lane: "l9", prefix: "dyn:l9:", value: () => undefined });
  const check = (when: string) => validateSectionContent({ components: [
    { ...target, question_id: "q_outside", internal_field: "outside" },
    { type: "QuestionGrid", question_id: "q_group", children: [
      { ...target, question_id: "q_sibling", internal_field: "sibling" },
      { ...target, conditional: { match: "all", conditions: [
        { when, op: "eq", value: false }, { when: "sibling", op: "eq", value: "ready" },
      ] } },
    ] },
  ] }).errors.map(e => e.code);
  expect(check(purchased.internal_field)).toEqual([]);
  expect(check("outside")).toEqual(["question_grid_conditional_scope"]);
  expect(check("dyn:l90:unknown")).toContain("conditional_unknown_field");
});
