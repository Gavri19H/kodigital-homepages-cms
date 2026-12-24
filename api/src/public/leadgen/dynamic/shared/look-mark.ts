type ElementLike = { closest(selector: string): ElementLike | null; getAttribute(name: string): string | null; setAttribute(name: string, value: string): void };
/** A field a page script builds in place of (or beside) a part's own field takes over that part's look mark, so the
 *  rules of "Different here" reach it (look/css.ts lookAttrs). Nothing to do when it already stands inside the mark. */
export function takeLookMark(from: ElementLike, built: ElementLike): void {
  const marked = from.closest("[data-lg-look]");
  const id = marked?.getAttribute("data-lg-look");
  // Only the part's own mark: a group around the part has its own box.
  if (!id || marked!.closest(".lg-el") !== from.closest(".lg-el") || built.closest(`[data-lg-look="${id}"]`)) return;
  built.setAttribute("data-lg-look", id);
}

/** What the country picker keeps for itself under the field's look: its width and the straight edge where the two join.
 *  A side space stands around the pair, never between the two. On the page, and in the editor (r6-p03/canvas.ts), where
 *  the picker stands on a line of its own above the field. */
export const PICKER_KEEPS = [["width", "auto"], ["max-width", "48%"], ["margin-inline-end", "0"], ["border-start-end-radius", "0"], ["border-end-end-radius", "0"]] as const;
