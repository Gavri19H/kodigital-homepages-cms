import type { KeyDef } from "./index";

const answers = ["choice", "picture-answers", "multi-select", "car", "yes-no"];
const numbers = ["number", "amount", "slider"];
function setting(id: string, entries: string[], path: string, type: string, row: string): KeyDef {
  return {
    id: "KR7-PART-" + id, record: "part", owner: "3", status: "new", path: "props.dyn." + path, type,
    backs: entries.map(entry => "part-" + entry + "/style/" + row),
  };
}

export const KEYS_R7_PARTS = [
  setting("01", answers, "choice_look.card_width", "8–640 px", "exact-card-width"),
  setting("02", answers, "choice_look.card_height", "8–640 px", "exact-card-height"),
  setting("03", answers, "choice_look.card_colour", "theme role or own colour", "card-colour"),
  setting("04", numbers, "field_appearance.number_size", "16–160 px", "number-size"),
  setting("05", numbers, "field_appearance.number_colour", "theme role or own colour", "number-colour"),
  { id: "KR7-PART-06", record: "part-type:ImageBlock", path: "props.dyn.picture.column_width",
    type: "content / edge", owner: "6b", status: "new", backs: ["part-picture/style/column-width", "part-beforeafter/style/column-width"] },
  { id: "KR7-PART-07", record: "part-type:ImageBlock", path: "props.dyn.picture.column_inset",
    type: "0–320 px", owner: "6b", status: "new", backs: ["part-picture/style/column-side-space", "part-beforeafter/style/column-side-space"] },
] as const satisfies readonly KeyDef[];
