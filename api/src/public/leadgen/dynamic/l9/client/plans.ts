import { ownColourInk, type FunnelColour } from "../../../designs/colour";
import { appliedExtraKey, choosePlan, chosenPlan, extraFor, keyedValues, paymentInFlight, type OfferSource, type OfferState } from "./offer";
import type { PaymentEngine } from "./pack-payment";
import { addonComparison, chargedPrice, formatMoney, freeTrialDays, perUnit, productPrice, type OfferCurrency, type OfferProduct, type PriceShown } from "./price";
import { appendElement, installPlanBadgeStyle, installPlanCardStyle, installPlanLookStyle, installPlanOverrideStyle, role } from "./style";
import type { SummarySettings } from "./summary";
import { pickedProduct, shownPlans } from "../product-picks";
export { pickedProduct, shownPlans } from "../product-picks";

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
    price_look?: "plain" | "price_tag" | "big_digits_small_cents";
    ribbon_look?: "band_above_card" | "corner_tag";
    ribbon_colour?: FunnelColour;
    most_popular_ribbon?: "still" | "gentle_pulse";
    size?: "compact" | "regular" | "large";
    line_under_button?: string;
    tap_action?: "picks" | "picks_opens_checkout";
    selected?: string;
    crossed?: string;
    crossed_colour?: FunnelColour;
    badge_colour?: FunnelColour;
    badge_text_colour?: FunnelColour;
    hide_zero_decimals?: true;
    plans_in?: "together" | "one_by_one";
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
    compare_at_cents?: number;
    note_when?: { versions?: string[]; other_than?: string };
    note_hide?: ("exit" | "code")[];
  }>;
};

let tabGroupCount = 0;
// Plans the visitor tapped on this page, for "after the visitor picks another plan".
const tapped: string[] = [];

function span(parent: HTMLElement, className: string): HTMLElement {
  const el = appendElement(parent, "span");
  el.className = className;
  return el;
}

export function countsPriceChange(look: SummarySettings["summary_look"], exit: boolean): boolean {
  return exit && look?.new_price ? look.new_price === "count_down_old_price" : look?.total_changes === "count_new_price";
}

export function createPlanPriceCounter(look: SummarySettings["summary_look"], count: PaymentEngine["l9Payment"]["count"]) {
  if (!countsPriceChange(look, false) && !countsPriceChange(look, true)) return;
  // Checkout rebuilds its buttons on a redraw. Keep each plan's starting price and time across those redraws.
  const prices = new Map<string, { cents: number; claimed?: string; transition?: { from: number; start: number } }>();
  return (key: string, node: HTMLElement, cents: number, currency: OfferCurrency, draw: (value: number) => void) => {
    const previous = prices.get(key);
    if (!previous) {
      prices.set(key, { cents, claimed: appliedExtraKey });
      return;
    }
    if (previous.cents !== cents) {
      previous.transition = countsPriceChange(look, previous.claimed !== appliedExtraKey)
        ? { from: previous.cents, start: Date.now() } : undefined;
      previous.cents = cents;
    }
    previous.claimed = appliedExtraKey;
    const transition = previous.transition;
    if (transition) count(node, transition.from, cents, currency, transition.start, draw);
  };
}

type PlanOptions = {
  activate?: () => void;
  /** The picked plan's charge, when the payment step set another one than the offer. */
  charged?: number;
  countPrice?: ReturnType<typeof createPlanPriceCounter>;
  formatLine?: (text: string) => string | undefined;
  formatLabel?: (text: string | undefined, fallback: string, defaultLabel?: string) => string;
  preserveControlsBefore?: HTMLElement;
};

export function renderPlans(
  host: HTMLElement, props: CheckoutProps, state: OfferState, variantLabel: string, format: (text: string) => string,
  options?: PlanOptions,
): void {
  const answer = state.answer!;
  const products = shownPlans(answer.products, props);
  const picked = pickedProduct(products, props, variantLabel, chosenPlan(state));
  const items = keyedValues(props.items);
  const addon = props.mode === "one_tap";
  const cardLook = props.plan_cards_look;
  const money = (cents: number) => formatMoney(cents, answer.currency, addon && cardLook?.hide_zero_decimals);
  const extra = extraFor(props);
  const look = host.dataset.l9Look;
  const badgeLook = props.plan_cards_look?.badge_look;
  const unpickedColour = props.plan_cards_look?.unpicked_badge_colour;
  if (badgeLook) host.setAttribute("data-l9-badge-look", badgeLook);
  else host.removeAttribute("data-l9-badge-look");
  if (unpickedColour) host.setAttribute("data-l9-unpicked-badge-colour", unpickedColour);
  else host.removeAttribute("data-l9-unpicked-badge-colour");
  if (badgeLook || unpickedColour) installPlanBadgeStyle();
  // Intl's hanidec digits are not all in Unicode's decimal digit class.
  const digits = "\\p{Nd}〇一二三四五六七八九";
  const fractionPattern = cardLook?.price_look === "big_digits_small_cents" && answer.currency.decimals > 0
    ? new RegExp(`(.[${digits}]+)([^${digits}]*)$`, "u") : undefined;
  const appearance = {
    "price-look": cardLook?.price_look === "plain" ? undefined : cardLook?.price_look,
    "ribbon-look": cardLook?.ribbon_look,
    "ribbon-colour": cardLook?.ribbon_colour,
    "most-popular-ribbon": cardLook?.most_popular_ribbon === "gentle_pulse" ? "gentle_pulse" : undefined,
    "plan-size": cardLook?.size === "regular" ? undefined : cardLook?.size,
  };
  for (const [key, value] of Object.entries(appearance)) {
    if (value) host.setAttribute("data-l9-" + key, value);
    else host.removeAttribute("data-l9-" + key);
  }
  if (Object.values(appearance).some(Boolean)) installPlanLookStyle();
  // "Hide the line while": an exit price list (pop-up) or a discount code from the link applies to this offer.
  const applies = {
    exit: answer.price_lists.some(list => list.kind === "extra" && list.key === appliedExtraKey),
    code: answer.applied.code?.kind === "discount",
  };
  const tabs = look === "tabs";
  // A single add-on has no choice to make. Its existing payment button
  // and the shared plan layouts keep their original markup.
  const radioGroup = addon && !tabs && products.length > 1 ? state.radioGroup : undefined;
  const buyCards = look === "cards" && !addon;
  // P13: a part's own Picked plan / Old price / colours / reveal win over the theme's checkout look (style.ts).
  const own = installPlanOverrideStyle(host, cardLook);
  const circleLeft = buyCards && (own ?? document.documentElement.getAttribute("data-l9-selected")) === "circle_left";
  const sideBySide = props.plan_cards_look?.columns_desktop === "side_side";
  const motion = props.plan_cards_look?.plan_picked;
  const animatePick = motion === "pop" || motion === "glow";
  const activate = options?.activate;
  const formatLine = options?.formatLine ?? format;
  const formatLabel = options?.formatLabel ?? ((text, fallback) => format(text ?? fallback));
  if (sideBySide) host.setAttribute("data-l9-columns-desktop", "side_side");
  else host.removeAttribute("data-l9-columns-desktop");
  if (sideBySide || animatePick || circleLeft) installPlanCardStyle(host);
  const selectedAttr = tabs ? "aria-selected" : "aria-checked";
  const anchor = options?.preserveControlsBefore;
  const oldGroup = anchor && host.querySelector<HTMLElement>(".l9-plans");
  const buttons = new Map<string, HTMLElement>();
  if (oldGroup) {
    for (const child of Array.from(oldGroup.children) as HTMLElement[]) {
      if (child.dataset.l9Plan) buttons.set(child.dataset.l9Plan, child);
      else oldGroup.removeChild(child);
    }
    const renewal = host.querySelector("[data-l9-renewal]");
    renewal?.parentNode?.removeChild(renewal);
  }
  const group = oldGroup || appendElement(host, "div");
  group.className = "l9-plans l9-" + look;
  group.setAttribute("role", tabs ? "tablist" : "radiogroup");
  group.setAttribute("aria-label", formatLabel(props.texts?.plans_label, "Plans"));
  const oldPanel = anchor && host.querySelector<HTMLElement>(".l9-panel");
  const panel = tabs && picked ? oldPanel || appendElement(host, "div") : undefined;
  if (panel) {
    if (oldPanel) oldPanel.textContent = "";
    // A product can occur in several Checkouts on the same page.
    const id = host.dataset.l9PanelId ||= "l9-plan-panel-" + ++tabGroupCount;
    panel.setAttribute("id", id);
    panel.className = "l9-panel";
    panel.setAttribute("role", "tabpanel");
    panel.tabIndex = 0;
  }

  function select(product: OfferProduct, fromTap = false): void {
    if (activate && paymentInFlight()) return;
    tapped.push(product.key);
    choosePlan(state, product.key);
    // All views redraw together. Keep focus in the picker the visitor used.
    const button = host.querySelector<HTMLElement>("[" + selectedAttr + "=true]");
    (button?.querySelector("input") ?? button)?.focus();
    if (fromTap && animatePick && product !== picked && button?.dataset.l9Plan === product.key &&
        !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      button.setAttribute("data-l9-pick-motion", motion);
      const clearMotion = (event: AnimationEvent) => {
        if (event.target === button && event.animationName === "l9-plan-" + motion) button.removeAttribute("data-l9-pick-motion");
      };
      button.addEventListener("animationend", clearMotion);
      button.addEventListener("animationcancel", clearMotion);
    }
    if (fromTap) activate?.();
  }

  function writePrice(el: HTMLElement, text: string): void {
    // Keep the formatter's separator with the last digit run. A currency suffix,
    // spacing and bidi marks stay in place.
    const fraction = fractionPattern?.exec(text);
    if (!fraction) {
      el.textContent = text;
      return;
    }
    el.textContent = text.slice(0, fraction.index);
    span(el, "l9-cents").textContent = fraction[1]!;
    if (fraction[2]) el.appendChild(document.createTextNode(fraction[2]));
  }

  function part(parent: HTMLElement, name: string, text?: string, tag: "b" | "s" | "span" = "span") {
    if (!text) return;
    const formatted = formatLine(text);
    if (formatted === undefined) return;
    const el = appendElement(parent, tag);
    el.setAttribute("data-l9-" + name, "");
    if (name === "price") writePrice(el, formatted);
    else el.textContent = formatted;
    return el;
  }

  products.forEach((product, index) => {
    const { key, interval } = product;
    const item = items[key] || {};
    const name = item.name ?? product.name;
    const selected = product === picked;
    const oldButton = buttons.get(key);
    // The plan's heading sits above its card; with tabs, at the top of the picked plan's panel.
    if (!panel || selected) {
      const heading = part(panel ?? group, "heading", item.heading);
      // A plan can have a heading even when the columns on either side do not.
      if (heading && sideBySide && !panel) heading.setAttribute("style", "--l9-plan-column:" + (index + 1));
      if (heading && oldButton && !panel) group.insertBefore(heading, oldButton);
    }
    const button = oldButton ?? appendElement(group, radioGroup ? "label" : "button");
    if (oldButton) oldButton.textContent = "";
    if (!radioGroup) (button as HTMLButtonElement).type = "button";
    button.dataset.l9Plan = key;
    if (!radioGroup) button.setAttribute("role", tabs ? "tab" : "radio");
    button.setAttribute(selectedAttr, String(selected));
    if (!radioGroup) {
      button.tabIndex = selected ? 0 : -1;
      button.onclick = () => select(product, true);
    }
    button.onkeydown = event => {
      // Native buttons activate through click on Enter and Space.
      if (activate && event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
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
      button.textContent = formatLabel(item.name, product.name, "Plan");
      button.setAttribute("id", panel.id + "-" + key);
      button.setAttribute("aria-controls", panel.id);
      if (!selected) return;
      panel.setAttribute("aria-labelledby", button.id);
    }
    const details = panel ?? button;
    const price = selected && options?.charged !== undefined ? chargedPrice(product, options.charged) : productPrice(answer, product, extra);
    const comparison = addon && addonComparison(item.compare_at_cents, price.cents, answer.currency);
    const badge = comparison ? comparison.badge : addon ? item.badge || price.badge : price.badge || item.badge;
    // A plan's own ribbon text wins over the Checkout's single Most popular ribbon.
    const popular = item.ribbon ?? (comparison && item.badge || (props.most_popular === key ? props.popular_text ?? "Most popular" : undefined));
    const ribbons = addon && (popular || badge) ? span(details, "l9-ribbons") : details;
    const ribbon = part(ribbons, "popular", popular, buyCards ? "span" : "b");
    if (buyCards) ribbon?.classList.add("lg-badge");
    if (ribbon && cardLook?.ribbon_colour) {
      ribbon.style.setProperty("--l9-ribbon-bg", role(cardLook.ribbon_colour));
      const ink = ownColourInk(cardLook.ribbon_colour);
      if (ink) ribbon.style.color = ink;
    }
    if (addon) part(ribbons, "badge", badge);

    const row = span(details, "l9-row");
    if (radioGroup) {
      // The whole card is the label. Only the native input is a focusable
      // radio, and its checked state is rebuilt from the shared selection.
      const radio = appendElement(row, "input");
      radio.className = "l9-dot";
      radio.setAttribute("type", "radio");
      radio.setAttribute("name", radioGroup);
      radio.value = key;
      radio.checked = selected;
      radio.disabled = paymentInFlight(host);
      radio.onchange = () => { if (radio.checked) select(product, true); };
      button.onclick = event => {
        if (paymentInFlight()) { event?.preventDefault(); return; }
        if (event?.target === radio) return;
        event?.preventDefault();
        select(product, true);
      };
    } else if (!tabs && (look === "list" || addon || circleLeft)) span(row, "l9-dot").setAttribute("aria-hidden", "true");
    if (item.media) {
      const image = appendElement(row, "img");
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = formatLabel(item.media_alt, "");
      image.src = item.media;
    }
    const info = span(row, "l9-info");
    if (name) {
      const nameLabel = appendElement(info, "b");
      nameLabel.setAttribute("data-l9-name", "");
      nameLabel.textContent = formatLabel(item.name, product.name, "Plan");
    }
    if (!addon) part(info, "badge", badge);
    const when = item.note_when;
    if ((!when || when.versions?.includes(variantLabel) || tapped.some(key => when.other_than && key !== when.other_than)) &&
      !item.note_hide?.some(choice => applies[choice])) part(info, "note", item.note);

    const amount = span(row, "l9-amount");
    const shown = props.price_shown;
    const hasUnit = shown !== "total" && interval.unit !== "once";
    const prices = span(hasUnit && !addon ? info : amount, "l9-prices");
    const today = money(price.cents);
    const addonPrice = addon ? part(prices, "price", today) : undefined;
    if (comparison) {
      part(prices, "crossed", comparison.crossed, "s");
    } else if (price.crossed !== undefined) {
      part(prices, "crossed", money(price.crossed), "s");
      if (!addon) {
        const arrow = span(prices, "l9-arrow");
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "\u2192";
      }
    }
    const totalPrice = addon ? addonPrice : part(prices, "price", today);
    let unitPrice: HTMLElement | undefined;
    if (hasUnit) {
      const unit = appendElement(amount, "span");
      unit.setAttribute("data-l9-unit", "");
      if (props.cross_unit && price.crossed !== undefined) part(unit, "crossed", money(perUnit(price.crossed, interval, shown)), "s");
      unitPrice = appendElement(unit, "b");
      writePrice(unitPrice, money(perUnit(price.cents, interval, shown)));
      const label = formatLine(props.texts?.unit ?? (shown === "per_week" ? "per week" : "per day"));
      if (label !== undefined) appendElement(unit, "small").textContent = label;
    }
    if (totalPrice) options?.countPrice?.(key, totalPrice, price.cents, answer.currency, cents => {
      writePrice(totalPrice, formatLine(money(cents)) ?? "");
      if (unitPrice) writePrice(unitPrice, money(perUnit(cents, interval, shown)));
    });
  });

  const language = document.documentElement?.lang || undefined;
  const english = !language || /^en\b/i.test(language);
  const units = (count: number, unit: string) => new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "long" }).format(count);
  const finePrint = (name: string, text: string) => {
    const formatted = formatLine(text);
    if (formatted === undefined) return;
    // Walk controller.ts:1769–1770 puts centred fine print below the plan buttons.
    const line = appendElement(host, "small");
    line.setAttribute(name, "");
    line.className = "lg-legal";
    line.setAttribute("style", `display:block;text-align:center;margin-block-start:var(--lg-space-md);color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})`);
    line.textContent = formatted;
    if (anchor) host.insertBefore(line, anchor);
  };
  const trial = !addon && picked ? freeTrialDays(answer, picked) : 0;
  if (trial && picked) {
    const free = units(trial, "day"), every = units(picked.interval.count, picked.interval.unit), price = money(picked.regular_cents);
    // All the steps in their order: the free days, the first plan's own period, the plan it renews into.
    const next = answer.products.find(product => product.key === picked.renews_into && product !== picked);
    const after = next && next.interval.unit !== "once" ? `${money(next.regular_cents)} ${english ? "every" : "/"} ${units(next.interval.count, next.interval.unit)}` : undefined;
    finePrint("data-l9-trial", english ? `Free for ${free}, then ${price} ${after ? `for ${every}, then ${after}` : `every ${every}`}.`
      : `${free}: ${money(0)} → ${price} / ${every}${after ? ` → ${after}` : ""}`);
  }
  // An add-on that renews always says so; a plan's sentence is the operator's own. Without words for the page's language, the line has none.
  const template = cardLook?.line_under_button ?? (addon && picked?.kind === "subscription" ? english ? "Renews at {renews_at} every {period}." : "{renews_at} / {period}" : undefined);
  if (!template || !picked) return;
  // The visitor offer carries a product key, even when that product has no card in this Checkout.
  // One tap never moves an add-on to another plan.
  const renewal = !addon && answer.products.find(product => product.key === picked.renews_into) || picked;
  // Price and rhythm are both those of the plan it renews into.
  const { unit, count } = renewal.interval;
  // Match the whole token so {{…}} answer codes reach the visitor formatter intact.
  const tokens = /\{+[^{}]*\}+/g;
  if ((picked.interval.unit === "once" || unit === "once") && tokens.test(template)) return;
  const text = template.replace(tokens, token => {
    if (token === "{renews_at}") return money(renewal.regular_cents);
    if (token === "{renews_into}") return renewal.name;
    if (token === "{period}") return units(count, unit);
    return token;
  });
  finePrint("data-l9-renewal", text);
}
