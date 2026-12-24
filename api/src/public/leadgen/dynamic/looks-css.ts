// Owner: S9 (draw-api v1 §10 CR-S9-1, lane "looks-css").
// S9 F11 custom styling box (D3: "theme only, hidden by default, styles only (no scripts, no outside files), applied
// inside the funnel page only, newer engine only"): the reserved look key `custom_styling` through S2's sheet extra
// (CR-S9-2, look/extras.ts), never a `dyn` group. validate = the sanitizer's issues (validateLook runs it on every
// theme and funnel save; it never sees part scope); css = the sanitized sheet pinned under the scope root lookCss is
// given, "" when refused. Where it draws is S2's: right after lookCss's own rules, theme scope only, on the look sheet
// that only newer-engine pages draw. Nothing stored → the extra writes nothing (the same bytes as before).
import { LOOK_SCOPE } from "../look/css";
import { registerLookRoleExtra, registerLookSheetExtra, type LookSheetExtra } from "../look/extras";
import { cardTitleBoxExtra, cardTitleExtra } from "./looks-css/card-title";
import { chartLabelExtra } from "./looks-css/chart-label";
import { pinFadeExtra } from "./looks-css/pin-fade";
import { planBadgeExtra } from "./looks-css/plan-badge";
import { planColumnsExtra } from "./looks-css/plan-columns";
import { sanitizeCustomCss } from "./looks-css/sanitize";
import { customStylingPanelMount } from "../../../admin/leadgen/looks-css/box";
import { registerLookPanelMount } from "../../../admin/leadgen/look-panel/panel";

export const customStylingExtra: LookSheetExtra = {
  key: "custom_styling",
  validate(v) {
    const result = sanitizeCustomCss(v, LOOK_SCOPE);
    return "issues" in result ? result.issues : [];
  },
  css(v, scope) {
    const result = sanitizeCustomCss(v, scope);
    return "css" in result ? result.css : "";
  },
};

// The extras registry lives on globalThis with no reset, while register() runs again after the dynamic registry is
// reset (tests) and a second copy of this module may load in the same realm (the bundled renderers the rule tests draw
// with): the extras are added once per realm, beside the registry they go into.
export function register(): void {
  const realm = globalThis as typeof globalThis & { __lgCustomStylingExtra?: true };
  if (realm.__lgCustomStylingExtra) return;
  registerLookSheetExtra(customStylingExtra);
  registerLookRoleExtra(pinFadeExtra);
  registerLookRoleExtra(cardTitleExtra);
  registerLookRoleExtra(cardTitleBoxExtra);
  registerLookRoleExtra(chartLabelExtra);
  registerLookRoleExtra(planBadgeExtra);
  registerLookRoleExtra(planColumnsExtra);
  // S9-c3: the editor's "Advanced · Custom styling" box at the end of the theme look panel (CR-S9-7 mount).
  registerLookPanelMount(customStylingPanelMount);
  realm.__lgCustomStylingExtra = true;
}
