// Selectors are authored here, never read from a saved record. A plain selector
// finds a child. Use & for the marked part itself, a state, or a sibling.
export type Surface = "group" | "container" | "text" | "box" | "icon" | "picture" | "line" | "glyph" | "point" | "area" | "rect" | "progress" | "illustration";
export interface Target {
  label: string;
  selector: string;
  surface: Surface;
  /** An inner label with its own preset font or ink, relative to the target. */
  letters?: string;
  /** Optional foreground painted independently of the layout box. */
  effects?: string;
  /** Image painted as a background or mask instead of an img. */
  backgroundImage?: string;
  /** Extra preset rules share the section sheet. Never insert a sibling into a part list. */
  rules?: (scope: string, selector: string, values: import("../fields").Values) => string;
  /** Optional SSR wrapper for bare text or a peer outside the hydration root. */
  partMarkup?: (html: string, marker: string) => string;
}
export function target(label: string, selector = "&", surface: Surface = "group", letters?: string): Target {
  return { label, selector, surface, letters };
}
export type Targets = Record<string, Target>;
export type Registration = Record<string, Targets>;

export function registerTargets(...families: Registration[]): Registration {
  const entries: Registration = Object.create(null);
  for (const family of families) {
    for (const [entry, roles] of Object.entries(family)) {
      const current = entries[entry] ??= Object.create(null);
      for (const [role, def] of Object.entries(roles)) {
        if (current[role]) throw Error("Duplicate style target " + entry + "/" + role);
        current[role] = def;
      }
    }
  }
  return entries;
}
