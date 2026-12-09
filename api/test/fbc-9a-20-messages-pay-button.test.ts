// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { paymentText, paymentTextDefaults, type PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// The model as merged before K9a-20 (L9a-20): absent must stay byte-identical.
const BASE = "b100cac3";
const api = fileURLToPath(new URL("../", import.meta.url));
let before: typeof model;
let beforeInspector: { html(): string; script: string };
beforeAll(async () => {
  const inspector = await build({
    stdin: { resolveDir: api + "src/admin/leadgen/dynamic/l9", sourcefile: "inspector.ts", loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/src/admin/leadgen/dynamic/l9/inspector.ts"], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const exported = { exports: {} as { checkoutInspector: { html(): string; script: string } } };
  runInNewContext(inspector.outputFiles[0]!.text, { module: exported, exports: exported.exports, URL, Intl, console });
  beforeInspector = exported.exports.checkoutInspector;
  const result = await build({
    stdin: { resolveDir: api + "src/public/leadgen/dynamic/l9", sourcefile: "model.ts", loader: "ts",
      contents: execFileSync("git", ["show", BASE + ":api/src/public/leadgen/dynamic/l9/model.ts"], { cwd: api, encoding: "utf8" }) },
    bundle: true, platform: "node", format: "cjs", write: false,
  });
  const module = { exports: {} as typeof model };
  runInNewContext(result.outputFiles[0]!.text, { module, exports: module.exports, URL, Intl });
  before = module.exports;
});
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l9]);
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

// Catalogue part-checkout Messages (binding design). Titles are "<label> (<rows>)"; the first group is open.
const CATALOGUE_GROUPS: [string, string[]][] = [
  ["Buttons and labels", ["Pay button", "Pay button with amount", "While paying", "Try again button", "Secure line",
    "Checkout not showing? link", "Check again button", "Wallet choice", "Card choice"]],
  ["Card and bank problems", ["Card declined", "Payment did not go through", "Bank did not approve", "Bank return not verified",
    "Choose the plan from the bank check", "Wallet not on this device", "Total changed"]],
  ["Loading problems", ["Prices did not load", "Prices: retry button", "No offer available", "Payment form did not load",
    "Secure checkout did not open", "Could not prepare payment", "Card form unavailable", "Could not resume payment",
    "Could not save for a bank return"]],
  ["Account problems", ["Email missing", "Not signed in", "Sign-in not valid", "Account not verified", "Account check failed",
    "Account not prepared", "Already a member", "Status check failed"]],
  ["Plan and price problems", ["Plan no longer exists", "Plan not available", "Plan did not load", "Offer not available",
    "Selection not valid", "Total not confirmed (plan)", "Total not confirmed", "Discount not applied", "Membership not started"]],
  ["Busy, please wait", ["Checkout already running", "Too many tries", "Try in a moment", "Could not start checkout",
    "Could not replace the old checkout", "Attempt replaced", "Membership not active yet", "Membership can no longer finish",
    "Checkout not confirmed", "Purchase status unknown"]],
  ["PayPro", ["Choose the plan from PayPro", "PayPro waiting", "PayPro declined", "PayPro not confirmed yet", "PayPro pending",
    "PayPro order on hold", "PayPro order on hold, with number", "Another checkout open", "PayPro: already a member"]],
  ["Add-on messages", ["Already owned", "Sign in to add", "No saved card", "Declined", "Not confirmed", "Check your account",
    "Bank result not verified", "Total changed", "Total changed (PayPro)", "Saved card can’t be used"]],
];
const CATALOGUE = "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/lanes/FINAL/catalogue/specs/60-offers.js";

it.skipIf(!existsSync(CATALOGUE))("copies the catalogue's message groups and labels exactly", () => {
  const source = readFileSync(CATALOGUE, "utf8").match(/var MSG60 = (\{[\s\S]*?\n\});/)![1]!;
  const groups = runInNewContext("(" + source + ")") as Record<string, [string, string][]>;
  expect(Object.values(groups).map(rows => rows.map(([label]) => label))).toEqual(CATALOGUE_GROUPS.map(([, labels]) => labels));
});

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
type Node = { type: string; question_id?: string; props: Record<string, unknown> };
const checkout = (props: Record<string, unknown>): Node => ({ type: "Checkout", question_id: "walk_checkout", props: { source: { offer }, ...props } });

// The real Checkout inspector HTML and script, run on the mini DOM like dyn-l9-inspector.test.ts.
function mount(previous = false) {
  const group = previous ? beforeInspector : dynInspectorGroups().find(entry => entry.key === "checkout" && entry.lane === "l9")!;
  const document = miniDocument("<body>" + (previous
    ? '<div data-dyn-group="checkout">' + group.html() + "</div>" : studioDynInspectorPanels().content) + "</body>");
  const register = vi.fn<(key: string, impl: { populate(node: Node, root: MiniNode): void; collect(node: Node, root: MiniNode): void }) => void>();
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
  const window = { __LG_STUDIO_DYN__: { group: register }, location };
  const fetch = async () => Response.json({ auctions: [], offers: [{ id: offer, name: "Walk", products: [], price_lists: [], provider: "stripe", mode: "test" }] });
  runInNewContext("(function () {\n" + group.script + "\n}());", { document, window, location, URLSearchParams, URL, Event, fetch });
  const root = document.querySelector('[data-dyn-group="checkout"]')!;
  const impl = register.mock.calls[0]![1];
  return { root, populate: (node: Node) => impl.populate(node, root), collect: (node: Node) => impl.collect(node, root) };
}
const groupsOf = (root: MiniNode) => root.querySelectorAll("details").filter(el => el.hasAttribute("data-l9-messages"));
const labelOf = (root: MiniNode, field: MiniNode) => root.querySelector('label[for="' + field.id + '"]')!.textContent.trim();

it("shows the payment messages in the catalogue's groups, labelled by when they show, with today's text as placeholder", () => {
  const { root } = mount();
  const groups = groupsOf(root);
  expect(groups.map(group => group.querySelector("summary")!.textContent)).toEqual(
    CATALOGUE_GROUPS.map(([title, labels]) => `${title} (${labels.length})`));
  expect(groups.map(group => group.hasAttribute("open"))).toEqual(CATALOGUE_GROUPS.map((_, index) => index === 0));
  expect(groups.map(group => group.getAttribute("data-l9-mode-only"))).toEqual([...Array(7).fill(null), "one_tap"]);
  groups.forEach((group, index) => {
    expect(group.querySelectorAll("textarea").map(field => labelOf(root, field))).toEqual(CATALOGUE_GROUPS[index]![1]);
  });
  // Every stored payment text has exactly one row, and no raw key name is visible anywhere in the editor.
  const fields = groups.flatMap(group => group.querySelectorAll("textarea"));
  for (const [key, placeholder] of Object.entries(paymentTextDefaults)) {
    const id = "l9-payment-" + key.replace(/_/g, "-");
    expect(fields.filter(field => field.id === id), key).toHaveLength(1);
    expect(root.querySelector("#" + id)!.getAttribute("placeholder")).toBe(placeholder);
  }
  for (const key of ["load_error", "retry", "no_offer"]) expect(fields.some(field => field.id === "l9-" + key.replace(/_/g, "-"))).toBe(true);
  const visible = root.querySelectorAll("label,summary,legend").map(el => el.textContent);
  for (const key of Object.keys(paymentTextDefaults).filter(key => key.includes("_"))) {
    expect(visible.filter(text => text.includes(key)), key).toEqual([]);
  }
  expect(visible).not.toContain("Payment wording");
});

it("writes nothing new when a stored checkout is opened and saved, and clearing a field removes only that key", () => {
  const { root, populate, collect } = mount();
  const stored = checkout({
    mode: "buy", texts: { pay: "Pagar", declined: "Rechazado", load_error: "Sin precios", paypro_hold: "En espera", addon_owned: "Ya lo tienes" },
    show_save_line: true,
  });
  const original = structuredClone(stored);
  populate(stored);
  expect((root.querySelector("#l9-payment-declined") as MiniNode & { value: string }).value).toBe("Rechazado");
  collect(stored);
  expect(stored).toEqual(original);
  // The grouped editor collects exactly what the folded editor collected, byte for byte (same order too).
  const previous = mount(true);
  const old = structuredClone(original);
  previous.populate(old);
  previous.collect(old);
  expect(JSON.stringify(stored)).toBe(JSON.stringify(old));
  (root.querySelector("#l9-payment-declined") as MiniNode & { value: string }).value = "";
  collect(stored);
  expect(stored.props.texts).toEqual({ pay: "Pagar", load_error: "Sin precios", paypro_hold: "En espera", addon_owned: "Ya lo tienes" });
});

it("stores the Pay button look at the registered key K9a-20 and keeps old records byte-identical", () => {
  const key = KEYS_9A.find(entry => entry.id === "K9a-20")!;
  expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.pay_look.pay_button", drawnStart: "Full width, large" });
  for (const value of ["funnel_default", "full_width_large"]) {
    const node = checkout({ pay_look: { pay_button: value } });
    expect(model.validateCheckout(node)).toEqual([]);
    expect(model.projectCheckout(node)).toHaveProperty(key.path, value);
  }
  const bad = checkout({ pay_look: { pay_button: "huge", card_fields: "boxed" } });
  expect(model.validateCheckout(bad)).toEqual([{ path: "props.pay_look.pay_button", code: "invalid_checkout_setting",
    message: "Choose Funnel default or Full width, large for the Pay button." }]);
  expect(model.projectCheckout(bad).props.pay_look).toStrictEqual({ card_fields: "boxed" });
  for (const props of [{}, { pay_look: { card_brand_logos: false } }, { pay_look: { messages_show: "box_above_form" }, mode: "one_tap" }]) {
    const node = checkout(props);
    expect(JSON.stringify(model.validateCheckout(node))).toBe(JSON.stringify(before.validateCheckout(node)));
    expect(JSON.stringify(model.projectCheckout(node))).toBe(JSON.stringify(before.projectCheckout(node)));
    expect(model.renderCheckoutSkeleton(node)).toBe(before.renderCheckoutSkeleton(node));
  }
});

type Look = NonNullable<ReturnType<typeof model.projectCheckout>["props"]["pay_look"]>;
const { createPayUI } = await vi.importActual<{
  createPayUI(el: MiniNode, text: PaymentText, look?: Look): { pay: MiniNode; showError(message: string, retry?: () => void): void };
}>("../src/public/leadgen/dynamic/l10/client/ui");
function payButton(stored: Record<string, unknown>) {
  const document = Object.assign(miniDocument(""), { title: "Walk" });
  vi.stubGlobal("document", document);
  const slot = document.root.appendChild(new MiniNode("div"));
  const ui = createPayUI(slot, paymentText(), model.projectCheckout(checkout(stored)).props.pay_look);
  ui.showError("Declined", () => undefined);
  return { pay: ui.pay.style.cssText, retry: slot.querySelector(".lg-dyn-pay-retry")!.style.cssText };
}

it("draws Full width, large in theme sizes and leaves Funnel default, absent and Try again as today", () => {
  const today = payButton({});
  expect(payButton({ pay_look: { pay_button: "funnel_default" } })).toEqual(today);
  const large = payButton({ pay_look: { pay_button: "full_width_large" } });
  expect(large.retry).toBe(today.retry);
  expect(large.pay).toBe(today.pay + ";inline-size:100%;min-block-size:var(--lg-space-xxl);font-size:1.125em");
  expect(large.pay).not.toMatch(/\d+px|#[0-9a-f]{3,8}\b/i);
});
