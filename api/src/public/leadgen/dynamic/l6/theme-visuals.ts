import type { DynIssue, DynThemeGroupDef } from "../registry";

export const VISUAL_PALETTE = [
  "primary", "primary-dark", "accent", "card", "border", "success", "error", "primary-wash", "text",
] as const;
export const VISUAL_TOKENS = ["line", "fill", "good", "mid", "bad", "labels", "track", "highlight"] as const;

type VisualToken = (typeof VISUAL_TOKENS)[number];
type PaletteName = (typeof VISUAL_PALETTE)[number];
type VisualColour = PaletteName | `#${string}`;

const defaults = {
  line: "primary", fill: "primary-wash", good: "success", mid: "accent",
  bad: "error", labels: "text", track: "border", highlight: "accent",
} satisfies Record<VisualToken, PaletteName>;
export const themedChartDefaults = {
  // getComputedStyle resolves these to hex for themeColor. The fallback
  // palette names also supply the Studio canvas colours.
  fill: `var(--lg-dyn-ink-wash,${defaults.fill})`,
  track: `var(--lg-dyn-role-text_muted,${defaults.track})`,
  line: `var(--lg-dyn-ink-on-wash,${defaults.line})`,
};

export function isVisualColour(value: unknown): value is VisualColour {
  return typeof value === "string" &&
    (VISUAL_PALETTE.some(name => name === value) || /^#[0-9a-fA-F]{6}$/.test(value));
}

export function visualColour(token: VisualToken, value: unknown): VisualColour {
  return isVisualColour(value) ? value : defaults[token];
}

export const visualsThemeGroup: DynThemeGroupDef = {
  lane: "l6", key: "visuals", defaults,
  validate(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return [{ path: "", code: "visuals", message: "Enter the Visuals colours as a group." }];
    }
    const issues: DynIssue[] = [];
    for (const [key, colour] of Object.entries(value)) {
      if (!Object.hasOwn(defaults, key)) {
        issues.push({ path: key, code: "unknown_token", message: `Unknown Visuals colour setting "${key}". Choose a setting from the Visuals tab.` });
      } else if (!isVisualColour(colour)) {
        issues.push({ path: key, code: "visual_colour", message: "Choose a palette colour or a six-digit hex colour such as #123456." });
      }
    }
    return issues;
  },
  cssVars(value) {
    const vars: Record<string, string> = {};
    for (const token of VISUAL_TOKENS) {
      // The funnel resolves palette names in its own scope. :root carries the name.
      vars[`--lg-dyn-visuals-${token}`] = visualColour(token, value[token]);
    }
    return vars;
  },
};
