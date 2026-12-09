import { allControlsOf, std } from "../engine";
import type { Binding, SpecFile } from "../types";

const planCards = "part-plan-cards";

const entries = [
  "part-addon-offer",
  "part-checkout",
  "part-create-account",
  "part-exit-offer",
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
};

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: planBindings,
  pending: [...allControlsOf(entries.filter(entry => entry !== planCards)), ...Object.keys(pendingReasons)],
  pendingReasons,
};
