import { THEME_RADIUS_STEPS } from "../../designs/theme";
import { registerDynThemeGroup, type DynIssue } from "../registry";

function checkField(value: unknown, name: string, accepts: (field: unknown) => boolean, message: string): DynIssue[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_group", message: "Enter the settings as an object." }];
  }
  return Object.entries(value).flatMap(([path, field]) => {
    if (path !== name) return [{ path, code: "unknown_setting", message: "Remove this unrecognised setting." }];
    return accepts(field) ? [] : [{ path, code: "invalid_setting", message }];
  });
}

// Answer messages stay on screen for this many whole seconds (catalogue: "seconds (2–10)").
export const ANSWER_MESSAGE_SECONDS = { min: 2, max: 10 } as const;
export const ANSWER_MESSAGE_SECONDS_VAR = "--lg-dyn-answer-message-seconds";
const isSeconds = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value)
  && value >= ANSWER_MESSAGE_SECONDS.min && value <= ANSWER_MESSAGE_SECONDS.max;

const isRadius = (value: unknown): value is (typeof THEME_RADIUS_STEPS)[number] =>
  THEME_RADIUS_STEPS.some(step => step === value);

export function registerThemeDefaults(): void {
  registerDynThemeGroup({
    lane: "r6-p15", key: "button_defaults", defaults: {},
    validate: value => checkField(value, "radius", isRadius, "Choose Small, Medium, Large, Extra large or Pill."),
    cssVars: () => ({}),
    css: ({ radius }) => isRadius(radius)
      ? `#lg-funnel-root[data-frame-template] button.lg-btn,#lg-funnel-root[data-frame-template] a.lg-btn{border-radius:var(--lg-radius-${radius})}`
      : "",
  });
  registerDynThemeGroup({
    lane: "r6-p15", key: "answer_messages", defaults: {},
    validate: value => checkField(value, "seconds", isSeconds, "Enter a whole number of seconds from 2 to 10."),
    // Read by the answer-message timer (dynamic/l2/client/after-answer.ts) from the funnel root's computed style.
    cssVars: ({ seconds }): Record<string, string> => isSeconds(seconds) ? { [ANSWER_MESSAGE_SECONDS_VAR]: String(seconds) } : {},
  });
}
