import { sha256Hex } from "../../../../public/leadgen/auction/parse";
import { progressArea, type ProgressSettings } from "../../../../public/leadgen/dynamic/l6/progress-area";
import type { DynAdminRoute, DynIssue } from "../../../../public/leadgen/dynamic/registry";
import { idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "../../offers-handlers";

declare module "hono" {
  interface ContextVariableMap {
    l6SavedQuoteId?: number;
  }
}

type Screen = { section_public_id: string; name: string; position: number };
const path = "l6/progress";
// Both reads and guarded writes use the same quote (q) and eligible page order.
// Quote-owned pages come first (NULL variant_id). Legacy placements have no page or slot.
const selectPlacements = `
    SELECT s.public_id AS section_public_id, s.section_name AS name, COALESCE(page.position, p.position) AS position
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
    LEFT JOIN leadgen_funnel_page_slots slot ON slot.id = p.slot_id
    WHERE (p.quote_id = q.id OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = q.id
    )) AND COALESCE(s.display_mode, 'screen') <> 'popup'
    ORDER BY p.variant_id, COALESCE(page.position, p.position), slot.position, p.position, s.id`;
const selectScreens = `SELECT json_group_array(json_array(section_public_id, name, position)) FROM (${selectPlacements})`;
const selectSettings = "SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = q.id AND area = 'progress'";

function requestedQuote(c: AdminContext) {
  const selector = idSelector("quote", c.req.query("quote") ?? "");
  return selector && { where: selector.column === "id" ? "q.id = ?" : "q.public_id = ?", value: selector.value };
}

async function readSnapshot(c: AdminContext) {
  const target = requestedQuote(c);
  if (!target) return null;
  const row = await c.env.DB.prepare(`
    SELECT q.id, (${selectScreens}) AS placements, (${selectSettings}) AS json
    FROM leadgen_quotes q WHERE ${target.where}
  `).bind(target.value).first<{ id: number; placements: string; json: string | null }>();
  if (!row) return null;
  // A screen used in several slots or variants appears once, at its first placement.
  const screens = new Map<string, Screen>();
  for (const [id, name, position] of JSON.parse(row.placements) as [string, string, number][]) {
    if (!screens.has(id)) screens.set(id, { section_public_id: id, name, position });
  }
  const data = { screens: Array.from(screens.values()), settings: progressArea.project(parseJsonColumn(row.json)) ?? null };
  const unreadable = row.json !== null && !data.settings;
  return { ...row, data, unreadable, etag: `"${sha256Hex(JSON.stringify(data))}"` };
}

function checkMembership(settings: ProgressSettings, screens: Screen[]) {
  const eligible = new Set(screens.map(screen => screen.section_public_id));
  const picked = new Set<string>();
  const issues: DynIssue[] = [];
  function check(ids: string[], field: string, group: string) {
    for (const id of ids) picked.add(id);
    if (ids.some(id => !eligible.has(id))) {
      issues.push({ path: field, code: "screen_not_in_quote", message: `For ${group}, choose screens from this funnel's screen list.` });
    }
  }
  if (settings.sections) {
    settings.sections.segments.forEach((segment, index) => {
      check(segment.screens, `sections.segments[${index}].screens`, `segment ${index + 1}`);
    });
    check(settings.sections.hide_on, "sections.hide_on", "screens that hide the sections");
  }
  if (settings.counter) check(settings.counter.hide_on, "counter.hide_on", "screens that hide the counter");
  return { issues, picked: Array.from(picked) };
}

function invalidSettings(c: AdminContext, issues: DynIssue[]): Response {
  return c.json({ error: "Check the progress settings.", issues }, 400);
}

/** A stored record this version cannot read is said, never shown as empty: the next save would replace all of it. */
function unreadableSettings(c: AdminContext): Response {
  return c.json({ error: "The stored progress settings of this funnel can't be read. They stay as they are, and nothing can be saved over them here." }, 409);
}

function staleSettings(c: AdminContext): Response {
  return c.json({ error: "The progress settings or screens changed. Try saving again." }, 412);
}

function updateMembership(stored?: string[], requested?: string[]) {
  if (!stored || !requested) return;
  const wanted = new Set(requested);
  for (let i = stored.length - 1; i >= 0; i--) {
    if (!wanted.has(stored[i]!)) stored.splice(i, 1);
  }
  let at = stored.length;
  for (const id of requested.slice().reverse()) {
    const found = stored.indexOf(id);
    if (found === -1) stored.splice(at, 0, id);
    else at = found;
  }
}

export const progressGetRoute: DynAdminRoute = {
  lane: "l6", method: "GET", path,
  async handler(c) {
    const snapshot = await readSnapshot(c);
    if (!snapshot) return c.json({ error: "Funnel not found" }, 404);
    if (snapshot.unreadable) return unreadableSettings(c);
    c.header("ETag", snapshot.etag);
    return c.json(snapshot.data);
  },
};

export const progressPutRoute: DynAdminRoute = {
  lane: "l6", method: "PUT", path,
  publicChange: { quoteId: async c => c.get("l6SavedQuoteId") ?? null },
  async handler(c) {
    const snapshot = await readSnapshot(c);
    if (!snapshot) return c.json({ error: "Funnel not found" }, 404);
    if (snapshot.unreadable) return unreadableSettings(c);
    const body = await readJsonBody(c);
    const issues = progressArea.validate(body);
    if (issues.length) return invalidSettings(c, issues);
    const settings = progressArea.project(body)!;
    const ifMatch = c.req.header("If-Match")?.trim();
    // The quote exists, so its GET representation also exists for If-Match: *.
    const conditional = ifMatch !== undefined && ifMatch !== "*";
    // The tag hashes the screens and settings, not the reply bytes. The edge marks it weak
    // (W/"...") when it compresses the GET reply, so W/ is ignored here; the write below
    // still re-checks the exact screens and settings.
    const matches = (tag: string) => tag.trim().replace(/^W\//, "") === snapshot.etag;
    if (conditional && !ifMatch.split(",").some(matches)) return staleSettings(c);
    const selection = checkMembership(settings, snapshot.data.screens);
    if (selection.issues.length) return invalidSettings(c, selection.issues);
    // Always check eligibility inside the write. Conditional saves also compare the ordered
    // screens and the exact prior settings row (IS handles a missing row on the first save).
    const guard = conditional
      ? `(${selectScreens}) = ? AND (${selectSettings}) IS ?`
      : `NOT EXISTS (SELECT value FROM json_each(?) EXCEPT SELECT section_public_id FROM (${selectPlacements}))`;
    const expected = conditional ? [snapshot.placements, snapshot.json] : [JSON.stringify(selection.picked)];
    let json = JSON.stringify(settings);
    if (conditional && snapshot.json && snapshot.data.settings && snapshot.json !== JSON.stringify(snapshot.data.settings)) {
      // For membership-only edits, retain valid stored details the GET projects away.
      const stored = JSON.parse(snapshot.json) as ProgressSettings;
      if (settings.counter?.hide_on.length) stored.counter ??= { hide_on: [] };
      updateMembership(stored.counter?.hide_on, settings.counter?.hide_on);
      updateMembership(stored.sections?.hide_on, settings.sections?.hide_on);
      settings.sections?.segments.forEach((segment, i) => updateMembership(stored.sections?.segments[i]?.screens, segment.screens));
      if (JSON.stringify(progressArea.project(stored)) === json) json = JSON.stringify(stored);
    }
    // A stored area turns the dynamic engine on for a live classic funnel. Saving the
    // no-row default (neither style on), or the stored bytes again, never writes.
    if (snapshot.json === null ? Object.keys(settings).length === 0 : snapshot.json === json) return c.json(settings);
    // Slice 3.1d: a save that would switch a funnel's engine is refused.
    const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
    const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: snapshot.id, area: "progress", json }] });
    if (refused) return c.json(refused, 409);
    const result = await c.env.DB.prepare(`
      INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
      SELECT q.id, 'progress', ?, datetime('now') FROM leadgen_quotes q WHERE q.id = ? AND ${guard}
      ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
    `).bind(json, snapshot.id, ...expected).run();
    if (result.meta.changes === 0) {
      if (conditional) return staleSettings(c);
      return invalidSettings(c, [{
        path: "", code: "screen_not_in_quote", message: "A screen you picked is no longer available. Choose screens from this funnel's current list.",
      }]);
    }
    c.set("l6SavedQuoteId", snapshot.id);
    return c.json(settings);
  },
};
