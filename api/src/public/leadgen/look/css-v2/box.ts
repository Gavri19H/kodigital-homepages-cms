import type { LookCssContext, LookCssDecl } from "../css";

export function write(c: LookCssContext): LookCssDecl[] {
  const out: LookCssDecl[] = [];
  const sides = c.get("box.border.sides");
  if (sides !== undefined) {
    // Suppress edges through the stored style, or through width if the design owns the style.
    // When sides change, restore the base shorthand before suppressing the new set of edges.
    const style = c.get("box.border.style");
    const property = style === undefined ? "width" : "style";
    if (c.has("box.border.sides")) {
      const width = c.get("box.border.width");
      if (style !== undefined && !c.has("box.border.style")) out.push(["border-style", String(style)]);
      else if (width !== undefined && !c.has("box.border.width")) out.push(["border-width", `${width}px`]);
    }
    if (sides !== "all" && (c.has("box.border.sides") || c.has(`box.border.${property}`))) {
      for (const edge of ["top", "right", "bottom", "left"]) {
        if (edge !== sides) out.push([`border-${edge}-${property}`, property === "style" ? "none" : "0"]);
      }
    }
  }

  // A layout override or the title's inline-block width fallback must respect a base hide.
  const visible = c.get("box.visible");
  const titleWidth = c.role === "answer_text" && c.has("size.width");
  if (visible === false && (c.has("box.visible") || c.has("place.layout") || titleWidth)) {
    out.push(["display", "none"]);
    if (c.has("box.visible")) out.push(["--lg-look-off", "1"]);
  } else if (c.has("box.visible") && !c.has("place.layout")) {
    const layout = c.get("place.layout");
    out.push(["display", layout === "grid" ? "grid" : layout ? "flex" : "revert"]);
  }
  // A field's width gives it a line of its own (css.ts OWN_LINE); at any level it stays hidden when a look hides it.
  if (c.role === "input" && c.has("box.visible")) out.push(["--lg-field-display", visible === false ? "none" : "block"]);
  if (c.has("size.box_sizing")) out.push(["box-sizing", `${c.get("size.box_sizing")}-box`]);
  if (c.has("size.basis")) out.push(["flex-basis", `${c.get("size.basis")}px`]);
  if (c.has("size.aspect_ratio")) out.push(["aspect-ratio", String(c.get("size.aspect_ratio")).replace(":", " / ")]);
  if (c.has("box.shadow.step")) out.push(["box-shadow", `var(--lg-shadow-${c.get("box.shadow.step")})`]);
  return out;
}
