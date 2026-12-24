import type { DynIssue, DynThemeGroupDef } from "../registry";
import { isPopupShape } from "./popups-model";
import { isSheetDuration, isSheetFont } from "./sheet-settings";

const corners = ["none", "small", "medium", "large"] as const;
const shadows = ["none", "soft", "strong"] as const;

const defaults = {
  shape: "card",
  corner: "large",
  shadow: "soft",
  backdrop: 60,
  toast_seconds: 4,
} as const;

// R7-175 #10: a desktop pop-up may be narrower or wider than the first 280 to 720; the drawing never passes the window.
export const POPUP_WIDTH_PX = { min: 200, max: 1600 } as const;

const durationMessage = "Enter a whole duration from 0 to 5000 ms.";
const messages = {
  font: "Choose Lexend, Roboto or Poppins for the sheet font.",
  backdrop_ms: durationMessage,
  enter_ms: durationMessage,
  exit_ms: durationMessage,
  shape: "Choose Card over dimmed page, Sheet from bottom, Full screen, Sheet on phones, card on desktop, or Small toast.",
  corner: "Choose Square, Small, Medium, or Large corners.",
  shadow: "Choose None, Soft, or Strong for the shadow.",
  panel_colour: "Choose a colour for the pop-up panel.",
  backdrop: "Enter a whole percentage between 0 and 90.",
  toast_seconds: "Enter a duration between 2 and 10 seconds.",
  takes: "Enter a duration between 0.1 and 2 seconds.",
  page_behind: "Choose Dims or Dims and blurs for the page behind the pop-up.",
  close_button: "Choose None or × top right for the close button.",
  tap_outside_closes: "Choose whether tapping outside closes the pop-up.",
  width_desktop: `Enter a whole number between ${POPUP_WIDTH_PX.min} and ${POPUP_WIDTH_PX.max} pixels for the desktop width.`,
};

export function popupThemeValues(value: Record<string, unknown> = {}) {
  const { backdrop, toast_seconds: toastSeconds, takes, page_behind } = value;
  const { close_button, tap_outside_closes, width_desktop } = value;
  const { font, enter_ms, exit_ms, backdrop_ms, panel_colour } = value;
  return {
    ...(typeof panel_colour === "string" && /^#[0-9a-f]{6}$/i.test(panel_colour) && { panel_colour }),
    ...(isSheetFont(font) && { font }),
    ...(isSheetDuration(enter_ms) && { enter_ms }),
    ...(isSheetDuration(exit_ms) && { exit_ms }),
    ...(isSheetDuration(backdrop_ms) && { backdrop_ms }),
    shape: isPopupShape(value.shape) ? value.shape : defaults.shape,
    corner: corners.find(corner => corner === value.corner) ?? defaults.corner,
    shadow: shadows.find(shadow => shadow === value.shadow) ?? defaults.shadow,
    backdrop: typeof backdrop === "number" && Number.isInteger(backdrop) && backdrop >= 0 && backdrop <= 90
      ? backdrop : defaults.backdrop,
    toast_seconds: typeof toastSeconds === "number" && toastSeconds >= 2 && toastSeconds <= 10
      ? toastSeconds : defaults.toast_seconds,
    ...(typeof takes === "number" && takes >= 0.1 && takes <= 2 && { takes }),
    ...((page_behind === "dims" || page_behind === "dims_blurs") && { page_behind }),
    ...((close_button === "none" || close_button === "top_right") && { close_button }),
    ...(typeof tap_outside_closes === "boolean" && { tap_outside_closes }),
    ...(typeof width_desktop === "number" && Number.isInteger(width_desktop) &&
      width_desktop >= POPUP_WIDTH_PX.min && width_desktop <= POPUP_WIDTH_PX.max && { width_desktop }),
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
    if (settings.close_button !== undefined) vars["--lg-dyn-popups-close-button"] = settings.close_button;
    if (settings.tap_outside_closes !== undefined) vars["--lg-dyn-popups-tap-outside-closes"] = String(settings.tap_outside_closes);
    if (settings.width_desktop !== undefined) vars["--lg-dyn-popups-width-desktop"] = settings.width_desktop + "px";
    if (settings.enter_ms !== undefined) vars["--lg-dyn-popups-enter-ms"] = String(settings.enter_ms);
    if (settings.exit_ms !== undefined) vars["--lg-dyn-popups-exit-ms"] = String(settings.exit_ms);
    if (settings.backdrop_ms !== undefined) vars["--lg-dyn-popups-backdrop-ms"] = String(settings.backdrop_ms);
    return vars;
  },
  css(value) {
    const { takes, page_behind, panel_colour } = popupThemeValues(value);
    const open = ".lg-dyn-popup-host[data-lg-dyn-popup-open]";
    // Only colour the panel. Nested cards still inherit the theme's card token.
    const panel = panel_colour ? `${open}>[data-lg-section]{background-color:${panel_colour}}` : "";
    if (takes === undefined && page_behind !== "dims_blurs") return panel;

    const duration = "var(--lg-dyn-popups-takes)";
    const closing = ".lg-dyn-popup-host.lg-dyn-popup-closing";
    let css = panel + "@media (prefers-reduced-motion:no-preference){";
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
