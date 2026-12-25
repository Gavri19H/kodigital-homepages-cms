import type { DynIssue, DynThemeGroupDef } from "../registry";
import { readAnswerToast, toastStyle, validateAnswerToast } from "../r6-p11/toast-model";

export const TOAST_DEFAULTS = { style: "soft", corner: "rounded", place: "inline" } as const;
export const NUMBER_LOOK_DEFAULTS = { look: "field" } as const;

const brand = "var(--lg-dyn-role-brand_primary, #1b3a5c)";
const text = "var(--lg-dyn-role-text_primary, #1f2937)";
const shadow = `0 6px 18px color-mix(in srgb,${text} 10%,transparent)`;

export const TOAST_STYLES = {
  soft: { bg: "var(--lg-dyn-role-surface_wash, #eef1f5)", fg: text, border: "0", shadow },
  solid: { bg: brand, fg: "var(--lg-dyn-role-button_primary_text, #fff)", border: "0", shadow },
  outline: { bg: "transparent", fg: text, border: `1.5px solid ${brand}`, shadow: "none" },
} as const;

export const TOAST_RADII = { rounded: "14px", pill: "999px", square: "4px" } as const;

const toastAppearFrames = {
  none: null,
  fade_up: "from{opacity:0;transform:translateY(.5rem)}to{opacity:1;transform:none}",
  rise_bottom: "from{transform:translateY(100%)}to{transform:none}",
  pop: "from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}",
} as const;

const toastLeaveFrames = {
  fade_out: "from{opacity:1}to{opacity:0}",
  drop_down: "from{transform:none}to{transform:translateY(100%)}",
  stays: null,
} as const;

export const TOAST_OPTIONS = {
  style: Object.keys(TOAST_STYLES) as readonly (keyof typeof TOAST_STYLES)[],
  corner: Object.keys(TOAST_RADII) as readonly (keyof typeof TOAST_RADII)[],
  place: ["inline", "top", "bottom"],
  appear: Object.keys(toastAppearFrames) as readonly (keyof typeof toastAppearFrames)[],
  leave: Object.keys(toastLeaveFrames) as readonly (keyof typeof toastLeaveFrames)[],
} as const;
export const NUMBER_LOOK_OPTIONS = { look: ["field", "big"] } as const;

function validateSettings(
  value: unknown,
  label: string,
  options: Readonly<Record<string, readonly string[]>>,
  choiceMessages?: Readonly<Record<string, string>>,
): DynIssue[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [{ path: "", code: "invalid_group", message: `Enter ${label} settings as a group.` }];
  }
  const issues: DynIssue[] = [];
  for (const [path, setting] of Object.entries(value)) {
    const allowed = Object.hasOwn(options, path) ? options[path] : undefined;
    if (!allowed) {
      issues.push({ path, code: "unknown_setting", message: `Choose a setting (${Object.keys(options).join(", ")}).` });
    } else if (!allowed.some(option => option === setting)) {
      const message = choiceMessages?.[path] ?? `For ${path}, choose ${allowed.join(" or ")}.`;
      issues.push({ path, code: "invalid_setting", message });
    }
  }
  return issues;
}

/** What "Use for whole funnel" passes on of one answer toast beside the Short messages' own settings: same keys, same checks. */
export const TOAST_PASSED_ON = ["bar_colour", "icon_colour", "text_size_px", "width", "height", "height_px"] as const;
function passedOn(value: Record<string, unknown>): Record<string, unknown> {
  // An older dragged height stays stored beside a named one and says nothing.
  return Object.fromEntries(TOAST_PASSED_ON.filter(key => Object.hasOwn(value, key) && (key !== "height_px" || value.height === "custom"))
    .map(key => [key, value[key]]));
}

export function validateToast(value: unknown): DynIssue[] {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const extra = passedOn(value as Record<string, unknown>);
    if (Object.keys(extra).length) {
      return [...validateToast(Object.fromEntries(Object.entries(value).filter(([key]) => !(TOAST_PASSED_ON as readonly string[]).includes(key)))),
        ...validateAnswerToast(extra)];
    }
  }
  return validateSettings(value, "toast", TOAST_OPTIONS, {
    appear: 'For "How it appears", choose None, Fade up, Rise from the bottom or Pop.',
    leave: 'For "How it leaves", choose Fade out, Drop down or Stays until the screen changes.',
  });
}

export function validateNumberLook(value: unknown): DynIssue[] {
  return validateSettings(value, "number look", NUMBER_LOOK_OPTIONS);
}

function hasKey<T extends object>(options: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(options, value);
}

export function toastCssVars(value: Record<string, unknown>): Record<string, string> {
  const style = hasKey(TOAST_STYLES, value.style) ? value.style : TOAST_DEFAULTS.style;
  const corner = hasKey(TOAST_RADII, value.corner) ? value.corner : TOAST_DEFAULTS.corner;
  const { bg, fg, border, shadow } = TOAST_STYLES[style];
  const vars: Record<string, string> = {
    "--lg-dyn-toast-bg": bg,
    "--lg-dyn-toast-fg": fg,
    "--lg-dyn-toast-border": border,
    "--lg-dyn-toast-radius": TOAST_RADII[corner],
    "--lg-dyn-toast-shadow": shadow,
    "--lg-dyn-toast-place": TOAST_OPTIONS.place.find(place => place === value.place) ?? TOAST_DEFAULTS.place,
  };
  if (hasKey(toastLeaveFrames, value.leave)) vars["--lg-dyn-toast-leave"] = value.leave;
  return vars;
}

function toastAnimation(selector: string, name: string, frames: string | null): string {
  if (frames === null) return `${selector}{animation:none}`;
  return `@keyframes ${name}{${frames}}`
    + `${selector}{animation:${name} var(--lg-dyn-motion-ms,var(--lg-transition-step)) ease-out both}`
    + `@media (prefers-reduced-motion: reduce){${selector}{animation:none}}`;
}

function toastCss(value: Record<string, unknown>): string {
  // The L2 pack injects [data-l2-toast] after the theme sheet. Each state
  // selector has higher specificity and matches only its own animation.
  let css = "";
  const extra = readAnswerToast(passedOn(value));
  // Over the L2 pack's own rule; a toast's own value is inline and wins.
  if (extra && Object.keys(extra).length) css += `[data-l2-toast][data-l2-toast]{${toastStyle(extra, value.place !== "top" && value.place !== "bottom")}}`;
  if (hasKey(toastAppearFrames, value.appear)) {
    css += toastAnimation(
      "[data-l2-toast]:not([data-l2-toast-leaving])", "lg-dyn-toast-appear", toastAppearFrames[value.appear],
    );
  }
  if (hasKey(toastLeaveFrames, value.leave)) {
    css += toastAnimation(
      "[data-l2-toast][data-l2-toast-leaving]", "lg-dyn-toast-leave", toastLeaveFrames[value.leave],
    );
  }
  return css;
}

export function numberLookCssVars(value: Record<string, unknown>): Record<string, string> {
  return {
    "--lg-dyn-number-look": NUMBER_LOOK_OPTIONS.look.find(look => look === value.look) ?? NUMBER_LOOK_DEFAULTS.look,
    "--lg-dyn-number-size": "48px",
    "--lg-dyn-number-weight": "700",
  };
}

export const toastGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "toast",
  defaults: TOAST_DEFAULTS,
  validate: validateToast,
  cssVars: toastCssVars,
  css: toastCss,
};

export const numberLookGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "number_look",
  defaults: NUMBER_LOOK_DEFAULTS,
  validate: validateNumberLook,
  cssVars: numberLookCssVars,
};
