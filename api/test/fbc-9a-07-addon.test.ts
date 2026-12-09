import { randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quote = "b9-quote";
const app = "https://app.example.test";
const paths = { special: "/stripe/subscription/special", feature_unlock: "/stripe/payment/feature-unlock" };
const noCard = "We couldn't charge this add-on because no card is saved. No purchase was made. Please continue with the skip button.";
const declined = "Your payment was declined. Please try again.";
const standInReply = { success: false, message: "No saved card." };
const paypro = { paymentMethod: "paypro", succeeded: true, memberId: "member" };
const card = { paymentMethod: "card", succeeded: true, subscriptionId: "sub_primary" };

let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; });

type Options = {
  route?: keyof typeof paths | "cms";
  previous?: Record<string, unknown>;
  clearPreviousDuringCharge?: boolean;
  status?: number;
  texts?: Record<string, string>;
};

// Mount the real payment host and its current checkout and add-on packs in a fresh tab.
// Only prepare and the selected charge endpoint have fetch replies.
async function submit(body: unknown, { route = "special", previous, clearPreviousDuringCharge, status = 402, texts }: Options = {}) {
  const document = miniDocument("<html><head></head><body></body></html>");
  const el = Object.assign(document.createElement("div"), { isConnected: true });
  document.body!.appendChild(el);
  const stored = new Map<string, string>();
  if (previous) stored.set("lg-dyn-pay:" + quote, JSON.stringify({
    attemptId: "primary-attempt", offerId: "primary-offer", planId: "primary-plan", section: 0, ...previous,
  }));
  const sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  };
  const packUrl = (name: string) => "/lg/runtime/dyn/" + packs[name]!.file;
  const chargeUrl = route === "cms" ? "/lg/dyn/pay/stripe/one-tap" : app + paths[route];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method !== "POST") throw new Error("Unexpected method " + init.method);
    if (url === "/lg/dyn/pay/prepare") return Response.json({
      provider: "stripe", identity: "app_account", mode: "test", amountCents: 499, currency: "usd",
      productName: "Extra", productKind: "addon", appPlanId: "extra", appApiBase: app,
      addonRoute: route === "cms" ? undefined : route, addonPackUrl: packUrl("l10-addons"),
    }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
    if (url === chargeUrl) {
      if (clearPreviousDuringCharge) stored.delete("lg-dyn-pay:" + quote);
      return body instanceof Response ? body : Response.json(body, { status });
    }
    throw new Error("Unexpected request " + url);
  });
  const success = vi.fn();
  const fail = vi.fn();
  const emit = vi.fn();
  const request = { mode: "one_tap", offerId: "addon-offer", planId: "extra", texts };
  const engine = { config: { quote_id: quote, sections: [] }, current: () => 1 };
  let boot!: (engineApi: typeof engine) => void;
  const runtime = {
    payment: undefined as { mount(el: MiniNode, req: typeof request, cb: { success: typeof success; fail: typeof fail }): void } | undefined,
    emit, register(_name: string, hooks: { boot: typeof boot }) { boot = hooks.boot; },
    async loadPack(url: string) {
      const pack = Object.values(packs).find(p => url === "/lg/runtime/dyn/" + p.file);
      if (!pack) throw new Error("Unexpected pack " + url);
      runInContext(pack.js, sandbox);
    },
  };
  const events = new EventTarget();
  const window = {
    __LG_DYN__: runtime, __LG_DYN_ACCOUNT__: { userId: "member", accessToken: "fixture-token" },
    document, location: new URL("https://funnel.example.test/lg/b9"), sessionStorage, fetch, crypto: { randomUUID },
    URL, Headers, CustomEvent, addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
  };
  const sandbox = createContext(Object.assign(window, { window }));
  runInContext(packs.l10!.js, sandbox);
  boot(engine);
  runtime.payment!.mount(el, request, { success, fail });
  await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce());
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/lg/dyn/pay/prepare", chargeUrl]);
  expect(success).not.toHaveBeenCalled();
  const alert = el.querySelector('[role="alert"]')!;
  expect(alert.hidden).toBe(false);
  expect(emit).toHaveBeenCalledExactlyOnceWith("payment_failed", expect.objectContaining({
    reason: fail.mock.calls[0]![0], error_message: alert.textContent,
  }));
  return { message: alert.textContent, reason: fail.mock.calls[0]![0], retryHidden: el.querySelector("button")!.hidden };
}

it.each(["special", "feature_unlock"] as const)("shows the skip instruction for the %s stand-in's no-card 402", async route => {
  expect(await submit(standInReply, { route, previous: paypro })).toEqual({ message: noCard, reason: "no_saved_card", retryHidden: true });
});

it("recognizes the stand-in reply without a stored purchase and renders the edited message", async () => {
  expect(await submit(standInReply, { texts: { addon_no_card: "Continue without coaching." } }))
    .toMatchObject({ message: "Continue without coaching.", reason: "no_saved_card" });
});

it("recognizes the vendored app's 402 even after a Stripe purchase", async () => {
  const reply = { success: false, error: { code: "PAYMENT_METHOD_REQUIRED", message: "No payment method available. Please provide a payment method." } };
  expect(await submit(reply, { route: "feature_unlock", previous: card })).toMatchObject({ message: noCard, reason: "no_saved_card" });
});

it("uses the PayPro primary at submission when the 402 supplies no card details", async () => {
  expect(await submit({ success: false }, { previous: paypro, clearPreviousDuringCharge: true }))
    .toMatchObject({ message: noCard, reason: "no_saved_card" });
});

it("uses the completed PayPro primary when the 402 body cannot be parsed", async () => {
  expect(await submit(new Response("Payment required", { status: 402 }), { previous: paypro }))
    .toMatchObject({ message: noCard, reason: "no_saved_card" });
});

it.each([
  ["Stripe primary", card], ["pending PayPro", { ...paypro, succeeded: false }],
  ["PayPro add-on", { ...paypro, mode: "one_tap" }], ["another member", { ...paypro, memberId: "other" }],
] as const)("keeps the existing unclassified 402 result for %s", async (_label, previous) => {
  expect(await submit({ success: false }, { previous })).toMatchObject({ message: declined, reason: "declined" });
});

it.each([
  ["decline code", { error: { code: "declined" } }],
  ["decline code beside no-card text", { ...standInReply, error: { code: "card_declined" } }],
  ["card error type", { error: { type: "card_error", code: "processing_error" } }],
  ["card error code", { error: { code: "card_error" } }],
  ["bank decline code", { ...standInReply, error: { decline_code: "generic_decline" } }],
  ["insufficient funds code", { error: { code: "insufficient_funds" } }],
  ["expired card code", { error: { code: "expired_card" } }],
  ["legacy decline", { success: false, message: "Your card was declined." }],
  ["legacy funds", { success: false, message: "Insufficient funds!" }],
  ["nested legacy expiry", { error: { message: "Your card has expired." } }],
  ["nested decline beside no-card text", { ...standInReply, error: { message: "Your card was declined." } }],
] as const)("gives %s precedence over the previous PayPro purchase", async (_label, reply) => {
  expect(await submit(reply, { previous: paypro })).toEqual({ message: declined, reason: "declined", retryHidden: false });
});

it("preserves a legacy decline in a success-status envelope", async () => {
  expect(await submit({ success: false, message: "Your card was declined." }, { status: 200, previous: card }))
    .toMatchObject({ message: declined, reason: "declined" });
});

it("keeps sign-in failures and the CMS saved-method denial distinct from the app's no-card 402", async () => {
  expect(await submit(standInReply, { status: 401, previous: paypro }))
    .toMatchObject({ message: "Sign in to your account to add this item.", reason: "account_missing" });
  expect(await submit({ error: { code: "ONE_TAP_NOT_ALLOWED" } }, { route: "cms", status: 403, previous: card }))
    .toMatchObject({ message: "This saved payment method is unavailable for this purchase.", reason: "technical" });
});
