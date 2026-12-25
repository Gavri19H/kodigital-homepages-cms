import type { FunnelColour } from "../../designs/colour";

export type TimerFace = {
  before?: string; under?: string; format?: string; separator?: "colon" | "words";
  colour?: FunnelColour; background?: FunnelColour; size?: "small" | "medium" | "large";
};
export type TimerEnd = { action?: "go_screen" | "hide" | "message" | "restart"; message?: string; screen?: string };
export type LoadingFill = {
  seconds?: number; show?: "percent" | "none"; counts?: "with_bar" | "off";
  messages?: string[]; curve?: "steady" | "slows_end" | "stops_starts_like_real";
};
export type LoadingBars = { thickness?: "thin" | "medium" | "thick"; order?: "sequence" | "together"; tick?: boolean; words?: "under"; percent?: "bold_dark"; height_px?: number };

const timerUnits = ["hours", "minutes", "seconds"] as const;
// The three standard combinations share the Values format IDs. The remaining chip combinations
// are explicit choices too (including none), and never force another chip on.
export const timerFormats = ["none", "hours", "minutes", "seconds", "hours_minutes", "hours_seconds", "mmss", "hmmss"] as const;
export function clockUnits(format: string): readonly (typeof timerUnits)[number][] {
  if (format === "hmmss") return timerUnits;
  if (format === "mmss") return ["minutes", "seconds"];
  return timerUnits.filter(unit => format.split("_").includes(unit));
}

