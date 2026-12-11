import type { KeyDef } from "./index";
import { recipeFields } from "../r6-p01/recipe";

// Storage keys added by full-editor slice P01: ids "KR6-P01-NN". All are absent on every saved part until edited.
const prefix = "part-picture-answers/content/create-with-ai-a-matching-set/";
function recipeKey(id: string, control: keyof typeof recipeFields, type: string): KeyDef {
  return { id, record: "part", path: "props.dyn.picture_set." + recipeFields[control], type,
    owner: "6b", status: "new", backs: [prefix + control] };
}
function styleKey(id: string, field: string, type: string, backs: readonly string[]): KeyDef {
  return { id, record: "part", path: "props.dyn.answer_style." + field, type, owner: "3", status: "new", backs };
}
const choice = "part-choice/style/";
const picture = "part-picture-answers/style/";

export const KEYS_R6_P01: readonly KeyDef[] = [
  recipeKey("KR6-P01-01", "describe-the-set", "text up to 1000 characters"),
  recipeKey("KR6-P01-02", "one-picture-per-answer-changing-only", "text up to 80 characters"),
  recipeKey("KR6-P01-03", "picture-shape", "enum: square / 4_3 / tall_3_4 / 16_9"),
  recipeKey("KR6-P01-04", "ai-style", "positive CMS image preset id"),
  recipeKey("KR6-P01-05", "background", "enum: keep / remove"),
  styleKey("KR6-P01-06", "look", "enum: tall_cards (Choice) / photo_band / round_pop / label_over / label_under / small_icon (Picture answers)",
    [choice + "look", picture + "look"]),
  styleKey("KR6-P01-07", "picked", "enum: outline", [choice + "picked-answer-looks", picture + "picked-answer-looks"]),
  styleKey("KR6-P01-08", "fit", "enum: cover / contain (Choice)", [choice + "pictures-and-icons-on-the-answers/picture-fit"]),
  styleKey("KR6-P01-09", "subtitles", "false (Icon cards, Picture answers)",
    [choice + "show-each-answer-s-small-line-under-its-label", picture + "show-each-answer-s-small-line-under-its-label"]),
  styleKey("KR6-P01-10", "search", "true (Picture answers)", ["part-picture-answers/content/add-a-search-box-above-the-pictures"]),
  styleKey("KR6-P01-11", "picked_colour", "theme role (Picture answers)", [picture + "picked-answer-colour"]),
  styleKey("KR6-P01-12", "band_colour", "theme role (Picture answers)", [picture + "label-band-colour"]),
];
