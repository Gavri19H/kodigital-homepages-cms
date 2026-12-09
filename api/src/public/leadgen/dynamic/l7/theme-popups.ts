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
  takes: "Enter a duration between 0.1 and 2 seconds.",
  page_behind: "Choose Dims or Dims and blurs for the page behind the pop-up.",
};

export function popupThemeValues(value: Record<string, unknown> = {}) {
  const { backdrop, toast_seconds: toastSeconds, takes, page_behind } = value;
  return {
    shape: shapes.find(shape => shape === value.shape) ?? defaults.shape,
    corner: corners.find(corner => corner === value.corner) ?? defaults.corner,
    shadow: shadows.find(shadow => shadow === value.shadow) ?? defaults.shadow,
    backdrop: typeof backdrop === "number" && Number.isInteger(backdrop) && backdrop >= 0 && backdrop <= 90
      ? backdrop : defaults.backdrop,
    toast_seconds: typeof toastSeconds === "number" && toastSeconds >= 2 && toastSeconds <= 10
      ? toastSeconds : defaults.toast_seconds,
    ...(typeof takes === "number" && takes >= 0.1 && takes <= 2 && { takes }),
    ...((page_behind === "dims" || page_behind === "dims_blurs") && { page_behind }),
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
      if (!Object.hasOwn(values, field) || setting !== values[field]) {
        issues.push({ path, code: `invalid_${field}`, message: messages[field] });
      }
    }
    return issues;
  },
  cssVars(value) {
    const settings = popupThemeValues(value);
    const vars: Record<string, string> = {
      "--lg-dyn-popups-shape": settings.shape,
      "--lg-dyn-popups-corner": settings.corner,
      "--lg-dyn-popups-shadow": settings.shadow,
      "--lg-dyn-popups-backdrop": String(settings.backdrop),
      "--lg-dyn-popups-toast-seconds": String(settings.toast_seconds),
    };
    if (settings.takes !== undefined) vars["--lg-dyn-popups-takes"] = settings.takes + "s";
    if (settings.page_behind !== undefined) vars["--lg-dyn-popups-page-behind"] = settings.page_behind;
    return vars;
  },
  css(value) {
    const { takes, page_behind } = popupThemeValues(value);
    if (takes === undefined && page_behind !== "dims_blurs") return "";

    const duration = "var(--lg-dyn-popups-takes)";
    const open = ".lg-dyn-popup-host[data-lg-dyn-popup-open]";
    const closing = ".lg-dyn-popup-host.lg-dyn-popup-closing";
    let css = "@media (prefers-reduced-motion:no-preference){";
    if (takes !== undefined) {
      css += `${open}>[data-lg-section]{animation-duration:${duration}}` +
        `${open}>.lg-dyn-popup-backdrop{animation:lg-dyn-l7-backdrop-in ${duration} ease-out}` +
        "@keyframes lg-dyn-l7-backdrop-in{from{opacity:0}}";
    }
    // Fading the entire host would isolate its backdrop filter from the page.
    // With blur alone, inherit the host's existing resolved leave duration.
    const leave = takes === undefined ? "ease-in both;animation-duration:inherit" : `${duration} ease-in both`;
    return css + `${closing}{animation-name:none}` +
      `${closing}>:is([data-lg-section],.lg-dyn-popup-backdrop){animation:lg-dyn-l7-out ${leave}}}`;
  },
};
