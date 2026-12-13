// X2 root fix in the admin: a show rule on a calculation saved through the Section
// Studio stores its typed comparison number as a number (B4/ctl/J2.out.7 showed the
// released Studio saving `"value":"5.5"`, which the page never matches). Producer and
// consumer are real: the l1 rule-field provider reading the quote's saved Variables
// row, the served Studio island's own picker / collect / save functions, and the
// section create API.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { L1_AREA } from "../src/public/leadgen/dynamic/l1/area";
import { registerL1RuleFields } from "../src/public/leadgen/dynamic/l1/rules";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const target = { type: "FreeTextQuestion", question_id: "q_name", internal_field: "name", answer_type: "string" };
const section = { section_name: "Target date", activity: "quote_funnel", vertical: "life", headline_text: "Your date" };
const weeks = { op: "div", args: [{ op: "days_between", args: [{ date: "2026-12-08" }, { var: "answer:target" }] }, { num: 7 }] };
const minutes = { op: "trunc", args: [{ op: "div", args: [{ var: "timer:t1" }, { num: 60 }] }] };
const settings = {
  v: 1, samples: {},
  calcs: [
    { id: "c7", label: "Weeks to date", tree: weeks },
    { id: "c6", label: "Goal date", tree: { op: "add_weeks", args: [{ date: "2026-12-08" }, { num: 12 }] } },
    { id: "c2", label: "Timer minutes", tree: minutes },
  ],
  timers: [{ id: "t1", label: "Offer timer", start: "lgs_01JF100000000000000000000S", seconds: 600 }],
};
let db: SqliteDb;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register: registerL1RuleFields }]);
  db = createDb("0084");
  const d1 = env(db).DB;
  await d1.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Walk', 'quote_funnel', '[]')")
    .bind(mintPublicId("quote")).run();
  await d1.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (17, ?, ?)")
    .bind(L1_AREA, JSON.stringify(settings)).run();
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

type Surface = "cond" | "reqcond" | "continuecond";

// The served island through its metadata bootstrap, as dyn-f-rule-fields-studio.test.ts runs it.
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
      save: collectSection, issues: computeIssues
    };
    ` + marker), { document }) as {
    select(node: typeof target): void; nodes: (typeof target)[]; collect: Record<Surface, () => void>;
    save(): { content_json: string }; issues(): Array<{ message: string }>;
  };
  const control = (surface: Surface, key: string) => document.querySelector(`[data-inspector-${surface}="${key}"]`)!;
  return { ...controls, document, control };
}

it("saves a typed comparison on a calculation as a number and keeps a date or timer value as before", async () => {
  const ui = picker(await page(db, "/admin/leadgen/sections/new?inspector=1&quote_id=17"));
  const question = { ...target };
  ui.nodes.push(question);
  ui.select(question);
  const dynamic = ui.control("cond", "when").children.at(-1)!;
  expect(dynamic.children.map(o => o.value)).toEqual(["dyn:l1:calc_c7", "dyn:l1:calc_c6", "dyn:l1:calc_c2", "dyn:l1:timer_t1_ended"]);
  expect(ui.control("cond", "op").children.map(o => o.value)).toEqual(["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"]);

  // S17: Weeks to date is greater than 5.5.
  ui.control("cond", "when").value = "dyn:l1:calc_c7";
  ui.control("cond", "op").value = "gt";
  ui.collect.cond();
  ui.control("cond", "value").value = "5.5";
  ui.collect.cond();
  // A date result is not a number: the Studio keeps the date as typed.
  ui.control("reqcond", "when").value = "dyn:l1:calc_c6";
  ui.control("reqcond", "op").value = "eq";
  ui.collect.reqcond();
  ui.control("reqcond", "value").value = "2027-03-02";
  ui.collect.reqcond();
  // S38: Timer minutes is less than 2.
  ui.control("continuecond", "when").value = "dyn:l1:calc_c2";
  ui.control("continuecond", "op").value = "lt";
  ui.collect.continuecond();
  ui.control("continuecond", "value").value = "2";
  ui.collect.continuecond();

  expect(ui.issues()).toEqual([]);
  const created = await call(db, "POST", "/api/admin/leadgen/sections", { ...ui.save(), ...section });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const saved = created.json.content_json as { components: Array<Record<string, unknown>>; continue_visible_when: unknown };
  const node = saved.components.find(c => c.question_id === target.question_id)!;
  expect({
    show: node.conditional,
    required: (node.props as Record<string, unknown>).requiredWhen,
    continue: saved.continue_visible_when,
  }).toStrictEqual({
    show: { when: "dyn:l1:calc_c7", op: "gt", value: 5.5 },
    required: { when: "dyn:l1:calc_c6", op: "eq", value: "2027-03-02" },
    continue: { when: "dyn:l1:calc_c2", op: "lt", value: 2 },
  });
});

it("keeps the timer's has-ended rule a Yes / No choice saved as true or false", async () => {
  const ui = picker(await page(db, "/admin/leadgen/sections/new?inspector=1&quote_id=17"));
  const question = { ...target };
  ui.nodes.push(question);
  ui.select(question);
  ui.control("cond", "when").value = "dyn:l1:timer_t1_ended";
  ui.collect.cond();
  const choice = ui.control("cond", "value-enum");
  expect(choice.children.map(o => [o.value, o.textContent])).toEqual([["true", "Yes"], ["false", "No"]]);
  choice.value = "true";
  ui.collect.cond();
  const created = await call(db, "POST", "/api/admin/leadgen/sections", { ...ui.save(), ...section });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const node = (created.json.content_json as { components: Array<Record<string, unknown>> }).components
    .find(c => c.question_id === target.question_id)!;
  expect(node.conditional).toStrictEqual({ when: "dyn:l1:timer_t1_ended", op: "eq", value: true });
});
