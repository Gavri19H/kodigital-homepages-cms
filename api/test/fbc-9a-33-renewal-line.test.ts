import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { findUnknownCodes } from "../src/public/leadgen/dynamic/l1/codes";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import type { OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, renderCheckoutSkeleton, RENEWAL_LINE_TOKENS, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const checkout = (props: Record<string, unknown> = {}) => ({ type: "Checkout", props: {
  source: { offer }, price_shown: "total", picked_first: "four", ...props,
} });
const walkPrefix = "We've applied the discount to your first plan. Afterwards, your subscription will auto-renew at the full price of ";
const walkLine = walkPrefix + RENEWAL_LINE_TOKENS[0].value + " every " + RENEWAL_LINE_TOKENS[1].value + " until you cancel.";

let answer: OfferAnswer, yenAnswer: OfferAnswer;
beforeAll(async () => {
  const db = createDb();
  try {
    const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "renewal-line-fixture" };
    const quote = "lgq_renewal";
    const quoteId = db.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
      VALUES (?, 'Walk', 'walk', '[]')`).run(quote).lastInsertRowid;
    const sectionId = db.prepare(`INSERT INTO leadgen_sections
      (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES ('lgs_renewal', 'Plans', 'walk', 'walk', 'Plans', ?)`).run(JSON.stringify({ components: [checkout()] })).lastInsertRowid;
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(quoteId, sectionId);
    const offerId = db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, settings_json) VALUES (?, 'Walk', 'stripe', ?)")
      .run(offer, JSON.stringify({ currency: { code: "USD", show: "visitor", rates: [{ country: "JP", currency: "JPY", rate: 155 }] } })).lastInsertRowid;
    // Like dyn-l8-public, project stored rows, including billing intervals saved by older editors.
    // The four- and twelve-week prices are the Walk stand-ins from dyn-l9-price.
    const insert = db.prepare(`INSERT INTO leadgen_dyn_products
      (product_offer_id, public_id, key, name, kind, interval_unit, interval_count, regular_cents, first_cents, renews_into_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const [key, unit, count, regular, first, target] of [
      ["four", "week", 4, 2999, 1169, null], ["twelve", "week", 12, 7790, 2999, null],
      ["trial", "week", 1, 1590, 499, "four"], ["guide", "once", 1, 1200, null, null],
      ["month", "month", 1, 3999, 999, "retired"], ["quarter", "month", 3, 6000, null, null],
    ] as const) {
      insert.run(offerId, "lgpi_" + key, key, key, unit === "once" ? "one_time" : "subscription", unit, count, regular, first, target);
    }
    async function resolve(country: string) {
      const result = await resolveCheckoutOffer(bindings, bindings.DB, {
        quote, source: { offer }, visitor: "walk_visitor", cf: { country },
      }, new Date(), "public");
      if (result.status !== 200) throw new Error("Public offer failed with status " + result.status);
      return result.body;
    }
    answer = await resolve("US");
    yenAnswer = await resolve("JP");
  } finally {
    db.close();
  }
});

class PlanElement extends MiniNode {
  onclick?: () => void;
  dataset: Record<string, string> = {};
}
type Props = ReturnType<typeof projectCheckout>["props"];
type State = { key: string; answer: OfferAnswer; views: Map<PlanElement, () => void> };
type Format = (text: string) => string;
const client = "../src/public/leadgen/dynamic/l9/client/";
const { renderPlans } = await vi.importActual<{
  renderPlans(host: PlanElement, props: Props, state: State, variant: string, format: Format): void;
}>(client + "plans");
const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
let visit = 0;
afterEach(() => vi.unstubAllGlobals());

function mount(template?: string, settings: Record<string, unknown> = {}, source = answer, format: Format = text => text) {
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new PlanElement(tag);
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", { search: "" });
  initOfferPage("renewal-" + ++visit);
  const host = new PlanElement("div");
  document.body!.appendChild(host);
  const props = projectCheckout(checkout({
    ...(template !== undefined && { plan_cards_look: { line_under_button: template } }), ...settings,
  })).props;
  host.dataset.l9Look = props.plans_look === "theme" ? "cards" : props.plans_look;
  host.dataset.l9PanelId = "walk-panel";
  const state: State = { key: offer, answer: source, views: new Map() };
  const draw = () => {
    host.textContent = "";
    renderPlans(host, props, state, "A", format);
  };
  state.views.set(host, draw);
  draw();
  const button = (key: string) => (host.querySelectorAll("button") as PlanElement[]).find(el => el.dataset.l9Plan === key)!;
  return { host, button, tap: (key: string) => button(key).onclick!(), line: () => host.querySelector("[data-l9-renewal]") };
}

it("exports both picker choices and projects only authored text within the Checkout copy limit", () => {
  expect(RENEWAL_LINE_TOKENS).toEqual([{ value: "{renews_at}", label: "Renews at" }, { value: "{period}", label: "Period" }]);
  expect(projectCheckout(checkout()).props).not.toHaveProperty("plan_cards_look");
  for (const text of ["", walkLine, "a".repeat(200)]) {
    const look = Object.freeze({ line_under_button: text, size: "compact" });
    const node = checkout({ plan_cards_look: look });
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node).props.plan_cards_look).toEqual(look);
  }
  for (const value of [null, 12, "a".repeat(201)]) {
    const node = checkout({ plan_cards_look: { line_under_button: value, size: "compact" } });
    expect(validateCheckout(node)).toEqual([{ path: "props.plan_cards_look.line_under_button",
      code: "invalid_checkout_setting", message: "Enter text up to 200 characters long." }]);
    expect(projectCheckout(node).props.plan_cards_look).toEqual({ size: "compact" });
  }
});

it("previews the authored line below the Studio plan placeholders before an offer is available", () => {
  const copy = "For <members> & guests: {renews_at} every {period}";
  const preview = (props: Record<string, unknown>) => miniDocument(renderCheckoutSkeleton(checkout(props)));
  expect(preview({}).querySelector("[data-l9-preview-renewal]")).toBeNull();
  const group = preview({ plan_cards_look: { line_under_button: copy } }).querySelector('[data-l9-preview-part="plans"]')!;
  const line = group.querySelector("[data-l9-preview-renewal]")!;
  expect(group.children.at(-1)).toBe(line);
  expect(line.children).toHaveLength(0);
  expect(line.textContent).toBe(copy);
});

it.each(["cards", "list", "tabs"])("puts one renewal line below the %s picker and redraws it on a plan tap", plans_look => {
  const settings = { plans_look, products: ["four", "twelve"] };
  const legacy = mount(undefined, settings);
  expect(legacy.line()).toBeNull();
  const { host, line, tap, button } = mount(walkLine, settings);
  expect(host.querySelectorAll("[data-l9-renewal]")).toHaveLength(1);
  expect(host.children.at(-1)).toBe(line());
  expect(line()!.tagName).toBe("SMALL");
  expect(line()!.getAttribute("style")).toContain("text-align:center");
  expect(line()!.getAttribute("style")).toContain("--lg-role-text_muted");
  expect(line()!.textContent).toBe(walkPrefix + "$29.99 every 4 weeks until you cancel.");
  const withoutLine = host.cloneNode(true);
  withoutLine.removeChild(withoutLine.querySelector("[data-l9-renewal]")!);
  expect(withoutLine.innerHTML).toBe(legacy.host.innerHTML);
  tap("twelve");
  expect(button("twelve").getAttribute(plans_look === "tabs" ? "aria-selected" : "aria-checked")).toBe("true");
  expect(host.querySelectorAll("[data-l9-renewal]")).toHaveLength(1);
  expect(line()!.textContent).toBe(walkPrefix + "$77.90 every 12 weeks until you cancel.");
  tap("four");
  expect(line()!.textContent).toBe(walkPrefix + "$29.99 every 4 weeks until you cancel.");
});

it("finds a trial's renewal price by public product key even when the target has no card", () => {
  expect(answer.products.find(p => p.key === "trial")?.renews_into).toBe("four");
  expect(answer.products.find(p => p.key === "four")?.id).toBe("lgpi_four");
  const { button, line, tap } = mount("{renews_at} / {period}", { products: ["trial", "month"], picked_first: "trial" });
  expect(button("four")).toBeUndefined();
  expect(button("trial").querySelector("[data-l9-price]")!.textContent).toBe("$4.99");
  // Ruling: the renewal line's rhythm is the one of the plan renewed INTO.
  expect(line()!.textContent).toBe("$29.99 / 4 weeks");
  expect(mount("{renews_into}: {renews_at}", { products: ["trial"], picked_first: "trial" }).line()!.textContent).toBe("four: $29.99");
  tap("month");
  expect(button("month").querySelector("[data-l9-price]")!.textContent).toBe("$9.99");
  expect(line()!.textContent).toBe("$39.99 / 1 month");
});

it("uses the offer's display currency, conversion rate and precision", () => {
  const { line } = mount("{renews_at} every {period}", { picked_first: "quarter" }, yenAnswer);
  expect(yenAnswer.currency).toMatchObject({ display: "JPY", rate: 155, decimals: 0 });
  const yen = new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" });
  expect(line()!.textContent).toBe(yen.format(9300) + " every 3 months");
});

it("shows literal copy for a one-time pick, hides tokenized lines and restores them on a recurring pick", () => {
  expect(mount("Instant access.", { picked_first: "guide" }).line()!.textContent).toBe("Instant access.");
  for (const token of ["{period}", "{renews_at}", "{unknown}", "{{v:name}}"]) {
    const { tap, line } = mount("Details: " + token);
    const recurring = line()!.textContent;
    tap("guide");
    expect(line()).toBeNull();
    tap("four");
    expect(line()!.textContent).toBe(recurring);
  }
  expect(mount(walkLine, { products: [] }).line()).toBeNull();
});

it("fills only renewal tokens before visitor answers and preserves unknown syntax for the existing finder", async () => {
  const { fillText } = await vi.importActual<{
    fillText(text: string, spans: Record<string, { var: string }>, resolve: (ref: string) => unknown): string;
  }>("../src/public/leadgen/dynamic/l1/client/fill");
  const format = vi.fn((text: string) => fillText(text, { name: { var: "answer:name" } }, ref =>
    ref === "answer:name" ? "Ada {period}" : undefined));
  const template = "{renews_at} every {period}; {renews_at} for {{v:name}}. {typo}{{period}}";
  const { line } = mount(template, {}, answer, format);
  expect(format).toHaveBeenCalledWith("$29.99 every 4 weeks; $29.99 for {{v:name}}. {typo}{{period}}");
  expect(line()!.textContent).toBe("$29.99 every 4 weeks; $29.99 for Ada {period}. {typo}");
  expect(findUnknownCodes(template, ref => ref === "name")).toEqual([{ token: "{{period}}", index: template.indexOf("{{period}}") }]);
});
