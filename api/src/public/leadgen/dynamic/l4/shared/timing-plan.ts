import type { ContinueTiming } from "./types";

export const TIMER_DEFAULT_SECONDS = 7;

type TimingProblem = "mode" | "fields" | "seconds" | "precision" | "fill";

export function checkTiming(value: unknown): ContinueTiming | TimingProblem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "mode";
  const keys = Reflect.ownKeys(value);
  if (!keys.includes("mode")) return "mode";

  const settings = value as Record<string, unknown>;
  const mode = settings.mode;
  if (mode === "visual" && keys.length === 2 && settings.after === "unlock") return { mode, after: "unlock" };
  if (mode === "visual" || mode === "slides" || mode === "valid_answers") return keys.length === 1 ? { mode } : "fields";
  if (mode !== "timer") return "mode";
  if (keys.some(key => key !== "mode" && key !== "seconds" && key !== "fill")) return "fields";

  const seconds = keys.includes("seconds") ? settings.seconds : undefined;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0.5 || seconds > 120) return "seconds";
  if (Math.round(seconds * 10) / 10 !== seconds) return "precision";

  const fill = keys.includes("fill") ? settings.fill : true;
  if (typeof fill !== "boolean") return "fill";
  return { mode, seconds, fill };
}

export function parseTiming(value: unknown): ContinueTiming | null {
  const timing = checkTiming(value);
  return typeof timing === "string" ? null : timing;
}
