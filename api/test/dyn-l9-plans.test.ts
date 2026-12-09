// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { MiniNode, miniDocument, type MiniDocument } from "./helpers/mini-dom";

const membership: OfferProduct = {
  key: "four_week", id: "four", name: "4-Week", kind: "subscription", addon: false,
  interval: { unit: "week", count: 4 }, regular_cents: 2999,
};
const guide: OfferProduct = {
  key: "guide", id: "once", name: "Walking guide", kind: "one_time", addon: false,
  interval: { unit: "once", count: 1 }, regular_cents: 1200,
};
const walk: OfferAnswer = {
  offer: { id: "walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products: [membership, guide],
  price_lists: [{ key: "winter", id: "winter", kind: "sale", name: "Winter", label: "SAVE {%}",
    items: [{ product: membership.key, price_cents: 1169 }, { product: guide.key, price_cents: 0 }] }],
  applied: { sale: "winter" }, arm: "fixed", ticket: "fixture",
};
const props = {
  source: { offer: "walk" }, show: { plans: true, summary: false, payment: false, guarantee: false },
  mode: "buy", plans_look: "theme", price_shown: "per_day", most_popular: membership.key,
  items: { guide: { note: "For {{v:goal}}", badge: "Guide included", media: "/guide", media_alt: "Guide cover" } },
} satisfies CheckoutProps;

class PlanElement extends MiniNode {
  onclick?: () => void;
  onkeydown?: (event: { key: string; preventDefault(): void }) => void;
  tabIndex?: number;
  alt?: string;
  src?: string;
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
}
type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };
type PlanSettings = Partial<CheckoutProps>;
const client = "../src/public/leadgen/dynamic/l9/client/";
const { renderPlans } = await vi.importActual<{
  renderPlans(host: PlanElement, settings: PlanSettings, state: State, variant: string, format: (value: string) => string): void;
}>(client + "plans");
const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
let visit = 0;
let document: MiniDocument;
beforeEach(() => {
  document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PlanElement(tag);
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", new URL("https://example.invalid/walk"));
  initOfferPage("quote-" + ++visit);
});
afterEach(() => vi.unstubAllGlobals());

describe("Checkout layout styles", () => {
  async function rules() {
    vi.resetModules();
    await vi.importActual(client + "pack-layout");
    const styles = await vi.importActual<{
      installOneTapStyle(): void;
    }>(client + "style");
    styles.installOneTapStyle();
    const css = document.head!.textContent;
    return (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors!.split(",").some(part => part.trim() === selector))
      .map(([, , declarations]) => declarations!.replace(/\s+/g, "")).join(";");
  }

  it("lays out List plans in rows with a selected dot, pill badge and prominent unit amount", async () => {
    const style = await rules();
    expect(style(".l9-list .l9-row")).toContain("display:flex");
    expect(style("[aria-checked=true] .l9-dot::after")).toMatch(/background[^;]*var\(--lg-/);
    expect(style("[data-l9-badge]")).toContain("border-radius:var(--lg-radius-full)");
    expect(style(".l9-list [data-l9-unit] > b")).toMatch(/font-size:(?:[1-9][\d.]*em|var\(--lg-)/);
  });

  // Review-4 MINOR-1: "RECOMMENDE/D FOR YOU" at 1280 in the 3-card layout.
  it("wraps a card's ribbon only at spaces and centres a long word on the card", async () => {
    const style = await rules();
    expect(style(".l9-cards [data-l9-popular]")).toContain("overflow-wrap:normal");
    expect(style(".l9-cards .l9-row")).toContain("justify-content:center");
    expect(style(".l9-cards [data-l9-popular]")).not.toMatch(/color|background|font/);
  });

  it("keeps the tab buttons on one line and stacks the exclusive-offer prices at the right", async () => {
    const style = await rules();
    expect(style(".l9-tabs")).toContain("flex-wrap:nowrap");
    expect(style("[data-l9-mode=one_tap] .l9-amount .l9-prices")).toContain("flex-direction:column");
  });

  it("resolves theme selection and crossed-price choices for the layout pack", async () => {
    const choices: Record<string, string> = { plans: "tabs", selected: "filled", crossed: "strike_colour" };
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (property: string) => choices[property.slice("--lg-dyn-checkout-".length)] ?? "",
    }));
    const { installStyle } = await vi.importActual<{ installStyle(): string }>(client + "style");
    expect(installStyle()).toBe("tabs");
    expect(document.documentElement.getAttribute("data-l9-selected")).toBe("filled");
    expect(document.documentElement.getAttribute("data-l9-crossed-look")).toBe("strike_colour");
    const declarations = await rules();
    expect(declarations("[data-l9-crossed-look=strike_colour] [data-l9-crossed]"))
      .toContain("color:var(--l9-filled-crossed,var(--lg-dyn-ink-checkout-card-crossed,var(--lg-dyn-checkout-crossed-colour)))");
  });
});

function mount(look: "list" | "cards" | "tabs", overrides: PlanSettings = {}) {
  const host = new PlanElement("div");
  host.dataset.l9Look = look;
  const state: State = { key: "walk", answer: walk, views: new Map() };
  function draw() {
    host.textContent = "";
    renderPlans(host, { ...props, ...overrides }, state, "A", text => text.replace("{{v:goal}}", "walking"));
  }
  state.views.set(host, draw);
  draw();
  return host;
}
function control(host: MiniNode, key: string): PlanElement {
  const node = host.querySelector('[data-l9-plan="' + key + '"]');
  expect(node).not.toBeNull();
  return node as PlanElement;
}

describe("Checkout plan layouts", () => {
  it("renders the popular strip above the List row and puts the sale and unit prices in separate columns", () => {
    const host = mount("list");
    const plan = control(host, membership.key);
    expect(plan.getAttribute("role")).toBe("radio");
    expect(plan.getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector("[role=radiogroup]")?.getAttribute("aria-label")).toBe("Plans");
    expect(plan.children[0]?.textContent).toBe("Most popular");
    const row = plan.children[1]!;
    expect(row.querySelector(".l9-dot")?.getAttribute("aria-hidden")).toBe("true");
    const info = row.querySelector(".l9-info")!;
    expect(info.querySelector("[data-l9-name]")?.textContent).toBe("4-Week");
    expect(info.querySelector("[data-l9-badge]")?.textContent).toBe("SAVE 61%");
    const prices = info.querySelector(".l9-prices")!;
    expect(prices.children.map(node => node.textContent)).toEqual(["$29.99", "→", "$11.69"]);
    expect(prices.querySelector("[data-l9-crossed]")?.tagName).toBe("S");
    expect(prices.querySelector(".l9-arrow")?.getAttribute("aria-hidden")).toBe("true");
    const rate = row.querySelector(".l9-amount")!.querySelector("[data-l9-unit]")!;
    expect(rate.children.map(node => node.textContent)).toEqual(["$0.42", "per day"]);
    expect(rate.children[0]?.tagName).toBe("B");
  });

  it("renders the chosen weekly amount under the operator's unit and accessible plan-picker labels", () => {
    const host = mount("list", { price_shown: "per_week", texts: {
      unit: "par semaine de {{v:goal}}", plans_label: "Formules de {{v:goal}}",
    } });
    expect(host.querySelector("[role=radiogroup]")?.getAttribute("aria-label")).toBe("Formules de walking");
    const rate = control(host, membership.key).querySelector("[data-l9-unit]")!;
    expect(rate.children.map(node => node.textContent)).toEqual(["$2.92", "par semaine de walking"]);
    const weekly = mount("list", { price_shown: "per_week" });
    expect(control(weekly, membership.key).querySelector("[data-l9-unit]")?.textContent).toContain("per week");
  });

  it("gives the total its own amount column for total pricing and one-time prices, including a free offer", () => {
    for (const [shown, product, amount] of [["total", membership, "$11.69"], ["per_day", guide, "$0.00"]] as const) {
      const plan = control(mount("list", { price_shown: shown }), product.key);
      const column = plan.querySelector(".l9-amount");
      expect(column?.querySelector("[data-l9-price]")?.textContent).toBe(amount);
      expect(plan.querySelectorAll("[data-l9-price]")).toHaveLength(1);
      expect(plan.querySelector("[data-l9-unit]")).toBeNull();
    }
  });

  it("keeps card prices, sale labels and radio selection when an arrow chooses another plan", () => {
    const host = mount("cards", { picked_first: guide.key });
    const plan = control(host, membership.key);
    expect(plan.querySelector("[data-l9-badge]")?.textContent).toBe("SAVE 61%");
    expect(plan.querySelector("[data-l9-crossed]")?.textContent).toBe("$29.99");
    expect(plan.querySelector("[data-l9-price]")?.textContent).toBe("$11.69");
    expect(plan.querySelector("[data-l9-unit]")?.textContent).toContain("per day");
    expect(plan.querySelector("[data-l9-popular]")?.textContent).toBe("Most popular");
    expect(control(host, guide.key).getAttribute("aria-checked")).toBe("true");
    control(host, guide.key).onkeydown!({ key: "ArrowRight", preventDefault: vi.fn() });
    const picked = control(host, membership.key);
    expect(picked.getAttribute("aria-checked")).toBe("true");
    expect(picked.focused).toBe(true);
  });

  it("places the one-tap cover, plan copy, operator badge and price in the exclusive-offer row", () => {
    const host = mount("cards", { mode: "one_tap", most_popular: guide.key });
    const plan = control(host, guide.key);
    const ribbons = plan.children[0]!;
    expect(ribbons.className).toBe("l9-ribbons");
    expect(ribbons.querySelector("[data-l9-popular]")?.textContent).toBe("Most popular");
    expect(ribbons.querySelector("[data-l9-badge]")?.textContent).toBe("Guide included");
    const row = plan.querySelector(".l9-row")!;
    expect(row.children[0]?.className).toBe("l9-dot");
    const image = row.querySelector("img") as PlanElement;
    expect(image).toMatchObject({ src: "/guide", alt: "Guide cover" });
    const info = row.querySelector(".l9-info")!;
    expect(info.querySelector("[data-l9-name]")?.textContent).toBe("Walking guide");
    expect(info.querySelector("[data-l9-note]")?.textContent).toBe("For walking");
    const prices = row.querySelector(".l9-amount")!.querySelector(".l9-prices")!;
    expect(prices.children.map(node => node.textContent)).toEqual(["$0.00", "$12.00"]);
    expect(prices.querySelector("[data-l9-crossed]")?.tagName).toBe("S");
    expect(row.children.indexOf(image)).toBeLessThan(row.children.indexOf(info));
  });

  it("shows only tab names in one tablist and switches the labelled details panel and keyboard focus", () => {
    const host = mount("tabs", { texts: { plans_label: "Choose {{v:goal}}" } });
    const tablist = host.querySelector("[role=tablist]")!;
    expect(tablist?.getAttribute("aria-label")).toBe("Choose walking");
    expect(tablist.children.map(tab => tab.textContent)).toEqual(["4-Week", "Walking guide"]);
    expect(tablist.querySelector("[data-l9-price]")).toBeNull();
    const first = control(tablist, membership.key);
    expect(first.getAttribute("role")).toBe("tab");
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(first.tabIndex).toBe(0);
    const panel = host.querySelector("[role=tabpanel]")!;
    expect(host.children.indexOf(panel)).toBeGreaterThan(host.children.indexOf(tablist));
    expect(panel.id).toBeTruthy();
    expect(first.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(first.id);
    expect(panel.querySelector("[data-l9-price]")?.textContent).toBe("$11.69");
    expect(panel.querySelector("[data-l9-popular]")?.textContent).toBe("Most popular");
    const second = control(tablist, guide.key);
    expect(second.getAttribute("aria-selected")).toBe("false");
    expect(second.tabIndex).toBe(-1);
    expect(second.getAttribute("aria-controls")).toBe(panel.id);
    second.onclick!();
    const picked = control(host, guide.key);
    expect(picked.getAttribute("aria-selected")).toBe("true");
    expect(picked.focused).toBe(true);
    expect(control(host, membership.key).tabIndex).toBe(-1);
    const afterPick = host.querySelector("[role=tabpanel]")!;
    expect(afterPick.getAttribute("aria-labelledby")).toBe(picked.id);
    expect(afterPick.querySelector("[data-l9-note]")?.textContent).toBe("For walking");
    expect(host.querySelectorAll("[data-l9-price]").map(node => node.textContent)).toEqual(["$0.00"]);
    const preventDefault = vi.fn();
    picked.onkeydown!({ key: "ArrowRight", preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(control(host, membership.key).focused).toBe(true);
    expect(host.querySelectorAll("[data-l9-price]").map(node => node.textContent)).toEqual(["$11.69"]);
  });

  it("links tabs to the panel in their own Checkout when the same product appears twice on a page", () => {
    const one = mount("tabs");
    const two = mount("tabs");
    const first = control(one, membership.key);
    const second = control(two, membership.key);
    expect(first.id).toBeTruthy();
    expect(first.id).not.toBe(second.id);
    expect(first.getAttribute("aria-controls")).not.toBe(second.getAttribute("aria-controls"));
    second.onkeydown!({ key: "End", preventDefault: vi.fn() });
    expect(control(two, guide.key).focused).toBe(true);
    expect(control(one, guide.key).focused).toBe(false);
    control(two, guide.key).onkeydown!({ key: "Home", preventDefault: vi.fn() });
    expect(control(two, membership.key).focused).toBe(true);
  });
});
