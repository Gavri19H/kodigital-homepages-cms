// copy_secret: a hidden answer ref copied by a "Copy a value" button, shown as dots with an eye (own pack).
export const L4_KEYS = { action: "button_action", look: "button_look", timing: "continue_timing", delay: "continue_delay_s", secret: "copy_secret" } as const;
export interface ButtonLook {
  disabled_fill?: import("../../../designs/colour").FunnelColour;
  look?: "fill" | "outline" | "soft" | "text_link";
  sub_line?: string;
  letters?: "as_typed" | "caps_spaced";
  width?: "fit" | "full";
  label_px?: number;
  label_weight?: 400 | 600 | 700;
  inset_px?: number;
  bottom_px?: number;
  max_width_px?: number;
  fade?: boolean;
}
export const BUTTON_DOS = ["continue", "go_to", "skip", "link", "copy", "popup_open", "popup_close", "price_list", "scroll"] as const;
export type ButtonDo = (typeof BUTTON_DOS)[number];
// Actions that keep the visitor on the page can be followed by "Then go to" a screen.
export const THEN_DOS: readonly ButtonDo[] = ["link", "copy", "popup_close", "price_list"];
export type SpanMap = Record<string, { var: string; format?: string }>;
export interface ButtonAction {
  do: ButtonDo;
  screen?: string;                                                   // go_to: section_public_id (picked)
  links?: { ios?: string; android?: string; other: string }; new_tab?: boolean;          // link
  copy?: { text: string; spans?: SpanMap }; copied_label?: string; hide_when_empty?: boolean; // copy
  popup?: string;                                                    // popup_open: section_public_id of a pop-up section
  list?: string; close_popup?: boolean;                              // price_list: price-list key (L8)
  then_popup?: string;             // price_list: then open this pop-up (section_public_id, picked); not with then_screen
  part?: string;                   // scroll: question_id of a part on the button's screen (picked)
  then_screen?: string;            // copy, link (new tab), popup_close, price_list: then go to this screen (picked)
  icon?: { name: string; place: "left" | "right" };
}
// Both scrolling and visual timing pick a question_id from the same screen.
export function isButtonPartId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
}

// A visual can move the screen on (no "after") or unlock a Continue held until it finishes.
export interface VisualTiming {
  mode: "visual";
  after?: "unlock";
  part?: string; // stored question_id; the finish event carries the projected host ID
  until?: "dimmed" | "hidden";
}
// C-20: "When the slides finish" is this one section setting. Move on = { mode: "slides" };
// Turn on Continue = { mode: "slides", after: "unlock" } (Continue greyed until the shown slides finish).
export interface SlidesTiming {
  mode: "slides";
  after?: "unlock";
  wait?: "dimmed" | "hidden";
}
export type ContinueTiming =
  | { mode: "timer"; seconds: number; fill: boolean }
  | VisualTiming
  | SlidesTiming
  | { mode: "valid_answers"; wait?: "dimmed" | "hidden" };
