// M02 admin routes for the funnel looks (quote area "part_looks"), under /api/admin/leadgen/dyn/r6-m02/part-looks.
//   GET/PUT ?quote=…&funnel=…   read merged defaults / replace one kind on this funnel, guarded by previous and revision
//   GET ?quote=<id|public id>    the funnel and its looks
//   GET ?quote=&section=         that funnel when it uses the section, else every funnel that does (W27, S-8327dc3d)
//   GET ?section=<id|public id>  every funnel that uses the section (its screens, shared pages and pop-ups; ruling C-9)
//   PUT ?quote=<id|public id>    { entry, look: { "<part path>": value } } sets that kind's funnel look
//   PUT ?quote=<id|public id>    { before, after } moves the whole store from one to the other, or answers 412 (W20)
// The PUT accepts only the paths of the part's own Style controls (look-units.ts over the live bindings) and checks
// every value with the section validator on a sample part of that kind. Saving the stored bytes again writes nothing.
import type { DynAdminRoute, DynIssue } from "../registry";
import type { AdminContext } from "../../../../admin/leadgen/offers-handlers";
import { idSelector, parseJsonColumn, readJsonBody } from "../../../../admin/leadgen/offers-handlers";
import { lookPaths, lookUnitsFor, type LookControl } from "./look-units";
import { M02_ENTRY_SET, PART_LOOK_TYPES, PART_LOOKS_AREA, mergedLooks, projectPartLooks, validatePartLooks } from "./looks";
import { defaultVisualProps, type VisualKind } from "../l6/visual-model";
import { recordTag } from "../../../../admin/leadgen/record-etag";
import type { LeadgenFunnelRow } from "../../../../admin/leadgen/db-types";
import { sectionLookKind } from "./section-looks";

declare module "hono" {
  interface ContextVariableMap {
    r6m02SavedQuoteId?: number;
  }
}

const path = "r6-m02/part-looks";
type Looks = Record<string, Record<string, unknown>>;
interface Funnel { quote_id: number; quote_public_id: string; name: string; looks: Looks }

export async function quoteRow(db: D1Database, ref: string) {
  const selector = idSelector("quote", ref);
  if (!selector) return null;
  return db.prepare(`SELECT q.id AS quote_id, q.public_id AS quote_public_id, q.quote_name AS name,
      (SELECT json FROM leadgen_dyn_quote_settings s WHERE s.quote_id = q.id AND s.area = ?) AS json
    FROM leadgen_quotes q WHERE ${selector.column === "id" ? "q.id" : "q.public_id"} = ?`)
    .bind(PART_LOOKS_AREA, selector.value)
    .first<{ quote_id: number; quote_public_id: string; name: string; json: string | null }>();
}

function funnelOf(row: { quote_id: number; quote_public_id: string; name: string; json: string | null }): Funnel {
  return { quote_id: row.quote_id, quote_public_id: row.quote_public_id, name: row.name,
    looks: projectPartLooks(parseJsonColumn(row.json)) ?? {} };
}

// Funnels (quotes) that use a section: a version's page, the quote's shared page, or a quote-level setting that names
// the section's public id (pop-up rules and screens).
async function funnelsUsingSection(db: D1Database, ref: string): Promise<Funnel[] | null> {
  const trimmed = ref.trim();
  if (!trimmed) return null;
  const numeric = /^\d+$/.test(trimmed);
  const section = await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE ${numeric ? "id" : "public_id"} = ?`)
    .bind(numeric ? Number(trimmed) : trimmed).first<{ id: number; public_id: string }>();
  if (!section) return null;
  const { results } = await db.prepare(`SELECT q.id AS quote_id, q.public_id AS quote_public_id, q.quote_name AS name,
      (SELECT json FROM leadgen_dyn_quote_settings s WHERE s.quote_id = q.id AND s.area = ?3) AS json
    FROM leadgen_quotes q WHERE q.id IN (
      SELECT f.quote_id FROM leadgen_funnel_variant_sections p
        JOIN leadgen_funnel_variants v ON v.id = p.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE p.section_id = ?1
      UNION SELECT p.quote_id FROM leadgen_funnel_variant_sections p WHERE p.section_id = ?1 AND p.quote_id IS NOT NULL
      UNION SELECT s.quote_id FROM leadgen_dyn_quote_settings s WHERE s.area <> ?3 AND instr(s.json, ?2) > 0
    ) ORDER BY q.id`)
    .bind(section.id, JSON.stringify(section.public_id), PART_LOOKS_AREA)
    .all<{ quote_id: number; quote_public_id: string; name: string; json: string | null }>();
  return results.map(funnelOf);
}

// Use a valid starting shape for compound settings. An empty cycle or
// scale lacks the nodes or zones required even to validate a style edit.
export function sampleNode(entry: string, look: Record<string, unknown> = {}): Record<string, unknown> | null {
  const typeHint = entry === "part-trust" && ("props.dyn.trust_look.badges_look" in look || "props.layout" in look)
    ? "TrustBar"
    // Of the Car questions only a dropdown has a text colour.
    : entry === "part-car" && ("props.dyn.field_appearance.text_colour" in look ||
      Object.hasOwn(look["props.dyn.field_appearance"] ?? {}, "text_colour")) ? "DropdownQuestion" : undefined;
  if (entry === "part-contact") return { type: "Stack", question_id: "contact", children: [
    { type: "NameFieldsGroup", question_id: "name", props: {} },
    { type: "EmailInputQuestion", question_id: "email", internal_field: "email", props: {} },
    { type: "PhoneInputQuestion", question_id: "phone", internal_field: "phone", props: {} },
  ] };
  if (entry === "part-tick-box") return { type: "TwoButtonYesNo", question_id: "tick", internal_field: "agree",
    props: { dyn: { tick_box: { must_tick: false } } } };
  const key = Object.keys(PART_LOOK_TYPES).find(item => PART_LOOK_TYPES[item] === entry && (!typeHint || item.split("?")[0] === typeHint));
  if (!key) return null;
  const [head, predicates] = key.split("?") as [string, string | undefined];
  const [type, kind] = head.split(":") as [string, string | undefined];
  // What the type map does not say and the kind's own validator asks for.
  const needs = entry === "part-divider" ? { variant: "line" } : entry === "part-iconlist" ? { role: "body" } : entry === "part-car" ? { vehicle_asks: "make" } : {};
  const node: Record<string, unknown> = { type, question_id: "q_m02_look_probe", props: kind ? defaultVisualProps(kind as VisualKind) : needs };
  for (const term of predicates ? predicates.split("&") : []) {
    const [field, value] = term.split("=") as [string, string | undefined];
    const keys = field.split(".");
    let at = node;
    keys.slice(0, -1).forEach(key => { if (typeof at[key] !== "object" || at[key] === null) at[key] = {}; at = at[key] as Record<string, unknown>; });
    at[keys[keys.length - 1]!] = value === undefined ? {} : value === "false" ? false : value === "true" ? true : value;
  }
  return node;
}

function withLook(node: Record<string, unknown>, look: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(node);
  for (const [field, value] of Object.entries(look)) {
    const keys = field.split(".");
    let at = copy;
    keys.slice(0, -1).forEach(key => { if (typeof at[key] !== "object" || at[key] === null) at[key] = {}; at = at[key] as Record<string, unknown>; });
    at[keys[keys.length - 1]!] = structuredClone(value);
  }
  return copy;
}

// The part's own Style paths, from the live editor bindings.
export async function allowedLookPaths(entry: string): Promise<string[]> {
  const [{ CATALOGUE }, { SPEC_FILES }] = await Promise.all([
    import("../../../../admin/leadgen/inspector/catalogue.generated"),
    import("../../../../admin/leadgen/inspector/engine").then(() => import("../../../../admin/leadgen/inspector/spec")),
  ]);
  const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, unknown>;
  const controls: LookControl[] = [];
  const walk = (list: readonly { id: string; t: string; label: string; items?: readonly unknown[] }[]) => list.forEach(control => {
    controls.push({ id: control.id, t: control.t, label: control.label });
    if (control.items) walk(control.items as typeof list);
  });
  walk(CATALOGUE.find(item => item.id === entry)?.controls ?? []);
  return lookPaths(lookUnitsFor(entry, controls, bindings));
}

// Each value of the look passes the section validator on a sample part of the kind: the look may add no error.
export async function lookIssues(entry: string, look: Record<string, unknown>): Promise<DynIssue[]> {
  const issues = validatePartLooks({ [entry]: look });
  // A pop-up / create-account look is checked by its kind's own validator (section-looks.ts) inside validatePartLooks.
  if (issues.length || sectionLookKind(entry)) return issues;
  const allowed = await allowedLookPaths(entry);
  for (const field of Object.keys(look)) {
    if (!allowed.some(path => field === path || field.startsWith(path + "."))) {
      issues.push({ path: `${entry}.${field}`, code: "not_a_look_setting", message: "This setting is not part of this part's look." });
    }
  }
  if (issues.length) return issues;
  const node = sampleNode(entry, look);
  if (!node) return [{ path: entry, code: "unknown_part_kind", message: "This kind of part has no funnel look." }];
  const { validateSectionContent } = await import("../../components/content-schema");
  const seen = new Set(validateSectionContent({ components: [node] }, "button").errors.map(error => error.path + " " + error.code));
  for (const error of validateSectionContent({ components: [withLook(node, look)] }, "button").errors) {
    if (seen.has(error.path + " " + error.code)) continue;
    issues.push({ path: `${entry}.${error.path.replace(/^components\[0\]\.?/, "")}`, code: error.code, message: error.message });
  }
  return issues;
}

const isPartLookRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isPartLooksArea = (v: unknown): v is Looks => isPartLookRecord(v) && Object.values(v).every(look => isPartLookRecord(look) && Object.keys(look).length > 0);

/** What stops a change of the stored looks: each value it adds, changes or takes away must pass the check of today's
 *  press, together with the values that stay (a circle side needs its look). Undo sends the change the other way round,
 *  so a value that could not be put back is not taken away either. A refused old value that stays stops nothing. */
export async function partLooksChangeIssues(was: Looks, next: Looks): Promise<DynIssue[]> {
  const issues: DynIssue[] = [];
  const same = (a: unknown, b: unknown) => a !== undefined && JSON.stringify(a) === JSON.stringify(b);
  for (const [from, to] of [[was, next], [next, was]] as const) {
    for (const [entry, look] of Object.entries(to)) {
      const old = from[entry] ?? {}, fields = Object.keys(look);
      const moves = (field: string) => !same(look[field], old[field]);
      if (!fields.some(moves)) continue;
      // lookIssues stops at a path it does not know: an old one that stays would hide what is wrong with the new values.
      const allowed = sectionLookKind(entry) ? null : await allowedLookPaths(entry);
      const known = (field: string) => !allowed || allowed.some(path => field === path || field.startsWith(path + "."));
      const pick = (from: Record<string, unknown>, keep: (field: string) => boolean) =>
        Object.fromEntries(fields.filter(field => field in from && keep(field)).map(field => [field, from[field]]));
      const before = pick(old, known);
      const already = new Set((Object.keys(before).length ? await lookIssues(entry, before) : []).map(i => `${i.path} ${i.code}`));
      const now = withLook({}, look), then = withLook({}, old);
      issues.push(...(await lookIssues(entry, pick(look, field => moves(field) || known(field)))).filter(({ path, code }) => {
        const keys = path.slice(entry.length + 1).split(".");
        const at = (node: unknown) => keys.reduce<unknown>((v, key) => isPartLookRecord(v) ? v[key] : undefined, node);
        // A group holds several settings: only one that moves, or that a moved one makes wrong, counts.
        return !same(at(now), at(then)) || !already.has(`${path} ${code}`);
      }));
    }
  }
  return issues;
}

const CHANGED_MEANWHILE = "The funnel look changed in the meantime. Reload the page.";

async function scopedLooks(db: D1Database, quote: string, funnel: string) {
  const row = await quoteRow(db, quote);
  if (!row) return null;
  const target = await db.prepare("SELECT * FROM leadgen_funnels WHERE quote_id = ? AND public_id = ?")
    .bind(row.quote_id, funnel).first<LeadgenFunnelRow>();
  if (!target) return null;
  const theme = target.theme_json == null ? {} : parseJsonColumn(target.theme_json);
  if (!isPartLookRecord(theme)) return null;
  const own = theme.part_looks ?? {};
  if (!isPartLooksArea(own) || validatePartLooks(own).length) return null;
  const base = funnelOf(row);
  return { target, theme, own, base, view: { ...base, name: target.funnel_name || funnel,
    funnel, revision: await recordTag(own), looks: mergedLooks(base.looks, own) ?? {}, own } };
}

export const partLooksGetRoute: DynAdminRoute = {
  lane: "r6-m02", method: "GET", path,
  async handler(c: AdminContext) {
    const quote = c.req.query("quote"), section = c.req.query("section");
    const funnel = c.req.query("funnel");
    if (funnel !== undefined) {
      const scoped = await scopedLooks(c.env.DB, quote ?? "", funnel);
      return scoped ? c.json({ funnels: [scoped.view] }) : c.json({ error: "Funnel not found" }, 404);
    }
    if (section !== undefined) {
      const funnels = await funnelsUsingSection(c.env.DB, section);
      if (!funnels) return c.json({ error: "Section not found" }, 404);
      const own = quote === undefined ? [] : funnels.filter(f => String(f.quote_id) === quote || f.quote_public_id === quote);
      return c.json({ funnels: own.length ? own : funnels });
    }
    if (quote !== undefined) {
      const row = await quoteRow(c.env.DB, quote);
      if (!row) return c.json({ error: "Funnel not found" }, 404);
      return c.json({ funnels: [funnelOf(row)] });
    }
    return c.json({ error: "Name a funnel or a section." }, 400);
  },
};

/** What a save asks to store, or the reply that refuses it. The write itself stays in the PUT handler. */
async function askedLooks(c: AdminContext, row: Parameters<typeof funnelOf>[0], body: Record<string, unknown> | null): Promise<Response | { next: Looks; onlyOverRead: boolean }> {
  // The press that carries looks (W20, REQUESTS line 1803): the whole area as read and as it must stand.
  if (body && ("before" in body || "after" in body)) {
    const { before, after } = body;
    if (!isPartLookRecord(before) || !isPartLooksArea(after)) return c.json({ error: "Check the funnel look." }, 400);
    // What is stored, not what the GET shows: it shows a store it can't read as empty.
    if (JSON.stringify(parseJsonColumn(row.json) ?? {}) !== JSON.stringify(before)) {
      return c.json({ error: CHANGED_MEANWHILE }, 412);
    }
    const issues = await partLooksChangeIssues(before as Looks, after);
    if (issues.length) return c.json({ error: "Check the funnel look.", issues }, 400);
    return { next: after, onlyOverRead: true };
  }
  const entry = body?.entry;
  const look = body?.look;
  if (typeof entry !== "string" || !(M02_ENTRY_SET.has(entry) || sectionLookKind(entry))) {
    return c.json({ error: "Check the funnel look.", issues: [{ path: "entry", code: "unknown_part_kind",
      message: "Pick a kind of part that has a funnel look." }] }, 400);
  }
  if (look === null || typeof look !== "object" || Array.isArray(look) || Object.keys(look).length === 0) {
    return c.json({ error: "Check the funnel look.", issues: [{ path: entry, code: "invalid_part_look",
      message: "This part has no look of its own to use for the whole funnel." }] }, 400);
  }
  const issues = await lookIssues(entry, look as Record<string, unknown>);
  if (issues.length) return c.json({ error: "Check the funnel look.", issues }, 400);
  const stored = funnelOf(row).looks;
  return { next: { ...stored, [entry]: look as Record<string, unknown> }, onlyOverRead: false };
}

export const partLooksPutRoute: DynAdminRoute = {
  lane: "r6-m02", method: "PUT", path,
  publicChange: { quoteId: async c => c.get("r6m02SavedQuoteId") ?? null },
  async handler(c: AdminContext) {
    const quote = c.req.query("quote") ?? "", funnel = c.req.query("funnel");
    const scoped = funnel === undefined ? null : await scopedLooks(c.env.DB, quote, funnel);
    if (funnel !== undefined && !scoped) return c.json({ error: "Funnel not found" }, 404);
    const row = scoped ? { ...scoped.view, json: JSON.stringify(scoped.own) } : await quoteRow(c.env.DB, quote);
    if (!row) return c.json({ error: "Funnel not found" }, 404);
    const body = await readJsonBody(c);
    if (scoped) {
      if (!body || "before" in body || "after" in body || typeof body.entry !== "string" || sectionLookKind(body.entry))
        return c.json({ error: "Check the funnel look." }, 400);
      if (body.revision !== scoped.view.revision || JSON.stringify(scoped.own[body.entry] ?? null) !== JSON.stringify(body.previous))
        return c.json({ error: CHANGED_MEANWHILE }, 412);
    }
    // Only a scoped, revision-checked press can clear this funnel's own default.
    const reset = scoped && body?.look === null && typeof body.entry === "string" && M02_ENTRY_SET.has(body.entry) ? body.entry : null;
    const asked = scoped && reset
      ? { next: { ...scoped.own }, onlyOverRead: false }
      : await askedLooks(c, row, body);
    if (asked instanceof Response) return asked;
    const { next, onlyOverRead } = asked;
    if (reset) delete next[reset];
    const { engineSwitchRefusal } = await import("../../look/engine-guard");
    if (scoped) {
      const { target, theme, base } = scoped;
      const looks = mergedLooks(base.looks, next) ?? (reset && !Object.keys(next).length ? {} : undefined);
      if (!looks || validatePartLooks(next).length || validatePartLooks(looks).length)
        return c.json({ error: "Check the funnel look." }, 400);
      if (row.json !== JSON.stringify(next)) {
        const theme_json = JSON.stringify({ ...theme, part_looks: Object.keys(next).length ? next : undefined });
        const refused = await engineSwitchRefusal(c.env, { funnels: [{ ...target, theme_json }] });
        if (refused) return c.json(refused, 409);
        const written = await c.env.DB.prepare(`UPDATE leadgen_funnels SET theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch())
          WHERE id = ? AND theme_json IS ?`).bind(theme_json, target.id, target.theme_json).run();
        if (!written.meta.changes) return c.json({ error: CHANGED_MEANWHILE }, 412);
        const { frameChange, frameVersion, refreshFunnelFrame } = await import("../../../../admin/leadgen/frame-handlers");
        c.header("X-Frame-Change", JSON.stringify(frameChange(target, frameVersion(target.frame_config_json, theme_json))));
        await refreshFunnelFrame(c, target);
      }
      return c.json({ funnels: [{ ...scoped.view, revision: await recordTag(next), own: next, looks }] });
    }
    const json = JSON.stringify(next);
    if (row.json === json) return c.json({ funnels: [funnelOf(row)] });
    const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: row.quote_id, area: PART_LOOKS_AREA, json }] });
    if (refused) return c.json(refused, 409);
    // onlyOverRead: a save that landed after the read stays, so the write itself asks for the text that was read.
    const written = onlyOverRead && row.json !== null
      ? await c.env.DB.prepare(`UPDATE leadgen_dyn_quote_settings SET json = ?, updated_at = datetime('now')
          WHERE quote_id = ? AND area = ? AND json = ?`).bind(json, row.quote_id, PART_LOOKS_AREA, row.json).run()
      : await c.env.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
          VALUES (?, ?, ?, datetime('now'))
          ON CONFLICT(quote_id, area) DO ${onlyOverRead ? "NOTHING" : "UPDATE SET json = excluded.json, updated_at = excluded.updated_at"}`)
        .bind(row.quote_id, PART_LOOKS_AREA, json).run();
    if (onlyOverRead && !written.meta.changes) return c.json({ error: CHANGED_MEANWHILE }, 412);
    c.set("r6m02SavedQuoteId", row.quote_id);
    return c.json({ funnels: [{ ...funnelOf(row), looks: next }] });
  },
};
