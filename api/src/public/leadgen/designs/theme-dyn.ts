import { ensureDynamicRegistered } from "../dynamic";
import { dynThemeGroups, type DynThemeGroupDef } from "../dynamic/registry";
import { getFunnelDesign } from "./registry";
import { FUNNEL_TOKEN_ROLES, resolveTokens, type EffectiveTokens, type ThemeRecord } from "./theme";

export type ThemeRecordDyn = { dyn?: Record<string, Record<string, unknown>> };
type DynamicTheme = ThemeRecord & ThemeRecordDyn;

function groupValue(group: DynThemeGroupDef, record: DynamicTheme | null): Record<string, unknown> {
  return { ...group.defaults, ...record?.dyn?.[group.key] };
}

// Only the dynamic shell asks for these variables. Unassigned themes use each
// registered group's defaults, and saved records carry only authored settings.
export function dynThemeCssVars(record: DynamicTheme | null = null): Record<string, string> {
  ensureDynamicRegistered();
  const vars: Record<string, string> = {};
  for (const group of dynThemeGroups()) {
    Object.assign(vars, group.cssVars(groupValue(group, record)));
  }
  return vars;
}

let warnedInvalidCssValue = false;

function cssVarBlock(names: readonly string[], values: Record<string, string>, prefix = ""): string {
  const declarations: string[] = [];
  for (const name of names) {
    const value = values[name]!;
    if (/[;{}<\r\n\f\u2028\u2029]/.test(value)) {
      if (!warnedInvalidCssValue) {
        warnedInvalidCssValue = true;
        console.warn("Dropped an invalid dynamic theme CSS value for", prefix + name);
      }
      continue;
    }
    declarations.push(`${prefix}${name}:${value}`);
  }
  return declarations.length ? `:root{${declarations.join(";")}}` : "";
}

export function dynThemeCss(record: DynamicTheme | null = null, resolvedRoles?: EffectiveTokens["roles"]): string {
  const vars = dynThemeCssVars(record);
  const groups = dynThemeGroups();
  if (groups.length === 0 && record === null) return "";
  const declarations = cssVarBlock(Object.keys(vars).sort(), vars);
  const rules = groups.map(group => group.css?.(groupValue(group, record)) ?? "").join("");
  const roles = resolvedRoles ?? resolveTokens(getFunnelDesign(), null, null, record).roles;
  return declarations + rules + cssVarBlock(FUNNEL_TOKEN_ROLES, roles, "--lg-dyn-role-");
}
