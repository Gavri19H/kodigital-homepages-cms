import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { paymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import type { Cell, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const base = "https://account.example.test/app";
const email = "visitor@example.test";
const token = "fixture-access";
const failure = "Registration failed. Please try again.";
const slowText = "  Taking <b>too long</b>. Try again.  ";
const pendingText = "  Payment is <b>pending</b> & you can finish your account.  ";
const flush = () => vi.advanceTimersByTimeAsync(0);
type Settings = Pick<Cell, "wait_s" | "messages">;

// Use the same private Stripe stand-in as dyn-l10-client-stripe without registering that suite again.
const fixture = "dyn-l10-client-stripe.test.ts";
const source = ts.createSourceFile(fixture, readFileSync(new URL(fixture, import.meta.url), "utf8"), ts.ScriptTarget.Latest);
const stub = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "stripeStub");
if (!stub) throw new Error("Missing Stripe stand-in in " + fixture);
const stubJs = ts.transpileModule(stub.getText(source), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const stripeStub: (trace: string[]) => { Stripe: ReturnType<typeof vi.fn>; options: Record<string, unknown> } =
  runInNewContext(stubJs + "\nstripeStub", { vi, queueMicrotask });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function registered(accessToken = token) {
  return Response.json({ success: true, data: { user: { id: "member", email }, accessToken } });
}

function projectedPlan(settings: Settings) {
  const id = crypto.randomUUID();
  const area: ConnectorsArea = {
    v: 1, connectors: [{ id, name: "Accounts", kind: "app_account", app_account: { base_url: base } }],
    plan: [
      { moment: "email_given", cells: [{ key: "signup", connector_id: id, op: "register", event: "", rules: {}, ...settings,
        fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
      }] },
      { moment: "button_tapped", cells: [{ key: "finish", connector_id: id, op: "set_password", event: "", rules: {},
        fields: [{ name: "password", source: { template: "{{v:a}}", spans: { a: { var: "answer:password" } } } }],
      }] },
    ],
  };
  expect(validateConnectorsForSave(area)).toEqual([]);
  return projectConnectorsArea(area)!;
}

type Hooks = {
  boot(engine: object): void;
  screenEnter(index: number, section: object, el: MiniNode): void;
  screenLeave(index: number): void;
  beforeNext(index: number): void;
};

async function visit(settings: Settings | null = {}) {
  vi.resetModules();
  const plan = settings && projectedPlan(settings);
  const address: LeadgenComponentNode = { type: "EmailInputQuestion", question_id: "email", internal_field: "contact" };
  const password: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "password", question_key: "password", internal_field: "code" };
  const sections = [{ section_public_id: "signup", components: [address] }, { section_public_id: "checkout", components: [password] }];
  const document = Object.assign(miniDocument('<html><body><script id="lg-config"></script><section>' +
    renderSectionComponents([address], defaultFunnelDesign) + '</section><section hidden>' +
    renderSectionComponents([password], defaultFunnelDesign) + '<div id="payment"></div></section></body></html>'), { cookie: "", referrer: "" });
  const screens = document.querySelectorAll("section");
  const input = screens[0]!.querySelector("input")!;
  const slot = screens[0]!.querySelector('[data-lg-error-for="contact"]')!;
  const passwordInput = screens[1]!.querySelector("input")!;
  const payment = document.getElementById("payment")!;
  let current = 0;
  let hooks: Hooks;
  const engine = {
    config: { quote_id: "signup-25", funnel_variant_id: "variant", sections, dyn: { quote: plan ? { connectors: plan } : {} } },
    current: () => current, sectionEl: (index: number) => screens[index],
    answers: () => ({ contact: input.value, code: passwordInput.value }),
    goTo(index: number) {
      if (current === index) return;
      const previous = current;
      current = index;
      screens[previous]!.hidden = true;
      hooks.screenLeave(previous);
      screens[index]!.hidden = false;
      hooks.screenEnter(index, sections[index]!, screens[index]!);
    },
  };
  document.getElementById("lg-config")!.textContent = JSON.stringify(engine.config);
  const bus = new EventTarget();
  const ready: Record<string, unknown> = {};
  const emit = vi.fn((name: string, detail: object) => bus.dispatchEvent(new CustomEvent(name, { detail })));
  const runtime = {
    actions: {}, emit, vars: (ref: string) => ready[ref],
    register(_name: string, value: Hooks) { hooks = value; },
    payment: {} as { mountStripe(ctx: object, returned: undefined, services: object): Promise<void> },
  };
  const session = new Map<string, string>();
  const sdk = stripeStub([]);
  const win = Object.assign(bus, {
    __LG_DYN__: runtime, [DYN_READY_GLOBAL]: ready, [GLOBAL_ACCOUNT]: undefined as unknown,
    location: new URL("https://quote.example.test/lg/signup"), Stripe: sdk.Stripe,
    sessionStorage: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => session.set(k, v),
      removeItem: (k: string) => session.delete(k) },
  });
  const register = vi.fn(async (_init: RequestInit) => registered());
  const status = vi.fn(async (_init: RequestInit) => Response.json({ success: true, data: {} }));
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === base + "/auth/register") return register(init);
    if (url === base + "/stripe/subscription/status") return status(init);
    if (url === base + "/users/profile" || url === base + "/auth/forgot-password") return Response.json({ success: true });
    throw new Error("Unexpected fixture request " + url);
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", document);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("fetch", fetch);
  // The source packs install runAccountCell, its Continue hook, and mountStripe on their normal hosts.
  const browser = "../src/public/leadgen/dynamic/";
  await vi.importActual(browser + "l11/client/pack-account");
  await vi.importActual(browser + "l11/client/pack");
  await vi.importActual(browser + "l10/client/pack-stripe");
  hooks!.boot(engine);
  hooks!.screenEnter(0, sections[0]!, screens[0]!);
  const { accountToken, readBoundedJson } = await vi.importActual<Record<"accountToken" | "readBoundedJson", Function>>(browser + "l10/client/common");
  const { feedback, createPayUI } = await vi.importActual<Record<"feedback" | "createPayUI", Function>>(browser + "l10/client/ui");
  const services = { accountToken, readBoundedJson, feedback, createPayUI, openPayPro: () => undefined };
  const fail = vi.fn();
  return {
    win, ready, emit, engine, screens, slot, input, payment, sdk, fail, register, status, fetch, session,
    async enterEmail() { input.value = email; input.fire("change"); await flush(); },
    next() { hooks.beforeNext(0); engine.goTo(1); },
    mount(identity: "email" | "app_account" = "app_account") {
      return runtime.payment.mountStripe({
        el: payment, engine, req: { mode: "buy" }, selection: { quote_id: engine.config.quote_id },
        prepared: { provider: "stripe", identity, mode: "test", appApiBase: base, amountCents: 500, currency: "usd",
          publishableKey: "pk_test_fixture", wallets: { apple_pay: true, google_pay: false } },
        active: () => engine.current() === 1, text: paymentText(), services, fail,
      }, undefined, services);
    },
    async finishAccount() { passwordInput.value = "fixture-password"; emit("button_tapped", {}); await flush(); },
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([
  ["operator limit", { wait_s: 2, messages: { taking_too_long: slowText, signup_failed: "Different failure" } }, 2000, slowText],
  ["longer limit", { wait_s: 20, messages: { taking_too_long: slowText } }, 20_000, slowText],
  ["absent limit and timeout text", { messages: { signup_failed: "Different failure" } }, 15_000, failure],
] satisfies [string, Settings, number, string][])("aborts at the %s and Continue retries the same address", async (_case, settings, ms, copy) => {
  const p = await visit(settings);
  const late = deferred<Response>();
  p.register.mockReturnValueOnce(late.promise);
  await p.enterEmail();
  const signal = p.register.mock.calls[0]![0].signal!;
  p.next();
  const checkout = p.mount();
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(signal.aborted).toBe(false);
  expect(p.engine.current()).toBe(1);
  expect(p.slot.hidden).toBe(true);
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await checkout;
  expect(signal.aborted).toBe(true);
  expect(p.engine.current()).toBe(0);
  expect([p.slot.hidden, p.slot.textContent, p.slot.children.length]).toEqual([false, copy, 0]);
  expect(p.input.getAttribute("aria-invalid")).toBe("true");
  expect(p.win[GLOBAL_ACCOUNT]).toBeUndefined();
  expect(p.status).not.toHaveBeenCalled();
  p.next();
  await flush();
  late.resolve(registered("stale-token"));
  await flush();
  expect(p.register).toHaveBeenCalledTimes(2);
  expect(p.fetch.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(String(init.body))])).toEqual(
    Array(2).fill([base + "/auth/register", "POST", { name: "", email }]));
  expect(p.win[GLOBAL_ACCOUNT]).toMatchObject({ accessToken: token });
  expect(JSON.parse(p.session.get("lg-dyn-acct:signup-25")!)).toMatchObject({ accessToken: token });
});

it("shows a response-body timeout on the signup screen without a checkout or payment failure event", async () => {
  const p = await visit({ wait_s: 1, messages: { taking_too_long: slowText } });
  p.register.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ start() {} })));
  await p.enterEmail();
  await vi.advanceTimersByTimeAsync(1000);
  expect(p.register.mock.calls[0]![0].signal!.aborted).toBe(true);
  expect([p.engine.current(), p.slot.hidden, p.slot.textContent]).toEqual([0, false, slowText]);
  expect(p.emit.mock.calls.map(([name]) => name)).not.toContain("payment_failed");
});

it("accepts a reply just inside a longer limit and clears its deadline", async () => {
  const p = await visit({ wait_s: 18, messages: { taking_too_long: slowText } });
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  await vi.advanceTimersByTimeAsync(17_999);
  reply.resolve(registered());
  await flush();
  await vi.advanceTimersByTimeAsync(1);
  expect(p.register.mock.calls[0]![0].signal!.aborted).toBe(false);
  expect([p.slot.hidden, p.slot.textContent]).toEqual([true, ""]);
  expect(p.ready).toMatchObject({ "ready:app_user_id": "member", "ready:account_email": email, "ready:already_customer": false });
  p.next();
  await p.mount();
  expect(p.payment.querySelector("[data-lg-pay-confirm]")?.hidden).toBe(false);
  expect(p.status).toHaveBeenCalledTimes(1);
});

it.each([
  ["authored", { paypro_pending: pendingText }, { orderId: "order-14" }, pendingText],
  ["default with an order number", undefined, { orderId: "order-14" }, "Your PayPro order is awaiting payment confirmation. Order order-14."],
  ["default without an order number", undefined, {}, "Your PayPro order is awaiting payment confirmation."],
] satisfies [string, Cell["messages"], object, string][])("shows the %s pending message and permits finishing the account", async (_case, messages, order, copy) => {
  const p = await visit(messages ? { messages } : {});
  const signup = deferred<Response>(), status = deferred<Response>();
  p.register.mockReturnValueOnce(signup.promise);
  p.status.mockReturnValueOnce(status.promise);
  await p.enterEmail();
  p.next();
  const checkout = p.mount();
  expect(p.status).not.toHaveBeenCalled();
  signup.resolve(registered());
  await flush();
  expect(p.status).toHaveBeenCalledTimes(1);
  const read = p.status.mock.calls[0]![0];
  expect([read.method, new Headers(read.headers).get("authorization")]).toEqual(["GET", "Bearer " + token]);
  expect(p.payment.querySelector("[data-lg-pay-confirm]")).toMatchObject({ hidden: true, disabled: true });
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  status.resolve(Response.json({ success: true, data: { pendingPayproOrder: order } }));
  await checkout;
  const alert = p.payment.querySelector('[role="alert"]')!;
  expect([alert.hidden, alert.textContent, alert.children.length]).toEqual([false, copy, 0]);
  expect(p.payment.querySelector("[data-lg-pay-confirm]")).toBeNull();
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  await p.finishAccount();
  expect(p.fetch.mock.calls.map(([url]) => url)).toEqual([base + "/auth/register", base + "/stripe/subscription/status", base + "/users/profile"]);
  expect(p.fetch.mock.lastCall![1]).toMatchObject({ method: "PUT", headers: { Authorization: "Bearer " + token } });
  expect(p.emit).toHaveBeenCalledWith("account_made", { email, first_name: "" });
});

it("ignores a late hold after the visitor leaves the checkout", async () => {
  const p = await visit({ messages: { paypro_pending: pendingText } });
  const read = deferred<Response>();
  p.status.mockReturnValueOnce(read.promise);
  await p.enterEmail();
  p.next();
  const checkout = p.mount();
  await flush();
  expect(p.status).toHaveBeenCalledOnce();
  p.engine.goTo(0);
  read.resolve(Response.json({ success: true, data: { pendingPayproOrder: { orderId: "old-order" } } }));
  await checkout;
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  expect(p.payment.textContent).not.toContain(pendingText);
  expect(p.slot.hidden).toBe(true);
});

it.each([
  ["app_account", { signup_failed: "Registration <b>failed</b> & can be retried." }, "Registration <b>failed</b> & can be retried."],
  ["email", undefined, failure],
] satisfies ["app_account" | "email", Cell["messages"], string][])("returns a settled failure to signup before %s checkout mounts", async (identity, messages, copy) => {
  const p = await visit(messages ? { messages } : {});
  p.register.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await p.enterEmail();
  expect(p.win[GLOBAL_ACCOUNT]).toBeUndefined();
  p.next();
  await p.mount(identity);
  expect([p.engine.current(), p.slot.hidden, p.slot.textContent, p.slot.children.length]).toEqual([0, false, copy, 0]);
  expect(p.payment.querySelector(".lg-dyn-pay-form")).toBeNull();
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  expect(p.fetch.mock.calls.map(([url]) => url)).toEqual([base + "/auth/register"]);
  p.next();
  await flush();
  await p.mount(identity);
  expect(p.register).toHaveBeenCalledTimes(2);
  expect(p.payment.querySelector("[data-lg-pay-confirm]")?.hidden).toBe(false);
});

it("silently skips the pending-order read when an in-flight existing-address reply yields no token", async () => {
  const p = await visit();
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  p.next();
  const checkout = p.mount();
  reply.resolve(new Response(null, { status: 409 }));
  await checkout;
  expect(p.status).not.toHaveBeenCalled();
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  // INT-M17 ruling (Walk controller.ts:1512-1517,1619-1633): an existing address never leaves a blank
  // checkout. The visitor goes back to the email screen and the Checkout reports account_missing.
  expect(p.fail).toHaveBeenCalledExactlyOnceWith("account_missing");
  expect(p.engine.current()).toBe(0);
  expect(p.payment.querySelector(".lg-dyn-pay-form")).toBeNull();
  // No authored "already has an account" text in this funnel: the default sentence explains the bounce.
  expect([p.slot.hidden, p.slot.textContent]).toEqual([false, "You already have an account. We sent you a link to set your password."]);
  expect(p.ready["ready:already_customer"]).toBe(true);
});

it("leaves Continue available without an error when the in-flight reply has an empty token", async () => {
  const p = await visit({ messages: { signup_failed: "Sign-up failed." } });
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  p.next();
  const checkout = p.mount();
  reply.resolve(registered(""));
  await checkout;
  expect(p.status).not.toHaveBeenCalled();
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
  expect(p.fail).not.toHaveBeenCalled();
  expect([p.engine.current(), p.slot.hidden, p.slot.textContent]).toEqual([0, true, ""]);
  p.next();
  await flush();
  expect(p.win[GLOBAL_ACCOUNT]).toMatchObject({ accessToken: token });
});

it("shows a genuine in-flight registration failure while checkout waits", async () => {
  const p = await visit({ messages: { signup_failed: "Try creating your account again.", taking_too_long: slowText } });
  const reply = deferred<Response>();
  p.register.mockReturnValueOnce(reply.promise);
  await p.enterEmail();
  p.next();
  const checkout = p.mount();
  reply.resolve(new Response(null, { status: 503 }));
  await checkout;
  expect([p.engine.current(), p.slot.hidden, p.slot.textContent]).toEqual([0, false, "Try creating your account again."]);
  expect(p.fetch.mock.calls.map(([url]) => url)).toEqual([base + "/auth/register"]);
  expect(p.sdk.Stripe).not.toHaveBeenCalled();
});

it("keeps the anonymous status GET and checkout when the funnel has no registration", async () => {
  const p = await visit(null);
  p.next();
  await p.mount();
  await flush();
  expect(p.register).not.toHaveBeenCalled();
  expect(p.status).toHaveBeenCalledTimes(1);
  const read = p.status.mock.calls[0]![0];
  expect([read.method, new Headers(read.headers).get("authorization")]).toEqual(["GET", null]);
  expect(p.payment.querySelector("[data-lg-pay-confirm]")?.hidden).toBe(false);
  expect(p.fail).not.toHaveBeenCalled();
});
