export const L4_KEYS = { action: "button_action", timing: "continue_timing" } as const;
export const BUTTON_DOS = ["continue", "go_to", "skip", "link", "copy", "popup_open", "popup_close", "price_list"] as const;
export type ButtonDo = (typeof BUTTON_DOS)[number];
export type SpanMap = Record<string, { var: string; format?: string }>;
export interface ButtonAction {
  do: ButtonDo;
  screen?: string;                                                   // go_to: section_public_id (picked)
  links?: { ios?: string; android?: string; other: string }; new_tab?: boolean;          // link
  copy?: { text: string; spans?: SpanMap }; copied_label?: string; hide_when_empty?: boolean; // copy
  popup?: string;                                                    // popup_open: section_public_id of a pop-up section
  list?: string; close_popup?: boolean;                              // price_list: price-list key (L8)
  icon?: { name: string; place: "left" | "right" };
}
export type ContinueTiming = { mode: "timer"; seconds: number; fill: boolean } | { mode: "visual" } | { mode: "slides" };
