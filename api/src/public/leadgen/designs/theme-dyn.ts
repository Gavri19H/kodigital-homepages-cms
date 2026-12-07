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

export function dynThemeCss(record: DynamicTheme | null = null, resolvedRoles?: EffectiveTokens["roles"]): string {
  const vars = dynThemeCssVars(record);
  const groups = dynThemeGroups();
  if (groups.length === 0 && record === null) return "";
  const declarations = Object.keys(vars).sort().map(name => `${name}:${vars[name]}`);
  const rules = groups.map(group => group.css?.(groupValue(group, record)) ?? "").join("");
  const roles = resolvedRoles ?? resolveTokens(getFunnelDesign(), null, null, record).roles;
  const palette = FUNNEL_TOKEN_ROLES.map(role => `--lg-dyn-role-${role}:${roles[role]}`);
  return (declarations.length ? `:root{${declarations.join(";")}}` : "") + rules + `:root{${palette.join(";")}}`;
}
