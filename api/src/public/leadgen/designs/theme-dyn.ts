import { ensureDynamicRegistered } from "../dynamic";
import { dynThemeGroups } from "../dynamic/registry";
import type { ThemeRecord } from "./theme";

export type ThemeRecordDyn = { dyn?: Record<string, Record<string, unknown>> };

// Only the dynamic shell asks for these variables. Unassigned themes use each
// registered group's defaults, and saved records carry only authored settings.
export function dynThemeCssVars(record: (ThemeRecord & ThemeRecordDyn) | null = null): Record<string, string> {
  ensureDynamicRegistered();
  const vars: Record<string, string> = {};
  for (const group of dynThemeGroups()) {
    Object.assign(vars, group.cssVars({ ...group.defaults, ...record?.dyn?.[group.key] }));
  }
  return vars;
}

export function dynThemeCss(record: (ThemeRecord & ThemeRecordDyn) | null = null): string {
  const vars = dynThemeCssVars(record);
  if (dynThemeGroups().length === 0) return "";
  const declarations = Object.keys(vars).sort().map(name => `${name}:${vars[name]}`);
  return `:root{${declarations.join(";")}}`;
}
