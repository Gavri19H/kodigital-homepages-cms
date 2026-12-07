import type { DynIssue, DynThemeGroupDef } from "../registry";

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

export const TOAST_OPTIONS = {
  style: Object.keys(TOAST_STYLES) as readonly (keyof typeof TOAST_STYLES)[],
  corner: Object.keys(TOAST_RADII) as readonly (keyof typeof TOAST_RADII)[],
  place: ["inline", "top", "bottom"],
} as const;
export const NUMBER_LOOK_OPTIONS = { look: ["field", "big"] } as const;

function validateSettings(
  value: unknown,
  label: string,
  options: Readonly<Record<string, readonly string[]>>,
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
      issues.push({ path, code: "invalid_setting", message: `For ${path}, choose ${allowed.join(" or ")}.` });
    }
  }
  return issues;
}

export function validateToast(value: unknown): DynIssue[] {
  return validateSettings(value, "toast", TOAST_OPTIONS);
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
  return {
    "--lg-dyn-toast-bg": bg,
    "--lg-dyn-toast-fg": fg,
    "--lg-dyn-toast-border": border,
    "--lg-dyn-toast-radius": TOAST_RADII[corner],
    "--lg-dyn-toast-shadow": shadow,
    "--lg-dyn-toast-place": TOAST_OPTIONS.place.find(place => place === value.place) ?? TOAST_DEFAULTS.place,
  };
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
};

export const numberLookGroup: DynThemeGroupDef = {
  lane: "l5",
  key: "number_look",
  defaults: NUMBER_LOOK_DEFAULTS,
  validate: validateNumberLook,
  cssVars: numberLookCssVars,
};
