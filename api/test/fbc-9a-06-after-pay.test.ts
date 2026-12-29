import { afterEach, expect, it, vi } from "vitest";
import type { LgDynEngineApi, LgDynRuntime, PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import type { LgComponentConfig, LgPublicConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quote = "lgq_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
const sectionId = (index: number) => "lgs_" + String(index).padStart(26, "0");
const plan = { id: "plan-basic", key: "basic", name: "Membership", kind: "subscription", addon: false,
  interval: { unit: "month", count: 1 }, regular_cents: 1500 } as const;
const addonPlan = { id: "plan-extra", key: "extra", name: "Guide", kind: "one_time", addon: true,
  interval: { unit: "once", count: 1 }, regular_cents: 300 } as const;
const offer: OfferAnswer = {
  offer: { id: source.offer, name: "Membership", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 }, products: [plan, addonPlan],
  price_lists: [], arm: "fixed", applied: {}, ticket: "fixture-ticket",
};
const receipt = { transactionId: "fixture-charge", currency: "usd", amount: 15, provider: "stripe" } as const;
const purchaseKey = "lg_dyn_l9_purchase:" + quote;
type Component = LgComponentConfig & { dyn_id?: string };
type PaymentRequest = Parameters<PaymentHost["mount"]>[1];
type Callbacks = Parameters<PaymentHost["mount"]>[2];
const requiredName: Component = { type: "FreeTextQuestion", question_id: "name", internal_field: "name", required: true, props: {} };

function checkout(destination?: number, id = "pay", mode: PaymentRequest["mode"] = "buy"): Component {
  const { props } = projectCheckout({ props: { source, mode, show: { plans: false, summary: false, guarantee: false } } });
  // The Wave B projector supplies this optional part of the public config.
  return { type: "Checkout", question_id: id, dyn_id: id, props: {
    ...props, ...(destination !== undefined && { after_payment: { after_payment_go: sectionId(destination) } }),
  } };
}

// The packs read and write dataset on the elements the engine shows.
class VisitorElement extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (data, key: string, value: string) => {
      data[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected() { return this.closest("body") !== null; }
}

type Runtime = Omit<LgDynRuntime, "payment"> & {
  payment?: { mount(host: VisitorElement, request: PaymentRequest, callbacks: Callbacks): void };
};
type State = { section_index: number; back_stack: number[]; auction: { status: string } };
type VisitOptions = { saved?: Map<string, string>; pages?: number[]; waitForAttempt?: Promise<void>; checkpoint?: true | Promise<void> };

async function visit(parts: Component[][], options: VisitOptions = {}) {
  vi.resetModules();
  vi.useFakeTimers();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.readyState = "loading";
  doc.createElement = tag => new VisitorElement(tag);
  const root = doc.getElementById("lg-funnel-root")!;
  const sections = parts.map((components, i) => {
    const el = new VisitorElement("section");
    el.dataset.lgSection = "";
    el.dataset.lgSectionId = sectionId(i);
    el.dataset.lgIndex = String(i);
    el.hidden = i > 0;
    root.appendChild(el);
    for (const part of components) {
      if (part.type === "FreeTextQuestion" && part.internal_field) {
        const input = new VisitorElement("input");
        input.dataset.lgQuestion = part.question_id;
        input.dataset.lgField = part.internal_field;
        input.dataset.lgInput = "";
        el.appendChild(input);
      }
      if (!part.dyn_id) continue;
      const host = new VisitorElement("div");
      host.dataset.lgDyn = part.type;
      host.dataset.lgDynId = part.dyn_id;
      el.appendChild(host);
    }
    const proceed = new VisitorElement("button");
    proceed.setAttribute("data-lg-continue", "");
    el.appendChild(proceed);
    return { section_public_id: sectionId(i), section_index: i, components, headline: "Step " + i,
      continue_mode: "button", address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1" };
  });
  const config: LgPublicConfig = {
    sections, quote_id: quote, funnel_id: "funnel", funnel_variant_id: "variant", funnel_name: "Membership",
    content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "order", ga4_measurement_id: null,
    funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A", traffic_allocation_bp: 10000, assignment_reason: "fixed",
  };
  const saved = options.saved ?? new Map<string, string>();
  const sessionStorage = {
    get length() { return saved.size; }, key: (index: number) => [...saved.keys()][index] ?? null,
    getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  const win = Object.assign(new EventTarget(), { sessionStorage, __LG_DYN__: undefined as Runtime | undefined,
    __LG_ENGINE__: undefined as { getState(): State } | undefined });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(doc, { referrer: "", cookie: "ko_sid=test" }));
  vi.stubGlobal("sessionStorage", sessionStorage);
  vi.stubGlobal("location", new URL("https://example.invalid/lg/membership"));
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  for (const name of ["HTMLElement", "HTMLInputElement", "Element"]) vi.stubGlobal(name, MiniNode);
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("__LG_DYN__", true);
  const events: string[] = [];
  win.addEventListener("purchase", () => events.push("purchase"));
  vi.stubGlobal("__lgOnEvent", (e: { event_type: string }) => events.push(e.event_type));
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith("/lg/attempt?")) {
      await options.waitForAttempt;
      return Response.json({ funnel_attempt_id: "attempt", signed_config_token: "fixture-binding",
        cps: options.checkpoint ? [sectionId(0)] : [],
        page_plan: options.pages?.map((page, i) => ({ page_id: "page" + page, slot_id: i + 1,
          section_public_id: sectionId(i), assignment_reason: "fixed" })) });
    }
    if (url === "/lg/dyn/l8/offer") return Response.json(offer);
    if (url === "/lg/ck") {
      await options.checkpoint;
      return Response.json({ sw: false });
    }
    if (url === "/lg/auction") return Response.json({ unfilled: true });
    if (url === "/lg/track") return new Response(null, { status: 204 });
    throw new Error("Unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetch);

  const client = "../src/public/leadgen/dynamic/l9/client/";
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  for (const pack of ["pack-guards", "pack-payment", "pack", "pack-onetap"]) await vi.importActual(client + pack);
  const runtime = win.__LG_DYN__!;
  const forms = new Map<string, { host: VisitorElement; complete(): void }>();
  runtime.payment = { mount(host, _request, { success }) {
    const componentId = host.closest("[data-lg-dyn-id]")!.getAttribute("data-lg-dyn-id")!;
    forms.set(componentId, { host, complete: () => success(receipt) });
  } };
  let api!: LgDynEngineApi;
  runtime.register("test-engine", { boot(engine) { api = engine; } });
  // Import the browser implementation without importing DOM types into the Worker project.
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, cfg: LgPublicConfig, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  const ready = new LgEngine(root, config, false).init();
  if (!options.waitForAttempt) await ready;
  const offers = await vi.importActual<{ loadOffer(source: { offer: string }): Promise<OfferAnswer> }>(client + "offer");
  await offers.loadOffer(source);
  const next = vi.spyOn(api, "next");
  events.length = 0;
  function returned(mode: PaymentRequest["mode"] = "buy") {
    const product = mode === "one_tap" ? addonPlan : plan;
    runtime.actions.purchase_returned!({ ...receipt, amount: product.regular_cents / 100,
      offerId: source.offer, planId: product.id, mode, quote, sectionIndex: api.current(), checkoutSource: source.offer });
  }
  return { root, next, ready, saved, events, fetch, returned, goTo: api.goTo, state: () => win.__LG_ENGINE__!.getState(),
    pay: (id = "pay") => forms.get(id)!.complete(), submit: (id: string) => forms.get(id)!.host.fire("submit") };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps a confirmed payment complete when the terminal request fails", async () => {
  const v = await visit([[checkout(0)]]);
  v.fetch.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  v.pay();
  await vi.advanceTimersByTimeAsync(0);
  expect(v.fetch.mock.calls.some(([url]) => url === "/lg/auction")).toBe(true);
  expect(v.root.textContent).not.toContain("having trouble");
  expect(v.root.getAttribute("data-lg-complete")).toBe("1");
  expect(v.state().auction.status).toBe("error");
});

it("keeps the paid receipt after delivery retries run out", async () => {
  const v = await visit([[checkout(0)]]);
  const original = v.fetch.getMockImplementation()!;
  v.fetch.mockImplementation(async url => url === "/lg/auction" ? new Response(null, { status: 503 }) : original(url));
  v.pay();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(v.fetch.mock.calls.filter(([url]) => url === "/lg/auction").length).toBeGreaterThan(1);
  expect(v.state().auction.status).toBe("error");
  expect(v.root.getAttribute("data-lg-complete")).toBe("1");
  expect(v.root.textContent).not.toContain("having trouble");
});

for (const method of ["card", "return"] as const) {
  it.each([["default", undefined, 1], ["chosen", 2, 2]] as const)(
    method + " payment opens the %s screen through a single Continue", async (_name, destination, expected) => {
      const v = await visit([[checkout(destination)], [], []]);
      if (method === "card") v.pay();
      else v.returned();
      expect(v.next.mock.calls).toEqual([destination === undefined ? [] : [sectionId(destination)]]);
      expect(v.state()).toMatchObject({ section_index: expected, back_stack: [0] });
      expect(v.root.querySelector(`[data-lg-index="${expected}"]`)!.hidden).toBe(false);
      expect(v.events).toEqual(["purchase", "continue_click", "section_continue", "section_view"]);
      expect(JSON.parse(v.saved.get(purchaseKey)!)).toMatchObject({ transactionId: receipt.transactionId, amount: 15, planKey: plan.key });
    },
  );

  it(method + " payment on the terminal page still finalizes and emits quote_complete", async () => {
    const v = await visit([[], [checkout(0)]]);
    v.next();
    v.next.mockClear();
    v.events.length = 0;
    if (method === "card") v.pay();
    else v.returned();
    await vi.advanceTimersByTimeAsync(0);
    expect(v.next).toHaveBeenCalledTimes(1);
    expect(v.fetch.mock.calls.filter(([url]) => url === "/lg/auction")).toHaveLength(1);
    expect(v.root.getAttribute("data-lg-complete")).toBe("1");
    expect(v.events).toEqual(["purchase", "continue_click", "section_continue", "quote_complete"]);
    expect(v.state()).toMatchObject({ section_index: 1, back_stack: [0] });
  });
}

it.each([["missing", 9], ["dependency-hidden", 3], ["current-page sibling", 1]] as const)(
  "falls back to the next visible page for a %s destination", async (_reason, destination) => {
    const hidden: Component = { type: "TextBlock", question_id: "conditional", props: {},
      conditional: { when: "answer", op: "eq", value: "yes" } };
    const v = await visit([[checkout(destination)], [], [], [hidden]], { pages: [0, 0, 1, 2] });
    v.pay();
    expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  },
);

it("routes the paid component on a section with two checkouts and deduplicates its receipt", async () => {
  const v = await visit([[checkout(1, "first"), checkout(2, "second")], [], []]);
  v.pay("second");
  v.pay("second");
  expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(v.events).toEqual(["purchase", "continue_click", "section_continue", "section_view"]);
});

it.each([["first", 1], ["second", 2]] as const)(
  "a bank return follows the submitted %s buy even when two checkouts sell the same plan", async (id, expected) => {
    const parts = [[checkout(1, "first"), checkout(2, "second")], [], []];
    const departure = await visit(parts);
    departure.submit(id);
    const arrival = await visit(parts, { saved: departure.saved });
    arrival.returned(); // Both hosts have the same verified receipt fields.
    expect(arrival.state()).toMatchObject({ section_index: expected, back_stack: [0] });
    expect(arrival.events).toEqual(["purchase", "continue_click", "section_continue", "section_view"]);
  },
);

it("a receipt delivered to a sibling form after reload still follows the submitted checkout", async () => {
  const parts = [[checkout(2, "first"), checkout(1, "second")], [], []];
  const departure = await visit(parts);
  departure.submit("first");
  const arrival = await visit(parts, { saved: departure.saved });
  arrival.pay("second");
  expect(arrival.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(arrival.events).toEqual(["purchase", "continue_click", "section_continue", "section_view"]);
});

it.each([["shared", 2, 2], ["different", 3, 1]] as const)(
  "resolves a return without a submitted-part marker when the matching destinations are %s", async (_name, second, expected) => {
    const v = await visit([[checkout(2, "first"), checkout(second, "second")], [], [], []]);
    v.returned();
    expect(v.next.mock.calls).toEqual([expected === 1 ? [] : [sectionId(expected)]]);
    expect(v.state()).toMatchObject({ section_index: expected, back_stack: [0] });
    expect(v.events).toEqual(["purchase", "continue_click", "section_continue", "section_view"]);
  },
);

it("enters the first visible section of the chosen screen when its picked section is a sibling", async () => {
  const v = await visit([[checkout(3)], [], [], []], { pages: [0, 1, 2, 2] });
  v.pay();
  expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(v.root.querySelectorAll("[data-lg-section]").map(el => el.hidden)).toEqual([true, true, false, false]);
});

it("advances a replayed payment to its chosen screen without a second purchase moment", async () => {
  const parts = [[checkout(2)], [], []];
  const first = await visit(parts);
  first.pay();
  // A fresh visit with the previously recorded receipt and no progress snapshot.
  const replay = await visit(parts, { saved: new Map([[purchaseKey, first.saved.get(purchaseKey)!]]) });
  replay.pay();
  expect(replay.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(replay.events).toEqual(["continue_click", "section_continue", "section_view"]);
});

it("a verified one-tap return releases its gate and takes the normal next screen", async () => {
  const pending = { quote, sectionIndex: 0, planId: addonPlan.id, planKey: addonPlan.key, offerId: source.offer, mode: "one_tap" };
  const v = await visit([[checkout(2), checkout(2, "addon", "one_tap")], [], []], {
    saved: new Map([["lg_dyn_l9_pending", JSON.stringify(pending)]]),
  });
  const addon = v.root.querySelector('[data-lg-dyn-id="addon"]')!;
  expect(addon.hasAttribute("data-l9-gate")).toBe(true);
  v.returned("one_tap");
  expect(addon.hasAttribute("data-l9-gate")).toBe(false);
  expect(v.state()).toMatchObject({ section_index: 1, back_stack: [0] });
});

it("keeps the chosen screen through a pending attempt and a checkpoint that keeps this variant", async () => {
  let release!: () => void;
  const waitForAttempt = new Promise<void>(resolve => { release = resolve; });
  const v = await visit([[checkout(2)], [], []], { waitForAttempt, checkpoint: true });
  v.pay();
  v.root.querySelector('[data-lg-index="0"] [data-lg-continue]')!.click();
  expect(v.state().section_index).toBe(0);
  expect(v.fetch.mock.calls.some(([url]) => url === "/lg/ck")).toBe(false);
  release();
  await v.ready;
  await vi.advanceTimersByTimeAsync(0);
  expect(v.fetch.mock.calls.filter(([url]) => url === "/lg/ck")).toHaveLength(1);
  expect(v.events).toContain("continue_click");
  expect(v.events.filter(name => name === "section_continue")).toHaveLength(1);
  expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0] });
});

it("a Continue click during the paid checkpoint cannot advance a second time from the chosen screen", async () => {
  let release!: () => void;
  const checkpoint = new Promise<void>(resolve => { release = resolve; });
  const v = await visit([[checkout(2)], [], []], { checkpoint });
  v.pay();
  expect(v.fetch.mock.calls.filter(([url]) => url === "/lg/ck")).toHaveLength(1);
  const proceed = v.root.querySelector('[data-lg-index="0"] [data-lg-continue]')!;
  expect(proceed.hidden).toBe(false);
  proceed.click();
  expect(v.state().section_index).toBe(0);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0] });
  expect(v.root.querySelector('[data-lg-index="2"]')!.hidden).toBe(false);
  expect(v.events.filter(name => name === "section_continue")).toHaveLength(1);
  expect(v.fetch.mock.calls.filter(([url]) => url === "/lg/auction")).toHaveLength(0);
});

it("keeps the paid destination while the visitor corrects a required answer on the same page", async () => {
  const v = await visit([[checkout(3)], [requiredName], [], []], { pages: [0, 0, 1, 2] });
  const input = v.root.querySelector('[data-lg-field="name"]')!;
  v.pay();
  expect(v.state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(v.events).toEqual(["purchase", "continue_click", "validation_error"]);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  input.value = "Casey";
  input.fire("input");
  expect(input.getAttribute("aria-invalid")).toBeNull();
  v.root.querySelector('[data-lg-index="1"] [data-lg-continue]')!.click();
  expect(v.state()).toMatchObject({ section_index: 3, back_stack: [0] });
  expect(v.events.filter(name => name === "purchase" || name === "section_continue")).toEqual(["purchase", "section_continue"]);
});

it("leaving a blocked paid checkout clears its destination for other screens and later visits to the checkout", async () => {
  const v = await visit([[checkout(3), requiredName], [], [], []]);
  v.pay();
  expect(v.events).toContain("validation_error");
  v.goTo(1);
  v.root.querySelector('[data-lg-index="1"] [data-lg-continue]')!.click();
  expect(v.state()).toMatchObject({ section_index: 2, back_stack: [0, 1] });
  v.goTo(0);
  const input = v.root.querySelector('[data-lg-field="name"]')!;
  input.value = "Casey";
  input.fire("input");
  v.root.querySelector('[data-lg-index="0"] [data-lg-continue]')!.click();
  expect(v.state().section_index).toBe(1);
});
