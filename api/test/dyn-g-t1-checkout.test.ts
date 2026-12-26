// Walk-fit round T1 (Checkout): G1 discount while a quote timer runs, G2 per-plan ribbon text,
// G3 crossed per-day price, G4 per-day total line / {amount} in the Total text / lines only while discounted.
// Live walk-fit paywall: funnel-cms-plan/walkfit/after-email-2/catalogue.md:32-33 (ribbons, crossed per-day,
// "Total per day", "Total 9.99 USD for 4 weeks") and :52-57 (at 00:00 full prices, no discount/per-day/saved lines).
// The visitor side runs the BUILT l1-calc timer pack and the BUILT Checkout packs on a mini DOM; the Studio side
// drives the registered Checkout inspector script.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, renderCheckoutSkeleton, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynComponents, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";

const PAYWALL = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const answer: OfferAnswer = {
  offer: { id: "walkfit", name: "Walkfit", mode: "test", provider: "stripe", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [
    { key: "four", id: "plan-four", name: "4-Week plan", addon: false, kind: "subscription", regular_cents: 3999,
      interval: { unit: "week", count: 4 } },
    { key: "twelve", id: "plan-twelve", name: "12-Week plan", addon: false, kind: "subscription", regular_cents: 8999,
      interval: { unit: "week", count: 12 } },
  ],
  applied: {}, arm: "fixed", ticket: "ticket",
  price_lists: [{ key: "intro", id: "list-intro", name: "Introductory", kind: "extra",
    items: [{ product: "four", price_cents: 999 }, { product: "twelve", price_cents: 1899 }] }],
};
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

class VisitorElement extends MiniNode {
  onclick?: () => void;
  onkeydown?: unknown;
  tabIndex?: number;
  loading?: string;
  decoding?: string;
  alt?: string;
  src?: string;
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

type Runtime = {
  c(name: string, ...args: unknown[]): unknown;
  emit(name: string, facts: Record<string, unknown>): void;
  payment?: { mount(el: VisitorElement, request: { priceListId?: string; amountCents: number }, callbacks: unknown): void };
};

// One paywall screen with a Checkout, a 600-second quote timer that starts on it, and the built packs.
// timerPackLate: the timer pack arrives after the Checkout has drawn its prices (Checkout on the first screen).
async function paywall(props: Partial<CheckoutProps>, timerStartedAt?: number, timerPackLate = false) {
  vi.resetModules();
  const doc = miniDocument('<html><head></head><body><main id="lg-funnel-root"></main></body></html>');
  doc.createElement = tag => new VisitorElement(tag);
  const requests: ((response: Response) => void)[] = [];
  const session = new Map<string, string>();
  const local = new Map<string, string>();
  if (timerStartedAt !== undefined) {
    local.set("lgd:t:walkfit-quote:t1", JSON.stringify({ exp: timerStartedAt + 86_400_000 * 2, v: timerStartedAt }));
  }
  const storage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key), key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  });
  const fetch = () => new Promise<Response>(respond => { requests.push(respond); });
  // L1 timers read their start from window.localStorage.
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as Runtime | undefined, [DYN_READY_GLOBAL]: {},
    localStorage: storage(local) });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  const section = new VisitorElement("section");
  doc.getElementById("lg-funnel-root")!.appendChild(section);
  section.dataset.lgSection = "";
  section.dataset.lgIndex = "0";
  const host = new VisitorElement("div");
  host.dataset.lgDyn = "Checkout";
  host.dataset.lgDynId = "paywall_checkout";
  section.appendChild(host);
  const comp = { type: "Checkout", dyn_id: "paywall_checkout", props: {
    source: { offer: answer.offer.id }, mode: "buy", plans_look: "cards", price_shown: "per_day",
    show: { plans: true, summary: true, payment: true, guarantee: false }, ...props,
  } };
  const config = {
    sections: [{ section_public_id: PAYWALL, components: [comp] }], quote_id: "walkfit-quote", variant_label: "A",
    dyn: { quote: { variables: { timers: [{ id: "t1", start: PAYWALL, seconds: 600 }] } } },
  };
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  registerDynamicLanes([l1, l9]);
  const packs = ["l1-calc", ...dynComponents().find(c => c.type === "Checkout")!.packs.filter(p => p.startsWith("l9"))];
  const context = {
    window: page, document: doc, getComputedStyle: () => ({ getPropertyValue: () => "" }), fetch, location: new URL("https://example.invalid/"),
    sessionStorage: storage(session), localStorage: page.localStorage, URLSearchParams, crypto, CustomEvent, TextEncoder,
    setTimeout, clearTimeout, setInterval, clearInterval, Date,
  };
  for (const pack of packs.slice(timerPackLate ? 1 : 0)) runInNewContext(LG_DYN_PACKS[pack]!.js, context);
  const runtime = page.__LG_DYN__!;
  const mounts: { priceListId?: string; amountCents: number }[] = [];
  runtime.emit = vi.fn();
  runtime.payment = { mount(_el, request) { mounts.push(request); } };
  runtime.c("boot", { config, sectionEl: (i: number) => (i === 0 ? section : null), current: () => 0, answers: () => ({}),
    next: vi.fn(), goTo: vi.fn() });
  requests[0]!(Response.json(answer));
  await flush();
  const text = (selector: string) => host.querySelectorAll(selector).map(el => el.textContent);
  const plan = (key: string) => host.querySelector('[data-l9-plan="' + key + '"]')!;
  const loadTimerPack = () => runInNewContext(LG_DYN_PACKS["l1-calc"]!.js, context);
  return { host, mounts, text, plan, requests, loadTimerPack, page };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const walkfit: Partial<CheckoutProps> = {
  picked_first: "four", most_popular: "four",
  items: { twelve: { ribbon: "RECOMMENDED FOR YOU" } },
  timed_list: { list: "intro", timer: "t1" }, cross_unit: true, show_day_total: true, show_save_line: true,
  only_on_discount: true, texts: { total: "Total {amount} for 4 weeks", day_total: "Total per day:" },
};

describe("T1 visitor: the walk-fit paywall Checkout on the built packs", () => {
  it("G1+G3+G4: shows the timed discount, then full prices, lines and payment when the timer ends", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: Date.parse("2026-12-08T10:00:00Z") });
    const v = await paywall(walkfit);
    // Discount while the timer runs: crossed total and crossed per-day price on every plan.
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$9.99");
    expect(v.plan("four").querySelectorAll("[data-l9-crossed]").map(el => el.textContent)).toEqual(["$39.99", "$1.43"]);
    expect(v.plan("four").querySelector("[data-l9-unit]")!.querySelector("b")!.textContent).toBe("$0.36");
    expect(v.plan("twelve").querySelectorAll("[data-l9-crossed]").map(el => el.textContent)).toEqual(["$89.99", "$1.07"]);
    // Summary: discount line, per-day total box before the total, total amount inside the sentence, save line.
    const summary = () => v.host.querySelector("[data-l9-summary]")!.children.map(el =>
      [el.attrs.has("data-l9-daily") ? "daily" : el.attrs.has("data-l9-total") ? "total" : el.attrs.has("data-l9-save") ? "save"
        : el.attrs.has("data-l9-discount") ? "discount" : "line", el.textContent]);
    expect(summary()).toEqual([
      ["line", "4-Week plan$39.99"], ["discount", "Introductory discount (75%)−$30.00"], ["daily", "Total per day:$0.36"],
      ["total", "Total $9.99 for 4 weeks"], ["save", "You save $30.00 (75%)"],
    ]);
    expect(v.mounts.at(-1)).toMatchObject({ priceListId: "list-intro", amountCents: 999 });

    const mounted = v.mounts.length;
    vi.advanceTimersByTime(601_000);
    await flush();
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$39.99");
    expect(v.host.querySelectorAll("[data-l9-crossed]")).toHaveLength(0);
    expect(v.plan("four").querySelector("[data-l9-unit]")!.querySelector("b")!.textContent).toBe("$1.43");
    expect(summary()).toEqual([["line", "4-Week plan$39.99"], ["total", "Total $39.99 for 4 weeks"]]);
    // A new payment at the full price.
    expect(v.mounts.length).toBeGreaterThan(mounted);
    expect(v.mounts.at(-1)!.priceListId).toBeUndefined();
    expect(v.mounts.at(-1)!.amountCents).toBe(3999);
  });

  it("G1: the timed discount shows at once when the timer pack loads after the prices have drawn", async () => {
    const v = await paywall(walkfit, undefined, true);
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$39.99");
    const mounted = v.mounts.length;
    v.loadTimerPack();
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$9.99");
    expect(v.mounts.length).toBeGreaterThan(mounted);
    expect(v.mounts.at(-1)).toMatchObject({ priceListId: "list-intro", amountCents: 999 });
    // Each second's timer tick leaves an unchanged Checkout and its payment alone.
    const drawn = v.mounts.length;
    v.page.dispatchEvent(new CustomEvent("lg:dyn-vars", { detail: { ids: ["timer:t1"] } }));
    expect(v.mounts.length).toBe(drawn);
  });

  it("G1: a returning visitor whose timer already ended sees full prices from the start", async () => {
    const v = await paywall(walkfit, Date.now() - 700_000);
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$39.99");
    expect(v.mounts.at(-1)!.priceListId).toBeUndefined();
  });

  it("G1: a timer missing from the quote never applies the list", async () => {
    const v = await paywall({ ...walkfit, timed_list: { list: "intro", timer: "t9" } });
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$39.99");
  });

  it("G2: each plan shows its own ribbon text next to the Most popular plan", async () => {
    const v = await paywall(walkfit);
    expect(v.plan("four").querySelector("[data-l9-popular]")!.textContent).toBe("Most popular");
    expect(v.plan("twelve").querySelector("[data-l9-popular]")!.textContent).toBe("RECOMMENDED FOR YOU");
    const own = await paywall({ ...walkfit, items: { four: { ribbon: "MOST POPULAR" } } });
    expect(own.plan("four").querySelector("[data-l9-popular]")!.textContent).toBe("MOST POPULAR");
  });

  it("off by default: an existing Checkout keeps full prices, one ribbon, no crossed per-day and its summary lines", async () => {
    const v = await paywall({ picked_first: "four", most_popular: "four", show_save_line: true });
    expect(v.plan("four").querySelector("[data-l9-price]")!.textContent).toBe("$39.99");
    expect(v.plan("twelve").querySelector("[data-l9-popular]")).toBeNull();
    expect(v.host.querySelectorAll("[data-l9-unit]").flatMap(el => el.querySelectorAll("[data-l9-crossed]"))).toHaveLength(0);
    expect(v.host.querySelector("[data-l9-summary]")!.children.map(el => el.textContent)).toEqual([
      "4-Week plan$39.99", "Total today:$39.99", // no saving, no save line (X105 (16))
    ]);
  });
});

describe("T1 model", () => {
  const base = { type: "Checkout", props: { source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } } };
  it("accepts the picked settings and keeps existing props unchanged", () => {
    const node = { ...base, props: { ...base.props, ...walkfit } };
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node).props).toMatchObject({ timed_list: { list: "intro", timer: "t1" }, cross_unit: true,
      show_day_total: true, only_on_discount: true, items: { twelve: { ribbon: "RECOMMENDED FOR YOU" } } });
    const plain = projectCheckout(base).props;
    for (const key of ["timed_list", "cross_unit", "show_day_total", "only_on_discount"]) expect(plain).not.toHaveProperty(key);
    expect(renderCheckoutSkeleton({ ...base, props: { ...base.props, most_popular: "four", products: ["four", "twelve"] } }))
      .toContain("<b>twelve</b></span>");
    expect(renderCheckoutSkeleton({ ...base, props: { ...base.props, products: ["four", "twelve"], items: { twelve: { ribbon: "Best value" } } } }))
      .toContain("<b>twelve</b><small>Best value</small>");
  });

  it("refuses a typed timer, a missing list and a non-boolean tick", () => {
    for (const timed_list of [{ list: "intro", timer: "my timer" }, { timer: "t1" }, "intro", { list: "Intro!", timer: "t1" }]) {
      expect(validateCheckout({ ...base, props: { ...base.props, timed_list } }).map(i => i.path), JSON.stringify(timed_list))
        .toContain("props.timed_list");
    }
    expect(validateCheckout({ ...base, props: { ...base.props, cross_unit: "yes" } }).map(i => i.path)).toContain("props.cross_unit");
  });
});

describe("T1 Studio: Checkout inspector", () => {
  const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const sources = "/api/admin/leadgen/dyn/l8/checkout-sources";
  const variables = "/api/admin/leadgen/dyn/variables?quote_id=17";
  const catalogue = { auctions: [], offers: [{ id: offer, name: "Walkfit", products: [
    { key: "four", name: "4-Week plan", addon: false }, { key: "twelve", name: "12-Week plan", addon: false },
  ], price_lists: [{ key: "bf", name: "Black Friday", kind: "sale" }, { key: "intro", name: "Introductory", kind: "extra" }] }] };
  const timers = { groups: [{ group: "Answers", items: [{ id: "answer:goal", label: "Goal" }] },
    { group: "Timers", items: [{ id: "timer:t1", label: "Offer countdown" }] }] };
  beforeEach(() => { __resetDynamicRegistryForTests(); registerDynamicLanes([l1, l9]); });
  afterEach(__resetDynamicRegistryForTests);

  type Node = { type: string; question_id: string; props: Partial<CheckoutProps> & Record<string, unknown> };
  function studio() {
    const group = dynInspectorGroups().find(entry => entry.key === "checkout")!;
    const document: MiniDocument = miniDocument('<body><div data-dyn-group="checkout">' + group.html() + "</div></body>");
    const root = document.querySelector('[data-dyn-group="checkout"]')!;
    const register = vi.fn<(key: string, impl: { populate(n: Node, r: MiniNode): void; collect(n: Node, r: MiniNode): void }) => void>();
    const fetch = vi.fn(async (url: string) => url === sources ? Response.json(catalogue)
      : url === variables ? Response.json(timers) : Response.json({}, { status: 404 }));
    const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
    runInNewContext("(function () {\n" + group.script + "\n}());", {
      window: { __LG_STUDIO_DYN__: { group: register }, location }, location, URLSearchParams, document,
      state: {}, fetch, openMediaPicker: vi.fn(), mediaSrc: (k: string) => k, Event,
    });
    const impl = register.mock.calls[0]![1];
    let node!: Node;
    root.addEventListener("change", () => impl.collect(node, root));
    const field = (label: string) => {
      const el = root.querySelectorAll("label").find(l => l.textContent.trim() === label);
      if (!el) throw new Error("Missing control " + label);
      return root.querySelector("#" + el.getAttribute("for"))!;
    };
    return { root, fetch, field, populate(next: Node) { node = next; impl.populate(node, root); } };
  }
  const options = (select: MiniNode) => select.querySelectorAll("option").map(el => [el.value, el.textContent]);
  const pick = (el: MiniNode, value: string | boolean) => {
    if (typeof value === "boolean") el.checked = value;
    else el.value = value;
    el.fire("change");
  };

  it("picks an extra price list of the offer and a quote timer, ribbons per plan and the new ticks", async () => {
    const ui = studio();
    const node: Node = { type: "Checkout", question_id: "paywall", props: { source: { offer }, mode: "buy" } };
    ui.populate(node);
    await vi.waitFor(() => expect(ui.root.querySelector('[data-l9-item="twelve"]')).toBeTruthy());
    expect(options(ui.field("Price list"))).toEqual([["", "Not used"], ["intro", "Introductory"]]);
    expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([sources]);
    pick(ui.field("Price list"), "intro");
    // contract C26, L9a-13
    expect(node.props.timed_list).toEqual({ list: "intro" });
    await vi.waitFor(() => expect(options(ui.field("Timer"))).toEqual([["", "Waiting for a timer"], ["t1", "Offer countdown"]]));
    expect(ui.root.querySelector("#l9-timed-status")!.textContent.trim()).toBe("Pick a timer");
    pick(ui.field("Timer"), "t1");
    expect(node.props.timed_list).toEqual({ list: "intro", timer: "t1" });

    const ribbon = ui.root.querySelector('[data-l9-item="twelve"]')!.querySelector('[data-l9-copy="ribbon"]')!.querySelector("textarea")!;
    ribbon.value = "RECOMMENDED FOR YOU";
    ribbon.fire("change");
    expect(node.props.items, JSON.stringify(node.props.items)).toEqual({ twelve: { ribbon: "RECOMMENDED FOR YOU" } });
    for (const label of ["Cross out the old unit price too", "Show the total per day",
      "Show the per-day and save lines only while there is a discount"]) pick(ui.field(label), true);
    const total = ui.field("Total text");
    total.value = "Total {amount} for 4 weeks";
    total.fire("change");
    expect(node.props).toMatchObject({ cross_unit: true, show_day_total: true, only_on_discount: true,
      texts: { total: "Total {amount} for 4 weeks" } });
    expect(validateCheckout(node)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).ok).toBe(true);

    // Reopened: the saved choices come back; clearing them removes the settings.
    const saved = JSON.parse(JSON.stringify(node)) as Node;
    ui.populate(saved);
    await vi.waitFor(() => expect(ui.field("Timer").value).toBe("t1"));
    expect(ui.field("Price list").value).toBe("intro");
    expect(ui.field("Cross out the old unit price too").checked).toBe(true);
    pick(ui.field("Price list"), "");
    pick(ui.field("Cross out the old unit price too"), false);
    expect(saved.props.timed_list).toBeUndefined();
    expect(saved.props).not.toHaveProperty("cross_unit");
  });
});
