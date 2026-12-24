import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import { renderPublishBadge } from "../src/admin/leadgen/quotes-tabs/activation";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// Design: catalogue/specs/50-funnel.js:726, "Publish is off while the check has a block". S0 ruling, REQUESTS line 1795:
// a draft with a blocking finding cannot be published; a funnel that is already live keeps the same finding as a warning.
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: Array<Id & { variants: Id[] }> };
type Verdict = { activation_preflight: QuoteActivationPreflight };
const api = "/api/admin/leadgen";
const next = { type: "ContinueButton", question_id: "next" };
const noWayForward = [{ type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" }];
const unknownValue = [{ type: "TextBlock", question_id: "copy", props: { text: "{{v:missing}}" } }, next];
const turnOn = { enabled: true, slug: "publish-check" };
let db: SqliteDb, env: Env, quote: Quote, funnel: Id, variant: Id, activation: string, enable: string;

function request(method: string, url: string, body?: unknown) {
  return admin.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
}
async function json<T = Id>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await request(method, api + path, body);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 1200)).toBe(status);
  return JSON.parse(text) as T;
}
const section = (name: string, components: unknown[] = [next], settings: Record<string, unknown> = {}) =>
  json("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
    status: "active", continue_mode: "button", content_json: { components }, ...settings }, 201);
const place = (...sections: Id[]) => json("PUT", "/variants/" + variant.public_id, {
  pages: sections.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })),
});
const check = async () => (await json<Verdict>("GET", activation)).activation_preflight;
const isOn = async () => (await json<{ sites: { enabled: boolean }[] }>("GET", activation)).sites.some(site => site.enabled);
const row = (problems: Problem[], rule: string) => problems.filter(p => p.path.startsWith(`activation.check.${rule}.`));

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  quote = await json<Quote>("POST", "/quotes", { quote_name: "Publish check", activity: "quote_funnel", verticals: ["life"] }, 201);
  funnel = quote.funnels[0]!;
  variant = quote.funnels[0]!.variants[0]!;
  const site = await request("POST", "/api/admin/sites", { name: "Publish", domain: "publish-check.example", vertical_slug: "finance" });
  expect(site.status).toBe(201);
  activation = "/quotes/" + quote.public_id + "/activation";
  enable = activation + "/" + (await site.json<{ resource: { id: string } }>()).resource.id;
  const welcome = await section("Welcome");
  await json("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.public_id }] });
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); db.close(); }
});

it.each([["dead_end", noWayForward], ["raw_code", unknownValue]])("refuses to publish a draft with a blocking finding (%s), then publishes it once fixed", async (rule, parts) => {
  await place(await section("Broken", parts));
  const verdict = await check();
  expect(verdict.problems.map(p => p.severity)).toEqual(["error"]);
  expect(row(verdict.problems, rule)).toHaveLength(1);
  expect(renderPublishBadge(verdict)).toContain(">Blocked (1 error)<");

  // The refusal carries the check's own row, with its words and its Fix link, so the page can show the check.
  const refused = await json<{ error: string; problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(refused).toMatchObject({ error: "quote_activation_blocked", problems: verdict.problems });
  expect(await isOn()).toBe(false);

  await place(await section("Repaired"));
  await json("PUT", enable, turnOn);
  expect(await isOn()).toBe(true);
});

// The pop-up case matters: the check gives a finding on a newer part its full level on a live funnel too.
it.each(["dead_end", "raw_code", "popup_never_opens"])("keeps a live funnel publishable when it has the same finding (%s)", async rule => {
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: pop-ups are newer-engine features
  await place(await section("Fine"));
  await json("PUT", enable, turnOn);
  if (rule === "popup_never_opens") {
    const popup = await section("Help", [next], { display_mode: "popup" });
    await json("PUT", "/dyn/l7/settings?quote=" + quote.public_id, {
      rules: [{ id: "help", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }],
    });
  } else await place(await section("Broken", rule === "dead_end" ? noWayForward : unknownValue));

  const verdict = await check();
  expect(row(verdict.problems, rule).map(p => p.severity)).toEqual(["warning"]);
  expect(verdict.problems.filter(p => p.severity === "error")).toEqual([]);
  // Both ways to save: nothing changed, and a new address.
  await json("PUT", enable, turnOn);
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
  expect(await isOn()).toBe(true);
});

it("publishes a draft whose check has warnings only", async () => {
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: a Checkout part is a newer-engine feature
  const offer = await json<{ id: string }>("POST", "/dyn/l8/offers", {
    name: "Membership", provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 },
      app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }], price_lists: [], codes: { from_link: false, items: [] },
  }, 201);
  for (const name of ["stripe_secret_key", "stripe_publishable_key"]) {
    expect((await request("PUT", api + `/dyn/vault/product_offer/${offer.id}/${name}`, { value: "local-test-key" })).status).toBe(204);
  }
  await place(await section("Payment", [{ type: "Checkout", question_id: "pay", props: { source: { offer: offer.id } } }]));
  const verdict = await check();
  expect(row(verdict.problems, "email_identity_before_checkout")).toHaveLength(1);
  expect(new Set(verdict.problems.map(p => p.severity))).toEqual(new Set(["warning"]));
  await json("PUT", enable, turnOn);
  expect(await isOn()).toBe(true);
});

// S0, REQUESTS 3950 (1): a check that couldn't run must not let a draft through without a word. A live funnel saves as before.
const LIVE_READ = "SELECT 1 FROM leadgen_site_quotes WHERE quote_id", CHECK_READ = "leadgen_dyn_quote_settings";
/** Reads that hold `text` fail, as with a database that is away. */
function failReads(text: string) {
  const real = env.DB;
  let failed = 0;
  env = { ...env, DB: new Proxy(real, { get(target, key) {
    if (key === "prepare") return (sql: string) => {
      if (sql.includes(text)) { failed++; throw new Error("D1_ERROR: away"); }
      return target.prepare(sql);
    };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } }) };
  return () => failed;
}
it.each([["is it live", LIVE_READ], ["a read of the check", CHECK_READ]])("refuses a draft when the check couldn't run (%s)", async (_name, text) => {
  await place(await section("Broken", noWayForward));
  const failed = failReads(text);
  const refused = await json<{ error: string; problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(failed()).toBeGreaterThan(0);
  expect(refused.error).toBe("quote_activation_blocked");
  expect(refused.problems.map(p => [p.severity, p.message])).toEqual([["error", "The check couldn't run. Try again."]]);
  expect(await isOn()).toBe(false);
});

it("still saves a live funnel when the check couldn't run", async () => {
  await place(await section("Fine"));
  await json("PUT", enable, turnOn);
  await place(await section("Broken", noWayForward));
  const failed = failReads(CHECK_READ);
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
  expect(failed()).toBeGreaterThan(0);
  expect(await isOn()).toBe(true);
});

it("a paused funnel counts as a draft again", async () => {
  await place(await section("Fine"));
  await json("PUT", enable, turnOn);
  await place(await section("Broken", noWayForward));
  expect((await request("DELETE", api + enable)).ok).toBe(true);
  await json("PUT", enable, turnOn, 409);
  expect(await isOn()).toBe(false);
});

// These texts are filled from their own list of values, never from the part's (S0, REQUESTS 3950 (3)).
const ownList = (ref: string) => ({ mine: { var: ref } });
it.each([
  ["Copy button", (ref: string) => ({ button_action: { copy: { text: "{{v:mine}}", spans: ownList(ref) } } })],
  ["comparison", (ref: string) => ({ compare: { left_caption: "{{v:mine}}", spans: ownList(ref) } })],
  ["message after an answer", (ref: string) => ({ after_answer: { messages: { any: { text: "{{v:mine}}", spans: ownList(ref) } } } })],
])("a code in the text of a %s: fine with a value in its own list, a block without", async (_name, dyn) => {
  const made = await section("Own list");
  await place(made);
  for (const [ref, want] of [["ready:account_email", []], ["ready:gone", ["error"]]] as const) {
    // The part's own list holds the other answer, so reading the wrong list shows.
    const vars = { spans: ownList(ref === "ready:gone" ? "ready:account_email" : "ready:gone") };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ components: [{ ...next, props: { dyn: { ...dyn(ref), vars } } }] }), made.public_id);
    expect(row((await check()).problems, "raw_code").map(p => p.severity), ref).toEqual(want);
  }
});

// Each fails one read of the older checks only; the newer check still answers, and its own block must still stand.
it.each([["rules", "SELECT * FROM leadgen_quote_routing_rules"], ["shared page", "SELECT id, public_id, position, name FROM leadgen_funnel_pages"]])("keeps its block when an older check couldn't read (%s)", async (_name, text) => {
  await place(await section("Broken", noWayForward));
  const failed = failReads(text);
  const refused = await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(failed()).toBeGreaterThan(0);
  expect(row(refused.problems, "dead_end").map(p => p.severity)).toEqual(["error"]);
  expect(await isOn()).toBe(false);
});

// S0, REQUESTS 4010 (3): a draft goes on only when EVERY check has answered. The reads are taken from the publish itself, so a read
// that is added later is covered too. One after the other fails once; the draft has no other fault.
it("a draft never goes on when any one read before it failed", { timeout: 120_000 }, async () => {
  await place(await section("Fine"));
  const real = env, reads: string[] = [];
  let failAt = -1, writing = false;
  env = { ...real, DB: new Proxy(real.DB, { get(target, key) {
    if (key === "prepare") return (sql: string) => {
      if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) writing = true;
      else if (!writing && reads.push(sql) - 1 === failAt) throw new Error("D1_ERROR: away");
      return target.prepare(sql);
    };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } }) };
  const put = async (at: number) => {
    reads.length = 0; failAt = at; writing = false;
    return (await request("PUT", api + enable, turnOn)).status;
  };
  expect(await put(-1), "the draft itself is fine").toBe(200);
  const all = [...reads];
  expect(all.length).toBeGreaterThan(20);
  const wentOn: string[] = [], noSentence: string[] = [];
  for (const [i, sql] of all.entries()) {
    db.prepare("DELETE FROM leadgen_site_quotes").run();
    const status = await put(i);
    if (status !== 409 && status !== 200) noSentence.push(status + " " + sql.replace(/\s+/g, " ").slice(0, 110));
    if (await isOn()) wentOn.push(sql.replace(/\s+/g, " ").slice(0, 110));
  }
  expect(wentOn).toEqual([]);
  // Two reads come before any check: which quote this is, and its links to the site.
  expect(noSentence.map(line => line.split(" WHERE")[0])).toEqual(["500 SELECT * FROM leadgen_quotes", "500 SELECT * FROM leadgen_site_quotes"]);
});

it("names the one check that couldn't run, and a live funnel saves as before", async () => {
  const words = "The check “deleted questions” couldn't run. Try again.";
  await place(await section("Fine"));
  const working = env;
  failReads("SELECT public_id, rule_name, conditions_json");
  const refused = await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409);
  expect(refused.problems.map(p => [p.severity, p.message])).toEqual([["error", words]]);
  env = working;
  await json("PUT", enable, turnOn);
  failReads("SELECT public_id, rule_name, conditions_json");
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
});

// Reader's finding, REQUESTS 4015 (1): the publish has already read that this funnel is on; a second read that fails must not make it a draft.
it("a live funnel stays live when the check and the read 'is it live' both fail", async () => {
  await place(await section("Fine"));
  await json("PUT", enable, turnOn);
  const real = env;
  failReads(LIVE_READ);
  const withoutLive = env;
  env = { ...real, DB: new Proxy(withoutLive.DB, { get(target, key) {
    if (key === "prepare") return (sql: string) => { if (sql.includes(CHECK_READ)) throw new Error("D1_ERROR: away"); return target.prepare(sql); };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } }) };
  await json("PUT", enable, { ...turnOn, slug: "new-address" });
});

// S0, 24 December (row 3872) and O28: visitors see nothing where a picture part has no picture, and Checks said nothing.
it("names every picture without an image, as a warning, and nothing else", async () => {
  const picture = (question_id: string, props: Record<string, unknown>) => ({ type: "ImageBlock", question_id, props: { alt: "", ...props } });
  const broken = await section("Pictures", [
    picture("pending", { logoMediaId: "__pending__" }), picture("chosen", { logoMediaId: "2026/12/cover.webp" }),
    picture("logo", { source: "auto_logo", logoMediaId: "__pending__" }),
    { type: "Stack", question_id: "group", children: [picture("inside", { logoMediaId: "__pending__" })], props: {} },
    picture("film", { logoMediaId: "__pending__", dyn: { media: { kind: "video", video: "2026/12/film.mp4" } } }), next]);
  await place(broken);
  const verdict = await check(), found = row(verdict.problems, "empty_picture");
  expect(found.map(p => [p.path.split(".").pop(), p.severity, p.message])).toEqual(["pending", "inside"].map(id =>
    [id, "warning", "This picture has no image yet; visitors see nothing here"]));
  const { findings } = await json<{ findings: { rule: string; qid?: string }[] }>("GET", "/dyn/check/section/" + broken.public_id);
  expect(findings.filter(f => f.rule === "empty_picture").map(f => f.qid)).toEqual(["pending", "inside"]);
  await json("PUT", enable, turnOn);
  expect(await isOn()).toBe(true);
});

it("names a picture answer, a Before/after and a video once each; not a button answer's leftover field, not a part hidden on this screen", async () => {
  const answers = (type: string, question_id: string, refs: string[]) => ({ type, question_id, internal_field: question_id, answer_type: "enum", required: false, props: { label: "Pick" },
    choices: refs.map((imageMediaId, i) => ({ label: "Answer " + i, value: "v" + i, analytics_id: "v" + i, imageMediaId, image_alt: "Answer " + i })) });
  const picture = (question_id: string, dyn?: object) => ({ type: "ImageBlock", question_id, props: { alt: "", logoMediaId: "__pending__", ...(dyn && { dyn }) } });
  await place(await section("Pictures", [answers("ImageCardAnswerGrid", "two", ["__pending__", "a.webp", "__pending__"]), answers("ImageCardAnswerGrid", "one", ["a.webp", "__pending__"]),
    answers("ImageCardAnswerGrid", "all", ["a.webp", "b.webp"]), answers("ButtonAnswerGroup", "buttons", ["__pending__", "__pending__"]),
    picture("compare", { compare: { right: "b.webp" } }), picture("off", { hidden: true }), next]));
  expect(row((await check()).problems, "empty_picture").map(p => [p.path.split(".").pop(), p.severity, p.message])).toEqual([
    ["two", "warning", "2 answers have no picture yet; visitors see only their words"], ["one", "warning", "One answer has no picture yet; visitors see only its words"],
    ["compare", "warning", "This Before/after has no left picture yet; visitors see nothing here"]]);
});

// S0, 24 December: a save on a LIVE funnel is refused for one case only: its page would then wait only for a part nobody has filled in.
const loads = (question_id: string, steps: string[]) => ({ type: "LoadingSteps", question_id, props: { steps } });
const waiting = { continue_timing: { mode: "visual" } };
const saveParts = (target: Id, components: unknown[], more: object = {}) => request("PATCH", `${api}/sections/${target.public_id}`, { content_json: { components }, ...more });
const storedParts = async (target: Id) => (await json<{ content_json: { components: unknown[] } }>("GET", "/sections/" + target.public_id)).content_json.components;
async function loadingPage(live = true) {
  await markNewerEngine(db, funnel.public_id);
  const loading = await section("Loading", [loads("load", ["One"])], waiting), last = await section("Last");
  await place(loading, last);
  if (live) await json("PUT", enable, turnOn);
  return loading;
}
it("a live page that would wait only for an unfinished part: the save is refused at the part, nothing changes", async () => {
  const loading = await loadingPage(), before = await storedParts(loading);
  const refused = await saveParts(loading, [{ type: "Stack", question_id: "group", props: {}, children: [loads("fresh", [])] }]);
  expect(refused.status).toBe(400);
  const sentence = "Visitors could not go on from Page 2. Fill in Loading steps, or add a Continue button.";
  expect(await refused.json()).toEqual({ error: sentence, fields: { "content.components[0].children[0]": sentence } });
  expect(await storedParts(loading)).toEqual(before);
  // The two ways out the sentence names.
  expect((await saveParts(loading, [loads("fresh", ["One"])])).status).toBe(200);
  expect((await saveParts(loading, [loads("newer", []), next])).status).toBe(200);
});
it("so is a save that only changes what a live page waits for", async () => {
  const loading = await loadingPage();
  expect((await saveParts(loading, [loads("load", ["One"]), loads("fresh", [])])).status, "an unfinished part beside the finished one").toBe(200);
  const refused = await request("PATCH", `${api}/sections/${loading.public_id}`, { continue_timing: { mode: "visual", part: "fresh" } });
  expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([400, "Visitors could not go on from Page 2. Fill in Loading steps, or add a Continue button."]);
});
it.each([
  ["an answer that moves on", [{ type: "TwoButtonYesNo", question_id: "covered", internal_field: "covered", answer_type: "boolean", props: { dyn: { after_answer: { then: "move_after", delay_ms: 500 } } } }], {}],
  ["a timer", [], { continue_timing: { mode: "timer", seconds: 7, fill: true } }],
  ["a Continue", [next], {}],
] as [string, unknown[], object][])("a live page the visitor leaves another way is saved: %s", async (_name, others, more) => {
  const loading = await loadingPage();
  const reply = await saveParts(loading, [loads("fresh", []), ...others], more);
  expect(reply.status, await reply.text()).toBe(200);
});
it("a live page with a rule that opens a pop-up whose button goes on is saved", async () => {
  const loading = await loadingPage(), popup = await section("Help", [{ type: "ContinueButton", question_id: "go", props: { label: "Go on", dyn: { button_action: { do: "continue" } } } }], { display_mode: "popup" });
  await json("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "help", popup: popup.public_id, trigger: { kind: "time_on_screen", seconds: 3 }, where: [loading.public_id], once: true }] });
  const reply = await saveParts(loading, [loads("fresh", [])]);
  expect(reply.status, await reply.text()).toBe(200);
});
it("a draft is saved, and a live page that had no way forward before keeps its warning", async () => {
  const loading = await loadingPage(false);
  expect((await saveParts(loading, [loads("fresh", [])])).status).toBe(200);
  expect(row((await check()).problems, "dead_end").map(p => [p.severity, p.message])).toEqual([["error", "Visitors can't go on from Page 2. Fill in Loading steps, or add a Continue button."]]);
  // As if it had gone live like that: only this save may be blamed.
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [loads("load", ["One"])] }), loading.public_id);
  await json("PUT", enable, turnOn);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [loads("fresh", [])] }), loading.public_id);
  expect((await saveParts(loading, [loads("fresh", []), { type: "TextBlock", question_id: "note", props: { role: "body", text: "Wait" } }])).status).toBe(200);
  expect(row((await check()).problems, "dead_end").map(p => p.severity)).toEqual(["warning"]);
});
it("one live funnel among several is enough, and it is named", async () => {
  const loading = await loadingPage();
  const other = await json<Quote>("POST", "/quotes", { quote_name: "Draft copy", activity: "quote_funnel", verticals: ["life"] }, 201);
  await json("PUT", "/variants/" + other.funnels[0]!.variants[0]!.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: loading.public_id }] }] });
  const refused = await saveParts(loading, [loads("fresh", [])]);
  expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([400, "Visitors could not go on from Page 2 of “Publish check”. Fill in Loading steps, or add a Continue button."]);
});
