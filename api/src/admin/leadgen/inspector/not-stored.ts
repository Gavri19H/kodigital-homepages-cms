// S0 rows 3989 (3) and 4077 (6): after every section save the editor compares what it sent with what came back and names
// what differs, whatever the cause. Runs in the browser, embedded with embedFn, so it reads nothing outside itself.

type Named = { id?: string; label: string };

/** The settings changed since `opened` that were `sent` and are not in `answer`, by name. A setting taken away is no value sent.
 *  Contents are section contents ({ components }); `nameOf` names a stored field of a part. */
export function valuesNotStored(sent: any, opened: any, answer: any, nameOf: (node: any, path: string) => Named): string[] {
  const names: string[] = [];
  const nested = (v: any) => !!v && typeof v === "object";
  // The server trims texts, and keeps an own colour in small letters.
  const plain = (v: any) => typeof v === "string" ? v.trim().toLowerCase() : v;
  function byId(nodes: any, into: any): any {
    (nodes || []).forEach(function (node: any) { into[node.question_id] = node; byId(node.children, into); });
    return into;
  }
  const was = byId(opened && opened.components, Object.create(null)), is = byId(answer && answer.components, Object.create(null));
  function visit(node: any, now: any, before: any, after: any, path: string[]): void {
    Object.keys(now).forEach(function (key) {
      if (!path.length && (key === "children" || key === "unmatched_presets")) return;
      const at = path.concat(key), value = now[key], old = nested(before) ? before[key] : undefined, kept = nested(after) ? after[key] : undefined;
      if (nested(value)) { visit(node, value, old, kept, at); return; }
      if (value === null || value === undefined || value === "" || plain(value) === plain(old) || plain(value) === plain(kept)) return;
      const name = nameOf(node, at.join("."));
      // A chip whose numbers were changed after it was pressed: stored, only no longer one of the chips.
      const unmatched = is[node.question_id] && is[node.question_id].unmatched_presets;
      if (name.id && unmatched && unmatched.indexOf(name.id) !== -1) return;
      if (names.indexOf(name.label) === -1) names.push(name.label);
    });
  }
  const all = byId(sent && sent.components, Object.create(null));
  Object.keys(all).forEach(function (id) { visit(all[id], all[id], was[id], is[id], []); });
  return names;
}
