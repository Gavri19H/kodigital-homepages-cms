import type { VarRef } from "../shared/variables";

// A timer whose start is this value starts (again, from its full length) each
// time a button with the action "Apply a price list" is tapped. A saved screen
// start is a section public id, which never begins with "@".
export const PRICE_LIST_START = "@price_list";

export type TimerDefinition = {
  id: string;
  start: string;
  seconds: number;
  counts_to?: { kind: "date" | "value"; value: VarRef };
  at_zero?: "hide_parts" | "go_screen";
  at_zero_screen?: string;
};
