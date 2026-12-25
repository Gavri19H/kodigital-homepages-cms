import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer, loadProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const listPath = "/admin/leadgen/dyn/l8/offers";
const apiPath = "/api" + listPath;
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  db = createDb();
  bindings = env(db);
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
  vi.unstubAllEnvs();
});

async function seed(status: OfferDoc["status"] = "archived") {
  const doc: OfferDoc = {
    name: "Readers & friends", provider: "paypro", mode: "live", status,
    products: [
      {
        key: "monthly", name: "Monthly plan", kind: "subscription", addon: false, regular_cents: 2999,
        first_cents: 0, interval: { unit: "week", count: 4 }, renews_into: "monthly", trial_days: 0,
        provider_ref: "plan_reference", labels: [{ name: "edition", text: "Pocket" }],
      }, {
        key: "guide", name: "Guide <pocket>", kind: "one_time", addon: true, regular_cents: 500,
        interval: { unit: "once", count: 1 }, provider_ref: "", labels: [],
      },
    ],
    price_lists: [
      {
        key: "season", name: "Seasonal", kind: "sale", label: "SAVE {%}",
        starts_at: "2026-11-01T09:30:00.000Z", ends_at: "2026-12-01T13:00:00.000Z",
        items: [{ product: "monthly", price_cents: 1995, provider_ref: "winter_price" }],
      },
      { key: "club", name: "Club prices", kind: "code", items: [] },
    ],
    codes: { from_link: true, items: [{ code: "JOIN", kind: "referral", list: "club" }] },
    settings: { ...DEFAULT_OFFER_SETTINGS, currency: { code: "CAD", show: "visitor", rates: [] } },
  };
  return createProductOffer(bindings.DB, doc);
}

async function page(path: string, status = 200) {
  const res = await admin.request(path, {}, bindings);
  expect(res.status).toBe(status);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  return res.text();
}

function control(scope: MiniNode, label: string): MiniNode {
  const labels = scope.querySelectorAll("label").filter(el =>
    (el.querySelector(".form-label")?.textContent ?? el.textContent.trim()) === label);
  expect(labels, label).toHaveLength(1);
  const input = labels[0]!.querySelector("input,select")!;
  expect(input, label).toBeTruthy();
  if (input.tagName === "SELECT") expect(input.getAttribute("aria-label")).toBe(label);
  return input;
}

function button(scope: MiniNode, text: string): MiniNode {
  const matches = scope.querySelectorAll("button").filter(b => b.textContent === text);
  expect(matches, text).toHaveLength(1);
  return matches[0]!;
}

function fill(scope: MiniNode, label: string, text: string) {
  const input = control(scope, label);
  input.value = text;
  input.fire(input.tagName === "SELECT" ? "change" : "input");
}

function options(scope: MiniNode, label: string) {
  return control(scope, label).querySelectorAll("option").map(option => option.textContent);
}

async function openEditor(id: string) {
  const document = miniDocument(await page(listPath + "/" + id + "?inspector=1"));
  const form = document.getElementById("l8-offer")!;
  const fetch = vi.fn((url: string, init: RequestInit & { credentials: string }) => admin.request(url, init, bindings));
  const assign = vi.fn<(url: string) => void>();
  expect(document.querySelectorAll("script").some(el => el.textContent.includes(OFFER_EDITOR_SCRIPT))).toBe(true);
  runInNewContext(OFFER_EDITOR_SCRIPT, { document, fetch, window: { location: { assign }, addEventListener: vi.fn(), confirm: () => true } });
  const status = form.querySelector('#l8-offer-status[role="status"]')!;
  return { form, fetch, assign, status };
}

describe("product offer admin pages", () => {
  it("shows the Product offers chip and create link only with L8 registered", async () => {
    for (const registered of [false, true]) {
      __resetDynamicRegistryForTests();
      registerDynamicLanes(registered ? [l8] : []);
      // contract scr-offers-list#A1, L9b-18
      const list = "/admin/leadgen/offers";
      const doc = miniDocument(await page(list));
      const chips = doc.querySelectorAll('.toolbar [aria-label="Show"] a').filter(a => a.textContent === "Product offers");
      expect(chips.map(a => a.getAttribute("href"))).toEqual(registered ? [list + "?show=product"] : []);
      const create = doc.querySelectorAll(".lg-offer-create a").filter(a => a.textContent === "+ Product offer");
      expect(create.map(a => a.getAttribute("href"))).toEqual(registered ? [listPath + "/new"] : []);
    }
  });

  it("lists product offers with their names, providers, modes, counts and statuses", async () => {
    const empty = miniDocument(await page(listPath));
    expect(empty.querySelector(".builder-head h1")?.textContent).toBe("Product offers");
    expect(empty.querySelector(".builder-head a")).toMatchObject({ textContent: "+ New product offer" });
    expect(empty.querySelector(".builder-head a")!.getAttribute("href")).toBe(listPath + "/new");
    expect(empty.querySelector("tbody")!.textContent).toContain("No product offers");
    const offer = await seed();
    const list = miniDocument(await page(listPath));
    expect(list.querySelectorAll("th").map(th => th.textContent)).toEqual(["Name", "Provider", "Mode", "Products", "Status", "Actions"]);
    expect(list.querySelectorAll("tbody td").map(td => td.textContent)).toEqual([offer.name, "PayPro", "Live", "2", "archived", "Edit"]);
    expect(list.querySelector("tbody a")!.getAttribute("href")).toBe(listPath + "/" + offer.id);
    expect(list.querySelector("[data-row-actions] a")!.getAttribute("href")).toBe(listPath + "/" + offer.id);
    const filtered = miniDocument(await page(listPath + "?mode=live&status=archived"));
    expect(filtered.querySelector("[data-row-name]")?.textContent).toBe(offer.name);
    expect(filtered.querySelector('[data-filter="status"] a')?.getAttribute("href")).toBe("?mode=live");
    expect(await page(listPath + "?mode=test")).toContain("No product offers");
  });

  it("shows an in-shell 404 for a missing offer", async () => {
    const html = await page(listPath + "/lgpo_missing", 404);
    expect(html).toContain("Product offer not found.");
    expect(html).toContain('aria-label="LeadGen sections"');
  });

  it("saves per-product payment fields on a new card and keeps them through a price-only edit", async () => {
    const { form, fetch, assign } = await openEditor("new");
    fill(form, "Offer name", "Walk subscription");
    button(form, "Add product").click();
    const product = form.querySelector("[data-l8-product]")!;
    fill(product, "Product name", "Four weeks");
    fill(product, "Regular price", "29.99");
    fill(product, "Period unit", "week");
    fill(product, "Billing period", "4");
    fill(product, "Provider price or product ID", "price_four");
    const values = {
      "Intro price id (Stripe)": "price_four_intro", "App plan ID": "plan-four", "Add-on route": "special",
      "Plan type label": "4_week", "PayPro variant": "four_weeks",
    };
    for (const [label, text] of Object.entries(values)) fill(product, label, text);
    expect(options(product, "Add-on route")).toEqual(["None", "Special add-on", "Feature unlock"]);
    const payment = {
      intro_provider_ref: "price_four_intro", app_plan_id: "plan-four", addon_route: "special",
      plan_type_label: "4_week", paypro_variant: "four_weeks",
    };
    form.fire("submit");
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body)).products[0]).toMatchObject(payment);

    const id = assign.mock.calls[0]![0].split("/").pop()!;
    const reopened = await openEditor(id);
    const savedProduct = reopened.form.querySelector("[data-l8-product]")!;
    for (const [label, text] of Object.entries(values)) expect(control(savedProduct, label).value).toBe(text);
    fill(savedProduct, "Regular price", "24.99");
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.status.textContent).toBe("Saved"));
    expect(JSON.parse(String(reopened.fetch.mock.calls[0]![1].body)).products[0]).toMatchObject(payment);
    expect((await loadProductOffer(bindings.DB, id))!.products[0]).toMatchObject({ ...payment, regular_cents: 2499 });
    fill(savedProduct, "App plan ID", "");
    fill(savedProduct, "Add-on route", "feature_unlock");
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.status.textContent).toBe("Enter an App plan ID for this Stripe add-on route."));
    expect((await loadProductOffer(bindings.DB, id))!.products[0]).toMatchObject({ ...payment, regular_cents: 2499 });
    fill(savedProduct, "App plan ID", "plan-unlock");
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.status.textContent).toBe("Saved"));
    const edited = (await openEditor(id)).form.querySelector("[data-l8-product]")!;
    expect(control(edited, "App plan ID").value).toBe("plan-unlock");
    expect(control(edited, "Add-on route").value).toBe("feature_unlock");
  });

  it("shows and submits Starts and Ends only for sale lists, including after a kind change", async () => {
    const offer = await seed();
    const { form, fetch, status } = await openEditor(offer.id!);
    const [sale, club] = form.querySelectorAll("[data-l8-pricelist]");
    const dates = '[type="datetime-local"]';
    expect(sale!.querySelectorAll(dates)).toHaveLength(2);
    expect(club!.querySelectorAll(dates)).toHaveLength(0);
    // The code must stop pointing at Club before Club can become a sale.
    fill(form.querySelector("[data-l8-code]")!, "Price list", "");
    fill(club!, "List kind", "sale");
    expect(control(club!, "Starts").value).toBe("");
    fill(club!, "Ends", "2027-01-01T10:00");
    fill(sale!, "List kind", "extra");
    expect(sale!.querySelectorAll(dates)).toHaveLength(0);
    form.fire("submit");
    await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
    const [extra, dated] = JSON.parse(String(fetch.mock.calls[0]![1].body)).price_lists;
    expect(extra).not.toHaveProperty("starts_at");
    expect(extra).not.toHaveProperty("ends_at");
    expect(dated.ends_at).toBe(new Date("2027-01-01T10:00").toISOString());
    const saved = (await openEditor(offer.id!)).form.querySelectorAll("[data-l8-pricelist]");
    expect(saved[0]!.querySelectorAll(dates)).toHaveLength(0);
    expect(control(saved[1]!, "Ends").value).toBe("2027-01-01T10:00");
    fill(saved[1]!, "List kind", "code");
    expect(saved[1]!.querySelectorAll(dates)).toHaveLength(0);
  });

  it("warns beside a PayPro plan's first price of 0 only, while typing and after a reload", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id!);
    const row = form.querySelector("[data-l8-product]")!;
    const first = row.querySelector('[name="first"]')!;
    const warned = () => row.querySelectorAll(".form-help").filter(el => !el.closest("[hidden]")).map(el => el.textContent)
      .includes("A first payment of 0 through PayPro isn't proven to work. Try it once before you use it.");
    const type = (text: string) => { first.value = text; first.fire("input"); return warned(); };
    expect([warned(), type("4.99"), type("0"), type(""), type("0.00")]).toEqual([true, false, true, false, true]);
    const pick = (provider: string) => {
      for (const radio of form.querySelectorAll('[name="provider"]')) radio.checked = radio.getAttribute("value") === provider;
      form.querySelector(`[name="provider"][value="${provider}"]`)!.fire("change");
      return warned();
    };
    expect([pick("stripe"), pick("paypro")]).toEqual([false, true]);
  });

  // S0-0383 (ii), S0-0389
  it.each([
    ["the app charges more", { "app-a": 2999, "app-b": 4500 }, ["You typed 24.99, the app charges 29.99 at the renewal. The payment form shows the app's price.",
      "You typed 40.00, the app charges 45.00 at the renewal. The payment form shows the app's price."]],
    ["the app agrees", { "app-a": 2499, "app-b": 4000 }, []],
    ["the app is silent", undefined, Array(2).fill("The app didn't answer, so this price couldn't be compared.")],
  ] as const)("compares the typed prices once at saving: %s", async (_name, prices, notes) => {
    clearPlanCache();
    const plan = { kind: "subscription" as const, addon: false, interval: { unit: "week" as const, count: 4 }, labels: [] };
    const offer = await createProductOffer(bindings.DB, { name: "Plans", provider: "stripe", mode: "test", status: "active", products: [
      { ...plan, key: "a", name: "A", regular_cents: 2499, provider_ref: "price_a", app_plan_id: "app-a", renews_into: "b", interval: { unit: "week", count: 1 } },
      { ...plan, key: "b", name: "B", regular_cents: 4000, provider_ref: "price_b", app_plan_id: "app-b" },
    ], price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
      payment_settings: { identity: "app_account", plan_source: "app_account", app_api_base: "https://app.example.test" } });
    const app = vi.fn(async () => prices ? Response.json({ success: true, data: Object.entries(prices).map(([_id, price]) => ({ _id, price,
      name: _id, type: "primary", category: "", currency: "usd", interval: "week", intervalCount: 4, stripePriceId: "price_x" })) }) : new Response("", { status: 503 }));
    vi.stubGlobal("fetch", app);
    try {
      const { form, status } = await openEditor(offer.id!);
      app.mockClear();
      form.fire("submit");
      await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
      expect(form.querySelectorAll("[data-l8-app-price]").filter(el => !el.closest("[hidden]")).map(el => el.textContent)).toEqual(notes);
      expect(app).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it("requires an in-page confirmation to archive an active offer and keeps its record", async () => {
    const offer = await seed("active");
    const before = (await loadProductOffer(bindings.DB, offer.id!))!;
    async function checkoutOfferIds() {
      const response = await admin.request("/api/admin/leadgen/dyn/l8/checkout-sources", {}, bindings);
      expect(response.status).toBe(200);
      return (await response.json() as { offers: { id: string }[] }).offers.map(item => item.id);
    }
    expect(await checkoutOfferIds()).toContain(offer.id);
    const { form, fetch, assign, status } = await openEditor(offer.id!);
    const archive = button(form, "Archive");
    const confirm = button(form, "Confirm archive");
    expect(confirm.closest("[hidden]")).toBeTruthy();
    archive.click();
    expect(confirm.closest("[hidden]")).toBeNull();
    button(form, "Cancel").click();
    expect(confirm.closest("[hidden]")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    expect((await loadProductOffer(bindings.DB, offer.id!))!.status).toBe("active");

    archive.click();
    fetch.mockResolvedValueOnce(new Response("{}", { status: 503 }));
    confirm.click();
    await vi.waitFor(() => expect(status.textContent).toContain("Could not archive"));
    expect(assign).not.toHaveBeenCalled();
    expect(form.getAttribute("data-offer-status")).toBe("active");
    confirm.click();
    confirm.click();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(listPath));
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, request] = fetch.mock.lastCall!;
    expect([url, request.method, JSON.parse(String(request.body)).status]).toEqual([apiPath + "/" + offer.id, "PUT", "archived"]);
    const saved = await loadProductOffer(bindings.DB, offer.id!);
    expect(saved).toMatchObject({ ...before, status: "archived" });
    expect(miniDocument(await page(listPath)).querySelector("tbody")!.textContent).toContain("archived");
    expect(await checkoutOfferIds()).not.toContain(offer.id);
    for (const id of ["new", offer.id!]) {
      expect((await openEditor(id)).form.querySelectorAll("button").map(b => b.textContent)).not.toContain("Archive");
    }
  });

  it("keeps test-link creation off new and saved product offers", async () => {
    const offer = await seed("active");
    for (const id of ["new", offer.id!]) {
      const { form } = await openEditor(id);
      expect(form.querySelectorAll("[data-l8-test-link]")).toHaveLength(0);
    }
    expect(OFFER_EDITOR_SCRIPT.includes("/api/admin/leadgen/dyn/l8/test-link")).toBe(false);
  });

  it.each([["remove-key", "Could not remove the key. Try again.", "is still there"], ["save-key", "Could not save the key. Try again.", "is saved"]])(
    "a key without an answer (%s): nobody is told that nothing happened; a refusal still says so", async (action, refused, open) => {
      const { form, fetch } = await openEditor((await seed("active")).id!);
      const key = form.querySelector("[data-l8-key]")!, status = key.querySelector("[data-l8-key-status]")!;
      const press = () => key.querySelector(`[data-l8-action="${action}"]`)!.click();
      fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      press();
      await vi.waitFor(() => expect(status.textContent).toBe(`No answer from the server. Reload the offer to see whether the key ${open}.`));
      fetch.mockResolvedValueOnce(new Response("{}", { status: 400 }));
      press();
      await vi.waitFor(() => expect(status.textContent).toBe(refused));
    });

  it("renders saved values, every catalog control, settings and keys", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    const offer = await seed();
    const { form } = await openEditor(offer.id!);
    expect(form.tagName).toBe("FORM");
    expect(form.getAttribute("data-offer-id")).toBe(offer.id);
    expect(form.querySelectorAll("h2").map(h => h.textContent)).toEqual(expect.arrayContaining(["Products", "Price lists", "Codes"]));
    expect(form.querySelectorAll("legend").map(el => el.textContent)).toEqual(expect.arrayContaining(["Provider", "Mode"]));
    expect(control(form, "Offer name").value).toBe(offer.name);
    for (const [label, checked] of [["Stripe", false], ["PayPro", true], ["Test", false], ["Live", true]] as const) {
      expect(control(form, label).getAttribute("type")).toBe("radio");
      expect(control(form, label).checked).toBe(checked);
    }
    for (const name of ["Add product", "Add price list", "Add code", "Save offer", "Duplicate offer"]) button(form, name);
    for (const slot of ["settings", "keys"]) expect(form.querySelector("[data-l8-" + slot + "]")).toBeTruthy();

    const [product, addon] = form.querySelectorAll("[data-l8-product]");
    expect(options(product!, "Kind")).toEqual(["Subscription", "One-time"]);
    expect(options(product!, "Period unit")).toEqual(["Weeks", "Months", "One time"]);
    expect(options(product!, "Renews into")).toEqual(["None", "This product"]);
    for (const [label, value] of Object.entries({
      "Product name": "Monthly plan", Kind: "subscription", "Regular price": "29.99", "First price": "0.00",
      "Billing period": "4", "Period unit": "week", "Renews into": "monthly", "Trial days": "0",
      "Provider price or product ID": "plan_reference",
    })) expect(control(product!, label).value, label).toBe(value);
    expect(control(product!, "Regular price").getAttribute("step")).toBe("0.01");
    expect(control(addon!, "Add-on").checked).toBe(true);
    expect(control(addon!, "Billing period").hasAttribute("disabled")).toBe(true);
    expect(control(addon!, "First price").value).toBe("");
    button(product!, "Remove product");

    const list = form.querySelector("[data-l8-pricelist]")!;
    expect(options(list, "List kind")).toEqual(["Sale until a date", "Extra, applied by a button", "Code"]);
    for (const [label, value] of Object.entries({
      "List name": "Seasonal", "List kind": "sale", "Badge text": "SAVE {%}", Starts: "2026-11-01T01:30", Ends: "2026-12-01T05:00",
      "Price for Monthly plan": "19.95", "Coupon or price ID for Monthly plan": "winter_price",
      "Price for Guide <pocket>": "", "Coupon or price ID for Guide <pocket>": "",
    })) expect(control(list, label).value, label).toBe(value);
    expect(control(list, "Starts").getAttribute("type")).toBe("datetime-local");
    expect(control(list, "Ends").getAttribute("type")).toBe("datetime-local");
    expect(form.textContent).toContain("{%} becomes the saving, e.g. SAVE {%}");
    expect(control(form, "Codes from the link").checked).toBe(true);
    const code = form.querySelector("[data-l8-code]")!;
    expect(options(code, "Code kind")).toEqual(["Discount", "Referral"]);
    expect(options(code, "Price list")).toEqual(["None", "Club prices"]);
    expect(control(code, "Code").value).toBe("JOIN");
    expect(control(code, "Code kind").value).toBe("referral");
    expect(control(code, "Price list").value).toBe("club");
  });

  it("creates a product offer from new rows and opens the saved public ID", async () => {
    const { form, assign, fetch } = await openEditor("new");
    expect(form.getAttribute("data-offer-id")).toBe("");
    expect(form.querySelectorAll("button").map(b => b.textContent)).not.toContain("Duplicate offer");
    fill(form, "Offer name", "Guide offer");
    button(form, "Add product").click();
    const product = form.querySelector("[data-l8-product]")!;
    fill(product, "Product name", "Guide");
    fill(product, "Regular price", "29.99");
    fill(product, "Kind", "one_time");
    control(product, "Add-on").checked = true;
    expect(control(product, "Period unit").value).toBe("once");
    expect(control(product, "Billing period").disabled).toBe(true);
    button(form, "Add price list").click();
    const list = form.querySelector("[data-l8-pricelist]")!;
    fill(list, "List name", "Member prices");
    fill(list, "List kind", "code");
    fill(list, "Price for Guide", "0");
    fill(list, "Coupon or price ID for Guide", "member_price");
    control(form, "Codes from the link").checked = true;
    button(form, "Add code").click();
    const code = form.querySelector("[data-l8-code]")!;
    fill(code, "Code", "MEMBER");
    fill(code, "Price list", control(code, "Price list").querySelectorAll("option")[1]!.value);
    expect(form.fire("submit").defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const [url, init] = fetch.mock.calls[0]!;
    expect([url, init.method, init.credentials]).toEqual([apiPath, "POST", "same-origin"]);
    const sent = JSON.parse(String(init.body)) as OfferDoc;
    expect(sent.products[0]!.key).toMatch(/^new_\d+$/);
    expect(sent.price_lists[0]!.key).toMatch(/^new_\d+$/);
    expect(sent.price_lists[0]!.items[0]!.product).toBe(sent.products[0]!.key);
    expect(sent.codes.items[0]!.list).toBe(sent.price_lists[0]!.key);
    const path = assign.mock.calls[0]![0];
    const id = path.split("/").pop()!;
    expect(id).toMatch(/^lgpo_/);
    expect(path).toBe(listPath + "/" + id);
    expect((await openEditor(id)).status.textContent).toBe("Saved");
    expect(await loadProductOffer(bindings.DB, id)).toMatchObject({
      name: "Guide offer", provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS,
      products: [{ key: "guide", kind: "one_time", addon: true, regular_cents: 2999, interval: { count: 1, unit: "once" } }],
      price_lists: [{ key: "member_prices", items: [{ product: "guide", price_cents: 0, provider_ref: "member_price" }] }],
      codes: { from_link: true, items: [{ code: "MEMBER", kind: "discount", list: "member_prices" }] },
    });
  });

  it("m4 offers only non-add-on subscriptions as renewals on open and after product edits", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id!);
    const [plan, guide] = form.querySelectorAll("[data-l8-product]");
    const addon = control(guide!, "Add-on");
    const renewals = () => options(plan!, "Renews into");
    expect(renewals()).toEqual(["None", "This product"]);

    addon.checked = false;
    addon.fire("change");
    expect(renewals()).toEqual(["None", "This product"]);
    fill(guide!, "Kind", "subscription");
    expect(renewals()).toContain("Guide <pocket>");
    fill(plan!, "Renews into", "guide");
    addon.checked = true;
    addon.fire("change");
    expect(renewals()).toEqual(["None"]);
    expect(control(plan!, "Renews into").value).toBe("");
    expect(control(form.querySelector("[data-l8-pricelist]")!, "Price for Guide <pocket>")).toBeTruthy();

    addon.checked = false;
    addon.fire("change");
    expect(renewals()).toContain("Guide <pocket>");
    fill(guide!, "Kind", "one_time");
    expect(renewals()).toEqual(["None"]);
  });

  it("Kind to One-time and back keeps a period Save accepts, and only renewals Save accepts can be picked", async () => {
    const offer = await seed();
    const { form, status } = await openEditor(offer.id!);
    const plan = form.querySelector("[data-l8-product]")!;
    const period = () => [control(plan, "Billing period").value, control(plan, "Period unit").value];
    fill(plan, "Billing period", "12");
    fill(plan, "Kind", "one_time");
    expect(period()).toEqual(["1", "once"]);
    fill(plan, "Kind", "subscription");
    expect(period()).toEqual(["12", "week"]);

    button(form, "Add product").click();
    const added = form.querySelectorAll("[data-l8-product]").at(-1)!;
    fill(added, "Product name", "Later plan");
    fill(added, "Regular price", "5");
    fill(added, "Kind", "one_time");
    fill(added, "Kind", "subscription");
    expect([control(added, "Billing period").value, control(added, "Period unit").value]).toEqual(["4", "week"]);
    const later = () => {
      const option = control(plan, "Renews into").querySelector(`[value="${added.getAttribute("data-row-key")}"]`)!;
      return option.disabled || option.hasAttribute("disabled");
    };
    expect(later(), "12 weeks, then 4 weeks").toBe(false);
    fill(added, "Billing period", "8");
    expect(later(), "12 weeks, then 8 weeks").toBe(true);
    fill(added, "Billing period", "4");
    fill(plan, "Billing period", "4");
    expect(later(), "4 weeks renew alone").toBe(true);
    fill(plan, "Billing period", "12");
    fill(plan, "Renews into", added.getAttribute("data-row-key")!);
    form.fire("submit");
    await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
    expect((await loadProductOffer(bindings.DB, offer.id!))!.products[0]).toMatchObject({ interval: { unit: "week", count: 12 }, renews_into: "later_plan" });
  });

  it("keeps relationships, zero amounts and untouched fields across renames and repeated saves", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    const offer = await seed();
    const { form, fetch, status } = await openEditor(offer.id!);
    const first = form.querySelector("[data-l8-product]")!;
    const sale = form.querySelector("[data-l8-pricelist]")!;
    const code = form.querySelector("[data-l8-code]")!;
    for (const [group, pick] of [["provider", "Stripe"], ["mode", "Test"]] as const) {
      const picked = control(form, pick);
      for (const radio of form.querySelectorAll('[name="' + group + '"]')) radio.checked = radio === picked;
      picked.fire("change");
    }
    button(form, "Add product").click();
    const added = form.querySelectorAll("[data-l8-product]").at(-1)!;
    fill(added, "Product name", "New plan");
    fill(added, "Regular price", "2.05");
    fill(added, "Period unit", "week");
    fill(added, "Billing period", "4");
    fill(added, "Provider price or product ID", "renewal_price");
    fill(first, "Billing period", "1");
    fill(first, "Renews into", added.getAttribute("data-row-key")!);
    fill(sale, "Price for New plan", "0.01");
    fill(sale, "Coupon or price ID for New plan", "intro");
    fill(added, "Product name", "Intro & renewal");
    expect(control(sale, "Price for Intro & renewal").value).toBe("0.01");
    expect(control(sale, "Coupon or price ID for Intro & renewal").value).toBe("intro");
    fill(sale, "Ends", "2027-07-02T12:00");
    button(form, "Add price list").click();
    const newList = form.querySelectorAll("[data-l8-pricelist]").at(-1)!;
    fill(newList, "List name", "Readers");
    fill(newList, "List kind", "code");
    fill(code, "Price list", newList.getAttribute("data-row-key")!);
    fill(newList, "List name", "Members");

    async function save() {
      form.fire("submit");
      await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
      return (await loadProductOffer(bindings.DB, offer.id!))!;
    }
    const saved = await save();
    expect(saved).toMatchObject({
      id: offer.id, provider: "stripe", mode: "test", status: "archived", settings: offer.settings, codes: { items: [{ list: "members" }] },
    });
    expect(saved.products[0]).toEqual({ ...offer.products[0], interval: { unit: "week", count: 1 }, renews_into: "intro_renewal" });
    expect(saved.price_lists[0]).toMatchObject({
      starts_at: offer.price_lists[0]!.starts_at, ends_at: "2027-07-02T19:00:00.000Z",
      items: [offer.price_lists[0]!.items[0], { product: "intro_renewal", price_cents: 1, provider_ref: "intro" }],
    });
    expect(control(first, "Renews into").value).toBe("intro_renewal");
    expect(control(code, "Price list").value).toBe("members");
    fill(added, "Product name", "Next season");
    expect((await save()).products[2]).toEqual({ ...saved.products[2], name: "Next season" });
    button(added, "Remove product").click();
    expect(control(first, "Renews into").value).toBe("");
    fill(first, "Billing period", "4");
    expect(sale.querySelectorAll("[data-l8-price-for]").map(p => p.getAttribute("data-l8-price-for"))).toEqual(["monthly", "guide"]);
    fill(newList, "List kind", "extra");
    expect(control(code, "Price list").value).toBe("");
    expect(options(code, "Price list")).toEqual(["None", "Club prices"]);
    button(newList, "Remove price list").click();
    button(code, "Remove code").click();
    const remaining = await save();
    expect(remaining.products).toHaveLength(2);
    expect(remaining.price_lists[0]!.items).toEqual(offer.price_lists[0]!.items);
    expect(remaining.price_lists).toHaveLength(2);
    expect(remaining.codes.items).toEqual([]);
    for (const [url, init] of fetch.mock.calls) expect([url, init.method, init.credentials]).toEqual([apiPath + "/" + offer.id, "PUT", "same-origin"]);
  });

  it("reports the server issue, keeps edits for retry, and opens a duplicate through its own route", async () => {
    const offer = await seed();
    const { form, fetch, status, assign } = await openEditor(offer.id!);
    const renewal = control(form.querySelector("[data-l8-product]")!, "Renews into");
    expect(renewal.value).toBe("monthly");
    const self = renewal.querySelector('[value="monthly"]')!;
    expect(self.disabled || self.hasAttribute("disabled")).toBe(true);
    const keySlot = form.querySelector("[data-l8-keys]")!;
    keySlot.innerHTML = '<input type="password">';
    Object.defineProperty(keySlot.querySelector("input")!, "value", {
      get() { throw new Error("The catalog editor read a key field"); },
      set() { throw new Error("The catalog editor wrote a key field"); },
    });
    fill(form, "Offer name", "");
    form.fire("submit");
    form.fire("submit");
    await vi.waitFor(() => expect(status.textContent).toBe("Enter a name between 1 and 80 characters."));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await loadProductOffer(bindings.DB, offer.id!))!.name).toBe(offer.name);
    fill(form, "Offer name", "Revised name");
    form.fire("submit");
    await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
    button(form, "Duplicate offer").click();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const [url, init] = fetch.mock.calls.at(-1)!;
    expect([url, init.method, init.credentials, init.body]).toEqual([apiPath + "/" + offer.id + "/duplicate", "POST", "same-origin", undefined]);
    const copyPath = assign.mock.calls[0]![0];
    expect(copyPath).not.toBe(listPath + "/" + offer.id);
    const copy = miniDocument(await page(copyPath)).getElementById("l8-offer")!;
    expect(control(copy, "Offer name").value).toBe("Revised name (copy)");
    expect(control(copy.querySelector("[data-l8-product]")!, "Renews into").value).toBe("monthly");
  });

  it("parses every inline script on both editors with node --check and enforces ES5 syntax", async () => {
    const offer = await seed();
    expect(OFFER_EDITOR_SCRIPT).not.toMatch(/[^\x00-\x7f]/);
    for (const path of [listPath + "/new", listPath + "/" + offer.id]) {
      const html = await page(path + "?inspector=1");
      const blocks = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi), m => m[1]!);
      expect(blocks.length).toBeGreaterThan(0);
      for (const source of blocks) {
        expect(source).not.toMatch(/=>|\b(?:let|const|async|await)\b|`/);
        execFileSync(process.execPath, ["--check", "-"], { input: source, stdio: "pipe" });
      }
    }
  });
});
