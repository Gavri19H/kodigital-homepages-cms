import type { Surface } from "./targets";

type Input = "number" | "length" | "colour" | "choice" | "shadow" | "place";
export type Field = {
  key: string; label: string; group: string; input: Input; unit?: string;
  min?: number; max?: number; choices?: Record<string, string>;
};
const exactFields: Field[] = [];
function add(key: string, label: string, input: Input, options: Partial<Field> = {}) {
  exactFields.push({ key, label, input, group, ...options });
}
function pixels(key: string, label: string, min = 0) {
  add(key, label, "number", { min, unit: "px" });
}
function choice(key: string, label: string, choices: Record<string, string>) {
  add(key, label, "choice", { choices });
}
let group = "Size and spacing";
for (const [key, label] of Object.entries({
  width: "Width", height: "Height", minWidth: "Minimum width", maxWidth: "Maximum width",
  minHeight: "Minimum height", maxHeight: "Maximum height",
})) {
  add(key, label, "length");
  add(key + "Desktop", label, "length");
}
pixels("padding", "Padding");
for (const edge of ["Top", "Right", "Bottom", "Left"]) pixels("padding" + edge, "Padding " + edge.toLowerCase());
pixels("above", "Space above", -10000);
pixels("below", "Space below", -10000);
pixels("gap", "Space between items");
choice("align", "Alignment", { left: "Left", center: "Centre", right: "Right", stretch: "Stretch" });
choice("vertical", "Vertical alignment", { start: "Top", center: "Middle", end: "Bottom", stretch: "Stretch" });
choice("position", "Position", { flow: "In flow", top: "Pinned top", bottom: "Pinned bottom", sticky: "Sticky at top", stickyBottom: "Sticky at bottom" });
pixels("offset", "Distance from edge", -10000);
group = "Box";
add("background", "Background colour", "colour");
add("border", "Border colour", "colour");
pixels("borderWidth", "Border width");
choice("borderStyle", "Border style", { none: "None", solid: "Solid", dashed: "Dashed", dotted: "Dotted", double: "Double", groove: "Groove", ridge: "Ridge", inset: "Inset", outset: "Outset" });
pixels("corners", "Corners");
add("shadow", "Shadow", "shadow");
add("opacity", "Opacity", "number", { unit: "%", min: 0, max: 100 });
group = "Text";
add("colour", "Text colour", "colour");
pixels("size", "Text size");
add("weight", "Weight", "number", { min: 1, max: 1000 });
pixels("lineHeight", "Line height");
pixels("spacing", "Letter spacing", -10000);
choice("capitals", "Letters", { none: "As typed", uppercase: "CAPITALS", lowercase: "lowercase", capitalize: "Capitalise words" });
group = "Picture";
choice("fit", "Picture fit", { contain: "Show all", cover: "Cover", fill: "Stretch", none: "Original", "scale-down": "Shrink to fit" });
add("ratio", "Aspect ratio", "number", { min: 0.001 });
add("place", "Picture position", "place");
group = "Motion";
choice("motion", "Effect", { none: "None", fade: "Fade", rise: "Rise", slide: "Slide", pulse: "Pulse" });
add("duration", "Duration", "number", { unit: "ms", min: 0 });
add("delay", "Delay", "number", { unit: "ms", min: 0 });
pixels("distance", "Travel distance", -10000);
choice("easing", "Speed", { linear: "Steady", ease: "Smooth", "ease-in": "Start slowly", "ease-out": "End slowly", "ease-in-out": "Slow at both ends" });
export const STYLE_FIELDS: readonly Field[] = exactFields;
export const FIELD_INDEX = new Map(exactFields.map(f => [f.key, f]));
export const ICON_INK: Field = { ...FIELD_INDEX.get("colour")!, group: "Box", label: "Icon colour" };

// A line is a stroke in its parent's coordinate system. A glyph is an SVG
// text run. Neither has an independent CSS layout box.
export function notApplicable(surface: Surface, field: Field): string | undefined {
  const { key, group } = field;
  if (group === "Motion" || key === "opacity") return;
  if (group === "Picture") return surface === "picture" || surface === "illustration" ? undefined : "No picture on this element";
  if (group === "Text" && surface === "icon") return key === "colour" ? undefined : "An icon has ink but no letters";
  if (surface === "glyph") {
    if (key === "align" || group === "Text" && key !== "lineHeight") return;
    return "SVG text is positioned on one baseline, with no CSS box";
  }
  if (["line", "progress", "area", "point", "rect"].includes(surface)) {
    if (key === "corners" && surface === "rect") return;
    if (["border", "borderWidth", "borderStyle"].includes(key)) return;
    if (key === "background" && surface !== "line" && surface !== "progress" || key === "width" && surface === "point" || key === "widthDesktop" && surface === "point") return;
    return "SVG geometry belongs to the plot. Lines use strokes and points use one diameter";
  }
  if (group === "Text" && (surface === "box" || surface === "container" || surface === "picture")) return "No letters in this element";
  if (key === "gap" && surface !== "group" && surface !== "container") return "No repeated child items";
}

export type Ink = { hex: string; alpha: number };
export type Shadow = Ink & { x: number; y: number; blur: number; spread: number; inset: boolean };
export type Place = { x: number; y: number };
export type Values = Record<string, string | number | Ink | Shadow | Place>;
export type Styles = Record<string, Record<string, Values>>;

function number(value: unknown, min = -100000, max = 100000): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function colour(value: Record<string, unknown>): boolean {
  return typeof value.hex === "string" && /^#[a-f0-9]{6}$/i.test(value.hex) && number(value.alpha, 0, 100);
}
export function accepts(field: Field, value: unknown) {
  switch (field.input) {
    case "length": return typeof value === "string" && /^\d{1,5}(?:\.\d{1,6})?(?:px|%)$/.test(value) && parseFloat(value) <= 99999;
    case "number": return number(value, field.min, field.max);
    case "choice": return typeof value === "string" && Object.hasOwn(field.choices!, value);
    case "colour": return record(value) && Object.keys(value).length === 2 && colour(value);
    case "place": return record(value) && Object.keys(value).length === 2 && number(value.x) && number(value.y);
    case "shadow": return value === "none" || record(value) && Object.keys(value).length === 7 && colour(value) &&
      number(value.x) && number(value.y) && number(value.blur, 0) && number(value.spread) && typeof value.inset === "boolean";
  }
}
