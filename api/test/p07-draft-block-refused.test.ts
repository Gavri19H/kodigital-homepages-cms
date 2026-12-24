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

// A Copy button and a comparison fill their text from their own list of values, which the check doesn't read yet (S0, REQUESTS 3950 (3)).
it.each([
  ["Copy button", { button_action: { copy: { text: "{{v:mine}}", spans: { mine: { var: "ready:account_email" } } } } }],
  ["comparison", { compare: { left_caption: "{{v:mine}}", spans: { mine: { var: "ready:account_email" } } } }],
])("only warns about a code in the text of a %s", async (_name, dyn) => {
  const made = await section("Own list");
  const stored = { components: [{ ...next, props: { dyn } }] };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(stored), made.public_id);
  await place(made);
  expect(row((await check()).problems, "raw_code").map(p => p.severity)).toEqual(["warning"]);
});

it.each([["rules", "leadgen_quote_routing_rules"], ["shared page", "leadgen_funnel_pages"]])("keeps its block when an older check couldn't read (%s)", async (_name, text) => {
  await place(await section("Broken", noWayForward));
  const failed = failReads(text);
  await json("PUT", enable, turnOn, 409);
  expect(failed()).toBeGreaterThan(0);
  expect(await isOn()).toBe(false);
});
