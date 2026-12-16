import { registerTargets, type Targets } from "./define";
import { buttons } from "./buttons";
import { targets as text } from "./text";
import { targets as answersFields } from "./answers-fields";
import { targets as screenTheme } from "./screen-theme";
import { targets as dynamicCharts } from "./dynamic-charts";
export type { Surface, Target } from "./define";

// Older drafts can contain controls inherited from a different part, e.g.
// a single-select Other list on a multi-select. Keep such drafts readable,
// including their other styles, without offering edits to nonexistent nodes.
export const STYLE_TARGETS = registerTargets(buttons, text, answersFields, screenTheme, dynamicCharts);
const unsupported: Record<string, string[]> = {
  "part-headline": ["link"], "part-subheadline": ["link"],
  "part-multi-select": ["other", "otherList"],
  "part-car": ["icon", "secondary", "badge", "valid"],
  "part-dropdown": ["icon", "valid"],
  "part-number": ["valid"], "part-date": ["valid"], "part-address": ["valid"],
  "part-table": ["picture"],
  "part-addon-offer": ["summary", "item", "itemLabel", "discount", "amount", "secure", "guarantee"],
};
const retired: Record<string, Targets> = Object.create(null);
for (const [entry, names] of Object.entries(unsupported)) {
  const roles = STYLE_TARGETS[entry]!;
  retired[entry] = Object.fromEntries(names.map(name => [name, roles[name]!]));
  for (const name of names) delete roles[name];
}
export function targetsFor(entry: string): Targets {
  const active = STYLE_TARGETS[entry] ?? {};
  return retired[entry] ? { ...active, ...retired[entry] } : active;
}

export function styleOwner(entry: string): "part" | "theme" | "section" {
  if (entry.startsWith("theme-")) return "theme";
  if (["screen-settings", "part-popup", "part-create-account", "part-exit-offer"].includes(entry)) return "section";
  return "part";
}

export function stylePath(entry: string): string {
  switch (styleOwner(entry)) {
    case "part": return "props.dyn.exact_style";
    case "theme": return "dyn.exact_frame";
    case "section": return "design_overrides.exactStyle";
  }
}
