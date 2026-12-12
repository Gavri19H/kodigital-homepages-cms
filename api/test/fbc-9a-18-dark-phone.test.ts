// @vitest-environment node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { parse } from "postcss";
import { afterEach, assert, beforeAll, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { FUNNEL_TOKEN_ROLES, type FunnelTokenRole } from "../src/public/leadgen/designs/theme";
import { productPrice, type OfferAnswer, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import * as model from "../src/public/leadgen/dynamic/l9/model";
import { computedStyle, parseDom, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";

// The model as it was merged before K9a-18 (contract A9/C5, L9a-18): absent must stay byte-identical.
const BASE = "ad7e13c0";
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
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const OFFER = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const checkout = (props: Record<string, unknown>) => ({ type: "Checkout", props: { source: { offer: OFFER }, ...props } });
const STORED = [
  {},
  { show: { plans: true, summary: true, payment: false, guarantee: false }, show_save_line: true },
  { mode: "one_tap", plans_look: "list", texts: { discount_line: "{list} ({%})" }, plan_cards_look: { ribbon_colour: "accent" } },
  { show: { plans: false, summary: true, payment: true, guarantee: true }, price_shown: "total", pay_look: { card_fields: "boxed" } },
];

it("reads the colour from the registered key K9a-18", () => {
  const key = KEYS_9A.find(entry => entry.id === "K9a-18");
  expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.summary_look.discount_save_colour" });
  expect(key!.path.split(".").slice(1)).toEqual(["summary_look", "discount_save_colour"]);
});

it("accepts each of the 14 theme colours and refuses a free colour", () => {
  expect(FUNNEL_TOKEN_ROLES).toHaveLength(14);
  for (const colour of FUNNEL_TOKEN_ROLES) {
    const node = checkout({ summary_look: { discount_save_colour: colour } });
    expect(model.validateCheckout(node)).toEqual([]);
    expect(model.projectCheckout(node).props.summary_look).toEqual({ discount_save_colour: colour });
  }
  for (const colour of ["#ff0000", "red", "", 3, null]) {
    const node = checkout({ summary_look: { discount_save_colour: colour } });
    expect(model.validateCheckout(node)).toEqual([{
      path: "props.summary_look.discount_save_colour", code: "invalid_checkout_setting", message: "Choose a theme colour.",
    }]);
    expect(model.projectCheckout(node).props).not.toHaveProperty("summary_look");
  }
  expect(model.validateCheckout(checkout({ summary_look: "error" })).map(issue => issue.path)).toEqual(["props.summary_look"]);
  expect(model.validateCheckout(checkout({ summary_look: { colour: "error" } })).map(issue => issue.path))
    .toEqual(["props.summary_look.colour"]);
});

it("keeps validate, project and the Studio skeleton byte-identical when the colour is absent", () => {
  for (const props of STORED) {
    const node = checkout(props);
    expect(JSON.stringify(model.validateCheckout(node))).toBe(JSON.stringify(before.validateCheckout(node)));
    expect(JSON.stringify(model.projectCheckout(node))).toBe(JSON.stringify(before.projectCheckout(node)));
    expect(model.renderCheckoutSkeleton(node)).toBe(before.renderCheckoutSkeleton(node));
    // A stored colour never touches the parts the checkout shows.
    const coloured = checkout({ ...props, summary_look: { discount_save_colour: "brand_primary" } });
    expect(model.projectCheckout(coloured).props.show).toEqual(model.projectCheckout(node).props.show);
    expect(model.renderCheckoutSkeleton(coloured)).toBe(model.renderCheckoutSkeleton(node));
  }
});

it("still stores payment on for a new Checkout from the library tile (A1)", () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const tile = dynLibraryTiles().find(entry => entry.defaultType === "Checkout");
  assert.isDefined(tile, "Checkout library tile");
  const node = { type: tile.defaultType, props: { ...tile.defaultProps, source: { offer: OFFER } } };
  expect(model.validateCheckout(node)).toEqual([]);
  expect(model.projectCheckout(node).props.show.payment).toBe(true);
  expect(tile.defaultProps).not.toHaveProperty("summary_look");
});

// The real summary writer, the real layout sheet and the real per-part installer the pack calls.
const plan: OfferProduct = {
  key: "monthly", id: "lgpi_monthly", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999, first_cents: 1499,
};
const walk: OfferAnswer = {
  offer: { id: OFFER, name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [plan], applied: { sale: "winter" }, arm: "fixed", ticket: "fixture-ticket",
  price_lists: [{ id: "lgpr_winter", key: "winter", name: "Winter walk", kind: "sale", items: [{ product: plan.key, price_cents: 1169 }] }],
};
type Part = { kind: "line" | "discount" | "daily" | "total"; amount: string } | "save";
interface Style {
  installCheckoutLayout(): void;
  installOneTapStyle(): void;
  installPlanBadgeStyle(): void;
  installPlanCardStyle(host: MiniNode): void;
  installPlanLookStyle(): void;
  installDiscountColour(host: MiniNode, colour: import("../src/public/leadgen/designs/colour").FunnelColour | undefined): void;
  checkoutPart(parent: MiniNode, part: Part | "summary", text?: string): MiniNode;
}
interface Summary {
  buildSummaryLines(answer: OfferAnswer, product: OfferProduct, price: ReturnType<typeof productPrice>,
    props: ReturnType<typeof model.projectCheckout>["props"]): [Part, string][];
}
const client = "../src/public/leadgen/dynamic/l9/client/";

async function page(...stored: Record<string, unknown>[]) {
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const style = await vi.importActual<Style>(client + "style");
  const { buildSummaryLines } = await vi.importActual<Summary>(client + "summary");
  style.installCheckoutLayout();
  const layout = doc.head!.innerHTML;
  for (const [index, props] of stored.entries()) {
    const projected = model.projectCheckout(checkout({ show_save_line: true, ...props })).props;
    const host = doc.body!.appendChild(doc.createElement("div"));
    host.setAttribute("id", "checkout-" + index);
    style.installDiscountColour(host, projected.summary_look?.discount_save_colour);
    const box = style.checkoutPart(host, "summary");
    for (const [part, line] of buildSummaryLines(walk, plan, productPrice(walk, plan), projected)) style.checkoutPart(box, part, line);
  }
  return { doc, layout, style };
}

function paint(doc: MiniDocument) {
  const rules: Rule[] = [];
  parse(doc.head!.textContent).walkRules(rule => {
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value); });
    rules.push({ selectors: rule.selectors.map(s => s.replace(/\[([\w-]+)=([\w-]+)\]/g, '[$1="$2"]')), decls });
  });
  const tree = parseDom(doc.body!.innerHTML);
  return (selector: string) => {
    const el = tree.find(node => specIfMatches(selector, node, tree) !== null);
    expect(el, selector).toBeDefined();
    return computedStyle(rules, el!, tree).get("color")?.value;
  };
}
const role = (key: FunnelTokenRole) => "var(--lg-role-" + key + ",var(--lg-dyn-role-" + key + "))";
const THEME_DISCOUNT = "var(--lg-dyn-ink-checkout-discount," + role("error") + ")";
const LINES = (index: number) => [`#checkout-${index} [data-l9-discount] [data-l9-amount]`, `#checkout-${index} [data-l9-save]`];

it("keeps today's discount and save colour and stylesheet when the part stores no colour", async () => {
  const { doc, layout } = await page({});
  expect(doc.head!.innerHTML).toBe(layout);
  expect(doc.head!.querySelectorAll("style")).toHaveLength(1);
  expect(doc.body!.querySelector("[data-l9-discount-colour]")).toBeNull();
  const color = paint(doc);
  for (const selector of LINES(0)) expect(color(selector)).toBe(THEME_DISCOUNT);
  expect(color("#checkout-0 [data-l9-total] [data-l9-amount]")).toBeUndefined();
});

it.each(["brand_primary", "success"] as const)("paints this checkout's discount and save lines with %s only", async colour => {
  const { doc, layout } = await page({ summary_look: { discount_save_colour: colour } }, {});
  // The layout sheet stays the same text; the colour lives in a sheet of its own, scoped to the part.
  expect(doc.head!.innerHTML.startsWith(layout)).toBe(true);
  expect(doc.getElementById("lg-l9-discount-" + colour)?.textContent).toBe(
    `[data-l9-discount-colour="${colour}"] [data-l9-discount] [data-l9-amount],[data-l9-discount-colour="${colour}"] [data-l9-save]{color:${role(colour)}}`,
  );
  const color = paint(doc);
  for (const selector of LINES(0)) expect(color(selector)).toBe(role(colour));
  for (const selector of LINES(1)) expect(color(selector)).toBe(THEME_DISCOUNT);
});

it("installs one sheet per colour when several checkouts share it", async () => {
  const { doc } = await page(
    { summary_look: { discount_save_colour: "accent" } }, { summary_look: { discount_save_colour: "accent" } },
    { summary_look: { discount_save_colour: "text_primary" } },
  );
  expect(doc.head!.querySelectorAll("style").map(sheet => sheet.getAttribute("id"))).toEqual([
    null, "lg-l9-discount-accent", "lg-l9-discount-text_primary",
  ]);
  const color = paint(doc);
  for (const selector of [...LINES(0), ...LINES(1)]) expect(color(selector)).toBe(role("accent"));
  for (const selector of LINES(2)) expect(color(selector)).toBe(role("text_primary"));
});

it("leaves no fixed colour or fixed width in any checkout stylesheet (dark themes, phones)", async () => {
  const { doc, style } = await page({ summary_look: { discount_save_colour: "error" } });
  const host = doc.body!.firstChild!;
  style.installOneTapStyle();
  style.installPlanBadgeStyle();
  style.installPlanCardStyle(host);
  style.installPlanLookStyle();
  const sheets = doc.head!.querySelectorAll("style");
  expect(sheets).toHaveLength(6);
  const css = sheets.map((sheet: MiniNode) => sheet.textContent).join("\n");
  // Colours come from theme roles only, so a dark theme recolours every text, field and button.
  expect(css.match(/#[0-9a-f]{3,8}\b|\b(?:white|black|rgba?|hsla?)\b/gi)).toBeNull();
  const colours: string[] = [];
  parse(css).walkDecls(/^(?:color|background|background-color|border-color)$/, decl => { colours.push(decl.value); });
  for (const value of colours) expect(value, value).toMatch(/var\(--|^(?:none|inherit)$/);
  // Nothing is sized wider than a phone: no fixed pixel width or minimum width on any rule.
  expect(css.match(/(?:^|[;{])(?:min-)?(?:width|inline-size):\s*\d+px/gm)).toBeNull();
});
