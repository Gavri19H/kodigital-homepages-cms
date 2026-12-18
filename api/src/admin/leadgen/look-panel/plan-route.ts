// POST /api/admin/leadgen/looks/plan — the look panel's one server call (S2 lead decision on 3.6b, Option A).
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// Body { scope: "theme" | "funnel", targetId, role?, changes? }. The route WRITES NOTHING: it reads the stored record
// itself — the saved theme from KV (scope "theme"), or the funnel's stored theme_json (looks included) and
// frame_config_json with its saved theme (scope "funnel", D9/B3: the funnel's own looks beside theme_id) — and answers
//   { scope, targetId, engine, role?, model?, values?, sources?, requests? }
// engine = the funnel's page engine (null for a saved theme); with `role`: the panel model and effectiveLook /
// lookSources at that scope; with `changes`: requests = lookSaveRequests(planLookSave(…)), which the browser sends in
// order (nothing else writes). An older-engine funnel's looks are not edited: changes there are refused (409).
// Bad input → 400 with the issue; an unknown saved theme or funnel → 404.
import { withFunnelOwnValues } from "../../../public/leadgen/designs/theme";
import { getThemeRecord } from "../../../public/leadgen/designs/theme-store";
import {
  LOOK_ROLES, effectiveLook, lookKeyOffered, lookSaveRequests, lookSources, parseLookKey, planLookSave,
  type LookChanges, type Looks, type StoredLooks,
} from "../../../public/leadgen/look/index";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { parseJsonColumn, readJsonBody, type AdminContext } from "../offers-handlers";
import { resolveFunnelRow } from "../quotes-handlers";
import { funnelRunsDynEngine } from "../sections-handlers";
import { lookPanelRole } from "./model";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const words = (s: string) => s.replace(/[._]/g, " ");
const looksOf = (record: unknown): Looks | undefined => isObj(record) && isObj(record["looks"]) ? record["looks"] as Looks : undefined;

/** Plain-English refusal of an edit on an older-engine funnel (the panel shows the same words, panel.ts). */
export const OLDER_ENGINE_REFUSAL = "This funnel runs on the older page engine, which does not draw looks, so its looks can't be changed here.";

export async function lookPlanHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const bad = (field: string, message: string) => c.json({ error: message, fields: { [field]: message } }, 400);
  const { scope, targetId, role, changes } = body;
  if (scope !== "theme" && scope !== "funnel") {
    return bad("scope", 'scope must be "theme" (a saved theme) or "funnel" (a funnel\'s own looks).');
  }
  if (typeof targetId !== "string" || targetId.trim() === "") {
    return bad("targetId", `Say which ${scope === "theme" ? "saved theme" : "funnel"} to read (targetId).`);
  }
  if (role !== undefined && (typeof role !== "string" || !LOOK_ROLES.includes(role))) {
    return bad("role", `"${String(role)}" is not a page element that has a look.`);
  }
  if (changes !== undefined) {
    if (typeof role !== "string") return bad("role", "Say which page element the changes are for (role).");
    if (!isObj(changes) || Object.keys(changes).length === 0) {
      return bad("changes", "changes must name at least one look setting, each with a value or null.");
    }
    for (const key of Object.keys(changes)) {
      if (!parseLookKey(key) || !lookKeyOffered(role, key)) {
        return bad(`changes.${key}`, `"${key}" is not a look setting of the ${words(role)}.`);
      }
    }
  }

  // The stored records of the scope, read here (never from the browser).
  let engine: "dyn" | "classic" | null = null;
  let current: unknown;
  let src: StoredLooks;
  let id = targetId.trim();
  if (scope === "theme") {
    const record = await getThemeRecord(c.env.CACHE, id);
    if (record === null) return c.json({ error: "Not Found" }, 404);
    current = record;
    src = { savedTheme: looksOf(record), old: { theme: { theme: record } }, rows: MAP_ROWS };
  } else {
    const funnel = await resolveFunnelRow(c.env.DB, id);
    if (funnel === null) return c.json({ error: "Not Found" }, 404);
    id = funnel.public_id;
    const dyn = await funnelRunsDynEngine(c.env.DB, c.env.CACHE, id);
    if (dyn === null) return c.json({ error: "Not Found" }, 404);
    engine = dyn ? "dyn" : "classic";
    const storedTheme = parseJsonColumn(funnel.theme_json ?? null);
    const theme: Obj = isObj(storedTheme) ? storedTheme : {};
    const storedFrame = parseJsonColumn(funnel.frame_config_json ?? null);
    const frame: Obj = isObj(storedFrame) ? storedFrame : {};
    const savedId = typeof theme["theme_id"] === "string" ? theme["theme_id"] : null;
    // D9/B3: the saved theme with the funnel's own values beside theme_id on top (what this funnel draws).
    const saved = withFunnelOwnValues(savedId === null ? null : await getThemeRecord(c.env.CACHE, savedId), theme);
    current = { theme, frame };
    src = {
      funnelTheme: looksOf(theme), savedTheme: looksOf(saved),
      old: { funnel: { theme, frame }, ...(saved && { theme: { theme: saved } }) }, rows: MAP_ROWS,
    };
  }

  const reply: Obj = { scope, targetId: id, engine };
  if (typeof role === "string") {
    Object.assign(reply, { role, model: lookPanelRole(role), values: effectiveLook(role, src), sources: lookSources(role, src) });
  }
  if (changes !== undefined) {
    if (engine === "classic") return c.json({ error: OLDER_ENGINE_REFUSAL }, 409);
    try {
      const plan = planLookSave({ scope, targetId: id, current, rows: MAP_ROWS, role: role as string, changes: changes as LookChanges });
      reply["requests"] = lookSaveRequests(plan);
    } catch (error) {
      return c.json({ error: (error as Error).message }, 400);
    }
  }
  return c.json(reply);
}
