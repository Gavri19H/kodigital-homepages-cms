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

/** Each field of the sent list with the name it has in the version in use; null = it is new. Undefined = the page didn't say; a string = what is wrong with it. */
export function readFieldNames(raw: unknown, sent: readonly string[]): Map<string, string> | string | undefined {
  if (raw === undefined) return undefined;
  const wrong = "The names the fields had before don't fit the list. Reload the page and make the change again.";
  if (!Array.isArray(raw) || raw.length !== sent.length) return wrong;
  const left = new Set(sent), now = new Map<string, string>();
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length !== 2) return wrong;
    const [path, was] = entry as unknown[];
    if (typeof path !== "string" || !left.delete(path) || (was !== null && typeof was !== "string")) return wrong;
    if (was === null) continue;
    if (now.has(was)) return wrong;
    now.set(was, path);
  }
  return now;
}

export interface LinkChanges { moved: (readonly [number, string])[]; gone: number[] }
type Link = { id: number; path: string };

/**
 * The page says what became of each field: a link goes with its field, and goes away with it. A link that stood on no field of the version
 * in use anyway is left alone, unless a new field has its name: it would fill that one.
 */
export function followFields(links: readonly Link[], names: ReadonlyMap<string, string>, before: readonly string[] | null, after: readonly string[]): LinkChanges {
  return {
    moved: links.filter(({ path }) => names.has(path) && names.get(path) !== path).map(({ id, path }) => [id, names.get(path)!] as const),
    gone: links.filter(({ path }) => !names.has(path) && (before === null || before.includes(path) || after.includes(path))).map(({ id }) => id),
  };
}

/**
 * A page from before that: only a list of renames. No link is ever taken away for it. When two fields' questions would end on one name,
 * nobody can tell which of them is meant: the two names and the shared one come back, and nothing may be saved.
 */
export function followRenames(links: readonly Link[], renames: readonly Rename[], before: readonly string[], after: readonly string[]): LinkChanges | { both: [string, string]; name: string } {
  const old = [...new Set(links.map(({ path }) => path))], names = new Map(old.map(path => [path, renamedPath(path, renames, before, after)]));
  const taken = new Map<string, string>();
  for (const [path, name] of names) {
    const other = taken.get(name);
    if (other !== undefined) return { both: [other, path], name };
    taken.set(name, path);
  }
  return { moved: links.filter(({ path }) => names.get(path) !== path).map(({ id, path }) => [id, names.get(path)!] as const), gone: [] };
}
