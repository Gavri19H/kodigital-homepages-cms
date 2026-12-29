import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkOfferIds, type OfferIdCheck } from "../src/admin/leadgen/dynamic/l8/offers-handlers";
import { OFFER_EDITOR_SCRIPT, OFFER_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc, type OfferProduct } from "../src/public/leadgen/dynamic/l8/model";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const editor = "/admin/leadgen/dyn/l8/offers";
const api = "/api" + editor;
const stripeBase = "https://stripe-stand-in.example.test";
const appBase = "https://app-stand-in.example.test/app";
const plansUrl = appBase + "/stripe/plans";
const secret = "offer-id-check-test-credential";
// GET /app/stripe/plans uses the same envelope and fields as test-ui/dyn-l10-mock.ts:337.
const plan = { _id: "walk_plan", name: "Walking membership", type: "weekly", category: "join",
  interval: "week", intervalCount: 4, price: 1999, currency: "usd", stripePriceId: "price_regular" };
const plans = { success: true, data: [plan] };
type IdLists = Partial<Record<"stripe_prices" | "stripe_coupons" | "app_plans", { id: string; name: string }[]>>;
let db: SqliteDb;
let bindings: Env;
const calls: Request[] = [];
const replies = new Map<string, (url: URL) => Response>();

const standIn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  calls.push(request);
  const url = new URL(request.url);
  const reply = replies.get(url.origin + url.pathname);
  if (!reply) throw new Error("Unexpected provider request: " + url.origin + url.pathname);
  return reply(url);
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l8]);
  clearPlanCache();
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "id-check-test-vault", DYN_STRIPE_API_BASE: stripeBase };
  calls.length = 0;
  replies.clear();
  vi.stubGlobal("fetch", standIn);
});

afterEach(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
  clearPlanCache();
  db.close();
  // Inspect calls outside the provider try/catch, so a swallowed assertion cannot pass.
  for (const request of calls) {
    const url = new URL(request.url);
    expect([new URL(stripeBase).host, new URL(appBase).host]).toContain(url.host);
    expect(replies.has(url.origin + url.pathname), request.url).toBe(true);
    expect(request.method).toBe("GET");
    expect(request.headers.get("authorization")).toBe(url.origin === stripeBase ? "Bearer " + secret : null);
  }
});

function reply(url: string, data: unknown, status = 200) {
  replies.set(url, () => Response.json(data, { status }));
}

function product(key: string, provider_ref = "", fields: Partial<OfferProduct> = {}): OfferProduct {
  return { name: key, key, kind: "subscription", addon: false, regular_cents: 1999,
    interval: { unit: "week", count: 4 }, labels: [], provider_ref, ...fields };
}

async function create(products: OfferProduct[], extra: Partial<OfferDoc> = {}) {
  const doc: OfferDoc = { name: "Membership", provider: "stripe", mode: "test", products,
    price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS, ...extra };
  const res = await admin.request(api, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(doc) }, bindings);
  expect(res.status).toBe(201);
  return await res.json() as OfferDoc & { id: string };
}

function putKey(id: string) {
  return vaultPut(bindings.DB, bindings, { kind: "product_offer", id }, "stripe_secret_key", secret);
}

async function read<T>(id: string, operation: "id-check" | "id-lists") {
  const res = await admin.request(`${api}/${id}/${operation}`, {}, bindings);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  const body = await res.text();
  expect(body).not.toContain(secret);
  return JSON.parse(body) as T;
}
const check = (id: string) => read<OfferIdCheck>(id, "id-check");
const lists = (id: string) => read<IdLists>(id, "id-lists");

function storage() {
  const tables = ["leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists",
    "leadgen_dyn_price_list_items", "leadgen_dyn_codes", "leadgen_dyn_vault"];
  return { writes: db.prepare("SELECT total_changes() AS writes").get(),
    rows: tables.map(table => db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all()) };
}

function expectRows(result: OfferIdCheck, expected: Record<string, Partial<OfferIdCheck["rows"][number]>>) {
  expect(result.rows.map(row => row.path).sort()).toEqual(Object.keys(expected).sort());
  for (const row of result.rows) expect(row, row.path).toMatchObject(expected[row.path]!);
}

async function openEditor(id: string, mode: string) {
  const editorScript = mode === "classic" ? OFFER_EDITOR_SCRIPT : OFFER_EDITOR_SCRIPT_V2;
  const callCount = calls.length;
  const page = await admin.request(editor + "/" + id + (mode === "classic" ? "?inspector=1" : ""), {}, bindings);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  expect(document.querySelectorAll("script").some(script => script.textContent.includes(editorScript))).toBe(true);
  const send = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, bindings));
  runInNewContext(editorScript, { document, fetch: send, Event, window: { location: { assign: vi.fn() }, addEventListener: vi.fn() } });
  expect(send).not.toHaveBeenCalled();
  expect(calls).toHaveLength(callCount);
  return { document, form: document.getElementById("l8-offer")!, send };
}

async function chooseId(card: MiniNode, field: string, id: string, name: string) {
  const picker = await vi.waitFor(() => {
    const select = card.querySelector('select[data-l8-id-picker="' + field + '"]')!;
    expect(select?.querySelector('option[value="' + id + '"]')?.textContent).toContain(name);
    return select;
  });
  picker.value = id;
  picker.fire("change");
}

describe("product-offer provider ID checks", () => {
  it("checks every stored ID by OfferDoc path, trying Stripe coupons before prices, without changing a stored row", async () => {
    const offer = await create([
      product("monthly", "price_regular", { intro_provider_ref: "price_intro", app_plan_id: plan._id }),
      product("guide", "price_missing", { app_plan_id: "unknown_plan" }),
      product("plus", "price_offline", { intro_provider_ref: "price_regular" }),
      product("blank"),
    ], {
      price_lists: [
        { key: "club", name: "Club", kind: "code", items: [
          { product: "guide", price_cents: 1000, provider_ref: "SAVE 25" },
          { product: "monthly", price_cents: 1500, provider_ref: "price_club" },
          { product: "blank", price_cents: 1900, provider_ref: "" },
        ] },
        { key: "sale", name: "Sale", kind: "sale", items: [
          { product: "monthly", price_cents: 700, provider_ref: "gone" },
        ] },
      ],
      payment_settings: { app_api_base: appBase + "/" },
      codes: { from_link: false, items: [{ kind: "discount", code: "JOIN", list: "club" }] },
    });
    await putKey(offer.id);
    reply(plansUrl, plans);
    reply(stripeBase + "/v1/prices/price_regular", { object: "price", id: "price_regular", nickname: "Four weeks", active: true });
    replies.set(stripeBase + "/v1/prices/price_intro", url => Response.json({ object: "price", id: "price_intro", nickname: null, active: true,
      product: url.searchParams.getAll("expand[]").includes("product") ? { id: "prod_trial", name: "Trial" } : "prod_trial" }));
    reply(stripeBase + "/v1/products/prod_trial", { id: "prod_trial", name: "Trial" });
    reply(stripeBase + "/v1/prices/price_missing", {}, 404);
    reply(stripeBase + "/v1/prices/price_offline", {}, 500);
    reply(stripeBase + "/v1/coupons/SAVE%2025", { object: "coupon", id: "SAVE 25", name: "Spring sale", valid: true });
    reply(stripeBase + "/v1/coupons/price_club", {}, 404);
    reply(stripeBase + "/v1/prices/price_club", { object: "price", id: "price_club", nickname: "Members", active: true });
    reply(stripeBase + "/v1/coupons/gone", {}, 404);
    reply(stripeBase + "/v1/prices/gone", {}, 404);
    const before = storage();
    const result = await check(offer.id);
    expect(result).toMatchObject({ offer: offer.id, verdict: "problems" });
    expectRows(result, {
      "products[0].provider_ref": { id: "price_regular", kind: "stripe_price", status: "found", name: "Four weeks" },
      "products[0].intro_provider_ref": { id: "price_intro", kind: "stripe_price", status: "found", name: "Trial" },
      "products[0].app_plan_id": { id: plan._id, kind: "app_plan", status: "found", name: plan.name },
      "products[1].provider_ref": { id: "price_missing", kind: "stripe_price", status: "not_found" },
      "products[1].app_plan_id": { id: "unknown_plan", kind: "app_plan", status: "not_found" },
      "products[2].provider_ref": { id: "price_offline", status: "not_checked", reason: expect.stringMatching(/\S/) },
      "products[2].intro_provider_ref": { id: "price_regular", kind: "stripe_price", status: "found", name: "Four weeks" },
      "price_lists[0].items[0].provider_ref": { id: "SAVE 25", kind: "stripe_coupon", status: "found", name: "Spring sale" },
      "price_lists[0].items[1].provider_ref": { id: "price_club", kind: "stripe_price", status: "found", name: "Members" },
      "price_lists[1].items[0].provider_ref": { id: "gone", status: "not_found" },
    });
    const paths = calls.map(request => new URL(request.url).pathname);
    for (const id of ["price_club", "gone"]) {
      expect(paths.indexOf("/v1/coupons/" + id)).toBeGreaterThanOrEqual(0);
      expect(paths.indexOf("/v1/coupons/" + id)).toBeLessThan(paths.indexOf("/v1/prices/" + id));
    }
    expect(storage()).toEqual(before);
  });

  it("keeps PayPro product and list IDs unchecked while resolving the same offer's app plan", async () => {
    const offer = await create([product("guide", "99001", { app_plan_id: plan._id })], {
      provider: "paypro", payment_settings: { app_api_base: appBase },
      price_lists: [{ name: "Sale", kind: "sale", items: [{ product: "guide", price_cents: 100, provider_ref: "paypro_coupon" }] }],
    });
    reply(plansUrl, plans);
    const before = storage();
    const result = await check(offer.id);
    expect(result.verdict).toBe("unchecked");
    const paypro = { kind: "paypro_product", status: "not_checked", reason: "PayPro offers no product lookup" } as const;
    expectRows(result, {
      "products[0].provider_ref": { ...paypro, id: "99001" },
      "products[0].app_plan_id": { kind: "app_plan", id: plan._id, status: "found", name: plan.name },
      "price_lists[0].items[0].provider_ref": { ...paypro, id: "paypro_coupon" },
    });
    expect(await lists(offer.id)).toEqual({ app_plans: [{ id: plan._id, name: plan.name }] });
    expect(storage()).toEqual(before);
  });

  it.each(["default", "classic"])("%s editor picks a first Stripe intro price with the retained key after switching to PayPro and checks the saved choice", async mode => {
    const offer = await create([product("guide", "price_regular", { app_plan_id: plan._id })], {
      payment_settings: { app_api_base: appBase },
      price_lists: [{ name: "Sale", kind: "sale", items: [{ product: "guide", price_cents: 100, provider_ref: "sale" }] }],
    });
    await putKey(offer.id);
    const switched = { ...offer, provider: "paypro", products: [{ ...offer.products[0]!, provider_ref: "99001" }] };
    const res = await admin.request(api + "/" + offer.id, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(switched) }, bindings);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(0);
    const intro = { object: "price", id: "price_intro", nickname: "Intro month", active: true };
    reply(stripeBase + "/v1/prices/price_intro", intro);
    reply(stripeBase + "/v1/prices", { data: [intro] });
    reply(plansUrl, plans);
    const beforePick = storage();
    const { document, form } = await openEditor(offer.id, mode);
    const guide = form.querySelector('[data-l8-product][data-row-key="guide"]')!;
    const introField = guide.querySelector('[name="intro_provider_ref"]')!;
    expect(introField.value).toBe("");
    guide.querySelector('[data-l8-action="open-id-lists"]')!.click();
    await chooseId(guide, "intro_provider_ref", intro.id, intro.nickname);
    expect(introField.value).toBe(intro.id);
    expect(guide.querySelector('[data-l8-id-picker="provider_ref"]')).toBeNull();
    expect(guide.querySelector('[name="provider_ref"]')!.value).toBe("99001");
    expect(storage()).toEqual(beforePick);
    form.fire("submit");
    await vi.waitFor(() => expect(document.getElementById("l8-offer-status")?.textContent).toBe("Saved"));

    const beforeCheck = storage();
    const result = await check(offer.id);
    expect(result.verdict).toBe("unchecked");
    expectRows(result, {
      "products[0].provider_ref": { kind: "paypro_product", id: "99001", status: "not_checked", reason: "PayPro offers no product lookup" },
      "products[0].intro_provider_ref": { kind: "stripe_price", id: intro.id, status: "found", name: intro.nickname },
      "products[0].app_plan_id": { kind: "app_plan", id: plan._id, status: "found", name: plan.name },
      "price_lists[0].items[0].provider_ref": { kind: "paypro_product", id: "sale", status: "not_checked", reason: "PayPro offers no product lookup" },
    });
    expect(await lists(offer.id)).toEqual({
      stripe_prices: [{ id: intro.id, name: intro.nickname }], app_plans: [{ id: plan._id, name: plan.name }],
    });
    expect(storage()).toEqual(beforeCheck);
  });

  it("names the missing offer-specific key and app base and makes no provider requests", async () => {
    const other = await create([product("other")]);
    await putKey(other.id);
    const offer = await create([product("guide", "price_a", { app_plan_id: "plan_a" })]);
    const result = await check(offer.id);
    expect(result.verdict).toBe("unchecked");
    expectRows(result, {
      "products[0].provider_ref": { id: "price_a", status: "not_checked", reason: expect.stringMatching(/stripe[ _-]+secret[ _-]+key/i) },
      "products[0].app_plan_id": { id: "plan_a", status: "not_checked", reason: expect.stringMatching(/app.*(base|url)/i) },
    });
    expect(await lists(offer.id)).toEqual({});
    expect(calls).toHaveLength(0);
  });

  it("distinguishes provider errors and timeouts from a missing price, coupon or plan", async () => {
    const offer = await create([product("guide", "price_denied", { intro_provider_ref: "price_timeout", app_plan_id: "plan_a" })], {
      payment_settings: { app_api_base: appBase },
      price_lists: ["limited", "fallback_offline"].map(id => ({ name: id, kind: "extra",
        items: [{ product: "guide", price_cents: 100, provider_ref: id }] })),
    });
    await putKey(offer.id);
    reply(stripeBase + "/v1/prices/price_denied", { error: { message: "Invalid credential " + secret } }, 401);
    replies.set(stripeBase + "/v1/prices/price_timeout", () => { throw new DOMException("Timed out", "TimeoutError"); });
    reply(stripeBase + "/v1/coupons/limited", {}, 429);
    reply(stripeBase + "/v1/coupons/fallback_offline", {}, 404);
    reply(stripeBase + "/v1/prices/fallback_offline", {}, 503);
    reply(plansUrl, { success: false }, 500);
    const result = await check(offer.id);
    expect(result.verdict).toBe("unchecked");
    expect(result.rows.map(row => row.id).sort()).toEqual(["fallback_offline", "limited", "plan_a", "price_denied", "price_timeout"]);
    for (const row of result.rows) {
      expect(row.status, row.path).toBe("not_checked");
      expect(row.reason).toMatch(/\S/);
    }
  });

  it("returns provider IDs and names from one bounded Stripe page and the app catalog", async () => {
    const offer = await create([product("guide")], { payment_settings: { app_api_base: appBase + "/" } });
    await putKey(offer.id);
    replies.set(stripeBase + "/v1/prices", url => Response.json({ has_more: true, data: [
      { id: "price_member", nickname: "Membership", active: true },
      { id: "price_trial", nickname: null, active: true,
        product: url.searchParams.getAll("expand[]").includes("data.product") ? { id: "prod_trial", name: "Trial" } : "prod_trial" },
    ] }));
    reply(stripeBase + "/v1/products/prod_trial", { id: "prod_trial", name: "Trial" });
    reply(stripeBase + "/v1/coupons", { has_more: true, data: [
      { id: "member", name: "Member savings", valid: true }, { id: "old", name: "Expired", valid: false },
    ] });
    reply(plansUrl, plans);
    const before = storage();
    expect(await lists(offer.id)).toEqual({
      stripe_prices: [{ id: "price_member", name: "Membership" }, { id: "price_trial", name: "Trial" }],
      stripe_coupons: [{ id: "member", name: "Member savings" }],
      app_plans: [{ id: plan._id, name: plan.name }],
    });
    for (const resource of ["prices", "coupons"]) {
      const requests = calls.map(request => new URL(request.url)).filter(url => url.pathname === "/v1/" + resource);
      expect(requests).toHaveLength(1);
      const params = requests[0]!.searchParams;
      expect(Number(params.get("limit"))).toBeGreaterThan(0);
      expect(Number(params.get("limit"))).toBeLessThanOrEqual(100);
      expect(params.has("starting_after")).toBe(false);
      if (resource === "prices") expect(params.get("active")).toBe("true");
    }
    expect(storage()).toEqual(before);
  });

  it("supports an injected provider client on a saved offer with all IDs found", async () => {
    const offer = await create([product("guide", "price_a", { app_plan_id: plan._id })],
      { payment_settings: { app_api_base: appBase } });
    await putKey(offer.id);
    reply(stripeBase + "/v1/prices/price_a", { object: "price", id: "price_a", nickname: "Guide", active: true });
    reply(plansUrl, plans);
    const unexpected = vi.fn<typeof fetch>().mockRejectedValue(new Error("Injected client required"));
    vi.stubGlobal("fetch", unexpected);
    const result = await checkOfferIds(bindings, offer, { fetchImpl: standIn });
    expect(result).toMatchObject({ offer: offer.id, verdict: "ok" });
    expectRows(result, {
      "products[0].provider_ref": { kind: "stripe_price", status: "found", name: "Guide" },
      "products[0].app_plan_id": { kind: "app_plan", status: "found", name: plan.name },
    });
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("returns an empty check for blank IDs and registers only GET on saved offers", async () => {
    const offer = await create([product("blank", "", { intro_provider_ref: "", app_plan_id: "" })], {
      // A code list: R2-2 refuses a sale or extra item without its coupon ID at save.
      price_lists: [{ name: "Club", kind: "code", items: [{ product: "blank", price_cents: 100, provider_ref: "" }] }],
    });
    const before = storage();
    expect(await check(offer.id)).toEqual({ offer: offer.id, verdict: "ok", rows: [] });
    for (const suffix of ["id-check", "id-lists"]) {
      expect((await admin.request(`${api}/lgpo_missing/${suffix}`, {}, bindings)).status).toBe(404);
      for (const method of ["POST", "PUT", "DELETE"]) {
        const res = await admin.request(`${api}/${offer.id}/${suffix}`, { method }, bindings);
        expect([404, 405]).toContain(res.status);
      }
    }
    expect(storage()).toEqual(before);
    expect(calls).toHaveLength(0);
  });

  it.each(["default", "classic"])("%s editor shows the result on the matching editor rows and keeps picked and typed IDs in the form until Save", async mode => {
    const offer = await create([product("monthly", "price_wrong"), product("guide", "", { name: "Guidebook" })], {
      payment_settings: { app_api_base: appBase },
      price_lists: [{ name: "Sale", kind: "extra", items: [{ product: "guide", price_cents: 100, provider_ref: "club" }] }],
    });
    await putKey(offer.id);
    reply(stripeBase + "/v1/prices/price_wrong", {}, 404);
    reply(stripeBase + "/v1/coupons/club", { id: "club", name: "Members", valid: true });
    reply(stripeBase + "/v1/prices", { data: [{ id: "price_right", nickname: "Monthly membership", active: true }] });
    reply(stripeBase + "/v1/coupons", { data: [{ id: "club", name: "Members", valid: true }] });
    reply(plansUrl, plans);
    const before = storage();
    const { document, form, send } = await openEditor(offer.id, mode);
    expect(calls).toHaveLength(0);

    const monthly = form.querySelector('[data-l8-product][data-row-key="monthly"]')!;
    const provider = monthly.querySelector('[name="provider_ref"]')!;
    const guidePrice = form.querySelector('[data-l8-price-for="guide"]')!;
    const guideCoupon = guidePrice.querySelector('[name="item_ref"]')!;
    expect(guideCoupon.value).toBe("club");
    const button = form.querySelector('[data-l8-action="check-ids"]')!;
    expect(button.textContent).toBe(mode === "default" ? "Check IDs" : "Check every ID with Stripe, PayPro and the app");
    button.click();
    await vi.waitFor(() => expect(provider.parentNode!.querySelector("[data-l8-id-result]")?.textContent).toMatch(/not found/i));
    expect(guideCoupon.parentNode!.querySelector("[data-l8-id-result]")?.textContent).toContain("Members");
    const table = form.querySelector("table[data-l8-id-check]")!;
    const rows = table.querySelector("tbody")!.querySelectorAll("tr");
    expect(rows.find(row => row.textContent.includes("club"))?.querySelector("td")?.textContent).toBe("Sale · Guidebook · Stripe coupon");
    expect(rows.find(row => row.textContent.includes("price_wrong"))?.textContent).toMatch(/not found/i);

    const open = monthly.querySelector('[data-l8-action="open-id-lists"]')!;
    expect(open.textContent).toBe("Lists from Stripe, PayPro and the app");
    open.click();
    await chooseId(monthly, "provider_ref", "price_right", "Monthly membership");
    expect(provider.value).toBe("price_right");
    const intro = monthly.querySelector('[name="intro_provider_ref"]')!;
    const typeId = monthly.querySelector('[data-l8-action="type-id"]')!;
    expect(typeId.textContent).toBe(mode === "classic" ? "Type an ID instead" : "Type ID instead");
    expect(typeId.closest("[hidden]")).toBeNull();
    typeId.click();
    expect(intro.getAttribute("type")).toBe("text");
    expect(intro.closest("[hidden]")).toBeNull();
    expect(intro.hasAttribute("readonly") || intro.disabled).toBe(false);
    intro.value = "price_typed";
    intro.fire("input");
    expect(send.mock.calls.map(([path]) => path)).toEqual([`${api}/${offer.id}/id-check`, `${api}/${offer.id}/id-lists`]);
    expect(storage()).toEqual(before);
    const providerCalls = calls.length;
    form.fire("submit");
    await vi.waitFor(() => expect(document.getElementById("l8-offer-status")?.textContent).toBe("Saved"));
    const saved = await (await admin.request(api + "/" + offer.id, {}, bindings)).json() as OfferDoc;
    expect(saved.products[0]).toMatchObject({ provider_ref: "price_right", intro_provider_ref: "price_typed" });
    expect(saved.price_lists).toEqual(offer.price_lists);
    expect(calls).toHaveLength(providerCalls);
  });
});
