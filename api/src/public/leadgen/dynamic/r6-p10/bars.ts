import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { parseVarRef } from "../shared/variables";

export interface BarChartOptions {
  bar_grow?: "together" | "one_by_one";
  bar_seconds?: number;
  bar_gap?: number;
  bar_answer?: string;
  bar_max?: number;
  bar_min?: number;
  bar_gradient?: true;
  bar_colour?: "one" | "position" | "per_bar";
  bar_ends?: { first?: FunnelColour; last?: FunnelColour };
  bar_thickness?: "thin" | "medium" | "thick";
  lit_colour?: FunnelColour;
}

function between(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}
function barCount(value: unknown): boolean {
  return between(value, 1, 8) && Number.isInteger(value);
}
function colourEnds(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, role]) => (key === "first" || key === "last") && isFunnelColour(role));
}
const bars = ["bars"] as const;
export const barFields = {
  bar_grow: { kinds: bars, valid: (v: unknown) => v === "together" || v === "one_by_one" },
  bar_seconds: { kinds: bars, valid: (v: unknown) => between(v, 0.1, 60) },
  bar_gap: { kinds: bars, valid: (v: unknown) => between(v, 0, 5) },
  bar_answer: { kinds: bars, valid: (v: unknown) => typeof v === "string" && v.startsWith("answer:") && !!parseVarRef(v) },
  bar_max: { kinds: bars, valid: barCount },
  bar_min: { kinds: bars, valid: barCount },
  bar_gradient: { kinds: bars, valid: (v: unknown) => v === true },
  bar_colour: { kinds: bars, valid: (v: unknown) => v === "one" || v === "position" || v === "per_bar" },
  bar_ends: { kinds: bars, valid: colourEnds },
  bar_thickness: { kinds: bars, valid: (v: unknown) => v === "thin" || v === "medium" || v === "thick" },
  lit_colour: { kinds: ["cycle"] as const, valid: isFunnelColour },
};
