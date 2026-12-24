import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import type { L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { l1VariableSource } from "../src/public/leadgen/dynamic/l1/source";
import { registerL12Ready } from "../src/public/leadgen/dynamic/l12/ready";
import * as invalidation from "../src/public/leadgen/invalidate";
import { __resetDynamicRegistryForTests, dynReadyVariables, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const quoteId = 17;
const endpoint = "/api/admin/leadgen/dyn/l1/variables";
const empty: L1Settings = { v: 1, calcs: [], timers: [], samples: {} };
const score = { id: "c1", label: "Index score", tree: { num: 27.7 } };
const timer = { id: "t1", label: "Offer timer", start: "offer", seconds: 424 };
const expired = { field: "dyn:l1:timer_t1_ended", op: "eq", value: true };
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;
let db: D1Database;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T20:00:00Z"));
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1, { register: registerL12Ready }]);
  sqlite = createDb("0084");
  bindings = env(sqlite);
  db = bindings.DB;
  for (const id of [quoteId, 18]) {
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walking', 'quote_funnel', '[]')")
      .bind(id, mintPublicId("quote")).run();
  }
});
afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function request(method: "GET" | "POST" | "PUT", data?: unknown) {
  return admin.request(endpoint + (method === "POST" ? "/example" : "") + "?quote_id=" + quoteId, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, bindings);
}

async function section(name: string, content: Record<string, unknown>, owner: number | null = quoteId, variant: number | null = null) {
  const result = await db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', 'Walking', ?)`).bind(mintPublicId("section"), name, JSON.stringify(content)).run();
  await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, variant_id, section_id, position) VALUES (?, ?, ?, ?)")
    .bind(owner, variant, result.meta.last_row_id, result.meta.last_row_id).run();
  return result.meta.last_row_id;
}

function part(text: string, ref: string) {
  return { type: "TextBlock", props: { text, dyn: { vars: { spans: { s1: { var: ref } } } } } };
}
function dateQuestion() {
  return { type: "DateQuestion", question_key: "start", internal_field: "start_date", props: { label: "Start date" } };
}
async function examples() {
  const entries = await l1VariableSource.list({ db, quoteId });
  return Object.fromEntries(entries.map(({ id, example }) => [id, example]));
}

it.each([
  ["q_ma1_8b", "answer:q_q_ma1_8b"],
  ["m6grid::homeowner", "answer:q_m6grid__homeowner_39aa48"],
])("uses keyless question %s for sample formats, calculation operands and picked rules", async (questionId, ref) => {
  await section("Profile", { components: [
    { type: "NumberInputQuestion", question_id: questionId, internal_field: "field_ma1_8b",
      props: { label: "Weight", defaultValue: 85, dyn: { units: { pair: "kg_lbs" } } } },
  ] });
  const tree = { op: "if", cond: { groups: [
    { field: ref, op: "gte", value: 70 }, { field: "field_ma1_8b", op: "gte", value: 70 },
  ] }, args: [{ op: "sub", args: [{ var: ref }, { num: 70 }] }, { num: 0 }] };
  expect(await examples()).toMatchObject({ [ref]: "85 kg" });
  expect(await (await request("POST", { tree, settings: empty })).json()).toEqual({ value: 15, text: "15" });

  const settings = { ...empty, samples: { [ref]: 0 } };
  expect((await request("PUT", settings)).status).toBe(200);
  expect(await examples()).toMatchObject({ [ref]: "0 kg" });
  expect(await (await request("POST", { tree, settings })).json()).toEqual({ value: 0, text: "0" });
});

it("keeps an existing analytics key when a keyless question would generate the same variable ID", async () => {
  await section("Profile", { components: [
    { type: "NumberInputQuestion", question_id: "count", internal_field: "size", props: { label: "Size", min: 2 } },
    { type: "NumberInputQuestion", question_id: "original", question_key: "q_count", internal_field: "limit",
      props: { label: "Limit", min: 8 } },
  ] });
  const picker = await admin.request("/api/admin/leadgen/dyn/variables?quote_id=" + quoteId, {}, bindings);
  expect(await picker.json()).toMatchObject({ groups: expect.arrayContaining([{ group: "Answers", items: [
    { id: "answer:q_count", label: "Limit", valueType: "number", example: "8" },
  ] }]) });
  expect(await (await request("POST", { tree: { var: "answer:q_count" }, settings: empty })).json()).toEqual({ value: 8, text: "8" });
});

it("distinguishes question IDs with the same sanitized spelling and hashes multi-block UTF-8 IDs", async () => {
  const longId = "a".repeat(54) + "\u00e9";
  const questions = [
    ["m6grid::homeowner", "q_m6grid__homeowner_39aa48"],
    ["m6grid//homeowner", "q_m6grid__homeowner_598796"],
    ["m6grid__homeowner", "q_m6grid__homeowner"],
    [longId, "q_" + "a".repeat(54) + "__" + createHash("sha1").update(longId).digest("hex").slice(0, 6)],
  ] as const;
  await section("Profile", { components: questions.map(([question_id], index) => ({
    type: "NumberInputQuestion", question_id, internal_field: "field_" + index,
    props: { label: "Question " + index, defaultValue: index },
  })) });
  const listed = await examples();
  for (const [index, [, key]] of questions.entries()) expect(listed["answer:" + key]).toBe(String(index));
});

it("lists saved answer examples by question key with choice labels, base units and formatted dates", async () => {
  await section("Profile", { components: [{ type: "Stack", children: [
    { type: "ButtonAnswerGroup", question_key: "stage", internal_field: "stage_code", props: { label: "Life stage" },
      choices: [{ value: 1, label: "Beginner" }, { value: 0, label: "Seasoned walker" }] },
    { type: "NumberInputQuestion", question_key: "mass", internal_field: "mass_value",
      props: { label: "Body mass", dyn: { units: { pair: "kg_lbs", start: "a" } } } },
    { type: "NumberInputQuestion", question_key: "distance", internal_field: "distance_value",
      props: { label: "Distance", min: 0, dyn: { units: { pair: "custom", custom: { a: "km", b: "mi", factor: 0.621 } } } } },
    dateQuestion(),
  ] }] });
  expect((await request("PUT", { ...empty, samples: { "answer:stage": 0, "answer:mass": 80, "answer:start": "2027-03-01" } })).status).toBe(200);
  const listed = await examples();
  expect(listed).toMatchObject({ "answer:stage": "Seasoned walker", "answer:mass": "80 kg", "answer:distance": "0 km", "answer:start": "Mar 1" });
  expect(listed).not.toHaveProperty("answer:stage_code");
  const tab = await (await request("GET")).json() as { answers: Array<{ id: string; example: string }> };
  for (const answer of tab.answers) expect(answer.example).toBe(listed[answer.id]);
});

it("supplies plain examples for every registered ready-made value and uses the quote's page path", async () => {
  vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockResolvedValue({ site_id: "site", cache_keys_deleted: 0 });
  await db.prepare("INSERT INTO leadgen_site_quotes (quote_id, site_id, slug, enabled) VALUES (?, ?, ?, ?), (?, ?, ?, ?)")
    .bind(18, "other", "other", 1, quoteId, "site", "walking-plan", 1).run();
  const listed = await examples();
  expect(listed).toMatchObject({
    "ready:today": "Dec 7", "ready:current_year": "2026", "ready:visitor_country": "US",
    "ready:device": "Mobile", "ready:os": "iOS", "ready:language": "English", "ready:user_agent": "Safari",
    "ready:screen_number": "2", "ready:page_url": "/lg/walking-plan",
  });
  const tab = await (await request("GET")).json() as { ready: Array<{ id: string; example: string }> };
  expect(tab.ready.map(item => item.id)).toEqual(dynReadyVariables().map(item => item.id));
  for (const { id, example } of tab.ready) {
    expect(example, id).toMatch(/\S/);
    expect(example, id).not.toBe("—");
    expect(example, id).toBe(listed[id]);
  }
  expect((await request("PUT", { ...empty, samples: {
    "ready:visitor_country": "Canada", "ready:screen_number": 0, "ready:today": "1999-01-01", "ready:current_year": 1999,
  } })).status).toBe(200);
  expect(await examples()).toMatchObject({ "ready:visitor_country": "Canada", "ready:screen_number": "0", "ready:today": "Dec 7", "ready:current_year": "2026" });
});

it("lists date calculations in short month/day format while nested calculations still receive the date", async () => {
  const target = { op: "add_weeks", args: [{ var: "ready:today" }, { num: 12 }] } as const;
  const settings = { ...empty, calcs: [
    { id: "c1", label: "Target date", tree: target },
    { id: "c2", label: "Days left", tree: { op: "days_between", args: [{ var: "ready:today" }, { var: "calc:c1" }] } },
  ] };
  expect((await request("PUT", settings)).status).toBe(200);
  expect(await examples()).toMatchObject({ "calc:c1": "Mar 1", "calc:c2": "84" });
  expect(await (await request("POST", { tree: target, settings })).json()).toEqual({ value: "2027-03-01", text: "Mar 1" });
});

async function variant() {
  await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, ?, 'Walk')")
    .bind(mintPublicId("funnel"), quoteId).run();
  await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (1, ?, 1, 'A')")
    .bind(mintPublicId("funnel_variant")).run();
}

async function rejection(draft: L1Settings) {
  const response = await request("PUT", draft);
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.status).toBeLessThan(500);
  const body = await response.json() as { issues: Array<{ message: string }> };
  return body.issues.map(issue => issue.message);
}

it("refuses a removal in component text, the section headline, compound rules and surviving calculations without writing", async () => {
  await variant();
  await section("Results", { components: [{ type: "Stack", children: [part("Score {{v:s1}} / {{v:s1}}", "calc:c1")] }] });
  const offer = await section("Offer", {
    components: [{ type: "ImageBlock", conditional: { match: "any", conditions: [{ when: expired.field, op: "eq", value: true }] } }],
  }, null, 1);
  await db.prepare("UPDATE leadgen_sections SET subheadline_text = ?, dyn_json = ? WHERE id = ?")
    .bind("Ends in {{v:s1}}", JSON.stringify({ vars_section: { spans: { s1: { var: "timer:t1" } } } }), offer).run();
  const clock: L1Settings["calcs"][number] = { id: "c2", label: "Deal clock", tree: { op: "if", cond: { groups: [expired] },
    args: [{ num: 0 }, { op: "add", args: [{ var: "calc:c1" }, { var: "timer:t1" }] }] } };
  const saved = { ...empty, calcs: [score, clock], timers: [timer] };
  expect((await request("PUT", saved)).status).toBe(200);
  const messages = await rejection({ ...empty, calcs: [clock] });
  expect(messages).toContain("Index score is used in: Results screen text, Deal clock calculation");
  const timerMessage = messages.find(message => message.startsWith("Offer timer is used in:"))!;
  expect(timerMessage).toContain("Offer screen text");
  expect(timerMessage).toContain("Offer screen rule");
  expect(timerMessage).toContain("Deal clock calculation");
  expect(await (await request("GET")).json()).toMatchObject({ settings: saved });
});

// Ordered 24 December (R7-269): an emptied sample goes back to its default; the question that fills the text and the rule is still there.
it("an emptied sample of an answer in use is saved and goes back to its default", async () => {
  await section("Schedule", { components: [dateQuestion()] });
  await section("Results", { components: [part("Start {{v:s1}}", "answer:start")],
    continue_visible_when: { when: "start_date", op: "eq", value: "2027-03-01" } });
  const saved = { ...empty, samples: { "answer:start": "2027-03-01" } };
  expect((await request("PUT", saved)).status).toBe(200);
  const cleared = await request("PUT", empty);
  expect(cleared.status, await cleared.clone().text()).toBe(200);
  const opened = await (await request("GET")).json() as { settings: { samples: object } };
  expect(opened.settings.samples).not.toHaveProperty("answer:start");
});

it("finds the quote's saved routing, eligibility, page-slot and auction rules", async () => {
  await variant();
  await markNewerEngine(db); // S2 verdict (guard round): this save writes an engine input (the quote area makes the page newer-engine), so the funnel runs the newer engine
  const conditions = JSON.stringify({ groups: [expired] });
  await db.prepare("INSERT INTO leadgen_quote_routing_rules (public_id, quote_id, rule_name, conditions_json, conditions_hash) VALUES (?, ?, ?, ?, ?)")
    .bind(mintPublicId("quote_routing_rule"), quoteId, "Route walkers", conditions, "h").run();
  await db.prepare("INSERT INTO leadgen_funnel_rules (public_id, variant_id, rule_type, rule_name, conditions_json, conditions_hash) VALUES (?, 1, 'eligibility', ?, ?, ?)")
    .bind(mintPublicId("funnel_rule"), "Eligibility", conditions, "h").run();
  await db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position, name) VALUES (2, ?, ?, 0, 'First page')")
    .bind(mintPublicId("funnel_page"), quoteId).run();
  await db.prepare("INSERT INTO leadgen_funnel_page_slots (page_id, position, rules_json) VALUES (2, 0, ?)")
    .bind(JSON.stringify({ cases: [{ section_id: 2, conditions: JSON.parse(conditions) }] })).run();
  await db.prepare("INSERT INTO leadgen_auctions (id, public_id, auction_name, auction_type, quote_id) VALUES (3, ?, 'Walk offers', 'static', ?)")
    .bind(mintPublicId("auction"), quoteId).run();
  await db.prepare("INSERT INTO leadgen_auction_rules (public_id, auction_id, rule_level, action, conditions_json, conditions_hash) VALUES (?, 3, 'offer', 'exclude', ?, ?)")
    .bind(mintPublicId("auction_rule"), conditions, "h").run();
  expect((await request("PUT", { ...empty, timers: [timer] })).status).toBe(200);
  const [message] = await rejection(empty);
  for (const location of ["Route walkers", "Eligibility", "First page", "Walk offers"]) expect(message).toContain(location);
});

it("allows removal when only stale span maps, other quotes, rule literals or removed calculations mention the variable", async () => {
  await section("Another quote", { components: [part("{{v:s1}}", "calc:c1")] }, 18);
  await section("Results", { components: [part("No token", "calc:c1"), part("{{v:s1}}", "answer:start")],
    continue_visible_when: { when: "name", op: "eq", value: "dyn:l1:calc_c1" } });
  const dependent = { id: "c2", label: "Copy", tree: { var: "calc:c1" } };
  expect((await request("PUT", { ...empty, calcs: [score, dependent], timers: [timer], samples: { "ready:device": "Tablet" } })).status).toBe(200);
  expect((await request("PUT", empty)).status).toBe(200);
  expect(await (await request("GET")).json()).toMatchObject({ settings: empty });
});

it("rejects a draft calculation pointing at missing calculation and timer IDs even on its first save", async () => {
  const clock: L1Settings["calcs"][number] = { id: "c2", label: "Deal clock", tree: {
    op: "if", cond: { groups: [expired] }, args: [{ num: 0 }, { var: "calc:c1" }],
  } };
  const messages = await rejection({ ...empty, calcs: [clock] });
  expect(messages.join(" ")).toContain("Deal clock calculation");
});

it("checks use of a removed row even if its ID was reassigned before saving", async () => {
  await section("Offer", { components: [part("Time remaining {{v:s1}}", "timer:t1")] });
  expect((await request("PUT", { ...empty, timers: [timer] })).status).toBe(200);
  const replacement = { ...timer, label: "New clock", seconds: 10 };
  const response = await admin.request(endpoint + "?quote_id=" + quoteId, {
    method: "PUT", headers: { "content-type": "application/json", "X-L1-Removed-Variables": "timer:t1" },
    body: JSON.stringify({ ...empty, timers: [replacement] }),
  }, bindings);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ issues: [{ message: "Offer timer is used in: Offer screen text" }] });
  expect(await (await request("GET")).json()).toMatchObject({ settings: { timers: [timer] } });
});

it("preserves the multi-choice sample type and uses its stored choice label", async () => {
  await section("Goals", { components: [
    { type: "MultiChoiceCardGroup", question_key: "goals", internal_field: "selected_goals", props: { label: "Goals" },
      choices: [{ value: "walk", label: "Walk further" }, { value: "run", label: "Run faster" }] },
  ] });
  expect((await request("PUT", { ...empty, samples: { "answer:goals": "run" } })).status).toBe(200);
  expect(await (await request("GET")).json()).toMatchObject({ answers: [{ id: "answer:goals", multiChoice: true, example: "Run faster" }] });
});

it("an emptied sample is saved too where text and a calculation use the question's storage field", async () => {
  await section("Schedule", { components: [dateQuestion(), part("Starts {{v:s1}}", "answer:start_date")] });
  const calc = { id: "c1", label: "Start reminder", tree: { var: "answer:start_date" } };
  const saved = { ...empty, samples: { "answer:start": "2027-03-01" }, calcs: [calc] };
  expect((await request("PUT", saved)).status).toBe(200);
  expect((await request("PUT", { ...saved, samples: {} })).status).toBe(200);
  expect(await (await request("GET")).json()).toMatchObject({ settings: { calcs: [calc], samples: {} } });
});

it("a ready-made variable's sample can be emptied while a text uses it", async () => {
  await section("Results", { components: [part("Hello {{v:s1}}", "ready:visitor_city")] });
  expect((await request("PUT", { ...empty, samples: { "ready:visitor_city": "Lyon" } })).status).toBe(200);
  expect((await request("PUT", empty)).status).toBe(200);
});

it("the sample of a question that is gone stays refused while a text still uses it", async () => {
  await section("Results", { components: [part("Start {{v:s1}}", "answer:gone")] });
  await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(quoteId, "variables", JSON.stringify({ ...empty, samples: { "answer:gone": "x" } })).run();
  expect(await rejection(empty)).toEqual(["answer:gone is used in: Results screen text"]);
});

it("keeps hidden-typing sample values out of the picker, tab and calculation previews", async () => {
  await section("Profile", { components: [{ type: "FreeTextQuestion", question_key: "private", internal_field: "hidden_answer",
    props: { label: "Private answer", dyn: { hidden_typing: {} } } }] });
  const saved = { ...empty, calcs: [{ id: "c1", label: "Copy", tree: { var: "answer:hidden_answer" } }],
    samples: { "answer:private": "private-example-marker", "answer:hidden_answer": "private-example-marker" } };
  await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(quoteId, "variables", JSON.stringify(saved)).run();
  const listed = await examples();
  expect(JSON.stringify(listed)).not.toContain("private-example-marker");
  expect(await (await request("GET")).text()).not.toContain("private-example-marker");
  expect(await (await request("POST", { settings: saved, tree: { var: "answer:private" } })).json()).toMatchObject({ value: null });
  const response = await request("PUT", saved);
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(await response.text()).not.toContain("private-example-marker");
});

it("formats a referenced date calculation while preserving text that looks like an ISO date", async () => {
  await section("Start", { components: [dateQuestion(), {
    type: "FreeTextQuestion", question_key: "note", internal_field: "note", props: { label: "Note" },
  }] });
  const settings = { ...empty, samples: { "answer:start": "2027-03-01", "answer:note": "2027-03-01" }, calcs: [
    { id: "c1", label: "Date answer", tree: { var: "answer:start" } },
    { id: "c2", label: "Date copy", tree: { var: "calc:c1" } },
    { id: "c3", label: "Literal text", tree: { text: "2027-03-01" } },
    { id: "c4", label: "Text answer", tree: { var: "answer:note" } },
  ] };
  expect((await request("PUT", settings)).status).toBe(200);
  expect(await examples()).toMatchObject({ "calc:c1": "Mar 1", "calc:c2": "Mar 1", "calc:c3": "2027-03-01", "calc:c4": "2027-03-01" });
});

it("uses the choice label for a normalized answer and for its older authored spelling", async () => {
  await section("Membership", { components: [{ type: "ButtonAnswerGroup", question_key: "joined", internal_field: "member",
    answer_type: "boolean", props: { label: "Member" },
    choices: [{ value: "yes", label: "Already joined" }, { value: "no", label: "New visitor" }] }] });
  const membership: L1Settings["calcs"][number] = { id: "c1", label: "Membership", tree: {
    op: "if", cond: { groups: [{ field: "member", op: "eq", value: false }] }, args: [{ text: "New" }, { text: "Member" }],
  } };
  for (const value of [false, "no"]) {
    expect((await request("PUT", { ...empty, calcs: [membership], samples: { "answer:joined": value } })).status).toBe(200);
    expect(await examples()).toMatchObject({ "answer:joined": "New visitor", "calc:c1": "New" });
  }
});
