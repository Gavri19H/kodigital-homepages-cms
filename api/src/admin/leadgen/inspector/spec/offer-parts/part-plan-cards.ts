import type { Binding, ControlId } from "../../types";
import { std } from "../../engine";
import { planCards, content, checkoutField, checkoutChoice } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { p13Field } from "../../../../../public/leadgen/dynamic/r6-p13/fields";

export const entry = planCards;

const onePlan = content + "one-plan-more-settings-4-week/";
const style = planCards + "/style/";
const animation = planCards + "/animation/";
const action = planCards + "/action/";

export const bindings: Record<string, Binding> = {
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
      // The "Show" row stands in all three Checkout panels (parts-offers.ts, showSwitches).
      "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",
    ],
  },
  [content + "warnings-on-this-part"]: { kind: "readonly", source: "check", describe: "part-warnings" },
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
  // P13 (R6): this part's own override of the theme's checkout look (l9/model.ts plan_cards_look; drawn by
  // l9/client/style.ts installPlanOverrideStyle). Absent = the theme's choice, whose default each absent option names.
  [style + "picked-plan"]: p13Field("KR6-P13-01", { absentOption: "Outline", valueMap: [
    { option: "Outline", stored: "outline" }, { option: "Filled", stored: "filled" }, { option: "Tick", stored: "tick" },
    { option: "Circle on the left", stored: "circle_left" }] }),
  [style + "old-price"]: p13Field("KR6-P13-02", { absentOption: "Struck and muted", valueMap: [
    { option: "Struck through", stored: "strike" }, { option: "Struck and muted", stored: "strike_muted" },
    { option: "Struck in a colour", stored: "strike_colour" }] }),
  [style + "old-price-colour"]: p13Field("KR6-P13-03", { colour: "theme-role", absentOption: "Theme: Error" }),
  [style + "badge-colour"]: p13Field("KR6-P13-04", { colour: "theme-role", absentOption: "Theme: Accent" }),
  [animation + "plans-come-in"]: p13Field("KR6-P13-05", { absentOption: "All together", valueMap: [
    { option: "All together", stored: "together" }, { option: "One after another", stored: "one_by_one" }] }),
  // INT-M18: R2-4/R2-7 bindings for these controls already exist above (L9a checkoutField/checkoutChoice, same KEYS_9A keys).
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
