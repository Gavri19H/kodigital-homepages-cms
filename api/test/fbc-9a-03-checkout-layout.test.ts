// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { productPrice, type OfferAnswer, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { paymentText, type PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { funnelTabTitle } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const fourWeeks: OfferProduct = {
  id: "lgpi_four", key: "4_week", name: "4-week plan", kind: "subscription", addon: false,
  regular_cents: 2999, interval: { unit: "week", count: 4 },
};
const walk: OfferAnswer = {
  offer: { id: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Walk", provider: "stripe", mode: "test",
    wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: [fourWeeks],
  price_lists: [{ id: "lgpr_walk", key: "walk", name: "Walk sale", kind: "sale", label: "SAVE {%}",
    items: [{ product: fourWeeks.key, price_cents: 1169 }] }],
  applied: { sale: "walk" }, arm: "fixed", ticket: "fixture",
};

// The browser modules have their own DOM-lib typecheck. Run their source against the mini DOM.
const l9 = "../src/public/leadgen/dynamic/l9/client/";
const l10 = "../src/public/leadgen/dynamic/l10/client/";
type Props = ReturnType<typeof projectCheckout>["props"];
type Price = ReturnType<typeof productPrice>;
type Part = "save" | { kind: string; amount: string };
const { buildSummaryLines } = await vi.importActual<{
  buildSummaryLines(answer: OfferAnswer, product: OfferProduct, price: Price, props: Props): [Part, string][];
}>(l9 + "summary");
const { checkoutPart } = await vi.importActual<{
  checkoutPart(parent: MiniNode, part: string | Part, text?: string): MiniNode;
}>(l9 + "style");
const { initOfferPage } = await vi.importActual<{ initOfferPage(id: string): void }>(l9 + "offer");
const { renderPlans } = await vi.importActual<{
  renderPlans(host: MiniNode, props: Props, state: { key: string; answer: OfferAnswer; views: Map<MiniNode, () => void> },
    variant: string, format: (text: string) => string): void;
}>(l9 + "plans");
type Feedback = { showError(message: string, retry?: () => void): void };
const { createPayUI, feedback } = await vi.importActual<{
  createPayUI(el: MiniNode, text: PaymentText): Feedback & { showTotal(message: string): void };
  feedback(el: MiniNode, retryLabel: string): Feedback;
}>(l10 + "ui");

beforeEach(() => {
  vi.stubGlobal("location", new URL("https://walk.example/"));
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected checkout request"); }));
});
afterEach(() => { vi.unstubAllGlobals(); });

function checkout(settings: Partial<CheckoutProps> = {}, answer = walk) {
  const document = Object.assign(miniDocument(""), { title: "" });
  const element = (tag: string) => Object.assign(new MiniNode(tag), { dataset: {} as Record<string, string> });
  document.createElement = element;
  vi.stubGlobal("document", document);
  const props = projectCheckout({ type: "Checkout", question_id: "checkout", props: {
    source: { offer: answer.offer.id }, plans_look: "cards", ...settings,
  } }).props;
  const host = element("div");
  document.root.appendChild(host);
  host.dataset.l9Look = props.plans_look;
  initOfferPage("lgq_walk");
  renderPlans(host, props, { key: answer.offer.id, answer, views: new Map() }, "A", text => text);
  const summary = checkoutPart(host, "summary");
  const price = productPrice(answer, fourWeeks);
  for (const [part, label] of buildSummaryLines(answer, fourWeeks, price, props)) checkoutPart(summary, part, label);
  return { document, host, summary, price, payment: checkoutPart(host, "pay") };
}

it("renders the Walk discount, $11.69 total and enabled saving line in order", () => {
  const { summary } = checkout({ show_save_line: true, only_on_discount: true });
  const [line, discount, total, save] = summary.children;
  expect(line?.querySelector("[data-l9-amount]")?.textContent).toBe("$29.99");
  expect(discount?.hasAttribute("data-l9-discount")).toBe(true);
  expect(discount?.querySelector("[data-l9-amount]")?.textContent).toBe("−$18.30");
  expect(total?.hasAttribute("data-l9-total")).toBe(true);
  expect(total?.textContent).toBe("Total today:$11.69");
  expect(save?.hasAttribute("data-l9-save")).toBe(true);
  expect(save?.textContent).toBe("You save $18.30 (61%)");
});

it("honours the saved switch on sale and the discount-only switch at the regular price", () => {
  expect(checkout({ show_save_line: false }).summary.querySelector("[data-l9-save]")).toBeNull();
  const regular = { ...walk, applied: {} };
  const hidden = checkout({ show_save_line: true, only_on_discount: true }, regular).summary;
  expect(hidden.querySelector("[data-l9-total]")?.textContent).toBe("Total today:$29.99");
  expect(hidden.querySelector("[data-l9-save]")).toBeNull();
  expect(checkout({ show_save_line: true, only_on_discount: false }, regular).summary
    .querySelector("[data-l9-save]")).toBeNull(); // no saving, no save line (X105 (16))
});

it.each([
  [{}, "Most popular"],
  [{ popular_text: "Walkers’ favourite" }, "Walkers’ favourite"],
  [{ popular_text: "Walkers’ favourite", items: { [fourWeeks.key]: { ribbon: "Coach’s pick" } } }, "Coach’s pick"],
] as const)("draws the selected ribbon wording as a card badge alongside the price-list badge (%j)", (settings, label) => {
  const { host } = checkout({ most_popular: fourWeeks.key, ...settings });
  const card = host.querySelector('[role="radio"]')!;
  const popular = card.querySelector("span.lg-badge[data-l9-popular]")!;
  expect(popular.textContent).toBe(label);
  expect(card.children[0]).toBe(popular);
  expect(card.children[1]).toBe(card.querySelector(".l9-row"));
  expect(card.querySelectorAll("[data-l9-badge]").map(node => node.textContent)).toEqual(["SAVE 61%"]);
});

it("retains the popular badge when the offer returns to regular pricing", () => {
  const { host } = checkout({ most_popular: fourWeeks.key }, { ...walk, applied: {} });
  expect(host.querySelector(".lg-badge[data-l9-popular]")?.textContent).toBe("Most popular");
  expect(host.querySelector("[data-l9-badge]")).toBeNull();
});

it.each([
  ["buy", "list", ".l9-list [role=radio]"], ["buy", "tabs", "[role=tabpanel]"], ["one_tap", "cards", ".l9-ribbons"],
] as const)("keeps the existing %s %s ribbon and its separate discount badge", (mode, plans_look, container) => {
  const { host } = checkout({ mode, plans_look, most_popular: fourWeeks.key, popular_text: "Staff pick" });
  const ribbon = host.querySelector(container)!.children.find(child => child.hasAttribute("data-l9-popular"));
  expect(ribbon?.textContent).toBe("Staff pick");
  expect(ribbon?.hasAttribute("data-l9-badge")).toBe(false);
  expect(host.querySelector("[data-l9-badge]")?.textContent).toBe("SAVE 61%");
});

it.each(["before the form mounts", "inside the form"] as const)("separates errors from the total and retries %s", phase => {
  const { host, summary, payment } = checkout();
  const text = paymentText();
  const form = phase === "inside the form" ? createPayUI(payment, text) : undefined;
  form?.showTotal(text("revised_total", { total: "$10.00" }));
  const ui = form ?? feedback(payment, text("retry"));
  const retry = vi.fn();
  ui.showError(text("load_failed"), retry);
  const alert = payment.querySelector('[role="alert"]')!;
  const group = alert.parentNode!;
  const button = payment.querySelector(".lg-dyn-pay-retry")!;
  expect(host.children.indexOf(payment)).toBeGreaterThan(host.children.indexOf(summary));
  expect(summary.querySelector("[data-l9-total]")?.textContent).toBe("Total today:$11.69");
  expect(summary.querySelector('[role="alert"]')).toBeNull();
  expect(alert.textContent).toBe(text("load_failed"));
  expect(alert.closest("[hidden]")).toBeNull();
  expect(button.parentNode).toBe(group);
  expect(group.style.cssText).toMatch(/padding-block-start:\s*var\(--lg-space-/);
  if (phase === "inside the form") {
    const grid = payment.querySelector(".lg-dyn-pay-form")!;
    expect(grid.style.cssText).toContain("grid-template-columns:minmax(0,1fr)");
    expect(grid.style.cssText).toContain("overflow-wrap:anywhere");
    const total = payment.querySelector(".lg-dyn-pay-total")!;
    expect(total.hidden).toBe(false);
    expect(total.textContent).toContain("$10.00");
    expect(total.querySelector('[role="alert"]')).toBeNull();
  } else {
    expect(payment.querySelector(".lg-dyn-pay-form")).toBeNull();
  }
  expect(button.textContent).toBe("Try again");
  expect(button.closest("[hidden]")).toBeNull();
  expect(button.style.cssText).toMatch(/(?:^|;)border:\s*(?:0|none)(?:;|$)/);
  button.click();
  expect(retry).toHaveBeenCalledTimes(1);
  expect(group.hidden).toBe(true);
  expect(alert.textContent).toBe("");
});

// Stripe Elements and the intent response stay in memory.
async function stripeCheckout(wallets: OfferAnswer["offer"]["wallets"], siteName = "Harbour & Pine") {
  const answer = { ...walk, offer: { ...walk.offer, wallets } };
  const { document, payment, price } = checkout({}, answer);
  const resolved = makeResolved();
  resolved.site_branding = { site_name: siteName, logo_url: null, tagline: null, legal_links: [], trust_logos: null };
  document.title = funnelTabTitle(resolved, "walk.example");
  const options = new Map<string, Record<string, unknown>>();
  const mounted = new Map<string, MiniNode>();
  const created: string[] = [];
  const destroyed: string[] = [];
  const walletEvents = new Map<string, (details: object) => void>();
  const submit = vi.fn(async () => ({}));
  const Stripe = () => ({
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture" } }),
    elements: () => ({
      submit,
      create(kind: string, config: Record<string, unknown>) {
        created.push(kind);
        options.set(kind, config);
        return {
          on(event: string, handler: (details: object) => void) {
            if (kind === "expressCheckout") walletEvents.set(event, handler);
          },
          mount(target: MiniNode) { mounted.set(kind, target); },
          // Retain callbacks so the test can deliver events queued before destruction.
          destroy() { destroyed.push(kind); },
        };
      },
    }),
  });
  vi.stubGlobal("window", { Stripe, __LG_DYN__: { emit: vi.fn() } });
  const { mountStripe } = await vi.importActual<{
    mountStripe(ctx: object, returned: undefined, services: object): Promise<void>;
  }>(l10 + "stripe");
  const services = {
    createPayUI, feedback, openPayPro: () => undefined, accountToken: () => undefined,
    newAttemptId: () => "attempt_fixture", labels: () => ({}),
    postJson: async () => ({ attemptId: "attempt_fixture", subscriptionId: "sub_fixture", type: "payment",
      clientSecret: "pi_fixture_secret_fixture", finalize_token: "fixture", amountCents: 2560, currency: "USD" }),
  };
  await mountStripe({
    el: payment, req: { mode: "buy", amountCents: price.cents }, selection: { quote_id: "lgq_walk" },
    prepared: { ...answer.offer, identity: "email", publishableKey: "pk_test_fixture", amountCents: price.cents,
      currency: answer.currency.code, productKind: fourWeeks.kind, productName: fourWeeks.name },
    services, text: paymentText(), active: () => payment.parentNode !== null, section: () => "checkout",
    engine: { current: () => 0, config: { funnel_variant_id: "A" } }, fail: vi.fn(),
  }, undefined, services);
  const card = payment.querySelector(".lg-dyn-pay-card")!;
  const express = payment.querySelector(".lg-dyn-pay-express")!;
  expect(mounted.get("payment")).toBe(card);
  return {
    options, created, destroyed, card, express, submit, pay: payment.querySelector(".lg-dyn-pay-submit")!,
    status: payment.querySelector(".lg-dyn-pay-status")!, unmount: () => payment.parentNode?.removeChild(payment),
    send(event: string, details: object) {
      expect(mounted.get("expressCheckout")).toBe(express);
      const handler = walletEvents.get(event);
      expect(handler, "Express Checkout " + event).toBeTypeOf("function");
      handler!(details);
    },
  };
}

it.each(["Harbour & Pine", "North Hill Studio"])("uses the site's public title %s in Stripe’s Payment Element", async name => {
  const { options } = await stripeCheckout(walk.offer.wallets, name);
  expect(options.get("payment")).toMatchObject({ business: { name } });
});

it("mounts only the card and enables Pay with no wallet hint when every offer wallet is off", async () => {
  const { options, express, card, pay, status } = await stripeCheckout({ apple_pay: false, google_pay: false, paypal: false });
  expect([...options.keys()]).toEqual(["payment"]);
  expect(card.closest("[hidden]")).toBeNull();
  expect(pay.closest("[hidden]")).toBeNull();
  expect(pay.disabled).toBe(false);
  expect(express.hidden).toBe(true);
  expect(status.hidden).toBe(true);
});

it.each([
  ["Apple Pay", "applePay", { apple_pay: true, google_pay: false, paypal: false }],
  ["Google Pay", "googlePay", { apple_pay: false, google_pay: true, paypal: false }],
] as const)("ignores a false-positive PayPal report while the offer permits only %s", async (_name, method, wallets) => {
  const { options, express, status, send } = await stripeCheckout(wallets);
  expect(options.get("expressCheckout")).toMatchObject({ paymentMethods: { [method]: "auto", paypal: "never" } });
  send("ready", { availablePaymentMethods: { paypal: true } });
  expect(express.hidden).toBe(true);
  expect(status.hidden).toBe(false);
  send("availablepaymentmethodschange", { paymentMethods: { [method]: { available: true } } });
  expect(express.hidden).toBe(false);
  expect(status.hidden).toBe(true);
});

it("waits for an explicit Stripe report and shows or clears the hint as PayPal availability changes", async () => {
  const { options, express, status, send } = await stripeCheckout({ apple_pay: false, google_pay: false, paypal: true });
  expect(options.get("expressCheckout")).toMatchObject({ buttonType: { paypal: "buynow" },
    paymentMethods: { applePay: "never", googlePay: "never", paypal: "auto" } });
  send("ready", {});
  expect(express.hidden).toBe(true);
  expect(status.hidden).toBe(true);
  for (const report of [null, {}, { applePay: true, googlePay: true, paypal: false }]) {
    send("ready", { availablePaymentMethods: report });
    expect(express.hidden).toBe(true);
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe(paymentText()("wallet_unavailable"));
    send("ready", { availablePaymentMethods: { paypal: true } });
    expect(express.hidden).toBe(false);
    expect(status.hidden).toBe(true);
  }
  send("availablepaymentmethodschange", { paymentMethods: { applePay: { available: true }, paypal: { available: false } } });
  expect(express.hidden).toBe(true);
  expect(status.hidden).toBe(false);
  send("availablepaymentmethodschange", { paymentMethods: { paypal: { available: true } } });
  expect(express.hidden).toBe(false);
  expect(status.hidden).toBe(true);
  expect(status.textContent).toBe("");
});

it("keeps Pay usable and ignores queued events after Stripe refuses the offer's only wallet", async () => {
  const { created, destroyed, express, card, pay, status, send } = await stripeCheckout({ apple_pay: false, google_pay: false, paypal: true });
  send("ready", { availablePaymentMethods: { paypal: true } });
  expect(express.hidden).toBe(false);
  for (const [event, details] of [
    ["loaderror", {}],
    ["ready", { availablePaymentMethods: null }],
    ["availablepaymentmethodschange", { paymentMethods: { paypal: { available: true } } }],
    ["loaderror", {}],
  ] as const) {
    send(event, details);
    expect(created.filter(kind => kind === "expressCheckout")).toHaveLength(1);
    expect(destroyed).toEqual(["expressCheckout"]);
    expect(express.hidden).toBe(true);
    expect(status.hidden).toBe(true);
    expect(card.closest("[hidden]")).toBeNull();
    expect(pay.closest("[hidden]")).toBeNull();
    expect(pay.disabled).toBe(false);
  }
});

it("ignores a late wallet failure after the checkout unmounts", async () => {
  const { created, destroyed, send, unmount } = await stripeCheckout({ apple_pay: true, google_pay: false, paypal: true });
  unmount();
  send("loaderror", {});
  expect(created.filter(kind => kind === "expressCheckout")).toHaveLength(1);
  expect(destroyed).toEqual([]);
});

it("preserves the wallet while the visitor approves the revised total", async () => {
  const { created, destroyed, pay, submit, send, unmount } =
    await stripeCheckout({ apple_pay: true, google_pay: false, paypal: true });
  send("confirm", {});
  await vi.waitFor(() => {
    expect(pay.textContent).toContain("$25.60");
    expect(pay.disabled).toBe(false);
  });
  expect(destroyed).toEqual(["expressCheckout"]);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  submit.mockImplementationOnce(async () => { await pending; return {}; });
  try {
    send("confirm", {});
    expect(submit).toHaveBeenCalledTimes(2);
    send("loaderror", {});
    expect(created.filter(kind => kind === "expressCheckout")).toHaveLength(2);
    expect(destroyed).toEqual(["expressCheckout"]);
  } finally {
    unmount();
    release();
  }
});
