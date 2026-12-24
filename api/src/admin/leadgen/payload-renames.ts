// Which name a question's link has to carry after the fields of an offer's request were renamed.

export interface Rename { from: string; to: string }

/** The page's list of renames; an entry that is none is left out. */
export function readRenames(raw: unknown): Rename[] {
  if (!Array.isArray(raw)) return [];
  const name = (entry: object, key: string) => {
    const value = (entry as Record<string, unknown>)[key];
    return typeof value === "string" ? value.trim() : "";
  };
  return raw.filter(entry => typeof entry === "object" && entry !== null)
    .map(entry => ({ from: name(entry, "from"), to: name(entry, "to") }))
    .filter(({ from, to }) => from !== "" && to !== "" && from !== to);
}

const within = (path: string, group: string) => path === group || path.startsWith(group + ".");

/** The names of all fields in a stored or sent list, or null when it can't be read. */
export function fieldPaths(schema: unknown): string[] | null {
  const children = (schema as { root?: { children?: unknown } } | null)?.root?.children;
  if (!Array.isArray(children)) return null;
  return children.map(child => (child as { path?: unknown } | null)?.path).filter(path => typeof path === "string");
}

/**
 * The page sends each rename once, with a field's first and last name. Two fields that swapped names arrive as a -> b, b -> a: read one
 * after the other, both would end on a. A renamed group and then a field in it arrive as lead -> person, person.zip -> person.code: read
 * all at once, the second would find nothing. So a name that is moved already is moved again only by a rename of a name that did not
 * exist before; when the new list has no such field, by every rename in turn.
 */
export function renamedPath(path: string, renames: readonly Rename[], before: readonly string[], after: readonly string[]): string {
  const run = (inTurn: boolean) => {
    let name = path;
    for (const { from, to } of renames) {
      if (!within(name, from)) continue;
      if (!inTurn && name !== path && before.some(old => within(old, from))) continue;
      name = to + name.slice(from.length);
    }
    return name;
  };
  const known = (name: string) => after.some(field => within(field, name));
  const once = run(false);
  if (known(once)) return once;
  const inTurn = run(true);
  return known(inTurn) ? inTurn : once;
}

/**
 * What a save does to the links. `moved`: link id and its new name. `gone`: links that stand on a name which another field takes over;
 * they belong to a field that was deleted, and would send that question's answer as the other field.
 */
export function linkChanges<Link extends { id: number; path: string }>(links: readonly Link[], renames: readonly Rename[], before: readonly string[], after: readonly string[]) {
  const old = [...new Set([...before, ...links.map(link => link.path)])];
  const target = new Map(old.map(path => [path, renamedPath(path, renames, before, after)]));
  const taken = new Set(old.filter(path => target.get(path) !== path).map(path => target.get(path)));
  return {
    moved: links.filter(link => target.get(link.path) !== link.path).map(link => [link.id, target.get(link.path)!] as const),
    gone: links.filter(link => target.get(link.path) === link.path && taken.has(link.path)),
  };
}
