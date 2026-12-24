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
/** The boxes round the fields of a part with several, or with a sign beside the field. A car has a width as a pick list only
 *  (dynamic/l2/answer-cards.ts); as buttons or cards its fields fill their box. */
const BOXES = { "part-name": ".lg-name-group", "part-address": ".lg-address-fieldset", "part-amount": ".lg-currency",
  "part-car": ':is(.lg-vehicle,.lg-vehicle-dropdown,.lg-searchable-dropdown)[data-component-type$="DropdownQuestion"]' };
/** The width and the side space act on that box, as the old setting does, or on a field that has none; never on both. */
const PLACE = ["size.width", "size.max_width", "place.left", "place.right"];
const IN_BOX = ".lg-name-group,.lg-address-fieldset,.lg-currency,.lg-vehicle,.lg-vehicle-dropdown,.lg-searchable-dropdown,.l1-phone-country";
const ALONE = `${FIELD}:where(:not(:is(${IN_BOX},.lg-field-box) *))`;

export const role: RoleDef = {
  id: "input", label: "Input field", owner: "S4",
  elements: [
    ...["part-dropdown", "part-number", "part-email", "part-date", "part-free-text", "part-phone", "part-name", "part-address", "part-zip",
      "part-amount", "part-car", "part-contact", "part-slider", "part-choice", "part-picture-answers"].flatMap(part => [
      { part, selector: FIELD, except: PLACE },
      { part, selector: (BOXES as Record<string, string>)[part] ?? ALONE, only: PLACE },
    ]),
    // With an icon the field and the icon share a box, and the icon goes along with it.
    ...["part-email", "part-date", "part-free-text", "part-phone", "part-zip"].map(part => (
      { part, selector: `.lg-field-box:where(:not(:is(${IN_BOX}) *))`, holds: FIELD, only: PLACE })),
    // With a country picker the list and the field share this box, and the box takes the width and the side.
    { part: "part-phone", selector: ".l1-phone-country", only: PLACE },
    { part: "part-number", selector: FIELD + ":where([data-l2-proxy]:not([data-l2-proxy=ft],[data-l2-proxy=in]))", sizedItem: "share",
      only: ["size.width", "size.basis", "place.bleed", "box.pad.left", "box.pad.right"] },
    // Feet and inches stand side by side: each takes the set width, or half the row when both don't fit.
    { part: "part-number", selector: FIELD + ":where([data-l2-proxy=ft],[data-l2-proxy=in])", sizedItem: "pair",
      only: ["size.width", "size.basis", "place.bleed", "box.pad.left", "box.pad.right"] },
  ],
  states: {
    wrong: '&[aria-invalid="true"]',
  },
};
