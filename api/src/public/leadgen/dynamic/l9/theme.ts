import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../designs/theme";
import type { DynIssue, DynThemeGroupDef } from "../registry";

export const CHECKOUT_THEME_FIELDS = [
  {
    key: "plans", label: "Plan cards", defaultValue: "cards",
    options: { cards: "Cards", list: "List", tabs: "Tabs" },
    message: "Choose Cards, List or Tabs for the plan cards.",
  },
  {
    key: "selected", label: "Selected plan", defaultValue: "outline",
    options: { outline: "Outline", filled: "Filled", tick: "Tick", circle_left: "Circle on the left" },
    message: "Choose Outline, Filled, Tick or Circle on the left for the selected plan.",
  },
  {
    key: "badge", label: "Badge colour", defaultValue: "accent", options: FUNNEL_TOKEN_ROLE_LABELS,
    message: "Choose a theme colour for the badge.",
  },
  {
    key: "crossed", label: "Crossed price", defaultValue: "strike_muted",
    options: { strike: "Struck through", strike_muted: "Struck through, muted", strike_colour: "Struck through in a colour" },
    message: "Choose how the crossed price should look.",
  },
  {
    key: "crossed_colour", label: "Crossed price colour", defaultValue: "error", options: FUNNEL_TOKEN_ROLE_LABELS,
    message: "Choose a theme colour for the crossed price.",
  },
] as const;

type CheckoutThemeField = (typeof CHECKOUT_THEME_FIELDS)[number];

function isChoice(field: CheckoutThemeField, value: unknown): value is string {
  if (field.key === "badge" || field.key === "crossed_colour") return isFunnelColour(value);
  return typeof value === "string" && Object.hasOwn(field.options, value);
}

export function checkoutThemeValue(field: CheckoutThemeField, value: unknown): string {
  return isChoice(field, value) ? value : field.defaultValue;
}

export const checkoutThemeGroup: DynThemeGroupDef = {
  lane: "l9",
  key: "checkout",
  defaults: Object.fromEntries(CHECKOUT_THEME_FIELDS.map(field => [field.key, field.defaultValue])),
  validate(value) {
    const code = "invalid_checkout_style";
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return [{ path: "", code, message: "Enter the Checkout style settings as a group." }];
    }
    const issues: DynIssue[] = [];
    for (const [path, choice] of Object.entries(value)) {
      const field = CHECKOUT_THEME_FIELDS.find(field => field.key === path);
      if (!field) issues.push({ path, code, message: "Remove this unrecognised Checkout style setting." });
      else if (!isChoice(field, choice)) issues.push({ path, code, message: field.message });
    }
    return issues;
  },
  cssVars(value) {
    const vars: Record<string, string> = {};
    for (const field of CHECKOUT_THEME_FIELDS) {
      const choice = checkoutThemeValue(field, value[field.key]);
      const name = "--lg-dyn-checkout-" + field.key.replace("_", "-");
      // The dynamic palette and these references are both declared on :root.
      vars[name] = isFunnelColour(choice) ? funnelColourCss(choice) : choice;
    }
    return vars;
  },
};
