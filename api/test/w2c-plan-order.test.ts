// @vitest-environment node
// W2-C (1): walk screen 38 stores its plans as 1, 4, 12 week; the visitor saw 4, 1, 12 (the offer's own order).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

// Checkout q_mxdxc7fw_ckdf props as published on /lg/walk (2026-12-10), unchanged.
const stored = {
  mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme",
  price_shown: "per_day", source: { auction: "lga_01M99E4Z152QH9MCMA25KBGB7C" },
  products: ["1_week", "4_week", "12_week"], picked_first: "4_week", most_popular: "12_week",
  picked_first_by_variant: [{ label: "B", product: "12_week" }],
  items: { "4_week": { note: "Balanced commitment", note_when: { versions: ["B"], other_than: "12_week" }, note_hide: ["exit", "code"] } },
  show_save_line: false,
} as const;
const plan = (key: string, name: string, count: number, cents: number): OfferProduct => ({
  key, id: "id_" + key, name, kind: "subscription", addon: false, interval: { unit: "week", count }, regular_cents: cents,
});
// The offer lists 4-Week first (its own product order), as the live drive drew it.
const answer: OfferAnswer = {
  offer: { id: "walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
  products: [plan("4_week", "4-Week", 4, 2999), plan("1_week", "1-Week", 1, 1599), plan("12_week", "12-Week", 12, 7790)],
  price_lists: [], applied: {}, arm: "fixed", ticket: "fixture",
} as OfferAnswer;

class PlanElement extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
}
const client = "../src/public/leadgen/dynamic/l9/client/";
beforeEach(() => {
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PlanElement(tag);
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", new URL("https://example.invalid/walk"));
});
afterEach(() => vi.unstubAllGlobals());

it("draws the plans in the stored order 1, 4, 12 week, not the offer's 4, 1, 12", async () => {
  const { renderPlans } = await vi.importActual<{
    renderPlans(host: never, settings: never, state: never, variant: string, format: (text: string) => string): void;
  }>(client + "plans");
  const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
  initOfferPage("walk-order");
  const host = new PlanElement("div");
  host.dataset.l9Look = "list";
  const state = { key: "walk", answer, views: new Map() };
  renderPlans(host as never, stored as never, state as never, "A", text => text);
  const drawn = host.querySelectorAll("[data-l9-plan]").map(node => node.getAttribute("data-l9-plan"));
  expect(drawn).toEqual(["1_week", "4_week", "12_week"]);
  // Picked first still follows the stored choice, not the first drawn row.
  expect(host.querySelector('[data-l9-plan="4_week"]')?.getAttribute("aria-checked")).toBe("true");
});

it("keeps the offer order when no list is stored, and ignores stored keys the offer does not sell", async () => {
  const { shownPlans } = await vi.importActual<{
    shownPlans(products: OfferProduct[], props: { products?: string[] }): OfferProduct[];
  }>(client + "plans");
  expect(shownPlans(answer.products, {}).map(p => p.key)).toEqual(["4_week", "1_week", "12_week"]);
  expect(shownPlans(answer.products, { products: ["12_week", "gone", "1_week", "12_week"] }).map(p => p.key))
    .toEqual(["12_week", "1_week"]);
});
