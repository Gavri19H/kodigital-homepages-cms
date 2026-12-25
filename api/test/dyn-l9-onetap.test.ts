// @vitest-environment node
import { env, createDb } from "./helpers/x06-a2-sqlite";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { studioOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import type { CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { productPrice, type OfferAnswer, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

function addon(key: string, name: string, regular_cents: number): OfferProduct {
  return { id: "lgpi_" + key, key, name, regular_cents, addon: true, kind: "one_time", interval: { unit: "once", count: 1 } };
}
const bundle = addon("reset_bundle", "The Reset Bundle", 4800);
const sleep = addon("sleep_reset", "Sleep Reset", 2400);
const belly = addon("belly_reset", "Belly Reset", 2400);
const plan: OfferProduct = {
  ...addon("four_week", "4-Week", 2999), addon: false, kind: "subscription", interval: { unit: "week", count: 4 },
};
const walk: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: [plan, bundle, sleep, belly],
  price_lists: [
    { id: "lgpr_sale", key: "sale", name: "Sale", kind: "sale", label: "SAVE {%}", items: [{ product: bundle.key, price_cents: 3000 }] },
    { id: "lgpr_extra", key: "extra", name: "Extra", kind: "extra", items: [{ product: sleep.key, price_cents: 0 }] },
  ],
  applied: { sale: "sale" }, arm: "fixed", ticket: "walk-fixture",
};
const settings: CheckoutProps = {
  source: { offer: walk.offer.id }, mode: "one_tap", show: { plans: true, summary: false, payment: false, guarantee: false },
  plans_look: "theme", price_shown: "total", picked_first: bundle.key, most_popular: bundle.key, popular_text: "BEST VALUE",
  items: { [bundle.key]: { badge: "38% OFF", note: "Both guides. Save $18.", media: "/media/reset", media_alt: "Both guides" } },
};
const config = { quote_id: "lgq_walk", variant_label: "Walk" };
type Facts = Record<string, unknown>;
type Receipt = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0];
const receipt: Receipt = { transactionId: "tx_sleep", amount: 24, currency: "usd", provider: "stripe" };
const extras = {
  addonName: "Sleep guide", addonId: "provider_sleep", contentName: "Sleep Reset guide", planName: "Walk", planType: "guide",
  firstPurchase: "returning", paymentMethod: "digital_wallet", cardFunding: "debit", predictedValue: 0,
};
const client = "../src/public/leadgen/dynamic/l9/client/";
// Browser modules have their own DOM-lib typecheck. Exercise the same JS in Node.
const { addonChoices, oneTapRequest, addonIdentity, addonMoments } = await vi.importActual<{
  addonChoices(answer: OfferAnswer, props: CheckoutProps, variant: string, chosen?: string): { products: OfferProduct[]; picked?: OfferProduct };
  oneTapRequest(answer: OfferAnswer, product: OfferProduct, price: ReturnType<typeof productPrice>, page: typeof config): Facts;
  addonIdentity(product: OfferProduct): Facts;
  addonMoments(product: OfferProduct, result: Receipt): { accepted: Facts; purchase: Facts };
}>(client + "onetap");

describe("the exclusive-offer choices and charge", () => {
  it("offers the bundle, Sleep and Belly in order, with the bundle picked first", () => {
    expect(addonChoices(walk, settings, "Walk")).toEqual({ products: [bundle, sleep, belly], picked: bundle });
  });

  it("uses the configured subset in its own order and falls back within the visible choices", () => {
    const props = { ...settings, products: [belly.key, "gone", plan.key, sleep.key, belly.key] };
    expect(addonChoices(walk, props, "Walk")).toEqual({ products: [belly, sleep], picked: belly });
    expect(addonChoices(walk, { ...props, products: [] }, "Walk").picked).toBeUndefined();
    expect(addonChoices(walk, { ...props, products: [sleep.key] }, "Walk").products).toEqual([sleep]);
  });

  it("uses the version's first choice until the visitor chooses a visible add-on", () => {
    const props = { ...settings, picked_first_by_variant: [{ label: "Walk", product: sleep.key }] };
    expect(addonChoices(walk, props, "Walk").picked).toBe(sleep);
    expect(addonChoices(walk, props, "Walk", belly.key).picked).toBe(belly);
    expect(addonChoices(walk, props, "another version").picked).toBe(bundle);
  });

  it("sends Sleep Reset's offer-currency cents and id without copying the bundle's sale", () => {
    const req = oneTapRequest(walk, sleep, productPrice(walk, sleep), config);
    expect(req).toEqual({
      mode: "one_tap", offerId: walk.offer.id, planId: sleep.id, productKey: sleep.key, ticket: walk.ticket,
      // contract B3, L9a-41
      quote: config.quote_id, variantLabel: config.variant_label, currency: "USD", amountCents: 2400, emit_moments: true, checkoutSource: walk.offer.id,
    });
    expect(oneTapRequest(walk, sleep, productPrice(walk, sleep, "extra"), config)).toMatchObject({
      planId: sleep.id, priceListId: "lgpr_extra", amountCents: 0,
    });
  });

  it("builds the viewed or declined identity and both success moments from the chosen add-on", () => {
    expect(addonIdentity(sleep)).toEqual({ addon_key: sleep.key, addon_name: sleep.name });
    const basic = addonMoments(sleep, receipt);
    expect(basic.accepted).toEqual({
      ...addonIdentity(sleep), transaction_id: receipt.transactionId, amount: receipt.amount, currency: "USD",
      provider: "stripe", purchase_kind: "addon",
    });
    expect(basic.purchase).toEqual({ ...basic.accepted, plan_key: sleep.key });
    const providerResult = { ...receipt, ...extras, internalMetadata: "provider-only" };
    const full = addonMoments(sleep, providerResult);
    expect(full.accepted).toEqual({
      ...basic.accepted, addon_name: extras.addonName, addon_id: extras.addonId, content_name: extras.contentName,
    });
    expect(full.purchase).toEqual({
      ...full.accepted, plan_key: sleep.key, plan_name: extras.planName, plan_type: extras.planType,
      first_purchase: extras.firstPurchase, payment_method: extras.paymentMethod, predicted_value: 0, card_funding: extras.cardFunding,
    });
  });
});

class Element extends MiniNode {
  onclick?: () => void;
  alt?: string;
  src?: string;
  loading?: string;
  decoding?: string;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return !!this.closest("body"); }
}

type Callbacks = Parameters<PaymentHost["mount"]>[2];
async function visit(props = settings, withGuards = true, primary?: Receipt, answer = walk, lang?: string) {
  vi.resetModules();
  const doc = miniDocument("<html><head></head><body></body></html>");
  if (lang) Object.assign(doc.documentElement!, { lang });
  doc.createElement = tag => new Element(tag);
  const section = new Element("section");
  section.dataset.lgSection = "";
  section.dataset.lgIndex = "1";
  section.hidden = true;
  doc.body!.appendChild(section);
  const host = new Element("div");
  host.dataset.lgDyn = "Checkout";
  host.dataset.lgDynId = "exclusive_offer";
  section.appendChild(host);
  const storage = new Map([["lg_dyn_l9_plan:" + config.quote_id, JSON.stringify({ [walk.offer.id]: plan.key })]]);
  if (primary) storage.set("lg_dyn_l9_purchase:" + config.quote_id, JSON.stringify({ ...primary, mode: "buy", planKey: plan.key }));
  const order: string[] = [];
  const emit = vi.fn((name: string, _facts: Facts) => { order.push(name); });
  const next = vi.fn(() => { if (runtime.c("beforeNext", 1) !== false) order.push("next"); });
  const mount = vi.fn((el: Element, req: Facts, cb: Callbacks) => ({ el, req, cb }));
  type TestRuntime = {
    register(lane: string, hooks: { formatText(text: string): string }): void;
    c(hook: string, ...args: unknown[]): unknown;
    emit(name: string, props: Facts): void;
    payment?: { mount: typeof mount };
  };
  const page = Object.assign(new EventTarget(), {
    __LG_DYN__: undefined as TestRuntime | undefined, [DYN_READY_GLOBAL]: undefined as Facts | undefined, setTimeout, clearTimeout,
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("location", new URL("https://example.invalid"));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const session = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  };
  vi.stubGlobal("sessionStorage", session);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(answer)));
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (withGuards) await vi.importActual(client + "pack-guards");
  await vi.importActual(client + "pack-payment");
  await vi.importActual(client + "pack");
  // Execute the shipped companion in its own scope. The base pack's receipt
  // subscriber and price-list changes below must still reach this Checkout.
  runInNewContext(LG_DYN_PACKS["l9-onetap"]!.js, { window: page, document: doc, sessionStorage: session });
  const runtime = page.__LG_DYN__!;
  runtime.emit = emit;
  runtime.register("test-variables", { formatText: text => text.replace("{{v:goal}}", "walking") });
  const sectionConfig = { components: [{ type: "Checkout", dyn_id: host.dataset.lgDynId, props }] };
  runtime.c("boot", { config: { ...config, sections: [{ components: [] }, sectionConfig] },
    sectionEl: (i: number) => i === 1 ? section : null, current: () => 1, next });
  const hooks = {
    screenEnter(i: number) { runtime.c("screenEnter", i, sectionConfig, section); section.hidden = false; },
    screenLeave(i: number) { runtime.c("screenLeave", i, sectionConfig); section.hidden = true; },
  };
  const { loadOffer, applyExtraList } = await vi.importActual<{
    loadOffer(source: CheckoutProps["source"]): Promise<OfferAnswer>;
    applyExtraList(key: string): void;
  }>(client + "offer");
  await loadOffer(props.source);
  const { paymentState } = await vi.importActual<{
    paymentState: { purchase?: Receipt & Partial<typeof extras>; subscribers: Set<() => void>; lastError?: string };
  }>(client + "pay");
  const find = (selector: string) => host.querySelector(selector) as Element;
  return { hooks, runtime, mount, page, storage, order, emit, next, find, host, paymentState, applyExtraList };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("one-tap Checkout", () => {
  it("renders the common radiogroup, editor copy, lazy image, custom badge and selected popular banner", async () => {
    const v = await visit({ ...settings, most_popular: belly.key, texts: { skip: "Skip {{v:goal}}", button: "Add {{v:goal}}" } });
    expect(v.find("[role=radiogroup]")).toBeTruthy();
    expect(v.host.querySelectorAll("[data-l9-plan]").map(el => el.getAttribute("data-l9-plan"))).toEqual([bundle.key, sleep.key, belly.key]);
    const card = v.find('[data-l9-plan="reset_bundle"]');
    expect(card.getAttribute("aria-checked")).toBe("true");
    expect(card.querySelector("[data-l9-name]")?.textContent).toBe(bundle.name);
    expect(card.querySelector("[data-l9-note]")?.textContent).toBe("Both guides. Save $18.");
    expect(card.querySelector("[data-l9-price]")?.textContent).toMatch(/30\.00/);
    expect(card.querySelector("[data-l9-crossed]")?.textContent).toMatch(/48\.00/);
    expect(card.querySelector("[data-l9-badge]")?.textContent).toBe("38% OFF");
    expect(card.querySelector("img")).toMatchObject({ loading: "lazy", decoding: "async", alt: "Both guides", src: "/media/reset" });
    expect(v.find("[data-l9-popular]").closest("[data-l9-plan]")?.getAttribute("data-l9-plan")).toBe(belly.key);
    expect(v.find("[data-l9-popular]").textContent).toBe("BEST VALUE");
    expect(v.find("[data-l9-add]").textContent).toBe("Add walking");
    expect(v.find("[data-l9-skip]").textContent).toBe("Skip walking");
    expect(v.emit).not.toHaveBeenCalled();
    v.hooks.screenEnter(1);
    v.find('[data-l9-plan="sleep_reset"]').onclick!();
    v.hooks.screenLeave(1);
    v.hooks.screenEnter(1);
    expect(v.emit.mock.calls.filter(([name]) => name === "addon_viewed")).toEqual([
      ["addon_viewed", expect.objectContaining({ addon_key: bundle.key, addon_name: bundle.name, plan_id: bundle.id, price_cents: 3000 })],
    ]);
    expect(v.find('[data-l9-plan="sleep_reset"]').getAttribute("aria-checked")).toBe("true");
    expect(JSON.parse(v.storage.get("lg_dyn_l9_plan:" + config.quote_id)!)[walk.offer.id]).toBe(plan.key);
    v.find("[data-l9-skip]").onclick!();
    expect(v.emit).toHaveBeenCalledWith("addon_declined", expect.objectContaining({ addon_key: sleep.key, addon_name: sleep.name, price_cents: 2400 }));
    expect(v.order).toEqual(["addon_viewed", "addon_declined", "next"]);
    expect(v.mount).not.toHaveBeenCalled();
  });

  // S0-0362 (5)
  it.each([[undefined, "Renews at $19.99 every 1 week."], ["Then {renews_at} per {period}.", "Then $19.99 per 1 week."]])("says that a weekly add-on renews (own sentence %s)", async (line, said) => {
    const weekly = { ...addon("coaching", "Coaching", 1999), kind: "subscription" as const, first_cents: 999, interval: { unit: "week" as const, count: 1 } };
    const own = { ...settings, picked_first: weekly.key, ...(line && { plan_cards_look: { line_under_button: line } }) };
    const v = await visit(own, true, undefined, { ...walk, products: [plan, weekly] });
    expect(v.host.querySelectorAll("[data-l9-renewal]").map(el => el.textContent)).toEqual([said]);
    expect((await visit()).host.querySelectorAll("[data-l9-renewal]")).toEqual([]);
  });

  // S0-0379
  it.each([[undefined, "Renews at $10.00 every 1 week."], ["es", "$10.00 / 1 semana"]])("names the add-on's own price and rhythm, not the plan it names as renewal (page language %s)", async (lang, said) => {
    const monthly = { ...addon("monthly", "Monthly", 4000), kind: "subscription" as const, interval: { unit: "week" as const, count: 4 } };
    const weekly = { ...addon("coaching", "Coaching", 1000), kind: "subscription" as const, interval: { unit: "week" as const, count: 1 }, renews_into: monthly.key };
    const v = await visit({ ...settings, products: [weekly.key, monthly.key], picked_first: weekly.key }, true, undefined, { ...walk, products: [plan, weekly, monthly] }, lang);
    expect(v.host.querySelectorAll("[data-l9-renewal]").map(el => el.textContent)).toEqual([said]);
  });

  it("lets No thanks cancel a pending Add before the payment host arrives", async () => {
    vi.useFakeTimers();
    const v = await visit();
    v.hooks.screenEnter(1);
    v.find("[data-l9-add]").onclick!();
    const skip = v.find("[data-l9-skip]");
    expect(skip.disabled).toBe(false);
    expect(v.runtime.c("beforeNext", 1)).toBe(false);
    skip.onclick!();
    v.runtime.payment = { mount: v.mount };
    for (const name of ["lg-dyn:payment", "lg-dyn-payment-ready"]) v.page.dispatchEvent(new Event(name));
    vi.advanceTimersByTime(10_000);
    expect(v.mount).not.toHaveBeenCalled();
    expect(v.find("[data-l9-pay]").textContent).toBe("");
    expect(v.order).toEqual(["addon_viewed", "addon_declined", "next"]);
  });

  it("forwards this add-on's edited payment wording when the payment host arrives", async () => {
    const v = await visit({ ...settings, texts: {
      button: "Añadir", retry: "Recargar precios", payment_retry: "Reintentar el pago",
      addon_failed: "No pudimos añadir {{v:goal}}.", addon_revised_total: "El nuevo total es {total}.",
    } });
    v.hooks.screenEnter(1);
    const add = v.find("[data-l9-add]");
    expect(add.textContent).toBe("Añadir");
    add.onclick!();
    v.runtime.payment = { mount: v.mount };
    v.page.dispatchEvent(new Event("lg-dyn:payment"));
    expect(v.mount).toHaveBeenCalledTimes(1);
    const { req } = v.mount.mock.results[0]!.value;
    expect(req.mode).toBe("one_tap");
    expect(req.texts).toEqual({
      retry: "Reintentar el pago", addon_failed: "No pudimos añadir walking.", addon_revised_total: "El nuevo total es {total}.",
    });
  });

  it("shows the editable error after ten seconds and requires a new Add after a host timeout", async () => {
    vi.useFakeTimers();
    const v = await visit({ ...settings, texts: { load_error: "Could not open payment for {{v:goal}}." } });
    v.hooks.screenEnter(1);
    const add = v.find("[data-l9-add]");
    const slot = v.find("[data-l9-pay]");
    add.onclick!();
    vi.advanceTimersByTime(9_999);
    expect(slot.textContent).toBe("");
    vi.advanceTimersByTime(1);
    expect(slot.textContent).toBe("Could not open payment for walking.");
    expect(add.disabled).toBe(false);
    expect(v.find("[data-l9-skip]").disabled).toBe(false);
    v.runtime.payment = { mount: v.mount };
    for (const name of ["lg-dyn-payment-ready", "lg-dyn:payment"]) v.page.dispatchEvent(new Event(name));
    expect(v.mount).not.toHaveBeenCalled();
    add.onclick!();
    expect(v.mount).toHaveBeenCalledTimes(1);
    expect(v.find("[data-l9-skip]").disabled).toBe(true);
  });

  it("charges once per click, retries on a fresh child and publishes receipt facts before both success moments", async () => {
    const v = await visit();
    v.hooks.screenEnter(1);
    v.find('[data-l9-plan="sleep_reset"]').onclick!();
    expect(v.storage.has("lg_dyn_l9_purchase:" + config.quote_id)).toBe(false);
    const add = v.find("[data-l9-add]");
    expect(add.textContent).toBe("Add to my plan");
    expect(v.find("[data-l9-skip]").textContent).toBe("No thanks");
    add.onclick!();
    expect(add.disabled).toBe(true);
    v.runtime.payment = { mount: v.mount };
    for (const event of ["lg-dyn:payment", "lg-dyn-payment-ready"]) v.page.dispatchEvent(new Event(event));
    add.onclick!();
    expect(v.mount).toHaveBeenCalledTimes(1);
    const first = v.mount.mock.results[0]!.value;
    expect(first.req).toEqual({ ...oneTapRequest(walk, sleep, productPrice(walk, sleep), config), checkoutSource: walk.offer.id });
    first.cb.fail("declined");
    expect(add.disabled).toBe(false);
    expect(v.paymentState.lastError).toBe("declined");
    add.onclick!();
    const retry = v.mount.mock.results[1]!.value;
    expect(retry.el).not.toBe(first.el);
    expect(first.el.isConnected).toBe(false);
    const result = { ...receipt, ...extras, internalMetadata: "provider-only" };
    v.paymentState.subscribers.add(() => {
      expect(v.paymentState.purchase).toEqual({ ...receipt, ...extras, currency: "USD", planKey: sleep.key });
      expect(v.paymentState.lastError).toBeUndefined();
      v.order.push("ready");
    });
    retry.cb.success(result);
    retry.cb.success(result);
    expect(v.order).toEqual(["addon_viewed", "ready", "addon_accepted", "purchase", "next"]);
    for (const name of ["addon_accepted", "purchase"]) {
      expect(v.emit).toHaveBeenCalledWith(name, expect.objectContaining({
        purchase_kind: "addon", transaction_id: receipt.transactionId, addon_key: sleep.key, addon_name: extras.addonName,
        addon_id: extras.addonId, content_name: extras.contentName, price_cents: 2400, plan_id: sleep.id, currency: "USD",
      }));
    }
  });

  it("ignores late readiness after leaving, and ignores list or plan changes until the charge settles", async () => {
    const v = await visit();
    v.hooks.screenEnter(1);
    v.find("[data-l9-add]").onclick!();
    v.hooks.screenLeave(1);
    v.runtime.payment = { mount: v.mount };
    v.page.dispatchEvent(new Event("lg-dyn-payment-ready"));
    expect(v.mount).not.toHaveBeenCalled();
    v.hooks.screenEnter(1);
    v.find("[data-l9-add]").onclick!();
    const first = v.mount.mock.results[0]!.value;
    expect(v.host.querySelectorAll('input[type="radio"]').map(radio => radio.disabled)).toEqual([true, true, true]);
    v.applyExtraList("extra");
    v.find('[data-l9-plan="sleep_reset"]').onclick!();
    expect(v.find('[data-l9-plan="reset_bundle"]').getAttribute("aria-checked")).toBe("true");
    expect(v.storage.has("lg_dyn_l9_list:" + config.quote_id)).toBe(false);
    expect(first.el.isConnected).toBe(true);
    expect(v.mount).toHaveBeenCalledTimes(1);
    first.cb.fail("declined");
    expect(v.host.querySelectorAll('input[type="radio"]').map(radio => radio.disabled)).toEqual([false, false, false]);
    v.applyExtraList("extra");
    v.find('[data-l9-plan="sleep_reset"]').onclick!();
    v.find("[data-l9-add]").onclick!();
    const current = v.mount.mock.results[1]!.value;
    expect(current.req).toMatchObject({ planId: sleep.id, priceListId: "lgpr_extra", amountCents: 0 });
    current.cb.success(receipt);
    expect(v.paymentState.purchase).toMatchObject({ transactionId: receipt.transactionId, planKey: sleep.key });
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
    expect(v.next).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("passes later successes and failures of mounted one-tap attempts after a retry or Back (guards %s)", async withGuards => {
    const primary = { ...receipt, transactionId: "tx_membership", amount: 29.99 };
    const originalAddon = { ...receipt, transactionId: "tx_original", amount: 30 };
    const v = await visit(settings, withGuards, primary);
    const readyAtPurchase: Facts[] = [];
    v.emit.mockImplementation(name => {
      if (name === "purchase") readyAtPurchase.push({ ...v.page[DYN_READY_GLOBAL] });
    });
    v.hooks.screenEnter(1);
    v.runtime.payment = { mount: v.mount };
    v.find("[data-l9-add]").onclick!();
    const original = v.mount.mock.results[0]!.value;
    original.cb.fail("declined");
    v.find('[data-l9-plan="sleep_reset"]').onclick!();
    v.find("[data-l9-add]").onclick!();
    const current = v.mount.mock.results[1]!.value;
    expect(original.el.isConnected).toBe(false);
    original.cb.success(originalAddon);
    expect(v.paymentState.purchase).toMatchObject({ transactionId: originalAddon.transactionId, planKey: bundle.key });
    expect(v.next).not.toHaveBeenCalled();
    v.applyExtraList("extra");
    expect(v.storage.has("lg_dyn_l9_list:" + config.quote_id)).toBe(false);
    v.hooks.screenLeave(1);
    current.cb.fail("after Back");
    v.applyExtraList("extra");
    expect(v.storage.get("lg_dyn_l9_list:" + config.quote_id)).toBe("extra");
    expect(v.paymentState.lastError).toBeUndefined();
    current.cb.success(receipt);
    current.cb.success(receipt);
    expect(v.paymentState.purchase).toMatchObject({ transactionId: receipt.transactionId, planKey: sleep.key });
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase").map(([, facts]) => [facts.transaction_id, facts.amount]))
      .toEqual([[originalAddon.transactionId, originalAddon.amount], [receipt.transactionId, receipt.amount]]);
    if (withGuards) {
      for (const values of readyAtPurchase) expect(values).toMatchObject({
        "ready:has_purchased": true, "ready:transaction_id": primary.transactionId, "ready:charged_amount": primary.amount,
      });
      expect(readyAtPurchase.map(values => [values["ready:addon_name"], values["ready:addon_amount"]]))
        .toEqual([[bundle.name, originalAddon.amount], [sleep.name, receipt.amount]]);
    }
    expect(v.next).not.toHaveBeenCalled();
  });
});

it.each([undefined, 4800])("A38 Walk 42 Play radios pick the charged product independently of comparison %s", async compare => {
  const db = createDb();
  try {
    loadSellSnapshot(db);
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id=102").get() as { content_json: string };
    const node = JSON.parse(row.content_json).components.find((n: { type: string }) => n.type === "Checkout");
    if (compare) node.props.items.reset_bundle.compare_at_cents = compare;
    const answer = (await studioOffer(env(db).DB, node.props.source, 16, Date.now()))!;
    const { props } = projectCheckout(node);
    const v = await visit(props as CheckoutProps, true, undefined, answer);
    const card = v.find('[data-l9-plan="reset_bundle"]');
    if (compare) {
      expect(card.querySelector("s")?.textContent).toBe("$48");
      expect(card.querySelector("[data-l9-badge]")?.textContent).toBe("38% OFF");
      expect(card.querySelector("[data-l9-popular]")?.textContent).toBe("BEST VALUE");
    } else {
      expect(card.querySelector("s")).toBeNull();
      expect(card.querySelector("[data-l9-badge]")?.textContent).toBe("BEST VALUE");
    }
    const radios = () => v.host.querySelectorAll('input[type="radio"]');
    expect(radios()).toHaveLength(3);
    expect(radios()[0]!.getAttribute("name")).toBeTruthy();
    expect(new Set(radios().map(el => el.getAttribute("name"))).size).toBe(1);
    expect(radios().map(el => el.checked)).toEqual([true, false, false]);
    v.hooks.screenEnter(1);
    const second = radios()[1]!;
    expect(second.value).toBe("sleep_reset_protocol");
    second.checked = true;
    (second as typeof second & { onchange(): void }).onchange();
    expect(radios().map(el => el.checked)).toEqual([false, true, false]);
    expect(v.emit).toHaveBeenCalledWith("addon_viewed", expect.objectContaining({ price_cents: 3000 }));
    v.find("[data-l9-skip]").onclick!();
    expect(v.emit).toHaveBeenCalledWith("addon_declined", expect.objectContaining({ price_cents: 2400 }));
  } finally {
    db.close();
  }
});
