import { appliedExtraKey, choosePlan, chosenPlan, extraFor, keyedValues, type OfferSource, type OfferState } from "./offer";
import { formatMoney, perUnit, productPrice, type OfferProduct, type PriceShown } from "./price";
import { appendElement, installPlanBadgeStyle, installPlanCardStyle } from "./style";

// Browser projection of the Checkout settings used by the plan picker.
export type CheckoutProps = {
  source?: OfferSource;
  mode: "buy" | "one_tap";
  show: { plans: boolean; summary: boolean; payment: boolean; guarantee: boolean };
  plans_look: "theme" | "cards" | "list" | "tabs";
  plan_cards_look?: {
    badge_look?: "pill" | "square_tag" | "text_only";
    unpicked_badge_colour?: "same_colour" | "grey";
    columns_desktop?: "one_under_another" | "side_side";
    plan_picked?: "none" | "pop" | "glow";
  };
  products?: string[];
  picked_first?: string;
  picked_first_by_variant?: { label: string; product: string }[];
  most_popular?: string;
  popular_text?: string;
  price_shown: PriceShown;
  timed_list?: { list: string; timer: string };
  cross_unit?: boolean;
  texts?: { unit?: string; plans_label?: string; load_error?: string; retry?: string; no_offer?: string };
  items?: Record<string, {
    name?: string; note?: string; badge?: string; media?: string; media_alt?: string; ribbon?: string; heading?: string;
    note_when?: { versions?: string[]; other_than?: string };
    note_hide?: ("exit" | "code")[];
  }>;
};

export function pickedProduct(
  products: OfferProduct[], props: CheckoutProps, variantLabel: string, chosen: string | undefined,
): OfferProduct | undefined {
  const variant = props.picked_first_by_variant?.find(row => row.label === variantLabel);
  for (const key of [chosen, variant?.product, props.picked_first]) {
    const match = products.find(product => product.key === key);
    if (match) return match;
  }
  return products[0];
}

let tabGroupCount = 0;
// Plans the visitor tapped on this page, for "after the visitor picks another plan".
const tapped: string[] = [];

function span(parent: HTMLElement, className: string): HTMLElement {
  const el = appendElement(parent, "span");
  el.className = className;
  return el;
}

export function renderPlans(
  host: HTMLElement, props: CheckoutProps, state: OfferState, variantLabel: string, format: (text: string) => string,
): void {
  const answer = state.answer!;
  const products = answer.products.filter(product => !product.addon && (!props.products || props.products.includes(product.key)));
  const picked = pickedProduct(products, props, variantLabel, chosenPlan(state));
  const items = keyedValues(props.items);
  const money = (cents: number) => formatMoney(cents, answer.currency);
  const extra = extraFor(props);
  const look = host.dataset.l9Look;
  const badgeLook = props.plan_cards_look?.badge_look;
  const unpickedColour = props.plan_cards_look?.unpicked_badge_colour;
  if (badgeLook) host.setAttribute("data-l9-badge-look", badgeLook);
  else host.removeAttribute("data-l9-badge-look");
  if (unpickedColour) host.setAttribute("data-l9-unpicked-badge-colour", unpickedColour);
  else host.removeAttribute("data-l9-unpicked-badge-colour");
  if (badgeLook || unpickedColour) installPlanBadgeStyle();
  // "Hide the line while": an exit price list (pop-up) or a discount code from the link applies to this offer.
  const applies = {
    exit: answer.price_lists.some(list => list.kind === "extra" && list.key === appliedExtraKey),
    code: answer.applied.code?.kind === "discount",
  };
  const tabs = look === "tabs";
  const addon = props.mode === "one_tap";
  const buyCards = look === "cards" && !addon;
  const circleLeft = buyCards && document.documentElement.getAttribute("data-l9-selected") === "circle_left";
  const sideBySide = props.plan_cards_look?.columns_desktop === "side_side";
  const motion = props.plan_cards_look?.plan_picked;
  const animatePick = motion === "pop" || motion === "glow";
  if (sideBySide) host.setAttribute("data-l9-columns-desktop", "side_side");
  else host.removeAttribute("data-l9-columns-desktop");
  if (sideBySide || animatePick || circleLeft) installPlanCardStyle(host);
  const selectedAttr = tabs ? "aria-selected" : "aria-checked";
  const group = appendElement(host, "div");
  group.className = "l9-plans l9-" + look;
  group.setAttribute("role", tabs ? "tablist" : "radiogroup");
  group.setAttribute("aria-label", format(props.texts?.plans_label ?? "Plans"));
  const panel = tabs && picked ? appendElement(host, "div") : undefined;
  if (panel) {
    // A product can occur in several Checkouts on the same page.
    const id = host.dataset.l9PanelId ||= "l9-plan-panel-" + ++tabGroupCount;
    panel.setAttribute("id", id);
    panel.className = "l9-panel";
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = 0;
  }

  function select(product: OfferProduct, fromTap = false): void {
    tapped.push(product.key);
    choosePlan(state, product.key);
    // All views redraw together. Keep focus in the picker the visitor used.
    const button = host.querySelector<HTMLElement>("[" + selectedAttr + "=true]");
    button?.focus();
    if (fromTap && animatePick && product !== picked && button?.dataset.l9Plan === product.key) {
      if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      button.setAttribute("data-l9-pick-motion", motion);
      const clearMotion = (event: AnimationEvent) => {
        if (event.target === button && event.animationName === "l9-plan-" + motion) button.removeAttribute("data-l9-pick-motion");
      };
      button.addEventListener("animationend", clearMotion);
      button.addEventListener("animationcancel", clearMotion);
    }
  }

  function part(parent: HTMLElement, name: string, text?: string, tag: "b" | "s" | "span" = "span") {
    if (!text) return;
    const el = appendElement(parent, tag);
    el.setAttribute("data-l9-" + name, "");
    el.textContent = format(text);
    return el;
  }

  products.forEach((product, index) => {
    const { key, interval } = product;
    const item = items[key] || {};
    const name = item.name ?? product.name;
    const selected = product === picked;
    // The plan's heading sits above its card; with tabs, at the top of the picked plan's panel.
    if (!panel || selected) {
      const heading = part(panel ?? group, "heading", item.heading);
      // A plan can have a heading even when the columns on either side do not.
      if (heading && sideBySide && !panel) heading.setAttribute("style", "--l9-plan-column:" + (index + 1));
    }
    const button = appendElement(group, "button");
    button.type = "button";
    button.dataset.l9Plan = key;
    button.setAttribute("role", tabs ? "tab" : "radio");
    button.setAttribute(selectedAttr, String(selected));
    button.tabIndex = selected ? 0 : -1;
    button.onclick = () => select(product, true);
    button.onkeydown = event => {
      const moves: Record<string, number> = {
        ArrowLeft: index - 1, ArrowRight: index + 1,
        ...(tabs ? { Home: 0, End: products.length - 1 } : { ArrowUp: index - 1, ArrowDown: index + 1 }),
      };
      const next = moves[event.key];
      if (typeof next !== "number") return;
      event.preventDefault();
      select(products[(next + products.length) % products.length]!);
    };

    if (panel) {
      button.textContent = format(name);
      button.setAttribute("id", panel.id + "-" + key);
      button.setAttribute("aria-controls", panel.id);
      if (!selected) return;
      panel.setAttribute("aria-labelledby", button.id);
    }
    const details = panel ?? button;
    const price = productPrice(answer, product, extra);
    const badge = addon ? item.badge || price.badge : price.badge || item.badge;
    // A plan's own ribbon text wins over the Checkout's single Most popular ribbon.
    const popular = item.ribbon ?? (props.most_popular === key ? props.popular_text ?? "Most popular" : undefined);
    const ribbons = addon && (popular || badge) ? span(details, "l9-ribbons") : details;
    if (buyCards) part(ribbons, "popular", popular)?.classList.add("lg-badge");
    else part(ribbons, "popular", popular, "b");
    if (addon) part(ribbons, "badge", badge);

    const row = span(details, "l9-row");
    if (!tabs && (look === "list" || addon || circleLeft)) span(row, "l9-dot").setAttribute("aria-hidden", "true");
    if (item.media) {
      const image = appendElement(row, "img");
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = format(item.media_alt ?? "");
      image.src = item.media;
    }
    const info = span(row, "l9-info");
    part(info, "name", name, "b");
    if (!addon) part(info, "badge", badge);
    const when = item.note_when;
    if ((!when || when.versions?.includes(variantLabel) || tapped.some(key => when.other_than && key !== when.other_than)) &&
      !item.note_hide?.some(choice => applies[choice])) part(info, "note", item.note);

    const amount = span(row, "l9-amount");
    const shown = props.price_shown;
    const hasUnit = shown !== "total" && interval.unit !== "once";
    const prices = span(hasUnit && !addon ? info : amount, "l9-prices");
    const today = money(price.cents);
    if (addon) part(prices, "price", today);
    if (price.crossed !== undefined) {
      part(prices, "crossed", money(price.crossed), "s");
      if (!addon) {
        const arrow = span(prices, "l9-arrow");
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "\u2192";
      }
    }
    if (!addon) part(prices, "price", today);
    if (hasUnit) {
      const unit = appendElement(amount, "span");
      unit.setAttribute("data-l9-unit", "");
      if (props.cross_unit && price.crossed !== undefined) part(unit, "crossed", money(perUnit(price.crossed, interval, shown)), "s");
      appendElement(unit, "b").textContent = money(perUnit(price.cents, interval, shown));
      appendElement(unit, "small").textContent = format(props.texts?.unit ?? (shown === "per_week" ? "per week" : "per day"));
    }
  });
}
