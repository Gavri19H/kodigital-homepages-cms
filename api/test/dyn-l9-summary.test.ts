// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { productPrice, type OfferAnswer, type OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import type { CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const plan: OfferProduct = {
  key: "monthly", id: "lgpi_monthly", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999, first_cents: 1499,
};
const walk: OfferAnswer = {
  offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
  currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
  products: [plan], applied: { sale: "winter" }, arm: "fixed", ticket: "fixture-ticket",
  price_lists: [{ id: "lgpr_winter", key: "winter", name: "Winter walk", kind: "sale",
    items: [{ product: plan.key, price_cents: 1169 }] }],
};

type Settings = Pick<CheckoutProps, "texts" | "items" | "show_save_line">;
type Part = { kind: "line" | "discount" | "total"; amount: string } | "save";
const client = "../src/public/leadgen/dynamic/l9/client/";
const { buildSummaryLines } = await vi.importActual<{
  buildSummaryLines(answer: OfferAnswer, product: OfferProduct, price: ReturnType<typeof productPrice>, settings: Settings): [Part, string][];
}>(client + "summary");
const { checkoutPart } = await vi.importActual<{
  checkoutPart(parent: MiniNode, part: Part | "summary", text?: string): MiniNode;
}>(client + "style");

// Use the same price, variable substitution point, and DOM writer as the Checkout pack.
function summary(settings: Settings = {}, answer = walk, product = plan) {
  const doc = miniDocument("");
  vi.stubGlobal("document", doc);
  const box = checkoutPart(doc.createElement("div"), "summary");
  const rows = buildSummaryLines(answer, product, productPrice(answer, product), settings);
  for (const [part, line] of rows) checkoutPart(box, part, line.replace(/\{\{v:goal\}\}/g, "walking"));
  return box;
}
afterEach(() => vi.unstubAllGlobals());

it("renders each charge as a label and amount, followed by the full authored saving line", () => {
  const box = summary({
    items: { monthly: { summary_name: "Plan for {{v:goal}}" } }, show_save_line: true,
    texts: { total: "Due for {{v:goal}}:", save_line: "Save {amount} ({%}) on {{v:goal}}" },
  });
  const pairs = box.children.slice(0, 3).map(row => [
    row.querySelector("[data-l9-label]")?.textContent, row.querySelector("[data-l9-amount]")?.textContent,
  ]);
  expect(pairs).toEqual([
    ["Plan for walking", "$29.99"], ["Winter walk discount (61%)", "−$18.30"], ["Due for walking:", "$11.69"],
  ]);
  expect(box.querySelectorAll("[data-l9-line]")).toEqual(box.children.slice(0, 2));
  expect(box.querySelector("[data-l9-discount]")).toBe(box.children[1]);
  expect(box.querySelector("[data-l9-total]")).toBe(box.children[2]);
  expect(box.querySelector("[data-l9-save]")?.textContent).toBe("Save $18.30 (61%) on walking");
});

it("right-aligns amounts and savings and paints the discount amount with the theme's error role", async () => {
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("document", doc);
  await vi.importActual(client + "pack-layout");
  const css = doc.head!.textContent;
  function declarations(selector: string): string {
    return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      .filter(([, selectors]) => selectors!.split(",").some(item => item.trim() === selector))
      .map(rule => rule[2]).join(";");
  }
  for (const selector of ["[data-l9-amount]", "[data-l9-save]"]) {
    expect(declarations(selector)).toMatch(/text-align:\s*(?:end|right)/);
  }
  for (const selector of ["[data-l9-discount] [data-l9-amount]", "[data-l9-save]"]) {
    expect(declarations(selector)).toContain("color:var(--lg-dyn-ink-checkout-discount,var(--lg-role-error,var(--lg-dyn-role-error)))");
  }
});

it.each([
  ["Oferta {list} ({%}) -{amount}", "-$18.30"],
  ["{amount} Oferta {list} ({%})", "$18.30"],
  ["Oferta {list} ({%}) ({amount})", "($18.30)"],
  ["Oferta {list} ({%})", "−$18.30"], // Saved before the amount placeholder was offered.
])("uses the operator's discount amount in %s", (pattern, expected) => {
  const box = summary({ texts: { discount_line: pattern } });
  const row = box.querySelector("[data-l9-discount]");
  expect(row?.querySelector("[data-l9-label]")?.textContent).toBe("Oferta Winter walk (61%)");
  expect(row?.querySelector("[data-l9-amount]")?.textContent).toBe(expected);
  expect(row?.textContent.match(/\$[\d,.]+/g)).toEqual(["$18.30"]);
});

it("names the introductory discount when a first price wins without a price list", () => {
  const box = summary({ show_save_line: true }, { ...walk, applied: {} });
  expect(box.textContent).toContain("Introductory discount (50%)");
  expect(box.querySelector("[data-l9-discount]")?.querySelector("[data-l9-amount]")?.textContent).toBe("−$15.00");
  expect(box.querySelector("[data-l9-total]")?.querySelector("[data-l9-amount]")?.textContent).toBe("$14.99");
  expect(box.querySelector("[data-l9-save]")?.textContent).toBe("You save $15.00 (50%)");
});

it("gives a saved default label the introductory wording and keeps the authored sign", () => {
  const box = summary({ texts: { discount_line: "{list} discount ({%}) -{amount}" } }, { ...walk, applied: {} });
  const row = box.querySelector("[data-l9-discount]")!;
  expect(row.querySelector("[data-l9-label]")?.textContent).toBe("Introductory discount (50%)");
  expect(row.querySelector("[data-l9-amount]")?.textContent).toBe("-$15.00");
});

it("keeps introductory copy editable and converts every amount at the display rate, including zero", () => {
  const product: OfferProduct = { ...plan, first_cents: 0 };
  const currency = { code: "USD", display: "JPY", rate: 155, decimals: 0 };
  const answer = { ...walk, products: [product], applied: {}, currency };
  const box = summary({ texts: { discount_line: "{list} 初回割引 ({%}) -{amount}" } }, answer, product);
  const yen = new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" });
  expect(box.querySelector("[data-l9-discount]")?.querySelector("[data-l9-label]")?.textContent).toBe("初回割引 (100%)");
  expect(box.querySelectorAll("[data-l9-amount]").map(el => el.textContent)).toEqual([
    yen.format(29.99 * 155), "-" + yen.format(29.99 * 155), yen.format(0),
  ]);
  expect(box.querySelector("[data-l9-save]")).toBeNull();
});
