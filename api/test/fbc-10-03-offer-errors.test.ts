import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import { DEFAULT_OFFER_SETTINGS, validateOfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer, loadProductOffer, saveProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, type DynIssue } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const offers = "/admin/leadgen/dyn/l8/offers";
let db: SqliteDb;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

function seedOffer() {
  return createProductOffer(env(db).DB, {
    name: "Subscriptions", provider: "stripe", mode: "test",
    products: ["Basic", "Standard", "Premium"].map(name => ({
      name, kind: "subscription", addon: false, interval: { unit: "week", count: 4 },
      regular_cents: 1000, provider_ref: "", labels: [],
    })),
    price_lists: [], codes: { items: [], from_link: false }, settings: DEFAULT_OFFER_SETTINGS,
  });
}

async function editor(id: string) {
  const document = miniDocument(await page(db, offers + "/" + id + "?inspector=1"));
  const form = document.getElementById("l8-offer")!;
  const status = document.getElementById("l8-offer-status")!;
  const responses: Response[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const response = await admin.request(url, init, env(db));
    responses.push(response.clone());
    return response;
  });
  const assign = vi.fn();
  const script = document.querySelectorAll("script").find(node => node.textContent.includes(OFFER_EDITOR_SCRIPT))!;
  runInNewContext(script.textContent, { document, fetch, window: { location: { assign }, addEventListener: vi.fn() } });
  return { form, status, fetch, responses, assign };
}

function field(scope: MiniNode, name: string) {
  return scope.querySelector('[name="' + name + '"]')!;
}
function click(scope: MiniNode, action: string) {
  scope.querySelector('[data-l8-action="' + action + '"]')!.click();
}
function reason(target: MiniNode) {
  const id = target.getAttribute("aria-errormessage");
  return id && target.parentNode!.querySelector("#" + id)?.textContent;
}

it("links the reporting tabs to the product offers list and marks the tab current throughout the offer editor", async () => {
  const funnels = miniDocument(await page(db, "/admin/leadgen/quotes?range=yesterday"));
  const tabs = funnels.querySelectorAll(".leadgen-tabs a");
  expect(tabs.map(tab => [tab.textContent, tab.getAttribute("href")])).toEqual([
    ["Offers", "/admin/leadgen/offers?range=yesterday"],
    ["Sections", "/admin/leadgen/sections?range=yesterday"],
    ["Funnels", "/admin/leadgen/quotes?range=yesterday"],
    ["Auction", "/admin/leadgen/auction?range=yesterday"],
    ["Product offers", offers],
  ]);
  const list = miniDocument(await page(db, tabs[4]!.getAttribute("href")!));
  expect(list.querySelector(".builder-head h1")?.textContent).toBe("Product offers");
  const create = miniDocument(await page(db, list.querySelector(".builder-head a")!.getAttribute("href")!));
  for (const doc of [list, create]) {
    expect(doc.querySelectorAll('.leadgen-tabs [aria-current="page"]').map(tab => tab.textContent)).toEqual(["Product offers"]);
  }
});

it("paints both real plan-rule rejections on the submitted rows, replaces them on retry and clears them on save", async () => {
  const offer = await seedOffer();
  const { form, status, fetch, responses, assign } = await editor(offer.id!);
  const [removed, standard, premium] = form.querySelectorAll("[data-l8-product]");
  click(removed!, "remove-product");
  const period = field(standard!, "count");
  const kind = field(premium!, "kind");
  period.value = "2";
  kind.value = "one_time";
  kind.fire("change");
  form.fire("submit");

  await vi.waitFor(() => expect(status.textContent).toBe("2 issues to fix."));
  const response = responses[0]!;
  expect(response.status).toBe(400);
  const rejection = await response.json() as { error: string; issues: DynIssue[] };
  const submitted = JSON.parse(String(fetch.mock.calls[0]![1].body));
  expect(rejection.issues).toEqual(validateOfferDoc(submitted).issues);
  expect(rejection.issues.map(issue => issue.path)).toEqual(["products[0].interval", "products[1].kind"]);
  expect(rejection.error).toBe(rejection.issues[0]!.message);
  expect(reason(period)).toBe(rejection.issues[0]!.message);
  expect(reason(kind)).toBe(rejection.issues[1]!.message);
  expect([period.scrolled, kind.scrolled]).toEqual([true, false]);
  expect(status.parentNode).toBe(form.querySelector('[type="submit"]')!.parentNode);
  expect((await loadProductOffer(env(db).DB, offer.id!))!.products).toHaveLength(3);

  field(premium!, "addon").checked = true;
  form.fire("submit");
  await vi.waitFor(() => expect(status.textContent).toBe(rejection.issues[0]!.message));
  expect(reason(kind)).toBeNull();
  expect(form.querySelectorAll(".l8-issue")).toHaveLength(1);
  period.value = "4";
  form.fire("submit");
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(responses.map(res => res.status)).toEqual([400, 400, 200]);
  expect(form.querySelectorAll(".l8-issue,[aria-invalid],[aria-errormessage]")).toHaveLength(0);
  expect((await loadProductOffer(env(db).DB, offer.id!))!.products.map(p => p.name)).toEqual(["Standard", "Premium"]);
  expect(assign).not.toHaveBeenCalled();
});

it("shows an invalid saved ID on its plan row when the path has no editable input", async () => {
  const offer = await seedOffer();
  const { form, status, responses } = await editor(offer.id!);
  const [first, second] = form.querySelectorAll("[data-l8-product]");
  second!.setAttribute("data-row-id", "lgpi_missing");
  form.fire("submit");
  await vi.waitFor(() => expect(reason(second!)).toBe("Choose a saved product from this offer."));
  const { issues } = await responses[0]!.json() as { issues: DynIssue[] };
  expect(issues.map(issue => issue.path)).toEqual(["products[1].id"]);
  expect(second!.querySelector(".l8-issue")!.scrolled).toBe(true);
  expect(first!.querySelector(".l8-issue")).toBeNull();
  expect(status.textContent).toBe(issues[0]!.message);
});

it("locates offer fields, sparse price-list items, exchange rates and keyed labels in a refused archive", async () => {
  const offer = await seedOffer();
  const { form, status, responses, assign } = await editor(offer.id!);
  const name = field(form, "offer_name");
  name.value = "";
  click(form, "add-pricelist");
  const list = form.querySelector("[data-l8-pricelist]")!;
  field(list, "list_name").value = "Sale";
  const pairs = list.querySelectorAll("[data-l8-price-for]");
  field(pairs[2]!, "item_ref").value = "coupon_premium";
  click(form, "add-rate");
  const rate = form.querySelector("[data-l8-rate]")!;
  field(rate, "country").value = "US";
  field(rate, "currency").value = "USD";
  field(rate, "rate").value = "2";
  field(rate, "decimals").value = "2";
  click(form, "add-static-label");
  const label = form.querySelector("[data-l8-static-label]")!;
  field(label, "static_name").value = "unusual.name";
  click(form, "archive");
  click(form, "confirm-archive");

  await vi.waitFor(() => expect(status.textContent).toBe("4 issues to fix."));
  expect(responses[0]!.status).toBe(400);
  const { issues } = await responses[0]!.json() as { issues: DynIssue[] };
  const targets = [name, field(pairs[2]!, "price"), field(rate, "rate"), label];
  expect(issues.map(issue => issue.path)).toEqual([
    "name", "price_lists[0].items[0].price_cents", "settings.currency.rates[0].rate", "label_settings.static.unusual.name",
  ]);
  expect(targets.map(reason)).toEqual(issues.map(issue => issue.message));
  expect(reason(field(pairs[0]!, "price"))).toBeNull();
  expect(name.scrolled).toBe(true);
  expect(assign).not.toHaveBeenCalled();
});

it("lists every unmatched reason beside Save and scrolls there when no field matches", async () => {
  const { form, status, fetch } = await editor("new");
  const issues = [
    { path: "offer", message: "Reload the offer and try again." },
    { path: "products[5].name", message: "Choose a saved product from this offer." },
  ];
  fetch.mockResolvedValueOnce(Response.json({ error: issues[0]!.message, issues }, { status: 400 }));
  form.fire("submit");
  await vi.waitFor(() => expect(status.textContent).toBe("2 issues to fix. " + issues.map(issue => issue.message).join(" ")));
  expect(status.scrolled).toBe(true);
  expect(form.querySelectorAll(".l8-issue")).toHaveLength(0);

  const name = field(form, "offer_name");
  const reasons = ["Enter an offer name.", "Choose a different name."];
  fetch.mockResolvedValueOnce(Response.json({ issues: [
    issues[0], ...reasons.map(message => ({ path: "name", message })),
  ] }, { status: 400 }));
  form.fire("submit");
  await vi.waitFor(() => expect(reason(name)).toBe(reasons.join(" ")));
  expect(name.scrolled).toBe(true);
  expect(status.textContent).toBe("3 issues to fix. " + issues[0]!.message);

  form.fire("submit");
  await vi.waitFor(() => expect(reason(name)).toBe("Enter a name between 1 and 80 characters."));
  expect(status.textContent).toBe("2 issues to fix.");
  expect(reason(form.querySelector('[data-l8-action="add-product"]')!)).toBe("Add at least one product to the offer.");
});

it("uses saved plan and price-list indices when duplicating after a draft row is removed", async () => {
  const offer = await seedOffer();
  await saveProductOffer(env(db).DB, offer.id!, {
    ...offer, price_lists: [{ name: "Sale", kind: "sale", items: [
      { product: offer.products[2]!.key, price_cents: 300, provider_ref: "premium_price" },
      { product: offer.products[1]!.key, price_cents: 200, provider_ref: "standard_price" },
    ] }],
  });
  // Load older data that fails the current validator when Duplicate validates the stored copy.
  db.prepare("UPDATE leadgen_dyn_products SET interval_count = 2 WHERE public_id = ?").run(offer.products[1]!.id!);
  db.prepare("UPDATE leadgen_dyn_price_list_items SET price_cents = -10 WHERE provider_ref = 'premium_price'").run();
  const { form, status, responses } = await editor(offer.id!);
  const [first, second, third] = form.querySelectorAll("[data-l8-product]");
  click(first!, "remove-product");
  click(form, "duplicate");
  await vi.waitFor(() => expect(reason(field(second!, "count"))).toBeTruthy());
  const { issues } = await responses[0]!.json() as { issues: DynIssue[] };
  expect(issues.map(issue => issue.path)).toEqual(["price_lists[0].items[0].price_cents", "products[1].interval"]);
  const [standard, premium] = form.querySelectorAll("[data-l8-price-for]");
  expect(reason(field(premium!, "price"))).toBe(issues[0]!.message);
  expect(reason(field(standard!, "price"))).toBeNull();
  expect(reason(field(second!, "count"))).toBe(issues[1]!.message);
  expect(status.textContent).toBe("2 issues to fix.");
  expect(reason(field(third!, "count"))).toBeNull();
});

it("shows every duplicate static label name before sending an offer", async () => {
  const { form, status, fetch } = await editor("new");
  for (let i = 0; i < 3; i++) click(form, "add-static-label");
  const names = form.querySelectorAll('[name="static_name"]');
  for (const name of names) name.value = "origin";
  form.fire("submit");
  expect(fetch).not.toHaveBeenCalled();
  expect(status.textContent).toBe("2 issues to fix.");
  expect(names.map(reason)).toEqual([null, "Give each static label a different name.", "Give each static label a different name."]);
  expect(names[1]!.scrolled && names[1]!.focused).toBe(true);
});
