import type { RoleId } from "./shape";

// Which movements the page plays (contract NT-38: a movement that is offered plays). The shape keeps every value, so a stored one stays
// valid; the panel offers only these. Entrances and loops are played on the element that IS the part (dynamic/l5/client/motion.ts partHost),
// leaving by the pop-up and the pinned bar alone (l7/client/popup.ts, l3/client/stick.ts).
const PART: ReadonlySet<string> = new Set(["answer_list", "body_text", "button", "chip", "divider", "group_box", "headline", "info_card", "input", "legal_text",
  "picture", "pinned_bar", "sub_line"]);
/** Boxes whose children can come one after another. */
const ITEMS: ReadonlySet<string> = new Set(["answer_list", "group_box", "info_card", "pinned_bar"]);
const PANEL = ["type", "distance", "duration_ms", "delay_ms", "curve"];

/** `mapped`: a setting of this element writes the value (the counting numbers are played from the part's own field: look/reader.ts). */
export function motionPlayed(role: RoleId, key: string, mapped: boolean): boolean {
  const [, phase, value] = key.replace(/@.*$/, "").split(".") as [string, string, string];
  if (phase === "count") return mapped;
  if (role === "page") return phase === "in" && (value === "type" || value === "duration_ms"); // theme-dyn.ts withPageMotion
  if (role === "popup") return phase !== "loop" && PANEL.includes(value);
  if (phase === "out") return role === "pinned_bar";
  return PART.has(role) && (value !== "stagger_ms" || ITEMS.has(role));
}

/** The choices of one value that play there. Words (one word after another) has no player. */
export function motionChoices(role: RoleId, key: string, options: readonly string[]): readonly string[] {
  if (!/^motion\.(in|out)\.type/.test(key)) return options;
  return options.filter(o => role === "popup" ? ["none", "fade", "slide", "scale"].includes(o) : o !== "words");
}
