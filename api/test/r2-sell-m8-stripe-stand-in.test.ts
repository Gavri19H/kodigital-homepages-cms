import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { stripeJs } from "../test-ui/dyn-l10-mock";

// M8: the repo's Stripe.js stand-in (test-ui/dyn-l10-mock.ts, served for js.stripe.com in the browser suites)
// threw on the Express Checkout Element event "availablepaymentmethodschange", which the checkout listens to
// (l10/client/stripe.ts). So an Apple-Pay-on paywall could not load under the stand-in. Driven here with the
// same Element calls, in the same order, as l10/client/stripe.ts makes them.
type Node = { tag: string; children: Node[]; text: string; dataset: Record<string, string>; append(...nodes: Node[]): void;
  addEventListener(type: string, fn: () => void): void; click(): void; type?: string; className?: string; textContent?: string };
function node(tag: string): Node {
  const listeners: (() => void)[] = [];
  const self: Node = {
    tag, children: [], text: "", dataset: {},
    append(...nodes) { self.children.push(...nodes); },
    addEventListener(_type, fn) { listeners.push(fn); },
    click() { listeners.forEach(fn => fn()); },
  };
  return self;
}
function standIn() {
  const window: Record<string, unknown> = { setTimeout };
  const document = { createElement: node, querySelector: () => null };
  runInContext(stripeJs, createContext(Object.assign(window, { window, document })));
  return (window.Stripe as (pk: string) => { elements(opts: object): { create(kind: string, options?: object): {
    on(name: string, fn: (event: unknown) => void): void; mount(target: Node): void;
  } } })("pk_test_fixture");
}

it("the checkout listens to availablepaymentmethodschange on its wallet element", () => {
  const source = readFileSync(new URL("../src/public/leadgen/dynamic/l10/client/stripe.ts", import.meta.url), "utf8");
  expect(source).toContain('element.on("availablepaymentmethodschange"');
});

it("an Apple-Pay-on wallet element loads under the stand-in and reports Apple Pay available", async () => {
  const elements = standIn().elements({ clientSecret: "pi_test_secret" });
  const wallet = elements.create("expressCheckout", { paymentMethods: { applePay: "auto", googlePay: "never" } });
  const seen: [string, unknown][] = [];
  // l10/client/stripe.ts registers confirm, ready, availablepaymentmethodschange and loaderror, then mounts.
  for (const name of ["confirm", "ready", "availablepaymentmethodschange", "loaderror"]) {
    wallet.on(name, event => seen.push([name, event]));
  }
  const host = node("div");
  wallet.mount(host);
  await vi.waitFor(() => expect(seen.map(([name]) => name)).toEqual(["ready", "availablepaymentmethodschange"]));
  expect(seen[1]![1]).toEqual({ paymentMethods: { applePay: { available: true }, googlePay: { available: false }, paypal: { available: false } } });
  const applePay = host.children[0]!.children[0]!;
  expect(applePay.textContent).toBe("Apple Pay");
  applePay.click();
  expect(seen[2]).toEqual(["confirm", { expressPaymentType: "apple_pay" }]);
});

it("an Apple-Pay-off wallet element reports Apple Pay unavailable, and unknown events still throw", async () => {
  const elements = standIn().elements({});
  const wallet = elements.create("expressCheckout", { paymentMethods: { applePay: "never" } });
  const seen: unknown[] = [];
  wallet.on("availablepaymentmethodschange", event => seen.push(event));
  wallet.mount(node("div"));
  await vi.waitFor(() => expect(seen).toHaveLength(1));
  expect(seen[0]).toMatchObject({ paymentMethods: { applePay: { available: false } } });
  expect(() => wallet.on("shippingaddresschange", () => {})).toThrow("Unexpected Stripe Element event");
});
