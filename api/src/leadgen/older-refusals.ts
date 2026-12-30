// A rule made later never stops the save of what was stored before it: a refusal that the stored record has too, with
// the same words and for the same value, isn't this save's. A new and a changed wrong value stay refused.
export interface Refusal { path: string; message: string }

/** The value at a path. A key may hold dots of its own ("state.hover.tick"). */
function valueAt(value: unknown, path: string): unknown {
  if (path === "") return value;
  if (typeof value !== "object" || value === null) return undefined;
  const index = /^\[(\d+)\]\.?/.exec(path);
  if (index) return Array.isArray(value) ? valueAt(value[Number(index[1])], path.slice(index[0].length)) : undefined;
  for (const [key, child] of Object.entries(value)) {
    if (path !== key && !path.startsWith(`${key}.`) && !path.startsWith(`${key}[`)) continue;
    const found = valueAt(child, path.slice(key.length).replace(/^\./, ""));
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The refusals of `sent` that `stored` doesn't have. Each stored one is used once: first at the same path, then at
 *  any part or list place, so a moved part keeps its value and a second wrong one is refused. */
export function refusedAnew<T extends Refusal>(found: T[], sent: unknown, older: Refusal[], stored: unknown): T[] {
  const named = (list: Refusal[], from: unknown) => list.map(({ path, message }) => {
    const value = valueAt(from, path);
    return { path, name: value === undefined ? null : JSON.stringify([path.slice(path.lastIndexOf("]") + 1), message, value]) };
  });
  const left = named(older, stored);
  const names = named(found, sent);
  const kept = new Set(found.map((_, i) => i));
  for (const samePath of [true, false]) {
    for (const i of [...kept]) {
      const at = left.findIndex(old => old.name !== null && old.name === names[i]!.name && (!samePath || old.path === names[i]!.path));
      if (at < 0) continue;
      left.splice(at, 1);
      kept.delete(i);
    }
  }
  return found.filter((_, i) => kept.has(i));
}
