// Look role "error_text" (draw-api v1 §5): the error message under a field. Selector verified in today's code
// (components/presets.ts at 0730d464): `p.lg-error` with data-lg-error-for — the auto error slot autoErrorSlot :565
// (every answer-producing question type, passed into its renderer as the last child of its field box; Name and Address
// keyed on question_id), the address sub-field slots addressFieldErrorSlot :4198, and the ValidationError part
// renderValidationError :5071 (catalogue part-older, read-only; spec/parts-layout.ts typeMap). The tag is needed: the
// runtime also puts class lg-error on the invalid FIELD itself (runtime/render.ts:288, a div/input/select, never a <p>).
// The newer engine draws no error element of its own (dynamic/** only reads or re-keys these slots).
// Contact (Stack) and question group (QuestionGrid) draw their questions' slots inside their roots.
import type { RoleDef } from "../roles";

const ERROR = "p.lg-error";
const PARTS = [
  "part-address", "part-amount", "part-car", "part-choice", "part-contact", "part-date", "part-dropdown", "part-email",
  "part-free-text", "part-multi-select", "part-name", "part-number", "part-older", "part-phone", "part-picture-answers",
  "part-question-group", "part-slider", "part-tick-box", "part-yes-no", "part-zip",
];

export const role: RoleDef = {
  id: "error_text", label: "Error text", owner: "S3",
  elements: PARTS.map(part => ({ part, selector: ERROR })),
};
