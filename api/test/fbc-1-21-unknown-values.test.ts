import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { rawCodes, RULES, unknownValues } from "../src/admin/leadgen/dynamic/check/codes";
import type { CheckModel, CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import { parseJsonColumn } from "../src/admin/leadgen/offers-handlers";
import type { L1Calc, L1Timer } from "../src/public/leadgen/dynamic/l1/area";
import { findUnknownCodes } from "../src/public/leadgen/dynamic/l1/codes";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Quote = Id & { quote_name: string; funnels: Array<Id & { variants: Id[] }> };
let db: SqliteDb;
let quote: Quote;

async function request<T = Id>(method: string, path: string, body: unknown, expected = 200): Promise<T> {
  const { status, json } = await call(db, method, "/api/admin/leadgen" + path, body);
  expect(status, method + " " + path + " " + JSON.stringify(json).slice(0, 1000)).toBe(expected);
  return json as T;
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = createDb();
  quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Unknown value checks", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: saved values, spans, Flow fields and pop-up rules are newer-engine features
});
afterEach(() => db.close());

const part = (qid: string, text: string, spans?: Record<string, { var: string }>) => ({
  type: "TextBlock", question_id: qid, props: { text, ...(spans && { dyn: { vars: { spans } } }) },
});
const question = { type: "TwoButtonYesNo", question_id: "covered", question_key: "coverage_answer",
  internal_field: "has_coverage", answer_type: "boolean" };
const price: L1Calc = { id: "c1", label: "Price", tree: { num: 12 } };
const condition = (when: string, value: string | number | boolean = "yes") => ({ when, op: "eq", value });
const group = (...conditions: unknown[]) => ({ match: "all", conditions });

function section(name: string, components: unknown[], fields: Record<string, unknown> = {}) {
  return request("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", content_json: { components }, ...fields }, 201);
}
function edit(s: Id, components: unknown[], fields: Record<string, unknown> = {}) {
  return request("PATCH", "/sections/" + s.public_id, { content_json: { components }, ...fields });
}
function place(...sections: Id[]) {
  return request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
    sections: sections.map((s, position) => ({ section_id: s.id, position })),
  });
}
function values(calcs: L1Calc[], timers: L1Timer[], expected = 200) {
  return request("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, { v: 1, calcs, timers, samples: {} }, expected);
}
function flow(screens: unknown[], expected = 200) {
  return request("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens }, expected);
}
function popups(rules: unknown[]) {
  return request("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules });
}

// All placements, parts, section spans and area settings come back from the writers' stored rows.
function storedModel(): CheckModel {
  const rows = db.prepare(`
    SELECT s.public_id AS section, s.section_name AS sectionName, s.content_json, s.dyn_json,
      s.display_mode AS displayMode, s.continue_mode AS continueMode, p.position, p.page_id AS pageId,
      f.public_id AS funnel, v.public_id AS variant
    FROM leadgen_sections s LEFT JOIN leadgen_funnel_variant_sections p ON p.section_id = s.id
    LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE p.quote_id = ? OR f.quote_id = ? OR s.display_mode = 'popup' ORDER BY s.id, p.position
  `).all(quote.id, quote.id) as Array<Pick<CheckScreen, "section" | "sectionName" | "displayMode" | "continueMode" |
    "pageId" | "funnel" | "variant"> & { position: number | null; content_json: string; dyn_json: string | null }>;
  const screens: CheckScreen[] = rows.map(({ content_json, dyn_json, position, ...s }) => ({
    ...s, position: position ?? 0, page: s.displayMode === "popup" ? "popup" : s.variant ? "funnel" : "shared",
    nodes: JSON.parse(content_json).components, dyn: parseJsonColumn(dyn_json) as CheckScreen["dyn"],
    timing: null, continuePlacement: null,
  }));
  const areas = db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ?")
    .all(quote.id) as Array<{ area: string; json: string }>;
  return { quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name }, live: false, funnels: [], screens,
    areas: Object.fromEntries(areas.map(row => [row.area, parseJsonColumn(row.json)])) };
}

const check = (model = storedModel()) => unknownValues(model, { db: env(db).DB });

it("finds saved part and section spans after removing their definitions, with one row per value and location", async () => {
  await markNewerEngine(db); // CR-S2-6: saved values (calculations, timers) are newer-engine features
  const s = await section("Renewal", [part("intro", "Renewal price")]);
  await place(s);
  const timer: L1Timer = { id: "t1", label: "Deadline", start: s.public_id, seconds: 60 };
  await values([price], [timer]);
  await values([], []);
  const text = "Today {{v:today}}, renews at {{v:price}} {{ minv:s1}}";
  await edit(s, [{ type: "Stack", question_id: "details", children: [
    part("amount", "Renewal price", { amount: { var: "calc:c1" }, also_amount: { var: "calc:c1" } }),
    part("terms", text, { today: { var: "ready:today" }, price: { var: "calc:c1" }, alias: { var: "calc:c1" } }),
  ] }], { subheadline_text: "Ends in {{v:clock}}", dyn: { vars_section: { spans: { clock: { var: "timer:t1" } } } } });

  expect(RULES).toEqual([rawCodes, unknownValues]);
  const model = storedModel();
  const ctx = { db: env(db).DB };
  const rawFindings = findUnknownCodes(text, key => key === "today").map(({ token, index }) => ({
    rule: "raw_code", level: "block", section: s.public_id, qid: "terms", tab: "content",
    key: `raw_code.${s.public_id}.terms.${index}`, message: `“${token}” is not a known value`,
  }));
  expect(rawFindings).toHaveLength(2);
  expect(await rawCodes(model, ctx)).toEqual(rawFindings);
  expect(await check(model)).toEqual([
    { rule: "unknown_value", level: "block", section: s.public_id, tab: "content",
      key: `unknown_value.text.${s.public_id}.timer:t1`, message: "“timer:t1” is not a known value in the text" },
    { rule: "unknown_value", level: "block", section: s.public_id, qid: "amount", tab: "content",
      key: `unknown_value.text.${s.public_id}.amount.calc:c1`, message: "“calc:c1” is not a known value in the text" },
  ]);
  expect(await rawCodes(model, ctx)).toEqual(rawFindings);

  await values([price], [timer]);
  expect(await check()).toEqual([]);
  const refused = await values([], [], 409);
  expect(refused).toMatchObject({ issues: expect.arrayContaining([
    expect.objectContaining({ path: "calc:c1", code: "variable_in_use" }),
    expect.objectContaining({ path: "timer:t1", code: "variable_in_use" }),
  ]) });
});

it("finds a deleted answer once per calculation in nested operands and in the unit question", async () => {
  const s = await section("Coverage", [question]);
  await place(s);
  const answer = { var: "answer:coverage_answer" };
  await values([
    { id: "c2", label: "Coverage amount", tree: { op: "add", args: [answer, { op: "add", args: [answer, { text: "answer:literal" }] }] } },
    { id: "c3", label: "Unit for coverage", tree: { num: 5 }, unit_from: answer.var },
  ], []);
  expect(await check()).toEqual([]);
  await edit(s, [part("intro", "Coverage")]);
  expect(await check()).toEqual(["c2", "c3"].map(id => ({ rule: "unknown_value", level: "block",
    key: `unknown_value.calculation.${id}.answer:coverage_answer`, message: "“answer:coverage_answer” is not a known value in the calculation" })));
  await edit(s, [question]);
  expect(await check()).toEqual([]);
});

it("checks each part's after-answer, copy and comparison span maps when a token key is reused", async () => {
  const vars = { spans: { amount: { var: "ready:today" } } };
  const spans = { amount: { var: "calc:c9" } };
  const message = { text: "Renews at {{v:amount}}", spans };
  const s = await section("Offer terms", [
    { ...question, props: { dyn: { vars, after_answer: { then: "message_stay", messages: { true: message } } } } },
    { type: "ContinueButton", question_id: "copy", props: { dyn: { vars, button_action: { do: "copy", copy: message } } } },
    { type: "ImageBlock", question_id: "compare", props: { source: "media", logoMediaId: "2026/12/07/start.webp",
      dyn: { vars, compare: { right: "2026/12/07/goal.webp", right_caption: message.text, spans } } } },
    { type: "ContinueButton", question_id: "copy_again", props: { dyn: { button_action: { do: "copy", copy: message } } } },
  ]);
  await place(s);
  const model = storedModel();
  // Only a warning: the page fills this text from the Copy's own list, which the rule doesn't read yet (S0, REQUESTS 3950 (3)).
  expect(await rawCodes(model, { db: env(db).DB })).toEqual([{ rule: "raw_code", level: "warning", section: s.public_id,
    qid: "copy_again", tab: "content", message: "“{{v:amount}}” is not a known value", key: `raw_code.${s.public_id}.copy_again.10` }]);
  expect(await check(model)).toEqual(["covered", "copy", "compare"].map(qid => ({
    rule: "unknown_value", level: "block", section: s.public_id, qid, tab: "content",
    key: `unknown_value.text.${s.public_id}.${qid}.calc:c9`, message: "“calc:c9” is not a known value in the text",
  })));
});

it("checks offered fields in part and calculation rules and accepts all four kinds of defined value", async () => {
  const picked = part("summary", "Estimate", {
    a: { var: "answer:coverage_answer" }, r: { var: "ready:today" }, c: { var: "calc:c1" }, t: { var: "timer:t1" },
  });
  const back = "dyn:l12:opened_with_back";
  const s = await section("Estimate", [
    { ...question, props: { requiredWhen: condition(back) } },
    { ...picked, conditional: group(condition("dyn:l1:calc_c1", 12),
      group(condition(back), condition(back)), condition("dyn:l1:timer_t1_ended", true)) },
  ]);
  await place(s);
  await values([price, { id: "c2", label: "Picked estimate", tree: {
    op: "if", cond: { groups: [{ field: back, op: "eq", value: "ready:literal" }] }, args: [{ var: "calc:c1" }, { var: "timer:t1" }],
  } }], [{ id: "t1", label: "Offer", start: s.public_id, seconds: 30 }]);
  expect(await check()).toEqual([
    { rule: "unknown_value", level: "block", section: s.public_id, qid: "covered", tab: "show when",
      key: `unknown_value.rule.${s.public_id}.covered.${back}`, message: `“${back}” is not a known value in the show-when rule` },
    { rule: "unknown_value", level: "block", section: s.public_id, qid: "summary", tab: "show when",
      key: `unknown_value.rule.${s.public_id}.summary.${back}`, message: `“${back}” is not a known value in the show-when rule` },
    { rule: "unknown_value", level: "block", key: `unknown_value.calculation.c2.${back}`,
      message: `“${back}” is not a known value in the calculation` },
  ]);
  // INT-F10 ruling: no-op save writes nothing. Flow settings exist once a real setting is stored.
  await flow([{ section: s.public_id, report_name: "Estimate" }]);
  expect(await check()).toEqual([]);
});

it("finds a persisted Flow field that its provider stops offering when Checkout is removed", async () => {
  const field = "dyn:l9:has_purchased";
  const s = await section("Offer", [part("intro", "Your offer"), { type: "Checkout", question_id: "checkout",
    props: { source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } } }]);
  await place(s);
  expect(await flow([{ section: s.public_id, show_when: group(condition("dyn:l9:has_purchasd")) }], 400))
    .toMatchObject({ issues: [expect.objectContaining({ code: "unknown_screen_rule_field" })] });
  await flow([{ section: s.public_id, show_when: group(condition(field)) }]);
  expect(await check()).toEqual([]);
  await edit(s, [part("intro", "Your offer")]);
  expect(await check()).toEqual([{ rule: "unknown_value", level: "block", section: s.public_id, tab: "show when",
    key: `unknown_value.flow.${s.public_id}.${field}`, message: `“${field}” is not a known value in the show-when rule` }]);
});

it("checks both saved pop-up conditions and timer triggers, ignoring literal comparison values", async () => {
  const s = await section("Welcome", [question]);
  const popup = await section("Offer details", [part("offer", "Details")], { display_mode: "popup" });
  await place(s);
  await values([price], []);
  const field = "dyn:l1:calc_c9";
  let nested = group(condition(field), condition(field));
  for (let i = 0; i < 6; i++) nested = group(nested);
  await popups([
    { id: "discount", popup: popup.public_id, where: [s.public_id], show_when: nested,
      trigger: { kind: "condition", condition: group(condition("ready:misspelled"), condition("has_coverage", "dyn:literal")) } },
    { id: "deadline", popup: popup.public_id, show_when: condition("dyn:l1:calc_c1", 12),
      trigger: { kind: "timer_end", timer: "timer:t4" } },
  ]);
  expect(await check()).toEqual([[field, "discount"], ["ready:misspelled", "discount"], ["timer:t4", "deadline"]]
    .map(([ref, id]) => ({ rule: "unknown_value", level: "block", section: popup.public_id, tab: "show when",
      key: `unknown_value.popup.${id}.${ref}`, message: `“${ref}” is not a known value in the show-when rule` })));
});
