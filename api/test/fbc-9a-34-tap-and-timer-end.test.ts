import { withPriceReads, CheckoutElement, CheckoutObserver, publishCharge } from "./helpers/checkout-page";
import { miniWindow } from "./helpers/mini-dom";
import { setImmediate as settle } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { DynamicComponentNode, LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { LgDynRuntime, PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { formattedAmount } from "../src/public/leadgen/dynamic/l10/client/money";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { MiniNode, miniDocument, type MiniEvent } from "./helpers/mini-dom";

const offerId = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
// The compiled l1-calc pack dispatches EVENT_TIMER_END from l1/client/timers.ts.
const timerEndEvent = "lg-dyn-timer-end";
const timer = { id: "t1", start: "paywall", seconds: 2 };
const timed = { timed_list: { list: "timed", timer: timer.id } };
const vars = { vars: { spans: { sale: { var: "timer:" + timer.id, format: "mmss" } } } };
const tapAction = { plan_cards_look: { tap_action: "picks_opens_checkout" } };
const answer: OfferAnswer = {
  offer: { id: offerId, name: "Walking plans", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, arm: "fixed", applied: {}, ticket: "test-ticket",
  products: [
    { id: "p_week", key: "week", name: "Weekly", addon: false, kind: "subscription", regular_cents: 2400, interval: { unit: "week", count: 1 } },
    { id: "p_month", key: "month", name: "Monthly", addon: false, kind: "subscription", regular_cents: 4000, interval: { unit: "month", count: 1 } },
    { id: "p_guide", key: "guide", name: "Walking guide", addon: true, kind: "one_time", regular_cents: 800, interval: { unit: "once", count: 1 } },
  ],
  price_lists: [
    { id: "l_timed", key: "timed", name: "Timer discount", label: "{list}", kind: "extra",
      items: [{ product: "week", price_cents: 1800 }, { product: "month", price_cents: 3000 }, { product: "guide", price_cents: 500 }] },
    { id: "l_claimed", key: "claimed", name: "Claimed discount", label: "{list}", kind: "extra",
      items: [{ product: "week", price_cents: 1500 }, { product: "month", price_cents: 2800 }] },
  ],
};

let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  built = await buildDynamicRuntime();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => { vi.useFakeTimers({ now: 10_000, toFake: ["Date", "setInterval", "clearInterval"] }); });
afterEach(() => { vi.useRealTimers(); });

function checkout(id: string, shows: string[], props: Record<string, unknown> = {}): DynamicComponentNode {
  return { type: "Checkout", question_id: id, props: {
    source: { offer: offerId }, plans_look: "cards", price_shown: "total", picked_first: "week",
    show: { plans: false, summary: false, payment: false, guarantee: false, ...Object.fromEntries(shows.map(part => [part, true])) },
    ...props,
  } };
}

const proceed: LeadgenComponentNode = { type: "ContinueButton", question_id: "proceed", props: { label: "Continue" } };
const required: LeadgenComponentNode = {
  type: "FreeTextQuestion", question_id: "name", internal_field: "name", required: true, props: { label: "Name" },
};

class VisitElement extends CheckoutElement {
  onclick?: (event: MiniEvent) => void;
  onkeydown?: (event: MiniEvent) => void;
  clears?: number;

  get dataset() {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    return new Proxy<Record<string, string>>({}, {
      get: (_, key: string) => this.getAttribute(attr(key)) ?? undefined,
      set: (_, key: string, value: string) => { this.setAttribute(attr(key), value); return true; },
      deleteProperty: (_, key: string) => { this.removeAttribute(attr(key)); return true; },
    });
  }
  get type() { return this.getAttribute("type") ?? (this.tagName === "TEXTAREA" ? "textarea" : "text"); }
  set type(value: string) { this.setAttribute("type", value); }
  get previousElementSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) - 1] ?? null; }
  get nextElementSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] ?? null; }
  get isConnected() { return !!this.closest("html"); }
  override contains(child: MiniNode): boolean { return child === this || this.all().includes(child); }
  override get textContent() { return super.textContent; }
  override set textContent(value: string) {
    if (value === "" && this.hasAttribute("data-l9-checkout")) this.clears = (this.clears ?? 0) + 1;
    super.textContent = value;
  }
  override insertBefore(child: MiniNode, before: MiniNode | null) {
    child.parentNode?.removeChild(child);
    const index = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(index, 0, child);
    child.parentNode = this;
    return child;
  }
  replaceChild(child: MiniNode, previous: MiniNode) {
    this.insertBefore(child, previous);
    return this.removeChild(previous);
  }
  constructor(tag: string) {
    super(tag);
    this.addEventListener("click", event => this.onclick?.(event));
    this.addEventListener("keydown", event => this.onkeydown?.(event));
  }
}

function storage() {
  const data = new Map<string, string>();
  return { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key) };
}

type PaymentRequest = Parameters<PaymentHost["mount"]>[1] & { amountCents: number; currency: string };
type Engine = { getState(): { section_index: number; back_stack: number[] } };

async function visit(parts: (DynamicComponentNode | LeadgenComponentNode)[][], pages = parts.map((_, i) => i), clock = false, offer = answer) {
  const slots = parts.map((_, i) => ({ public_id: i === 0 ? timer.start : "screen_" + i, content_version: 1 }));
  const resolved = makeResolved(slots);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  parts.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button", headline_text: "",
  }));
  if (clock) resolved.dyn = { quote: { variables: { timers: [timer] } } };
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const html = renderVariantSectionsHtml(resolved.sections, design, null);
  const document = miniDocument('<html lang="en"><head></head><body><main id="lg-funnel-root">' + html +
    '</main><script type="application/json" id="lg-config">' + JSON.stringify(config).replace(/</g, "\\u003c") + '</script></body></html>');
  document.readyState = "loading";
  for (const el of document.root.all()) Object.setPrototypeOf(el, VisitElement.prototype);
  document.createElement = tag => new VisitElement(tag);
  const warnings = vi.fn();
  const fetch = vi.fn(async (url: string) => {
    if (url === "/lg/dyn/l8/offer") return Response.json(offer);
    throw new Error("Unexpected checkout fixture request " + url);
  });
  onTestFinished(() => {
    expect(warnings.mock.calls).toEqual([]);
    expect(fetch.mock.calls).toEqual([["/lg/dyn/l8/offer", expect.any(Object)]]);
  });
  const momentNames = ["paywall_seen", "checkout_opened", "plan_picked", "purchase", "addon_accepted", "addon_declined"];
  const events = new EventTarget();
  const moments = vi.fn<(name: string, facts: Record<string, unknown>) => void>();
  for (const name of momentNames) events.addEventListener(name, event => moments(name, (event as CustomEvent).detail));
  const timerEvents: Array<[string, string]> = [];
  for (const name of [EVENT_DYN_VARS, timerEndEvent]) events.addEventListener(name, raw => {
    const { id, ids } = (raw as CustomEvent<{ id?: string; ids?: string[] }>).detail;
    for (const ref of ids ?? (id ? [id] : [])) if (ref === "timer:" + timer.id) timerEvents.push([name, ref]);
  });
  const sandbox = createContext({ MutationObserver: CheckoutObserver, ...miniWindow(),
    document, fetch: withPriceReads(fetch, offer), Date, setInterval, clearInterval, setTimeout: vi.fn(), clearTimeout: vi.fn(), requestAnimationFrame: () => 0,
    URL, URLSearchParams, CustomEvent, crypto, CSS: { escape: String }, Node: { TEXT_NODE: 3 }, navigator: { language: "en" },
    location: new URL("https://fixture.invalid/lg/walk"), localStorage: storage(), sessionStorage: storage(),
    Element: VisitElement, HTMLElement: VisitElement, HTMLInputElement: VisitElement,
    getComputedStyle: () => ({ getPropertyValue: () => "" }), console: { warn: warnings },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "fixture_attempt", ctx: {},
      page_plan: slots.map((slot, i) => ({ section_public_id: slot.public_id, page_id: "page_" + pages[i], slot_id: i,
        assignment_reason: "fixed" })),
    }) },
  });
  sandbox.window = sandbox;
  const runtime: LgDynRuntime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  const packs = [...(clock ? ["l1", "l1-calc"] : []), "l9-payment", "l9-guards", "l9", "l9-onetap"];
  for (const pack of packs) runInContext(built.packs[pack]!.js, sandbox);
  const beforeNext = vi.fn<(index: number) => void>();
  runtime.register("observe-continue", { beforeNext });
  const mounts: { request: PaymentRequest; form: MiniNode; callbacks: Parameters<PaymentHost["mount"]>[2] }[] = [];
  runtime.payment = { mount(el, req, callbacks) {
    const request = req as PaymentRequest;
    const form = document.createElement("form");
    (el as unknown as VisitElement).appendChild(form);
    const pay = form.appendChild(document.createElement("button"));
    pay.className = "lg-dyn-pay-submit";
    pay.textContent = "Pay " + formattedAmount(request.amountCents, request.currency);
    publishCharge(pay, request);
    mounts.push({ request, form, callbacks });
  } };
  document.root.fire("DOMContentLoaded");
  await settle();
  const root = document.getElementById("lg-funnel-root")!;
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  const find = (selector: string) => root.querySelector(selector) as VisitElement;
  const host = (id: string) => find(`[data-lg-dyn-id="${id}"]`);
  const card = (plan: string, id = "plans") => host(id).querySelector(`button[data-l9-plan="${plan}"]`)!;
  const state = () => (sandbox.__LG_ENGINE__ as Engine).getState();
  const picks = () => moments.mock.calls.filter(([name]) => name === "plan_picked").map(([, facts]) => facts.plan_key);
  const visibleText = () => {
    const css = ["[hidden]{display:none}", ...document.querySelectorAll("head style").map(el => el.textContent)].join("\n");
    return visiblePage(css, root.innerHTML).visible.map(({ el }) => el.text).join(" ");
  };
  return { root, runtime, find, host, card, state, picks, visibleText, moments, beforeNext, mounts, timerEvents };
}

// Mini DOM supplies the event path. The browser's default action on a native
// button supplies the click if Enter or Space was not canceled by the pack.
function activate(card: MiniNode, key: "pointer" | "Enter" | " ") {
  expect(card.tagName).toBe("BUTTON");
  if (key === "pointer") { card.click(); return; }
  const down = card.fire("keydown", { key });
  if (key === "Enter" && !down.defaultPrevented) card.click();
  const up = card.fire("keyup", { key });
  if (key === " " && !down.defaultPrevented && !up.defaultPrevented) card.click();
}

it("validates and projects the two stored tap actions while preserving omission and neighboring settings", () => {
  expect(projectCheckout(checkout("plans", ["plans"])).props).not.toHaveProperty("plan_cards_look");
  for (const tap_action of ["picks", "picks_opens_checkout"]) {
    const look = Object.freeze({ tap_action, size: "compact", line_under_button: "Renews at {renews_at}" });
    const node = checkout("plans", ["plans"], { plan_cards_look: look });
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node).props.plan_cards_look).toEqual(look);
  }
  for (const tap_action of [null, 1, "opens_checkout"]) {
    const node = checkout("plans", ["plans"], { plan_cards_look: { tap_action, size: "compact" } });
    expect(validateCheckout(node)).toEqual([expect.objectContaining({ path: "props.plan_cards_look.tap_action" })]);
    expect(projectCheckout(node).props.plan_cards_look).toEqual({ size: "compact" });
  }
});

it("preserves the DOM and moments when the action is omitted or explicitly Picks it", async () => {
  const omitted = await visit([[checkout("plans", ["plans"]), proceed], [checkout("payment", ["payment"])]]);
  const picks = await visit([[checkout("plans", ["plans"], { plan_cards_look: { tap_action: "picks" } }), proceed], [checkout("payment", ["payment"])]]);
  expect(picks.root.innerHTML).toBe(omitted.root.innerHTML);
  for (const page of [omitted, picks]) {
    expect(page.picks()).toEqual([]);
    page.card("month").click();
    expect(page.state().section_index).toBe(0);
    expect(page.card("month").getAttribute("aria-checked")).toBe("true");
    expect(page.picks()).toEqual(["month"]);
    expect(page.beforeNext).not.toHaveBeenCalled();
  }
  expect(picks.root.innerHTML).toBe(omitted.root.innerHTML);
  expect(picks.moments.mock.calls).toEqual(omitted.moments.mock.calls);
});

it.each([["pointer", "week"], ["Enter", "month"], [" ", "week"]] as const)(
  "opens the next payment screen once on %s activation of %s", async (key, plan) => {
    const page = await visit([[checkout("plans", ["plans"], tapAction), proceed], [checkout("payment", ["payment"])], []]);
    expect(page.picks()).toEqual([]);
    expect(page.mounts).toHaveLength(0);
    activate(page.card(plan), key);
    expect(page.state()).toMatchObject({ section_index: 1, back_stack: [0] });
    expect(page.beforeNext.mock.calls).toEqual([[0]]);
    expect(page.picks()).toEqual([plan]);
    expect(page.mounts).toHaveLength(1);
    expect(page.mounts[0]!.request.planId).toBe("p_" + plan);
  },
);

it("prepares a new form at the same price after Back and an email correction", async () => {
  const email: LeadgenComponentNode = { type: "EmailInputQuestion", question_id: "email", internal_field: "email", props: { label: "Email" } };
  const back: LeadgenComponentNode = { type: "BackButton", question_id: "back", props: { label: "Back" } };
  const page = await visit([[email, proceed], [back, checkout("payment", ["payment"])]]);
  const input = page.find('[data-lg-field="email"]');
  function proceedWith(value: string) {
    input.value = value;
    input.fire("input");
    page.find('[data-question-id="proceed"]').click();
    expect(page.state().section_index).toBe(1);
  }
  proceedWith("typo@example.com");
  page.find("[data-lg-back]").click();
  expect(page.state().section_index).toBe(0);
  proceedWith("correct@example.com");
  expect(page.mounts.map(m => m.request.amountCents)).toEqual([2400, 2400]);
  expect(page.host("payment").querySelector("form")).toBe(page.mounts[1]!.form);
});

it("prepares both prices before a rule reveals the plans and retains the form", async () => {
  const plans = checkout("plans", ["plans"], { plan_cards_look: { line_under_button: "Renews at {renews_at}" } });
  const ruled = { ...plans, conditional: { when: "name", op: "eq", value: "Ada" } };
  const week = { ...answer.products[0]!, trial_days: 7, first_cents: 0, renews_into: "month" };
  const page = await visit([[required, ruled, checkout("payment", ["payment"])]], [0], false,
    { ...answer, products: [week, answer.products[1]!] });
  const names = () => (page.mounts.at(-1)!.request as PaymentRequest & { names(): string[] }).names();
  expect(page.host("plans").hidden).toBe(true);
  expect(names()).toEqual(["regular", "renewal"]);
  const original = page.mounts[0]!.form;
  const input = page.find('[data-lg-field="name"]');
  input.value = "Ada";
  input.fire("input");
  await settle();
  expect(page.host("plans").hidden).toBe(false);
  expect(page.mounts).toHaveLength(1);
  expect(page.mounts[0]!.form).toBe(original);
  expect(names()).toEqual(["regular", "renewal"]);
});

it("keeps arrow selection on the page and validates every visible sibling before advancing", async () => {
  const hidden = { ...checkout("ruled_payment", ["payment"]), conditional: { when: "name", op: "eq", value: "hidden" } };
  const page = await visit([[checkout("plans", ["plans"], tapAction), hidden], [required, proceed], [checkout("payment", ["payment"])]], [0, 0, 1]);
  expect(page.host("ruled_payment").hidden).toBe(true);
  expect(page.card("week").fire("keydown", { key: "ArrowRight" }).defaultPrevented).toBe(true);
  expect(page.card("month").getAttribute("aria-checked")).toBe("true");
  expect(page.state().section_index).toBe(0);
  expect(page.beforeNext).not.toHaveBeenCalled();
  expect(page.picks()).toEqual([]);
  page.card("month").click();
  expect(page.find('[data-lg-error-for="name"]').textContent).toBe("This field is required.");
  expect(page.state().section_index).toBe(0);
  expect(page.picks()).toEqual([]);
  const input = page.find('[data-lg-field="name"]');
  input.value = "Ada";
  input.fire("input");
  page.card("week").click();
  expect(page.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(page.beforeNext.mock.calls).toEqual([[0]]);
  expect(page.picks()).toEqual(["week"]);
  expect(page.mounts.map(({ request }) => request.planId)).toEqual(["p_week"]);
});

it("carries the tapped sibling's plan through Continue when another picker shares the screen", async () => {
  const weekly = checkout("weekly", ["plans"], { products: ["week"] });
  const monthly = checkout("monthly", ["plans"], { ...tapAction, products: ["month"] });
  const page = await visit([[weekly], [monthly, proceed], [checkout("payment", ["payment"])]], [0, 0, 1]);
  expect(page.picks()).toEqual([]);
  page.card("month", "monthly").click();
  expect(page.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(page.beforeNext.mock.calls).toEqual([[0]]);
  expect(page.picks()).toEqual(["month"]);
  expect(page.mounts.map(({ request }) => request.planId)).toEqual(["p_month"]);
});

it("restores ordinary Continue attribution after a rejected plan tap", async () => {
  const weekly = checkout("weekly", ["plans"], { products: ["week"] });
  const monthly = checkout("monthly", ["plans"], { ...tapAction, products: ["month"] });
  const page = await visit([[weekly], [monthly, required, proceed], [checkout("payment", ["payment"])]], [0, 0, 1]);
  page.card("month", "monthly").click();
  expect(page.state().section_index).toBe(0);
  expect(page.picks()).toEqual([]);
  const input = page.find('[data-lg-field="name"]');
  input.value = "Ada";
  input.fire("input");
  page.find('[data-question-id="proceed"]').click();
  expect(page.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(page.beforeNext.mock.calls).toEqual([[0]]);
  expect(page.picks()).toEqual(["week", "month"]);
});

it.each([false, true])("focuses and scrolls to the current payment form (separate section = %s)", async sibling => {
  const plans = checkout("plans", sibling ? ["plans"] : ["plans", "payment"], tapAction);
  const page = await (sibling
    ? visit([[plans], [checkout("payment", ["payment"])], []], [0, 0, 1])
    : visit([[plans], []]));
  page.card("month").click();
  const slot = page.host(sibling ? "payment" : "plans").querySelector("[data-l9-pay]")!;
  expect([slot, ...slot.all()].some(node => node.focused)).toBe(true);
  expect([slot, ...slot.all()].some(node => node.scrolled)).toBe(true);
  expect(page.state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(page.beforeNext).not.toHaveBeenCalled();
  expect(page.picks()).toEqual(["month"]);
  const mount = page.mounts.at(-1)!;
  expect(mount.request.planId).toBe("p_month");
  mount.form.fire("submit");
  expect(page.picks()).toEqual(["month"]);
});

it("focuses the dialog's Checkout form when an underlying form is also mounted", async () => {
  const page = await visit([[
    checkout("underlying_payment", ["payment"]), checkout("plans", ["plans"], tapAction), checkout("dialog_payment", ["payment"]),
  ], []]);
  const picker = page.host("plans");
  // L7's dialog wraps its Checkout sections. Keep both payment slots mounted
  // so choosing the first visible slot on the page would focus the wrong one.
  const dialog = picker.parentNode!.appendChild(new VisitElement("div"));
  dialog.setAttribute("role", "dialog");
  dialog.appendChild(picker);
  dialog.appendChild(page.host("dialog_payment"));
  page.card("month").click();
  const slot = page.host("dialog_payment").querySelector("[data-l9-pay]")!;
  expect([slot, ...slot.all()].some(node => node.focused)).toBe(true);
  expect([slot, ...slot.all()].some(node => node.scrolled)).toBe(true);
  expect(page.host("underlying_payment").all().some(node => node.focused || node.scrolled)).toBe(false);
  expect(page.state().section_index).toBe(0);
  expect(page.picks()).toEqual(["month"]);
  expect(page.beforeNext).not.toHaveBeenCalled();
});

it("focuses the payment form for the tapped plan when two forms share the screen", async () => {
  const page = await visit([[
    checkout("plans", ["plans"], tapAction),
    checkout("weekly", ["payment"], { products: ["week"] }),
    checkout("monthly", ["payment"], { products: ["month"] }),
  ], []]);
  expect(page.host("weekly").querySelector("form")).toBeTruthy();
  expect(page.host("monthly").querySelector("form")).toBeTruthy();
  page.card("month").click();
  const slot = page.host("monthly").querySelector("[data-l9-pay]")!;
  expect([slot, ...slot.all()].some(node => node.focused)).toBe(true);
  expect([slot, ...slot.all()].some(node => node.scrolled)).toBe(true);
  expect(page.host("weekly").all().some(node => node.focused || node.scrolled)).toBe(false);
  expect(page.state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(page.picks()).toEqual(["month"]);
  expect(page.beforeNext).not.toHaveBeenCalled();
});

it("ignores activations and arrow selection during a submitted payment, even when that form is hidden", async () => {
  const page = await visit([[checkout("plans", ["plans"], tapAction)], [checkout("payment", ["payment"])], []], [0, 0, 1]);
  const mount = page.mounts.at(-1)!;
  mount.form.fire("submit");
  page.card("week").fire("keydown", { key: "ArrowRight" });
  page.card("month").click();
  expect(page.card("week").getAttribute("aria-checked")).toBe("true");
  expect(page.host("payment").all().some(node => node.focused || node.scrolled)).toBe(false);
  page.host("payment").hidden = true;
  page.card("month").click();
  expect(page.card("week").getAttribute("aria-checked")).toBe("true");
  expect(page.state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(page.beforeNext).not.toHaveBeenCalled();
  expect(page.picks()).toEqual([]);
  expect(page.mounts).toEqual([mount]);
});

it.each([false, true])("clears timer-derived lines and redraws each current view once (claimed discount = %s)", async claimed => {
  const plans = checkout("plans", ["plans"], { ...timed, dyn: vars,
    items: { week: { note: "Offer ends in {{v:sale}}" }, month: { note: "Office opens at 00:00" } },
  });
  const reminder = checkout("reminder", ["plans"], { dyn: vars,
    plan_cards_look: { line_under_button: "Discount reserved for {{v:sale}}" },
  });
  const reserved: LeadgenComponentNode = { type: "TextBlock", question_id: "reserved",
    props: { role: "heading", text: "Complete your order in {{v:sale}}", dyn: vars } };
  const summary = checkout("summary", ["summary"], { ...timed, dyn: vars,
    texts: { discount_line: "{list} available for {{v:sale}} −{amount}", total: "Total today, locked for {{v:sale}}" },
  });
  const payment = checkout("payment", ["payment"], { ...timed, dyn: vars, pay_look: { secure_line: "Secure price for {{v:sale}}" } });
  const later = checkout("later", ["plans", "summary"], timed);
  const page = await visit([[plans, summary], [reminder, payment, reserved], [later]], [0, 0, 1], true);
  if (claimed) {
    page.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: "claimed" });
    await settle();
  }
  const totalRow = () => page.host("summary").querySelector("[data-l9-total]");
  const total = () => totalRow()?.querySelector("[data-l9-amount]")?.textContent;
  const pay = () => page.host("payment").querySelector(".lg-dyn-pay-submit")?.textContent;
  const price = () => page.card("week").querySelector("[data-l9-price]")?.textContent;
  const dayBefore = claimed ? "$15.00" : "$18.00";
  expect(price()).toBe(dayBefore);
  expect(total()).toBe(dayBefore);
  expect(pay()).toBe("Pay " + total());
  expect(page.card("week").querySelector("[data-l9-badge]")?.textContent).toBe(claimed ? "Claimed discount" : "Timer discount");
  expect(page.card("week").querySelector("[data-l9-crossed]")?.textContent).toBe("$24.00");
  expect(page.card("week").querySelector(".l9-arrow")?.textContent).toBe("→");
  expect(page.visibleText()).toContain("Complete your order in 00:02");
  expect(page.host("summary").textContent).toContain("available for 00:02");
  expect(page.host("summary").textContent).toContain("locked for 00:02");
  expect(page.host("payment").textContent).toContain("Secure price for 00:02");
  expect(page.host("reminder").querySelector("[data-l9-renewal]")?.textContent).toBe("Discount reserved for 00:02");
  const shown = ["plans", "summary", "reminder"].map(page.host);
  const baseline = shown.map(host => host.clears);
  const laterBefore = page.card("week", "later");
  expect(laterBefore).toBeTruthy();
  expect(laterBefore.closest("[hidden]")).toBeTruthy();
  const mountedBefore = page.mounts.length;
  const mount = page.mounts.at(-1)!;
  const cardInput = mount.form.appendChild(new VisitElement("input"));
  cardInput.value = "unsent test input";
  vi.advanceTimersByTime(1000);
  expect(shown.map(host => host.clears)).toEqual(baseline);
  page.timerEvents.length = 0;
  vi.advanceTimersByTime(1000);
  await settle();
  expect(page.timerEvents).toEqual([[EVENT_DYN_VARS, "timer:t1"], [timerEndEvent, "timer:t1"]]);
  // The plan cards and their line are rewritten in place (a tap that is on its way isn't lost); the summary is drawn anew once.
  expect(shown.map((host, i) => host.clears! - baseline[i]!)).toEqual([0, 1, 0]);
  expect(page.mounts).toHaveLength(mountedBefore + Number(!claimed));
  if (claimed) {
    expect(page.host("payment").querySelector("form")?.querySelector("input")).toBe(cardInput);
    expect(cardInput.value).toBe("unsent test input");
  }
  expect(page.card("week", "later")).toBe(laterBefore);
  const expected = claimed ? "$15.00" : "$24.00";
  expect(price()).toBe(expected);
  expect(total()).toBe(expected);
  expect(pay()).toBe("Pay " + total());
  expect(page.mounts.at(-1)!.request.priceListId).toBe(claimed ? "l_claimed" : undefined);
  const visible = page.visibleText();
  expect(visible).not.toMatch(/Timer discount|Complete your order in|Discount reserved for|Offer ends in|available for|locked for|Secure price for/);
  expect(totalRow()?.querySelector("[data-l9-label]")?.textContent).toBe("Total today:");
  expect(visible).toContain("Office opens at 00:00");
  expect(visible.replace("Office opens at 00:00", "")).not.toContain("00:00");
  expect(page.card("week").querySelector("[data-l9-crossed]")?.textContent).toBe(claimed ? "$24.00" : undefined);
  expect(page.card("week").querySelector(".l9-arrow")?.textContent).toBe(claimed ? "→" : undefined);
  expect(page.card("week").querySelector("[data-l9-badge]")?.textContent).toBe(claimed ? "Claimed discount" : undefined);

  // Continue from a plans-only screen so the visitor can still buy after expiry.
  const unpaid = await visit([[plans, summary], [reminder, reserved, proceed], [later]], [0, 0, 1], true);
  if (claimed) {
    unpaid.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: "claimed" });
    await settle();
  }
  const hiddenCard = unpaid.card("week", "later");
  expect(hiddenCard.closest("[hidden]")).toBeTruthy();
  expect(unpaid.card("week").querySelector("[data-l9-price]")?.textContent).toBe(dayBefore);
  vi.advanceTimersByTime(2000);
  await settle();
  expect(unpaid.card("week", "later")).toBe(hiddenCard);
  unpaid.find('[data-question-id="proceed"]').click();
  expect(unpaid.state().section_index).toBe(2);
  expect(unpaid.card("week", "later").querySelector("[data-l9-price]")?.textContent).toBe(expected);
  expect(unpaid.host("later").textContent).not.toContain("Timer discount");

  page.mounts.at(-1)!.callbacks.success({ transactionId: "fixture_receipt", amount: claimed ? 15 : 24, currency: "usd", provider: "stripe" });
  expect(page.state().section_index).toBe(2);
  expect(page.host("later").textContent).toContain("Payment successful!");
  expect(page.host("later").querySelector("[data-l9-plan]")).toBeNull();
  expect(page.host("later").querySelector(".lg-dyn-pay-submit")).toBeNull();
  expect(page.visibleText()).not.toMatch(/\bPay\b/);
  expect(page.host("later").textContent).not.toContain("Timer discount");
});

it("expires the cards and discount lines while keeping the submitted form and its authorized total", async () => {
  const plans = checkout("plans", ["plans", "summary", "payment"], {
    ...timed, dyn: vars, items: { week: { note: "Offer ends in {{v:sale}}" } },
  });
  const page = await visit([[plans], []], [0, 1], true);
  const host = page.host("plans");
  const total = () => host.querySelector("[data-l9-total]")?.querySelector("[data-l9-amount]")?.textContent;
  const mount = page.mounts.at(-1)!;
  const mountedBefore = page.mounts.length;
  const pay = mount.form.querySelector(".lg-dyn-pay-submit")!;
  expect(pay.textContent).toBe("Pay $18.00");
  expect(total()).toBe("$18.00");
  expect(mount.request).toMatchObject({ amountCents: 1800, priceListId: "l_timed" });
  expect(page.card("week").textContent).toContain("Offer ends in 00:02");
  mount.form.fire("submit");
  vi.advanceTimersByTime(2000);
  await settle();
  expect(page.mounts).toHaveLength(mountedBefore);
  expect(host.querySelector("form")).toBe(mount.form);
  expect(host.querySelector(".lg-dyn-pay-submit")).toBe(pay);
  expect(pay.textContent).toBe("Pay $18.00");
  expect(total()).toBe("$18.00");
  expect(mount.request).toMatchObject({ amountCents: 1800, priceListId: "l_timed" });
  expect(page.card("week").querySelector("[data-l9-price]")?.textContent).toBe("$24.00");
  expect(host.querySelector("[data-l9-badge],[data-l9-crossed],.l9-arrow,[data-l9-discount]")).toBeNull();
  expect(page.visibleText()).not.toMatch(/Timer discount|Offer ends in|00:00/);
});

it("expires a separate picker once while its submitted payment keeps the authorized total", async () => {
  const page = await visit([[checkout("plans", ["plans", "summary"], { show_save_line: true })],
    [checkout("payment", ["payment"], timed)]], [0, 0], true);
  const host = page.host("plans");
  const before = host.clears!;
  const mount = page.mounts.at(-1)!;
  expect(host.querySelector("[data-l9-save]")?.textContent).toContain("$6.00");
  mount.form.fire("submit");
  vi.advanceTimersByTime(2000);
  await settle();
  expect(page.host("payment").querySelector("form")).toBe(mount.form);
  expect(host.querySelector("[data-l9-total]")?.textContent).toContain("$18.00");
  expect(page.card("week").querySelector("[data-l9-price]")?.textContent).toBe("$24.00");
  expect(host.querySelector("[data-l9-discount],[data-l9-save]")).toBeNull();
  expect(host.clears! - before).toBe(0); // rewritten in place
});

async function ruledTimer(offer: OfferAnswer) {
  const promo = { ...checkout("promo", ["plans"], timed), conditional: { when: "name", op: "eq", value: "Ada" } };
  const page = await visit([[required, promo], [checkout("plans", ["plans", "summary"]), checkout("payment", ["payment"])]], [0, 0], true, offer);
  const input = page.find('[data-lg-field="name"]');
  async function show(visible: boolean) {
    input.value = visible ? "Ada" : "Sam";
    input.fire("input");
    await settle();
    expect(page.host("promo").hidden).toBe(!visible);
  }
  expect(page.host("promo").hidden).toBe(true);
  vi.advanceTimersByTime(2000);
  await settle();
  expect(page.timerEvents).toContainEqual([timerEndEvent, "timer:t1"]);
  return { ...page, show };
}

it("counts an expired timer only while Show when displays its part and reprices siblings once", async () => {
  const page = await ruledTimer({ ...answer, products: [{ ...answer.products[0]!, first_cents: 1999 }] });
  const plans = page.host("plans");
  const before = plans.clears!;
  const check = (amount: string) => {
    expect(page.card("week").querySelector("[data-l9-price]")?.textContent).toBe(amount);
    expect(plans.querySelector("[data-l9-total]")?.textContent).toContain(amount);
    expect(page.host("payment").textContent).toContain("Pay " + amount);
  };
  check("$19.99");
  await page.show(true);
  check("$24.00");
  expect(page.mounts.at(-1)!.request).toMatchObject({ expired: { dyn_id: "promo", timer: timer.id } });
  await page.show(false);
  check("$19.99");
  expect(page.mounts.map(m => m.request.amountCents)).toEqual([1999, 2400, 1999]);
  expect(plans.clears! - before).toBe(0); // rewritten in place
});

it("keeps typed card input when only expiry details change at the same regular price", async () => {
  const page = await ruledTimer(answer);
  const { form, request } = page.mounts.at(-1)!;
  expect(request.amountCents).toBe(2400);
  const input = form.appendChild(new VisitElement("input"));
  input.value = "unsent test input";
  await page.show(true);
  page.card("week").click();
  await page.show(false);
  expect(page.mounts).toHaveLength(1);
  expect(page.host("payment").querySelector("input")).toBe(input);
  expect(input.value).toBe("unsent test input");
});

it("keeps unsubmitted card input when the page's Checkout does not use the expired timer", async () => {
  const page = await visit([[checkout("plans", ["plans", "summary", "payment"])], [checkout("later", ["plans"], timed)]], [0, 1], true);
  const host = page.host("plans");
  const mount = page.mounts.at(-1)!;
  const mountedBefore = page.mounts.length;
  const cardInput = mount.form.appendChild(new VisitElement("input"));
  cardInput.value = "unsent test input";
  vi.advanceTimersByTime(2000);
  await settle();
  expect(page.timerEvents).toContainEqual([timerEndEvent, "timer:t1"]);
  expect(page.mounts).toHaveLength(mountedBefore);
  expect(host.querySelector("form")?.querySelector("input")).toBe(cardInput);
  expect(cardInput.value).toBe("unsent test input");
});

it.each(["retry", "skip"] as const)("expires a pending one-tap offer and handles %s after the decline", async decision => {
  const addon = checkout("addon", ["plans", "payment"], {
    ...timed, mode: "one_tap", dyn: vars, picked_first: "guide",
    items: { guide: { note: "Offer ends in {{v:sale}}", badge: "Bonus for {{v:sale}}" } },
    texts: { button: "Add guide for {{v:sale}}", skip: "Skip before {{v:sale}}" },
  });
  const page = await visit([[checkout("primary", ["payment"])], [addon], []], [0, 1, 2], true);
  page.mounts[0]!.callbacks.success({ transactionId: "fixture_primary", amount: 24, currency: "usd", provider: "stripe" });
  expect(page.state().section_index).toBe(1);
  const host = page.host("addon");
  const add = () => host.querySelector("[data-l9-add]")!;
  const skip = () => host.querySelector("[data-l9-skip]")!;
  const card = () => page.card("guide", "addon");
  expect(add().textContent).toBe("Add guide for 00:02");
  expect(skip().textContent).toBe("Skip before 00:02");
  expect(card().textContent).toContain("Offer ends in 00:02");
  expect(card().textContent).toContain("Bonus for 00:02");
  expect(card().querySelector("[data-l9-price]")?.textContent).toBe("$5.00");
  add().click();
  const inFlight = page.mounts.at(-1)!;
  expect(inFlight.request).toMatchObject({ mode: "one_tap", planId: "p_guide", amountCents: 500, priceListId: "l_timed" });
  vi.advanceTimersByTime(2000);
  await settle();
  expect(page.timerEvents).toContainEqual([timerEndEvent, "timer:t1"]);
  expect(card().querySelector("[data-l9-price]")?.textContent).toBe("$8.00");
  expect(card().querySelector("[data-l9-badge],[data-l9-crossed]")).toBeNull();
  expect(page.visibleText()).not.toMatch(/00:00|Offer ends in|Bonus for|Add guide for|Skip before/);
  expect(host.querySelector("form")).toBe(inFlight.form);
  expect(add().disabled).toBe(true);
  expect(skip().disabled).toBe(true);
  add().click();
  skip().click();
  expect(page.mounts).toHaveLength(2);
  expect(page.state().section_index).toBe(1);

  inFlight.callbacks.fail("declined");
  await settle();
  expect(add().disabled).toBe(false);
  expect(skip().disabled).toBe(false);
  if (decision === "retry") {
    add().click();
    expect(page.mounts).toHaveLength(3);
    const retry = page.mounts.at(-1)!;
    expect(retry.request).toMatchObject({ mode: "one_tap", planId: "p_guide", amountCents: 800 });
    expect(retry.request.priceListId).toBeUndefined();
    retry.callbacks.success({ transactionId: "fixture_addon", amount: 8, currency: "usd", provider: "stripe" });
    expect(page.moments).toHaveBeenCalledWith("addon_accepted", expect.objectContaining({ addon_key: "guide", amount: 8 }));
  } else {
    skip().click();
    expect(page.mounts).toHaveLength(2);
    expect(page.moments).toHaveBeenCalledWith("addon_declined", expect.objectContaining({ addon_key: "guide" }));
  }
  expect(page.state().section_index).toBe(2);
});
