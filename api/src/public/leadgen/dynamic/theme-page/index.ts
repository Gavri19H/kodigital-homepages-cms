import { getFunnelDesign } from "../../designs/registry";
import {
  isFunnelTokenRole, parseHexColor, THEME_SHAPE_BORDER_VAR, THEME_SHAPE_RADIUS_VAR, themeShapeLengths, validateThemeShape,
} from "../../designs/theme";
import { registerDynThemeGroup } from "../registry";

export function themeLinkColour(value: unknown): string | undefined {
  if (isFunnelTokenRole(value)) return `var(--lg-dyn-role-${value})`;
  if (typeof value === "string" && value === value.trim() && parseHexColor(value)) return value;
}

export function register(): void {
  // Only the editor reads saved swatches. Adding one never repoints a semantic role.
  registerDynThemeGroup({
    lane: "theme-page", key: "swatches", editorOnly: true, defaults: {}, cssVars: () => ({}),
    validate(value) {
      if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 1 &&
          "colours" in value && Array.isArray(value.colours) && value.colours.length > 0 &&
          value.colours.every(item => typeof item === "string" && /^#[a-f0-9]{6}$/i.test(item))) return [];
      return [{ path: "colours", code: "invalid_colour", message: "Use six-digit hex colours, for example #005CAB." }];
    },
  });
  registerDynThemeGroup({
    lane: "theme-page", key: "shape", defaults: {}, validate: validateThemeShape,
    cssVars(value) {
      const { radius, borderWidth } = themeShapeLengths(value, getFunnelDesign());
      const vars: Record<string, string> = {};
      if (radius !== undefined) vars[THEME_SHAPE_RADIUS_VAR] = radius;
      if (borderWidth !== undefined) vars[THEME_SHAPE_BORDER_VAR] = borderWidth;
      return vars;
    },
  });
  registerDynThemeGroup({
    lane: "theme-page", key: "links", defaults: {}, cssVars: () => ({}),
    validate(value) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return [{ path: "", code: "invalid_group", message: "Enter the link settings as a group." }];
      }
      const issues = Object.keys(value).filter(path => path !== "colour").map(path => ({
        path, code: "unknown_key", message: "Remove this unrecognised link setting.",
      }));
      // A stored group opts into the dynamic engine. Clearing the choice removes the group via PATCH.
      if (!("colour" in value) || !themeLinkColour(value.colour)) {
        issues.push({ path: "colour", code: "invalid_colour", message: "Choose a theme colour or enter a hex colour such as #FF6B6B." });
      }
      return issues;
    },
  });
}
