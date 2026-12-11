import type { Binding, ControlId } from "../../types";
import { std } from "../../engine";
import { checkout, checkoutField, checkoutChoice, checkoutContent, methods, summary, legal, checkoutStyle, checkoutAction, productOffers, checkoutMessageTables, messagePaths } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { p13Field } from "../../../../../public/leadgen/dynamic/r6-p13/fields";

export const entry = checkout;

export const bindings: Record<string, Binding> = {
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
  // FULL-FN: both read the product offer record (owner "product-offer", ruling C-22); widgets/r6/p17.ts registers its
  // provider and the two readouts, which word settings.wallets as the catalogue rows do.
  [methods + "from-the-offer"]: { kind: "readonly", owner: "product-offer", source: "computed", describe: "Payment methods from the offer" },
  [methods + "layout"]: { kind: "readonly", owner: "product-offer", source: "computed", describe: "Payment methods layout" },
  [methods + "btns-6"]: { kind: "link", to: productOffers },
  // INT-M18: R2-4/R2-7 bindings for these controls already exist above (L9a checkoutField/checkoutChoice, same KEYS_9A keys).
  [checkoutContent + "advanced/saved-looks"]: { kind: "action", action: "look-save" },
  [checkoutStyle + "more-placement/height"]: { kind: "action", action: "plan-height" },
  [checkoutStyle + "more-placement/side-by-side-with-the-next-part"]: { kind: "action", action: "plan-side-by-side" },
  [checkoutStyle + "look-for-the-whole-funnel"]: { kind: "action", action: "look-funnel-default" },
  // P13 (R6): the section check's findings for this part (widgets/advanced.ts part-warnings view).
  [checkoutContent + "warnings-on-this-part"]: {
    kind: "widget", widget: "advanced", covers: [checkoutContent + "warnings-on-this-part"], owns: [], config: { view: "part-warnings" },
  },
  // P13 (R6): today's only failure behaviour (l9/client/pay.ts: the message stays under the form with Try again);
  // the approved catalogue offers no other choice, so the row shows it read-only.
  [checkoutAction + "if-payment-fails"]: { kind: "readonly", source: "computed", describe: "p13-payment-fails" },
  // P13 (R6): KR6-P13-11. Absent = on (today). Off stores false; the l10 pack then preloads the payment script when the page starts.
  [checkoutAction + "load-the-payment-form-only-when-this-screen-opens"]: {
    kind: "widget", widget: "r6-p13", forTypes: ["Checkout"], owns: ["props.pay_look.load_on_open"],
    covers: [checkoutAction + "load-the-payment-form-only-when-this-screen-opens"],
    config: { use: "default-on", path: "props.pay_look.load_on_open" },
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
