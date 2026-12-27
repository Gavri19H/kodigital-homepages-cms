import { Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { checkQuoteProblems, runCheck } from "../src/admin/leadgen/dynamic/check";
import { offerFunnelsMissingEmail } from "../src/admin/leadgen/dynamic/check/payment";
import type { CheckFinding } from "../src/admin/leadgen/dynamic/check/traps";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
type Part = { type: string; question_id: string; props?: Record<string, unknown> };
type Section = Id & { content_json: { components: Part[] } };
type RouteFinding = CheckFinding & { quote: string; quote_name: string };
const prefix = "/api/admin/leadgen";
const message = "This offer needs the visitor’s email before the checkout";
const next = { type: "ContinueButton", question_id: "next" };
const email = { type: "EmailInputQuestion", question_id: "address", internal_field: "contact_email",
  question_key: "contact_email", answer_type: "string", props: { label: "Email" } };
const stack = (...children: unknown[]) => ({ type: "Stack", question_id: "group", children });
let db: SqliteDb;
let env: Env;
let quote: Quote;
let funnel: Funnel;
let variant: Id;

async function save<T = Id>(method: string, path: string, body: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const res = await admin.request(prefix + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 900)).toBe(status);
  return (text ? JSON.parse(text) : undefined) as T;
}
function newQuote(quote_name: string) {
  return save<Quote>("POST", "/quotes", { quote_name, activity: "quote_funnel", verticals: ["life"] });
}
function offer(name: string, identity?: "app_account" | "email") {
  return save<OfferDoc & { id: string }>("POST", "/dyn/l8/offers", {
    name, status: "active", provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
    payment_settings: identity && { identity }, price_lists: [], codes: { from_link: false, items: [] },
    products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
  } satisfies OfferDoc);
}
function checkout(qid: string, source: Record<string, unknown>, props: Record<string, unknown> = {}) {
  return { type: "Checkout", id: "runtime_" + qid, question_id: qid, props: { source, ...props } };
}
function section(name: string, components: unknown[], settings = {}) {
  return save<Section>("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", content_json: { components }, ...settings });
}
const slot = (s: Id) => ({ kind: "fixed", section_id: s.public_id });
function place(pages: Id[][], version = variant) {
  return save("PUT", "/variants/" + version.public_id, { pages: pages.map(page => ({ slots: page.map(slot) })) });
}
function shared(s: Id, owner = quote) {
  return save("PUT", "/quotes/" + owner.public_id + "/shared-page", { slots: [slot(s)] });
}
function expected(s: Id, qid: string, owner = funnel): CheckFinding {
  return { rule: "email_before_checkout", level: "block", message, section: s.public_id, qid, tab: "content",
    key: `email_before_checkout.${owner.public_id}.${s.public_id}.${qid}` };
}
async function emailRows() {
  return (await runCheck(env.DB, quote, env)).filter(f => f.rule === "email_before_checkout");
}
async function route(id: string | number): Promise<RouteFinding[]> {
  const res = await admin.request(prefix + "/dyn/check/section/" + id, {}, env);
  expect(res.status).toBe(200);
  return (await res.json<{ findings: RouteFinding[] }>()).findings;
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  quote = await newQuote("Membership");
  funnel = quote.funnels[0]!;
  variant = funnel.variants[0]!;
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: Checkout and Plan cards parts are newer-engine features
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); db.close(); }
});

it("blocks checkout and plan cards by their Studio question IDs until the shared first screen asks for email", async () => {
  const account = await offer("Club", "app_account");
  const pay = await section("Plans and payment", [stack(
    checkout("plans", { offer: account.id }, { show: { plans: true, payment: false } }), checkout("pay", { offer: account.id }),
  )]);
  await shared(await section("Welcome", [next]));
  await place([[pay]]);
  const rows = [expected(pay, "plans"), expected(pay, "pay")];
  expect(await emailRows()).toEqual(rows);
  const problems = await checkQuoteProblems(env.DB, quote, env);
  expect(problems.filter(p => p.path.startsWith("activation.check.email_before_checkout."))).toEqual(rows.map(row => ({
    path: "activation.check." + row.key, scope: "component", severity: "error", message,
    fix_url: `/admin/leadgen/sections/${pay.public_id}/edit?q=${row.qid}&tab=content`,
  })));
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toEqual([
    { quote: quote.public_id, funnel: funnel.public_id, section: pay.public_id },
  ]);
  // studio/add-part.ts:73 stores the Contact email box inside a Stack.
  await shared(await section("Contact", [stack(email), next]));
  expect(await emailRows()).toEqual([]);
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toEqual([]);
  expect((await route(pay.public_id)).some(row => row.rule === "email_before_checkout")).toBe(false);
});

it("checks each active arm independently and never counts an email beside or after the checkout", async () => {
  const account = await offer("Club", "app_account");
  const pay = await section("Payment", [checkout("pay", { offer: account.id })]);
  const contact = await section("Email", [email, next]);
  await place([[contact], [pay]]);
  const experiment = await save("POST", "/funnels/" + funnel.public_id + "/experiments", {});
  await save("POST", "/experiments/" + experiment.public_id + "/start", {}, 200);
  const arm = await save("POST", "/variants/" + variant.public_id + "/fork", {});
  await place([[contact, pay]], arm);
  expect(await emailRows()).toEqual([expected(pay, "pay")]);
  await place([[pay], [contact]], arm);
  expect(await emailRows()).toEqual([expected(pay, "pay")]);
  await place([[pay]], variant);
  expect(await emailRows()).toEqual([expected(pay, "pay")]);
  const second = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second" });
  await markNewerEngine(db, second.public_id); // CR-S2-8: the second funnel places the same Checkout
  await place([[pay]], second.variants[0]);
  expect((await emailRows()).map(row => row.key).sort()).toEqual([expected(pay, "pay").key, expected(pay, "pay", second).key].sort());
  await save("PATCH", "/funnels/" + second.public_id, { status: "archived" });
  expect(await emailRows()).toEqual([expected(pay, "pay")]);
});

it("attributes a split only to its non-archived app-account members, including a zero-share member", async () => {
  const account = await offer("Club", "app_account"), mail = await offer("Pass", "email"), legacy = await offer("Original");
  const split = await save("POST", "/auctions", { quote_id: quote.id, auction_name: "Membership split", auction_type: "static" });
  await save("PUT", "/dyn/l8/auctions/" + split.public_id + "/members", {
    members: [{ offer: account.id, share: 0 }, { offer: mail.id, share: 100 }],
  });
  const pay = await section("Offers", [checkout("split", { auction: split.public_id }), checkout("mail", { offer: mail.id }),
    checkout("original", { offer: legacy.id }), checkout("addon", { follow_payment: true }, { mode: "one_tap" })]);
  await place([[pay]]);
  expect(await emailRows()).toEqual([expected(pay, "split")]);
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toEqual([
    { quote: quote.public_id, funnel: funnel.public_id, section: pay.public_id },
  ]);
  expect(await offerFunnelsMissingEmail(env.DB, mail.id)).toEqual([]);
  expect(await offerFunnelsMissingEmail(env.DB, legacy.id)).toEqual([]);
  await save("PUT", "/dyn/l8/offers/" + account.id, { ...account, status: "archived" });
  expect(await emailRows()).toEqual([]);
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toEqual([]);
});

it("returns only the requested section's findings across shared pages, variant placements and pop-up rules", async () => {
  const account = await offer("Club", "app_account");
  const pay = await section("Checkout", [checkout("pay", { offer: account.id })]);
  const other = await newQuote("Renewals");
  await markNewerEngine(db, other.funnels[0]!.public_id); // CR-S2-8: the other quote's funnel places the same Checkout
  const copy = { type: "TextBlock", question_id: "copy", props: { text: "{{unknown}}" } };
  const unrelated = await section("More information", [copy]);
  const unplaced = await section("Library only", [copy]);
  await shared(pay);
  await place([[unrelated]]);
  await place([[pay]], other.funnels[0]!.variants[0]);
  const popup = await section("Contact pop-up", [email, copy], { display_mode: "popup" });
  for (const owner of [quote, other]) await save("PUT", "/dyn/l7/settings?quote=" + owner.public_id, {
    rules: [{ id: "details", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }],
  });
  db.prepare("PRAGMA query_only = ON").run();
  const findings = await route(pay.public_id);
  expect(findings.every(row => row.section === pay.public_id)).toBe(true);
  expect(findings.filter(row => row.rule === "email_before_checkout")).toEqual([
    { ...expected(pay, "pay"), quote: quote.public_id, quote_name: quote.quote_name },
    { ...expected(pay, "pay", other.funnels[0]), quote: other.public_id, quote_name: other.quote_name },
  ]);
  const popupRows = await route(popup.id);
  expect(popupRows.every(row => row.section === popup.public_id)).toBe(true);
  expect(popupRows.filter(row => row.rule === "raw_code").map(row => row.quote)).toEqual([quote.public_id, other.public_id]);
  expect(await route(unplaced.public_id)).toEqual([]);
  const missing = await admin.request(prefix + "/dyn/check/section/999999", {}, env);
  expect(missing.status).toBe(404);
});

it("includes older shared pages with direct section placements in the section and offer checks", async () => {
  const account = await offer("Club", "app_account");
  const pay = await section("Payment", [checkout("pay", { offer: account.id })]);
  const other = await newQuote("Earlier import");
  await markNewerEngine(db, other.funnels[0]!.public_id); // CR-S2-8: the other quote's funnel shares the Checkout page
  await shared(pay, other);
  // Represent a saved pre-slot placement (resolver.ts:2173-2186) using the API-created rows.
  db.prepare("UPDATE leadgen_funnel_variant_sections SET quote_id = NULL, variant_id = ?, slot_id = NULL WHERE quote_id = ?")
    .run(variant.id, other.id);
  db.prepare("DELETE FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT id FROM leadgen_funnel_pages WHERE quote_id = ?)")
    .run(other.id);
  expect((await route(pay.public_id)).filter(row => row.rule === "email_before_checkout").map(row => row.quote).sort())
    .toEqual([quote.public_id, other.public_id].sort());
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toContainEqual({
    quote: other.public_id, funnel: other.funnels[0]!.public_id, section: pay.public_id,
  });
  // Older funnels can also have only archived versions (quotes-handlers.ts:5148).
  db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?").run(other.funnels[0]!.id);
  expect(await offerFunnelsMissingEmail(env.DB, account.id)).toEqual([
    { quote: quote.public_id, funnel: funnel.public_id, section: pay.public_id },
  ]);
});

it.each(["part-checkout", "part-plan-cards"])("renders the selected %s's findings and fix links through the real section route", async entry => {
  const account = await offer("Club", "app_account"), mail = await offer("Pass", "email");
  for (const key of ["stripe_secret_key", "stripe_publishable_key"]) {
    await save<void>("PUT", "/dyn/vault/product_offer/" + mail.id + "/" + key, { value: "fixture-key" }, 204);
  }
  const props = entry === "part-plan-cards" ? { show: { plans: true, payment: false } } : {};
  const pay = await section("Checkout", [checkout("club", { offer: account.id }, props), checkout("pass", { offer: mail.id }, props)]);
  await place([[pay]]);
  const [club, pass] = pay.content_json.components;
  const control = entry + "/content/warnings-on-this-part";
  const raw = entry + "/content/advanced/raw-part-data";
  // Supply L9a-36/L9a-37's binding at the normal renderer/binder boundary.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "9a", entries: [entry], pending: [], bindings: {
    [control]: { kind: "widget", widget: "advanced", covers: [control], owns: [], config: { view: "part-warnings" } },
    [raw]: { kind: "widget", widget: "advanced", covers: [raw], owns: ["props", "layout", "conditional"] },
  } }]);
  const document = miniDocument(renderInspectorV2({ sectionPublicId: pay.public_id, quoteId: quote.id, live: false }, { entries: [entry] }));
  type Inspector = { populate(entry: string, node: Part): void; collect(node: Part): { changed: boolean } };
  const window = {} as { __LG_INSPECTOR__: Inspector };
  const read = vi.fn((path: string, init: RequestInit) => admin.request(path, init, env));
  new Script(inspectorClientScript()).runInNewContext({ window, document, fetch: read });
  const inspector = window.__LG_INSPECTOR__;
  let selected = club!;
  let saved!: () => void;
  Object.assign(inspector, { studio: {
    state: () => ({ public_id: pay.public_id }), selected: () => selected,
    on: (event: string, cb: () => void) => { if (event === "saved") saved = cb; },
  } });
  const field = document.querySelector(`[data-insp-control="${control}"]`)!;
  inspector.populate(entry, club!);
  // INT-M19 gate fix (43180cc9 L9b-25): each placed offer's never-checked provider IDs add one warning row apiece.
  const unchecked = (name: string) => [
    `Price “price_four_weeks” has not been checked yet (offer ${name}, plan Four weeks)Fix ›`,
    `Plan “four_weeks” has not been checked yet (offer ${name}, plan Four weeks)Fix ›`,
  ];
  const rows = () => field.querySelectorAll("li").map(li => li.textContent);
  await vi.waitFor(() => expect(field.querySelectorAll("li")).toHaveLength(4));
  expect(rows().filter(text => text.includes("has not been checked yet"))).toEqual(unchecked("Club"));
  expect(field.querySelector(".form-label")?.textContent).toBe("Warnings");
  expect(field.querySelector('[aria-label="Warnings on this part"]')?.querySelectorAll("li")).toHaveLength(4);
  const row = field.querySelectorAll("li").find(li => li.querySelector("strong")?.textContent === message)!;
  expect(row.querySelector(".form-help")?.textContent).toBe("No screen before this one asks for an email · Add an Email part on an earlier screen ›");
  expect(row.querySelector("a")?.getAttribute("href")).toBe(`/admin/leadgen/sections/${pay.public_id}/edit?q=club&tab=content`);
  expect(field.querySelector("[data-raw-edit]")).toBeNull();
  const rawField = document.querySelector(`[data-insp-control="${raw}"]`)!;
  rawField.querySelector("[data-raw-view]")!.click();
  expect(JSON.parse(rawField.querySelector("[data-raw-preview]")!.textContent)).toEqual(club);
  expect(inspector.collect(club!).changed).toBe(false);
  await shared(await section("Contact", [email, next]));
  saved();
  await vi.waitFor(() => expect(field.querySelectorAll("li")).toHaveLength(3));
  expect(field.textContent).toContain("Checkout offer has no payment keys (Club)");
  expect(field.textContent).not.toContain(message);
  expect(rows().filter(text => text.includes("has not been checked yet"))).toEqual(unchecked("Club"));
  selected = pass!;
  inspector.populate(entry, selected);
  // Pass has its keys and asks for email itself: only its never-checked provider IDs remain (L9b-25).
  await vi.waitFor(() => expect(rows()).toEqual(unchecked("Pass")));
  expect(read.mock.calls.every(([path, init]) => path === prefix + "/dyn/check/section/" + pay.public_id
    && (init.method ?? "GET") === "GET")).toBe(true);
});
