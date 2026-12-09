import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { isTerminalPaidCheckout, projectCheckout, renderCheckoutSkeleton, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const source = { offer: "lgpo_01J00000000000000000000001" };
const checkoutId = "lgs_01J00000000000000000000001";
const nextId = "lgs_01J00000000000000000000002";
const destination = "lgs_01J00000000000000000000003";
const choice = { after_payment: { after_payment_go: destination } };
function checkout(settings: Record<string, unknown> = {}) {
  return { type: "Checkout", question_id: "pay", props: { source, ...settings } };
}

describe("After payment go to", () => {
  it("publishes only the registered screen choice and reports unknown fields at their stored path", () => {
    const key = KEYS_9A.find(entry => entry.id === "K9a-25")!;
    expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.after_payment.after_payment_go" });
    expect(key).not.toHaveProperty("drawnStart");
    const node = checkout(choice);
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node)).toHaveProperty(key.path, destination);

    const extra = checkout({ after_payment: { ...choice.after_payment, url: "/thanks" } });
    expect(validateCheckout(extra)).toMatchObject([{ path: "props.after_payment.url", message: expect.stringMatching(/unrecognized/) }]);
    expect(projectCheckout(extra).props.after_payment).toStrictEqual(choice.after_payment);
  });

  it("requires a section public id when the group is stored", () => {
    for (const group of [null, [], destination, {}, { after_payment_go: null }, { after_payment_go: 1 },
      { after_payment_go: "next" }, { after_payment_go: source.offer }, { after_payment_go: destination.slice(0, -1) }]) {
      const node = checkout({ after_payment: group });
      const malformedGroup = group === null || Array.isArray(group) || typeof group !== "object";
      expect(validateCheckout(node)).toMatchObject([{
        path: malformedGroup ? "props.after_payment" : "props.after_payment.after_payment_go",
        message: expect.stringMatching(/choose a screen/i),
      }]);
      expect(projectCheckout(node).props).not.toHaveProperty("after_payment");
    }
  });

  it("keeps the legacy projection bytes and renders the same skeleton with either routing setting", () => {
    const node = checkout();
    const saved = JSON.stringify(node);
    expect(validateCheckout(node)).toEqual([]);
    expect(JSON.stringify(projectCheckout(node))).toBe(JSON.stringify({ props: {
      mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: true },
      plans_look: "theme", price_shown: "per_day", source,
    } }));
    expect(renderCheckoutSkeleton(node)).toBe(renderCheckoutSkeleton(checkout(choice)));
    expect(JSON.stringify(node)).toBe(saved);
  });
});

class PaymentElement extends MiniNode {
  get dataset() { return { lgDynId: this.getAttribute("data-lg-dyn-id") }; }
  get isConnected() { return this.closest("body") !== null; }
}

describe("a successful payment on the projected Checkout", () => {
  beforeAll(() => registerDynamicLanes([l9]));
  afterAll(__resetDynamicRegistryForTests);
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { mode: "buy", settings: choice, expected: [destination] },
    { mode: "buy", settings: {}, expected: [] },
    { mode: "one_tap", settings: choice, expected: [] },
  ] as const)("continues once for $mode with $settings", async ({ mode, settings, expected }) => {
    const node = checkout({ mode, ...settings });
    expect(validateCheckout(node)).toEqual([]);
    const component = toPublicComponent(node);
    expect(component.props).toStrictEqual(projectCheckout(node).props);
    const engine = {
      config: { quote_id: "quote", variant_label: "A", sections: [
        { section_public_id: checkoutId, components: [component] },
        { section_public_id: nextId, components: [] },
        { section_public_id: destination, components: [] },
      ] },
      current: () => 0, next: vi.fn(), goTo: vi.fn(),
    };
    const doc = miniDocument("<body></body>");
    doc.createElement = tag => new PaymentElement(tag);
    const slot = doc.createElement("div");
    slot.setAttribute("data-lg-dyn-id", component.dyn_id);
    doc.body!.appendChild(slot);
    const saved = new Map<string, string>();
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
    });

    const receipt = { transactionId: `tx-${mode}-${expected[0] ?? "next"}`, amount: 12, currency: "usd", provider: "stripe" } as const;
    const runtime = { emit: vi.fn(), payment: { mount: vi.fn<PaymentHost["mount"]>(
      (_host, _req, callbacks) => callbacks.success(receipt),
    ) } };
    const request = { mode, quote: engine.config.quote_id, offerId: source.offer, planId: "plan", productKey: "monthly",
      ticket: "fixture", amountCents: 1200, currency: "USD", variantLabel: "A", emit_moments: false };
    // The visitor module is type-checked in tsconfig.runtime.json. Exercise it here with the Node DOM.
    const pay = await vi.importActual<{
      bindPaymentOffers(offers: { setPaymentInFlight(): void }): void;
      mountPayment(slot: MiniNode, client: typeof runtime, api: typeof engine, state: object, offer: typeof source,
        req: typeof request, receivedAt: number, index: number, entered: () => boolean, redraw: () => void,
        facts: Record<string, unknown>): void;
    }>("../src/public/leadgen/dynamic/l9/client/pay");
    pay.bindPaymentOffers({ setPaymentInFlight: vi.fn() });
    pay.mountPayment(slot, runtime, engine, {}, source, request, Date.now(), 0, () => true, vi.fn(), { offer_id: source.offer });
    expect(runtime.payment.mount).toHaveBeenCalledOnce();
    expect(engine.next.mock.calls).toEqual([expected]);
    expect(engine.goTo).not.toHaveBeenCalled();
    if (mode === "buy") {
      expect(runtime.emit).toHaveBeenCalledExactlyOnceWith("purchase", {
        offer_id: source.offer, transaction_id: receipt.transactionId, amount: 12, currency: "USD",
        provider: "stripe", plan_key: "monthly", purchase_kind: "plan",
      });
      expect(JSON.parse(saved.get("lg_dyn_l9_purchase:quote")!)).toStrictEqual({ ...receipt, currency: "USD", planKey: "monthly" });
    }
  });
});

describe("Nothing after payment", () => {
  const first = { page: "funnel", pageId: 1, displayMode: "screen" } as const;
  const last = { ...first, pageId: 2 };
  const legacy = { ...first, pageId: null };
  const paid = projectCheckout(checkout()).props;

  it.each([{}, choice])("flags a paid last page with %j, even with later slots and pop-ups", settings => {
    const sections = [first, last, { ...last }, { ...first, page: "popup" }, { ...first, displayMode: "popup" }] as const;
    expect(isTerminalPaidCheckout(projectCheckout(checkout(settings)).props, sections, 1)).toBe(true);
  });

  it("clears the warning when a non-popup page follows, including on legacy and shared routes", () => {
    expect(isTerminalPaidCheckout(paid, [first, { ...first }, last], 0)).toBe(false);
    expect(isTerminalPaidCheckout(paid, [legacy, { ...legacy }], 0)).toBe(false);
    expect(isTerminalPaidCheckout(paid, [legacy, { ...legacy }], 1)).toBe(true);
    expect(isTerminalPaidCheckout(paid, [{ ...first, page: "shared" }, first], 0)).toBe(false);
  });

  it("excludes a hidden payment form, a one-tap add-on and a Checkout outside the screen route", () => {
    const paymentOff = projectCheckout(checkout({ show: { payment: false } })).props;
    const oneTap = projectCheckout(checkout({ mode: "one_tap", ...choice })).props;
    expect(isTerminalPaidCheckout(paymentOff, [last], 0)).toBe(false);
    expect(isTerminalPaidCheckout(oneTap, [last], 0)).toBe(false);
    expect(isTerminalPaidCheckout(paid, [{ ...last, displayMode: "popup" }], 0)).toBe(false);
    expect(isTerminalPaidCheckout(paid, [], 0)).toBe(false);
  });
});
