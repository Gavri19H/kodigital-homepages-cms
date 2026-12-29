// Look role "input" (draw-api v1 §5): a field the visitor types into or picks from — every `.lg-input` (the class the
// base field rule styles, designs/default-funnel/styles.ts:2475-2490). Selectors verified at 537a7f60
// (components/presets.ts unless named): text family renderTextInput :3678 → `<input class="lg-input">` :3731 with
// fieldStyleAttr :3249, called by FreeText :3780 → part-free-text, Number :3792 → part-number (its unit proxies
// dynamic/l2/units.ts:158, dynamic/l2/client/units.ts:315), Email :3878 → part-email, Phone :3906 → part-phone (country
// picker dynamic/l1/client/inputs-phone.ts:34), Date :3926 → part-date, ZIP :3946 → part-zip; Currency :3822 / :3841
// → part-amount; renderDropdownQuestion :2404 / :2440 and the searchable form :2486 / :2495 → part-dropdown; vehicle
// :2596 / :2662 / :2722 → part-car; renderNameFieldsGroup :4016 / :4035 → part-name; renderAddressAutocompleteQuestion
// :4659, fields :4488 / :4615 → part-address; Stack of name / email / phone → part-contact (add-part.ts:81); the
// from_to slider's two number fields :1580 / :1583 → part-slider; the Other pick list :716 (renderButtonAnswerGroup
// :1892, renderCardGrid :2165) → part-choice, part-picture-answers (its answer search box too,
// dynamic/r6-p01/answer-style.ts:121, dynamic/r6-p01/client/pack.ts:41). Fields sit inside labels / boxes, never as
// direct items of a row container, so no `list`. Wrong: runtime/render.ts:304 sets aria-invalid on the field
// (styles.ts:2489 draws it). No hover / off / picked style exists on a field today. part-create-account draws no field
// of its own (it decorates the section's email / name / password parts, dynamic/r6-p14/client/presentation.ts:41-49).
import type { RoleDef } from "../roles";

const FIELD = ".lg-input";

export const role: RoleDef = {
  id: "input", label: "Input field", owner: "S4",
  elements: [
    { part: "part-dropdown", selector: FIELD },
    { part: "part-number", selector: FIELD },
    { part: "part-number", selector: FIELD + ":where([data-l2-proxy]:not([data-l2-proxy=ft],[data-l2-proxy=in]))", sizedItem: "share",
      only: ["size.width", "size.basis", "place.bleed", "box.pad.left", "box.pad.right"] },
    // Feet and inches stand side by side: each takes the set width, or half the row when both don't fit.
    { part: "part-number", selector: FIELD + ":where([data-l2-proxy=ft],[data-l2-proxy=in])", sizedItem: "pair",
      only: ["size.width", "size.basis", "place.bleed", "box.pad.left", "box.pad.right"] },
    { part: "part-email", selector: FIELD },
    { part: "part-date", selector: FIELD },
    { part: "part-free-text", selector: FIELD },
    { part: "part-phone", selector: FIELD },
    // With a country picker the field shares this box, and the width is the box's.
    { part: "part-phone", selector: ".l1-phone-country", only: ["size.width"] },
    { part: "part-name", selector: FIELD },
    { part: "part-address", selector: FIELD },
    { part: "part-zip", selector: FIELD },
    { part: "part-amount", selector: FIELD },
    { part: "part-car", selector: FIELD },
    { part: "part-contact", selector: FIELD },
    { part: "part-slider", selector: FIELD },
    { part: "part-choice", selector: FIELD },
    { part: "part-picture-answers", selector: FIELD },
  ],
  states: {
    open: '&:is(select):open, &[aria-expanded="true"], &:has([aria-expanded="true"])',
    focus: "&:focus-within",
    valid: '&:user-valid, &[aria-invalid="false"]',
    wrong: '&[aria-invalid="true"]',
  },
};
