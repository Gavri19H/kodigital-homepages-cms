import { alignment, native, rows } from "./model";

export const DONE = true;
const question = { text: "label help error" };
const field = { group: "root", text: question.text + " field icon valid" };
const answers = {
  group: "root units answer picked other", text: question.text + " unit pickedUnit answerIcon answerLabel secondary badge otherList",
  picture: "answerImage",
};
const cards = { ...answers, text: answers.text + " marker" };
const number = { ...field, text: field.text + " number suffix" };

export const answersFields = rows("answers-fields", {
  "part-choice": cards,
  "part-picture-answers": cards,
  "part-multi-select": { ...answers, box: "marker" },
  "part-answers-table": cards,
  "part-yes-no": { text: question.text + " answerIcon", picture: "answerImage", box: "marker" },
  "part-car": { ...cards, group: cards.group + " next", text: cards.text + " field icon valid" },
  "part-dropdown": { ...field, text: field.text + " search option" },
  "part-number": { group: "root units", text: number.text + " live unit pickedUnit" },
  "part-amount": number,
  "part-slider": { group: "root", text: question.text + " number bubble ends stepper field", box: "track fill handle" },
  "part-date": { ...field, text: field.text + " option skip" },
  "part-email": field,
  "part-phone": { ...field, group: "root country" },
  "part-name": { ...field, text: field.text + " first last" },
  "part-address": { ...field, group: "root row" },
  "part-zip": field,
  "part-free-text": { ...field, text: field.text + " reveal" },
  "part-tick-box": { group: "root", text: question.text + " copy link", box: "tick" },
  "part-question-group": { group: "root question answer", text: question.text + " field" },
  "part-contact": { ...field, group: "root row" },
  "part-answer-toast": { group: "toast", text: "toastIcon toastText" },
  "part-create-account": { group: "root form submit", text: field.text + " reveal legal" },
}, {
  ...alignment("choice picture-answers multi-select dropdown number date email phone name address zip free-text amount car", "more-style/alignment"),
  ...alignment("slider tick-box"),
  ...native("contact", "root", "align", "alignment", "props.align"),
  ...native("choice picture-answers multi-select", "answer", "corners", "corners", "props.dyn.choice_look.corner_radius"),
  ...native("choice picture-answers multi-select", "answerLabel", "size", "answer-text-size", "props.choice_text.size_px"),
  ...native("choice picture-answers multi-select", "answerLabel", "align", "answer-text", "props.choice_text.align"),
  ...native("email free-text", "field", "corners", "corners", "props.dyn.field_appearance.box_radius"),
  ...native("email free-text", "field", "borderWidth", "border-width", "props.dyn.field_appearance.border_width"),
  ...native("email free-text", "label", "size", "label-size", "props.dyn.field_appearance.label_size"),
  ...native("dropdown", "field", "size", "box-text-size", "props.dyn.field_appearance.text_size"),
  ...native("number slider amount", "number", "size", "number-size", "props.dyn.field_appearance.number_size"),
  ...native("number", "suffix", "size", "unit-label-size", "props.dyn.field_appearance.unit_size"),
  ...native("number", "unit", "size", "switch-text-size", "props.dyn.field_appearance.switch_size"),
  ...native("number", "live", "size", "live-value-size", "props.dyn.field_appearance.live_value_size"),
  ...native("number", "live", "above", "space-above-live-value", "props.dyn.field_appearance.live_value_above"),
  ...native("number", "live", "below", "space-below-live-value", "props.dyn.field_appearance.live_value_below"),
});
