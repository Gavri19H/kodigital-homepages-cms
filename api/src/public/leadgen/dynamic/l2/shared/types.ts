export const L2_KEYS = { media: "answer_media", onlyThis: "only_this", afterAnswer: "after_answer", units: "units",
  numberLook: "number_look", hidden: "hidden_typing", tickBox: "tick_box", linkedWords: "linked_words" } as const;
export const L2_CHOICE_TYPES = ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"] as const;
export type SpanMap = Record<string, { var: string; format?: string }>;          // same shape as comp.dyn.vars.spans (f-design §5)
export interface SpanText { text: string; spans?: SpanMap }                     // text may hold {{v:<span_key>}} tokens
export interface AnswerMediaItem { kind: "emoji" | "icon" | "picture"; emoji?: string; icon?: string; media?: string; alt?: string }
export interface AnswerMedia { place: "left" | "right" | "top" | "background"; size: "s" | "m" | "l" | "xl"; bleed?: true;
  items?: Record<string, AnswerMediaItem> }                                    // key = String(choice.value)
export interface OnlyThis { values: string[] }
export interface AfterAnswer {
  then?: "move_after" | "message_move" | "message_stay" | "popup" | "go_to";
  delay_ms?: number;
  messages?: Record<string, SpanText>;
  message_valid?: SpanText;
  popup?: string;
  popup_for?: string[];
  go_to?: Record<string, string>; // Saved answer value → section public id. "*" means Any answer.
  icon?: "message" | "tick" | "none";
}
export interface Units { pair: "kg_lbs" | "cm_ftin" | "custom"; custom?: { a: string; b: string; factor: number };
  start: "a" | "b" | "country"; b_countries?: string[];                        // stored unit = a (kg, cm, custom a)
  follow?: string;                      // internal field of another number question whose unit choice this one shares
  height_input?: "inches";
  switch_order?: "ba";
  switch_label_b?: string;
  switch_look?: "hidden" | "segmented" | "text_links" }
// Choice answers keep their stored values. Each label is the text in the second unit, keyed by String(choice.value).
export const CHOICE_UNITS_KEY = "choice_units";
export interface ChoiceUnits extends Omit<Units, "custom"> {
  custom?: { a: string; b: string }; labels: Record<string, string>;
  switch_place?: "above_answers" | "under_headline";
}
export interface NumberLook { look: "big" }
export interface HiddenTyping { show_hide?: true; min_length?: number; must_match?: string; mismatch_text?: string; short_text?: string }
export interface TickBox { initial?: boolean; must_tick: boolean; must_tick_text?: string }   // never {} — empty objects are dropped by projection (config-dto.ts:224)
export interface LinkedWords { links: Array<{ words: string; url?: string; popup?: string }> }
// Answer layout of a choice question. Each key is opt-in; absent keys keep today's look.
export interface ChoiceLook {
  label?: "hidden";
  phone_cols?: 1 | 2;
  subtitles?: true;
  car_look?: "logo_tiles" | "buttons" | "dropdown" | "list_circles";
}
