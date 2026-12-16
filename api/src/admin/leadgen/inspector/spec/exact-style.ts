import { STYLE_TARGETS, styleOwner, stylePath } from "../../../../public/leadgen/dynamic/exact-style/targets";
import { WIDTH_ENTRIES } from "./std/M05";
import { HEIGHT_CONTROLS } from "./std/M04";
import { CATALOGUE } from "../catalogue.generated";
import type { CatalogueControl, CatalogueEntry, WidgetBinding } from "../types";
import { controlGroups, type Presets } from "./exact-style/groups";
import { presets as buttons } from "./exact-style/buttons";
import { presets as text } from "./exact-style/text";
import { presets as answers } from "./exact-style/answers-fields";
import { presets as screens } from "./exact-style/screen-theme";
import { presets as charts } from "./exact-style/dynamic-charts";

export const EXACT_WIDGET = "exact-style";
const tabs: Record<string, string> = {
  "screen-settings": "Look", "theme-header": "Header", "theme-progress": "Look",
  "theme-frame": "Background", "theme-popups": "Pop-up frame",
};
const presets: Presets[] = [buttons, text, answers, screens, charts];

// Only the inspector needs control names. Do not ship selectors to the editor
// or field labels to the visitor.
export const styleControls = Object.fromEntries(Object.entries(STYLE_TARGETS).map(([entry, roles]) => {
  const panel = CATALOGUE.find(c => c.id === entry)!;
  const more = panel.controls.find(c => c.t === "group" && c.label === "More style");
  const tab = more?.tab ?? tabs[entry] ?? "Style";
  const id = more?.id ?? entry + "/" + tab.toLowerCase().replaceAll(" ", "-") + "/more-style";
  const entrance = "/animation/how-it-appears";
  const timeline = styleOwner(entry) === "part" && panel.controls.some(c => c.id === entry + entrance);
  const targets = Object.entries(roles).map(([role, def]) => {
    const linked = presets.map(f => f[entry]?.[role]).find(Boolean);
    const groups = controlGroups(def.surface, role === "root" && timeline
      ? { ...linked, motion: { ...linked?.motion, [entrance]: "motion" } } : linked);
    // Standard drag controls share the root dimensions unless a part
    // assigns them to an inner surface (answer, field, image pair, etc.).
    if (role === "root") {
      const size = groups.find(g => g.keys.includes("height"));
      if (size) {
        const links = { ...size.links };
        const linkedRows = new Set(presets.flatMap(p => Object.values(p[entry] ?? {}).flatMap(r => Object.keys(r?.size ?? {}))));
        const height = HEIGHT_CONTROLS.find(name => name.startsWith(entry + "/style/"));
        const key = height?.slice(entry.length + "/style/".length);
        const placed = panel.controls.some(c => c.items?.some(r => r.id === height && !r.inline));
        if (key && placed && !linkedRows.has(key) && !Object.values(links).some(k => k === "dimensions" || k === "height")) {
          links[key] = "height";
        }
        if (WIDTH_ENTRIES.includes(entry) && !linkedRows.has("width")) links.width = "width";
        size.links = links;
      }
    }
    return { role, label: def.label, surface: def.surface, groups };
  });
  const row: CatalogueControl = { id: id + "/element", label: "Element", tab, t: "select", groupPath: ["More style"], isNew: true };
  return [entry, { id, tab, targets, row }];
}));

// A non-group's children are the inputs of that row. Each keeps its own
// binding, limits, owner and type restrictions, including saved themes.
export const styleMembers: Record<string, Record<string, string>> = {};
function indexMembers(controls: readonly CatalogueControl[]) {
  for (const row of controls) {
    if (row.t === "group") indexMembers(row.items ?? []);
    else if (row.items) styleMembers[row.id] = Object.fromEntries(row.items.map(item => [item.inline!, item.id]));
  }
}
for (const entry of CATALOGUE) indexMembers(entry.controls);

export const styleBindings: Record<string, WidgetBinding> = {};
for (const [entry, { row }] of Object.entries(styleControls)) {
  const path = stylePath(entry);
  styleBindings[row.id] = {
    kind: "widget", widget: EXACT_WIDGET, owner: styleOwner(entry),
    covers: [row.id], owns: [path], config: { path, entry },
  };
}

// Decorate the actual catalogue entry used by the panel and bootstrap.
// A replacement entry can carry different controls under the same id.
const decorated = new WeakMap<CatalogueEntry, CatalogueEntry>();
export function styleEntry(entry: CatalogueEntry): CatalogueEntry {
  const extra = styleControls[entry.id];
  if (!extra) return entry;
  const cached = decorated.get(entry);
  if (cached) return cached;
  const { id, tab, row } = extra;
  const more = entry.controls.find(c => c.id === id);
  function compact(c: CatalogueControl): CatalogueControl {
    if (c.items) return { ...c, items: c.items.map(compact) };
    if (c.t !== "num" || !c.isNew) return c;
    const unit = c.unit?.replace(/\s*\(.*\)$/, "");
    return { ...c, unit, placeholder: c.placeholder?.includes(" ") ? undefined : c.placeholder };
  }
  const controls = entry.controls.map(c => compact(c === more ? { ...c, items: [...c.items ?? [], row] } : c));
  if (!more) {
    const group: CatalogueControl = { id, label: "More style", tab, t: "group", groupPath: [], open: false, isNew: true, items: [row] };
    const end = controls.findIndex(c => c.tab === tab && (c.label === "More placement" || c.label === "Funnel default"));
    controls.splice(end < 0 ? controls.length : end, 0, group);
  }
  const panel = { ...entry, controls };
  decorated.set(entry, panel);
  return panel;
}
export const styleCatalogue: readonly CatalogueEntry[] = CATALOGUE.map(styleEntry);
