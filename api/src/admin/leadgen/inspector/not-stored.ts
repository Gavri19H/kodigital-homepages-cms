// S0 rows 3989 (3) and 4077 (6): after every section save the editor compares what it sent with what came back and names
// what differs, whatever the cause. Runs in the browser, embedded with embedFn, so it reads nothing outside itself.

type Named = { id?: string; label: string };

/** The settings changed since `opened` that were `sent` and are not in `answer`, by name; also one taken away that is still
 *  there. Contents are section contents ({ components }). `nameOf` names a stored field of a part with the value it was given
 *  (none = taken away) and, where the section holds several parts of that type, the part's number among them. */
export function valuesNotStored(sent: any, opened: any, answer: any, nameOf: (node: any, path: string, value: unknown, number: number) => Named): string[] {
  const names: string[] = [];
  const nested = (v: any) => !!v && typeof v === "object";
  const none = (v: any) => v === null || v === undefined || v === "";
  // The server trims texts, keeps an own colour in small letters and as own_1d4ed8 for #1d4ed8, and some numbers as text.
  const plain = (v: any) => none(v) || nested(v) ? v : String(v).trim().toLowerCase().replace(/^own_(?=[0-9a-f]{6}$)/, "#");
  function byId(nodes: any, into: any): any {
    (nodes || []).forEach(function (node: any) { into[node.question_id] = node; byId(node.children, into); });
    return into;
  }
  const all = byId(sent && sent.components, Object.create(null));
  const was = byId(opened && opened.components, Object.create(null)), is = byId(answer && answer.components, Object.create(null));
  const kinds: any = Object.create(null), numbers: any = Object.create(null);
  Object.keys(all).forEach(function (id) { numbers[id] = kinds[all[id].type] = (kinds[all[id].type] || 0) + 1; });
  function visit(node: any, now: any, before: any, after: any, path: string[]): void {
    const keys = Object.keys(now);
    if (nested(before)) Object.keys(before).forEach(function (key) { if (keys.indexOf(key) === -1) keys.push(key); });
    keys.forEach(function (key) {
      if (!path.length && (key === "children" || key === "unmatched_presets")) return;
      const at = path.concat(key), value = now[key], old = nested(before) ? before[key] : undefined, kept = nested(after) ? after[key] : undefined;
      // A switch kept as an empty group: being there is its value.
      const bare = nested(value) && !Object.keys(value).length && !nested(old);
      if (!bare && (nested(value) || (none(value) && nested(old)))) { visit(node, nested(value) ? value : {}, old, kept, at); return; }
      if (bare ? !none(kept) : none(value) ? none(old) || plain(old) !== plain(kept) : plain(value) === plain(old) || plain(value) === plain(kept)) return;
      // Parts side by side share a name for their row; the server gives it its own.
      if (at.join(".") === "layout.row" && kept && value) return;
      const id = node.question_id, name = nameOf(node, at.join("."), none(value) ? undefined : bare ? true : value, kinds[node.type] > 1 ? numbers[id] : 0);
      // A chip whose numbers were changed after it was pressed: stored, only no longer one of the chips.
      const unmatched = is[id] && is[id].unmatched_presets;
      if (name.id && unmatched && unmatched.indexOf(name.id) !== -1) return;
      if (names.indexOf(name.label) === -1) names.push(name.label);
    });
  }
  Object.keys(all).forEach(function (id) { visit(all[id], all[id], was[id], is[id], []); });
  return names;
}
