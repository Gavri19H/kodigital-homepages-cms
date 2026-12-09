import { allControlsOf, std } from "../engine";
import type { Binding, SpecFile } from "../types";

const planCards = "part-plan-cards";
const checkout = "part-checkout";
const exitOffer = "part-exit-offer";

const entries = [
  "part-addon-offer",
  checkout,
  "part-create-account",
  exitOffer,
  "part-get-app",
  planCards,
] as const;

// resolveEntry prefers the longer equality path. With both predicates present,
// an add-on with its payment panel explicitly hidden opens as Plan cards.
export const typeMap: Readonly<Record<string, string>> = {
  Checkout: "part-checkout",
  "Checkout?props.show.payment=false": planCards,
  "Checkout?props.mode=one_tap": "part-addon-offer",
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
  [checkoutContent + "advanced/saved-looks"]: { kind: "action", action: "look-save" },
  [checkoutStyle + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [checkoutStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
  [checkoutStyle + "look-for-the-whole-funnel"]: { kind: "action", action: "look-funnel-default" },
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
  [style + "price-look"]: "L9a-32 supplies K9a-02.",
  [style + "badge-look"]: "L9a-30 supplies K9a-03.",
  [style + "badge-and-tag-on-plans-not-picked"]: "L9a-30 supplies K9a-04.",
  [style + "ribbon-look"]: "L9a-32 supplies K9a-05.",
  [style + "ribbon-colour"]: "L9a-32 supplies K9a-06.",
  [style + "size"]: "L9a-32 supplies K9a-07.",
  [style + "columns-on-desktop"]: "L9a-31 supplies K9a-08.",
  [animation + "when-a-plan-is-picked"]: "L9a-31 supplies K9a-09.",
  [animation + "most-popular-ribbon"]: "L9a-32 supplies K9a-10.",
  [action + "tapping-a-plan"]: "L9a-34 supplies K9a-11.",
  [style + "picked-plan"]: "L9a-31 adds Circle on the left to theme key K9a-38. " + noPartKey,
  [style + "old-price"]: noPartKey,
  [style + "old-price-colour"]: noPartKey,
  [style + "badge-colour"]: noPartKey,
  [animation + "plans-come-in"]: "The per-item reveal option is unavailable on Checkout. Its validator and visitor plan renderer need to support this choice.",
  [checkoutContent + "warnings-on-this-part"]: "NEEDS: L1-23",
  [methods + "wallet-buttons"]: "NEEDS: L9a-23a",
  [methods + "payment-method-picked-first"]: "NEEDS: L9a-21",
  [methods + "card-brand-logos-in-the-card-field"]: "NEEDS: L9a-17b",
  [legal + "secure-line"]: "NEEDS: L9a-22",
  [legal + "legal-line-above-pay"]: "NEEDS: L9a-19",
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
};

for (const id of allControlsOf([exitOffer])) {
  pendingReasons[id] = exitPrerequisites[id] ? exitAddressing + ". NEEDS: " + exitPrerequisites[id] : exitAddressing;
}

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: { ...planBindings, ...checkoutBindings },
  pending: [...allControlsOf(entries.filter(entry => entry !== planCards && entry !== checkout && entry !== exitOffer)), ...Object.keys(pendingReasons)],
  pendingReasons,
};
