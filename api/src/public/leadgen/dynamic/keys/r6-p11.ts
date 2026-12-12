import type { KeyDef } from "./index";

// Storage keys added by full-editor slice P11: ids "KR6-P11-NN" (01, 02, …), owner = the spec lane that binds them.
// Every key is absent by default: an existing or new part keeps today's drawing until the person edits the control.
// Reviews settings (dynamic/reviews/model.ts) and the answer toast's own settings on the question it follows
// (props.dyn.answer_toast, dynamic/r6-p11/toast-model.ts). The toast has no record of its own: the question that shows
// it after an answer (props.dyn.after_answer) stores them.
const reviews = "part-type:Reviews" as const;
const toast = "part-answer-toast/";

export const KEYS_R6_P11: readonly KeyDef[] = [
  { id: "KR6-P11-01", record: reviews, path: "props.show_at_most", type: "integer 1–50 (absent = every review)",
    owner: "4", status: "new", backs: ["part-reviews/content/show-at-most"] },
  { id: "KR6-P11-02", record: reviews, path: "props.long_text", type: "enum: more (absent = shown in full)",
    owner: "4", status: "new", backs: ["part-reviews/style/more-style/long-text"] },
  { id: "KR6-P11-03", record: reviews, path: "props.corners", type: "enum: square / rounded / pill (absent = funnel default)",
    owner: "4", status: "new", backs: ["part-reviews/style/corners"] },
  { id: "KR6-P11-04", record: reviews, path: "props.phone_swipe", type: "false (absent = visitors can swipe)",
    owner: "4", status: "new", backs: ["part-reviews/animation/on-phones-visitors-can-swipe"] },
  { id: "KR6-P11-05", record: "part", path: "props.dyn.answer_toast",
    type: "object: toast settings including optional bar_colour, icon_colour (theme or own colour) and text_size_px (integer 8–96)",
    owner: "4", status: "new", backs: [
      toast + "content/advanced/raw-part-data",
      toast + "content/advanced/saved-looks",
      toast + "style/bar-colour",
      toast + "style/icon-colour",
      toast + "style/text-size",
    ] },
  { id: "KR6-P11-06", record: "part", path: "props.dyn.answer_toast.look", type: "enum: soft / solid / outline",
    owner: "4", status: "new", backs: [toast + "style/look"] },
  { id: "KR6-P11-07", record: "part", path: "props.dyn.answer_toast.corners", type: "enum: rounded / pill / square",
    owner: "4", status: "new", backs: [toast + "style/corners"] },
  { id: "KR6-P11-08", record: "part", path: "props.dyn.answer_toast.position", type: "enum: inline / top / bottom",
    owner: "4", status: "new", backs: [toast + "style/position"] },
  { id: "KR6-P11-09", record: "part", path: "props.dyn.answer_toast.width", type: "enum: s / m / l / full",
    owner: "4", status: "new", backs: [toast + "style/width-in-its-row"] },
  { id: "KR6-P11-10", record: "part", path: "props.dyn.answer_toast.height", type: "enum: s / m / l / custom (+ height_px 24–240)",
    owner: "4", status: "new", backs: [toast + "style/more-placement/height"] },
  { id: "KR6-P11-11", record: "part", path: "props.dyn.answer_toast.beside_next", type: "true",
    owner: "4", status: "new", backs: [toast + "style/more-placement/side-by-side-with-the-next-part"] },
  { id: "KR6-P11-12", record: "part", path: "props.dyn.answer_toast.nudge", type: "object: { x, y } px, each -48 to 48 in 4 px steps",
    owner: "4", status: "new", backs: [toast + "style/more-placement/fine-tune-position-up-to-48-px-each-way"] },
  { id: "KR6-P11-13", record: "part", path: "props.dyn.answer_toast.pull_up", type: "enum: sm / md / lg",
    owner: "4", status: "new", backs: [toast + "style/more-placement/pull-up-over-the-part-above"] },
  { id: "KR6-P11-14", record: "part", path: "props.dyn.answer_toast.space", type: "enum: none / xs / s / m / l / xl",
    owner: "4", status: "new", backs: [toast + "style/more-placement/space-above-and-below-overrides-the-section-gap"] },
  { id: "KR6-P11-15", record: "part", path: "props.dyn.answer_toast.appear", type: "enum: none / fade_up / rise_bottom / pop",
    owner: "4", status: "new", backs: [toast + "animation/how-it-appears"] },
  { id: "KR6-P11-16", record: "part", path: "props.dyn.answer_toast.stays_s", type: "number 0.5–10 s",
    owner: "4", status: "new", backs: [toast + "animation/stays-for"] },
  { id: "KR6-P11-17", record: "part", path: "props.dyn.answer_toast.leave", type: "enum: fade_out / drop_down / stays",
    owner: "4", status: "new", backs: [toast + "animation/how-it-leaves"] },
  { id: "KR6-P11-18", record: "part", path: "props.dyn.answer_toast.events", type: "array: [{ name, label }] (1–5)",
    owner: "4", status: "new", backs: [toast + "action/events-it-sends"] },
  { id: "KR6-P11-19", record: "part", path: "props.dyn.answer_toast.show_when", type: "part rule (shared/part-rule.ts)",
    owner: "4", status: "new", backs: [toast + "action/show-when"] },
  { id: "KR6-P11-20", record: "part", path: "props.dyn.answer_toast.name", type: "text 1–80",
    owner: "4", status: "new", backs: [toast + "action/name-in-reports"] },
];
