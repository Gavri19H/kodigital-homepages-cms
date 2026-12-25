import { escapeHtml } from "../../../../editor/sanitize";
import { isPublicId } from "../../../../leadgen/ids";
import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { paymentTextDefaults, type PaymentTextKey } from "../l10/shared/texts";
import type { DynIssue } from "../registry";
import { parseVarRef } from "../shared/variables";
import { addonActionStyles, addonRadioCss, checkoutLayoutCss, oneTapCss, role, type AddonActionLook } from "./plan-css";
import { CHECKOUT_THEME_FIELDS, checkoutThemeValue } from "./theme";
import { badgeColours } from "./badge";
import type { AddonValueSettings } from "./addon-value";

const MODES = ["buy", "one_tap"] as const;
const PLAN_LOOKS = ["theme", "cards", "list", "tabs"] as const;
const BADGE_LOOKS = ["pill", "square_tag", "text_only"] as const;
const UNPICKED_BADGE_COLOURS = ["same_colour", "grey"] as const;
const PLAN_COLUMNS = ["one_under_another", "side_side"] as const;
const PLAN_PICK_MOTIONS = ["none", "pop", "glow"] as const;
const PRICE_LOOKS = ["plain", "price_tag", "big_digits_small_cents"] as const;
const RIBBON_LOOKS = ["band_above_card", "corner_tag"] as const;
const RIBBON_MOTIONS = ["still", "gentle_pulse"] as const;
const PLAN_SIZES = ["compact", "regular", "large"] as const;
const PLAN_TAP_ACTIONS = ["picks", "picks_opens_checkout"] as const;
// P13 (R6): per-part overrides of the theme's checkout look (l9/theme.ts CHECKOUT_THEME_FIELDS) and the plans' reveal.
export const PLAN_SELECTED_LOOKS = ["outline", "filled", "tick", "circle_left"] as const;
export const PLAN_CROSSED_LOOKS = ["strike", "strike_muted", "strike_colour"] as const;
const PLANS_IN = ["together", "one_by_one"] as const;
// P13 (R6): the one-tap add-on's price lines look, skip look and destinations.
const ADDON_LINES_LOOKS = ["boxed", "plain"] as const;
const ADDON_SKIP_LOOKS = ["text_link", "button"] as const;
export const RENEWAL_LINE_TOKENS = [
  { value: "{renews_at}", label: "Renews at" },
  { value: "{period}", label: "Period" },
] as const;
const CARD_FIELD_LOOKS = ["funnel_default", "boxed", "filled"] as const;
const MESSAGE_PLACES = ["under_pay_button", "box_above_form"] as const;
const PAY_BUTTONS = ["funnel_default", "full_width_large"] as const;
const WHILE_PAYING = ["spinner_button", "dim_form"] as const;
const METHODS_PICKED = ["none", "wallet", "card", "paypal"] as const;
const TOTAL_CHANGES = ["jump", "count_new_price"] as const;
const NEW_PRICES = ["at_once", "count_down_old_price"] as const;
const SUMMARY_LOOKS = ["lines", "boxed"] as const;
const WALLET_PLACES = ["above_card", "below_card"] as const;
const PRICES_SHOWN = ["per_day", "per_week", "total"] as const;
const PARTS = [
  { key: "plans", label: "Plans", height: "--lg-space-xxl" },
  { key: "summary", label: "Order summary", height: "--lg-space-xl" },
  { key: "payment", label: "Payment", height: "--lg-space-xxl" },
  { key: "guarantee", label: "Guarantee line", height: "--lg-space-lg" },
] as const;
// "heading" is the optional line shown above the plan's card.
const ITEM_TEXT_FIELDS = ["name", "note", "summary_name", "badge", "media_alt", "ribbon", "heading"] as const;
export const CHECKOUT_TEXT_DEFAULTS = {
  unit: "per day",
  load_error: "Prices could not load. Please try again.",
  retry: "Retry",
  no_offer: "This offer isn't available right now.",
  plans_label: "Plans",
} as const;
export const CHECKOUT_PAYMENT_TEXT_FIELDS = (Object.keys(paymentTextDefaults) as PaymentTextKey[]).map(paymentKey => ({
  // The existing retry field belongs to price loading and has its own wording.
  key: paymentKey === "retry" ? "payment_retry" as const : paymentKey,
  paymentKey,
  placeholder: paymentTextDefaults[paymentKey],
}));
const TEXT_FIELDS = [
  "button", "skip", "guarantee", "discount_line", "total", "save_line", "day_total",
  ...Object.keys(CHECKOUT_TEXT_DEFAULTS) as (keyof typeof CHECKOUT_TEXT_DEFAULTS)[],
  ...CHECKOUT_PAYMENT_TEXT_FIELDS.map(field => field.key),
] as const;
const PRODUCT_PICKERS = ["picked_first", "most_popular"] as const;
const PRODUCT_KEY = /^[a-z0-9_]{1,40}$/;
// Price list keys share the product key shape (L8 model). Timer ids come from the quote's Variables area.
const TIMER_ID = /^t[0-9]{1,4}$/;
const FLAGS = ["show_save_line", "cross_unit", "show_day_total", "only_on_discount"] as const;
const FLAG_MESSAGES: Record<(typeof FLAGS)[number], string> = {
  show_save_line: "Turn Show what they save on or off.",
  cross_unit: "Turn Cross out the old unit price too on or off.",
  show_day_total: "Turn Show the total per day on or off.",
  only_on_discount: "Turn Only while there is a discount on or off.",
};
// L8 product offers have their own prefix and the same Crockford ULID as auctions.
const PRODUCT_OFFER_ID = /^lgpo_[0-9A-HJKMNP-TV-Z]{26}$/;

// When the line under the name shows. Absent: always. Otherwise when any choice holds:
// the visitor's A/B version is listed, or the visitor has tapped a plan other than `other_than`.
type NoteWhen = { versions?: string[]; other_than?: string };
// The line under the name also hides while an exit price list ("exit") or a
// discount code from the link ("code") applies to the offer.
export const NOTE_HIDE_CHOICES = ["exit", "code"] as const;
type NoteHide = (typeof NOTE_HIDE_CHOICES)[number];
type CheckoutItem = Partial<Record<(typeof ITEM_TEXT_FIELDS)[number] | "media", string>> & {
  note_when?: NoteWhen; note_hide?: NoteHide[];
  compare_at_cents?: number;
};
export interface CheckoutProps extends AddonValueSettings {
  source:
    | { auction: string; offer?: never; follow_payment?: never }
    | { offer: string; auction?: never; follow_payment?: never }
    | { follow_payment: true; auction?: never; offer?: never };
  mode: (typeof MODES)[number];
  show: Record<(typeof PARTS)[number]["key"], boolean>;
  plans_look: (typeof PLAN_LOOKS)[number];
  plan_cards_look?: {
    badge_look?: (typeof BADGE_LOOKS)[number];
    unpicked_badge_colour?: (typeof UNPICKED_BADGE_COLOURS)[number];
    columns_desktop?: (typeof PLAN_COLUMNS)[number];
    plan_picked?: (typeof PLAN_PICK_MOTIONS)[number];
    price_look?: (typeof PRICE_LOOKS)[number];
    ribbon_look?: (typeof RIBBON_LOOKS)[number];
    ribbon_colour?: FunnelColour;
    most_popular_ribbon?: (typeof RIBBON_MOTIONS)[number];
    size?: (typeof PLAN_SIZES)[number];
    line_under_button?: string;
    tap_action?: (typeof PLAN_TAP_ACTIONS)[number];
    selected?: (typeof PLAN_SELECTED_LOOKS)[number];
    crossed?: (typeof PLAN_CROSSED_LOOKS)[number];
    crossed_colour?: FunnelColour;
    badge_colour?: FunnelColour;
    badge_text_colour?: FunnelColour;
    hide_zero_decimals?: true;
    plans_in?: (typeof PLANS_IN)[number];
  };
  products?: string[];
  addon_look?: AddonActionLook & {
    steps_shown?: "hidden" | "shown";
    under_button?: string;
    lines_look?: (typeof ADDON_LINES_LOOKS)[number];
    after_buy?: string;
    after_skip?: string;
  };
  pay_look?: {
    card_brand_logos?: boolean;
    card_fields?: (typeof CARD_FIELD_LOOKS)[number];
    // "{site name}" is filled from this funnel's site in the browser, never typed.
    legal_line_above?: string;
    messages_show?: (typeof MESSAGE_PLACES)[number];
    pay_button?: (typeof PAY_BUTTONS)[number];
    while_paying?: (typeof WHILE_PAYING)[number];
    payment_method_picked?: (typeof METHODS_PICKED)[number];
    // Shown under the payment form, beside the guarantee line (walk controller.ts:2298-2300).
    secure_line?: string;
    wallet_buttons?: (typeof WALLET_PLACES)[number];
    // P13 (R6): false loads the payment form when the page starts instead of when this screen opens.
    load_on_open?: boolean;
  };
  picked_first?: string;
  picked_first_by_variant?: { label: string; product: string }[];
  most_popular?: string;
  popular_text?: string;
  price_shown: (typeof PRICES_SHOWN)[number];
  items?: Record<string, CheckoutItem>;
  texts?: Partial<Record<(typeof TEXT_FIELDS)[number], string>>;
  show_save_line?: boolean;
  // A list can be saved before its timer is picked. Only a paired list can apply.
  timed_list?: { list: string; timer?: string };
  cross_unit?: boolean;
  show_day_total?: boolean;
  only_on_discount?: boolean;
  after_payment?: { after_payment_go: string };
  summary_look?: {
    discount_save_colour?: FunnelColour;
    total_changes?: (typeof TOTAL_CHANGES)[number];
    new_price?: (typeof NEW_PRICES)[number];
    summary_look?: (typeof SUMMARY_LOOKS)[number];
    // The exit pop-up shows the picked plan's old and new price (walk controller.ts:1836).
    show_old_new?: boolean;
  };
}

export const CHECKOUT_DEFAULTS = {
  mode: MODES[0],
  show: { plans: true, summary: true, payment: true, guarantee: true },
  plans_look: PLAN_LOOKS[0],
  price_shown: PRICES_SHOWN[0],
} as const satisfies Pick<CheckoutProps, "mode" | "show" | "plans_look" | "price_shown">;

const PROP_FIELDS = [
  "source", ...Object.keys(CHECKOUT_DEFAULTS), "products", ...PRODUCT_PICKERS, "picked_first_by_variant",
  "popular_text", "items", "texts", ...FLAGS, "timed_list", "plan_cards_look", "addon_look", "value_multiplier", "final_value_base", "pay_look", "after_payment", "summary_look", "dyn",
];
const ITEM_FIELDS = [...ITEM_TEXT_FIELDS, "media", "note_when", "note_hide", "compare_at_cents"];
const SHOW_FIELDS = PARTS.map(part => part.key);

// The studio can preview a newly added part before the operator picks a source.
type ProjectedProps = Omit<CheckoutProps, "source"> & { source?: CheckoutProps["source"] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function issue(issues: DynIssue[] | undefined, path: string, message: string): void {
  issues?.push({ path, code: "invalid_checkout_setting", message });
}

function checkFields(raw: Record<string, unknown>, fields: readonly string[], path: string, issues?: DynIssue[]): void {
  if (!issues) return;
  for (const key of Object.keys(raw)) {
    if (!fields.includes(key)) issue(issues, `${path}.${key}`, "Remove this unrecognized Checkout setting.");
  }
}

function readSource(value: unknown, issues?: DynIssue[]): CheckoutProps["source"] | undefined {
  if (!isRecord(value)) return;
  checkFields(value, ["auction", "offer", "follow_payment"], "props.source", issues);
  if (Object.hasOwn(value, "follow_payment")) {
    if (value.follow_payment === true && Object.keys(value).length === 1) return { follow_payment: true };
    return;
  }
  const hasAuction = Object.hasOwn(value, "auction");
  if (hasAuction === Object.hasOwn(value, "offer")) return;
  if (hasAuction) {
    if (typeof value.auction === "string" && isPublicId("auction", value.auction)) return { auction: value.auction };
  } else if (typeof value.offer === "string" && PRODUCT_OFFER_ID.test(value.offer)) {
    return { offer: value.offer };
  }
}

function readChoice<T extends string>(
  value: unknown, choices: readonly [T, ...T[]], issues: DynIssue[] | undefined, path: string, message: string,
): T {
  const choice = choices.find(candidate => candidate === value);
  if (value !== undefined && choice === undefined) issue(issues, path, message);
  return choice ?? choices[0];
}

function readShow(value: unknown, issues?: DynIssue[]): CheckoutProps["show"] {
  const show: CheckoutProps["show"] = { ...CHECKOUT_DEFAULTS.show };
  if (value === undefined) return show;
  if (!isRecord(value)) {
    issue(issues, "props.show", "Choose the parts to show in Checkout.");
    return show;
  }
  checkFields(value, SHOW_FIELDS, "props.show", issues);
  for (const { key, label } of PARTS) {
    const selected = value[key];
    if (typeof selected === "boolean") show[key] = selected;
    else if (selected !== undefined) issue(issues, `props.show.${key}`, `Turn ${label} on or off.`);
  }
  if (!Object.values(show).some(Boolean)) issue(issues, "props.show", "Turn on at least one part of Checkout.");
  return show;
}

function readPlanCardsLook(value: unknown, issues?: DynIssue[]): CheckoutProps["plan_cards_look"] {
  if (value === undefined) return;
  const path = "props.plan_cards_look";
  if (!isRecord(value)) {
    issue(issues, path, "Choose how the plan cards look.");
    return;
  }
  checkFields(value, [
    "badge_look", "unpicked_badge_colour", "columns_desktop", "plan_picked",
    "price_look", "ribbon_look", "ribbon_colour", "most_popular_ribbon", "size", "line_under_button",
    "tap_action", "selected", "crossed", "crossed_colour", "badge_colour", "badge_text_colour", "hide_zero_decimals", "plans_in",
  ], path, issues);
  const look: NonNullable<CheckoutProps["plan_cards_look"]> = {};
  const badge = BADGE_LOOKS.find(choice => choice === value.badge_look);
  if (badge) look.badge_look = badge;
  else if (value.badge_look !== undefined) issue(issues, `${path}.badge_look`, "Choose Pill, Square tag or Text only.");
  const colour = UNPICKED_BADGE_COLOURS.find(choice => choice === value.unpicked_badge_colour);
  if (colour) look.unpicked_badge_colour = colour;
  else if (value.unpicked_badge_colour !== undefined) issue(issues, `${path}.unpicked_badge_colour`, "Choose Same colour or Grey for plans not picked.");
  const columns = PLAN_COLUMNS.find(choice => choice === value.columns_desktop);
  if (columns) look.columns_desktop = columns;
  else if (value.columns_desktop !== undefined) issue(issues, `${path}.columns_desktop`, "Choose One under another or Side by side for desktop.");
  const motion = PLAN_PICK_MOTIONS.find(choice => choice === value.plan_picked);
  if (motion) look.plan_picked = motion;
  else if (value.plan_picked !== undefined) issue(issues, `${path}.plan_picked`, "Choose None, Pop or Glow when a plan is picked.");
  const price = PRICE_LOOKS.find(choice => choice === value.price_look);
  if (price) look.price_look = price;
  else if (value.price_look !== undefined) issue(issues, `${path}.price_look`, "Choose Plain, Price tag or Big digits, small cents.");
  const ribbon = RIBBON_LOOKS.find(choice => choice === value.ribbon_look);
  if (ribbon) look.ribbon_look = ribbon;
  else if (value.ribbon_look !== undefined) issue(issues, `${path}.ribbon_look`, "Choose Band above the card or Corner tag.");
  if (isFunnelColour(value.ribbon_colour)) look.ribbon_colour = value.ribbon_colour;
  else if (value.ribbon_colour !== undefined) issue(issues, `${path}.ribbon_colour`, "Choose a theme colour for the ribbon.");
  const pulse = RIBBON_MOTIONS.find(choice => choice === value.most_popular_ribbon);
  if (pulse) look.most_popular_ribbon = pulse;
  else if (value.most_popular_ribbon !== undefined) issue(issues, `${path}.most_popular_ribbon`, "Choose Still or Gentle pulse for the ribbon.");
  const size = PLAN_SIZES.find(choice => choice === value.size);
  if (size) look.size = size;
  else if (value.size !== undefined) issue(issues, `${path}.size`, "Choose Compact, Regular or Large for the plan cards.");
  const line = readText(value.line_under_button, `${path}.line_under_button`, issues);
  if (line !== undefined) look.line_under_button = line;
  const tap = PLAN_TAP_ACTIONS.find(choice => choice === value.tap_action);
  if (tap) look.tap_action = tap;
  else if (value.tap_action !== undefined) issue(issues, `${path}.tap_action`, "Choose Picks it or Picks it and opens the checkout.");
  const selected = PLAN_SELECTED_LOOKS.find(choice => choice === value.selected);
  if (selected) look.selected = selected;
  else if (value.selected !== undefined) issue(issues, `${path}.selected`, "Choose Outline, Filled, Tick or Circle on the left for the picked plan.");
  const crossed = PLAN_CROSSED_LOOKS.find(choice => choice === value.crossed);
  if (crossed) look.crossed = crossed;
  else if (value.crossed !== undefined) issue(issues, `${path}.crossed`, "Choose Struck through, Struck and muted or Struck in a colour.");
  if (isFunnelColour(value.crossed_colour)) look.crossed_colour = value.crossed_colour;
  else if (value.crossed_colour !== undefined) issue(issues, `${path}.crossed_colour`, "Choose a theme colour for the old price.");
  if (isFunnelColour(value.badge_colour)) look.badge_colour = value.badge_colour;
  else if (value.badge_colour !== undefined) issue(issues, `${path}.badge_colour`, "Choose a theme colour for the badge.");
  if (isFunnelColour(value.badge_text_colour)) look.badge_text_colour = value.badge_text_colour;
  else if (value.badge_text_colour !== undefined) issue(issues, `${path}.badge_text_colour`, "Choose a colour for the badge text.");
  if (value.hide_zero_decimals === true) look.hide_zero_decimals = true;
  else if (value.hide_zero_decimals !== undefined) issue(issues, `${path}.hide_zero_decimals`, "Choose whether to show decimals on whole amounts.");
  const plansIn = PLANS_IN.find(choice => choice === value.plans_in);
  if (plansIn) look.plans_in = plansIn;
  else if (value.plans_in !== undefined) issue(issues, `${path}.plans_in`, "Choose All together or One after another.");
  return Object.keys(look).length ? look : undefined;
}

function readAddonLook(value: unknown, issues?: DynIssue[]): CheckoutProps["addon_look"] {
  if (value === undefined) return;
  const path = "props.addon_look";
  if (!isRecord(value)) {
    issue(issues, path, "Choose how to show the steps above the add-on.");
    return;
  }
  checkFields(value, ["steps_shown", "under_button", "lines_look", "skip_as", "after_buy", "after_skip",
    "button_colour", "button_width_px", "button_height_px", "button_pill", "skip_position", "skip_size_px", "skip_colour"], path, issues);
  const look: NonNullable<CheckoutProps["addon_look"]> = {};
  for (const key of ["button_colour", "skip_colour"] as const) {
    const colour = value[key];
    if (isFunnelColour(colour)) look[key] = colour;
    else if (colour !== undefined) issue(issues, path + "." + key, "Choose a theme or custom colour.");
  }
  for (const [key, min, max] of [["button_width_px", 1, 2048], ["button_height_px", 1, 256], ["skip_size_px", 8, 128]] as const) {
    const px = value[key];
    if (typeof px === "number" && Number.isInteger(px) && px >= min && px <= max) look[key] = px;
    else if (px !== undefined) issue(issues, path + "." + key, `Enter a whole number from ${min} to ${max} px.`);
  }
  if (value.button_pill === true) look.button_pill = true;
  else if (value.button_pill !== undefined) issue(issues, path + ".button_pill", "Choose Pill or Funnel default.");
  if (value.skip_position === "above") look.skip_position = "above";
  else if (value.skip_position !== undefined) issue(issues, path + ".skip_position", "Place the skip above or below.");
  const steps = value.steps_shown;
  if (steps === "hidden" || steps === "shown") look.steps_shown = steps;
  // Every add-on setting is optional; clearing the last one leaves an empty group, which stores nothing.
  else if (steps !== undefined) issue(issues, `${path}.steps_shown`, "Choose Hidden or Shown for Steps on top.");
  const under = readText(value.under_button, `${path}.under_button`, issues);
  if (under !== undefined) look.under_button = under;
  const lines = ADDON_LINES_LOOKS.find(choice => choice === value.lines_look);
  if (lines) look.lines_look = lines;
  else if (value.lines_look !== undefined) issue(issues, `${path}.lines_look`, "Choose Boxed or Plain lines for the price lines.");
  const skip = ADDON_SKIP_LOOKS.find(choice => choice === value.skip_as);
  if (skip) look.skip_as = skip;
  else if (value.skip_as !== undefined) issue(issues, `${path}.skip_as`, "Choose Text link or Button for the skip.");
  for (const key of ["after_buy", "after_skip"] as const) {
    const destination = value[key];
    if (typeof destination === "string" && isPublicId("section", destination)) look[key] = destination;
    else if (destination !== undefined) issue(issues, `${path}.${key}`, "Choose a screen to go to.");
  }
  return Object.keys(look).length ? look : undefined;
}

function readPayLook(value: unknown, issues?: DynIssue[]): CheckoutProps["pay_look"] {
  if (value === undefined) return;
  const path = "props.pay_look";
  if (!isRecord(value)) {
    issue(issues, path, "Choose how the payment form looks.");
    return;
  }
  checkFields(value, [
    "card_brand_logos", "card_fields", "legal_line_above", "messages_show", "pay_button", "while_paying", "payment_method_picked",
    "secure_line", "wallet_buttons", "load_on_open",
  ], path, issues);
  const look: NonNullable<CheckoutProps["pay_look"]> = {};
  if (typeof value.card_brand_logos === "boolean") look.card_brand_logos = value.card_brand_logos;
  else if (value.card_brand_logos !== undefined) issue(issues, `${path}.card_brand_logos`, "Turn Card brand logos in the card field on or off.");
  const cardFields = CARD_FIELD_LOOKS.find(choice => choice === value.card_fields);
  if (cardFields) look.card_fields = cardFields;
  else if (value.card_fields !== undefined) issue(issues, `${path}.card_fields`, "Choose Funnel default, Boxed or Filled for Card fields.");
  const legal = readText(value.legal_line_above, `${path}.legal_line_above`, issues);
  if (legal !== undefined) look.legal_line_above = legal;
  const place = MESSAGE_PLACES.find(choice => choice === value.messages_show);
  if (place) look.messages_show = place;
  else if (value.messages_show !== undefined) issue(issues, `${path}.messages_show`, "Choose Under the Pay button or In a box above the form.");
  const payButton = PAY_BUTTONS.find(choice => choice === value.pay_button);
  if (payButton) look.pay_button = payButton;
  else if (value.pay_button !== undefined) issue(issues, `${path}.pay_button`, "Choose Funnel default or Full width, large for the Pay button.");
  const whilePaying = WHILE_PAYING.find(choice => choice === value.while_paying);
  if (whilePaying) look.while_paying = whilePaying;
  else if (value.while_paying !== undefined) issue(issues, `${path}.while_paying`, "Choose Spinner in the button or Dim the form while paying.");
  const method = METHODS_PICKED.find(choice => choice === value.payment_method_picked);
  if (method) look.payment_method_picked = method;
  else if (value.payment_method_picked !== undefined) {
    issue(issues, `${path}.payment_method_picked`, "Choose None, Wallet, Card or PayPal as the payment method picked first.");
  }
  const secure = readText(value.secure_line, `${path}.secure_line`, issues);
  if (secure !== undefined) look.secure_line = secure;
  const wallets = WALLET_PLACES.find(choice => choice === value.wallet_buttons);
  if (wallets) look.wallet_buttons = wallets;
  else if (value.wallet_buttons !== undefined) issue(issues, `${path}.wallet_buttons`, "Choose Above the card or Below the card for the wallet buttons.");
  if (typeof value.load_on_open === "boolean") look.load_on_open = value.load_on_open;
  else if (value.load_on_open !== undefined) issue(issues, `${path}.load_on_open`, "Turn Load the payment form only when this screen opens on or off.");
  return Object.keys(look).length ? look : undefined;
}

function readSummaryLook(value: unknown, issues?: DynIssue[]): CheckoutProps["summary_look"] {
  if (value === undefined) return;
  const path = "props.summary_look";
  if (!isRecord(value)) {
    issue(issues, path, "Choose how the order summary looks.");
    return;
  }
  checkFields(value, ["discount_save_colour", "total_changes", "new_price", "summary_look", "show_old_new"], path, issues);
  const look: NonNullable<CheckoutProps["summary_look"]> = {};
  if (isFunnelColour(value.discount_save_colour)) look.discount_save_colour = value.discount_save_colour;
  else if (value.discount_save_colour !== undefined) issue(issues, `${path}.discount_save_colour`, "Choose a theme colour.");
  const changes = TOTAL_CHANGES.find(choice => choice === value.total_changes);
  if (changes) look.total_changes = changes;
  else if (value.total_changes !== undefined) issue(issues, `${path}.total_changes`, "Choose Jump or Count to the new price.");
  const newPrice = NEW_PRICES.find(choice => choice === value.new_price);
  if (newPrice) look.new_price = newPrice;
  else if (value.new_price !== undefined) issue(issues, `${path}.new_price`, "Choose Show at once or Count down from the old price.");
  const summaryLook = SUMMARY_LOOKS.find(choice => choice === value.summary_look);
  if (summaryLook) look.summary_look = summaryLook;
  else if (value.summary_look !== undefined) issue(issues, `${path}.summary_look`, "Choose Lines or Boxed for the order summary.");
  if (typeof value.show_old_new === "boolean") look.show_old_new = value.show_old_new;
  else if (value.show_old_new !== undefined) issue(issues, `${path}.show_old_new`, "Turn Show the old and new price of the picked plan on or off.");
  return Object.keys(look).length ? look : undefined;
}

function isProductKey(value: unknown, path: string, issues?: DynIssue[]): value is string {
  if (typeof value === "string" && PRODUCT_KEY.test(value)) return true;
  issue(issues, path, "Choose a product from the offer.");
  return false;
}

function readVariants(value: unknown[], issues?: DynIssue[]): NonNullable<CheckoutProps["picked_first_by_variant"]> {
  const variants: NonNullable<CheckoutProps["picked_first_by_variant"]> = [];
  const labels = new Set<string>();
  for (const [index, row] of value.entries()) {
    const path = `props.picked_first_by_variant[${index}]`;
    if (!isRecord(row)) {
      issue(issues, path, "Choose a version and its first product.");
      continue;
    }
    checkFields(row, ["label", "product"], path, issues);
    let label: string | undefined;
    if (typeof row.label !== "string" || !row.label.trim() || row.label.length > 64) {
      issue(issues, `${path}.label`, "Choose a version with a name between 1 and 64 characters long.");
    } else if (labels.has(row.label)) {
      issue(issues, `${path}.label`, "Choose each version only once.");
    } else {
      label = row.label;
      labels.add(label);
    }
    if (isProductKey(row.product, `${path}.product`, issues) && label !== undefined) {
      variants.push({ label, product: row.product });
    }
  }
  return variants;
}

function readText(value: unknown, path: string, issues?: DynIssue[], limit = 200): string | undefined {
  if (value === undefined) return;
  if (typeof value === "string" && value.length <= limit) return value;
  issue(issues, path, `Enter text up to ${limit} characters long.`);
}

function readTextFields<K extends string>(
  raw: Record<string, unknown>, fields: readonly K[], path: string, issues?: DynIssue[],
): Partial<Record<K, string>> {
  const texts: Partial<Record<K, string>> = {};
  for (const key of fields) {
    const text = readText(raw[key], `${path}.${key}`, issues, key === "badge" ? 24 : 200);
    if (text !== undefined) texts[key] = text;
  }
  return texts;
}

function readNoteWhen(value: unknown, path: string, issues?: DynIssue[]): NoteWhen | undefined {
  const message = "Choose when to show the line under the name.";
  if (!isRecord(value)) {
    issue(issues, path, message);
    return;
  }
  checkFields(value, ["versions", "other_than"], path, issues);
  const when: NoteWhen = {};
  if (value.versions !== undefined) {
    const versions = Array.isArray(value.versions) ? value.versions : [];
    const valid = versions.length > 0 && new Set(versions).size === versions.length &&
      versions.every(label => typeof label === "string" && !!label.trim() && label.length <= 64);
    if (valid) when.versions = versions as string[];
    else issue(issues, `${path}.versions`, "Choose each version once.");
  }
  if (value.other_than !== undefined && isProductKey(value.other_than, `${path}.other_than`, issues)) when.other_than = value.other_than;
  if (!when.versions && !when.other_than) {
    if (value.versions === undefined && value.other_than === undefined) issue(issues, path, message);
    return;
  }
  return when;
}

function readItems(value: Record<string, unknown>, issues?: DynIssue[]): CheckoutProps["items"] {
  const items: [string, CheckoutItem][] = [];
  for (const [key, raw] of Object.entries(value)) {
    const path = `props.items.${key}`;
    if (!isProductKey(key, path, issues)) continue;
    if (!isRecord(raw)) {
      issue(issues, path, "Choose the text or picture to show for this product.");
      continue;
    }
    checkFields(raw, ITEM_FIELDS, path, issues);
    const item: CheckoutItem = readTextFields(raw, ITEM_TEXT_FIELDS, path, issues);
    if (raw.compare_at_cents !== undefined) {
      const cents = raw.compare_at_cents;
      if (typeof cents === "number" && Number.isSafeInteger(cents) && cents > 0 && cents <= 99_999_999) item.compare_at_cents = cents;
      else issue(issues, path + ".compare_at_cents", "Enter a compare-at price from 0.01 to 999999.99 in the offer currency.");
    }
    if (raw.note_when !== undefined) {
      const when = readNoteWhen(raw.note_when, `${path}.note_when`, issues);
      if (when) item.note_when = when;
    }
    if (raw.note_hide !== undefined) {
      const hide = Array.isArray(raw.note_hide) ? raw.note_hide : [];
      if (hide.length && new Set(hide).size === hide.length && hide.every(choice => (NOTE_HIDE_CHOICES as readonly unknown[]).includes(choice))) {
        item.note_hide = NOTE_HIDE_CHOICES.filter(choice => hide.includes(choice));
      } else issue(issues, `${path}.note_hide`, "Choose when to hide the line under the name.");
    }
    if (raw.media !== undefined) {
      if (typeof raw.media !== "string" || !raw.media.trim()) {
        issue(issues, `${path}.media`, "Choose a picture from the media library.");
      } else if (!isPendingMediaRef(raw.media)) {
        const url = mediaUrl(raw.media);
        if (url !== null) item.media = url;
      }
    }
    if (Object.keys(item).length) items.push([key, item]);
  }
  // fromEntries creates an own data property even for a product named "__proto__".
  return items.length ? Object.fromEntries(items) : undefined;
}

function readCheckout(node: Record<string, unknown>, issues?: DynIssue[]): ProjectedProps {
  if (node.props !== undefined && !isRecord(node.props)) {
    issue(issues, "props", "Choose the Checkout settings in the section editor.");
    return { ...CHECKOUT_DEFAULTS, show: { ...CHECKOUT_DEFAULTS.show } };
  }
  const raw: Record<string, unknown> = node.props ?? {};
  checkFields(raw, PROP_FIELDS, "props", issues);
  const props: ProjectedProps = {
    mode: readChoice(raw.mode, MODES, issues, "props.mode", "Choose Buy or One-tap add-on."),
    show: readShow(raw.show, issues),
    plans_look: readChoice(raw.plans_look, PLAN_LOOKS, issues, "props.plans_look", "Choose From theme, Cards, List or Tabs."),
    price_shown: readChoice(raw.price_shown, PRICES_SHOWN, issues, "props.price_shown", "Choose Per day, Per week or Total."),
  };
  const source = readSource(raw.source, issues);
  if (source?.follow_payment && props.mode !== "one_tap") {
    issue(issues, "props.source", "Choose One-tap add-on to use the offer the visitor just paid with.");
  } else if (source) props.source = source;
  else issue(issues, "props.source", "Choose one auction or product offer for Checkout.");

  if (raw.products !== undefined) {
    if (Array.isArray(raw.products)) {
      props.products = raw.products.filter((product, i): product is string => isProductKey(product, `props.products[${i}]`, issues));
    } else issue(issues, "props.products", "Choose the products to show from the offer.");
  }
  const planCardsLook = readPlanCardsLook(raw.plan_cards_look, issues);
  if (planCardsLook) props.plan_cards_look = planCardsLook;
  if (raw.value_multiplier !== undefined) {
    const factor = raw.value_multiplier;
    if (props.mode === "one_tap" && typeof factor === "number" && factor >= 0.01 && factor <= 100) props.value_multiplier = factor;
    else issue(issues, "props.value_multiplier", "Choose a multiplier between 0.01 and 100 for this add-on.");
  }
  if (raw.final_value_base !== undefined) {
    const base = raw.final_value_base;
    const valid = props.mode === "one_tap" && isRecord(base) && Object.keys(base).length === 1;
    if (valid && typeof base.num === "number" && Number.isFinite(base.num)) props.final_value_base = { num: base.num };
    else if (valid && typeof base.var === "string" && parseVarRef(base.var)) props.final_value_base = { var: base.var };
    else issue(issues, "props.final_value_base", "Pick the plan value before rounding and limits on the last add-on.");
  }
  const addonLook = readAddonLook(raw.addon_look, issues);
  if (addonLook) props.addon_look = addonLook;
  const payLook = readPayLook(raw.pay_look, issues);
  if (payLook) props.pay_look = payLook;
  const summaryLook = readSummaryLook(raw.summary_look, issues);
  if (summaryLook) props.summary_look = summaryLook;
  for (const key of PRODUCT_PICKERS) {
    const product = raw[key];
    if (product !== undefined && isProductKey(product, `props.${key}`, issues)) props[key] = product;
  }
  if (raw.picked_first_by_variant !== undefined) {
    if (Array.isArray(raw.picked_first_by_variant)) {
      const variants = readVariants(raw.picked_first_by_variant, issues);
      if (variants.length) props.picked_first_by_variant = variants;
    } else issue(issues, "props.picked_first_by_variant", "Choose a first product for each version.");
  }
  const popularText = readText(raw.popular_text, "props.popular_text", issues);
  if (popularText !== undefined) props.popular_text = popularText;

  if (raw.items !== undefined) {
    if (isRecord(raw.items)) {
      const items = readItems(raw.items, issues);
      if (items) props.items = items;
    } else issue(issues, "props.items", "Choose the products whose text or pictures you want to change.");
  }
  if (raw.texts !== undefined) {
    if (isRecord(raw.texts)) {
      checkFields(raw.texts, TEXT_FIELDS, "props.texts", issues);
      const texts = readTextFields(raw.texts, TEXT_FIELDS, "props.texts", issues);
      if (Object.keys(texts).length) props.texts = texts;
    } else issue(issues, "props.texts", "Enter the text to show in Checkout.");
  }
  for (const flag of FLAGS) {
    const on = raw[flag];
    if (typeof on === "boolean") props[flag] = on;
    else if (on !== undefined) issue(issues, "props." + flag, FLAG_MESSAGES[flag]);
  }
  if (raw.timed_list !== undefined) {
    const timed = raw.timed_list;
    if (isRecord(timed) && typeof timed.list === "string" && PRODUCT_KEY.test(timed.list) &&
      (!("timer" in timed) || (typeof timed.timer === "string" && TIMER_ID.test(timed.timer)))) {
      checkFields(timed, ["list", "timer"], "props.timed_list", issues);
      props.timed_list = { list: timed.list };
      if (typeof timed.timer === "string") props.timed_list.timer = timed.timer;
    } else issue(issues, "props.timed_list", "Choose a price list and a timer.");
  }
  const afterPayment = raw.after_payment;
  if (afterPayment !== undefined) {
    const path = "props.after_payment";
    const message = "Choose a screen to go to after payment.";
    if (isRecord(afterPayment)) {
      checkFields(afterPayment, ["after_payment_go"], path, issues);
      const destination = afterPayment.after_payment_go;
      if (typeof destination === "string" && isPublicId("section", destination)) {
        props.after_payment = { after_payment_go: destination };
      } else issue(issues, `${path}.after_payment_go`, message);
    } else issue(issues, path, message);
  }
  return props;
}

export function validateCheckout(node: Record<string, unknown>): DynIssue[] {
  const issues: DynIssue[] = [];
  readCheckout(node, issues);
  return issues;
}

export function projectCheckout(node: Record<string, unknown>): { props: ProjectedProps } {
  return { props: readCheckout(node) };
}

type CheckoutPlacement = {
  page: "shared" | "funnel" | "popup";
  pageId: number | null;
  displayMode: "screen" | "popup" | null;
};

// Pass one variant's sections in journey order, including its shared first page.
// runtime/engine.ts:2078-2086 finalizes at the end of the page before using a paid destination.
export function isTerminalPaidCheckout(
  props: Pick<CheckoutProps, "mode" | "show">, sections: readonly CheckoutPlacement[], sectionIndex: number,
): boolean {
  const checkout = sections[sectionIndex];
  const isPopup = (section: CheckoutPlacement) => section.page === "popup" || section.displayMode === "popup";
  if (props.mode !== "buy" || !props.show.payment || !checkout || isPopup(checkout)) return false;
  for (let i = sections.length - 1; i > sectionIndex; i--) {
    const last = sections[i]!;
    if (isPopup(last)) continue;
    // A legacy section with no page id occupies a page of its own.
    return checkout.pageId !== null && checkout.pageId === last.pageId && checkout.page === last.page;
  }
  return true;
}

// Studio uses the server render without running visitor packs or resolving an offer.
// Show the configured copy there and reserve the original space until a visitor's prices arrive.
// Editor only: the picked plan's look on the simple plan rows of a canvas without prices, drawn as the page draws it on its cards (plan-css.ts).
// It is not part of PREVIEW_CSS, because the skeleton with PREVIEW_CSS is also in the visitor's page.
const PICKED_ROW = "[data-l9-preview-plan][data-picked]";
const lookRow = (look: string) => `[data-l9-preview-selected=${look}] ${PICKED_ROW}`;
const CIRCLE_ROW = "[data-l9-preview-selected=circle_left] [data-l9-preview-plan]";
export const PICKED_PREVIEW_CSS = `
[data-l9-preview-selected] ${PICKED_ROW}{position:relative;border-color:${role("border")}}
${lookRow("outline")},${lookRow("circle_left")}{border-color:${role("accent")};box-shadow:inset 0 0 0 1px ${role("accent")}}
${lookRow("filled")}{background:${role("button_secondary_bg")};color:var(--lg-dyn-ink-on-button_secondary_bg,inherit)}
${lookRow("tick")}{padding-inline-end:calc(1em + 2 * var(--lg-space-xs))}
${lookRow("tick")}::after{content:"\\2713";position:absolute;inset-inline-end:var(--lg-space-xs);inset-block-end:0}
${CIRCLE_ROW}{position:relative;padding-inline-start:calc(1.15em + 2 * var(--lg-space-sm))}
${CIRCLE_ROW}::before{content:"";position:absolute;inset-inline-start:var(--lg-space-sm);top:50%;transform:translateY(-50%);box-sizing:border-box;width:1.15em;height:1.15em;border:2px solid ${role("border")};border-radius:var(--lg-radius-full)}
${CIRCLE_ROW}[data-picked]::before{border-color:${role("accent")};background:radial-gradient(${role("accent")} 45%,transparent 50%)}
`;
// Editor only: the add-on's own looks. The page adds the same rules with its script (client/style.ts installAddonLookStyle).
export const ADDON_PREVIEW_CSS = `
[data-l9-skip][data-l9-skip-button]{box-sizing:border-box;padding:var(--lg-space-sm) var(--lg-space-md);border:1px solid ${role("border")};border-radius:var(--lg-radius-md);background:${role("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit);text-decoration:none}
[data-l9-under-button]{margin:var(--lg-space-xs) 0 0;text-align:center;font-size:.8em;overflow-wrap:anywhere;color:var(--lg-dyn-ink-checkout-secondary,${role("text_muted")})}
[data-l9-addon-lines=plain] [data-l9-plan]{border-width:0 0 1px;border-radius:0;background:none;box-shadow:none}
`;
const PART_CSS = `
.studio-canvas-render [data-l9-spacer]{display:none}
.studio-canvas-render [data-l9-preview][hidden]{display:grid;gap:var(--lg-space-md);overflow-wrap:anywhere}
[data-l9-preview-part]{display:grid;gap:var(--lg-space-xs)}
`;
const PREVIEW_CSS = PART_CSS + `[data-l9-preview-plan],.l9-preview-pair{display:flex;justify-content:space-between;align-items:baseline;gap:var(--lg-space-md)}
[data-l9-preview-plan]{border:1px solid var(--lg-role-border,var(--lg-border));border-radius:var(--lg-radius-md);padding:var(--lg-space-sm);background:var(--lg-role-card_background,var(--lg-card))}
[data-l9-preview-plan][data-picked]{border-color:var(--lg-role-accent,var(--lg-accent))}
[data-l9-preview-plan] small{display:block;color:var(--lg-role-text_muted,inherit)}
`;

interface PreviewPricing {
  products: { key: string; name: string; price: string; total: string; crossed?: string; unit?: string; crossedUnit?: string; badge?: string;
    comparison?: { crossed: string; badge: string } }[];
  picked: string;
  version: string;
  theme?: Record<string, unknown>;
  deferMedia?: boolean;
}

function renderCheckoutPreview(props: ProjectedProps, prices?: PreviewPricing): string {
  const texts = props.texts ?? {};
  const items = new Map(Object.entries(props.items ?? {}));
  const knownKeys = [props.picked_first, ...items.keys(), props.most_popular].filter((key): key is string => key !== undefined);
  const keys = prices?.products.map(product => product.key) ?? props.products ?? (knownKeys.length ? [...new Set(knownKeys)] : [""]);
  const picked = prices?.picked ?? (props.picked_first && keys.includes(props.picked_first) ? props.picked_first : keys[0] ?? "");
  const priced = new Map(prices?.products.map(product => [product.key, product]));
  const planName = (key: string) => items.get(key)?.name ?? priced.get(key)?.name ?? (key ? key.replace(/_/g, " ") : "Plan");
  const unit = texts.unit ?? (props.price_shown === "per_week" ? "per week" : CHECKOUT_TEXT_DEFAULTS.unit);
  const oneTap = props.mode === "one_tap";
  const unitPrice = props.price_shown === "total" || oneTap || !unit ? "—" : "— " + unit;
  const theme = (key: "plans" | "selected" | "crossed") =>
    checkoutThemeValue(CHECKOUT_THEME_FIELDS.find(field => field.key === key)!, prices?.theme?.[key]);
  const look = props.plans_look === "theme" ? theme("plans") : props.plans_look;
  const pickedLook = props.plan_cards_look?.selected ?? theme("selected");
  const tabs = look === "tabs", buyCards = look === "cards" && !oneTap;
  let panel = "";
  // With prices: the page's own elements (client/plans.ts renderPlans), so that the page's own sheet draws them.
  function pricedPlan(key: string, product: PreviewPricing["products"][number], item: NonNullable<ProjectedProps["items"]>[string] | undefined,
    note: string | undefined, ribbon: string, src: string): string {
    const chosen = key === picked, radios = oneTap && !tabs && keys.length > 1, tag = radios ? "label" : "button";
    const mark = (name: string, text: string | undefined, el = "span", extra = "") =>
      text ? `<${el} data-l9-${name}${extra}>${escapeHtml(text)}</${el}>` : "";
    const heading = mark("heading", item?.heading);
    const card = (inner: string) => `<${tag}${radios ? "" : ' type="button" tabindex="-1"'}${radios ? "" : ` role="${tabs ? "tab" : "radio"}"`} data-l9-plan="${escapeHtml(key)}" data-l9-preview-plan ` +
      `aria-${tabs ? "selected" : "checked"}="${chosen}"${chosen ? " data-picked" : ""}>${inner}</${tag}>`;
    if (tabs && !chosen) return card(escapeHtml(planName(key)));
    const badge = product.comparison?.badge ?? (oneTap ? item?.badge || product.badge : product.badge || item?.badge);
    const popular = mark("popular", ribbon, buyCards ? "span" : "b", buyCards ? ' class="lg-badge"' : "");
    const top = !oneTap ? popular : ribbon || badge ? `<span class="l9-ribbons">${popular}${mark("badge", badge)}</span>` : "";
    const dot = radios
      ? `<input class="l9-dot" type="radio" value="${escapeHtml(key)}" tabindex="-1"${chosen ? " checked" : ""}>`
      : !tabs && (look === "list" || oneTap || pickedLook === "circle_left") ? '<span class="l9-dot" aria-hidden="true"></span>' : "";
    const picture = item?.media ? `<img ${src}="${escapeHtml(item.media)}" alt="${escapeHtml(item.media_alt ?? "")}">` : "";
    const crossed = mark("crossed", product.comparison?.crossed ?? product.crossed, "s");
    const amounts = `<span class="l9-prices">` + (oneTap ? mark("price", product.price) + crossed
      : crossed + (crossed ? '<span class="l9-arrow" aria-hidden="true">\u2192</span>' : "") + mark("price", product.total)) + "</span>";
    const perUnit = product.unit ? `<span data-l9-unit>${mark("crossed", product.crossedUnit, "s")}<b>${escapeHtml(product.unit)}</b>` +
      (unit ? `<small>${escapeHtml(unit)}</small>` : "") + "</span>" : "";
    const beside = !oneTap && !!product.unit;
    const inner = `${top}<span class="l9-row">${dot}${picture}<span class="l9-info"><b data-l9-name>${escapeHtml(planName(key))}</b>` +
      `${oneTap ? "" : mark("badge", badge)}${mark("note", note)}${beside ? amounts : ""}</span><span class="l9-amount">${beside ? "" : amounts}${perUnit}</span></span>`;
    if (!tabs) return heading + card(inner);
    panel = `<div class="l9-panel" role="tabpanel">${heading}${inner}</div>`;
    return card(escapeHtml(planName(key)));
  }
  const rows = keys.map(key => {
    const item = items.get(key);
    const product = priced.get(key);
    const note = !prices || !item?.note_when || item.note_when.versions?.includes(prices.version) ? item?.note : undefined;
    const comparison = product?.comparison;
    const ribbon = item?.ribbon ?? (comparison && item?.badge || (key === props.most_popular ? props.popular_text ?? "Most popular" : ""));
    // A hidden edit canvas shares the visible preview's offer. Assign its
    // image sources only when the operator opens Edit on canvas.
    const src = prices?.deferMedia ? "data-l9-src" : "src";
    if (product) return pricedPlan(key, product, item, note, ribbon, src);
    const secondary = [item?.badge, note, ribbon]
      .filter((copy): copy is string => !!copy)
      .map(copy => `<small>${escapeHtml(copy)}</small>`).join("");
    const heading = item?.heading ? `<small>${escapeHtml(item.heading)}</small>` : "";
    return `<div data-l9-preview-plan${key === picked ? " data-picked" : ""}><span>${heading}<b>${escapeHtml(planName(key))}</b>${secondary}</span><span>${escapeHtml(unitPrice)}</span></div>`;
  }).join("");
  const renewal = props.plan_cards_look?.line_under_button;
  const finePrint = renewal && keys.length
    ? `<small data-l9-preview-renewal class="lg-legal" style="text-align:center">${escapeHtml(renewal)}</small>` : "";
  const pair = (label: string) => `<div class="l9-preview-pair"><span>${escapeHtml(label)}</span><span>${escapeHtml(priced.get(picked)?.total ?? "—")}</span></div>`;
  const actions = addonActionStyles(props.addon_look);
  const customActions = actions.add || actions.skip || actions.above;
  function previewActions() {
    const style = (css: string) => css ? ` style="${escapeHtml(css)}"` : "";
    const under = (prices || customActions) && props.addon_look?.under_button;
    const button = `<button type="button" class="lg-btn" data-l9-add${style(actions.add)}>${escapeHtml(texts.button ?? "Add to my plan")}</button>` +
      (under ? `<p data-l9-under-button>${escapeHtml(under)}</p>` : "");
    const skip = `<button type="button" data-l9-skip${prices && props.addon_look?.skip_as === "button" ? " data-l9-skip-button" : ""}${style(actions.skip)}>${escapeHtml(texts.skip ?? "No thanks")}</button>`;
    return actions.above ? skip + button : button + skip;
  }
  const plans = `<div data-l9-preview-part="plans" class="l9-plans l9-${look}" role="${tabs ? "tablist" : "radiogroup"}" aria-label="${escapeHtml(texts.plans_label ?? CHECKOUT_TEXT_DEFAULTS.plans_label)}">${rows}</div>${panel}`;
  if (prices) {
    const oldPrice = props.plan_cards_look?.crossed ?? theme("crossed");
    // The visitor sets the authored badge colours on the offer host; the canvas scopes them to this offer.
    const badge = badgeColours(props.plan_cards_look).map(([key, value]) => value ? `${key}:${value};` : "").join("");
    return `<div data-l9-preview data-l9-priced data-l9-mode="${props.mode}" data-l9-selected="${pickedLook}" data-l9-crossed-look="${oldPrice}"${props.addon_look?.lines_look === "plain" ? ' data-l9-addon-lines="plain"' : ""}${badge ? ` style="${badge}"` : ""}>` +
      (oneTap ? plans + finePrint + previewActions() : PARTS.filter(({ key }) => props.show[key])
        .map(({ key }) => key === "plans" ? `<div>${plans}</div>${finePrint}` : `<div data-l9-preview-part="${key}">${parts()[key]}</div>`).join("")) + "</div>";
  }
  return PARTS.filter(({ key }) => oneTap ? key === "plans" || key === "payment" : props.show[key])
    .map(({ key }) => `<div data-l9-preview-part="${key}">${parts()[key]}</div>`).join("");
  function parts() { return {
    plans: `<b>${escapeHtml(texts.plans_label ?? CHECKOUT_TEXT_DEFAULTS.plans_label)}</b>${rows}${finePrint}`,
    summary: `<b>Order summary</b>${pair(items.get(picked)?.summary_name ?? planName(picked))}${pair(texts.total ?? "Total today:")}`,
    payment: !oneTap ? "Payment" : customActions ? previewActions() : `<b>${escapeHtml(texts.button ?? "Add to my plan")}</b><span>${escapeHtml(texts.skip ?? "No thanks")}</span>`,
    guarantee: escapeHtml(texts.guarantee ?? "Guarantee line"),
  }; }
}

export function renderPricedCheckout(props: ProjectedProps, prices: PreviewPricing): string {
  if (props.mode === "one_tap") {
    return `<style>${checkoutLayoutCss()}${oneTapCss()}${addonRadioCss}${ADDON_PREVIEW_CSS}[data-l9-preview-plan] .l9-amount{white-space:nowrap}</style>` +
      renderCheckoutPreview(props, prices);
  }
  // The circle at the left is the one picked look that the page keeps outside its layout sheet (client/style.ts installPlanCardStyle).
  const circle = '[data-l9-selected="circle_left"] .l9-cards';
  return `<style>${PART_CSS}.l9-preview-pair{display:flex;justify-content:space-between;align-items:baseline;gap:var(--lg-space-md)}` +
    `[data-l9-priced][data-l9-mode=buy]{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--lg-space-md)}${checkoutLayoutCss()}` +
    `${circle} .l9-row{position:relative;grid-template-columns:minmax(0,1fr);padding-inline-start:calc(1.15em + var(--lg-space-sm))}` +
    `${circle} .l9-dot{position:absolute;inset-inline-start:0;top:50%;transform:translateY(-50%)}` +
    `${circle} [aria-checked=true]{border-color:${role("accent")}}</style>` + renderCheckoutPreview(props, prices);
}

export function renderCheckoutSkeleton(node: Record<string, unknown>): string {
  const props = readCheckout(node);
  const spacers = PARTS.filter(part => props.show[part.key]).map(part =>
    `<div data-l9-spacer aria-hidden="true" style="height:var(${part.height})"></div>`,
  ).join("");
  return `${spacers}<style>${PREVIEW_CSS}</style><div data-l9-preview hidden>${renderCheckoutPreview(props)}</div>`;
}
