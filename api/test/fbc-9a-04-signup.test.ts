import { randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { ProjectedCell } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const app = "https://account.example.test/app";
const email = "visitor@example.test";
const failedMessage = "Registration failed. Please try again.";
const packUrl = (name: string) => "/lg/runtime/dyn/" + LG_DYN_PACKS[name]!.file;
const flush = () => vi.advanceTimersByTimeAsync(0);
const registerCell: ProjectedCell = { k: "signup", c: "app", op: "register",
  f: [{ n: "email", s: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }] };
const payRequest = { offerId: "test-offer", planId: "test-plan", mode: "buy" };

function registered(token = "fixture-token") {
  return Response.json({ success: true, data: { user: { id: "member", email }, accessToken: token } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

type Hooks = {
  boot(engine: unknown): void;
  screenEnter(index: number, section: unknown, node: MiniNode): void;
  screenLeave(index: number): void;
  beforeNext(index: number): void;
};

function visit({ authoredSlot = false, identity = "app_account", withRegister = true } = {}) {
  const parts: LeadgenComponentNode[] = [
    { type: "FreeTextQuestion", question_id: "notes", internal_field: "notes" },
    { type: "EmailInputQuestion", question_id: "address", question_key: "address", internal_field: "contact_mail" },
  ];
  if (authoredSlot) parts.push({ type: "ValidationError", question_id: "email-alert", internal_field: "contact_mail" });
  const document = miniDocument('<html><head></head><body><section id="email">' +
    renderSectionComponents(parts, defaultFunnelDesign) + '</section><section id="checkout" hidden></section></body></html>');
  Object.assign(document, { referrer: "", cookie: "" });
  const emailScreen = document.getElementById("email")!;
  const checkout = Object.assign(document.getElementById("checkout")!, { isConnected: true });
  const input = emailScreen.querySelector('input[type="email"]')!;
  const slot = emailScreen.querySelector('[data-lg-error-for="contact_mail"]')!;
  for (const node of emailScreen.querySelectorAll("input")) {
    Object.assign(node, { append: (child: MiniNode) => node.appendChild(child) });
  }
  // A free-text answer can contain the same address. Only the email question owns this failure.
  emailScreen.querySelector('input[type="text"]')!.value = email;
  const register = vi.fn(async () => registered());
  const forgot = vi.fn(async () => Response.json({ success: true }));
  const status = vi.fn(async (bearer: string | null) => bearer === "Bearer fixture-token"
    ? Response.json({ success: true, data: {} }) : new Response(null, { status: 401 }));
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    switch (url) {
      case app + "/auth/register": return register();
      case app + "/auth/forgot-password": return forgot();
      case app + "/stripe/subscription/status": return status(new Headers(init.headers).get("authorization"));
      case "/lg/dyn/events": return new Response(null, { status: 202 });
      case "/lg/dyn/pay/prepare": return Response.json({
        provider: "stripe", mode: "test", identity, appApiBase: app, amountCents: 500, currency: "usd",
        productKind: "subscription", wallets: { apple_pay: false, google_pay: false },
        publishableKey: "pk_test_fixture", stripePackUrl: packUrl("l10-stripe"),
      }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
      case "/lg/dyn/pay/stripe/intent": return Response.json({ error: { code: "ACCOUNT_MISSING" } }, { status: 401 });
      default: throw new Error("Unexpected fixture request " + url);
    }
  });
  const sections = [{ section_public_id: "email", components: parts }, { section_public_id: "checkout", components: [] }];
  const screens = [emailScreen, checkout];
  let current = 0;
  const hooks: Record<string, Hooks> = {};
  const engine = {
    config: { quote_id: "signup-fixture", funnel_variant_id: "variant", sections, dyn: { quote: { connectors:
      withRegister ? { app: { base_url: app }, m: { email_given: [registerCell] } } : { m: {} },
    } } },
    answers: () => ({ contact_mail: input.value }), current: () => current, sectionEl: (i: number) => screens[i],
    goTo(i: number) {
      const previous = current;
      current = i;
      screens[previous]!.hidden = true;
      hooks.l11!.screenLeave(previous);
      screens[i]!.hidden = false;
      hooks.l11!.screenEnter(i, sections[i], screens[i]!);
    },
  };
  const fail = vi.fn();
  const bus = new EventTarget();
  const ready: Record<string, unknown> = {};
  const runtime = {
    payment: undefined as { mount(el: MiniNode, req: typeof payRequest, cb: { success(): void; fail(reason: string): void }): void } | undefined,
    actions: {}, vars: (ref: string) => ready[ref],
    register: (name: string, value: Hooks) => { hooks[name] = value; },
    emit: (name: string, detail: unknown) => bus.dispatchEvent(new CustomEvent(name, { detail })),
    async loadPack(url: string) {
      const pack = Object.values(LG_DYN_PACKS).find(p => url === "/lg/runtime/dyn/" + p.file);
      if (!pack) throw new Error("Unknown fixture pack " + url);
      runInContext(pack.js, context);
    },
  };
  const window = {
    __LG_DYN__: runtime, [DYN_READY_GLOBAL]: ready, [GLOBAL_ACCOUNT]: undefined as unknown,
    document, fetch, crypto: { randomUUID }, location: new URL("https://quote.example.test/lg/signup"),
    sessionStorage: storage(), localStorage: storage(), URL, Headers, CustomEvent, AbortController, setTimeout, clearTimeout,
    addEventListener: bus.addEventListener.bind(bus), removeEventListener: bus.removeEventListener.bind(bus),
    dispatchEvent: bus.dispatchEvent.bind(bus),
    Stripe: () => ({
      elements: () => ({ create: () => ({ on() {}, mount() {}, destroy() {} }), submit: async () => ({}) }),
      createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture" } }),
    }),
  };
  const context = createContext(Object.assign(window, { window }));
  for (const name of ["l11-account", "l11", "l10"]) runInContext(LG_DYN_PACKS[name]!.js, context);
  hooks.l11!.boot(engine);
  hooks.l10!.boot(engine);
  hooks.l11!.screenEnter(0, sections[0], emailScreen);
  async function enterEmail() {
    input.value = email;
    input.fire("change");
    await flush();
  }
  async function next() {
    hooks.l11!.beforeNext(0);
    engine.goTo(1);
    runtime.payment!.mount(checkout, payRequest, { success: vi.fn(), fail });
    await flush();
    expect(checkout.querySelector("[data-lg-pay-confirm]")?.hidden).toBe(false);
  }
  async function pay() {
    checkout.querySelector("[data-lg-pay-confirm]")!.click();
    await flush();
  }
  return { enterEmail, next, pay, register, forgot, status, fetch, fail, engine, emailScreen, input, slot, checkout, window, ready };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it.each([false, true])("returns to the rendered email alert and retries on Continue (authored slot %s)", async authoredSlot => {
  const p = visit({ authoredSlot });
  p.register.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await p.enterEmail();
  await p.next();
  await p.pay();
  expect(p.fail).toHaveBeenCalledExactlyOnceWith("account_missing");
  expect(p.engine.current()).toBe(0);
  expect(p.emailScreen.hidden).toBe(false);
  expect(p.slot.getAttribute("role")).toBe("alert");
  expect([p.slot.hidden, p.slot.textContent]).toEqual([false, failedMessage]);
  expect(p.emailScreen.querySelectorAll('[role="alert"]').filter(el => el.textContent === failedMessage)).toEqual([p.slot]);
  expect(p.input.getAttribute("aria-invalid")).toBe("true");
  await p.next();
  expect(p.register).toHaveBeenCalledTimes(2);
  expect(p.window[GLOBAL_ACCOUNT]).toMatchObject({ accessToken: "fixture-token" });
});

it.each([401, 409])("sends the sign-in link on %i and releases registration while the link request is pending", async code => {
  const p = visit();
  p.register.mockResolvedValueOnce(new Response(null, { status: code }));
  p.forgot.mockReturnValueOnce(deferred<Response>().promise);
  await p.enterEmail();
  expect(p.forgot).toHaveBeenCalledOnce();
  expect(p.ready["ready:already_customer"]).toBe(true);
  expect(p.window[GLOBAL_ACCOUNT]).toBeUndefined();
  await p.next();
  await p.pay();
  expect(p.engine.current()).toBe(1);
  expect(p.slot.textContent).toBe("");
});

it("reads the pending PayPro order once with the new token after a slow registration", async () => {
  const p = visit();
  p.status.mockImplementationOnce(async bearer => bearer === "Bearer fixture-token"
    ? Response.json({ success: true, data: { pendingPayproOrder: { orderId: "order-14" } } })
    : new Response(null, { status: 401 }));
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  await p.next();
  await vi.advanceTimersByTimeAsync(14_999);
  expect(p.status).not.toHaveBeenCalled();
  reply.resolve(registered());
  await flush();
  expect(p.status).toHaveBeenCalledExactlyOnceWith("Bearer fixture-token");
  const alert = p.checkout.querySelector('[role="alert"]')!;
  expect([alert.hidden, alert.textContent]).toEqual([false, "Your PayPro order is awaiting payment confirmation. Order order-14."]);
  expect(p.checkout.querySelector("[data-lg-pay-confirm]")).toBeNull();
});

it.each(["request", "response body"])("times out a stalled %s, releases checkout and ignores its late success after retry", async stalled => {
  const p = visit();
  const late = deferred<Response>();
  if (stalled === "request") p.register.mockReturnValueOnce(late.promise);
  else p.register.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(new Uint8Array(await (await late.promise).arrayBuffer()));
      controller.close();
    },
  })));
  await p.enterEmail();
  const signal = p.fetch.mock.calls.find(([url]) => url === app + "/auth/register")![1].signal!;
  await p.next();
  await p.pay();
  await vi.advanceTimersByTimeAsync(14_999);
  expect(signal?.aborted).not.toBe(true);
  expect(p.fail).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(p.window[GLOBAL_ACCOUNT]).toBeUndefined();
  expect(signal?.aborted).toBe(true);
  expect(p.engine.current()).toBe(0);
  expect([p.slot.hidden, p.slot.textContent]).toEqual([false, failedMessage]);
  expect(p.status).not.toHaveBeenCalled();
  await p.next();
  late.resolve(registered("stale-token"));
  await flush();
  expect(p.register).toHaveBeenCalledTimes(2);
  expect(p.window[GLOBAL_ACCOUNT]).toMatchObject({ accessToken: "fixture-token" });
  expect(JSON.parse(p.window.sessionStorage.getItem("lg-dyn-acct:signup-fixture")!)).toMatchObject({ accessToken: "fixture-token" });
});

it("skips the account status read for an email-identity offer during registration", async () => {
  const p = visit({ identity: "email" });
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  await p.next();
  reply.resolve(registered());
  await flush();
  expect(p.status).not.toHaveBeenCalled();
  expect(p.checkout.querySelector("[data-lg-pay-confirm]")?.hidden).toBe(false);
});

it("keeps the existing anonymous checkout behavior without a register cell", async () => {
  const p = visit({ withRegister: false });
  await p.enterEmail();
  await p.next();
  await p.pay();
  expect(p.register).not.toHaveBeenCalled();
  expect(p.status).toHaveBeenCalledExactlyOnceWith(null);
  expect(p.engine.current()).toBe(1);
  expect(p.slot.textContent).toBe("");
});
