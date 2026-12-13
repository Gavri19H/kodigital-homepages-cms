import { isButtonPartId, type ContinueTiming, type VisualTiming } from "./types";

export const TIMER_DEFAULT_SECONDS = 7;

type TimingProblem = "mode" | "fields" | "seconds" | "precision" | "fill" | "part" | "until";

export function checkTiming(value: unknown): ContinueTiming | TimingProblem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "mode";
  const keys = Reflect.ownKeys(value);
  if (!keys.includes("mode")) return "mode";

  const settings = value as Record<string, unknown>;
  const mode = settings.mode;
  if (mode === "visual") {
    if (keys.some(key => key !== "mode" && key !== "after" && key !== "part" && key !== "until")) return "fields";
    const timing: VisualTiming = { mode };
    if (keys.includes("after")) {
      if (settings.after !== "unlock") return "fields";
      timing.after = settings.after;
    }
    if (keys.includes("part")) {
      if (!isButtonPartId(settings.part) || !settings.part.trim()) return "part";
      timing.part = settings.part;
    }
    if (keys.includes("until")) {
      if (settings.until !== "dimmed" && settings.until !== "hidden") return "until";
      timing.until = settings.until;
    }
    return timing;
  }
  if (mode === "slides" || mode === "valid_answers") {
    const unlock = mode === "slides" && settings.after === "unlock" && keys.includes("after");
    if (keys.some(key => key !== "mode" && !(unlock && key === "after") &&
      !((unlock || mode === "valid_answers") && key === "wait"))) return "fields";
    const timing: ContinueTiming = mode === "slides" ? (unlock ? { mode, after: "unlock" } : { mode }) : { mode };
    if (keys.includes("wait")) {
      if (settings.wait !== "dimmed" && settings.wait !== "hidden") return "until";
      timing.wait = settings.wait;
    }
    return timing;
  }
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

export function sectionTiming(section: { continue_timing?: unknown; dyn?: { continue_timing?: unknown } | null }): ContinueTiming | null {
  // An authored Button edit lives in the timing column, including on a screen with an older nested answer gate.
  const direct = parseTiming(section.continue_timing);
  if (direct?.mode === "valid_answers" || (direct?.mode === "slides" && direct.wait !== undefined)) return direct;
  if (direct?.mode === "visual" && (direct.part !== undefined || direct.until !== undefined)) return direct;
  const nested = section.dyn?.continue_timing;
  if (nested) {
    const timing = parseTiming(nested);
    if (timing?.mode === "valid_answers") return timing;
  }
  return direct;
}

export function revealDelay(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value * 10) && value >= 0 && value <= 120 ? value : undefined;
}
