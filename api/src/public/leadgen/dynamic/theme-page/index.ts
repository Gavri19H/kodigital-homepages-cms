import { getFunnelDesign } from "../../designs/registry";
import { THEME_SHAPE_BORDER_VAR, THEME_SHAPE_RADIUS_VAR, themeShapeLengths, validateThemeShape } from "../../designs/theme";
import { registerDynThemeGroup } from "../registry";

export function register(): void {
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
}
