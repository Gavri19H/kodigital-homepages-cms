// Look role "button" (draw-api v1 §5): the funnel's primary button. Selectors verified in today's code
// (public/leadgen/ unless named): the Continue button `<button class="lg-btn lg-continue">` (components/presets.ts
// renderContinueButton :4707, element :4735; ContinueButton → part-button); the add-on offer's add button
// `.lg-btn[data-l9-add]` (dynamic/l9/model.ts:743 editor preview; dynamic/l9/client/onetap.ts:131 + :133 visitor;
// Checkout mode one_tap → part-addon-offer, admin/leadgen/studio/add-part.ts:117), block flow (dynamic/l9/plan-css.ts:111);
// the get-app store buttons, direct children of the `.lg-get-app` grid (dynamic/get-app/model.ts:71 + :162): badges
// `.lg-get-app-badge` (:72, :133) and, with badge look "button_look", `.lg-btn.lg-continue.lg-get-app-button` (:133)
// (GetApp → part-get-app, add-part.ts:118). Not the checkout pay button (payment-provider screens, CONTRACT §4); a
// pinned button bar is S5's pinned_bar. States as today's chrome draws them: hover / pressed
// (designs/default-funnel/styles.ts:1866 / :1867), off = disabled or aria-disabled (styles.ts:1868, serve.ts:1168;
// the add button is disabled with no product, onetap.ts:167).
import type { RoleDef } from "../roles";

const CONTINUE = ".lg-btn.lg-continue";
const ADD = ".lg-btn[data-l9-add]";
// R-k: the get-app grid holds the two store buttons side by side (or stacked): above_after spaces its rows.
const GET_APP_LIST = ".lg-get-app";
const BADGE = ".lg-get-app > .lg-get-app-badge";
const GET_APP_BUTTON = ".lg-get-app > .lg-btn.lg-get-app-button";

export const role: RoleDef = {
  id: "button", label: "Button", owner: "S4",
  elements: [
    { part: "part-button", selector: CONTINUE },
    { part: "part-addon-offer", selector: ADD },
    { part: "part-get-app", selector: BADGE, list: GET_APP_LIST },
    { part: "part-get-app", selector: GET_APP_BUTTON, list: GET_APP_LIST },
  ],
  states: {
    busy: '&[aria-busy="true"]',
    done: '&[data-state="done"], &[data-lg-done]',
    focus: "&:focus-visible",
    hover: "&:hover",
    pressed: "&:active",
    off: '&:disabled, &[aria-disabled="true"]',
  },
};
