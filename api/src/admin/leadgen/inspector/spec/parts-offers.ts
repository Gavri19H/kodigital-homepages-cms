import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../public/leadgen/designs/theme";
import { KEYS_9A } from "../../../../public/leadgen/dynamic/keys/9a";
import { popupPanels } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { RENEWAL_LINE_TOKENS } from "../../../../public/leadgen/dynamic/l9/model";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { CONDITION_EDITOR_SCRIPT } from "../../dynamic/l7/condition-editor";
import { checkoutMessageGroups } from "../../dynamic/l9/inspector";
import { VISITOR_RULE_FIELDS } from "../../rule-fields-visitor";
import { RULES_BUILDER_SCRIPT } from "../../ui-rules-builder";
import { allControlsOf, std } from "../engine";
import type { Binding, ScalarBinding, SpecFile } from "../types";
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

function checkoutField(key: string, options: Partial<Pick<ScalarBinding, "absentOption" | "colour" | "seed" | "valueMap">> = {}): ScalarBinding {
  const field = KEYS_9A.find(field => field.id === key && field.record === "part-type:Checkout")!;
  return { kind: "scalar", owner: "part", forTypes: ["Checkout"], key, path: field.path, ...options };
}

function checkoutChoice(key: string, choices: Record<string, string>, absentOption?: string): ScalarBinding {
  return checkoutField(key, {
    seed: "drawn", absentOption, valueMap: Object.entries(choices).map(([option, stored]) => ({ option, stored })),
  });
}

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
  [content + "line-under-the-button-follows-the-picked-plan"]: checkoutField("K9a-01", { absentOption: "" }),
  [style + "price-look"]: checkoutChoice("K9a-02", {
    Plain: "plain", "Price tag": "price_tag", "Big digits, small cents": "big_digits_small_cents",
  }, "Plain"),
  [style + "badge-look"]: checkoutChoice("K9a-03", { Pill: "pill", "Square tag": "square_tag", "Text only": "text_only" }),
  [style + "badge-and-tag-on-plans-not-picked"]: checkoutChoice("K9a-04", { "Same colour": "same_colour", Grey: "grey" }, "Same colour"),
  [style + "ribbon-look"]: checkoutChoice("K9a-05", { "Band above the card": "band_above_card", "Corner tag": "corner_tag" }),
  [style + "ribbon-colour"]: checkoutField("K9a-06", { colour: "theme-role", absentOption: "Theme: Brand" }),
  [style + "size"]: checkoutChoice("K9a-07", { Compact: "compact", Regular: "regular", Large: "large" }, "Regular"),
  [style + "columns-on-desktop"]: checkoutChoice("K9a-08", {
    "One under another": "one_under_another", "Side by side": "side_side",
  }, "One under another"),
  [animation + "when-a-plan-is-picked"]: checkoutChoice("K9a-09", { None: "none", Pop: "pop", Glow: "glow" }, "None"),
  [animation + "most-popular-ribbon"]: checkoutChoice("K9a-10", { Still: "still", "Gentle pulse": "gentle_pulse" }, "Still"),
  [action + "tapping-a-plan"]: checkoutChoice("K9a-11", {
    "Picks it": "picks", "Picks it and opens the checkout": "picks_opens_checkout",
  }, "Picks it"),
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
  // INT-M18: R2-4/R2-7 bindings for these controls already exist above (L9a checkoutField/checkoutChoice, same KEYS_9A keys).
};

const checkoutContent = checkout + "/content/";
const methods = checkoutContent + "payment-methods/";
const summary = checkoutContent + "order-summary/";
const legal = checkoutContent + "guarantee-and-legal/";
const checkoutStyle = checkout + "/style/";
const checkoutAction = checkout + "/action/";
const productOffers = "/admin/leadgen/dyn/l8/offers";
const checkoutMessageTables = [
  "buttons-and-labels-9/buttons-and-labels", "card-and-bank-problems-7/card-and-bank-problems",
  "loading-problems-9/loading-problems", "account-problems-8/account-problems",
  "plan-and-price-problems-9/plan-and-price-problems", "busy-please-wait-10/busy-please-wait", "paypro-9/paypro",
].map(suffix => checkoutContent + suffix);
const addonMessageTable = addon + "/content/add-on-messages-10/add-on-messages";

function messagePaths(oneTap: boolean): string[] {
  return checkoutMessageGroups.filter(group => (group.mode === "one_tap") === oneTap)
    .flatMap(group => group.fields.map(field => "props.texts." + field.key));
}

const checkoutBindings: Record<string, Binding> = {
  ...std(checkout),
  // l9/model.ts:117–155. The source picker reads offers and splits. Show edits
  // four separately optional booleans, including explicitly stored defaults.
  [checkoutContent + "offer-from"]: {
    kind: "widget", widget: "checkout",
    covers: [checkoutContent + "offer-from", checkoutContent + "show", ...checkoutMessageTables],
    owns: ["props.source", "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",
      "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
      ...messagePaths(false), "props.dyn.vars.spans",
      // The slot's Price list / Timer pair (inspector-plans.ts:27–34) times the payment sheet's own price (l9/client/pay.ts:73).
      "props.timed_list"],
  },
  [methods + "wallet-buttons"]: checkoutChoice("K9a-12", { "Above the card": "above_card", "Below the card": "below_card" }, "Above the card"),
  [methods + "payment-method-picked-first"]: checkoutChoice("K9a-13", { None: "none", Wallet: "wallet", Card: "card", PayPal: "paypal" }),
  [methods + "card-brand-logos-in-the-card-field"]: checkoutField("K9a-14", { seed: "drawn" }),
  [legal + "secure-line"]: checkoutField("K9a-15", { absentOption: "" }),
  [legal + "legal-line-above-pay"]: checkoutField("K9a-16", { absentOption: "" }),
  [checkoutStyle + "summary-look"]: checkoutChoice("K9a-17", { Lines: "lines", Boxed: "boxed" }),
  [checkoutStyle + "discount-and-save-colour"]: checkoutField("K9a-18", { colour: "theme-role", absentOption: "Theme: Error" }),
  [checkoutStyle + "card-fields"]: checkoutChoice("K9a-19", { "Funnel default": "funnel_default", Boxed: "boxed", Filled: "filled" }, "Funnel default"),
  [checkoutStyle + "pay-button"]: checkoutChoice("K9a-20", { "Funnel default": "funnel_default", "Full width, large": "full_width_large" }, "Funnel default"),
  [checkoutStyle + "messages-show"]: checkoutChoice("K9a-21", {
    "Under the Pay button": "under_pay_button", "In a box above the form": "box_above_form",
  }, "Under the Pay button"),
  [checkout + "/animation/while-paying"]: checkoutChoice("K9a-22", { "Spinner in the button": "spinner_button", "Dim the form": "dim_form" }),
  [checkout + "/animation/when-the-total-changes"]: checkoutChoice("K9a-23", {
    Jump: "jump", "Count to the new price": "count_new_price",
  }, "Jump"),
  [checkoutAction + "after-payment-go-to"]: checkoutField("K9a-25", { absentOption: "" }),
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
  // INT-M18: R2-4/R2-7 bindings for these controls already exist above (L9a checkoutField/checkoutChoice, same KEYS_9A keys).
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
  [addonContent + "offer-from"]: {
    kind: "widget", widget: "checkout",
    covers: [addonContent + "offer-from", addonContent + "add-on", addonContent + "visitor-picks", addonMessageTable],
    owns: ["props.source", "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
      ...messagePaths(true), "props.dyn.vars.spans"],
  },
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
const accountExisting = account + "/action/email-already-has-an-account";
const accountExistingPath = "plan[].cells[op=register].rules.on_existing";
const accountBindings: Record<string, Binding> = {
  [account + "/action/saves-to"]: { kind: "link", to: "/admin/leadgen/quotes" },
  [accountExisting]: {
    kind: "widget", widget: ACCOUNT_MESSAGES_WIDGET_ID, owner: ACCOUNT_MESSAGES_OWNER,
    covers: [accountExisting], owns: [accountExistingPath],
  },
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

const exitContent = exitOffer + "/content/";
const exitStyle = exitOffer + "/style/";
const exitAction = exitOffer + "/action/";
const popupOwner = "quote-area:popups";
const onScreens = exitAction + "on-screens";
const opensWhen = exitAction + "opens-when";
const onlyWhen = exitAction + "only-when";

// openPopupRule resolves the rule id AND section id, then passes its row to the binder.
const exitBindings: Record<string, Binding> = {
  [opensWhen]: {
    kind: "widget", widget: "rules", owner: popupOwner, covers: [opensWhen, onlyWhen],
    owns: ["rules.$row.trigger", "rules.$row.show_when"], config: { use: "popup-rule" },
  },
  [onScreens]: {
    kind: "widget", widget: "list", owner: popupOwner, covers: [onScreens], owns: ["rules.$row.where"],
    config: { mode: "values", path: "rules.$row.where" },
  },
  [exitAction + "never-right-after-another-pop-up-was-declined"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.exit.never_right_after", key: "K9a-28",
  },
  [exitStyle + "shape"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.shape", key: "existing:rules[].shape",
    absentOption: "Theme pop-up frame", valueMap: [
      { option: "Card over dimmed page", stored: "card" }, { option: "Sheet from bottom", stored: "sheet" },
      { option: "Full screen", stored: "full" }, { option: "Sheet on phones, card on desktop", stored: "sheet_card" },
      { option: "Small toast", stored: "toast" },
    ],
  },
  [exitStyle + "panel-colour"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.panel", key: "existing:rules[].panel",
    colour: "theme-role", absentOption: "Theme: Cards and pop-ups",
    valueMap: popupPanels.map(role => ({ option: FUNNEL_TOKEN_ROLE_LABELS[role], stored: role })),
  },
  [exitAction + "how-often"]: {
    kind: "scalar", owner: popupOwner, path: "rules.$row.once", key: "existing:rules[].once",
    absentOption: "Once per visitor", valueMap: [
      { option: "Once per visitor", stored: true }, { option: "Once per screen visit", stored: "screen_visit" },
      { option: "Every time", stored: false },
    ],
  },
};

const noPartKey = "NEEDS: a Plan cards override on Checkout. The existing checkout theme setting changes every part.";
const pendingReasons: Record<string, string> = {
  [style + "picked-plan"]: noPartKey + " K9a-38 belongs to the saved theme.",
  [style + "old-price"]: noPartKey,
  [style + "old-price-colour"]: noPartKey,
  [style + "badge-colour"]: noPartKey,
  [animation + "plans-come-in"]: "NEEDS: a per-item reveal setting accepted by Checkout and used by its plan renderer.",
  [checkoutContent + "warnings-on-this-part"]: "NEEDS: L1-23 part-warnings view in the advanced widget.",
  [checkoutStyle + "width"]: "NEEDS: a Checkout width setting for Narrow card on desktop independent of Width in its row.",
  [checkoutAction + "if-payment-fails"]: "NEEDS: stored key not found (searched: l9/model.ts, l9/client/pay.ts, l10/client/pack-checkout.ts)",
  [checkoutAction + "load-the-payment-form-only-when-this-screen-opens"]: "NEEDS: stored key not found (searched: l9/model.ts, l9/client/pack.ts, l9/client/pack-payment.ts, l9/client/pay.ts)",
  [addonContent + "price-lines"]: "NEEDS: the selected offer's computed price rows for the read-only Line, Old and New columns.",
  [addonContent + "line-under-the-button"]: "NEEDS: a Checkout setting read under the one-tap purchase button.",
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

const exitChild = "NEEDS: the selected pop-up section’s component in the Exit offer view. Studio opens the quote-area:popups rule row.";
Object.assign(pendingReasons, {
  [exitContent + "small-line-on-top"]: exitChild + " The top text part holds this line.",
  [exitContent + "headline"]: exitChild + " The headline part holds its copy.",
  [exitContent + "when-an-answer-is-empty-show"]: exitChild + " K5b-38 is on the headline’s variable span.",
  [exitContent + "show-the-old-and-new-price-of-the-picked-plan"]: exitChild + " K9a-26 belongs to the Checkout node.",
  [exitContent + "claim-button"]: exitChild + " The claim button holds its label.",
  [exitContent + "decline-text"]: exitChild + " The decline button holds its label.",
  [exitContent + "price-list-claim-applies"]: exitChild + " The claim button holds the price_list action.",
  [exitContent + "offers-in-the-split-without-this-price-list"]: "NEEDS: the claim button’s list and the Checkout source to select the matching L10-20 price list gaps.",
  [exitStyle + "decline-as"]: exitChild + " K9a-27 belongs to the decline button’s button_look group.",
  [exitOffer + "/animation/how-it-appears"]: "NEEDS: a per-rule entrance setting for the pop-up. The section’s child motion belongs to each child.",
  [exitOffer + "/animation/new-price"]: exitChild + " K9a-24 belongs to the Checkout node.",
  [exitOffer + "/animation/how-it-leaves"]: "NEEDS: a per-rule exit animation setting accepted by the pop-ups validator.",
  [exitAction + "claim-does"]: exitChild + " The claim button owns its button_action.",
  [exitAction + "decline-does"]: exitChild + " The decline button owns its button_action.",
  [exitAction + "show-when"]: exitChild + " The component owns its conditional. Only when edits the rule’s show_when.",
  [exitAction + "name-in-reports"]: "NEEDS: an editable reporting name for the pop-up. Its rule ID identifies the saved rule.",
});
for (const id of allControlsOf([exitOffer])) {
  if (id.startsWith(exitContent + "advanced/") || id.startsWith(exitStyle + "more-placement/") || id === exitStyle + "look-for-the-whole-funnel") {
    pendingReasons[id] = exitChild + " This part control needs the component whose identity, data or look it edits.";
  }
}

// studio/add-part.ts:99–105 points to the questions and Funnel connections. No stored
// node identifies their combined view. Part-owned edits need the actual question or
// container. Only the register-cell widget already resolves its own record.
for (const id of allControlsOf([account])) {
  if (id !== accountMessages && id !== accountWait && !accountBindings[id]) {
    pendingReasons[id] = "NEEDS: Studio to select the registration form component for its part identity, layout, motion and visibility settings.";
  }
}
pendingReasons[account + "/content/fields"] = "NEEDS: the registration questions' labels and locked question names with links to those questions.";
pendingReasons[account + "/content/shortest-password"] = "NEEDS: the registration password question that owns props.dyn.hidden_typing.min_length.";
pendingReasons[account + "/content/password-hint"] = "NEEDS: the registration password question that displays the hint.";
pendingReasons[account + "/content/terms-line"] = "NEEDS: the terms question that owns the linked text.";
pendingReasons[account + "/content/terms-must-be-ticked"] = "NEEDS: the terms question that owns the required-answer setting.";
pendingReasons[account + "/content/button-text"] = "NEEDS: the registration form’s submission button and its label.";
pendingReasons[account + "/style/field-look"] = "NEEDS: the registration input components whose field style would change.";
pendingReasons[account + "/style/labels"] = "NEEDS: the registration input components whose label placement would change.";
pendingReasons[account + "/style/eye-to-show-the-password"] = "NEEDS: the registration password question that owns props.dyn.hidden_typing.show_hide.";
pendingReasons[account + "/action/after-success"] = "NEEDS: a screen destination owned by registration or its success action. The register cell stores no route.";

pendingReasons[appContent + "open-the-app-link-text"] = "NEEDS: a GetApp key and validator for the open-the-app link label.";
pendingReasons[appStyle + "arrange"] = "NEEDS: a GetApp key and validator for the arrangement of its store buttons.";
pendingReasons[appContent + "advanced/saved-looks"] = "NEEDS: Studio storage and actions to save and apply a GetApp look.";
pendingReasons[appStyle + "more-placement/pull-up-over-the-part-above"] = "NEEDS: a pull_up setting accepted on GetApp. The registered group accepts containers only.";
pendingReasons[appStyle + "look-for-the-whole-funnel"] = "NEEDS: a GetApp setting in the funnel theme and its FUNNEL_DEFAULT_TARGETS entry.";

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: { ...planBindings, ...checkoutBindings, ...exitBindings, ...addonBindings, ...accountBindings, ...getAppBindings },
  pending: Object.keys(pendingReasons),
  pendingReasons,
};

// The quote tab and Studio edit the same condition tree. Keep the quote tab's
// conversions, typed values, advanced-condition fallback, Done and Cancel.
function popupRuleFieldsScript(): string {
  return `(function () {
    var triggerId = ${jsonForScriptTag(opensWhen)}, onlyId = ${jsonForScriptTag(onlyWhen)};
    var rules = widgets.rules;
    if (!rules || !data.bindings[triggerId]) return;
    var populateRules = rules.populate, collectRules = rules.collect;
    var visitorFields = ${jsonForScriptTag(VISITOR_RULE_FIELDS)};
    var choices = [
      ['leave_pointer', 'Leaving the page (desktop)'], ['back_press', 'Back press (phone)'],
      ['time_on_screen', 'Time on screen'], ['timer_end', 'A timer ends'],
      ['condition', 'A condition'], ['manual', 'Only by a button']
    ];
    function button(host, text) {
      var el = host.appendChild(document.createElement('button'));
      el.type = 'button';
      el.className = 'btn btn-sm btn-outline';
      el.textContent = text;
      return el;
    }
    function lookup(path) {
      return fetch('/api/admin/leadgen/dyn/' + path + '?quote_id=' + encodeURIComponent(quote))
        .then(function (reply) { if (!reply.ok) throw new Error('Choices unavailable'); return reply.json(); });
    }
    var fieldRequest;
    function ruleFields() {
      if (!fieldRequest) fieldRequest = lookup('l12/flow').then(function (body) {
        // Flow supplies this quote's typed question and dynamic field definitions.
        var fields = body.rule_fields.slice();
        visitorFields.forEach(function (visitor) {
          if (!fields.some(function (field) { return field.internal_field === visitor.internal_field; })) fields.push(visitor);
        });
        return fields;
      }).catch(function (error) { fieldRequest = null; throw error; });
      return fieldRequest;
    }
    function conditionEditor(root, fields, ruleControl) {
      if (!window.lgRulesBuilder) { ${RULES_BUILDER_SCRIPT} }
      root.innerHTML = '<div id="lg-l7-cond" hidden><input type="hidden" id="lg-l7-cond-input">' +
        '<div data-l7-cond-fields hidden></div><div data-l7-cond-mount><div class="lg-rb-cards"></div></div>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-done>Done</button>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-cancel>Cancel</button></div>';
      root.querySelector('[data-l7-cond-fields]').textContent = JSON.stringify(fields);
      ${CONDITION_EDITOR_SCRIPT}
      return { open: openCondition, close: closeCondition, summary: conditionSummary };
    }
    rules.populate = function (record, slot, ctx) {
      if (ctx.controlId !== triggerId) return populateRules(record, slot, ctx);
      var saved = record.rules && record.rules[ctx.row];
      var only = ctx.covered[onlyId].querySelector('[data-insp-widget-slot]');
      slot.textContent = '';
      only.textContent = '';
      if (!saved) { slot.popupView = null; return; }
      var rule = cloneRecord(saved), view = { rule: rule, edited: new Set() };
      slot.popupView = view;
      var group = slot.appendChild(document.createElement('div'));
      group.className = 'studio-segmented lg-insp-chips';
      var params = slot.appendChild(document.createElement('div'));
      var setOnly = button(only, 'Set condition'), clearOnly = button(only, 'Clear condition');
      var summary = only.appendChild(document.createElement('output'));
      var drawer = document.createElement('div'), editor, triggerSet, editing;
      function changed(key) {
        view.edited.add(key);
        api.onInput(triggerId);
      }
      function updateOnly() {
        only.hidden = rule.trigger.kind === 'manual';
        clearOnly.hidden = rule.show_when === undefined;
        summary.textContent = rule.show_when === undefined ? 'Always' : editor ? editor.summary(rule.show_when) : 'Saved condition';
      }
      function editCondition(key) {
        var holder = key === 'show_when' ? only : params;
        var requested = {};
        editing = requested;
        holder.appendChild(drawer);
        ruleFields().then(function (fields) {
          if (slot.popupView !== view || editing !== requested) return;
          if (!editor) editor = conditionEditor(drawer, fields, function (_, selector) {
            return selector === '[data-l7-show-set]' ? setOnly : triggerSet;
          });
          editor.open(rule, function () { changed(key); updateOnly(); }, key === 'show_when' ? 'show' : 'trigger');
        }).catch(function () {
          if (slot.popupView === view && editing === requested) drawer.textContent = 'Could not load conditions. Choose Set condition to retry.';
        });
      }
      setOnly.addEventListener('click', function () { editCondition('show_when'); });
      clearOnly.addEventListener('click', function () {
        editing = null;
        if (editor) editor.close();
        delete rule.show_when;
        changed('show_when');
        updateOnly();
      });
      function draw() {
        group.textContent = '';
        params.textContent = '';
        var trigger = rule.trigger, kind = trigger.kind;
        if (!choices.some(function (choice) { return choice[0] === kind; }) && kind !== 'leave') {
          group.appendChild(document.createTextNode('Custom (kept)'));
        }
        choices.forEach(function (choice, i) {
          var chip = button(group, choice[1]);
          chip.setAttribute('aria-pressed', String(kind === choice[0] || (kind === 'leave' && i < 2)));
          chip.addEventListener('click', function () {
            var next = choice[0];
            if (i < 2) {
              var other = choices[1 - i][0];
              if (kind === other) next = 'leave';
              else if (kind === 'leave') next = other;
            }
            if (kind === next) return;
            if (editor) editor.close();
            editing = null;
            rule.trigger = { kind: next };
            draw();
            changed('trigger');
          });
        });
        if (kind === 'time_on_screen') {
          var input = params.appendChild(document.createElement('input'));
          input.type = 'number';
          input.min = '1'; input.max = '600';
          input.setAttribute('aria-label', 'Seconds on screen');
          input.value = trigger.seconds === undefined ? '' : String(trigger.seconds);
          input.addEventListener('input', function () {
            trigger.seconds = input.value === '' ? undefined : Number(input.value);
            changed('trigger');
          });
        } else if (kind === 'timer_end') {
          var select = params.appendChild(document.createElement('select'));
          select.setAttribute('aria-label', 'Timer');
          select.disabled = true;
          option(select, '', 'Loading timers…', true);
          lookup('variables').then(function (body) {
            if (slot.popupView !== view || rule.trigger !== trigger) return;
            select.textContent = '';
            option(select, '', 'Choose a timer', true);
            var found = false;
            body.groups.forEach(function (group) { group.items.forEach(function (item) {
              if (item.id.indexOf('timer:') !== 0) return;
              option(select, item.id, item.label);
              if (item.id === trigger.timer) found = true;
            }); });
            if (trigger.timer && !found) option(select, trigger.timer, 'Custom (kept)', true);
            select.value = trigger.timer || '';
            select.disabled = false;
          }).catch(function () { select.firstChild.textContent = 'Could not load timers'; });
          select.addEventListener('change', function () { trigger.timer = select.value; changed('trigger'); });
        } else if (kind === 'condition') {
          triggerSet = button(params, 'Set condition');
          triggerSet.addEventListener('click', function () { editCondition('trigger'); });
        }
        updateOnly();
      }
      draw();
    };
    rules.collect = function (record, slot, ctx) {
      if (ctx.controlId !== triggerId) return collectRules(record, slot, ctx);
      var view = slot.popupView;
      if (!view || !view.edited.size) return;
      var trigger = view.rule.trigger;
      if ((trigger.kind === 'time_on_screen' && !(trigger.seconds >= 1 && trigger.seconds <= 600)) ||
          (trigger.kind === 'timer_end' && !trigger.timer) || (trigger.kind === 'condition' && !trigger.condition)) {
        throw saveError(slot, 'Opens when', 'Choose the timer, condition or duration for this trigger.');
      }
      view.edited.forEach(function (key) {
        var path = resolveRowPath(record, 'rules.$row.' + key, ctx.row);
        if (path !== undefined) writePath(record, path, view.rule[key]);
      });
      collectedField(slot);
    };
  }());`;
}

// Runs in the V2 inspector after its registered widgets. Keep the legacy Checkout
// group as the collector for its messages, including variable spans and empty overrides.
export function offerFieldsScript(): string {
  const tables = checkoutMessageGroups.map((group, index) => ({
    id: group.mode === "one_tap" ? addonMessageTable : checkoutMessageTables[index],
    fields: group.fields.map(({ id, label }) => ({ id, label })),
  }));
  return `(function () {
    var api = window.__LG_INSPECTOR__;
    var checkoutSlot = ${jsonForScriptTag(checkoutContent + "offer-from")};
    var addonSlot = ${jsonForScriptTag(addonContent + "offer-from")};
    var tables = ${jsonForScriptTag(tables)};
    var destination = root.querySelector('[data-insp-control="${account}/action/saves-to"]');
    var connections = destination && destination.querySelector('a');
    if (connections) {
      var caption = connections.querySelector('.form-label');
      if (caption) destination.appendChild(caption);
      destination.appendChild(connections);
      if (quote) connections.setAttribute('href', '/admin/leadgen/quotes/' + encodeURIComponent(quote) + '/edit#tab=dyn-connectors');
      else connections.removeAttribute('href');
      connections.textContent = quote ? 'App account (Funnel connections)' : 'Open this section from its funnel';
    }
    var adapter = widgets.checkout;
    if (!adapter) return;
    var populate = adapter.populate, collect = adapter.collect;
    function option(select, value, label, disabled) {
      var item = select.appendChild(document.createElement('option'));
      item.value = value;
      item.textContent = label;
      item.disabled = !!disabled;
      return item;
    }
    var accounts = widgets[${jsonForScriptTag(ACCOUNT_MESSAGES_WIDGET_ID)}], existingId = ${jsonForScriptTag(accountExisting)};
    if (accounts && data.bindings[existingId]) {
      var populateAccounts = accounts.populate, collectAccounts = accounts.collect;
      var existingPath = ${jsonForScriptTag(accountExistingPath)};
      accounts.populate = function (record, slot, ctx) {
        if (ctx.controlId !== existingId) return populateAccounts(record, slot, ctx);
        slot.textContent = '';
        slot.existingInputs = [];
        var values = readPath(record, existingPath) || [];
        record.rows.forEach(function (row, i) {
          var label = slot.appendChild(document.createElement('label'));
          var name = row.label;
          if (record.rows.some(function (other) { return other !== row && other.label === name; })) name += ' · ' + row.key;
          if (values.length > 1) label.textContent = name;
          var select = label.appendChild(document.createElement('select'));
          select.className = 'form-select';
          select.setAttribute('aria-label', 'Email already has an account · ' + name);
          select.setAttribute('data-insp-input', '');
          // l11/client/account.ts sends the reset for both an absent rule and reset_password.
          option(select, 'reset_password', 'Send a set-password email and go on');
          option(select, 'none', 'Go on without sending an email');
          if (values[i] && values[i] !== 'none' && values[i] !== 'reset_password') option(select, values[i], 'Custom (kept)', true);
          select.value = values[i] || 'reset_password';
          slot.existingInputs.push({ select: select, initial: select.value, stored: values[i] });
        });
        if (!record.rows.length) slot.textContent = 'No app account sign-up in Funnel connections.';
      };
      accounts.collect = function (record, slot, ctx) {
        if (ctx.controlId !== existingId) return collectAccounts(record, slot, ctx);
        var values = slot.existingInputs.map(function (field) {
          return field.select.value === field.initial ? field.stored : field.select.value;
        });
        writePath(record, existingPath, values);
      };
    }
    ${popupRuleFieldsScript()}

    function showMessages(slot, ctx) {
      tables.forEach(function (table) {
        var field = ctx.covered[table.id];
        var body = field && field.querySelector('tbody');
        if (!body) return;
        body.textContent = '';
        table.fields.forEach(function (item) {
          var input = slot.querySelector('#' + item.id);
          if (!input) return;
          input.closest('[data-l9-messages]').hidden = true;
          var row = body.appendChild(document.createElement('tr'));
          var label = row.appendChild(document.createElement('th'));
          label.setAttribute('scope', 'row');
          label.textContent = item.label;
          var cell = row.appendChild(document.createElement('td'));
          var edit = cell.appendChild(input.cloneNode(false));
          edit.setAttribute('id', slot.inspectorIdPrefix + item.id);
          edit.setAttribute('aria-label', item.label);
          edit.setAttribute('data-insp-input', '');
          edit.value = input.value;
          var picker = input.closest('.form-group').querySelector('[data-dyn-var-target]');
          if (picker) {
            var plus = cell.appendChild(picker.cloneNode(true));
            plus.setAttribute('data-dyn-var-target', edit.id);
            if (ctx.quoteId !== null) plus.setAttribute('data-quote-id', String(ctx.quoteId));
          }
          function changed() {
            input.value = edit.value;
            input.setAttribute('data-dyn-spans', edit.getAttribute('data-dyn-spans') || '{}');
            slot.checkoutInputs.add(input);
          }
          edit.addEventListener('input', changed);
          edit.addEventListener('change', changed);
        });
      });
    }

    function sourceOnly(slot) {
      var source = slot.querySelector('#l9-source');
      var group = source.closest('.form-group');
      Array.prototype.forEach.call(slot.children, function (child) { if (child !== group) child.hidden = true; });
      source.setAttribute('aria-label', 'Offer from');
      source.setAttribute('data-insp-input', '');
      group.querySelector('label').hidden = true;
      function showKeptSource() {
        Array.prototype.forEach.call(source.querySelectorAll('option'), function (item) {
          if (item.textContent === 'Saved choice' && item.value !== 'follow_payment') {
            item.textContent = 'Custom (kept)';
            item.disabled = true;
            item.title = item.value;
          }
        });
      }
      if (!slot.offerSourceMounted) {
        slot.offerSourceMounted = true;
        source.addEventListener('focus', showKeptSource);
        if (typeof MutationObserver === 'function') new MutationObserver(showKeptSource).observe(source, { childList: true });
      }
      showKeptSource();
    }
    // INT-M19 ruling: a payment-only Checkout (the walk-fit payment sheet) stores its own timed exit price list
    // (props.timed_list, l9/client/pay.ts) and nothing else edits it, so its Offer-from slot keeps that one list,
    // in plain words. Every other Checkout shows only the catalogue's Offer-from select.
    function showTimedList(slot) {
      var form = slot.querySelector('[data-l9-plans-settings]');
      var timed = form && form.querySelector('[data-l9-timed]');
      if (!timed) return;
      var plans = slot.querySelector('#l9-show-plans'), payment = slot.querySelector('#l9-show-payment');
      var mode = slot.querySelector('#l9-mode');
      var paymentOnly = !!(plans && payment && !plans.checked && payment.checked && (!mode || mode.value === 'buy'));
      form.hidden = !paymentOnly;
      Array.prototype.forEach.call(form.children, function (child) { if (child !== timed) child.hidden = true; });
      timed.querySelector('legend').textContent = 'Price list during the timer';
    }
    function showCheckoutParts(slot, ctx) {
      var field = ctx.covered[${jsonForScriptTag(checkoutContent + "show")}];
      if (!field) return;
      sourceOnly(slot);
      showTimedList(slot);
      var keys = ['plans', 'summary', 'payment', 'guarantee'];
      Array.prototype.forEach.call(field.querySelectorAll('[data-insp-option]'), function (chip, i) {
        var input = slot.querySelector('#l9-show-' + keys[i]);
        chip.setAttribute('aria-pressed', String(input.checked));
        if (chip.checkoutShowInput) return;
        chip.checkoutShowInput = input;
        chip.addEventListener('click', function (event) {
          event.stopPropagation();
          input.checked = !input.checked;
          chip.setAttribute('aria-pressed', String(input.checked));
          slot.checkoutInputs.add(input);
          showTimedList(slot);
          api.onInput(checkoutSlot);
        });
      });
    }
    function showAddonSource(slot, record) {
      sourceOnly(slot);
      var source = slot.querySelector('#l9-source');
      var follow = 'follow_payment';
      slot.followsPayment = !!(record.props && record.props.source && record.props.source.follow_payment === true);
      function includePaidOffer() {
        var paid = source.querySelector('option[value="follow_payment"]');
        if (!paid) paid = option(source, follow, 'Same offer the visitor just paid with');
        else if (paid.textContent !== 'Same offer the visitor just paid with') paid.textContent = 'Same offer the visitor just paid with';
        paid.disabled = false;
        if (slot.followsPayment) {
          var kept = source.querySelector('option[value="custom-kept"]');
          if (kept) source.removeChild(kept);
          source.value = follow;
        }
      }
      if (!slot.addonSource) {
        slot.addonSource = source;
        source.addEventListener('change', function () { slot.followsPayment = source.value === follow; });
        source.addEventListener('focus', includePaidOffer);
        if (typeof MutationObserver === 'function') {
          new MutationObserver(includePaidOffer).observe(source, { childList: true });
        }
      }
      includePaidOffer();
    }

    // The one-tap renderer filters the paid offer by these product keys (l9/client/onetap.ts).
    // A split or a follow-payment source can resolve to several different offers.
    var addonSources;
    function addonChoices(data, source) {
      var split = data.auctions.find(function (row) { return 'auction:' + row.id === source; });
      var choices = new Map();
      data.offers.forEach(function (offer) {
        if (source !== 'follow_payment' && 'offer:' + offer.id !== source && !(split && split.offers.indexOf(offer.id) >= 0)) return;
        offer.products.forEach(function (product) {
          if (!product.addon) return;
          var label = product.name;
          if (source === 'follow_payment' || split) label += ' (' + offer.name + ')';
          var prior = choices.get(product.key);
          choices.set(product.key, prior ? prior + ' / ' + label : label);
        });
      });
      return choices;
    }
    function showAddons(slot, record, ctx) {
      var field = ctx.covered[${jsonForScriptTag(addonContent + "add-on")}];
      var mode = ctx.covered[${jsonForScriptTag(addonContent + "visitor-picks")}];
      if (!field || !mode) return;
      var select = field.querySelector('select');
      var buttons = mode.querySelectorAll('[data-insp-option]');
      var view = { keys: readPath(record, 'props.products'), multiple: null, edited: false };
      slot.addonView = view;
      function update(keys) {
        view.keys = keys;
        view.edited = true;
        api.onInput(addonSlot);
      }
      function draw() {
        if (slot.addonView !== view) return;
        var choices = view.sources && addonChoices(view.sources, slot.addonSource.value);
        var selected = view.keys || (choices ? Array.from(choices.keys()) : []);
        var multiple = view.multiple === null ? selected.length !== 1 : view.multiple;
        Array.prototype.forEach.call(buttons, function (button, i) {
          button.disabled = !choices || choices.size < (i === 1 ? 2 : 1);
          button.setAttribute('aria-pressed', String(!!choices && multiple === (i === 1)));
        });
        select.textContent = '';
        select.multiple = multiple;
        select.disabled = !choices || !choices.size;
        if (!choices || !choices.size || !multiple) {
          option(select, '', !choices ? (view.failed ? 'Could not load add-ons' : 'Loading add-ons…') :
            choices.size ? 'Choose an add-on' : 'No add-ons in this offer', true);
        }
        if (choices) choices.forEach(function (label, key) {
          option(select, key, label).selected = multiple && selected.indexOf(key) !== -1;
        });
        (view.keys || []).forEach(function (key) {
          if (!choices || !choices.has(key)) option(select, key, 'Custom (kept)', true).selected = multiple;
        });
        if (!multiple) select.value = selected.length === 1 ? selected[0] : '';
        view.changeMode = function (several) {
          if (!choices || multiple === several) return;
          view.multiple = several;
          var first = readPath(record, 'props.picked_first');
          if (!choices.has(first) || selected.indexOf(first) < 0) first = selected.find(function (key) { return choices.has(key); });
          update(several ? undefined : [first || choices.keys().next().value]);
          draw();
        };
        view.changeProducts = function () {
          var keys = multiple ? Array.prototype.filter.call(select.querySelectorAll('option'), function (item) {
            return item.value && item.selected;
          }).map(function (item) { return item.value; }) : [select.value];
          if (keys.length) { view.multiple = keys.length > 1; update(keys); }
          draw();
        };
      }
      if (!slot.addonChoicesMounted) {
        slot.addonChoicesMounted = true;
        Array.prototype.forEach.call(buttons, function (button, i) {
          button.addEventListener('click', function (event) { event.stopPropagation(); slot.addonView.changeMode(i === 1); });
        });
        select.addEventListener('change', function () { slot.addonView.changeProducts(); });
        slot.addonSource.addEventListener('change', function () { slot.addonView.draw(); });
      }
      view.draw = draw;
      draw();
      if (!addonSources) addonSources = fetch('/api/admin/leadgen/dyn/l8/checkout-sources')
        .then(function (reply) { if (!reply.ok) throw new Error('Offer choices unavailable'); return reply.json(); })
        .catch(function () { addonSources = null; return null; });
      addonSources.then(function (data) { view.sources = data; view.failed = !data; draw(); });
    }

    adapter.populate = function (record, slot, ctx) {
      populate(record, slot, ctx);
      if (!ctx.covered || !slot.inspectorGroupDraft) return;
      if (ctx.controlId === checkoutSlot || ctx.controlId === addonSlot) showMessages(slot, ctx);
      if (ctx.controlId === checkoutSlot) showCheckoutParts(slot, ctx);
      if (ctx.controlId === addonSlot) { showAddonSource(slot, record); showAddons(slot, record, ctx); }
    };
    adapter.collect = function (record, slot, ctx) {
      var editedFollow = ctx.controlId === addonSlot && slot.followsPayment && slot.checkoutInputs.delete(slot.addonSource);
      collect(record, slot, ctx);
      if (editedFollow) {
        writePath(record, 'props.source', { follow_payment: true });
        writePath(slot.checkoutDraft, 'props.source', { follow_payment: true });
        slot.checkoutPaths.add('props.source');
      }
      if (ctx.controlId === addonSlot && slot.addonView && slot.addonView.edited) {
        writePath(record, 'props.products', slot.addonView.keys);
        writePath(slot.checkoutDraft, 'props.products', slot.addonView.keys);
        slot.checkoutPaths.add('props.products');
      }
    };

    function tokenPicker(id, choices) {
      var field = root.querySelector('[data-insp-control="' + id + '"]');
      var input = field && field.querySelector('textarea[data-insp-input]');
      if (!input || !data.bindings[id] || data.bindings[id].kind !== 'scalar') return;
      var picker = field.appendChild(document.createElement('select'));
      picker.className = 'form-select';
      picker.setAttribute('aria-label', 'Insert a value in ' + input.getAttribute('aria-label'));
      var prompt = picker.appendChild(document.createElement('option'));
      prompt.value = '';
      prompt.textContent = '+ Insert a value';
      choices.forEach(function (choice) {
        var option = picker.appendChild(document.createElement('option'));
        option.value = choice.value;
        option.textContent = choice.label;
      });
      picker.addEventListener('change', function (event) {
        event.stopPropagation();
        if (!picker.value || input.disabled) return;
        var start = input.selectionStart, end = input.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number') input.setRangeText(picker.value, start, end, 'end');
        else input.value += picker.value;
        picker.value = '';
        api.onInput(id);
        input.focus();
      });
    }
    tokenPicker(${jsonForScriptTag(content + "line-under-the-button-follows-the-picked-plan")}, ${jsonForScriptTag(RENEWAL_LINE_TOKENS)});
    tokenPicker(${jsonForScriptTag(legal + "legal-line-above-pay")}, [{ label: 'Site name', value: '{site name}' }]);

    var screens;
    function loadScreens() {
      if (!screens) screens = fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote))
        .then(function (reply) { if (!reply.ok) throw new Error('Screens unavailable'); return reply.json(); })
        .then(function (body) { return body.screens.filter(function (screen) { return screen.popup === false; }); })
        .catch(function () { screens = null; return null; });
      return screens;
    }
    // Use the list collector for the addressed row. Only actual funnel screens are offered.
    var list = widgets.list, whereId = ${jsonForScriptTag(onScreens)};
    if (list && data.bindings[whereId]) {
      var popupScreens = [];
      api.rememberPopupScreens = function (screens) { popupScreens = screens; };
      var populateList = list.populate;
      list.populate = function (record, slot, ctx) {
        populateList(record, slot, ctx);
        if (ctx.controlId !== whereId || !slot.listDraft) return;
        var draft = slot.listDraft;
        slot.querySelector('[data-insp-list]').hidden = true;
        var host = slot.querySelector('[data-offer-screens]');
        if (!host) {
          host = slot.appendChild(document.createElement('div'));
          host.setAttribute('data-offer-screens', '');
          host.className = 'studio-segmented lg-insp-chips';
        }
        host.textContent = popupScreens.length ? '' : 'No screens in this funnel';
        function chip(key, name, kept) {
          var button = host.appendChild(document.createElement('button'));
          button.setAttribute('type', 'button');
          button.className = 'btn btn-sm btn-outline';
          button.textContent = name;
          if (kept) button.title = key;
          button.setAttribute('aria-pressed', String(draft.rows.indexOf(key) >= 0));
          button.addEventListener('click', function () {
            var index = draft.rows.indexOf(key);
            if (index < 0) draft.rows.push(key);
            else draft.rows.splice(index, 1);
            button.setAttribute('aria-pressed', String(index < 0));
            if (kept && index >= 0) host.removeChild(button);
            draft.edited = true;
            api.onInput(whereId);
          });
        }
        popupScreens.forEach(function (screen) { chip(screen.section_public_id, screen.name || 'Untitled screen'); });
        draft.rows.forEach(function (key) {
          if (!popupScreens.some(function (screen) { return screen.section_public_id === key; })) chip(key, 'Custom (kept)', true);
        });
      };
    }
    var goId = ${jsonForScriptTag(checkoutAction + "after-payment-go-to")};
    var field = root.querySelector('[data-insp-control="' + goId + '"]');
    var select = field && field.querySelector('select');
    if (!select || !data.bindings[goId] || data.bindings[goId].kind !== 'scalar') return;
    function showScreens(record, choices, prompt) {
      var stored = readPath(record, data.bindings[goId].path);
      select.textContent = '';
      // The destination is required once assigned. An old Checkout may still have no destination.
      option(select, '', prompt, !!stored);
      choices.forEach(function (screen) {
        option(select, screen.id, screen.name || screen.headline || 'Untitled screen');
      });
      if (stored && !choices.some(function (screen) { return screen.id === stored; })) {
        option(select, stored, 'Custom (kept)', true).setAttribute('data-insp-custom-kept', '');
      }
      select.value = stored || '';
      select.disabled = !choices.length;
    }
    api.on('populate', function () {
      if (panel !== field.closest('[data-insp-entry]') || !primary) return;
      var session = primary;
      var current = draftRecord(session);
      if (!quote) { showScreens(current, [], 'Open this section from its funnel'); return; }
      showScreens(current, [], 'Loading screens…');
      loadScreens().then(function (choices) {
        if (primary !== session || panel !== field.closest('[data-insp-entry]')) return;
        showScreens(draftRecord(session), choices || [], choices ? (choices.length ? 'Choose a screen' : 'No screens in this funnel') : 'Could not load screens');
      });
    });
  }());`;
}
