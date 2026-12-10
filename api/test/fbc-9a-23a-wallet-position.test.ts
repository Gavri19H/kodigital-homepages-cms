// @vitest-environment node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { paymentText, type PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The model as merged before K9a-12 (L9a-23a): absent must stay byte-identical.
const BASE = "b3fcc0a5";
const api = fileURLToPath(new URL("../", import.meta.url));
let before: typeof model;
beforeAll(async () => {
  const result = await build({
    stdin: { resolveDir: api + "src/public/leadgen/dynamic/l9", sourcefile: "model.ts", loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/src/public/leadgen/dynamic/l9/model.ts"], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const module = { exports: {} as typeof model };
  runInNewContext(result.outputFiles[0]!.text, { module, exports: module.exports, URL, Intl });
  before = module.exports;
});
beforeEach(() => {
  vi.stubGlobal("location", new URL("https://walk.example/"));
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected checkout request"); }));
});
afterEach(() => vi.unstubAllGlobals());

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const node = (props: Record<string, unknown>) => ({ type: "Checkout", props: { source: { offer }, ...props } });
type Look = NonNullable<ReturnType<typeof model.projectCheckout>["props"]["pay_look"]>;
const lookFor = (wallet_buttons?: string) =>
  model.projectCheckout(node(wallet_buttons ? { pay_look: { wallet_buttons } } : {})).props.pay_look;

it("stores the wallet position at the registered key K9a-12 and keeps old records byte-identical", () => {
  const key = KEYS_9A.find(entry => entry.id === "K9a-12")!;
  expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.wallet_buttons", drawnStart: "Above the card" });
  for (const value of ["above_card", "below_card"]) {
    const stored = node({ pay_look: { wallet_buttons: value } });
    expect(model.validateCheckout(stored)).toEqual([]);
    expect(model.projectCheckout(stored)).toHaveProperty(key.path, value);
  }
  const bad = node({ pay_look: { wallet_buttons: "beside", card_fields: "boxed" } });
  expect(model.validateCheckout(bad)).toEqual([{ path: "props.pay_look.wallet_buttons", code: "invalid_checkout_setting",
    message: "Choose Above the card or Below the card for the wallet buttons." }]);
  expect(model.projectCheckout(bad).props.pay_look).toStrictEqual({ card_fields: "boxed" });
  for (const props of [{}, { pay_look: { secure_line: "Secure" } }, { pay_look: { card_brand_logos: true }, mode: "one_tap" }]) {
    const stored = node(props);
    expect(JSON.stringify(model.validateCheckout(stored))).toBe(JSON.stringify(before.validateCheckout(stored)));
    expect(JSON.stringify(model.projectCheckout(stored))).toBe(JSON.stringify(before.projectCheckout(stored)));
    expect(model.renderCheckoutSkeleton(stored)).toBe(before.renderCheckoutSkeleton(stored));
  }
});

// The real Stripe pack on the stand-in Stripe (as fbc-9a-03 and dyn-l10-client-stripe drive it). The form
// builder is wired the way pack-form.ts:108-114 wires it: the request's look, then the choice layout.
const l10 = "../src/public/leadgen/dynamic/l10/client/";
type PayUI = { express: MiniNode; payment: MiniNode; pay: MiniNode };
const { createPayUI, feedback } = await vi.importActual<{
  createPayUI(el: MiniNode, text: PaymentText, look?: Look): PayUI; feedback(el: MiniNode, retry: string): object;
}>(l10 + "ui");
const { methodChoice } = await vi.importActual<{ methodChoice(ui: PayUI, text: PaymentText): PayUI }>(l10 + "choice");

async function stripeCheckout(look: Look | undefined, choice: boolean) {
  const document = Object.assign(miniDocument(""), { title: "Walk" });
  document.createElement = tag => Object.assign(new MiniNode(tag), { dataset: {} as Record<string, string> });
  vi.stubGlobal("document", document);
  const payment = document.root.appendChild(document.createElement("div"));
  const calls: unknown[][] = [];
  const events = new Map<string, (details: object) => void>();
  const Stripe = (key: string) => {
    calls.push(["Stripe", key]);
    return {
      createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture" } }),
      elements: (settings: object) => {
        calls.push(["elements", settings]);
        return {
          submit: async () => ({}),
          create(kind: string, config: object) {
            calls.push(["create", kind, config]);
            return {
              on(event: string, handler: (details: object) => void) { if (kind === "expressCheckout") events.set(event, handler); },
              mount(target: MiniNode) { calls.push(["mount", kind, target.className]); },
              destroy() { calls.push(["destroy", kind]); },
            };
          },
        };
      },
    };
  };
  vi.stubGlobal("window", { Stripe, __LG_DYN__: { emit: (...args: unknown[]) => calls.push(["emit", ...args]) } });
  const { mountStripe } = await vi.importActual<{ mountStripe(ctx: object, returned: undefined, services: object): Promise<void> }>(l10 + "stripe");
  const text = paymentText();
  const services = {
    createPayUI: (el: MiniNode, labels: PaymentText) => {
      const ui = createPayUI(el, labels, look);
      return choice ? methodChoice(ui, labels) : ui;
    },
    feedback, openPayPro: () => undefined, accountToken: () => undefined, newAttemptId: () => "attempt_fixture", labels: () => ({}),
    postJson: async () => { throw new Error("No payment in this test"); },
  };
  await mountStripe({
    el: payment, req: { mode: "buy", amountCents: 1699, look }, selection: { quote_id: "lgq_walk" },
    prepared: { id: offer, name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true, paypal: true },
      identity: "email", publishableKey: "pk_test_fixture", amountCents: 1699, currency: "USD", productKind: "subscription", productName: "Plan" },
    services, text, active: () => payment.parentNode !== null, section: () => "checkout",
    engine: { current: () => 0, config: { funnel_variant_id: "A" } }, fail: vi.fn(),
  }, undefined, services);
  const form = payment.querySelector(".lg-dyn-pay-form")!;
  const order = () => form.children.map(child => child.className === "lg-dyn-pay-method"
    ? "row:" + child.querySelector("input")!.value : child.className.replace("lg-dyn-pay-", ""));
  return {
    calls, order, express: form.querySelector(".lg-dyn-pay-express")!,
    send: (event: string, details: object) => events.get(event)!(details),
  };
}

const TODAY = ["express", "card", "total", "status", "submit", "feedback"];
const CHOICE_TODAY = ["row:wallet", "express", "row:card", "card", "total", "status", "submit", "feedback"];

it.each([
  [undefined, false, TODAY],
  ["above_card", false, TODAY],
  ["below_card", false, ["card", "express", "total", "status", "submit", "feedback"]],
  [undefined, true, CHOICE_TODAY],
  ["above_card", true, CHOICE_TODAY],
  ["below_card", true, ["row:card", "card", "row:wallet", "express", "total", "status", "submit", "feedback"]],
] as const)("places the wallets %s the card (choice layout: %s)", async (position, choice, expected) => {
  const page = await stripeCheckout(lookFor(position), choice);
  expect(page.order()).toEqual(expected);
});

it.each([false, true])("mounts the same wallets and card with the same hide rules in both positions (choice layout: %s)", async choice => {
  const runs = [];
  for (const position of [undefined, "above_card", "below_card"]) {
    const page = await stripeCheckout(lookFor(position), choice);
    const hidden = [page.express.hidden];
    page.send("ready", { availablePaymentMethods: { applePay: true, paypal: true } });
    hidden.push(page.express.hidden);
    page.send("availablepaymentmethodschange", { paymentMethods: { applePay: { available: false }, googlePay: { available: false }, paypal: { available: false } } });
    hidden.push(page.express.hidden);
    // The look travels on the request only; strip it so the recorded Stripe calls compare across positions.
    runs.push({ hidden, calls: JSON.parse(JSON.stringify(page.calls)) });
  }
  expect(runs[1]).toEqual(runs[0]);
  expect(runs[2]).toEqual(runs[0]);
  expect(runs[0]!.calls.filter((call: unknown[]) => call[0] === "mount").map((call: unknown[]) => call[1])).toContain("expressCheckout");
});
