import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import admin from "../src/admin/router";
import { vaultList, vaultPut } from "../src/leadgen/dyn-vault";
import { mintPublicId } from "../src/leadgen/ids";
import { PURCHASE_FACTS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer, loadProductOffer, saveProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const offers = "/admin/leadgen/dyn/l8/offers";
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  db = createDb();
  bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "test-config-signing-key" };
});
afterEach(() => db.close());

async function seed(provider: OfferDoc["provider"] = "stripe", mode: OfferDoc["mode"] = "test") {
  const offer = await createProductOffer(bindings.DB, {
    name: "Walking club", provider, mode,
    products: [
      { name: "Membership", kind: "subscription", addon: false, regular_cents: 1000, interval: { count: 4, unit: "week" },
        provider_ref: "price_four_weeks", labels: [{ name: "edition", text: 'Book & "guide"' }] },
      { name: "Map", kind: "one_time", addon: true, regular_cents: 500, interval: { count: 1, unit: "once" },
        provider_ref: "map", labels: [] },
    ],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: {
      wallets: { apple_pay: true, google_pay: false },
      currency: { code: "EUR", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 154.75, decimals: 0 }] },
      labels: [
        { name: "origin", source: { text: "movetogether-payment" }, on: ["customer", "subscription"] },
        { name: "domain", source: { fact: "site_host" }, on: ["payment"] },
      ],
      ltv: { enabled: true, url: "https://forecast.example.test/segments?a=1&b=2", cache_seconds: 0, timeout_ms: 1250 },
    },
  } satisfies OfferDoc);
  if (!offer.id) throw new Error("The saved offer needs a public id.");
  return { ...offer, id: offer.id };
}

async function page(id: string) {
  const response = await admin.request(offers + "/" + id + "?inspector=1", {}, bindings);
  expect(response.status).toBe(200);
  return response.text();
}

async function openEditor(id: string) {
  const html = await page(id);
  const document = miniDocument(html);
  const form = document.getElementById("l8-offer")!;
  const fetch = vi.fn((url: string, init: RequestInit & { credentials: string }) => admin.request(url, init, bindings));
  const assign = vi.fn<(url: string) => void>();
  // Supply the native input and dialog methods the shared picker uses.
  for (const input of form.querySelectorAll("[data-dyn-pick-only]")) {
    Object.assign(input, {
      readOnly: input.hasAttribute("readonly"),
      dispatchEvent: (event: Event) => input.fire(event.type),
      insertAdjacentElement: (_position: string, preview: MiniNode) => input.parentNode!.appendChild(preview),
    });
  }
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open"),
    });
    return el;
  };
  runInNewContext(OFFER_EDITOR_SCRIPT, { document, fetch, Event, window: { location: { assign }, addEventListener: vi.fn() } });
  return { document, form, keys: form.querySelector("[data-l8-keys]")!, fetch, assign };
}

function control(scope: MiniNode, label: string) {
  const matches = scope.querySelectorAll("input,select").filter(input => {
    const wrapper = input.closest("label");
    const explicit = input.id ? scope.querySelector('label[for="' + input.id + '"]') : null;
    return (input.getAttribute("aria-label") ?? explicit?.textContent ?? wrapper?.querySelector(".form-label")?.textContent ?? wrapper?.textContent.trim()) === label;
  });
  expect(matches.length, label).toBe(1);
  return matches[0]!;
}

function button(scope: MiniNode, label: string) {
  const matches = scope.querySelectorAll("button").filter(el => el.textContent === label);
  expect(matches.length, label).toBe(1);
  return matches[0]!;
}

function fill(scope: MiniNode, label: string, text: string) {
  const input = control(scope, label);
  input.value = text;
  input.fire(input.tagName === "SELECT" ? "change" : "input");
}

function toggle(scope: MiniNode, label: string, checked = true) {
  const input = control(scope, label);
  if (input.getAttribute("type") === "radio") {
    for (const option of scope.querySelectorAll('[name="' + input.getAttribute("name") + '"]')) option.checked = false;
  }
  input.checked = checked;
  input.fire("change");
}

describe("product offer settings", () => {
  it("edits payment settings and static labels, reloads them, and sends them on a price-only save", async () => {
    const offer = await seed();
    const fallback = await seed("paypro");
    const { form, fetch } = await openEditor(offer.id);
    const entries = {
      "Plan source": "app_account", "Buyer identity": "app_account", "App API base URL": "https://app.example.test/v2",
      "PayPro delivery": "iframe", "PayPro page template": 'Walk & "save"', "PayPro parent domain": "walk.example.test",
      "Fallback offer": fallback.id, "Payment value forecast": "off", "Payment forecast address": "https://value.example.test",
    };
    for (const [field, text] of Object.entries(entries)) fill(form, field, text);
    fill(form.querySelector("[data-l8-product]")!, "App plan ID", "100000000000000000000001");
    for (const [name, value] of [["origin", "movetogether-payment"], ["funnel_source", "Walk & join"]] as const) {
      button(form, "Add static label").click();
      const row = form.querySelectorAll("[data-l8-static-label]").at(-1)!;
      fill(row, "Static label name", name);
      fill(row, "Static label value", value);
    }
    const payment = {
      plan_source: "app_account", identity: "app_account", app_api_base: entries["App API base URL"],
      paypro: { delivery: "iframe", page_template: entries["PayPro page template"], parent_domain: "walk.example.test" },
      fallback_offer_id: fallback.id, ltv: { enabled: false, url: entries["Payment forecast address"] },
    };
    const labels = { static: { origin: "movetogether-payment", funnel_source: "Walk & join" } };
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    expect(JSON.parse(String(fetch.mock.lastCall![1].body))).toMatchObject({ payment_settings: payment, label_settings: labels });
    const reopened = await openEditor(offer.id);
    for (const [label, text] of Object.entries(entries)) expect(control(reopened.form, label).value, label).toBe(text);
    const rows = reopened.form.querySelectorAll("[data-l8-static-label]");
    expect(rows.map(row => [control(row, "Static label name").value, control(row, "Static label value").value])).toEqual(Object.entries(labels.static));
    fill(rows[1]!, "Static label name", "origin");
    reopened.form.fire("submit");
    expect(reopened.form.querySelector("#l8-offer-status")!.textContent).toBe("Give each static label a different name.");
    expect(reopened.fetch).not.toHaveBeenCalled();
    fill(rows[1]!, "Static label name", "funnel_source");
    fill(reopened.form.querySelector("[data-l8-product]")!, "Regular price", "12.34");
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    expect(JSON.parse(String(reopened.fetch.mock.lastCall![1].body))).toMatchObject({ payment_settings: payment, label_settings: labels });
    expect(await loadProductOffer(bindings.DB, offer.id)).toMatchObject({
      payment_settings: payment, label_settings: labels, settings: offer.settings,
    });

    button(rows[0]!, "Remove static label").click();
    fill(reopened.form, "Payment value forecast", "");
    fill(reopened.form, "PayPro delivery", "");
    fill(reopened.form, "Fallback offer", "");
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const cleared = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(cleared.payment_settings).toEqual({ plan_source: "app_account", identity: "app_account", app_api_base: entries["App API base URL"] });
    expect(cleared.label_settings).toEqual({ static: { funnel_source: "Walk & join" } });
    expect(cleared.settings.ltv).toEqual(offer.settings.ltv);
    for (const label of ["Payment forecast address", "PayPro page template", "PayPro parent domain"]) {
      expect(control(reopened.form, label).value).toBe("");
    }
  });

  it("picks both variable settings from a draft quote and restores and clears their saved references", async () => {
    const quote = mintPublicId("quote");
    await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (11, ?, 'Draft walk', 'quote_funnel', '[]')")
      .bind(quote).run();
    const components = [{
      type: "NumberInputQuestion", question_key: "walk_count", internal_field: "count",
      props: { label: "How many walks?", placeholder: "3" },
    }];
    await bindings.DB.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (12, ?, 'Walks', 'quote_funnel', 'life', 'Walks', ?)")
      .bind(mintPublicId("section"), JSON.stringify({ components })).run();
    await bindings.DB.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").bind(11, 12).run();
    const offer = await seed();
    const { form, document, fetch } = await openEditor(offer.id);
    fill(form, "Variables from quote", quote);
    expect(fetch).not.toHaveBeenCalled();
    const labels = ["Predicted value variable", "A/B version variable"];
    for (const label of labels) {
      const beforePick = fetch.mock.calls.length;
      const target = control(form, label);
      expect(target.hasAttribute("readonly") && target.hasAttribute("data-dyn-pick-only")).toBe(true);
      const picker = form.querySelector('[data-dyn-var-target="' + target.id + '"]')!;
      expect(picker.textContent).toBe("+ Variable");
      picker.click();
      const dialog = document.getElementById(picker.getAttribute("aria-controls")!)!;
      const list = dialog.querySelector("[data-dyn-var-list]")!;
      const choice = await vi.waitFor(() => button(list, "How many walks? · 3"));
      choice.click();
      expect(target.value).toBe("answer:walk_count");
      // contract fn-values-picker#A3, L10-19
      // Each picker reads the draft's choices and previews the selected reference.
      const requests = fetch.mock.calls.slice(beforePick).map(([url, init]) => [
        init?.method ?? "GET", url, init?.body ? JSON.parse(String(init.body)) : undefined,
      ]);
      expect(requests).toEqual([
        ["GET", "/api/admin/leadgen/dyn/variables?quote_id=" + quote, undefined],
        ["POST", "/api/admin/leadgen/dyn/l1/variables/example?quote_id=" + quote, { ref: "answer:walk_count" }],
      ]);
    }
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const saved = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(saved.payment_settings?.predicted_value_var).toBe("answer:walk_count");
    expect(saved.label_settings?.ab_variant_var).toBe("answer:walk_count");
    const reopened = await openEditor(offer.id);
    for (const label of labels) expect(control(reopened.form, label).value).toBe("answer:walk_count");
    const clear = reopened.form.querySelectorAll("[data-dyn-var-clear]");
    expect(clear).toHaveLength(2);
    expect(clear.map(button => button.getAttribute("aria-label"))).toEqual(["Clear variable", "Clear variable"]);
    clear.forEach(button => button.click());
    reopened.form.fire("submit");
    await vi.waitFor(() => expect(reopened.form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const cleared = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(cleared.payment_settings).not.toHaveProperty("predicted_value_var");
    expect(cleared.label_settings).toEqual({ static: {} });
  });

  it("preserves explicitly empty payment text and a previously saved fallback outside the current choices", async () => {
    const offer = await seed("paypro");
    const payment = {
      plan_source: "offer", identity: "email", paypro: { delivery: "redirect", page_template: "", parent_domain: "" },
      fallback_offer_id: "lgpo_previous",
    };
    const response = await admin.request("/api" + offers + "/" + offer.id, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...offer, payment_settings: payment, products: [{ ...offer.products[0], app_plan_id: "" }, offer.products[1]] }),
    }, bindings);
    expect(response.status).toBe(200);
    const { form, fetch } = await openEditor(offer.id);
    expect(control(form, "Fallback offer").value).toBe(payment.fallback_offer_id);
    fill(form, "Offer name", "Walking club updated");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const sent = JSON.parse(String(fetch.mock.lastCall![1].body));
    expect(sent.payment_settings).toEqual(payment);
    expect(sent.products[0].app_plan_id).toBe("");
    expect(sent.products[1]).not.toHaveProperty("app_plan_id");
    expect((await loadProductOffer(bindings.DB, offer.id))!.payment_settings).toEqual(payment);
  });

  it("renders the saved wallets, fixed rate, purchase facts, label targets, product labels and forecast", async () => {
    const offer = await seed();
    const form = miniDocument(await page(offer.id)).getElementById("l8-offer")!;
    const settings = form.querySelector("[data-l8-settings]")!;
    expect(control(settings, "Apple Pay").checked).toBe(true);
    expect(control(settings, "Google Pay").checked).toBe(false);
    // G5 adds the wallet "Payment methods" picker before the currency picker.
    expect(settings.querySelectorAll("legend").map(el => el.textContent)).toEqual(["Payment methods", "Show prices in"]);
    for (const [label, checked] of [["Offer currency only", false], ["Visitor's currency", true]] as const) {
      expect(control(settings, label).getAttribute("type")).toBe("radio");
      expect(control(settings, label).checked).toBe(checked);
    }
    expect(control(settings, "Offer currency").value).toBe("EUR");
    button(settings, "Add rate");
    const rate = settings.querySelector("[data-l8-rate]")!;
    expect(["Country", "Currency", "Rate", "Decimals"].map(label => control(rate, label).value)).toEqual(["JP", "JPY", "154.75", "0"]);
    button(settings, "Add label");
    const [fixed, fact] = settings.querySelector("table")!.querySelectorAll("[data-l8-label]");
    expect(control(fixed!, "Label name").value).toBe("origin");
    const source = control(fixed!, "Value from");
    expect(source.querySelectorAll("option").map(el => [el.value, el.textContent])).toEqual([
      ["text", "Fixed text"], ...PURCHASE_FACTS.map(({ id, label }) => [id, label]),
    ]);
    expect(source.value).toBe("text");
    expect(control(fixed!, "Value").value).toBe("movetogether-payment");
    expect(control(fixed!, "Value").hasAttribute("disabled")).toBe(false);
    expect(control(fact!, "Label name").value).toBe("domain");
    expect(control(fact!, "Value from").value).toBe("site_host");
    expect(control(fact!, "Value").hasAttribute("disabled")).toBe(true);
    const targets = ["Customer", "Subscription", "Payment"];
    expect(targets.map(label => control(fixed!, label).checked)).toEqual([true, true, false]);
    expect(targets.map(label => control(fact!, label).checked)).toEqual([false, false, true]);

    const [first, second] = form.querySelectorAll("[data-l8-product]");
    for (const card of [first!, second!]) button(card, "Add product label");
    const productLabel = first!.querySelector("[data-l8-product-label]")!;
    expect(control(productLabel, "Label name").value).toBe("edition");
    expect(control(productLabel, "Value").value).toBe('Book & "guide"');
    expect(second!.querySelectorAll("[data-l8-product-label]")).toHaveLength(0);
    expect(control(settings, "Use the value forecast").checked).toBe(true);
    expect(control(settings, "Forecast address").value).toBe(offer.settings.ltv.url);
    expect(control(settings, "Cache seconds").value).toBe("0");
    expect(control(settings, "Wait at most (ms)").value).toBe("1250");
  });

  it("renders only non-add-on subscriptions as renewal options before the editor script runs", async () => {
    const offer = await seed();
    const membership = offer.products[0]!;
    await saveProductOffer(bindings.DB, offer.id, { ...offer, products: [
      { ...membership, renews_into: membership.key },
      offer.products[1]!,
      { ...membership, id: undefined, key: "coaching", name: "Coaching", addon: true },
    ] });
    // Older offers can contain a one-time main product. It is never a renewal option.
    db.prepare("UPDATE leadgen_dyn_products SET addon = 0 WHERE public_id = ?").run(offer.products[1]!.id);
    const form = miniDocument(await page(offer.id)).getElementById("l8-offer")!;
    const pickers = form.querySelectorAll('[name="renews_into"]');
    expect(pickers.map(picker => picker.querySelectorAll("option").map(option => option.textContent))).toEqual([
      ["None", "This product"], ["None", "Membership"], ["None", "Membership"],
    ]);
    expect(pickers[0]!.value).toBe(membership.key);
    expect(pickers[0]!.querySelector("option[selected]")!.hasAttribute("disabled")).toBe(true);
  });

  it("starts a new offer in USD and asks the operator to save before entering keys", async () => {
    const { form, keys } = await openEditor("new");
    expect(control(form, "Offer currency").value).toBe("USD");
    expect(control(form, "Offer currency only").checked).toBe(true);
    expect(keys.querySelector("p")?.textContent).toBe("Save the offer first to add its keys.");
    toggle(form, "PayPro");
    expect(keys.querySelectorAll("input,button")).toHaveLength(0);
    button(form, "Add product").click();
    const product = form.querySelector("[data-l8-product]")!;
    expect(control(product, "Kind").value).toBe("subscription");
    expect(control(product, "Period unit").value).toBe("week");
    expect(control(product, "Billing period").value).toBe("4");
    button(product, "Add product label").click();
    expect(control(product.querySelector("[data-l8-product-label]")!, "Value").value).toBe("");
  });

  it("saves rate and label row edits, target changes and forecast values through the offer API", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id);
    const settings = form.querySelector("[data-l8-settings]")!;
    toggle(settings, "Apple Pay", false);
    toggle(settings, "Google Pay");
    toggle(settings, "Offer currency only");
    fill(settings, "Offer currency", "GBP");
    button(settings, "Remove rate").click();
    button(settings, "Add rate").click();
    const rate = settings.querySelector("[data-l8-rate]")!;
    for (const [field, text] of Object.entries({ Country: "CA", Currency: "CAD", Rate: "1.735", Decimals: "2" })) fill(rate, field, text);

    const [fixed, fact] = settings.querySelectorAll("[data-l8-label]");
    button(fact!, "Remove label").click();
    fill(fixed!, "Value from", "ab_variant");
    expect(control(fixed!, "Value").disabled).toBe(true);
    toggle(fixed!, "Subscription", false);
    toggle(fixed!, "Payment");
    button(settings, "Add label").click();
    const added = settings.querySelectorAll("[data-l8-label]")[1]!;
    expect(["Customer", "Subscription", "Payment"].map(label => control(added, label).checked)).toEqual([false, true, false]);
    fill(added, "Label name", "origin");
    fill(fixed!, "Label name", "variant");
    fill(added, "Value from", "first_charge");
    fill(added, "Value from", "text");
    expect(control(added, "Value").disabled).toBe(false);
    fill(added, "Value", "movetogether-payment");
    const [first, second] = form.querySelectorAll("[data-l8-product]");
    button(first!, "Remove product label").click();
    button(second!, "Add product label").click();
    const productLabel = second!.querySelector("[data-l8-product-label]")!;
    fill(productLabel, "Label name", "category");
    fill(productLabel, "Value", "guide");
    toggle(settings, "Use the value forecast", false);
    fill(settings, "Forecast address", "");
    fill(settings, "Cache seconds", "600");
    fill(settings, "Wait at most (ms)", "350");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const saved = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(saved.settings).toEqual({
      wallets: { apple_pay: false, google_pay: true },
      currency: { code: "GBP", show: "offer", rates: [{ country: "CA", currency: "CAD", rate: 1.735, decimals: 2 }] },
      labels: [
        { name: "variant", source: { fact: "ab_variant" }, on: ["customer", "payment"] },
        { name: "origin", source: { text: "movetogether-payment" }, on: ["subscription"] },
      ],
      ltv: { enabled: false, cache_seconds: 600, timeout_ms: 350 },
    });
    expect(saved.products.map(product => product.labels)).toEqual([[], [{ name: "category", text: "guide" }]]);
  });
});

describe("R7-302 decimals of a rate row", () => {
  it("shows the currency's own number in grey and saves an empty field as empty", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id);
    const rate = form.querySelector("[data-l8-settings]")!.querySelector("[data-l8-rate]")!;
    expect(control(rate, "Decimals").getAttribute("placeholder")).toBe("0");
    fill(rate, "Currency", "K");
    expect(control(rate, "Decimals").getAttribute("placeholder")).toBe("");
    fill(rate, "Currency", "KWD");
    expect(control(rate, "Decimals").getAttribute("placeholder")).toBe("3");
    fill(rate, "Decimals", "");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    expect((await loadProductOffer(bindings.DB, offer.id))!.settings.currency.rates)
      .toEqual([{ country: "JP", currency: "KWD", rate: 154.75 }]);
  });
});

describe("R7-302 a rate row in the currency that is charged", () => {
  it("greys the decimals out, says why, and keeps a number stored before", async () => {
    const plain = await seed();
    const rates = [{ country: "DE", currency: "EUR", rate: 1, decimals: 0 }, { country: "JP", currency: "JPY", rate: 154.75, decimals: 0 }];
    await saveProductOffer(bindings.DB, plain.id, { ...plain, settings: { ...plain.settings, currency: { ...plain.settings.currency, rates } } });
    const { form } = await openEditor(plain.id);
    const seen = () => form.querySelectorAll("#l8-rates [data-l8-rate]").map(row => {
      const why = row.querySelector("[data-l8-own-currency]")!;
      return [control(row, "Decimals").disabled, why.hidden ? "" : why.textContent];
    });
    const own = [true, "This is the currency you charge in, so the price always shows its real cents."], free = [false, ""];
    expect(seen()).toEqual([own, free]);
    fill(form, "Offer currency", "JPY");
    expect(seen()).toEqual([free, own]);
    fill(form, "Offer currency", "EUR");
    expect(seen()).toEqual([own, free]);
    fill(form, "Offer name", "Renamed club");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const saved = (await loadProductOffer(bindings.DB, plain.id))!;
    expect([saved.name, saved.settings.currency.rates]).toEqual(["Renamed club", rates]);
  });
});

describe("R7-302 a row that becomes the currency that is charged, and back", () => {
  it("greys the number out and frees it again with nothing lost, in the page and after each save", async () => {
    const plain = await seed();
    const row = { country: "KW", currency: "KWD", rate: 0.31, decimals: 2 };
    await saveProductOffer(bindings.DB, plain.id, { ...plain, settings: { ...plain.settings, currency: { code: "EUR", show: "visitor", rates: [row] } } });
    let { form } = await openEditor(plain.id);
    const decimals = () => control(form.querySelector("#l8-rates [data-l8-rate]")!, "Decimals");
    const seen = () => [decimals().disabled, decimals().value];
    // The rate of the offer's own currency has to be 1.
    const save = async (code: string, rate: string) => {
      fill(form, "Offer currency", code);
      fill(form.querySelector("#l8-rates [data-l8-rate]")!, "Rate", rate);
      const before = seen();
      form.fire("submit");
      await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
      const stored = (await loadProductOffer(bindings.DB, plain.id))!.settings.currency;
      ({ form } = await openEditor(plain.id));
      return [before, seen(), stored];
    };
    expect(seen()).toEqual([false, "2"]);
    expect(await save("KWD", "1")).toEqual([[true, "2"], [true, "2"], { code: "KWD", show: "visitor", rates: [{ ...row, rate: 1 }] }]);
    expect(await save("EUR", "0.31")).toEqual([[false, "2"], [false, "2"], { code: "EUR", show: "visitor", rates: [row] }]);
  });
});

describe("R7-314 funnel_source in purchase and product labels", () => {
  const note = "Set funnel_source under Static labels. A label with this name here is not used.";
  const send = (method: string, path: string, doc: unknown) => admin.request("/api/admin/leadgen/dyn/l8/offers" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(doc) }, bindings);
  // The same offer as a document nobody saved yet, with the label in both places.
  function draft(offer: OfferDoc) {
    const { id: _id, ...doc } = structuredClone(offer);
    const products = doc.products.map(({ id: _product, ...row }) => row);
    doc.settings.labels.push({ name: "funnel_source", source: { text: "join" }, on: ["payment"] });
    products[1]!.labels.push({ name: "funnel_source", text: "join" });
    return { ...doc, products };
  }

  it("refuses a new one at its own field, on a saved offer and on a new one", async () => {
    const offer = await seed();
    const doc = draft(offer);
    const issues = [
      { path: "settings.labels[2].name", code: "invalid_value", message: note },
      { path: "products[1].labels[0].name", code: "invalid_value", message: note },
    ];
    const before = await loadProductOffer(bindings.DB, offer.id);
    for (const refused of [await send("PUT", "/" + offer.id, doc), await send("POST", "", doc)]) {
      expect(refused.status).toBe(400);
      expect((await refused.json() as { issues: unknown }).issues).toEqual(issues);
    }
    expect(await loadProductOffer(bindings.DB, offer.id)).toEqual(before);
  });

  it("says it beside an old one and lets the offer be saved, but not a second one", async () => {
    const offer = await createProductOffer(bindings.DB, draft(await seed()));
    const { form } = await openEditor(offer.id!);
    const notes = form.querySelectorAll("[data-l8-label-note]");
    expect(notes.map(el => el.textContent)).toEqual([note, note]);
    expect(notes.map(el => el.parentNode!.querySelector('[name="label_name"]')!.value ||
      el.parentNode!.querySelector('[name="label_name"]')!.getAttribute("value"))).toEqual(["funnel_source", "funnel_source"]);
    expect((await send("PUT", "/" + offer.id, { ...offer, name: "Renamed club" })).status).toBe(200);
    const second = structuredClone(offer);
    second.settings.labels.push({ name: "funnel_source", source: { text: "again" }, on: ["customer"] });
    expect((await send("PUT", "/" + offer.id, second)).status).toBe(400);
  });
});

describe("G5 PayPal and payment method layout (walk-fit)", () => {
  it("is off by default: unticked PayPal and 'Shown together' save no new wallet fields", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id);
    const settings = form.querySelector("[data-l8-settings]")!;
    expect(control(settings, "PayPal").checked).toBe(false);
    expect(control(settings, "Shown together").checked).toBe(true);
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const saved = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(saved.settings.wallets).toEqual({ apple_pay: true, google_pay: false });
    expect(Object.keys(saved.settings.wallets)).toEqual(["apple_pay", "google_pay"]);
  });

  it("ticks PayPal and picks 'As a choice', saves both, and shows them again on reload", async () => {
    const offer = await seed();
    const { form } = await openEditor(offer.id);
    const settings = form.querySelector("[data-l8-settings]")!;
    toggle(settings, "PayPal");
    toggle(settings, "As a choice (first pre-selected)");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    const saved = (await loadProductOffer(bindings.DB, offer.id))!;
    expect(saved.settings.wallets).toEqual({ apple_pay: true, google_pay: false, paypal: true, layout: "choice" });
    const reloaded = (await openEditor(offer.id)).form.querySelector("[data-l8-settings]")!;
    expect(control(reloaded, "PayPal").checked).toBe(true);
    expect(control(reloaded, "As a choice (first pre-selected)").checked).toBe(true);
    expect(control(reloaded, "Shown together").checked).toBe(false);
  });
});

// Review-4 MINOR-2 and M2 help text.
describe("PayPal and payment method layout follow the provider", () => {
  const shown = (node: MiniNode) => {
    for (let at: MiniNode | null = node; at; at = at.parentNode) if (at.hasAttribute?.("hidden")) return false;
    return true;
  };
  const stripeOnly = (settings: MiniNode) => [control(settings, "PayPal"), control(settings, "Shown together"),
    control(settings, "As a choice (first pre-selected)")];
  const help = "PayPal shows only when the Stripe account has PayPal turned on. Otherwise checkout offers the card.";

  it("hides the PayPal tick, the layout choice and their help on a saved PayPro offer, and shows them on a Stripe offer", async () => {
    const paypro = (await openEditor((await seed("paypro")).id)).form.querySelector("[data-l8-settings]")!;
    expect(stripeOnly(paypro).map(shown)).toEqual([false, false, false]);
    expect(shown(control(paypro, "Apple Pay"))).toBe(true);
    const stripe = (await openEditor((await seed("stripe")).id)).form.querySelector("[data-l8-settings]")!;
    expect(stripeOnly(stripe).map(shown)).toEqual([true, true, true]);
    const text = stripe.querySelectorAll("p").find(p => p.textContent.includes("PayPal shows"))!;
    expect(text.textContent).toBe(help);
    expect(shown(text)).toBe(true);
  });

  it("hides and shows them as the operator switches the provider, and keeps the Stripe choices for a switch back", async () => {
    const { form } = await openEditor((await seed("stripe")).id);
    const settings = form.querySelector("[data-l8-settings]")!;
    toggle(settings, "PayPal");
    toggle(form, "PayPro");
    expect(stripeOnly(settings).map(shown)).toEqual([false, false, false]);
    toggle(form, "Stripe");
    expect(stripeOnly(settings).map(shown)).toEqual([true, true, true]);
    expect(control(settings, "PayPal").checked).toBe(true);
  });
});

describe("product offer key fields", () => {
  it.each([
    { provider: "stripe", mode: "test", names: ["stripe_secret_key", "stripe_publishable_key", "app_internal_key"],
      labels: ["Stripe secret key", "Stripe publishable key", "App internal key"] },
    { provider: "paypro", mode: "live", names: ["paypro_secret_key", "paypro_signing_key", "app_internal_key"],
      labels: ["PayPro secret key", "PayPro checkout signing key", "App internal key"] },
  ] as const)("renders exactly three masked slots for a saved $provider/$mode offer", async ({ provider, mode, names, labels }) => {
    const offer = await seed(provider, mode);
    const keys = miniDocument(await page(offer.id)).querySelector("[data-l8-keys]")!;
    const rows = keys.querySelectorAll("[data-l8-key]");
    expect(rows.map(row => row.getAttribute("data-l8-key"))).toEqual(names);
    rows.forEach((row, index) => {
      const input = control(row, `${labels[index]} (${mode})`);
      expect(row.querySelectorAll("input")).toHaveLength(1);
      expect(["type", "autocomplete", "spellcheck", "value", "name"].map(attr => input.getAttribute(attr))).toEqual([
        "password", "off", "false", null, null,
      ]);
      expect(row.querySelector("[data-l8-key-status]")?.textContent).toBe("Not set");
      button(row, "Save key");
      button(row, "Remove key");
    });
  });

  it("renders only the vault hint for a 40-character key and only Set for a short key", async () => {
    const offer = await seed();
    const owner = { kind: "product_offer", id: offer.id } as const;
    const secret = randomBytes(18).toString("hex") + "ab12";
    const short = "short-probe";
    await vaultPut(bindings.DB, bindings, owner, "stripe_secret_key", secret);
    await vaultPut(bindings.DB, bindings, owner, "app_internal_key", short);
    const html = await page(offer.id);
    expect(html.includes(secret) || html.includes(short)).toBe(false);
    const form = miniDocument(html).getElementById("l8-offer")!;
    const info = (await vaultList(bindings.DB, owner)).find(k => k.name === "stripe_secret_key")!;
    expect(form.querySelector('[data-l8-key="stripe_secret_key"]')!.querySelector('[role="status"]')?.textContent)
      .toBe("Set · ends in ab12 · updated " + info.updated_at);
    expect(form.querySelector('[data-l8-key="app_internal_key"]')!.querySelector('[role="status"]')?.textContent).toBe("Set");
    expect(form.querySelectorAll('[type="password"]').every(input => input.value === "")).toBe(true);
  });

  it("reads a pasted key only for its PUT, clears it, and refreshes the status after PUT and DELETE", async () => {
    const offer = await seed();
    const { form, keys, fetch } = await openEditor(offer.id);
    const row = keys.querySelector('[data-l8-key="stripe_secret_key"]')!;
    const status = row.querySelector("[data-l8-key-status]")!;
    const input = control(row, "Stripe secret key (test)");
    const secret = randomBytes(20).toString("hex");
    let typed = secret;
    let reads = 0;
    Object.defineProperty(input, "value", {
      get() { reads++; return typed; },
      set(value: string) { expect(value === "").toBe(true); typed = value; },
    });
    expect(input.fire("paste").defaultPrevented).toBe(false);
    input.fire("input");
    input.fire("change");
    toggle(form, "Live");
    toggle(form, "Test");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")!.textContent).toBe("Saved"));
    expect(reads).toBe(0);
    expect(String(fetch.mock.calls[0]![1].body).includes(secret)).toBe(false);
    expect(JSON.stringify(await loadProductOffer(bindings.DB, offer.id)).includes(secret)).toBe(false);

    button(row, "Save key").click();
    button(row, "Save key").click();
    await vi.waitFor(() => expect(status.textContent.startsWith("Set · ends in " + secret.slice(-4) + " · updated ")).toBe(true));
    expect(reads).toBe(1);
    expect(typed === "" && !form.innerHTML.includes(secret)).toBe(true);
    const ownerPath = "/api/admin/leadgen/dyn/vault/product_offer/" + offer.id;
    const keyPath = ownerPath + "/stripe_secret_key";
    const put = fetch.mock.calls[1]![1];
    expect(String(put.body) === JSON.stringify({ value: secret })).toBe(true);
    button(row, "Remove key").click();
    await vi.waitFor(() => expect(status.textContent).toBe("Not set"));
    expect(reads).toBe(1);
    expect(fetch.mock.calls.slice(1).map(([url, init]) => [init.method, url, init.credentials])).toEqual([
      ["PUT", keyPath, "same-origin"], ["GET", ownerPath, "same-origin"],
      ["DELETE", keyPath, "same-origin"], ["GET", ownerPath, "same-origin"],
    ]);
    expect(fetch.mock.calls[3]![1].body).toBeUndefined();
    expect(await vaultList(bindings.DB, { kind: "product_offer", id: offer.id })).toEqual([]);
  });

  it("keeps the old keys unavailable until the changed provider and mode are saved", async () => {
    const offer = await seed();
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id }, "app_internal_key", "short-probe");
    const { form, keys, assign } = await openEditor(offer.id);
    const notice = keys.querySelector("[data-l8-key-pending]")!;
    toggle(form, "Live");
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe("Save to show the keys for the new provider or mode.");
    expect(keys.querySelectorAll("[data-l8-key]")).toHaveLength(0);
    toggle(form, "Test");
    expect(notice.hidden).toBe(true);
    expect(keys.querySelectorAll("[data-l8-key]")).toHaveLength(3);
    toggle(form, "PayPro");
    expect(notice.hidden).toBe(false);
    toggle(form, "Live");
    fill(form, "Offer name", "");
    form.fire("submit");
    await vi.waitFor(() => expect(form.querySelector("#l8-offer-status")?.textContent).toContain("Enter a name"));
    expect(keys.querySelectorAll("input")).toHaveLength(0);
    expect(assign).not.toHaveBeenCalled();
    fill(form, "Offer name", offer.name);
    form.fire("submit");
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(offers + "/" + offer.id));
    const response = await admin.request(assign.mock.calls[0]![0], {}, bindings);
    expect(response.status).toBe(200);
    const saved = miniDocument(await response.text()).querySelector("[data-l8-keys]")!;
    expect(saved.querySelectorAll("[data-l8-key]").map(el => el.getAttribute("data-l8-key")))
      .toEqual(["paypro_secret_key", "paypro_signing_key", "app_internal_key"]);
    expect(control(saved, "PayPro checkout signing key (live)").value).toBe("");
    expect(saved.querySelector('[data-l8-key="app_internal_key"]')!.querySelector("[data-l8-key-status]")?.textContent).toBe("Set");
  });

  it("retains a failed key write for retry and clears it if only the status refresh fails", async () => {
    const offer = await seed();
    const { form, keys, fetch } = await openEditor(offer.id);
    const row = keys.querySelector('[data-l8-key="stripe_secret_key"]')!;
    const input = row.querySelector("input")!;
    const status = row.querySelector("[data-l8-key-status]")!;
    const secret = randomBytes(20).toString("hex");
    input.value = secret;
    fetch.mockResolvedValueOnce(new Response(secret, { status: 503 }));
    button(row, "Save key").click();
    await vi.waitFor(() => expect(status.textContent === "Could not save the key. Try again.").toBe(true));
    expect(input.value === secret && !form.innerHTML.includes(secret)).toBe(true);
    fetch.mockImplementationOnce((url, init) => admin.request(url, init, bindings))
      .mockResolvedValueOnce(new Response(secret, { status: 500 }));
    button(row, "Save key").click();
    await vi.waitFor(() => expect(status.textContent === "Could not refresh key status. Reload the offer to check it.").toBe(true));
    expect(input.value === "" && !form.innerHTML.includes(secret)).toBe(true);
    const reloaded = miniDocument(await page(offer.id)).querySelector('[data-l8-key="stripe_secret_key"]')!.querySelector("[data-l8-key-status]")!;
    expect(reloaded.textContent.includes(secret.slice(-4))).toBe(true);
  });

  it("parses the inline scripts with node --check, enforces ES5 syntax and confines the key read to Save key", async () => {
    const offer = await seed();
    for (const id of ["new", offer.id]) {
      const html = await page(id);
      const blocks = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi), m => m[1]!);
      expect(blocks.length).toBeGreaterThan(0);
      for (const source of blocks) {
        expect(source).not.toMatch(/=>|\b(?:let|const|async|await)\b|`/);
        execFileSync(process.execPath, ["--check", "-"], { input: source, stdio: "pipe" });
      }
    }
    expect(OFFER_EDITOR_SCRIPT).not.toMatch(/\bconsole\s*\./);
    const writer = OFFER_EDITOR_SCRIPT.match(/  function writeKey\([\s\S]*?\n  \}/)![0];
    expect(writer.match(/\binput\.value\b(?!\s*=)/g)).toHaveLength(1);
    expect(writer).toMatch(/if \(save\) \{[\s\S]*?options\.body = JSON\.stringify\(\{ value: input\.value \}\);\s*\}/);
    expect(OFFER_EDITOR_SCRIPT.replace(writer, "")).not.toMatch(/(?:\[data-l8-key\]|type="password")[^;\n]*\.value/);
  });
});
