import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests, type DynIssue } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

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

function field(scope: MiniNode, name: string) {
  return scope.querySelector('[name="' + name + '"]')!;
}

function card(form: MiniNode, title: string) {
  return form.querySelectorAll("section").find(section => section.querySelector("h2")?.textContent === title)!;
}

async function openEditor(provider: OfferDoc["provider"] = "stripe", malformedRecords?: Record<string, unknown>) {
  const bindings = env(db);
  const offer = await createProductOffer(bindings.DB, {
    name: "Membership", provider, mode: "test",
    products: ["Standard", "Extended"].map(name => ({
      name, kind: "subscription", addon: false, interval: { unit: "week", count: 4 },
      regular_cents: 1000, provider_ref: "", labels: [{ name: "tier", text: name }],
    })),
    price_lists: [], codes: { items: [], from_link: true },
    settings: {
      ...DEFAULT_OFFER_SETTINGS,
      currency: { code: "USD", show: "offer", rates: [{ country: "CA", currency: "CAD", rate: 1.4, decimals: 2 }] },
      labels: [{ name: "receipt", source: { text: "membership" }, on: ["payment"] }],
    },
    label_settings: { static: { origin: "membership" } },
  });
  const document = miniDocument(await page(db, "/admin/leadgen/dyn/l8/offers/" + offer.id + "?inspector=1"));
  const form = document.getElementById("l8-offer")!;
  const status = document.getElementById("l8-offer-status")!;
  const responses: Response[] = [];
  async function fetch(url: string, init: RequestInit) {
    // The controls always serialize groups as objects. Send malformed records through the same
    // write handler to obtain its whole-record errors, then let the retry use the form as drawn.
    if (malformedRecords && responses.length === 0) {
      init = { ...init, body: JSON.stringify({ ...JSON.parse(String(init.body)), ...malformedRecords }) };
    }
    const response = await admin.request(url, init, bindings);
    responses.push(response.clone());
    return response;
  }
  const script = document.querySelectorAll("script").find(node => node.textContent.includes(OFFER_EDITOR_SCRIPT))!;
  runInNewContext(script.textContent, { document, fetch, window: { addEventListener: vi.fn(), location: { assign: vi.fn() } } });

  async function expectRefusal(targets: Record<string, MiniNode>) {
    form.fire("submit");
    await vi.waitFor(() => expect(status.classList.contains("form-error")).toBe(true));
    const response = responses.at(-1)!;
    expect(response.status).toBe(400);
    const { issues } = await response.json() as { issues: DynIssue[] };
    expect(issues.map(issue => issue.path)).toEqual(Object.keys(targets));
    expect(status.textContent).toBe(issues.length === 1 ? issues[0]!.message : issues.length + " issues to fix.");
    issues.forEach((issue, index) => {
      const target = targets[issue.path]!;
      const host = ["INPUT", "SELECT"].includes(target.tagName) ? target.parentNode! : target;
      const note = host.querySelector("#" + target.getAttribute("aria-errormessage"));
      expect(target.getAttribute("aria-invalid"), issue.path).toBe("true");
      expect(note?.textContent, issue.path).toBe(issue.message);
      if (index === 0) expect(target.scrolled || note?.scrolled, issue.path).toBe(true);
    });
  }
  return { form, status, responses, expectRefusal };
}

it("places the 12-week plan rejection beside Renews into on the plan missing its renewal", async () => {
  const { form, expectRefusal } = await openEditor();
  const [standard, extended] = form.querySelectorAll("[data-l8-product]");
  field(extended!, "count").value = "12";
  const renewal = field(extended!, "renews_into");
  expect(renewal.value).toBe("");
  await expectRefusal({ "products[1].renews_into": renewal });
  expect(standard!.querySelector(".l8-issue")).toBeNull();
});

it("places the Stripe-only promo reason beside the promotion checkbox on a PayPro offer", async () => {
  const { form, expectRefusal } = await openEditor("paypro");
  const promo = field(form, "promo_from_link");
  promo.checked = true;
  await expectRefusal({ "settings.promo_from_link": promo });
});

it("places bad label names, a rate and a payment setting on their submitted fields or keyed row", async () => {
  const { form, expectRefusal } = await openEditor();
  const extended = form.querySelectorAll("[data-l8-product]")[1]!;
  extended.querySelector('[data-l8-action="add-product-label"]')!.click();
  const productName = field(extended.querySelectorAll("[data-l8-product-label]")[1]!, "label_name");
  productName.value = "bad product name";

  form.querySelector('[data-l8-action="add-label"]')!.click();
  const label = form.querySelectorAll("[data-l8-label]")[1]!;
  field(label, "label_name").value = "bad purchase name";
  field(label, "subscription").checked = false;

  form.querySelector('[data-l8-action="add-static-label"]')!.click();
  const staticRow = form.querySelectorAll("[data-l8-static-label]")[1]!;
  field(staticRow, "static_name").value = "bad.static";

  form.querySelector('[data-l8-action="add-rate"]')!.click();
  const rate = form.querySelectorAll("[data-l8-rate]")[1]!;
  field(rate, "country").value = "DE";
  field(rate, "currency").value = "EUR";
  field(rate, "decimals").value = "2";
  field(rate, "rate").value = "0";
  field(form, "app_api_base").value = "ftp://example.test";

  await expectRefusal({
    "products[1].labels[1].name": productName,
    "settings.currency.rates[1].rate": field(rate, "rate"),
    "settings.labels[1].name": field(label, "label_name"),
    "settings.labels[1].on": label.querySelector(".l8-choices")!,
    "payment_settings.app_api_base": field(form, "app_api_base"),
    "label_settings.static.bad.static": staticRow,
  });
});

it("shows whole-record rejections in their settings groups and clears them all after a successful save", async () => {
  const { form, expectRefusal, status, responses } = await openEditor("stripe", {
    codes: null, settings: null, payment_settings: null, label_settings: null,
  });
  await expectRefusal({
    codes: card(form, "Codes"), settings: form.querySelector("[data-l8-settings]")!,
    payment_settings: card(form, "Payment settings"), label_settings: card(form, "Static labels"),
  });
  form.fire("submit");
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(responses.map(response => response.status)).toEqual([400, 200]);
  expect(form.querySelectorAll(".l8-issue,[aria-invalid],[aria-errormessage]")).toHaveLength(0);
});

it("locates malformed wallet, currency, forecast and PayPro records within their respective settings", async () => {
  const { form, expectRefusal } = await openEditor("stripe", {
    settings: { ...DEFAULT_OFFER_SETTINGS, wallets: null, currency: null, ltv: null },
    payment_settings: { ltv: null, paypro: null },
  });
  await expectRefusal({
    "settings.wallets": card(form, "Wallets"),
    "settings.currency": card(form, "Currency display"),
    "settings.ltv": card(form, "Value forecast"),
    "payment_settings.ltv": field(form, "payment_forecast"),
    "payment_settings.paypro": field(form, "paypro_delivery"),
  });
});
