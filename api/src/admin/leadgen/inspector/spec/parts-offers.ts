import { allControlsOf, std } from "../engine";
import type { Binding, SpecFile } from "../types";
import { ACCOUNT_MESSAGES_OWNER, ACCOUNT_MESSAGES_OWNS, ACCOUNT_MESSAGES_WIDGET_ID } from "../widgets/checkout-ids";

const planCards = "part-plan-cards";
const checkout = "part-checkout";
const exitOffer = "part-exit-offer";
const addon = "part-addon-offer";
const account = "part-create-account";
const getApp = "part-get-app";

const entries = [
  addon,
  checkout,
  account,
  exitOffer,
  getApp,
  planCards,
] as const;

// resolveEntry prefers the longer equality path. WC-1 one-tap add-on route: the combined
// key keeps a one-tap add-on with its payment panel hidden (Walk 41, Walk 42) on the add-on entry.
export const typeMap: Readonly<Record<string, string>> = {
  Checkout: "part-checkout",
  "Checkout?props.show.payment=false": planCards,
  "Checkout?props.mode=one_tap": addon,
  "Checkout?props.mode=one_tap&props.show.payment=false": addon,
  GetApp: getApp,
};

const content = planCards + "/content/";
const onePlan = content + "one-plan-more-settings-4-week/";
const style = planCards + "/style/";
const animation = planCards + "/animation/";
const action = planCards + "/action/";

const planBindings: Record<string, Binding> = {
  ...std(planCards),
  [content + "offer-from"]: {
    kind: "widget",
    widget: "checkout",
    covers: [
      content + "offer-from", content + "plans-shown", content + "order", content + "picked-first",
      content + "most-popular", content + "most-popular-text", content + "unit-text",
      content + "plans-label-read-aloud-by-screen-readers", onePlan + "heading-above-the-card",
      onePlan + "name-in-the-order-summary", onePlan + "picture", onePlan + "picture-description",
      onePlan + "show-the-line-under-the-name-only-after-the-visitor-picks-an", onePlan + "another-plan-than",
      onePlan + "hide-the-line-while", content + "per-a-b-version/versions", action + "discount-while-a-timer-runs",
    ],
    // The selected offer supplies the product keys and the versions picker supplies the labels.
    // l9/model.ts:117, 164, 230, 284–335; dynamic/l9/inspector.ts:28–30 (copy and its value picker).
    owns: [
      "props.source", "props.products", "props.picked_first", "props.most_popular", "props.popular_text",
      "props.items", "props.picked_first_by_variant", "props.timed_list", "props.texts.unit",
      "props.texts.plans_label", "props.dyn.vars.spans",
    ],
  },
  [content + "warnings-on-this-part"]: { kind: "readonly", source: "check", describe: "part-warnings" },
  [content + "advanced/saved-looks"]: { kind: "action", action: "look-save" },
  // l9/model.ts:8–9, 85–90, 275–276. Explicit legacy defaults display the same chip as an absent path.
  [style + "layout"]: {
    kind: "scalar", owner: "part", path: "props.plans_look", key: "existing:props.plans_look",
    absentOption: "Funnel default", valueMap: [
      { option: "Funnel default", stored: "theme" }, { option: "Cards", stored: "cards" },
      { option: "List", stored: "list" }, { option: "Tabs", stored: "tabs" },
    ],
  },
  [style + "price-shown"]: {
    kind: "scalar", owner: "part", path: "props.price_shown", key: "existing:props.price_shown",
    absentOption: "Per day", valueMap: [
      { option: "Per day", stored: "per_day" }, { option: "Per week", stored: "per_week" },
      { option: "Total", stored: "total" },
    ],
  },
  // l9/model.ts:40, 324–327 accepts both stored booleans, including a legacy explicit false.
  [style + "cross-out-the-old-unit-price-too"]: {
    kind: "scalar", owner: "part", path: "props.cross_unit", key: "existing:props.cross_unit",
  },
  // components/content-schema.ts:557–562. Corners is on the component node.
  [style + "corners"]: {
    kind: "scalar", owner: "part", path: "design_overrides.corners", key: "existing:design_overrides.corners",
    absentOption: "Funnel default", valueMap: [
      { option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" },
    ],
  },
  [style + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [style + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
  [style + "look-for-the-whole-funnel"]: { kind: "action", action: "look-funnel-default" },
  // keys/9a.ts K9a-02, -07, -08, -10, -11; l9/client/plans.ts:90-114 and pack.ts:285 draw an absent field
  // exactly as the absent option (plain price, regular size, one under another, still ribbon, tap picks).
  [style + "price-look"]: {
    kind: "scalar", owner: "part", path: "props.plan_cards_look.price_look", key: "K9a-02", absentOption: "Plain", valueMap: [
      { option: "Plain", stored: "plain" }, { option: "Price tag", stored: "price_tag" },
      { option: "Big digits, small cents", stored: "big_digits_small_cents" },
    ],
  },
  [style + "size"]: {
    kind: "scalar", owner: "part", path: "props.plan_cards_look.size", key: "K9a-07", absentOption: "Regular", valueMap: [
      { option: "Compact", stored: "compact" }, { option: "Regular", stored: "regular" }, { option: "Large", stored: "large" },
    ],
  },
  [style + "columns-on-desktop"]: {
    kind: "scalar", owner: "part", path: "props.plan_cards_look.columns_desktop", key: "K9a-08", absentOption: "One under another",
    valueMap: [{ option: "One under another", stored: "one_under_another" }, { option: "Side by side", stored: "side_side" }],
  },
  [animation + "most-popular-ribbon"]: {
    kind: "scalar", owner: "part", path: "props.plan_cards_look.most_popular_ribbon", key: "K9a-10", absentOption: "Still",
    valueMap: [{ option: "Still", stored: "still" }, { option: "Gentle pulse", stored: "gentle_pulse" }],
  },
  [action + "tapping-a-plan"]: {
    kind: "scalar", owner: "part", path: "props.plan_cards_look.tap_action", key: "K9a-11", absentOption: "Picks it",
    valueMap: [{ option: "Picks it", stored: "picks" }, { option: "Picks it and opens the checkout", stored: "picks_opens_checkout" }],
  },
};

const checkoutContent = checkout + "/content/";
const methods = checkoutContent + "payment-methods/";
const summary = checkoutContent + "order-summary/";
const legal = checkoutContent + "guarantee-and-legal/";
const checkoutStyle = checkout + "/style/";
const checkoutAction = checkout + "/action/";
const productOffers = "/admin/leadgen/dyn/l8/offers";

const checkoutBindings: Record<string, Binding> = {
  ...std(checkout),
  // l9/model.ts:117–155. The source picker reads offers and splits. Show edits
  // four separately optional booleans, including explicitly stored defaults.
  [checkoutContent + "offer-from"]: {
    kind: "widget", widget: "checkout",
    covers: [checkoutContent + "offer-from", checkoutContent + "show"],
    owns: ["props.source", "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",
      "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant"],
  },
  // l9/model.ts:31–45, 318–328. An empty saved override can suppress default
  // copy. The binder keeps it on open and clears the path on an explicit clear.
  [summary + "total-line"]: { kind: "scalar", owner: "part", path: "props.texts.total", key: "existing:props.texts.total", absentOption: "" },
  [summary + "discount-line"]: { kind: "scalar", owner: "part", path: "props.texts.discount_line", key: "existing:props.texts.discount_line", absentOption: "" },
  [summary + "show-what-they-save"]: { kind: "scalar", owner: "part", path: "props.show_save_line", key: "existing:props.show_save_line" },
  [summary + "save-line"]: { kind: "scalar", owner: "part", path: "props.texts.save_line", key: "existing:props.texts.save_line", absentOption: "" },
  [summary + "show-the-total-per-day"]: { kind: "scalar", owner: "part", path: "props.show_day_total", key: "existing:props.show_day_total" },
  [summary + "per-day-total-line"]: { kind: "scalar", owner: "part", path: "props.texts.day_total", key: "existing:props.texts.day_total", absentOption: "" },
  [summary + "show-the-per-day-and-save-lines-only-while-there-is-a-discou"]: {
    kind: "scalar", owner: "part", path: "props.only_on_discount", key: "existing:props.only_on_discount",
  },
  [legal + "guarantee-line"]: { kind: "scalar", owner: "part", path: "props.texts.guarantee", key: "existing:props.texts.guarantee", absentOption: "" },
  // l8/model.ts:38–47 and l9/client/price.ts:29. The product offer owns both
  // wallets and layout. Neither field is an override on a Checkout.
  [methods + "from-the-offer"]: { kind: "readonly", owner: "offer", source: "computed", describe: "Payment methods from the offer", path: "settings.wallets" },
  [methods + "layout"]: { kind: "readonly", owner: "offer", source: "computed", describe: "Payment methods layout", path: "settings.wallets.layout" },
  [methods + "btns-6"]: { kind: "link", to: productOffers },
  // keys/9a.ts K9a-12..K9a-16 and l9/model.ts readPayLook. Nothing stored draws today's form
  // (l10/client/ui.ts: wallets above the card, nothing picked first, no logos, no secure or legal line).
  [methods + "wallet-buttons"]: {
    kind: "scalar", owner: "part", path: "props.pay_look.wallet_buttons", key: "K9a-12", absentOption: "Above the card",
    valueMap: [{ option: "Above the card", stored: "above_card" }, { option: "Below the card", stored: "below_card" }],
  },
  [methods + "payment-method-picked-first"]: {
    kind: "scalar", owner: "part", path: "props.pay_look.payment_method_picked", key: "K9a-13", absentOption: "None",
    valueMap: [
      { option: "None", stored: "none" }, { option: "Wallet", stored: "wallet" },
      { option: "Card", stored: "card" }, { option: "PayPal", stored: "paypal" },
    ],
  },
  [methods + "card-brand-logos-in-the-card-field"]: {
    kind: "scalar", owner: "part", path: "props.pay_look.card_brand_logos", key: "K9a-14",
  },
  [legal + "secure-line"]: { kind: "scalar", owner: "part", path: "props.pay_look.secure_line", key: "K9a-15", absentOption: "" },
  [legal + "legal-line-above-pay"]: {
    kind: "scalar", owner: "part", path: "props.pay_look.legal_line_above", key: "K9a-16", absentOption: "",
  },
  [checkoutContent + "advanced/saved-looks"]: { kind: "action", action: "look-save" },
  [checkoutStyle + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [checkoutStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
  [checkoutStyle + "look-for-the-whole-funnel"]: { kind: "action", action: "look-funnel-default" },
};

const addonContent = addon + "/content/";
const addonStyle = addon + "/style/";
const addonAction = addon + "/action/";
const addonBindings: Record<string, Binding> = {
  ...std(addon),
  // dynamic/l9/inspector.ts:25–26 and l9/client/onetap.ts:131–133 use these two overrides.
  [addonContent + "button-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.button", key: "existing:props.texts.button", absentOption: "",
  },
  [addonContent + "skip-text"]: {
    kind: "scalar", owner: "part", path: "props.texts.skip", key: "existing:props.texts.skip", absentOption: "",
  },
  [addonStyle + "steps-on-top"]: {
    kind: "scalar", owner: "part", path: "props.addon_look.steps_shown", key: "K9a-29", seed: "drawn",
    valueMap: [{ option: "Hidden", stored: "hidden" }, { option: "Shown", stored: "shown" }],
  },
};

const accountMessages = account + "/content/messages-6/messages";
const accountWait = account + "/action/wait-at-most";
const accountBindings: Record<string, Binding> = {
  // The catalogue gives the table one id. Its two password-question rows need
  // the question resolver for hidden_typing.mismatch_text and hidden_typing.short_text.
  [accountMessages]: {
    kind: "widget", widget: ACCOUNT_MESSAGES_WIDGET_ID, owner: ACCOUNT_MESSAGES_OWNER,
    covers: [accountMessages, accountWait], owns: ACCOUNT_MESSAGES_OWNS,
  },
};

const appContent = getApp + "/content/";
const appStyle = getApp + "/style/";
const getAppBindings: Record<string, Binding> = {
  ...Object.fromEntries(Object.entries(std(getApp)).filter(([, binding]) =>
    binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("GetApp"))),
  // l4/button-action.ts validates the three device links and the tab choice as one link action.
  [appContent + "iphone-link"]: {
    kind: "widget", widget: "dyn-group", config: { groupKey: "button_action" },
    covers: [appContent + "iphone-link", appContent + "android-link", appContent + "other-devices-link", getApp + "/action/opens"],
    owns: ["props.dyn.button_action"],
  },
  [appContent + "buttons-shown"]: {
    kind: "scalar", owner: "part", path: "props.buttons_shown", key: "K9a-33", seed: "drawn",
    valueMap: [{ option: "Both", stored: "both" }, { option: "Only the visitor’s store", stored: "visitor_store" }],
  },
  [appContent + "app-store-rating"]: {
    kind: "scalar", owner: "part", path: "props.app_store_rating", key: "K9a-34", absentOption: "",
  },
  [appContent + "google-play-rating"]: {
    kind: "scalar", owner: "part", path: "props.google_play_rating", key: "K9a-35", absentOption: "",
  },
  [appStyle + "badge-look"]: {
    kind: "scalar", owner: "part", path: "props.badge_look", key: "K9a-36", seed: "drawn",
    valueMap: [
      { option: "Store badge", stored: "store_badge" }, { option: "With rating", stored: "rating" },
      { option: "Button look", stored: "button_look" },
    ],
  },
  [appStyle + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [appStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
};

const exitAddressing = "NEEDS: exit-offer addressing — Studio passes the selected pop-up rule id (lane 10's ?popup=) and entryForNode maps that pop-up section + rule to part-exit-offer (lane 1/lane 10 follow-up)";
const exitPrerequisites: Readonly<Record<string, string>> = {
  [exitOffer + "/content/when-an-answer-is-empty-show"]: "L5b-18",
  [exitOffer + "/content/show-the-old-and-new-price-of-the-picked-plan"]: "L9a-27",
  [exitOffer + "/content/offers-in-the-split-without-this-price-list"]: "L10-20",
  [exitOffer + "/style/decline-as"]: "L9a-26",
  [exitOffer + "/animation/new-price"]: "L9a-21",
  [exitOffer + "/action/never-right-after-another-pop-up-was-declined"]: "L9a-27",
};

const noPartKey = "Only the shared checkout theme has this setting. A change here must apply to this part only.";
const pendingReasons: Record<string, string> = {
  [content + "line-under-the-button-follows-the-picked-plan"]: "L9a-33 supplies K9a-01 and the picked-plan tokens.",
  [style + "badge-look"]: "L9a-30 supplies K9a-03.",
  [style + "badge-and-tag-on-plans-not-picked"]: "L9a-30 supplies K9a-04.",
  [style + "ribbon-look"]: "L9a-32 supplies K9a-05.",
  [style + "ribbon-colour"]: "L9a-32 supplies K9a-06.",
  [animation + "when-a-plan-is-picked"]: "L9a-31 supplies K9a-09.",
  [style + "picked-plan"]: "L9a-31 adds Circle on the left to theme key K9a-38. " + noPartKey,
  [style + "old-price"]: noPartKey,
  [style + "old-price-colour"]: noPartKey,
  [style + "badge-colour"]: noPartKey,
  [animation + "plans-come-in"]: "The per-item reveal option is unavailable on Checkout. Its validator and visitor plan renderer need to support this choice.",
  [checkoutContent + "warnings-on-this-part"]: "NEEDS: L1-23",
  [checkoutContent + "buttons-and-labels-9/buttons-and-labels"]: "NEEDS: L9a-20",
  [checkoutContent + "card-and-bank-problems-7/card-and-bank-problems"]: "NEEDS: L9a-20",
  [checkoutContent + "loading-problems-9/loading-problems"]: "NEEDS: L9a-20",
  [checkoutContent + "account-problems-8/account-problems"]: "NEEDS: L9a-20",
  [checkoutContent + "plan-and-price-problems-9/plan-and-price-problems"]: "NEEDS: L9a-20",
  [checkoutContent + "busy-please-wait-10/busy-please-wait"]: "NEEDS: L9a-20",
  [checkoutContent + "paypro-9/paypro"]: "NEEDS: L9a-20",
  [checkoutStyle + "summary-look"]: "NEEDS: L9a-22",
  [checkoutStyle + "width"]: "NEEDS: a Checkout width setting for Narrow card on desktop independent of Width in its row",
  [checkoutStyle + "discount-and-save-colour"]: "NEEDS: L9a-18",
  [checkoutStyle + "card-fields"]: "NEEDS: L9a-17b",
  [checkoutStyle + "pay-button"]: "NEEDS: L9a-20",
  [checkoutStyle + "messages-show"]: "NEEDS: L9a-19",
  [checkout + "/animation/while-paying"]: "NEEDS: L9a-21",
  [checkout + "/animation/when-the-total-changes"]: "NEEDS: L9a-21",
  [checkoutAction + "after-payment-go-to"]: "NEEDS: L9a-17a",
  [checkoutAction + "if-payment-fails"]: "NEEDS: stored key not found (searched: l9/model.ts, l9/client/pay.ts, l10/client/pack-checkout.ts)",
  [checkoutAction + "load-the-payment-form-only-when-this-screen-opens"]: "NEEDS: stored key not found (searched: l9/model.ts, l9/client/pack.ts, l9/client/pack-payment.ts, l9/client/pay.ts)",
  // The legacy source picker only collects offer: and auction: (dynamic/l9/inspector.ts:372–378).
  [addonContent + "offer-from"]: "NEEDS: the Checkout picker to offer and collect K9a-40 (follow_payment) alongside saved offers and splits.",
  [addonContent + "add-on"]: "NEEDS: the Checkout widget to populate Add-on with products from the selected offer, including follow_payment sources.",
  [addonContent + "visitor-picks"]: "NEEDS: the Checkout widget to connect Visitor picks to the one or more add-ons stored in props.products.",
  [addonContent + "price-lines"]: "NEEDS: the selected offer's computed price rows for the read-only Line, Old and New columns.",
  [addonContent + "line-under-the-button"]: "NEEDS: a Checkout setting read under the one-tap purchase button.",
  [addonContent + "add-on-messages-10/add-on-messages"]: "NEEDS: L9a-20 grouped add-on messages editor.",
  [addonContent + "advanced/saved-looks"]: "NEEDS: Studio handlers to save and apply a part look.",
  [addonStyle + "price-lines-look"]: "NEEDS: the one-tap price lines' Boxed and Plain lines setting.",
  [addonStyle + "skip-as"]: "NEEDS: a style setting for the skip button in l9/client/onetap.ts.",
  [addonStyle + "more-placement/height"]: "NEEDS: the Studio height action to read the selected add-on's height into this control.",
  [addonStyle + "more-placement/side-by-side-with-the-next-part"]: "NEEDS: the Studio placement action to display this add-on's actual row.",
  [addonStyle + "look-for-the-whole-funnel"]: "NEEDS: L8b-07 funnel default targets and Studio handlers for the add-on look.",
  [addonAction + "how-it-charges-from-the-offer"]: "NEEDS: the selected offer's read-only add-on names, charge routes and payment kinds.",
  [addonAction + "after-buying"]: "NEEDS: a destination picker and stored routing target for an accepted add-on.",
  [addonAction + "after-skipping"]: "NEEDS: a destination picker and stored routing target for a skipped add-on.",
};

for (const id of allControlsOf([exitOffer])) {
  pendingReasons[id] = exitPrerequisites[id] ? exitAddressing + ". NEEDS: " + exitPrerequisites[id] : exitAddressing;
}

// studio/add-part.ts:99–105 points to the questions and Funnel connections. No stored
// node identifies their combined view. Part-owned edits need the actual question or
// container. Only the register-cell widget already resolves its own record.
for (const id of allControlsOf([account])) {
  if (id !== accountMessages && id !== accountWait) {
    pendingReasons[id] = "NEEDS: Studio addressing for the Create account view and its registration questions.";
  }
}
pendingReasons[account + "/content/fields"] = "NEEDS: the registration questions' labels and locked question names with links to those questions.";
pendingReasons[account + "/style/eye-to-show-the-password"] = "NEEDS: the registration password question that owns props.dyn.hidden_typing.show_hide.";
pendingReasons[account + "/action/saves-to"] = "NEEDS: a link to the current quote's Funnel connections from the Create account view.";

pendingReasons[appContent + "open-the-app-link-text"] = "NEEDS: registry key";
pendingReasons[appStyle + "arrange"] = "NEEDS: registry key";
pendingReasons[appContent + "advanced/saved-looks"] = "NEEDS: Studio storage and actions to save and apply a GetApp look.";
pendingReasons[appStyle + "more-placement/pull-up-over-the-part-above"] = "NEEDS: a pull_up setting accepted on GetApp. The registered group accepts containers only.";
pendingReasons[appStyle + "look-for-the-whole-funnel"] = "NEEDS: a GetApp setting in the funnel theme and its FUNNEL_DEFAULT_TARGETS entry.";

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: { ...planBindings, ...checkoutBindings, ...addonBindings, ...accountBindings, ...getAppBindings },
  pending: Object.keys(pendingReasons),
  pendingReasons,
};
