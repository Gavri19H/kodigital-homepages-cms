import { ICON_INK, STYLE_FIELDS, notApplicable, type Field } from "../../../../../public/leadgen/dynamic/exact-style/fields";
import type { Surface } from "../../../../../public/leadgen/dynamic/exact-style/targets";

// Existing records can still validate and draw the older border styles.
// Limit the choices offered for new edits to the common line patterns.
export const editorFields: readonly Field[] = STYLE_FIELDS.map(field => {
  if (field.key === "borderStyle") {
    const choices = Object.entries(field.choices!).filter(([key]) => ["none", "solid", "dashed", "dotted"].includes(key));
    return { ...field, choices: Object.fromEntries(choices) };
  }
  if (field.key === "easing") {
    return { ...field, choices: { ...field.choices, "ease-in-out": "Slow start/end" } };
  }
  return field;
});

// Each group contributes options to the SAME compact field. The optional
// links are catalogue row names relative to the Style tab. Those presets
// get an inline Custom choice backed by the very same draft.
export type Links = Record<string, string>;
export function presetId(entry: string, name: string) {
  return entry + (name.startsWith("/") ? name : "/style/" + name);
}
export type ControlGroup = { label: string; keys: string[]; links: Links };
function group(label: string, surface: Surface, links: Links): ControlGroup {
  const keys = editorFields.filter(f => {
    const section = surface === "icon" && f.key === "colour" ? ICON_INK.group : f.group;
    return section === label && !f.key.endsWith("Desktop") && !notApplicable(surface, f);
  }).map(f => f.key);
  return { label, keys, links };
}
export const sizeAndSpacing = (surface: Surface, links: Links = {}) => group("Size and spacing", surface, links);
export const box = (surface: Surface, links: Links = {}) => group("Box", surface, links);
export const text = (surface: Surface, links: Links = {}) => group("Text", surface, links);
export function controlGroups(surface: Surface, links: Partial<Record<"size" | "box" | "text" | "picture" | "motion", Links>> = {}) {
  return [
    sizeAndSpacing(surface, links.size), box(surface, links.box), text(surface, links.text),
    group("Picture", surface, links.picture ?? {}), group("Motion", surface, links.motion ?? {}),
  ].filter(g => g.keys.length);
}
export type Presets = Record<string, Record<string, Parameters<typeof controlGroups>[1]>>;
