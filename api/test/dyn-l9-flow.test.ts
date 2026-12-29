import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynComponents, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const available = "dyn:l9:offer_available";
const statusKey = "ready:offer_status";
const answer: OfferAnswer = {
  offer: { id: "offer-a", name: "Membership", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [
    { key: "week", id: "product-a", name: "Weekly", addon: false, kind: "subscription", regular_cents: 1500,
      interval: { unit: "week", count: 1 } },
    { key: "month", id: "product-c", name: "Monthly", addon: false, kind: "subscription", regular_cents: 4500,
      interval: { unit: "month", count: 1 } },
    { key: "extra", id: "product-b", name: "Guide", addon: true, kind: "one_time", regular_cents: 300,
      interval: { unit: "once", count: 1 } },
  ],
  applied: {}, price_lists: [{ key: "exit", id: "discount", name: "Exit", kind: "extra",
    items: [{ product: "week", price_cents: 1000 }] }], arm: "fixed", ticket: "test-ticket",
};
const copy = { no_offer: "This membership is unavailable.", load_error: "Could not load {{offer}}.", retry: "Try {{offer}} again" };
const receipt = { transactionId: "paid-a", amount: 15, currency: "usd", provider: "stripe" } as const;
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

class VisitorElement extends MiniNode {
  onclick?: () => void;
  lgShow?: (show: boolean) => void;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (data, key: string, value: string) => {
      data[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return !!this.closest("body"); }
}

type Section = "buy" | "plans" | "addon" | "text";
type Callbacks = Parameters<PaymentHost["mount"]>[2];
type Runtime = {
  c(name: string, ...args: unknown[]): unknown;
  register(name: string, hooks: { formatText(text: string): string }): void;
  emit(name: string, facts: Record<string, unknown>): void;
  payment?: { mount(el: VisitorElement, request: unknown, callbacks: Callbacks): void };
  actions: Record<string, (arg: unknown) => void>;
};

async function visit(kinds: Section[], differentSources = false, conditional = false,
  tab?: { storage: Map<string, string>; entries: Record<string, unknown>[] }) {
  vi.resetModules();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.createElement = tag => new VisitorElement(tag);
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as Runtime | undefined,
    [DYN_READY_GLOBAL]: {} as Record<string, unknown> });
  const requests: { respond(r: Response): void; reject(e: Error): void }[] = [];
  const storage = tab?.storage ?? new Map<string, string>();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  const location = new URL("https://example.invalid/");
  vi.stubGlobal("CSS", { escape: String });
  const getComputedStyle = () => ({ getPropertyValue: () => "" });
  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key),
  };
  vi.stubGlobal("fetch", () => new Promise<Response>((respond, reject) => { requests.push({ respond, reject }); }));
  const rows = kinds.map((kind, i) => {
    const el = new VisitorElement("section");
    doc.getElementById("lg-funnel-root")!.appendChild(el);
    el.dataset.lgSection = "";
    el.dataset.lgIndex = String(i);
    el.hidden = i > 0;
    const host = new VisitorElement("div");
    host.dataset.lgDyn = "Checkout";
    host.dataset.lgDynId = "checkout_" + i;
    if (kind !== "text") el.appendChild(host);
    const button = new VisitorElement("button");
    button.setAttribute("data-lg-continue", "");
    el.appendChild(button);
    const comp = { type: "Checkout", dyn_id: host.dataset.lgDynId, ...(conditional && {
      conditional: { internal_field: "ready", operator: "eq", value: "yes" },
    }), props: {
      source: { offer: differentSources ? "offer-" + i : answer.offer.id }, mode: kind === "addon" ? "one_tap" : "buy",
      show: { plans: kind !== "addon", payment: kind === "buy", summary: false, guarantee: false },
      plans_look: "cards", price_shown: "total", texts: copy,
    } };
    return { el, host, button, section: { components: kind === "text" ? [] : [comp] } };
  });
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  registerDynamicLanes([l9]);
  const packs = dynComponents().find(c => c.type === "Checkout")!.packs;
  const root = doc.getElementById("lg-funnel-root")!;
  let auction: (records: { oldValue: string | null }[]) => void;
  const history = tab && {
    get state() { return tab.entries.at(-1); },
    replaceState(state: Record<string, unknown>) { tab.entries[tab.entries.length - 1] = state; },
    pushState(state: Record<string, unknown>) { tab.entries.push(state); },
    back() { tab.entries.pop(); page.dispatchEvent(new Event("popstate")); },
  };
  if (tab) {
    const message = root.appendChild(new MiniNode("div"));
    message.setAttribute("data-lg-no-match", "");
    message.innerHTML = "<h2>No match</h2><p>Try again</p>";
    Object.assign(message, { firstElementChild: Object.assign(message.firstChild!, { nextElementSibling: message.children[1] }) });
    Object.assign(root, { dataset: { get lgAuction() { return root.getAttribute("data-lg-auction"); } } });
    runInNewContext(LG_DYN_PACKS["f-history"]!.js, { window: page, document: doc, history,
      addEventListener: page.addEventListener.bind(page), queueMicrotask, setTimeout });
    page.addEventListener("popstate", () => page.__LG_DYN__!.c("back"));
  }
  for (const pack of packs.filter(p => p.startsWith("l9"))) {
    runInNewContext(LG_DYN_PACKS[pack]!.js, { window: page, CSS: { escape: String }, document: doc, getComputedStyle, fetch,
      history, performance: { getEntriesByType: () => [{ type: "reload" }] },
      MutationObserver: tab && class {
        constructor(readonly notify: typeof auction) {}
        observe(node: MiniNode) { if (node === root) auction = this.notify; }
        disconnect() {}
      },
      sessionStorage, location, URLSearchParams, crypto, CustomEvent, setTimeout, clearTimeout, AbortController });
  }
  const runtime = page.__LG_DYN__!;
  const emit = vi.fn();
  const mounts: Callbacks[] = [];
  const forms: VisitorElement[] = [];
  runtime.emit = emit;
  runtime.payment = { mount(el, _req, callbacks) { forms.push(el); mounts.push(callbacks); } };
  runtime.register("text", { formatText: text => text.replace("{{offer}}", "membership") });
  const updates: string[][] = [];
  page.addEventListener(EVENT_DYN_VARS, e => updates.push((e as CustomEvent<{ ids: string[] }>).detail.ids));
  let current = 0;
  function show(...visible: number[]) {
    current = visible[0]!;
    rows.forEach(({ el }, index) => {
      const shown = visible.includes(index);
      if (el.hidden === shown) el.lgShow!(shown);
      el.hidden = !shown;
    });
  }
  const next = vi.fn(() => {
    if (runtime.c("beforeNext", current) !== false && current + 1 < rows.length) show(current + 1);
  });
  runtime.c("boot", { config: { sections: rows.map(row => row.section), quote_id: "test-flow", variant_label: "A" },
    back: () => { if (!runtime.c("back")) show(0); },
    sectionEl: (i: number) => rows[i]?.el, current: () => current, answers: () => ({}), next, goTo: (i: number) => show(i) });
  const find = (index: number, sel: string) => rows[index]!.host.querySelector(sel) as VisitorElement | null;
  function complete() {
    root.setAttribute("data-lg-auction", "unfilled");
    auction([{ oldValue: null }, { oldValue: "pending" }]);
  }
  return { doc, root, history, complete, rows, requests, current: () => current, show, runtime, emit, mounts, forms, next,
    ready: page[DYN_READY_GLOBAL], updates, find };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Checkout owns forward navigation on its page", () => {
  it("vetoes an unpaid Continue from a sibling section and allows Back", async () => {
    const v = await visit(["text", "buy", "text", "text"]);
    v.show(1, 2);
    v.next();
    expect(v.current()).toBe(1);
    expect(v.runtime.c("back")).toBeUndefined();
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    expect(v.runtime.c("beforeNext", 2)).toBe(false);
    expect(v.rows[1]!.host.hasAttribute("data-l9-gate")).toBe(true);
    // This rule also covers the last visible sibling's frame button after the engine repaints its hidden attribute.
    expect(v.doc.head!.textContent).toContain(
      "#lg-funnel-root:has([data-l9-gate]:not([hidden],[hidden] *)) [data-lg-continue]{display:none!important}",
    );
    v.show(0);
    expect(v.runtime.c("beforeNext", 0)).toBeUndefined();
    v.show(1, 2);
    v.rows[1]!.host.hidden = true;
    expect(v.runtime.c("beforeNext", 1)).toBeUndefined();
    v.rows[1]!.host.hidden = false;
    expect(v.runtime.c("beforeNext", 1)).toBe(false);
  });

  it("allows purchase to advance and requires a separate decision at the next one-tap Checkout", async () => {
    const v = await visit(["buy", "addon", "text"]);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    expect(v.runtime.c("beforeNext", 0)).toBe(false);
    v.mounts[0]!.success(receipt);
    expect(v.current()).toBe(1);
    expect(v.emit).toHaveBeenCalledWith("plan_picked", expect.objectContaining({ plan_key: "week", price_cents: 1500 }));
    expect(v.runtime.c("beforeNext", 1)).toBe(false);
    v.find(1, "[data-l9-skip]")!.onclick!();
    expect(v.current()).toBe(2);
    expect(v.emit.mock.calls.map(([name]) => name).filter(name => name === "addon_declined")).toHaveLength(1);
    v.show(1);
    expect(v.runtime.c("beforeNext", 1)).toBe(false);
  });

  it("restores the paid end after each browser Back and reload without another purchase", async () => {
    const tab = { entries: [{}], storage: new Map<string, string>() };
    let v = await visit(["text", "buy"], false, false, tab);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    v.show(1);
    v.mounts[0]!.success(receipt);
    v.complete();
    const paidEntry = v.history!.state;
    expect(paidEntry?.lgPaidEnd).toBeTruthy();
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      expect(tab.entries).toHaveLength(2);
      v.history!.back();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(v.root.getAttribute("data-lg-auction")).toBe("unfilled");
      expect(v.history!.state).toEqual(paidEntry);
      v = await visit(["text", "buy"], false, false, tab);
      await flush();
      expect(v.root.querySelector("[data-l9-paid-end] h2")?.textContent).toBe("Payment successful!");
      expect(v.root.getAttribute("data-lg-auction")).toBe("unfilled");
      expect(v.rows[0]!.el.hidden).toBe(true);
      expect(v.mounts).toHaveLength(0);
      expect(v.next).not.toHaveBeenCalled();
      expect(v.emit.mock.calls.some(([name]) => name === "purchase")).toBe(false);
    }
  });

  it("keeps focus and a pending tap on the same plan when Stripe supplies its crossed price", async () => {
    const v = await visit(["plans"]);
    const products = answer.products.map(p => p.key === "month" ? { ...p, first_cents: 1000 } : p);
    v.requests[0]!.respond(Response.json({ ...answer, products }));
    await flush();
    const month = v.find(0, '[data-l9-plan="month"]')!;
    month.focus();
    expect(month.querySelector("[data-l9-crossed]")).toBeNull();
    v.requests[1]!.respond(Response.json({ "product-c": { currency: "usd", amount: 3900 } }));
    await flush();
    expect(v.find(0, "[data-l9-crossed]")?.textContent).toBe("$39.00");
    expect(v.find(0, '[data-l9-plan="month"]') === month).toBe(true);
    expect(month.focused).toBe(true);
    month.onclick!();
    expect(v.find(0, '[aria-checked="true"]')?.dataset.l9Plan).toBe("month");
  });

  it("keeps the submitted form through plan/list changes and records its receipt after Back across shipped packs", async () => {
    const v = await visit(["text", "buy"]);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    v.show(1);
    v.forms[0]!.fire("submit");
    expect(v.emit.mock.calls.filter(([name]) => name === "plan_picked")).toEqual([
      ["plan_picked", expect.objectContaining({ plan_key: "week", price_cents: 1500 })],
    ]);
    v.find(1, '[data-l9-plan="month"]')!.onclick!();
    v.runtime.actions[ACTION_APPLY_PRICE_LIST]!({ list: "exit" });
    v.show(0);
    v.show(1);
    expect(v.forms).toHaveLength(1);
    expect(v.forms[0]!.isConnected).toBe(true);
    v.show(0);
    v.mounts[0]!.success(receipt);
    v.mounts[0]!.success(receipt);
    expect(v.current()).toBe(0);
    expect(v.next).not.toHaveBeenCalled();
    expect(v.ready).toMatchObject({ "ready:transaction_id": receipt.transactionId, "ready:has_purchased": true });
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toEqual([
      ["purchase", expect.objectContaining({ plan_key: "week", amount: 15, transaction_id: receipt.transactionId })],
    ]);
  });

  it.each(["technical", "declined"])("preserves the provider's %s retry when the visitor re-enters during a charge", async reason => {
    const v = await visit(["text", "buy", "text"]);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    v.show(1);
    const original = v.forms[0]!;
    original.fire("submit");
    v.show(0);
    v.show(1);
    const retry = new VisitorElement("button");
    original.appendChild(retry);
    retry.className = "lg-dyn-pay-retry";
    v.mounts[0]!.fail(reason);
    await flush();
    expect(v.forms).toHaveLength(1);
    expect(retry.isConnected).toBe(true);
    v.mounts[0]!.success(receipt);
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
    expect(v.current()).toBe(2);
  });

  it("records a charge without advancing when a same-page condition hides the submitted Checkout", async () => {
    const v = await visit(["buy", "text"]);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    v.forms[0]!.fire("submit");
    v.rows[0]!.host.hidden = true;
    v.mounts[0]!.success(receipt);
    expect(v.ready[statusKey]).toBe("available");
    expect(v.ready["ready:transaction_id"]).toBe(receipt.transactionId);
    expect(v.emit.mock.calls.filter(([name]) => name === "purchase")).toHaveLength(1);
    expect(v.next).not.toHaveBeenCalled();
    expect(v.current()).toBe(0);
  });
});

describe("offer availability in the visitor flow", () => {
  it("exposes a settled no_offer to skip rules, restores frame Continue and leaves Retry absent", async () => {
    const v = await visit(["buy", "text"]);
    expect(v.runtime.c("ruleValue", available)).toBeUndefined();
    v.requests[0]!.respond(Response.json({ error: "no_offer" }, { status: 404 }));
    await flush();
    expect(v.rows[0]!.host.textContent).toBe(copy.no_offer);
    expect(v.find(0, "button")).toBeNull();
    expect(v.rows[0]!.host.hasAttribute("data-l9-gate")).toBe(false);
    expect(v.ready[statusKey]).toBe("none");
    expect(v.runtime.c("ruleValue", available)).toBe("no");
    expect(v.updates.flat()).toContain(statusKey);
    expect(v.emit).not.toHaveBeenCalled();
    v.next();
    expect(v.current()).toBe(1);
    expect(v.runtime.c("ruleValue", available)).toBe("no");
  });

  it("shares three automatic offer retries and lets the visitor retry through recovery after the cap", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const v = await visit(["buy", "plans"]);
    for (let attempt = 0; attempt < 6; attempt++) {
      expect(v.requests).toHaveLength(attempt + 1);
      if (attempt % 2) v.requests[attempt]!.reject(new TypeError("offline"));
      else v.requests[attempt]!.respond(Response.json({ error: "signing_key_missing" }, { status: 503 }));
      await flush();
      expect(v.runtime.c("beforeNext", 0)).toBe(false);
      expect(v.runtime.c("ruleValue", available)).toBeUndefined();
      expect(v.rows[0]!.host.textContent).toContain("Could not load membership.");
      const retry = v.find(0, "button")!;
      const siblingRetry = v.find(1, "button")!;
      expect(retry.textContent).toBe("Try membership again");
      expect(siblingRetry.textContent).toBe(retry.textContent);
      vi.runAllTimers();
      if (attempt < 3) {
        expect(v.requests).toHaveLength(attempt + 2);
      } else {
        expect(v.requests).toHaveLength(attempt + 1);
        retry.onclick!();
        siblingRetry.onclick!();
      }
    }
    expect(v.emit).not.toHaveBeenCalled();
    expect(v.requests).toHaveLength(7);
    v.requests[6]!.respond(Response.json(answer));
    await flush();
    expect(v.ready[statusKey]).toBe("available");
    expect(v.mounts).toHaveLength(1);
    v.mounts[0]!.success(receipt);
    expect(v.current()).toBe(1);
  });

  it("emits the view moments with the loaded offer, including after a retry", async () => {
    const v = await visit(["buy", "text"]);
    expect(v.emit).not.toHaveBeenCalled();
    v.requests[0]!.reject(new TypeError("offline"));
    await flush();
    expect(v.emit).not.toHaveBeenCalled();
    v.find(0, "button")!.onclick!();
    v.requests[1]!.respond(Response.json(answer));
    await flush();
    expect(v.ready[statusKey]).toBe("available");
    expect(v.runtime.c("ruleValue", available)).toBe("yes");
    for (const name of ["paywall_seen", "checkout_opened"]) {
      expect(v.emit.mock.calls.filter(([n]) => n === name)).toEqual([
        [name, expect.objectContaining({ offer_id: answer.offer.id, plan_key: "week", price_cents: 1500 })],
      ]);
    }
  });

  it("emits view moments and mounts payment when a loaded conditional Checkout is revealed", async () => {
    const v = await visit(["buy", "text"], false, true);
    const host = v.rows[0]!.host;
    host.hidden = true;
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    expect(v.emit).not.toHaveBeenCalled();
    expect(v.forms).toHaveLength(0);
    host.lgShow?.(true);
    host.hidden = false;
    await flush();
    expect(v.forms).toHaveLength(1);
    expect(v.emit.mock.calls.map(([name]) => name)).toEqual(["paywall_seen", "checkout_opened"]);
  });

  it("keeps a hidden Checkout's late response from changing the current offer's availability", async () => {
    const v = await visit(["buy", "addon"], true);
    v.requests[0]!.respond(Response.json({ error: "no_offer" }, { status: 404 }));
    v.requests[1]!.respond(Response.json(answer));
    await flush();
    expect(v.runtime.c("ruleValue", available)).toBe("no");
    v.show(1);
    expect(v.runtime.c("ruleValue", available)).toBe("yes");
    expect(v.ready[statusKey]).toBe("available");
  });

  it("uses the page anchor's Checkout for routing when two visible sources settle out of order", async () => {
    const v = await visit(["buy", "addon"], true);
    v.show(0, 1);
    v.requests[0]!.respond(Response.json(answer));
    await flush();
    v.requests[1]!.respond(Response.json({ error: "no_offer" }, { status: 404 }));
    await flush();
    expect(v.runtime.c("ruleValue", available)).toBe("yes");
    expect(v.ready[statusKey]).toBe("available");
    v.show(1);
    expect(v.runtime.c("ruleValue", available)).toBe("no");
  });
});
