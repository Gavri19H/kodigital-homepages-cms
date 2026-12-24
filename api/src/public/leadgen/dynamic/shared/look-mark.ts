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
