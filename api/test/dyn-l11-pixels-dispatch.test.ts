import { afterEach, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
const pick = (name: string, prop: string): Field => ({
  n: name, s: { template: "{{v:p}}", spans: { p: { var: "ready:m_" + prop } } },
});
const firstPlan = { first_purchase_only: true, plans_only: true };

async function browser(cells: ProjectedCell[]) {
  vi.resetModules();
  const ready: Fields = {};
  const events = new EventTarget();
  const emit = (name: string, props: Fields) => events.dispatchEvent(new CustomEvent(name, { detail: props }));
  const gtag = vi.fn<(...args: unknown[]) => void>();
  const axon = vi.fn<(...args: unknown[]) => void>();
  let hooks!: { boot(engine: unknown): void };
  const runtime = { emit, actions: {}, vars: (ref: string) => ready[ref],
    register(_lane: string, registered: typeof hooks) { hooks = registered; } };
  const win = Object.assign(events, { __LG_DYN__: runtime, [DYN_READY_GLOBAL]: ready, gtag, axon,
    location: new URL("https://quote.example/visit") });
  const doc = Object.assign(miniDocument("<html><head></head><body></body></html>"), { cookie: "", referrer: "" });
  const post = vi.fn(async (url: string, _init: { body: string }) => {
    expect(url).toBe("/lg/dyn/events");
    return { ok: true };
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", post);
  // The source packs install their real registrations before the engine boots.
  const packPath = "../src/public/leadgen/dynamic/l11/client/pack";
  await import(packPath);
  await import(packPath + "-pixels");
  const connectors: PublicConnectorsPlan = { gads: { tag_id: "AW-1234" }, al: { event_key: "sample" }, m: { purchase: cells } };
  hooks.boot({ config: { quote_id: "quote", funnel_variant_id: "variant", sections: [], dyn: { quote: { connectors } } },
    current: () => 0, answers: () => ({}) });
  return { purchase: (props: Fields) => emit("purchase", props),
    conversions: () => gtag.mock.calls.filter(([op]) => op === "event"),
    tracks: () => axon.mock.calls.filter(([op]) => op === "track"),
    posts: () => post.mock.calls.map(([, init]) => JSON.parse(init.body)) };
}

afterEach(() => { vi.unstubAllGlobals(); });

it("dispatches both first-plan pixels and the selected server cell from the purchase receipt emitted by L9", async () => {
  const fields = [pick("value", "amount"), pick("currency", "currency"), pick("transaction_id", "transaction_id")];
  const b = await browser([
    { k: "ads", c: "gads", e: "first-plan", f: fields, r: firstPlan },
    { k: "axon", c: "al", e: "purchase", f: [...fields, pick("items[0].item_id", "plan_id")], r: firstPlan },
    { k: "witness", c: "s", r: firstPlan },
  ]);
  // L9 merges the checkout's product facts with the provider receipt when it emits purchase.
  const payPath = "../src/public/leadgen/dynamic/l9/client/pay";
  const { buildPurchaseProps } = await import(payPath);
  const receipt = { amount: 0, currency: "usd", provider: "stripe", transactionId: "order-1", firstPurchase: "first" };
  const props = { plan_id: "basic", ...buildPurchaseProps(receipt, "walk") };
  expect(props).toMatchObject({ purchase_kind: "plan", first_purchase: "first" });
  expect(props).not.toHaveProperty("kind");
  b.purchase(props);
  expect(b.conversions()).toEqual([["event", "conversion", { send_to: "AW-1234/first-plan", transaction_id: "order-1", value: 0, currency: "USD" }]]);
  expect(b.tracks()).toEqual([["track", "purchase", { transaction_id: "order-1", value: 0, currency: "USD",
    items: [{ item_id: "basic", price: 0, quantity: 1 }], tax: 0, shipping: 0, is_new_customer: true }]]);
  expect(b.posts()).toMatchObject([{ cells: ["witness"], envelope: { props: { kind: "plan", purchase_kind: "plan", google_conversion: "sent" } } }]);
  expect(props).not.toHaveProperty("kind");

  b.purchase({ plan_id: "basic", ...buildPurchaseProps({ ...receipt, transactionId: "return", firstPurchase: "returning" }, "walk") });
  b.purchase({ ...props, transaction_id: "addon", purchase_kind: "addon", kind: "plan" });
  expect(b.conversions()).toHaveLength(1);
  expect(b.tracks()).toHaveLength(1);
  expect(b.posts()).toHaveLength(1);
});

it("forwards a picked item list and indexed overrides on a Google conversion", async () => {
  const b = await browser([{ k: "ads", c: "gads", e: "label", f: [
    pick("transaction_id", "transaction_id"), pick("items", "cart"), pick("items[0].quantity", "quantity"),
    pick("items[1].item_id", "plan_id"), pick("items[1].item_name", "plan_name"), pick("items[1].price", "price"),
  ] }]);
  b.purchase({ transaction_id: "order", cart: [{ item_id: "first", quantity: 3 }], quantity: 1, plan_id: "second", plan_name: "Walk", price: 0 });
  expect(b.conversions()).toEqual([["event", "conversion", {
    transaction_id: "order", send_to: "AW-1234/label",
    items: [{ item_id: "first", quantity: 1 }, { item_id: "second", item_name: "Walk", price: 0 }],
  }]]);
});

it("sends fixed numeric and boolean field selections with their SDK types and preserves zero", async () => {
  const fixed = (n: string, value: string): Field => ({ n, s: { const: value } });
  const fields = [pick("transaction_id", "transaction_id"), fixed("currency", "usd"), fixed("value", "0")];
  const b = await browser([
    { k: "ads", c: "gads", e: "label", f: fields },
    { k: "axon", c: "al", e: "purchase", f: [...fields, fixed("items[0].item_id", "sku"),
      fixed("items[0].price", "0"), fixed("items[0].quantity", "2"), fixed("shipping", "1.5"), fixed("tax", "0"), fixed("is_new_customer", "false")] },
  ]);
  b.purchase({ transaction_id: "zero" });
  expect(b.conversions()).toEqual([["event", "conversion", { transaction_id: "zero", send_to: "AW-1234/label", currency: "USD", value: 0 }]]);
  expect(b.tracks()).toEqual([["track", "purchase", { transaction_id: "zero", currency: "USD", value: 0,
    items: [{ item_id: "sku", price: 0, quantity: 2 }], shipping: 1.5, tax: 0, is_new_customer: false }]]);
});
