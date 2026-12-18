import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { checkQuoteProblems } from "../src/admin/leadgen/dynamic/check/index";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
let db: SqliteDb;
let env: Env;
let quote: Quote;
let offer: { id: string };
const next = { type: "ContinueButton", question_id: "next" };
const nothingAfter = "Nothing after payment: pick where the visitor goes after paying";

async function save<T = Id>(method: string, path: string, body: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  const text = await response.text();
  expect(response.status, method + " " + path + " " + text.slice(0, 900)).toBe(status);
  return (text ? JSON.parse(text) : undefined) as T;
}

function checkout(qid: string, settings: Record<string, unknown> = {}) {
  return { type: "Checkout", question_id: qid, props: { source: { offer: offer.id }, ...settings } };
}
const goTo = (section: Id) => ({ after_payment: { after_payment_go: section.public_id } });
function section(name: string, components: unknown[] = [next], settings = {}) {
  return save("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", content_json: { components }, ...settings });
}
const slot = (s: Id) => ({ kind: "fixed", section_id: s.public_id });
function place(pages: Id[][], variant = quote.funnels[0]!.variants[0]!) {
  return save("PUT", "/variants/" + variant.public_id, { pages: pages.map(page => ({ slots: page.map(slot) })) });
}
function shared(s: Id) {
  return save("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [slot(s)] });
}
function problem(key: string, section: Id, qid: string, tab: string, message: string) {
  return { path: "activation.check." + key, severity: "error", scope: "component", message,
    fix_url: `/admin/leadgen/sections/${section.public_id}/edit?q=${qid}&tab=${tab}` };
}
const afterRow = (s: Id) => problem("nothing_after_payment." + s.public_id + ".pay", s, "pay", "action", nothingAfter);
async function afterRows() {
  return (await checkQuoteProblems(env.DB, quote)).filter(p => p.path.startsWith("activation.check.nothing_after_payment."));
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  quote = await save<Quote>("POST", "/quotes", { quote_name: "Paid membership", activity: "quote_funnel", verticals: ["life"] });
  await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: Checkout parts and pop-ups are newer-engine features
  offer = await save<{ id: string }>("POST", "/dyn/l8/offers", {
    name: "Membership", status: "active", provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
    payment_settings: { identity: "app_account" }, price_lists: [], codes: { from_link: false, items: [] },
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
  } satisfies OfferDoc);
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); db.close(); }
});

it("returns both missing keys and missing email as errors for the same checkout and clears each after its fix", async () => {
  const thanks = await section("Thank you");
  const pay = await section("Payment", [checkout("pay", goTo(thanks))]);
  await shared(await section("Welcome"));
  await place([[pay], [thanks]]);
  const keys = problem(`payment_keys.${pay.public_id}.pay`, pay, "pay", "content", "Checkout offer has no payment keys (Membership)");
  const email = problem(`email_before_checkout.${quote.funnels[0]!.public_id}.${pay.public_id}.pay`, pay, "pay", "content",
    "This offer needs the visitor’s email before the checkout");
  const accountRows = async () => (await checkQuoteProblems(env.DB, quote)).filter(p => p.path === keys.path || p.path === email.path);
  expect(await accountRows()).toEqual([keys, email]);
  for (const key of ["stripe_secret_key", "stripe_publishable_key"]) {
    await save<void>("PUT", "/dyn/vault/product_offer/" + offer.id + "/" + key, { value: "local-fixture-key" }, 204);
  }
  expect(await accountRows()).toEqual([email]);
  await shared(await section("Contact", [{ type: "EmailInputQuestion", question_id: "address", internal_field: "contact_email",
    question_key: "contact_email", answer_type: "string", props: { label: "Email" } }, next]));
  expect(await accountRows()).toEqual([]);
});

it("blocks a paid last page even with a saved destination, another slot and a pop-up", async () => {
  const welcome = await section("Welcome");
  const alsoOnPage = await section("Order details");
  const help = await section("Help", [next], { display_mode: "popup" });
  const pay = await section("Buy", [{ type: "Stack", question_id: "group", children: [
    checkout("pay", goTo(welcome)), checkout("plans", { ...goTo(help), show: { payment: false } }),
    checkout("addon", { ...goTo(help), mode: "one_tap" }),
  ] }]);
  await shared(welcome);
  await place([[pay, alsoOnPage]]);
  await save("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [
    { id: "help", popup: help.public_id, trigger: { kind: "manual" }, where: [], once: true },
  ] });
  expect(await afterRows()).toEqual([afterRow(pay)]);
  await place([[pay, alsoOnPage], [await section("Receipt")]]);
  expect(await afterRows()).toEqual([]);
});

it("checks a shared checkout against each active version, including a version with no following page", async () => {
  const thanks = await section("Receipt");
  const pay = await section("Shared payment", [checkout("pay", goTo(thanks))]);
  await shared(pay);
  const funnel = quote.funnels[0]!;
  const experiment = await save("POST", "/funnels/" + funnel.public_id + "/experiments", {});
  await save("POST", "/experiments/" + experiment.public_id + "/start", {}, 200);
  const secondVersion = await save("POST", "/variants/" + funnel.variants[0]!.public_id + "/fork", {});
  await place([[thanks]]);
  expect(await afterRows()).toEqual([afterRow(pay)]);
  const other = await section("Other receipt");
  await place([[other]], secondVersion);
  expect(await afterRows()).toEqual([afterRow(pay)]);
  await place([[other]]);
  expect(await afterRows()).toEqual([afterRow(pay)]);
  await place([[thanks]], secondVersion);
  await place([[thanks]]);
  expect(await afterRows()).toEqual([]);
});

it("reports an empty stored choice or a pop-up destination on a nonterminal page and keeps an absent legacy group", async () => {
  const receipt = await section("Receipt");
  const help = await section("Help", [next], { display_mode: "popup" });
  await save("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [
    { id: "help", popup: help.public_id, trigger: { kind: "manual" }, where: [], once: true },
  ] });
  const pay = await section("Payment", [checkout("pay", goTo(help))]);
  const legacy = await section("Existing checkout", [checkout("old_pay")]);
  await place([[pay], [receipt], [legacy]]);
  expect(await afterRows()).toEqual([afterRow(pay)]);

  // The current validator rejects an empty choice. Represent previously stored
  // input on the API-created Checkout and read it through the normal preflight.
  db.prepare(`UPDATE leadgen_sections SET content_json = json_set(content_json,
    '$.components[0].props.after_payment.after_payment_go', '') WHERE id = ?`).run(pay.id);
  db.prepare("PRAGMA query_only = ON").run();
  expect(await afterRows()).toEqual([afterRow(pay)]);
  db.prepare("PRAGMA query_only = OFF").run();
  await save("PATCH", "/sections/" + pay.public_id, { content_json: { components: [checkout("pay", goTo(receipt))] } });
  expect(await afterRows()).toEqual([]);
});
