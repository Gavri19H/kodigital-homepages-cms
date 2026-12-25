import { readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import { projectCheckout, renderCheckoutSkeleton, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const source = { offer: "lgpo_01J00000000000000000000001" };
type Look = NonNullable<ReturnType<typeof projectCheckout>["props"]["pay_look"]>;
type Fields = Record<string, unknown>;
function checkout(look?: unknown) {
  return { type: "Checkout", props: { source, ...(look !== undefined && { pay_look: look }) } };
}

describe("Checkout payment look", () => {
  it("projects the registered logo and card-field paths independently, including explicit defaults", () => {
    const logos = KEYS_9A.find(key => key.id === "K9a-14")!;
    const fields = KEYS_9A.find(key => key.id === "K9a-19")!;
    expect(logos).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.card_brand_logos", drawnStart: true });
    expect(fields).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.card_fields", drawnStart: "Funnel default" });
    for (const [key, value] of [[logos, false], [logos, true], [fields, "funnel_default"], [fields, "boxed"], [fields, "filled"]] as const) {
      const look = { [key.path.split(".").pop()!]: value };
      const node = checkout(look);
      expect(validateCheckout(node)).toEqual([]);
      expect(projectCheckout(node)).toHaveProperty(key.path, value);
      expect(projectCheckout(node).props.pay_look).toStrictEqual(look);
    }
  });

  it("reports malformed groups and fields at their stored paths and projects only valid siblings", () => {
    for (const value of [true, null, [], "boxed"]) {
      expect(validateCheckout(checkout(value))).toMatchObject([{ path: "props.pay_look", message: expect.any(String) }]);
      expect(projectCheckout(checkout(value)).props).not.toHaveProperty("pay_look");
    }
    const node = checkout({ card_brand_logos: "false", card_fields: "raised", typo: true });
    expect(validateCheckout(node).map(issue => issue.path).sort()).toEqual([
      "props.pay_look.card_brand_logos", "props.pay_look.card_fields", "props.pay_look.typo",
    ]);
    expect(projectCheckout(node).props).not.toHaveProperty("pay_look");
    expect(projectCheckout(checkout({ card_brand_logos: false, card_fields: null })).props.pay_look)
      .toStrictEqual({ card_brand_logos: false });
  });

  it("keeps the legacy projection and skeleton when no card look was chosen", () => {
    const old = checkout();
    const saved = JSON.stringify(old);
    expect(validateCheckout(old)).toEqual([]);
    expect(JSON.stringify(projectCheckout(old))).toBe(JSON.stringify({ props: {
      mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: true },
      plans_look: "theme", price_shown: "per_day", source,
    } }));
    expect(renderCheckoutSkeleton(old)).toBe(renderCheckoutSkeleton(checkout({ card_brand_logos: false, card_fields: "funnel_default" })));
    expect(JSON.stringify(old)).toBe(saved);
  });
});

type RecordingStripe = {
  Stripe(key: string): { elements(settings: Fields): { create(kind: string, config: Fields): { mount(target: MiniNode): void } } };
  groups: Fields[];
  options: Record<string, Fields>;
  events: Map<string, (data: Fields) => void>;
};

// Use the existing private Stripe fixture without registering its tests a second time.
function loadStripeStub(): (trace: string[]) => RecordingStripe {
  const name = "dyn-l10-client-stripe.test.ts";
  const file = ts.createSourceFile(name, readFileSync(new URL(name, import.meta.url), "utf8"), ts.ScriptTarget.Latest);
  const stub = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "stripeStub");
  if (!stub) throw new Error("Missing stripeStub in " + name);
  const js = ts.transpileModule(stub.getText(file), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return runInNewContext(js + "\nstripeStub", { vi, queueMicrotask });
}

class PayNode extends MiniNode {
  get dataset() { return { lgDynId: this.getAttribute("data-lg-dyn-id") }; }
  get isConnected() { return this.closest("body") !== null; }
}

const stripeStub = loadStripeStub();
let built: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { built = await buildDynamicRuntime(); });

async function mountCheckout(look?: Look, { choice = false, provider = "stripe", mode = "buy", payText, funnelRoles, localRoles }: {
  choice?: boolean; provider?: "stripe" | "paypro"; mode?: "buy" | "one_tap"; payText?: string;
  funnelRoles?: Record<string, string>; localRoles?: Record<string, string>;
} = {}) {
  const document = miniDocument("<html><head></head><body></body></html>");
  document.readyState = "loading";
  document.createElement = tag => new PayNode(tag);
  const host = document.body!.appendChild(document.createElement("section"));
  host.setAttribute("data-lg-dyn-id", "buy-here");
  Object.assign(document.documentElement.style, funnelRoles);
  Object.assign(host.style, localRoles);
  function getComputedStyle(target: MiniNode) {
    return { getPropertyValue(name: string) {
      for (let node: MiniNode | null = target; node; node = node.parentNode) {
        if (Object.hasOwn(node.style, name)) return node.style[name];
      }
      return "";
    } };
  }
  const slot = host.appendChild(document.createElement("div"));
  const node = checkout(look);
  const target = projectCheckout({ ...node, props: { ...node.props, mode, ...(payText && { texts: { pay: payText } }) } });
  const sibling = projectCheckout(checkout({ card_brand_logos: true, card_fields: "boxed" }));
  const engine = {
    config: { quote_id: "quote", variant_label: "B", sections: [{ components: [
      { type: "Checkout", dyn_id: "another-part", ...sibling }, { type: "Checkout", dyn_id: "buy-here", ...target },
    ] }] },
    current: () => 0, sectionEl: () => null,
  };
  const sdk = stripeStub([]);
  const mounted: Record<string, MiniNode> = {};
  // Observe the actual iframe targets while keeping the fixture's options and ready events.
  function Stripe(key: string) {
    const sdkInstance = sdk.Stripe(key);
    return { ...sdkInstance, elements(settings: Fields) {
      const group = sdkInstance.elements(settings);
      return { ...group, create(kind: string, config: Fields) {
        const element = group.create(kind, config);
        return { ...element, mount(target: MiniNode) { mounted[kind] = target; element.mount(target); } };
      } };
    } };
  }
  const packUrl = (name: string) => "/lg/runtime/dyn/" + built.packs[name]!.file;
  const fetch = vi.fn(async (url: string) => {
    if (url !== "/lg/dyn/pay/prepare") throw new Error("Unexpected checkout request " + url);
    return Response.json({
      mode: "test", provider, identity: "app_account", productKind: mode === "buy" ? "subscription" : "one_time",
      productName: "Four weeks", amountCents: mode === "buy" ? 1234 : 1299, currency: "usd", publishableKey: "pk_test_mock",
      wallets: { apple_pay: true, google_pay: false, ...(choice && { layout: "choice" }) },
      stripePackUrl: packUrl("l10-stripe"), payproPackUrl: packUrl("l10-paypro"), addonPackUrl: packUrl("l10-addons"),
    }, { headers: { "X-Lg-Checkout-Pack": packUrl("l10-checkout"), "X-Lg-Form-Pack": packUrl("l10-form") } });
  });
  const events = new EventTarget();
  const sandbox = createContext({
    engine, document, fetch, Stripe, getComputedStyle, URL, URLSearchParams, CustomEvent, location: new URL("https://checkout.invalid/lg/quote"),
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
  });

  sandbox.window = sandbox;
  const runtime = runInContext(built.engine.js + "\nwindow.__LG_DYN__", sandbox);
  for (const name of ["l9-payment", "l10"]) runInContext(built.packs[name]!.js, sandbox);
  runtime.loadPack = async (url: string) => {
    const asset = Object.values(built.packs).find(pack => "/lg/runtime/dyn/" + pack.file === url);
    if (!asset) throw new Error("Missing fixture pack " + url);
    runInContext(asset.js, sandbox);
  };
  runtime.c("boot", engine);
  const pay = runInContext("engine.l9Payment", sandbox);
  pay.bindOffers({ setPaymentInFlight: vi.fn() });
  const base = pay.request({ offer: { id: source.offer }, ticket: "signed", currency: { code: "USD" } },
    { id: "plan", key: "monthly" }, { cents: 1234 }, engine.config, mode);
  const mount = vi.spyOn(runtime.payment, "mount");
  pay.mount(slot, runtime, engine, {}, source, base, Date.now(), 0, () => true, vi.fn(), {});
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(fetch.mock.calls).toEqual([["/lg/dyn/pay/prepare", expect.anything()]]);
  expect(mount).toHaveBeenCalledTimes(1);
  return { slot, sdk, mounted, base, request: mount.mock.calls[0]![1] };
}

describe("the mounted payment form", () => {
  it.each([
    ["legacy", undefined, undefined],
    ["Funnel default", { card_fields: "funnel_default", card_brand_logos: false }, undefined],
    ["Boxed", { card_fields: "boxed", card_brand_logos: false }, "stripe"],
    ["Filled", { card_fields: "filled", card_brand_logos: true }, "flat"],
    ["logos only", { card_brand_logos: true }, undefined],
  ] satisfies [string, Look | undefined, string | undefined][])("mounts %s from this Checkout's projected request", async (_label, look, theme) => {
    const { slot, sdk, mounted, base, request } = await mountCheckout(look);
    expect(structuredClone(request)).toStrictEqual({
      offerId: source.offer, planId: "plan", mode: "buy", ticket: "signed", amountCents: 1234,
      // contract B3, L9a-41
      currency: "USD", productKey: "monthly", variantLabel: "B", quote: "quote", emit_moments: true, checkoutSource: source.offer, ...(look && { look }),
    });
    if (!look) expect(request).toBe(base);
    const common = { mode: "subscription", amount: 1234, currency: "usd", paymentMethodCreation: "manual" };
    expect(structuredClone(sdk.groups)).toStrictEqual([
      { ...common, paymentMethodTypes: ["card"], ...(theme && { appearance: { theme } }) },
      { ...common, paymentMethodTypes: ["card", "link"] },
    ]);
    expect(structuredClone(sdk.options.payment)).toStrictEqual({
      wallets: { applePay: "never", googlePay: "never" },
      fields: { billingDetails: { name: "auto", email: "auto", phone: "auto", address: "if_required" } },
    });
    expect(mounted.expressCheckout).toBe(slot.querySelector(".lg-dyn-pay-express"));
    const card = slot.querySelector(".lg-dyn-pay-card")!;
    const row = slot.querySelector(".lg-dyn-pay-card-logos");
    if (look?.card_brand_logos) {
      expect(card.children).toEqual([row, mounted.payment]);
      expect(row!.children.map(badge => [badge.getAttribute("aria-label"), badge.textContent])).toEqual([
        ["Visa", "VISA"], ["Mastercard", ""], ["American Express", "AMEX"], ["Discover", "DISCOVER"],
      ]);
      expect(row!.children[1]!.children).toHaveLength(2);
    } else {
      expect(row).toBeNull();
      expect(mounted.payment).toBe(card);
    }
  });

  const light = { "--lg-dyn-role-card_background": "#f4f5f7", "--lg-dyn-role-text_primary": "#152238" };
  const dark = { "--lg-role-card_background": "#252631", "--lg-role-text_primary": "#f1f2f3" };
  it.each([
    ["boxed", light, undefined, { theme: "stripe", variables: { colorBackground: "#f4f5f7", colorText: "#152238" } }],
    ["filled", light, dark, { theme: "flat", variables: { colorBackground: "#252631", colorText: "#f1f2f3" } }],
    ["boxed", undefined, { "--lg-role-text_primary": "#152238" }, { theme: "stripe" }],
    ["funnel_default", light, dark, undefined],
  ] as const)("uses the available card theme colours for %s without styling wallets", async (card_fields, funnelRoles, localRoles, appearance) => {
    const { sdk } = await mountCheckout({ card_fields }, { funnelRoles, localRoles });
    const [card, wallet] = sdk.groups;
    if (appearance) expect(structuredClone(card?.appearance)).toStrictEqual(appearance);
    else expect(card).not.toHaveProperty("appearance");
    expect(wallet).not.toHaveProperty("appearance");
  });

  it("keeps the brand row with the card option when switching from a wallet, alongside authored button copy", async () => {
    const look: Look = { card_brand_logos: true, card_fields: "filled" };
    const { slot, request, mounted } = await mountCheckout(look, { choice: true, payText: "Make payment" });
    expect(request).toMatchObject({ look, texts: { pay: "Make payment" } });
    expect(slot.querySelector(".lg-dyn-pay-submit")?.textContent).toBe("Make payment");
    const card = slot.querySelector(".lg-dyn-pay-card")!;
    const row = slot.querySelector(".lg-dyn-pay-card-logos");
    expect(card.style.display).toBe("none");
    const pick = slot.querySelectorAll("input").find(input => input.value === "card")!;
    pick.checked = true;
    pick.fire("change");
    expect(card.style.display).toBe("");
    expect(card.children).toEqual([row, mounted.payment]);
  });

  it("replaces the branded card field on a Stripe load retry without duplicating the logos", async () => {
    const { slot, sdk, mounted } = await mountCheckout({ card_brand_logos: true, card_fields: "boxed" });
    const first = mounted.payment;
    sdk.events.get("payment:loaderror")!({});
    const retry = slot.querySelector(".lg-dyn-pay-retry")!;
    expect(retry.hidden).toBe(false);
    retry.click();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(mounted.payment).not.toBe(first);
    const rows = slot.querySelectorAll(".lg-dyn-pay-card-logos");
    expect(rows).toHaveLength(1);
    expect(slot.querySelector(".lg-dyn-pay-card")?.children).toEqual([rows[0], mounted.payment]);
    expect(sdk.groups.filter(group => Object.hasOwn(group, "appearance")).map(group => group.appearance))
      .toEqual([{ theme: "stripe" }, { theme: "stripe" }]);
  });

  it.each([
    ["paypro", "buy", "Pay $12.34"], // S0-0362 (2)
    ["stripe", "one_tap", "Your total is now $12.99. Choose the offer again to confirm this amount."],
  ] as const)("preserves the %s %s UI when card look is stored", async (provider, mode, expectedText) => {
    const baseline = await mountCheckout(undefined, { provider, mode });
    const result = await mountCheckout({ card_brand_logos: true, card_fields: "filled" }, { provider, mode });
    const rendered = mode === "buy" ? ".lg-dyn-pay-submit" : '[role="alert"]';
    expect(baseline.slot.querySelector(rendered)?.textContent).toBe(expectedText);
    expect(result.slot.innerHTML).toBe(baseline.slot.innerHTML);
    expect(result.sdk.groups).toEqual([]);
  });
});
