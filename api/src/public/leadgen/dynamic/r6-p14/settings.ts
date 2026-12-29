type SettingIssue = { code: string; path: string; message: string };

export interface AccountSettings {
  after_success?: Record<string, string>;
  show_password?: boolean;
  field_look?: "theme" | "filled" | "outline";
  labels?: "above" | "inside";
  enter?: "theme" | "none" | "fade_up" | "slide" | "pop";
  start?: "show" | "after_prev" | "delay" | "scroll";
  delay_s?: number;
  loop?: "none" | "pulse" | "shine" | "float";
  nudge?: { x: number; y: number };
  space_above_below?: "none" | "xs" | "s" | "m" | "l" | "xl";
  side_by_side?: true;
  width_in_row?: "s" | "m" | "l" | "full" | "small" | "medium" | "large";
  pull_up?: "sm" | "md" | "lg";
}

// A look is the form's appearance and motion: what "Saved looks" stores and "Look for the whole funnel" makes the
// funnel's default. Placement, destinations and raw data stay with each form.
export const LOOK_KEYS = ["field_look", "labels", "show_password", "enter", "start", "delay_s", "loop"] as const;
export type AccountLook = Pick<AccountSettings, typeof LOOK_KEYS[number]>;

// A form has no component row. Only authored, section-wide settings go in this sparse bag.
// Field text and validation continue to live on the questions and button that already draw them.
export function validateAccountSettings(value: unknown): SettingIssue[] {
  const options = {
    field_look: ["theme", "filled", "outline"], labels: ["above", "inside"],
    enter: ["theme", "none", "fade_up", "slide", "pop"], start: ["show", "after_prev", "delay", "scroll"],
    loop: ["none", "pulse", "shine", "float"], space_above_below: ["none", "xs", "s", "m", "l", "xl"],
    width_in_row: ["s", "m", "l", "full", "small", "medium", "large"], pull_up: ["sm", "md", "lg"],
  } as const;
  const issue = (path: string, message: string) => ({ code: "invalid_create_account", path, message });
  if (!value || typeof value !== "object" || Array.isArray(value)) return [issue("", "Enter registration form settings.")];
  const issues: SettingIssue[] = [];
  for (const [key, setting] of Object.entries(value)) {
    if (key === "after_success") {
      if (!setting || typeof setting !== "object" || Array.isArray(setting) || !Object.keys(setting).length ||
          !Object.entries(setting).every(([funnel, target]) => /^lgf_[0-9A-HJKMNP-TV-Z]{26}$/.test(funnel) &&
            typeof target === "string" && /^lgs_[0-9A-HJKMNP-TV-Z]{26}$/.test(target)))
        issues.push(issue(key, "Choose a screen in the funnel that uses the form."));
    } else if (key === "show_password") {
      if (typeof setting !== "boolean") issues.push(issue(key, "Choose whether the password can be revealed."));
    } else if (key === "side_by_side") {
      if (setting !== true) issues.push(issue(key, "Choose Yes to put the form beside the next part, or remove the setting."));
    } else if (key === "delay_s") {
      if (typeof setting !== "number" || !Number.isFinite(setting) || setting < 0 || setting > 30)
        issues.push(issue(key, "Enter a delay from 0 to 30 seconds."));
    } else if (key === "nudge") {
      if (!setting || typeof setting !== "object" || Array.isArray(setting) ||
        Object.keys(setting).length !== 2 || !["x", "y"].every(axis =>
          Object.prototype.hasOwnProperty.call(setting, axis) && Number.isInteger((setting as Record<string, number>)[axis]) && Math.abs((setting as Record<string, number>)[axis]!) <= 48))
        issues.push(issue(key, "Keep both offsets within 48 pixels of the starting position."));
    } else if (Object.prototype.hasOwnProperty.call(options, key)) {
      const allowed: readonly string[] = options[key as keyof typeof options];
      if (typeof setting !== "string" || !allowed.includes(setting)) issues.push(issue(key, "Choose a listed registration form option."));
    } else issues.push(issue(key, "Remove the unrecognized registration form setting."));
  }
  return issues;
}

// The funnel default ("Look for the whole funnel") and a saved look carry only look keys, at least one.
export function validateAccountLook(value: unknown): SettingIssue[] {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length)
    return [{ code: "invalid_create_account_look", path: "", message: "Choose a registration form look." }];
  const extra = Object.keys(value).find(key => !(LOOK_KEYS as readonly string[]).includes(key));
  if (extra) return [{ code: "invalid_create_account_look", path: extra, message: "A look holds only the form's style and motion." }];
  return validateAccountSettings(value);
}

export function lookOf(settings: AccountSettings | undefined): AccountLook {
  const look: Record<string, unknown> = {};
  for (const key of LOOK_KEYS) if (settings && Object.prototype.hasOwnProperty.call(settings, key)) look[key] = settings[key];
  return look as AccountLook;
}

// The original s/m/l only size a shared row. Keep their drawing unchanged.
// New choices cap the form alone too. Full and Auto already share equally.
export function accountWidthCss(scope: string, settings: AccountSettings | undefined,
  parts: ReturnType<typeof import("./form").registrationParts>): string {
  const width = settings?.width_in_row;
  if (!parts || (width !== "small" && width !== "medium" && width !== "large")) return "";
  const [px, share] = { small: [300, 33], medium: [384, 50], large: [480, 67] }[width];
  const ids = Object.values(parts).map(part => part?.question_id).filter(id => id && /^[a-zA-Z0-9_-]+$/.test(id));
  if (!ids.length) return "";
  const fields = ids.map(id => '[data-question-id="' + id + '"]').join(",");
  const member = scope + " [data-account-row] > .lg-el:first-child";
  const field = ":is(" + fields + ")";
  const cap = "{max-width:min(100%," + px + "px);margin-inline:auto}";
  return scope + " " + field + ":not([data-account-row] *)" + cap +
    scope + " .l2-secret:has(> " + field + "):not([data-account-row] *)" + cap +
    "@media(min-width:481px){" + member + "{flex:0 1 min(" + px + "px," + share + "%)}}";
}
