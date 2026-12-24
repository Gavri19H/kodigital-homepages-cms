import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// S0, REQUESTS 4054 (1), found by a press test (4047, B133): a question that a routing rule and a "Show when" rule still ask for is deleted.
// The check before publishing names both rules; a draft waits, a live funnel only gets a warning.
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: Array<Id & { variants: Id[] }> };
const api = "/api/admin/leadgen", turnOn = { enabled: true, slug: "deleted-field" };
const next = { type: "ContinueButton", question_id: "next" };
const ask = { type: "TwoButtonYesNo", question_id: "own", internal_field: "owns_home", answer_type: "boolean" };
const text = () => ({ type: "TextBlock", question_id: "tip", props: { text: "A tip" } });
let db: SqliteDb, env: Env, quote: Quote, variant: Id, activation: string, enable: string, asking: Id;

async function json<T = Id>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await admin.request(path.startsWith("/api") ? path : api + path,
    { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
  const got = await res.text();
  expect(res.status, method + " " + path + " " + got.slice(0, 900)).toBe(status);
  return JSON.parse(got) as T;
}
const section = (name: string, components: unknown[]) => json("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
  vertical: "life", status: "active", continue_mode: "button", content_json: { components } }, 201);
const place = (...sections: Id[]) => json("PUT", "/variants/" + variant.public_id, { pages: sections.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })) });
const rule = (field: string, name = "Owners") => json("POST", `/quotes/${quote.public_id}/routing-rules`, { rule_name: name, status: "active",
  conditions_json: { groups: [{ field, op: "eq", value: "yes" }] }, target_funnel_id: quote.funnels[0]!.public_id }, 201);
const deleteQuestion = () => json("PATCH", "/sections/" + asking.public_id, { content_json: { components: [text(), next] } });
const problems = async (query = "") => (await json<{ activation_preflight: QuoteActivationPreflight }>("GET", activation + query)).activation_preflight.problems;
const about = (rows: Problem[]) => rows.filter(p => p.message.includes("owns_home")).map(p => [p.severity, p.message]);

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = createDb();
  env = sqliteEnv(db);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  quote = await json<Quote>("POST", "/quotes", { quote_name: "Deleted field", activity: "quote_funnel", verticals: ["life"] }, 201);
  variant = quote.funnels[0]!.variants[0]!;
  activation = "/quotes/" + quote.public_id + "/activation";
  enable = activation + "/" + (await json<{ resource: { id: string } }>("POST", "/api/admin/sites",
    { name: "Publish", domain: "deleted-field.example", vertical_slug: "finance" }, 201)).resource.id;
  const welcome = await section("Welcome", [next]);
  await json("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.public_id }] });
  asking = await section("Asking", [ask, next]);
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

const inRule = "Routing rule “Owners” asks for “owns_home”, but no screen of this funnel asks that question";
const inShow = "The “Show when” rule of “Later” asks for “owns_home”, but no screen of this funnel asks that question";
const later = async (show_when: unknown) => {
  const screen = await section("Later", [text(), next]);
  await place(asking, screen);
  await json("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens: [{ section: screen.public_id, show_when }] });
  return [asking, screen];
};
const isOwner = { when: "owns_home", op: "eq", value: "true" };
const uses: [string, () => Promise<Id[]>, string][] = [
  ["a routing rule", async () => { await rule("owns_home"); return [asking]; }, inRule],
  ["a screen's Show when rule", () => later({ match: "all", conditions: [isOwner] }), inShow],
  ["a Show when rule with two conditions", () => later({ match: "all", conditions: [isOwner, { ...isOwner, value: "false" }] }), inShow],
];
it.each(uses)("%s asks for a deleted question: named with the rule, also in the stored verdict, and a draft waits", async (_name, make, message) => {
  await place(...await make());
  expect(about(await problems())).toEqual([]);
  await deleteQuestion();
  expect(about(await problems())).toEqual([["error", message]]);
  expect(about(await problems(`?preflight=stored&variant=${variant.public_id}`)), "what the Activation tab reads").toEqual([["error", message]]);
  const refused = await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(about(refused.problems)).toEqual([["error", message]]);
});

it("a live funnel is only warned about a routing rule, and still saves", async () => {
  await rule("owns_home");
  await place(asking);
  await json("PUT", enable, turnOn);
  await deleteQuestion();
  expect(about(await problems())).toEqual([["warning", "Old finding on a live funnel: " + inRule]]);
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
});

it("a live funnel is only warned about a Show when rule, and still saves", async () => {
  await later({ match: "all", conditions: [isOwner] });
  await json("PUT", enable, turnOn);
  await deleteQuestion();
  expect(about(await problems())).toEqual([["warning", "Old finding on a live funnel: " + inShow]]);
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
});

it.each(["utm_source", "device", "state", "os"])("no false alarm for %s, which no question asks", async field => {
  await place(asking);
  await json("POST", `/quotes/${quote.public_id}/routing-rules`, { rule_name: "Entry", status: "active",
    conditions_json: { groups: [{ field, op: "eq", value: "x" }] }, target_funnel_id: quote.funnels[0]!.public_id }, 201);
  expect((await problems()).filter(p => p.message.includes("asks for"))).toEqual([]);
});

it("a switched-off rule is not named", async () => {
  const made = await rule("owns_home");
  await json("PATCH", "/routing-rules/" + made.public_id, { status: "disabled" });
  await place(asking);
  await deleteQuestion();
  expect(about(await problems())).toEqual([]);
});

// S0, REQUESTS 4120 (1): the reader's three points, and (2) a paused funnel.
it("a leftover Flow row of a screen taken out of the funnel, or shown only in a version that is off, stops nobody", async () => {
  const [, screen] = await later({ match: "all", conditions: [isOwner] });
  await deleteQuestion();
  expect(about(await problems())).toEqual([["error", inShow]]);
  await place(asking);
  expect(about(await problems())).toEqual([]);
  await json("PUT", enable, turnOn);
  await json("PUT", enable, { ...turnOn, enabled: false });
  await place(asking, screen!);
  expect(about(await problems())).not.toEqual([]);
  db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE public_id = ?").run(variant.public_id);
  expect(about(await problems())).toEqual([]);
});

it.each(["state", "device", "hour", "utm_source"])("a Show when rule that asks for a deleted question called %s is named", async field => {
  asking = await section("Asking 2", [{ ...ask, internal_field: field }, next]);
  await later({ match: "all", conditions: [{ ...isOwner, when: field }] });
  const named = async () => (await problems()).filter(p => p.message.includes(`asks for “${field}”`)).map(p => p.severity);
  expect(await named()).toEqual([]);
  await deleteQuestion();
  expect(await named()).toEqual(["error"]);
});

const studio = async () => (await json<{ findings: { rule: string; level: string }[] }>("GET", `/dyn/check/section/${asking.public_id}?scope=quotes`))
  .findings.filter(f => f.rule === "deleted_question" || f.rule === "dead_end").map(f => [f.rule, f.level]);
const pause = async () => {
  await json("PUT", enable, { ...turnOn, enabled: false });
  db.prepare("UPDATE leadgen_site_quotes SET updated_at = created_at + 60").run();
};
it("Studio's Checks says Block for a draft and Warn for a live funnel, as Activation does, also for a newer finding", async () => {
  await later({ match: "all", conditions: [isOwner] });
  await deleteQuestion();
  expect(await studio()).toEqual([["deleted_question", "block"]]);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT id, ?, 1, 'on' FROM sites WHERE domain = 'deleted-field.example'").run(quote.id);
  expect(await studio()).toEqual([["deleted_question", "warning"]]);
  expect(about(await problems()).map(([level]) => level)).toEqual(["warning"]);
});

it("a paused funnel: a leftover rule only warns, a screen with no way on refuses", async () => {
  await rule("owns_home");
  await place(asking);
  await json("PUT", enable, turnOn);
  await pause();
  await deleteQuestion();
  expect(about(await problems())).toEqual([["warning", inRule]]);
  expect(await studio()).toEqual([["deleted_question", "warning"]]);
  await json("PUT", enable, turnOn);
  await pause();
  await json("PATCH", "/sections/" + asking.public_id, { content_json: { components: [text()] } });
  expect(await studio()).toEqual(expect.arrayContaining([["deleted_question", "warning"], ["dead_end", "block"]]));
  const refused = await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(refused.problems.filter(p => p.severity === "error").map(p => p.path.split(".")[2])).toEqual(["dead_end"]);
});

it("a link that was only prepared, never changed, is still a draft", async () => {
  await rule("owns_home");
  await place(asking);
  await json("PUT", enable, { ...turnOn, enabled: false });
  await deleteQuestion();
  expect(about(await problems())).toEqual([["error", inRule]]);
});
