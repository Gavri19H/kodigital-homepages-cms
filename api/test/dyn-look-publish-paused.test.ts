import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POPUP_CANT_READ } from "../src/admin/leadgen/dynamic/check/codes";
import { publishStateOf } from "../src/admin/leadgen/dynamic/check/live";
import { VISITOR_RULE_FIELDS } from "../src/admin/leadgen/rule-fields-visitor";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Contract X81 (S0, 24 December): a funnel counts as paused only if one of its site links was really switched on once. A new logo,
// name or colour of the site, or a corrected address of a link that is off, leaves a prepared draft a draft. A paused funnel is
// also refused when a buyer can't pay. Run: cd api && npx vitest run test/dyn-look-publish-paused.test.ts
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: Array<Id & { variants: Id[] }> };
const api = "/api/admin/leadgen", next = { type: "ContinueButton", question_id: "next" };
const noWayForward = [{ type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" }];
/** Refuses a draft and only warns about a paused funnel, so it tells the two apart. */
const unknownValue = [{ type: "TextBlock", question_id: "copy", props: { text: "{{v:missing}}" } }, next];
let db: SqliteDb, env: Env, quote: Quote, variant: Id, siteId: string, link: string;

const request = (method: string, url: string, body?: unknown) =>
  admin.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
async function json<T = Id>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await request(method, api + path, body), text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 1200)).toBe(status);
  return (text ? JSON.parse(text) : undefined) as T;
}
const section = (name: string, components: unknown[], settings = {}) => json("POST", "/sections", { section_name: name, headline_text: name,
  activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components }, ...settings }, 201);
const place = (...sections: Id[]) => json("PUT", "/variants/" + variant.public_id, { pages: sections.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })) });
const save = (enabled: boolean, slug = "one", status = 200) => json<{ problems: Problem[] }>("PUT", link, { enabled, slug }, status);
const state = () => publishStateOf(env.DB, quote.id);
const row = () => db.prepare("SELECT enabled, slug, created_at, updated_at FROM leadgen_site_quotes").get() as { enabled: number; slug: string; created_at: number; updated_at: number };
/** An hour goes by: every date moves back, so a change made now shows. */
const later = () => { db.prepare("UPDATE leadgen_site_quotes SET created_at = created_at - 3600, updated_at = updated_at - 3600").run(); };
const branding = async (updates: Record<string, string>) => expect((await request("PATCH", "/api/admin/settings", { site_id: siteId, updates })).status).toBe(200);
const errors = (rows: Problem[]) => rows.filter(p => p.severity === "error").map(p => p.path.split(".")[2]);
const verdict = async () => (await json<{ activation_preflight: { problems: Problem[] } }>("GET", `/quotes/${quote.public_id}/activation`)).activation_preflight.problems;

beforeEach(async () => {
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  quote = await json<Quote>("POST", "/quotes", { quote_name: "Paused", activity: "quote_funnel", verticals: ["life"] }, 201);
  variant = quote.funnels[0]!.variants[0]!;
  await markNewerEngine(db, quote.funnels[0]!.public_id);
  const site = await request("POST", "/api/admin/sites", { name: "Publish", domain: "paused.example", vertical_slug: "finance" });
  siteId = (await site.json<{ resource: { id: string } }>()).resource.id;
  link = `/quotes/${quote.public_id}/activation/${siteId}`;
  await json("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: (await section("Welcome", [next])).public_id }] });
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

it("a prepared draft stays a draft when the settings of its site link are changed: its first publish is refused", async () => {
  await place(await section("Broken", unknownValue));
  await save(false);
  later();
  await json("PUT", link, { enabled: false, slug: "one", settings_overrides: { ga4_measurement_id: "G-TEST123" } });
  expect(row().updated_at - row().created_at, "the date of a link that is off").toBe(0);
  expect(await state()).toBe("draft");
  expect(errors((await save(true, row().slug, 409)).problems)).toEqual(["raw_code"]);
  expect(row().enabled).toBe(0);
});

it.each(["Save", "Deactivate"])("on, off with %s, on again: the rules of a paused funnel, also after a new logo", async way => {
  await place(await section("Fine", [next]));
  await save(true);
  later();
  if (way === "Save") await save(false); else await request("DELETE", api + link);
  expect(await state()).toBe("paused");
  later();
  await branding({ site_name: "New name" });
  await save(false, "two");
  expect(await state()).toBe("paused");
  await place(await section("No way on", noWayForward));
  expect(errors((await save(true, "two", 409)).problems)).toEqual(["dead_end"]);
  await place(await section("Unknown value", unknownValue));
  await save(true, "two");
  expect(await state()).toBe("live");
});

it("a link that is on: a new logo, address or setting moves its date, and it is saved with findings as before", async () => {
  await place(await section("Fine", [next]));
  await save(true);
  await place(await section("Unknown value", unknownValue));
  for (const change of [() => branding({ logo_media_id: "site-media/new.png" }), () => save(true, "two"),
    () => json("PUT", link, { enabled: true, slug: "two", settings_overrides: { ga4_measurement_id: "G-TEST123" } })]) {
    later();
    const before = row().updated_at;
    await change();
    expect(row().updated_at).toBeGreaterThan(before);
    expect(await state()).toBe("live");
  }
});

it("only the links of this site that are on get a new date", async () => {
  const other = await json<Quote>("POST", "/quotes", { quote_name: "Other", activity: "quote_funnel", verticals: ["life"] }, 201);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, 'on'), (?, ?, 0, 'off')").run(siteId, other.id, siteId, quote.id);
  later();
  await branding({ site_name: "New name" });
  expect(db.prepare("SELECT slug, updated_at > created_at AS moved FROM leadgen_site_quotes ORDER BY slug").all().map(r => ({ ...(r as object) })))
    .toEqual([{ slug: "off", moved: 0 }, { slug: "on", moved: 1 }]);
});

it("two windows: one switched it on, the other still shows it off and corrects the address: it was on, so it is paused", async () => {
  await place(await section("Fine", [next]));
  await save(false);
  later();
  await save(true);
  later();
  await save(false, "two");
  expect(row()).toMatchObject({ enabled: 0, slug: "two" });
  expect(await state()).toBe("paused");
});

/** Another window switches the link on just before this change is written. */
function switchedOnMeanwhile() {
  const real = env.DB;
  env = { ...env, DB: new Proxy(real, { get(target, key) {
    if (key === "prepare") return (sql: string) => {
      if (/^\s*UPDATE leadgen_site_quotes/.test(sql)) db.prepare("UPDATE leadgen_site_quotes SET enabled = 1").run();
      return target.prepare(sql);
    };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  } }) };
}
it.each([["an address is corrected", () => save(false, "two")], ["Deactivate is pressed", () => request("DELETE", api + link)]] as [string, () => Promise<unknown>][])(
  "%s while another window switches the link on: it was on, so it is paused", async (_name, change) => {
    await place(await section("Fine", [next]));
    await save(false);
    later();
    switchedOnMeanwhile();
    await change();
    expect(row().enabled).toBe(0);
    expect(await state()).toBe("paused");
  });

type List = { kind: "sale" | "extra"; starts_at?: string; ends_at?: string };
async function offer(name: string, list?: List) {
  const made = await json<{ id: string }>("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
    payment_settings: { identity: "app_account" }, codes: { from_link: false, items: [] },
    products: [{ key: "four", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four", labels: [] }],
    price_lists: list ? [{ key: "sale", name: "Sale", ...list, items: [{ product: "four", price_cents: 500, provider_ref: "coupon_four" }] }] : [] }, 201);
  for (const key of ["stripe_secret_key", "stripe_publishable_key"]) await json("PUT", `/dyn/vault/product_offer/${made.id}/${key}`, { value: "local-test-key" }, 204);
  return made.id;
}
const email = { type: "EmailInputQuestion", question_id: "address", internal_field: "contact_email", question_key: "contact_email", answer_type: "string", props: { label: "Email" } };
const YEAR = 365 * 86_400_000, at = (ms: number) => new Date(Date.now() + ms).toISOString();
const apply = { type: "ContinueButton", question_id: "apply", props: { dyn: { button_action: { do: "price_list", list: "sale" } } } };
const RULES = { email: "email_before_checkout", list: "price_list_coupon" };
/** What is wrong with the checkout, the list without its coupon, a part beside the checkout, and whether a buyer is really held up. */
const cases: [string, string, List | undefined, unknown[], boolean][] = [
  ["no email before the checkout", RULES.email, undefined, [], true],
  ["a sale of today without its coupon", RULES.list, { kind: "sale" }, [], true],
  ["a sale that ends next year", RULES.list, { kind: "sale", ends_at: at(YEAR) }, [], true],
  ["a sale that begins next year", RULES.list, { kind: "sale", starts_at: at(YEAR) }, [], true],
  ["a sale that is over", RULES.list, { kind: "sale", ends_at: at(-YEAR) }, [], false],
  ["an extra list that a button applies", RULES.list, { kind: "extra" }, [apply], true],
  ["an extra list that nothing applies", RULES.list, { kind: "extra" }, [], false],
];
it.each(cases)("a buyer can't pay (%s): refused for a paused funnel and a draft, a warning on a live one", async (_name, rule, list, beside, held) => {
  const id = await offer("Membership", list);
  await place(await section("Fine", [next]));
  await save(true);
  const pay = await section("Payment", [{ type: "Checkout", question_id: "pay", props: { source: { offer: id } } }, ...beside]);
  if (list) await place(await section("Email", [email, next]), pay); else await place(pay);
  // The offer's own Save refuses a list without its coupon today; older offers hold one.
  if (list) db.prepare("UPDATE leadgen_dyn_price_list_items SET provider_ref = ''").run();
  const levels = async () => (await verdict()).filter(p => p.path.startsWith(`activation.check.${rule}.`)).map(p => p.severity);
  expect(await levels(), "live").toEqual(held ? ["warning"] : []);
  await save(true, "two");
  later();
  await save(false, "two");
  expect(await state()).toBe("paused");
  expect(await levels(), "paused").toEqual(held ? ["error"] : []);
  if (held) expect(errors((await save(true, "two", 409)).problems)).toEqual([rule]);
  else { await save(true, "two"); later(); await save(false, "two"); }
  db.prepare("UPDATE leadgen_site_quotes SET updated_at = created_at").run();
  expect(await state()).toBe("draft");
  expect(await levels(), "draft").toEqual(held ? ["error"] : []);
});

it("an extra list that only a pop-up of the funnel applies holds a buyer up; a pop-up of another funnel doesn't count", async () => {
  const id = await offer("Membership", { kind: "extra" });
  db.prepare("UPDATE leadgen_dyn_price_list_items SET provider_ref = ''").run();
  await place(await section("Email", [email, next]), await section("Payment", [{ type: "Checkout", question_id: "pay", props: { source: { offer: id } } }]));
  const popup = await section("Deal", [apply], { display_mode: "popup" });
  const rules = JSON.stringify({ rules: [{ id: "deal", popup: popup.public_id, trigger: { kind: "leave" }, where: [] }] });
  const other = await json<Quote>("POST", "/quotes", { quote_name: "Other", activity: "quote_funnel", verticals: ["life"] }, 201);
  const put = (quoteId: number) => db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?)").run(quoteId, rules);
  const found = async () => (await verdict()).filter(p => p.path.startsWith("activation.check.price_list_coupon.")).map(p => p.severity);
  put(other.id);
  expect(await found()).toEqual([]);
  put(quote.id);
  expect(await found()).toEqual(["error"]);
});

it("every fact the pop-up editor offers has its words", () => {
  expect(VISITOR_RULE_FIELDS.map(field => field.internal_field).filter(field => !POPUP_CANT_READ.has(field))).toEqual([]);
});
it.each([...POPUP_CANT_READ])("a pop-up's rule on %s still refuses a draft, and the sentence says why", async (field, words) => {
  await place(await section("Fine", [next]));
  const popup = await section("Help", [next], { display_mode: "popup" });
  const rule = (extra: object) => ({ rules: [{ id: "help", popup: popup.public_id, trigger: { kind: "leave" }, where: [], ...extra }] });
  const condition = { when: field, op: "eq", value: "x" };
  const sentence = `The rule of the pop-up “Help” asks for ${words}. A pop-up can't read that. Choose an answer instead.`;
  for (const extra of [{ show_when: condition }, { show_when: { match: "all", conditions: [condition] } }, { trigger: { kind: "condition", condition } }]) {
    db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?)").run(quote.id, JSON.stringify(rule(extra)));
    const refused = await save(true, "one", 409);
    expect(refused.problems.filter(p => p.severity === "error").map(p => p.message)).toEqual([sentence]);
  }
  // A question of the funnel that has this name can be read.
  await place(await section("Asks", [{ ...noWayForward[0], internal_field: field }, next]));
  expect((await verdict()).filter(p => p.message.includes("A pop-up can't read"))).toEqual([]);
});
