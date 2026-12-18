import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { offerIdVerdict, type OfferIdCheck } from "../src/admin/leadgen/dynamic/l8/offers-handlers";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc, type OfferReadyRow } from "../src/public/leadgen/dynamic/l8/model";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const offers = "/dyn/l8/offers";
const stripe = "https://stripe.ids.test";
const app = "https://app.ids.test/app";
const ref = "catalog_entry";
const price = stripe + "/v1/prices/" + ref;
const coupon = stripe + "/v1/coupons/" + ref;
const plans = app + "/stripe/plans";
const secret = "id-verdict-test-credential";
// The app stand-in uses the checkout catalogue envelope (test-ui/dyn-l10-mock.ts:337).
const plan = { _id: ref, name: "App membership", type: "monthly", category: "join", price: 900, currency: "usd",
  stripePriceId: "price_regular", interval: "month", intervalCount: 1 };
const responses = new Map<string, () => Response>();
const requests: string[] = [];
const unexpected: string[] = [];
let db: SqliteDb;
let bindings: Env;
let cache: ReturnType<typeof makeKvStub>;

// The activation preflight also runs with only a DB argument inside a Worker.
vi.mock("cloudflare:workers", async original => ({
  ...await original<typeof import("cloudflare:workers")>(), get env() { return bindings; },
}));

const standIn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const path = url.origin + url.pathname;
  requests.push(path);
  const response = responses.get(path);
  if (!response || request.method !== "GET" || ![new URL(stripe).origin, new URL(app).origin].includes(url.origin)) {
    unexpected.push(request.method + " " + request.url);
    throw new Error("Unexpected provider request");
  }
  return response();
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  clearPlanCache();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.stubGlobal("fetch", standIn);
  db = createDb();
  cache = makeKvStub();
  bindings = { ...env(db), CACHE: cache.kv, LEADGEN_CONFIG_SIGNING_KEY: "verdict-test-vault", DYN_STRIPE_API_BASE: stripe };
  requests.length = unexpected.length = 0;
  responses.clear();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  clearPlanCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  db.close();
  // Provider adapters catch transport errors. Assert outside them so an unexpected host always fails the test.
  expect(unexpected).toEqual([]);
});

async function api<T>(method: string, path: string, body?: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const res = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 180)).toBe(status);
  return JSON.parse(text) as T;
}

const paths = {
  price: "products[0].provider_ref", intro: "products[0].intro_provider_ref", list: "price_lists[0].items[0].provider_ref",
  plan: "products[0].app_plan_id", product: "products[0].provider_ref", payproList: "price_lists[0].items[0].provider_ref",
};
type Field = keyof typeof paths;
type SavedOffer = OfferDoc & { id: string };
function draft(field?: Field): OfferDoc {
  return {
    name: "Membership", provider: field === "product" || field === "payproList" ? "paypro" : "stripe", mode: "test",
    products: [{ key: "monthly", name: "Monthly", kind: "subscription", addon: false, regular_cents: 900,
      interval: { unit: "week", count: 4 }, labels: [], provider_ref: field === "price" || field === "product" ? ref : "",
      ...(field === "intro" && { intro_provider_ref: ref }), ...(field === "plan" && { app_plan_id: ref }) }],
    // INT-M19 gate fix (4838fcd8 R2-2 refuses a sale or extra item without its coupon ID at save):
    // the list stays "extra" only when its item carries the checked ID; otherwise it is a code list.
    price_lists: [{ name: "Member prices", kind: field === "list" || field === "payproList" ? "extra" : "code",
      items: [{ product: "monthly", price_cents: 700,
      provider_ref: field === "list" || field === "payproList" ? ref : "" }] }],
    settings: DEFAULT_OFFER_SETTINGS, payment_settings: { app_api_base: app }, codes: { from_link: false, items: [] },
  };
}
const save = (doc: OfferDoc) => api<SavedOffer>("POST", offers, doc);
const check = (id: string) => api<OfferIdCheck>("GET", offers + "/" + id + "/id-check");
const putKey = (id: string, value = secret) => vaultPut(bindings.DB, bindings, { kind: "product_offer", id }, "stripe_secret_key", value);

function snapshot() {
  const tables = ["leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists",
    "leadgen_dyn_price_list_items", "leadgen_dyn_codes", "leadgen_dyn_vault"];
  return JSON.stringify([db.prepare("SELECT total_changes()").get(),
    ...tables.map(table => db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all())]);
}

type Reply = "found" | "missing" | 500 | "timeout";
function reply(url: string, outcome: Reply) {
  responses.set(url, () => {
    if (outcome === "timeout") throw new DOMException("Stand-in deadline", "TimeoutError");
    if (outcome === 500) return Response.json({}, { status: 500 });
    if (url === plans) return Response.json({ success: true, data: outcome === "found" ? [plan] : [] });
    if (outcome === "missing") return Response.json({}, { status: 404 });
    return Response.json(url === coupon ? { id: ref, name: "Member coupon" } : { id: ref, nickname: "Member price" });
  });
}

type Row = OfferIdCheck["rows"][number];
type Example = {
  field: Field; kind: Row["kind"]; status: Row["status"]; lookups: [string, Reply][];
  reason?: RegExp; missing?: "key" | "base";
};
const examples: Example[] = [
  { field: "price", kind: "stripe_price", status: "found", lookups: [[price, "found"]] },
  { field: "price", kind: "stripe_price", status: "not_found", lookups: [[price, "missing"]] },
  { field: "intro", kind: "stripe_price", status: "found", lookups: [[price, "found"]] },
  { field: "intro", kind: "stripe_price", status: "not_found", lookups: [[price, "missing"]] },
  { field: "list", kind: "stripe_coupon", status: "found", lookups: [[coupon, "found"]] },
  { field: "list", kind: "stripe_price", status: "found", lookups: [[coupon, "missing"], [price, "found"]] },
  { field: "list", kind: "stripe_coupon", status: "not_found", lookups: [[coupon, "missing"], [price, "missing"]] },
  { field: "plan", kind: "app_plan", status: "found", lookups: [[plans, "found"]] },
  { field: "plan", kind: "app_plan", status: "not_found", lookups: [[plans, "missing"]] },
  { field: "product", kind: "paypro_product", status: "not_checked", lookups: [], reason: /PayPro offers no product lookup/ },
  { field: "payproList", kind: "paypro_product", status: "not_checked", lookups: [], reason: /PayPro offers no product lookup/ },
];
for (const field of ["price", "intro", "list"] as const) {
  const kind = field === "list" ? "stripe_coupon" : "stripe_price";
  examples.push({ field, kind, status: "not_checked", lookups: [], missing: "key", reason: /stripe_secret_key/ });
  for (const outcome of [500, "timeout"] as const) {
    const reason = outcome === 500 ? /500/ : /timed out/i;
    examples.push({ field, kind, status: "not_checked", lookups: [[field === "list" ? coupon : price, outcome]], reason });
    if (field === "list") examples.push({ field, kind, status: "not_checked", lookups: [[coupon, "missing"], [price, outcome]], reason });
  }
}
examples.push(
  { field: "plan", kind: "app_plan", status: "not_checked", lookups: [], missing: "base", reason: /app_api_base/ },
  { field: "plan", kind: "app_plan", status: "not_checked", lookups: [[plans, 500]], reason: /500/ },
  { field: "plan", kind: "app_plan", status: "not_checked", lookups: [[plans, "timeout"]], reason: /timed out/i },
);

it.each(examples)("checks $field as $kind → $status ($lookups $missing)", async ({ field, kind, status, lookups, missing, reason }) => {
  const input = draft(field);
  if (missing === "base") delete input.payment_settings;
  const offer = await save(input);
  if (input.provider === "stripe" && missing !== "key") await putKey(offer.id);
  const before = snapshot();
  expect(requests).toEqual([]);
  for (const [url, outcome] of lookups) reply(url, outcome);
  const result = await check(offer.id);
  const names = { stripe_price: "Member price", stripe_coupon: "Member coupon", app_plan: plan.name, paypro_product: "" };
  expect(result).toEqual({
    offer: offer.id, verdict: { found: "ok", not_found: "problems", not_checked: "unchecked" }[status],
    rows: [{ path: paths[field], id: ref, kind, status, ...(status === "found" && { name: names[kind] }),
      ...(reason && { reason: expect.stringMatching(reason) }) }],
  });
  expect(await offerIdVerdict(bindings, offer.id)).toEqual(result);
  expect(requests).toEqual(lookups.map(([url]) => url));
  expect(snapshot()).toBe(before);
  expect([...cache.store.values()].join("")).not.toContain(secret);
});

it("returns ok with no rows for a saved offer with no IDs, and 404 and null for an unknown offer", async () => {
  const offer = await save(draft());
  const before = snapshot();
  expect(await check(offer.id)).toEqual({ offer: offer.id, verdict: "ok", rows: [] });
  expect(await offerIdVerdict(bindings, offer.id)).toEqual({ offer: offer.id, verdict: "ok", rows: [] });
  await api("GET", offers + "/lgpo_missing/id-check", undefined, 404);
  expect(await offerIdVerdict(bindings, "lgpo_missing")).toBeNull();
  expect(await offerIdVerdict(bindings, "lgpo_missing", { fetchImpl: standIn })).toBeNull();
  expect(requests).toEqual([]);
  expect(snapshot()).toBe(before);
});

it("gives not_found precedence over not_checked, and not_checked over found, on an explicit recheck", async () => {
  const input = draft("price");
  input.products[0]!.app_plan_id = ref;
  const offer = await save(input);
  await putKey(offer.id);
  const before = snapshot();
  reply(price, "missing");
  reply(plans, 500);
  const bad = await check(offer.id);
  expect(bad.verdict).toBe("problems");
  expect(bad.rows.map(row => row.status)).toEqual(["not_found", "not_checked"]);
  expect(await offerIdVerdict(bindings, offer.id)).toEqual(bad);
  reply(price, "found");
  const injected = vi.fn(standIn);
  const partial = await offerIdVerdict(bindings, offer.id, { fetchImpl: injected });
  expect(injected).toHaveBeenCalledTimes(2);
  expect(partial?.verdict).toBe("unchecked");
  expect(partial?.rows.map(row => row.status)).toEqual(["found", "not_checked"]);
  expect(await check(offer.id)).toEqual(partial);
  expect(snapshot()).toBe(before);
});

it("requires a fresh check after the saved IDs, app endpoint, mode or Stripe credential change", async () => {
  const input = draft("price");
  input.products[0]!.app_plan_id = ref;
  const offer = await save(input);
  await putKey(offer.id);
  reply(price, "found");
  reply(plans, "found");
  expect((await check(offer.id)).verdict).toBe("ok");
  const callCount = requests.length;
  const puts = vi.spyOn(bindings.CACHE, "put");
  for (const changed of [
    { ...offer, products: [{ ...offer.products[0]!, provider_ref: "other_price" }] },
    { ...offer, payment_settings: { app_api_base: "https://different-app.ids.test/app" } },
    { ...offer, provider: "paypro" },
    { ...offer, mode: "live" },
  ]) {
    await api("PUT", offers + "/" + offer.id, changed);
    expect((await offerIdVerdict(bindings, offer.id))?.verdict).toBe("unchecked");
  }
  await api("PUT", offers + "/" + offer.id, offer);
  await putKey(offer.id, "rotated-test-credential");
  expect((await offerIdVerdict(bindings, offer.id))?.verdict).toBe("unchecked");
  expect(requests).toHaveLength(callCount);
  expect(puts).not.toHaveBeenCalled();
});

it("keeps a newer verdict when a check finishes after its offer was edited and checked again", async () => {
  const offer = await save(draft("price"));
  await putKey(offer.id);
  reply(price, "missing");
  expect((await check(offer.id)).verdict).toBe("problems");

  let started!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; });
  const resume = new Promise<void>(resolve => { release = resolve; });
  const slow = offerIdVerdict(bindings, offer.id, { fetchImpl: async (input, init) => {
    const response = await standIn(input, init);
    started();
    await resume;
    return response;
  } });
  await waiting;
  let latest: OfferIdCheck;
  try {
    offer.products[0]!.provider_ref = "corrected";
    await api("PUT", offers + "/" + offer.id, offer);
    responses.set(stripe + "/v1/prices/corrected", () => Response.json({ id: "corrected", nickname: "New price" }));
    latest = await check(offer.id);
    expect(latest.verdict).toBe("ok");
  } finally {
    release();
  }
  expect(await slow).toEqual(latest);
  expect(await offerIdVerdict(bindings, offer.id)).toEqual(latest);
});

it("uses the saved provider results in offer readiness and the list's first failure", async () => {
  const input = draft("price");
  input.products[0]!.app_plan_id = ref;
  const offer = await save(input);
  const paypro = await save(draft("product"));
  for (const key of ["stripe_secret_key", "stripe_publishable_key", "app_internal_key"]) {
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id }, key, secret);
  }
  reply(price, "missing");
  reply(plans, "found");
  expect((await check(offer.id)).verdict).toBe("problems");
  await check(paypro.id);
  const before = snapshot();
  const puts = vi.spyOn(bindings.CACHE, "put");
  const ready = (id: string) => api<{ ready: boolean; rows: OfferReadyRow[] }>("GET", offers + "/" + id + "/ready");
  const result = await ready(offer.id);
  expect(result.ready).toBe(false);
  const detail = `“${ref}” was not found in Stripe.`;
  expect(result.rows).toContainEqual(expect.objectContaining({ check: "Stripe price and coupon IDs found in Stripe", ok: false, detail }));
  expect(result.rows).toContainEqual(expect.objectContaining({ check: "App plan IDs known to the app", ok: true }));
  expect((await ready(paypro.id)).rows).toContainEqual(expect.objectContaining({
    check: "PayPro products found in PayPro", ok: null, detail: expect.stringMatching(/not checked.*PayPro offers no product lookup/),
  }));
  const list = await api<{ items: unknown[] }>("GET", offers + "/ready");
  expect(list.items).toContainEqual({ id: offer.id, check: detail });
  expect(puts).not.toHaveBeenCalled();
  expect(requests).toEqual([price, plans]);
  expect(snapshot()).toBe(before);
});

type Quote = { id: number; public_id: string; quote_name: string; funnels: { variants: { public_id: string }[] }[] };
const createQuote = () => api<Quote>("POST", "/quotes", { quote_name: "Payment checks", activity: "quote_funnel", verticals: ["life"] });
async function placeCheckouts(quote: Quote, sources: Array<{ offer: string } | { auction: string }>) {
  const section = await api<{ public_id: string }>("POST", "/sections", { section_name: "Choose a plan", headline_text: "Membership",
    activity: "quote_funnel", vertical: "life", status: "active", content_json: { components: [
      { type: "Stack", question_id: "group", children: sources.map((source, i) => ({
        type: "Checkout", question_id: "pay_" + i, props: { source },
      })) }, { type: "ContinueButton", question_id: "next" },
    ] } });
  await markNewerEngine(db); // CR-S2-8: Checkout parts are a newer-engine feature
  await api("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id,
    { pages: [{ slots: [{ kind: "fixed", section_id: section.public_id }] }] });
  return section;
}

async function idProblems(quote: Quote, context?: Env) {
  const { checkQuoteProblems } = await import("../src/admin/leadgen/dynamic/check/index");
  return (await checkQuoteProblems(bindings.DB, quote, context)).filter(row => row.path.startsWith("activation.check.provider_id."));
}

it("shows the stored ID on its checkout, warns on PayPro, and clears a repaired coupon without calling providers on load", async () => {
  const input = draft("list");
  // Price lists need not be in product order. The problem belongs to Monthly.
  input.products.unshift({ ...input.products[0]!, key: "annual", name: "Annual" });
  const offer = await save(input);
  const paypro = await save({ ...draft("product"), name: "Day pass" });
  await putKey(offer.id);
  const quote = await createQuote();
  const section = await placeCheckouts(quote, [{ offer: offer.id }, { offer: paypro.id }]);
  await api("GET", offers + "/" + offer.id);
  await api("GET", offers + "/" + offer.id + "/ready");
  const { size } = cache.store;
  const never = await idProblems(quote, bindings);
  expect(never).toHaveLength(2);
  expect(never.every(row => row.severity === "warning" && row.message.includes("has not been checked yet"))).toBe(true);
  expect(cache.store.size).toBe(size);
  expect(requests).toEqual([]);

  const before = snapshot();
  reply(coupon, "missing");
  reply(price, "missing");
  expect((await check(offer.id)).rows[0]).toMatchObject({ kind: "stripe_coupon", id: ref, status: "not_found" });
  expect((await check(paypro.id)).verdict).toBe("unchecked");
  const puts = vi.spyOn(bindings.CACHE, "put");
  // A fresh DB wrapper and Worker binding read the same persisted verdict as the request context.
  bindings = { ...bindings, DB: env(db).DB };
  const problems = await idProblems(quote);
  expect(problems).toHaveLength(2);
  expect(problems[0]).toMatchObject({ severity: "error", message: `Coupon “${ref}” is not found in Stripe (offer Membership, plan Monthly)`,
    fix_url: `/admin/leadgen/sections/${section.public_id}/edit?q=pay_0&tab=content` });
  expect(problems[1]).toMatchObject({ severity: "warning", message: expect.stringMatching(/not checked with PayPro.*Day pass.*Monthly/) });
  expect(await idProblems(quote, bindings)).toEqual(problems);
  expect(puts).not.toHaveBeenCalled();
  expect(requests).toEqual([coupon, price]);
  reply(coupon, "found");
  expect((await check(offer.id)).verdict).toBe("ok");
  expect(await idProblems(quote)).toEqual([problems[1]]);
  expect(requests).toEqual([coupon, price, coupon]);
  expect(snapshot()).toBe(before);
});

it("checks the active members of a placed split without reading provider IDs for unrelated offers", async () => {
  const member = await save(draft("intro"));
  await putKey(member.id);
  reply(price, "missing");
  expect((await check(member.id)).verdict).toBe("problems");
  await save({ ...draft("price"), name: "Elsewhere" });
  const quote = await createQuote();
  const split = await api<{ public_id: string }>("POST", "/auctions", { quote_id: quote.id, auction_name: "Membership", auction_type: "static" });
  await api("PUT", "/dyn/l8/auctions/" + split.public_id + "/members", { members: [{ offer: member.id, share: 100 }] });
  await placeCheckouts(quote, [{ auction: split.public_id }]);
  const rows = await idProblems(quote, bindings);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ severity: "error", message: `Intro price “${ref}” is not found in Stripe (offer Membership, plan Monthly)` });
  expect(requests).toEqual([price]);
});
