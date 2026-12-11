import type { KeyDef } from "./index";

// These optional leaves are introduced by an edit. The catalogue's drawn
// examples must never seed a new part or replace a legacy stored choice.
const p02Fields = [
  ["01", "binary_look.yes_fill", "enum: filled / outline / soft / link", "part-yes-no/style/yes-button/look"],
  ["02", "binary_look.no_fill", "enum: filled / outline / soft / link", "part-yes-no/style/no-button/look"],
  ["03", "binary_look.picked", "enum: outline", "part-yes-no/style/picked-answer-looks"],
  ["04", "binary_look.tick_size", "enum: s / m / l", "part-tick-box/style/box-size"],
  ["05", "binary_look.text_size", "enum: s / m", "part-tick-box/style/text-size"],
  ["06", "binary_look.tick_role", "theme role", "part-tick-box/style/ticked-colour"],
  ["07", "binary_look.link_role", "theme role", "part-tick-box/style/linked-words-colour"],
  ["08", "binary_look.media_kind", "enum: none / emoji / icon / picture", "part-yes-no/content/icon-on-each-answer"],
  ["10", "multi_style.buttons", "true", "part-multi-select/style/look"],
  ["11", "multi_style.picked_look", "enum: outline", "part-multi-select/style/picked-answer-looks"],
  ["12", "multi_style.picked_colour", "theme role", "part-multi-select/style/picked-answer-colour"],
  ["13", "multi_style.icon_colour", "theme role", "part-multi-select/style/more-style/icon-colour"],
  ["14", "multi_style.subtitles", "boolean", "part-multi-select/style/show-each-answer-s-small-line-under-its-label"],
  ["30", "hidden_answer_media.rows", "array of answer identities", "part-answers-table/content/answer-details-open-a-row/picture-or-icon"],
] as const;

export const KEYS_R6_P02: readonly KeyDef[] = p02Fields.map(([number, path, type, control]) => ({
  id: `KR6-P02-${number}`, record: "part", path: `props.dyn.${path}`, type,
  owner: "3", status: "new", backs: [control],
}));
