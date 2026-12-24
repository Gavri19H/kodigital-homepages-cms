// Order 3: a stored pop-up is shown by name, never by its number. The pickers list only this funnel's pop-ups, or the first 200, so a
// pop-up that is not in a list is not a deleted one: this lookup by number says which it is. It only reads; the stored choice stays.
import type { AdminContext } from "./offers-handlers";

export interface PopupName { label: string; gone: boolean; archived?: true }

/** Every number asked for gets an answer: its name, "<name> (archived)", or "Deleted pop-up" when no such section is left. */
export async function popupNames(db: D1Database, ids: readonly string[]): Promise<Map<string, PopupName>> {
  const names = new Map<string, PopupName>(ids.map(id => [id, { label: "Deleted pop-up", gone: true }]));
  if (!ids.length) return names;
  const { results } = await db.prepare(
    "SELECT public_id, section_name, status FROM leadgen_sections WHERE public_id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(ids)).all<{ public_id: string; section_name: string; status: string }>();
  for (const row of results) {
    const name = row.section_name.replace(/\s+/g, " ").trim() || "Untitled pop-up";
    names.set(row.public_id, row.status === "archived" ? { label: name + " (archived)", gone: false, archived: true } : { label: name, gone: false });
  }
  return names;
}

export async function popupNameHandler(c: AdminContext): Promise<Response> {
  const id = c.req.param("id") ?? "";
  return c.json((await popupNames(c.env.DB, [id])).get(id)!);
}

/** ES5, for the editor scripts: lgPopupName(id, done) calls done(label, gone) once the server has answered. Without an answer the
 *  neutral words already shown ("Saved pop-up") stay. One read per pop-up and page. */
export const POPUP_NAME_SCRIPT = `
  function lgPopupName(id, done) {
    if (!id || typeof fetch !== 'function') { return; }
    var page = typeof window === 'undefined' ? {} : window;
    var names = page.__LG_POPUP_NAMES__ || (page.__LG_POPUP_NAMES__ = {});
    if (!names[id]) {
      names[id] = Promise.resolve().then(function () {
        return fetch('/api/admin/leadgen/sections/' + encodeURIComponent(id) + '/popup-name');
      }).then(function (response) {
        if (!response.ok) { throw new Error('Could not read the name of this pop-up.'); }
        return response.json();
      }).then(function (answer) {
        if (!answer || typeof answer.label !== 'string') { throw new Error('Could not read the name of this pop-up.'); }
        return answer;
      });
      names[id].then(null, function () { delete names[id]; });
    }
    names[id].then(function (answer) { done(answer.label, answer.gone === true); }, function () { /* the neutral words stay */ });
  }
`;

/** The full editor's copy of a script the classic Studio keeps byte for byte (slots.ts v2Script): `named` stands for `line`. */
export function withPopupName(script: string, line: string, named: string): string {
  if (script.split(line).length !== 2) throw new Error("The line that shows a saved pop-up has moved: " + line);
  return POPUP_NAME_SCRIPT + script.replace(line, () => named);
}
