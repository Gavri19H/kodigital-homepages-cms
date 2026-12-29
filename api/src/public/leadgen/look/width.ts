type Values = Record<string, unknown>;

/** Both widths may be stored. Only two new choices for the same device conflict. */
export function widthConflict(saved: Values, draft: Values, edits: Values): string {
  const next = { ...draft, ...edits };
  const changed = (key: string) => next[key] != null && next[key] !== saved[key];
  for (const key of Object.keys(edits)) {
    const match = /^size[.](?:max_)?width(@.*)?$/.exec(key);
    if (!match) continue;
    const device = match[1] ?? "";
    if (changed("size.width" + device) && changed("size.max_width" + device)) {
      return "Choose either Width or Maximum width, not both.";
    }
  }
  return "";
}
