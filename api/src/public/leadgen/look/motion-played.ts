import type { Looks, LookScope, RoleId } from "./shape";

// Which movements the page plays (contract NT-38: a movement that is offered plays). The shape keeps every value, so a stored one stays
// valid; the panel offers only these. Entrances and loops are played on the element that IS the part (dynamic/l5/client/motion.ts partHost),
// leaving by the pop-up and the pinned bar alone (l7/client/popup.ts, l3/client/stick.ts).
const PART: ReadonlySet<string> = new Set(["answer_list", "body_text", "button", "chip", "divider", "group_box", "headline", "info_card", "input", "legal_text",
  "picture", "pinned_bar", "sub_line"]);
/** Boxes whose children can come one after another. */
const ITEMS: ReadonlySet<string> = new Set(["answer_list", "group_box", "info_card", "pinned_bar"]);
/** RQ-P04-01/-02/-03: a save accepts them and the sheet writes them, no script plays them yet (PLAN-P04). Each leaves with the work that plays it. */
const WAITING = /^motion\.(?:(?:in|out)\.(?:direction|scale_from|bounce)|out\.start|loop\.in_turn)\b/;
const WAITING_CHOICES: Readonly<Record<string, readonly string[]>> = {
  "in.distance": ["own", "screen"], "out.distance": ["own", "screen"], "in.start": ["change"], "loop.effect": ["glow"],
};
const PANEL = ["type", "distance", "duration_ms", "delay_ms", "curve"];

/** `mapped`: a setting of this element writes the value (the counting numbers are played from the part's own field: look/reader.ts). */
export function motionPlayed(role: RoleId, key: string, mapped: boolean, scope: LookScope = "part"): boolean {
  const [, phase, value] = key.replace(/@.*$/, "").split(".") as [string, string, string];
  if (WAITING.test(key)) return false;
  if (phase === "count") return mapped;
  if (role === "page") return phase === "in" && (value === "type" || value === "duration_ms"); // theme-dyn.ts withPageMotion
  if (role === "popup") return phase !== "loop" && PANEL.includes(value);
  if (phase === "out") return role === "pinned_bar";
  // The page names a group or a card to the player only when that one part has a movement (config-dto.ts), not for a theme's or a funnel's look.
  if (scope !== "part" && (role === "group_box" || role === "info_card")) return false;
  return PART.has(role) && (value !== "stagger_ms" || ITEMS.has(role));
}

/** The choices of one value that play there. Words (one word after another) has no player. */
export function motionChoices(role: RoleId, key: string, options: readonly string[]): readonly string[] {
  const waiting = WAITING_CHOICES[key.replace(/^motion\.|@.*$/g, "")];
  if (waiting) return options.filter(o => !waiting.includes(o));
  if (!/^motion\.(in|out)\.type/.test(key)) return options;
  return options.filter(o => role === "popup" ? ["none", "fade", "slide", "scale"].includes(o) : o !== "words");
}

/** Does something on the page move this element: the part player, the pop-up, or the page's own entrance? */
export const elementMoves = (role: string): boolean => PART.has(role) || role === "popup" || role === "page";

/** Does an element's look hold an entrance or a loop? The page needs the player (pack l5) then. The pop-up's movements have their own. */
export const hasPartMotion = (looks: Looks | undefined): boolean => Object.entries(looks ?? {}).some(([role, values]) =>
  PART.has(role) && Object.keys(values ?? {}).some(key => /^motion\.(in|loop)\./.test(key)));
