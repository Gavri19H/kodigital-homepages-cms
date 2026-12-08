import type { DynIssue, DynThemeGroupDef } from "../registry";

// T5 G12: "sheet_card" = a bottom sheet on phones, a centre card on wider screens.
const shapes = ["sheet", "card", "toast", "sheet_card"] as const;
const corners = ["none", "small", "medium", "large"] as const;
const shadows = ["none", "soft", "strong"] as const;

const defaults = {
  shape: "card",
  corner: "large",
  shadow: "soft",
  backdrop: 60,
  toast_seconds: 4,
} as const;

const messages = {
  shape: "Choose Bottom sheet, Centre card, Small toast, or Sheet on phones, centre card on wider screens.",
  corner: "Choose Square, Small, Medium, or Large corners.",
  shadow: "Choose None, Soft, or Strong for the shadow.",
  backdrop: "Enter a whole percentage between 0 and 90.",
  toast_seconds: "Enter a duration between 2 and 10 seconds.",
};

export function popupThemeValues(value: Record<string, unknown> = {}) {
  const { backdrop, toast_seconds: toastSeconds } = value;
  return {
    shape: shapes.find(shape => shape === value.shape) ?? defaults.shape,
    corner: corners.find(corner => corner === value.corner) ?? defaults.corner,
    shadow: shadows.find(shadow => shadow === value.shadow) ?? defaults.shadow,
    backdrop: typeof backdrop === "number" && Number.isInteger(backdrop) && backdrop >= 0 && backdrop <= 90
      ? backdrop : defaults.backdrop,
    toast_seconds: typeof toastSeconds === "number" && toastSeconds >= 2 && toastSeconds <= 10
      ? toastSeconds : defaults.toast_seconds,
  };
}

export const popupsThemeGroup: DynThemeGroupDef = {
  lane: "l7",
  key: "popups",
  defaults,
  validate(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return [{ path: "", code: "invalid_settings", message: "Enter pop-up settings as a group." }];
    }
    const values = popupThemeValues(value as Record<string, unknown>);
    const issues: DynIssue[] = [];
    for (const [path, setting] of Object.entries(value)) {
      if (!Object.hasOwn(messages, path)) {
        issues.push({ path, code: "unknown_key", message: `Unknown pop-up setting "${path}".` });
        continue;
      }
      const field = path as keyof typeof values;
      if (setting !== values[field]) {
        issues.push({ path, code: `invalid_${field}`, message: messages[field] });
      }
    }
    return issues;
  },
  cssVars(value) {
    const settings = popupThemeValues(value);
    return {
      "--lg-dyn-popups-shape": settings.shape,
      "--lg-dyn-popups-corner": settings.corner,
      "--lg-dyn-popups-shadow": settings.shadow,
      "--lg-dyn-popups-backdrop": String(settings.backdrop),
      "--lg-dyn-popups-toast-seconds": String(settings.toast_seconds),
    };
  },
};
