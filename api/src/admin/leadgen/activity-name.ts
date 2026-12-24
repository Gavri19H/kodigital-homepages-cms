// "insurance" typed as a new activity beside "Insurance" would be a second activity: sections are matched letter for letter, so its
// funnel would find none. The three pickers of a funnel's activity ask here before they send a typed name. Nothing stored is changed.
import type { AdminContext } from "./offers-handlers";

const spoken = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

/** GET /activities/existing?name= : the spelling in use for this name, whatever its case and spaces; null when it is new. The very
 *  same spelling wins, then the one sections use (they are found by it), then offers', then funnels'. */
export async function existingActivityHandler(c: AdminContext): Promise<Response> {
  const typed = (c.req.query("name") ?? "").trim();
  if (!spoken(typed)) return c.json({ existing: null });
  const { results } = await c.env.DB.prepare(`SELECT activity AS name, MIN(place) AS place FROM (
      SELECT activity, 1 AS place FROM leadgen_sections UNION SELECT activity, 2 FROM leadgen_offers UNION SELECT activity, 3 FROM leadgen_quotes
    ) WHERE activity IS NOT NULL AND activity <> '' GROUP BY activity ORDER BY place, activity`).all<{ name: string }>();
  const same = results.filter(row => spoken(row.name) === spoken(typed));
  return c.json({ existing: (same.find(row => row.name === typed) ?? same[0])?.name ?? null });
}

/** ES5, for the three pickers: lgExistingActivity(typed) → { name, said }. `said` is the line to show when another spelling was taken.
 *  Without an answer (an error, or five seconds) the typed name stands, as before. */
export const ACTIVITY_NAME_SCRIPT = `
  function lgExistingActivity(typed) {
    var text = String(typed || '').trim(), asTyped = { name: text, said: '' };
    if (!text) { return Promise.resolve(asTyped); }
    return Promise.race([
      fetch('/api/admin/leadgen/activities/existing?name=' + encodeURIComponent(text), { credentials: 'same-origin' }).then(function (response) {
        return response.ok ? response.json() : null;
      }),
      new Promise(function (resolve) { setTimeout(resolve, 5000); })
    ]).then(function (answer) {
      var name = answer && typeof answer.existing === 'string' ? answer.existing : text;
      return name === text ? asTyped : { name: name, said: '\\u201C' + name + '\\u201D is there already, it is used.' };
    }, function () { return asTyped; });
  }
`;
