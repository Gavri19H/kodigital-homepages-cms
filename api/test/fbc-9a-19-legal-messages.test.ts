// @vitest-environment node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import { productPrice, type OfferAnswer, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { paymentText, type PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { funnelTabTitle } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The model as merged before K9a-16/K9a-21 (L9a-19): absent must stay byte-identical.
const BASE = "3cb3b035";
const api = fileURLToPath(new URL("../", import.meta.url));
let before: typeof model;
beforeAll(async () => {
  const result = await build({
    stdin: { resolveDir: api + "src/public/leadgen/dynamic/l9", sourcefile: "model.ts", loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/src/public/leadgen/dynamic/l9/model.ts"], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const module = { exports: {} as typeof model };
  runInNewContext(result.outputFiles[0]!.text, { module, exports: module.exports, URL, Intl });
  before = module.exports;
});
afterEach(() => vi.unstubAllGlobals());

const OFFER = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const LEGAL = "By subscribing, you authorise {site name} to charge you according to the terms until you cancel.";
const checkout = (props: Record<string, unknown>) => ({ type: "Checkout", props: { source: { offer: OFFER }, ...props } });
type Look = NonNullable<ReturnType<typeof model.projectCheckout>["props"]["pay_look"]>;

it("stores the legal line and the message place at the registered keys K9a-16 and K9a-21", () => {
  const legal = KEYS_9A.find(key => key.id === "K9a-16")!;
  const place = KEYS_9A.find(key => key.id === "K9a-21")!;
  expect(legal).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.legal_line_above" });
  expect(place).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.messages_show" });
  for (const [key, value] of [[legal, LEGAL], [legal, ""], [place, "under_pay_button"], [place, "box_above_form"]] as const) {
    const look = { [key.path.split(".").pop()!]: value };
    const node = checkout({ pay_look: look });
    expect(model.validateCheckout(node)).toEqual([]);
    expect(model.projectCheckout(node)).toHaveProperty(key.path, value);
    expect(model.projectCheckout(node).props.pay_look).toStrictEqual(look);
  }
});

it("refuses a long or non-text legal line and an unknown message place, keeping valid siblings", () => {
  const node = checkout({ pay_look: { legal_line_above: "x".repeat(201), messages_show: "top", card_fields: "boxed" } });
  expect(model.validateCheckout(node)).toEqual([
    { path: "props.pay_look.legal_line_above", code: "invalid_checkout_setting", message: "Enter text up to 200 characters long." },
    { path: "props.pay_look.messages_show", code: "invalid_checkout_setting",
      message: "Choose Under the Pay button or In a box above the form." },
  ]);
  expect(model.projectCheckout(node).props.pay_look).toStrictEqual({ card_fields: "boxed" });
  expect(model.validateCheckout(checkout({ pay_look: { legal_line_above: 7 } })).map(issue => issue.path))
    .toEqual(["props.pay_look.legal_line_above"]);
  expect(model.validateCheckout(checkout({ pay_look: { legal_line_above: "x".repeat(200) } }))).toEqual([]);
});

it("keeps validate, project and the Studio skeleton byte-identical when neither is stored", () => {
  for (const props of [
    {}, { pay_look: { card_brand_logos: true } }, { pay_look: { card_fields: "filled" }, mode: "one_tap" },
    { show: { plans: false, summary: true, payment: true, guarantee: false }, texts: { pay: "Join" } },
  ]) {
    const node = checkout(props);
    expect(JSON.stringify(model.validateCheckout(node))).toBe(JSON.stringify(before.validateCheckout(node)));
    expect(JSON.stringify(model.projectCheckout(node))).toBe(JSON.stringify(before.projectCheckout(node)));
    expect(model.renderCheckoutSkeleton(node)).toBe(before.renderCheckoutSkeleton(node));
  }
});

// The real browser modules run against the mini DOM, the same way fbc-9a-03 drives them.
const l9 = "../src/public/leadgen/dynamic/l9/client/";
const l10 = "../src/public/leadgen/dynamic/l10/client/";
type Part = "save" | { kind: string; amount: string };
type PayUI = {
  express: MiniNode; payment: MiniNode; pay: MiniNode;
  showError(message: string, retry?: () => void): void; clearError(): void; showTotal(message: string): void;
};
const { createPayUI } = await vi.importActual<{ createPayUI(el: MiniNode, text: PaymentText, look?: Look): PayUI }>(l10 + "ui");
const { methodChoice } = await vi.importActual<{ methodChoice(ui: PayUI, text: PaymentText): PayUI }>(l10 + "choice");
const { checkoutPart } = await vi.importActual<{ checkoutPart(parent: MiniNode, part: string | Part, text?: string): MiniNode }>(l9 + "style");
const { buildSummaryLines } = await vi.importActual<{
  buildSummaryLines(answer: OfferAnswer, product: OfferProduct, price: ReturnType<typeof productPrice>, props: object): [Part, string][];
}>(l9 + "summary");

const plan: OfferProduct = {
  id: "lgpi_four", key: "4_week", name: "4-week plan", kind: "subscription", addon: false,
  regular_cents: 2999, interval: { unit: "week", count: 4 },
};
const walk: OfferAnswer = {
  offer: { id: OFFER, name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: [plan],
  price_lists: [{ id: "lgpr_walk", key: "walk", name: "Walk sale", kind: "sale", items: [{ product: plan.key, price_cents: 1169 }] }],
  applied: { sale: "walk" }, arm: "fixed", ticket: "fixture",
};

// A projected Checkout drawn the way the pack draws it: summary, then the payment slot.
function page(stored: Record<string, unknown>, siteName: string | null = "Harbour & Pine", choice = false) {
  const document = Object.assign(miniDocument(""), { title: "" });
  vi.stubGlobal("document", document);
  const resolved = makeResolved();
  resolved.site_branding = siteName === null ? undefined
    : { site_name: siteName, logo_url: null, tagline: null, legal_links: [], trust_logos: null };
  document.title = funnelTabTitle(resolved, "walk.example");
  const props = model.projectCheckout(checkout(stored)).props;
  const host = document.root.appendChild(new MiniNode("div"));
  const summary = checkoutPart(host, "summary");
  for (const [part, label] of buildSummaryLines(walk, plan, productPrice(walk, plan), props)) checkoutPart(summary, part, label);
  const slot = checkoutPart(host, "pay");
  const text = paymentText();
  const plain = createPayUI(slot, text, props.pay_look);
  const ui = choice ? methodChoice(plain, text) : plain;
  return { host, summary, slot, ui, text, form: slot.querySelector(".lg-dyn-pay-form")! };
}
const classes = (node: MiniNode) => node.children.map(child => child.className);
// Markup plus each node's inline style, which innerHTML does not carry on the mini DOM.
const drawn = (node: MiniNode): unknown => node.nodeType === 3 ? node.text
  : [node.tagName, [...node.attrs], { ...node.style }, node.childNodes.map(drawn)];

it.each([
  ["Harbour & Pine", "Harbour & Pine"],
  ["North Hill Studio", "North Hill Studio"],
  [null, "walk.example"],
] as const)("shows the legal line directly above Pay with this site's name (%s)", (siteName, shown) => {
  const { form, ui } = page({ pay_look: { legal_line_above: LEGAL } }, siteName);
  const legal = form.querySelector(".lg-dyn-pay-legal")!;
  expect(legal.textContent).toBe(`By subscribing, you authorise ${shown} to charge you according to the terms until you cancel.`);
  const order = classes(form);
  expect(order.indexOf("lg-dyn-pay-legal")).toBe(order.indexOf("lg-dyn-pay-submit") - 1);
  expect(ui.pay.parentNode).toBe(form);
  expect(legal.style.cssText).toContain("var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))");
});

it("writes the legal line as text, never markup", () => {
  const { form } = page({ pay_look: { legal_line_above: "<img src=x onerror=alert(1)> {site_name}" } });
  const legal = form.querySelector(".lg-dyn-pay-legal")!;
  expect(legal.children).toHaveLength(0);
  expect(legal.textContent).toBe("<img src=x onerror=alert(1)> Harbour & Pine");
});

it("draws today's form when nothing is stored, and the same form for Under the Pay button", () => {
  const today = page({});
  expect(today.form.querySelector(".lg-dyn-pay-legal")).toBeNull();
  expect(classes(today.slot)).toEqual(["lg-dyn-pay-form"]);
  expect(classes(today.form)).toEqual([
    "lg-dyn-pay-express", "lg-dyn-pay-card", "lg-dyn-pay-total", "lg-dyn-pay-status", "lg-dyn-pay-submit", "lg-dyn-pay-feedback",
  ]);
  const under = page({ pay_look: { messages_show: "under_pay_button", legal_line_above: "" } });
  expect(drawn(under.slot)).toEqual(drawn(today.slot));
});

it.each([false, true])("puts the messages in a box above the form, clear of Total today (choice layout: %s)", choice => {
  const { host, summary, slot, ui, text, form } = page({ pay_look: { messages_show: "box_above_form", legal_line_above: LEGAL } }, "Harbour & Pine", choice);
  expect(classes(slot)).toEqual(["lg-dyn-pay-feedback", "lg-dyn-pay-form"]);
  expect(form.querySelector(".lg-dyn-pay-feedback")).toBeNull();
  const box = slot.children[0]!;
  expect(box.hidden).toBe(true);
  const retry = vi.fn();
  ui.showError(text("declined"), retry);
  expect(box.hidden).toBe(false);
  expect(box.querySelector('[role="alert"]')!.textContent).toBe(text("declined"));
  expect(box.style.cssText).toContain("border:1px solid var(--lg-role-error,var(--lg-dyn-role-error))");
  expect(box.style.cssText).toContain("margin-block-start:var(--lg-space-md)");
  // "Total today" stays in the summary, which comes before the payment slot; the message never joins it.
  expect(host.children.indexOf(summary)).toBeLessThan(host.children.indexOf(slot));
  expect(summary.querySelector("[data-l9-total]")!.textContent).toBe("Total today:$11.69");
  expect(summary.querySelector('[role="alert"]')).toBeNull();
  // The legal line still sits directly above Pay, also after the method-choice layout reorders the form.
  const order = classes(form);
  expect(order.indexOf("lg-dyn-pay-legal")).toBe(order.indexOf("lg-dyn-pay-submit") - 1);
  (box.querySelector(".lg-dyn-pay-retry") as MiniNode & { click(): void }).click();
  expect(retry).toHaveBeenCalledTimes(1);
  expect(box.hidden).toBe(true);
});

it("keeps the message place of a checkout that does not store it (PayPro and add-on forms call without a look)", () => {
  const { slot } = page({});
  const document = Object.assign(miniDocument(""), { title: "Harbour & Pine" });
  vi.stubGlobal("document", document);
  const bare = document.root.appendChild(new MiniNode("div"));
  createPayUI(bare, paymentText());
  expect(bare.childNodes.map(drawn)).toEqual(slot.childNodes.map(drawn));
});
