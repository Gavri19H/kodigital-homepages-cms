// Look role "field_label" (draw-api v1 §5): the label above a question's field or answers. Selectors verified in today's
// code (components/presets.ts at 0730d464):
// - `.lg-label` (no tag: it is a <span> or a <label>): labelLine `span.lg-label` :3672, called by every question
//   renderer (range ×4, answer buttons, yes/no and tick box, card grids, multi-select, dropdowns, car, text inputs
//   via renderTextInput :3700 — free text, number, email, phone, date, ZIP —, amount, address :4684); contact captions
//   contactInputLabel `label.lg-label` :3875 (email, phone with props.dyn.label_for_input); the Name part's two field
//   captions `span.lg-label` :4051. Newer engine: l1 contact look adds `label.lg-label` (dynamic/l1/client/inputs.ts:200)
//   and the full-name box adds `span.lg-label` (dynamic/l1/client/inputs-text.ts:31). No other element carries the class.
// - Address sub-field captions `label.lg-address-field-label` :4568 (multi-field address; same type as .lg-label,
//   mirrored rule styles.ts:2446).
// - Number unit suffixes in dynamic/l2/units.ts and dynamic/l2/client/units.ts. Only the styled suffix has a span.
// Contact (Stack) and question group (QuestionGrid :5861) draw their questions through the same renderers, so their
// labels sit inside those parts' roots. Not declared: part-create-account (a view over the section's own field parts,
// no root of its own).
import type { RoleDef } from "../roles";

const LABEL = ".lg-label";
const PARTS = [
  "part-address", "part-amount", "part-car", "part-choice", "part-contact", "part-date", "part-dropdown", "part-email",
  "part-free-text", "part-multi-select", "part-name", "part-number", "part-phone", "part-picture-answers",
  "part-question-group", "part-slider", "part-tick-box", "part-yes-no", "part-zip",
];

export const role: RoleDef = {
  id: "field_label", label: "Field label", owner: "S3",
  elements: [
    ...PARTS.map(part => ({ part, selector: LABEL })),
    { part: "part-address", selector: "label.lg-address-field-label" },
    { part: "part-number", selector: "span.l2-unit-label" },
  ],
};
