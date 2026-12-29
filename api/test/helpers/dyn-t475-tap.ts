import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentHost } from "../../src/public/leadgen/dynamic/client/hooks";
import type { CheckoutProps } from "../../src/public/leadgen/dynamic/l9/model";
import { productPrice, type OfferAnswer, type OfferProduct } from "../../src/public/leadgen/dynamic/l9/client/price";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL } from "../../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, miniDocument } from "./mini-dom";

function addon(key: string, name: string, regular_cents: number): OfferProduct {
  return { id: "lgpi_" + key, key, name, regular_cents, addon: true, kind: "one_time", interval: { unit: "once", count: 1 } };
}
const bundle = addon("reset_bundle", "The Reset Bundle", 4800);
const sleep = addon("sleep_reset", "Sleep Reset", 2400);
const belly = addon("belly_reset", "Belly Reset", 2400);
const plan: OfferProduct = {
  ...addon("four_week", "4-Week", 2999), addon: false, kind: "subscription", interval: { unit: "week", count: 4 },
};
const walk: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: [plan, bundle, sleep, belly],
  price_lists: [
    { id: "lgpr_sale", key: "sale", name: "Sale", kind: "sale", label: "SAVE {%}", items: [{ product: bundle.key, price_cents: 3000 }] },
    { id: "lgpr_extra", key: "extra", name: "Extra", kind: "extra", items: [{ product: sleep.key, price_cents: 0 }] },
  ],
  applied: { sale: "sale" }, arm: "fixed", ticket: "walk-fixture",
};
const settings: CheckoutProps = {
  source: { offer: walk.offer.id }, mode: "one_tap", show: { plans: true, summary: false, payment: false, guarantee: false },
  plans_look: "theme", price_shown: "total", picked_first: bundle.key, most_popular: bundle.key, popular_text: "BEST VALUE",
  items: { [bundle.key]: { badge: "38% OFF", note: "Both guides. Save $18.", media: "/media/reset", media_alt: "Both guides" } },
};
const config = { quote_id: "lgq_walk", variant_label: "Walk" };
type Facts = Record<string, unknown>;
type Receipt = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0];
const receipt: Receipt = { transactionId: "tx_sleep", amount: 24, currency: "usd", provider: "stripe" };
const extras = { addonName: "Sleep guide" };
const client = "../../src/public/leadgen/dynamic/l9/client/";
class Element extends MiniNode {
  onclick?: () => void;
  alt?: string;
  src?: string;
  loading?: string;
  decoding?: string;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  get isConnected(): boolean { return !!this.closest("body"); }
}

type Callbacks = Parameters<PaymentHost["mount"]>[2];
export async function visit(props = settings, withGuards = true, primary?: Receipt, answer = walk) {
  vi.resetModules();
  const doc = miniDocument("<html><head></head><body></body></html>");
  doc.createElement = tag => new Element(tag);
  const section = new Element("section");
  section.dataset.lgSection = "";
  section.dataset.lgIndex = "1";
  section.hidden = true;
  doc.body!.appendChild(section);
  const host = new Element("div");
  host.dataset.lgDyn = "Checkout";
  host.dataset.lgDynId = "exclusive_offer";
  section.appendChild(host);
  const storage = new Map([["lg_dyn_l9_plan:" + config.quote_id, JSON.stringify({ [walk.offer.id]: plan.key })]]);
  if (primary) storage.set("lg_dyn_l9_purchase:" + config.quote_id, JSON.stringify({ ...primary, mode: "buy", planKey: plan.key }));
  const order: string[] = [];
  const emit = vi.fn((name: string, _facts: Facts) => { order.push(name); });
  const next = vi.fn(() => { if (runtime.c("beforeNext", 1) !== false) order.push("next"); });
  const mount = vi.fn((el: Element, req: Facts, cb: Callbacks) => ({ el, req, cb }));
  type TestRuntime = {
    register(lane: string, hooks: { formatText(text: string): string }): void;
    c(hook: string, ...args: unknown[]): unknown;
    emit(name: string, props: Facts): void;
    payment?: { mount: typeof mount };
  };
  const page = Object.assign(new EventTarget(), { innerWidth: 390,
    __LG_DYN__: undefined as TestRuntime | undefined, [DYN_READY_GLOBAL]: undefined as Facts | undefined, setTimeout, clearTimeout,
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("location", new URL("https://example.invalid"));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const session = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  };
  vi.stubGlobal("sessionStorage", session);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(answer)));
  await vi.importActual("../../src/public/leadgen/dynamic/client/registry");
  if (withGuards) await vi.importActual(client + "pack-guards");
  await vi.importActual(client + "pack-payment");
  await vi.importActual(client + "pack");
  // Execute the shipped companion in its own scope. The base pack's receipt
  // subscriber and price-list changes below must still reach this Checkout.
  runInNewContext(LG_DYN_PACKS["l9-onetap"]!.js, { window: page, document: doc, sessionStorage: session });
  const runtime = page.__LG_DYN__!;
  vi.stubGlobal("dispatchEvent", page.dispatchEvent.bind(page));
  const dispatch = runtime.emit.bind(runtime);
  runtime.emit = (name, props) => { emit(name, props); dispatch(name, props); };
  runInNewContext(LG_DYN_PACKS["l9-memory"]!.js, {window:page, document:doc, sessionStorage:session, localStorage:session});
  runtime.register("test-variables", { formatText: text => text.replace("{{v:goal}}", "walking") });
  const sectionConfig = { components: [{ type: "Checkout", dyn_id: host.dataset.lgDynId, props }] };
  runtime.c("boot", { config: { ...config, sections: [{ components: [] }, sectionConfig] },
    sectionEl: (i: number) => i === 1 ? section : null, current: () => 1, next });
  const hooks = {
    screenEnter(i: number) { runtime.c("screenEnter", i, sectionConfig, section); section.hidden = false; },
    screenLeave(i: number) { runtime.c("screenLeave", i, sectionConfig); section.hidden = true; },
  };
  const { loadOffer, applyExtraList } = await vi.importActual<{
    loadOffer(source: CheckoutProps["source"]): Promise<OfferAnswer>;
    applyExtraList(key: string): void;
  }>(client + "offer");
  await loadOffer(props.source);
  const { paymentState } = await vi.importActual<{
    paymentState: { purchase?: Receipt & Partial<typeof extras>; subscribers: Set<() => void>; lastError?: string };
  }>(client + "pay");
  const find = (selector: string) => host.querySelector(selector) as Element;
  return { hooks, runtime, mount, page, storage, order, emit, next, find, host, paymentState, applyExtraList };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });


export { receipt, settings, DYN_READY_GLOBAL };
