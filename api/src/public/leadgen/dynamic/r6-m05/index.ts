// Dynamic lane "r6-m05" of full-editor slice M05 (Custom width, pull-up, width in its row).
// Visitor packs would go in ./client/pack[-name].ts; this lane needs none: both settings below are drawn by
// server attributes on the part's own element (presets.ts withServerAttrs), so nothing loads in the browser.
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue } from "../registry";

// "Pull up over the part above" (catalogue 0-shared.js:56) on the six non-container parts whose Style tab draws it.
// The stored group is l3's props.dyn.pull_up { step: sm | md | lg } (l3/options.ts:643-656); its validator and its
// server attribute (negative margin-block-start over the part above) apply unchanged to these types.
export const PULL_UP_TYPES = ["GetApp", "InPageProgress", "PlanStages", "Rating", "Story", "Timer"] as const;

// Checkout › Style › Width (catalogue 60-offers.js:178): "Fits the screen" (absent) or "Narrow card on desktop".
// KR6-M05-01 props.dyn.checkout_width = "narrow_desktop". The card keeps the full width on a phone (the cap is wider
// than a phone column) and is centred at CHECKOUT_NARROW_PX on a wider screen.
export const CHECKOUT_WIDTH_KEY = "checkout_width";
export const CHECKOUT_NARROW = "narrow_desktop";
export const CHECKOUT_NARROW_PX = 440;

function readCheckoutWidth(value: unknown): typeof CHECKOUT_NARROW | undefined {
  return value === CHECKOUT_NARROW ? value : undefined;
}

export function register(): void {
  extendDynOptionGroupTypes("r6-m05", "pull_up", PULL_UP_TYPES);
  registerDynOptionGroup({
    lane: "r6-m05",
    key: CHECKOUT_WIDTH_KEY,
    forTypes: ["Checkout"],
    packs: [],
    validate(value) {
      const issues: DynIssue[] = [];
      if (readCheckoutWidth(value) === undefined) {
        issues.push({ path: "", code: "invalid_checkout_width", message: "Choose Fits the screen or Narrow card on desktop." });
      }
      return issues;
    },
    project: value => readCheckoutWidth(value),
    serverAttrs(value): Record<string, string> {
      return readCheckoutWidth(value)
        ? { style: `max-width:${CHECKOUT_NARROW_PX}px;margin-inline:auto`, "data-lg-checkout-width": CHECKOUT_NARROW }
        : {};
    },
  });
}
