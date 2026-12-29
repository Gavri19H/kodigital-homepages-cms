import {
  INLINE_PICKS, isFunnelTokenRole, isRecord, readRecordHeadlineType, recordBasePx,
  safeRecordButtonSize, safeRecordFieldHeight, SCALE_SPECS, THEME_BUTTON_DEFAULT_FIELDS,
  THEME_CARD_DEFAULT_FIELDS, THEME_FIELD_DEFAULT_FIELDS, THEME_TOP_KEYS, TYPOGRAPHY_KEYS,
  validateTheme, validateThemeControlsExtras, validateThemeTypographyExtras, withoutFunnelOwnValues,
  type Problem, type ThemeJson, type ThemeValidation,
} from "./theme";

// These paths are readable on an inline theme before they are writable. The inspector
// and the storage routes use the same labels and refusal.
export const INLINE_THEME_LABELS: Readonly<Record<string, string>> = {
  "controls.button_size": "Size",
  "controls.field_height": "Field height",
  "controls.field_look": "Field look",
  "controls.field_label": "Label",
  "typography.headline_weight": "Heading weight",
  "typography.base_px": "Body text size, exact",
  "typography.headline_px": "Heading size, exact",
  "typography.line_height": "Line height",
  "typography.small_labels": "Small labels",
};

export function inlineThemeRefusal(path: string): string {
  return `To set ${INLINE_THEME_LABELS[path]}, give this funnel a saved theme first (Themes tab).`;
}

function inlineProblem(path: string): Problem {
  return { path: "theme." + path, scope: "theme", severity: "error", message: inlineThemeRefusal(path) };
}

// Copies and frame edits carry an existing theme forward. Only the nine inline
// settings are gated here. A saved theme can already have its own overrides.
export function carriedThemeProblems(raw: unknown): Problem[] {
  if (!isRecord(raw) || "theme_id" in raw) return [];
  const problems: Problem[] = [];
  for (const path of Object.keys(INLINE_THEME_LABELS)) {
    const [group, key] = path.split(".");
    const fields = raw[group!];
    if (isRecord(fields) && Object.hasOwn(fields, key!)) problems.push(inlineProblem(path));
  }
  return problems;
}

/** What a theme sent for a preview would be refused for by its save. A setting the funnel already stores is sent back by the
 *  editor as it stands: that one is read like a stored theme (readThemeForDisplay), so its preview keeps drawing. */
export function sentThemeProblems(sent: unknown, stored: unknown): Problem[] {
  const errors = (raw: unknown) => validateThemeForSave(raw).problems.filter(p => p.severity === "error");
  const carried = errors(stored);
  return errors(sent).filter(p => !carried.some(q => q.path === p.path && q.message === p.message));
}

export function hasInlinePicks(theme: ThemeJson): boolean {
  return theme[INLINE_PICKS] !== undefined;
}

// Keep the strict validator as the only gate for the original vocabulary. Unknown
// fields are discarded only for display. Invalid known values reach the strict
// gate, including invalid new picks (which it already refuses by name).
function inlineTheme(raw: unknown, draw: boolean): ThemeValidation {
  if (!isRecord(raw) || "theme_id" in raw) return validateTheme(raw);
  const base = { ...raw };
  const picks: Record<string, Record<string, unknown>> = {};
  const refused: Problem[] = [];
  if (draw) {
    for (const key of Object.keys(base)) if (!THEME_TOP_KEYS.has(key) && key !== "controls") delete base[key];
  }
  function group(name: string, known: (key: string) => boolean, checked?: Record<string, unknown>) {
    const fields = base[name];
    if (!isRecord(fields)) return;
    const kept = { ...fields };
    for (const [key, value] of Object.entries(fields)) {
      const path = name + "." + key;
      if (checked && Object.hasOwn(INLINE_THEME_LABELS, path)) {
        if (checked[key] === undefined || checked[key] !== value) continue;
        delete kept[key];
        if (draw) (picks[name] ??= {})[key] = value;
        else refused.push(inlineProblem(path));
      } else if (draw && !known(key)) delete kept[key];
    }
    if (Object.keys(kept).length === 0 && (Object.keys(fields).length || (draw && name === "controls"))) delete base[name];
    else base[name] = kept;
  }
  if (isRecord(base.controls)) {
    const controls = base.controls;
    group("controls", () => false, {
      ...validateThemeControlsExtras(controls).value,
      button_size: safeRecordButtonSize(controls.button_size) && controls.button_size,
      field_height: safeRecordFieldHeight(controls.field_height) && controls.field_height,
    });
  }
  if (isRecord(base.typography)) {
    const type = base.typography;
    group("typography", key => TYPOGRAPHY_KEYS.has(key), {
      ...validateThemeTypographyExtras(type, true).value, ...readRecordHeadlineType(type).value, base_px: recordBasePx(type.base_px),
    });
  }
  if (draw) {
    group("palette", isFunnelTokenRole);
    group("scales", key => SCALE_SPECS.some(([name]) => name === key));
    group("button_defaults", key => Object.hasOwn(THEME_BUTTON_DEFAULT_FIELDS, key));
    group("card_defaults", key => Object.hasOwn(THEME_CARD_DEFAULT_FIELDS, key));
    group("field_defaults", key => Object.hasOwn(THEME_FIELD_DEFAULT_FIELDS, key));
  }
  const result = validateTheme(base);
  if (refused.length) return { theme: null, problems: [...result.problems, ...refused] };
  if (result.theme && Object.keys(picks).length) Object.defineProperty(result.theme, INLINE_PICKS, { value: picks });
  return result;
}

export function readThemeForDisplay(raw: unknown): ThemeValidation {
  return inlineTheme(raw, true);
}

export function validateThemeForSave(raw: unknown): ThemeValidation {
  return inlineTheme(withoutFunnelOwnValues(raw), false);
}
