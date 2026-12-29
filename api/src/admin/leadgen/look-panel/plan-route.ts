// POST /api/admin/leadgen/looks/plan — the look panel's one server call (S2 lead decision on 3.6b, Option A).
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// Body { scope: "theme" | "funnel" | "part", targetId, part?, funnelId?, role?, changes?, customStyling? }. The route WRITES NOTHING: it
// reads the stored record itself — the saved theme from KV (scope "theme"); the funnel's stored theme_json (looks
// included) and frame_config_json with its saved theme (scope "funnel", D9/B3: the funnel's own looks beside theme_id);
// or (scope "part", CR-S6-11) the section (targetId) and its part `part: { partType, partIndex }` (the partIndex-th
// node of that type, document order), with the funnel it is edited in (funnelId; absent = the one funnel placing the
// section) — and answers { scope, targetId, engine, part?, funnelId?, role?, model?, values?, grey?, sources?, notes?, requests? }.
// engine = the funnel's page engine (null for a saved theme or a section no funnel places); with `role`: the panel model,
// values = effectiveLook at that scope (part: the part's own keys and old fields only), grey (part only) = what the part
// draws without its own values (funnel's own > saved theme), sources = lookSources over every level; with `changes`:
// requests from saveLooks and any refused settings. notes = a sentence per value the funnel's Cards settings supply.
// The browser sends them in order (a part save carries the revision
// as If-Match). An older-engine funnel's looks are not edited: changes there are refused (409).
// Bad input → 400 with the issue; an unknown saved theme, funnel, section or part → 404.
import { withFunnelOwnValues } from "../../../public/leadgen/designs/theme";
import { getThemeRecord } from "../../../public/leadgen/designs/theme-store";
import { readEngineMarker } from "../../../public/leadgen/look/engine";
import { affectedFunnels } from "../../../public/leadgen/look/engine-guard";
import {
  CUSTOM_STYLING, CUSTOM_STYLING_MAX, LOOK_ROLES, effectiveLook, lookSources,
  type LookChanges, type LookScope, type Looks, type StoredLooks,
} from "../../../public/leadgen/look/index";
import { lookEntryOf } from "../../../public/leadgen/dynamic/r6-m02/looks";
import { MAP_ROWS, rowsFor, type MapRow } from "../../../public/leadgen/look/map/index";
import { cardsBehind, funnelReadRows } from "../../../public/leadgen/look/precedence";
import { rowDestinations } from "../../../public/leadgen/look/binding-fields";
import { rowFor, sameSize, sizeAbove, STORY_TEXT_SIZE } from "../../../public/leadgen/look/project";
import { PART_ENTRIES, saveLooks } from "../../../public/leadgen/look/save";
import { locatePart } from "../looks-copy/save-plan";
import { keptPresets, partReadBack } from "../../../public/leadgen/look/write-through";
import type { LeadgenFunnelRow } from "../db-types";
import { frameVersion, prepareFunnelTheme } from "../frame-handlers";
import { frameThemeTag, LOOK_VERSION } from "../record-etag";
import { parseJsonColumn, readJsonBody, type AdminContext } from "../offers-handlers";
import { resolveFunnelRow } from "../quotes-handlers";
import { sectionRevision } from "../section-revision";
import { draftAsStored, funnelRunsDynEngine, resolveSectionRow, sectionOnNewerEngine, sectionRowToApi } from "../sections-handlers";
import { SHADOW_STEPS, lookPanelRole, shadowChanges, type ShadowLevels } from "./model";

type Obj = Record<string, unknown>;
// dynamic/l2/answer-cards.ts leaves an answer's height outside these limits out: its box is empty, the number stays stored.
const ANSWER_HEIGHT_LIMITS: Record<string, readonly [number, number]> = {
  "props.dyn.choice_look.card_height": [8, 640], "props.dyn.choice_look.min_height": [24, 320],
};
// An older number outside its limits here switches off the whole group on the page, so its box names the stored number.
const FIELD_NUMBER = /^props\.dyn\.field_appearance\./;
type Engine = "dyn" | "classic";
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const words = (s: string) => s.replace(/[._]/g, " ");
const looksOf = (record: unknown): Looks | undefined => isObj(record) && isObj(record["looks"]) ? record["looks"] as Looks : undefined;
const TARGET: Readonly<Record<LookScope, string>> = { theme: "saved theme", funnel: "funnel", part: "section" };

/** Plain-English refusal of an edit on an older-engine funnel (the panel shows the same words, panel.ts). */
export const OLDER_ENGINE_REFUSAL = "This funnel runs on the older page engine, which does not draw looks, so its looks can't be changed here.";
/** Beside a Column value that a Cards setting of the funnel supplies: what Reset does, said before the press. */
export const CARDS_NOTE = "From this funnel's Cards setting. Reset removes it there too.";
/** Part scope: no funnel uses the section, so the section save writes no part look (sectionOnNewerEngine). */
export const NO_FUNNEL_REFUSAL = "No funnel uses this section yet, so the looks of its parts can't be changed here.";

/** A funnel's stored looks as the funnel scope reads them; null when the funnel is not found. */
async function readFunnel(c: AdminContext, idParam: string): Promise<{ row: LeadgenFunnelRow; id: string; engine: Engine; current: Obj; src: StoredLooks; below: StoredLooks } | null> {
  const funnel = await resolveFunnelRow(c.env.DB, idParam);
  if (funnel === null) return null;
  const id = funnel.public_id;
  const dyn = await funnelRunsDynEngine(c.env.DB, c.env.CACHE, id);
  if (dyn === null) return null;
  const storedTheme = parseJsonColumn(funnel.theme_json ?? null);
  const theme: Obj = isObj(storedTheme) ? storedTheme : {};
  const storedFrame = parseJsonColumn(funnel.frame_config_json ?? null);
  const frame: Obj = isObj(storedFrame) ? storedFrame : {};
  const savedId = typeof theme["theme_id"] === "string" ? theme["theme_id"] : null;
  // D9/B3: the saved theme with the funnel's own values beside theme_id on top (what this funnel draws).
  const saved = withFunnelOwnValues(savedId === null ? null : await getThemeRecord(c.env.CACHE, savedId), theme);
  return {
    row: funnel, id, engine: dyn ? "dyn" : "classic", current: { theme, frame },
    src: {
      funnelTheme: looksOf(theme), savedTheme: looksOf(saved),
      old: { funnel: { theme, frame }, ...(saved && { theme: { theme: saved } }) }, rows: funnelReadRows(saved?.looks, MAP_ROWS, looksOf(theme), theme),
    },
    below: { savedTheme: looksOf(saved), ...(saved && { old: { theme: { theme: saved } } }), rows: MAP_ROWS },
  };
}

export const UNSAVED_PART = "This part is new, or has moved, since the last save. Press Save at the top of the page, then it can look different here.";

export async function lookPlanHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const bad = (field: string, message: string) => c.json({ error: message, fields: { [field]: message } }, 400);
  const { scope, targetId, role, changes, part, funnelId, customStyling, draft } = body;
  /** Shadow settings the panel takes back to what is stored: their null never clears the Cards setting behind them. */
  const takenBack: unknown[] = Array.isArray(body["takenBack"]) ? body["takenBack"] : [];
  if (scope !== "theme" && scope !== "funnel" && scope !== "part") {
    return bad("scope", 'scope must be "theme" (a saved theme), "funnel" (a funnel\'s own looks) or "part" (one part of a section).');
  }
  if (typeof targetId !== "string" || targetId.trim() === "") {
    return bad("targetId", `Say which ${TARGET[scope]} to read (targetId).`);
  }
  let partType = "", partIndex = 0;
  if (scope === "part") {
    if (!isObj(part) || typeof part["partType"] !== "string" || part["partType"].trim() === ""
      || !Number.isInteger(part["partIndex"]) || (part["partIndex"] as number) < 0) {
      return bad("part", "Say which part of the section to read (part: its type, partType, and its number among the parts of that type, partIndex, counted from 0).");
    }
    partType = part["partType"];
    partIndex = part["partIndex"] as number;
    if (funnelId !== undefined && (typeof funnelId !== "string" || funnelId.trim() === "")) {
      return bad("funnelId", "funnelId must name the funnel the section is edited in.");
    }
  }
  // "Different here" in the open editor: the section as it stands there, not as it was last saved (S0 row 3995).
  if (draft !== undefined && (scope !== "part" || !isObj(draft) || !Array.isArray(draft["components"]))) {
    return bad("draft", "draft must be the open section's content, with its list of components.");
  }
  if (role !== undefined && (typeof role !== "string" || !LOOK_ROLES.includes(role))) {
    return bad("role", `"${String(role)}" is not a page element that has a look.`);
  }
  // CR-S9-16: the custom styling text of a theme or a funnel, saved on its own (no role, no changes).
  if (customStyling !== undefined) {
    if (scope === "part") return bad("customStyling", "Custom styling is kept on a theme or a funnel, not on a part.");
    if (changes !== undefined) return bad("customStyling", "Save custom styling on its own, without look changes.");
    if (customStyling !== null && (typeof customStyling !== "string" || customStyling.length > CUSTOM_STYLING_MAX)) {
      return bad("customStyling", `customStyling must be text of at most ${CUSTOM_STYLING_MAX} characters, or null to remove it.`);
    }
  }
  if (changes !== undefined) {
    if (typeof role !== "string") return bad("role", "Say which page element the changes are for (role).");
    if (!isObj(changes) || Object.keys(changes).length === 0) {
      return bad("changes", "changes must name at least one look setting, each with a value or null.");
    }
  }

  // The stored records of the scope, read here (never from the browser).
  let engine: Engine | null = null;
  let current: unknown;
  let opened: LeadgenFunnelRow | undefined;
  let src: StoredLooks;
  /** Part scope: the part's own level alone (values) and every level but the part's (grey). */
  let own: StoredLooks | undefined, grey: StoredLooks | undefined;
  /** Part scope: the chips and drawings of this part alone. */
  let partRows: readonly MapRow[] = MAP_ROWS;
  /** Every row, each on the element this part draws. */
  let rows: readonly MapRow[] = MAP_ROWS;
  /** Funnel scope: the Cards settings behind the shown values. */
  let behind: ReturnType<typeof cardsBehind> = {};
  let id = targetId.trim();
  /** Funnel scope: the funnel's own level, and the levels under it. */
  let levels: { own: StoredLooks; below: StoredLooks } | undefined;
  const reply: Obj = {};
  if (scope === "theme") {
    const record = await getThemeRecord(c.env.CACHE, id);
    if (record === null) return c.json({ error: "Not Found" }, 404);
    current = record;
    src = { savedTheme: looksOf(record), old: { theme: { theme: record } }, rows: MAP_ROWS };
  } else if (scope === "funnel") {
    const funnel = await readFunnel(c, id);
    if (funnel === null) return c.json({ error: "Not Found" }, 404);
    ({ id, engine, current, src, row: opened } = funnel);
    levels = {
      own: { funnelTheme: src.funnelTheme, old: { funnel: src.old?.funnel }, rows: MAP_ROWS },
      below: funnel.below,
    };
    if (typeof role === "string") behind = cardsBehind(role, src);
  } else {
    const row = await resolveSectionRow(c.env.DB, id);
    if (row === null) return c.json({ error: "There is no section with this id (targetId)." }, 404);
    id = row.public_id;
    const section = sectionRowToApi(row);
    if (draft !== undefined) {
      // A value typed halfway on another part can't be filed yet (the canvas has the same way round it): the draft as it stands.
      section["content_json"] = await draftAsStored(c, row, draft as Obj).catch(() => draft);
    }
    const at = locatePart(section, partType, partIndex);
    // The editor counts the parts it shows. One that is not saved yet, or stands elsewhere since the last save, is another
    // part here, or none: say what to do before its values or its save reach the wrong part.
    const shown = (part as { questionId?: unknown }).questionId, saved = at?.node.question_id;
    if (typeof shown === "string" && (!at || (typeof saved === "string" && saved !== shown))) {
      return c.json({ error: UNSAVED_PART }, 409);
    }
    if (!at) {
      return c.json({ error: `This section has no "${partType}" part number ${partIndex} (parts of one type are counted from 0, in page order).` }, 404);
    }
    // The funnel the part is edited in: the one named (it must use the section), else the one funnel that places it.
    const placing = await affectedFunnels(c.env.DB, { sections: [row] });
    let funnelRef = typeof funnelId === "string" ? funnelId.trim() : null;
    if (funnelRef === null) {
      if (placing.length > 1) return bad("funnelId", "This section is used by more than one funnel: say which funnel it is edited in (funnelId).");
      if (placing.length === 1) funnelRef = String(placing[0]);
    }
    const funnel = funnelRef === null ? null : await readFunnel(c, funnelRef);
    if (funnelRef !== null && funnel === null) {
      return c.json({ error: funnelId === undefined ? "The funnel that uses this section could not be read." : "Not Found" }, 404);
    }
    if (funnel !== null && !placing.includes(funnel.row.id)) {
      return bad("funnelId", "This funnel does not use this section: name a funnel the section is placed in (funnelId).");
    }
    // The section save writes a part's look only when at least one funnel uses the section and every one of them runs
    // the newer engine (sectionOnNewerEngine): changes are refused by that same rule, never by one funnel's engine.
    if (changes !== undefined) {
      if (placing.length === 0) return c.json({ error: NO_FUNNEL_REFUSAL }, 409);
      if (!(await sectionOnNewerEngine(c, row))) return c.json({ error: OLDER_ENGINE_REFUSAL }, 409);
    }
    engine = funnel?.engine ?? null;
    grey = funnel?.src ?? { rows: MAP_ROWS };
    const partOld = { node: at.node, section };
    const entry = lookEntryOf(PART_ENTRIES, at.node);
    rows = MAP_ROWS.map(r => rowFor(r, at.node));
    if (entry) partRows = rowsFor(entry).map(r => rowFor(r, at.node));
    const nodeLooks = isObj(at.node.look) ? at.node.look as Looks : undefined;
    own = { node: nodeLooks, old: { part: partOld }, rows: MAP_ROWS };
    src = { ...grey, node: nodeLooks, old: { ...grey.old, part: partOld } };
    // draw-api §4: a part save sends the section revision it opened (the GET's ETag) as If-Match.
    current = { section: { ...section, revision: await sectionRevision(section) }, node: at.node, nodePath: at.nodePath };
    // Only the Studio draft needs ownership information. Use the same resolved
    // rows as the plan, including the Text kind and desktop destinations.
    if (draft && entry && role && changes === undefined) {
      // Legacy motion alone can activate the dynamic renderer. That does
      // not migrate an unmarked funnel's original timing fields to looks.
      if (funnel && !readEngineMarker(funnel.row.theme_json) && !Object.keys(nodeLooks ?? {}).length) {
        reply["legacyTiming"] = true;
      }
      // A different role still owns its mapped originals. Keep that
      // ownership when switching the picker, including companion keys.
      reply["otherControls"] = partRows.flatMap(r => {
        if (r.entry !== entry || r.kind !== "look" || r.role === role) return [];
        const targets = rowDestinations(r);
        return targets.length && targets.every(t => t.role === r.role)
          ? [{ id: r.control, role: r.role, keys: targets.map(t => t.key) }] : [];
      });
      reply["controls"] = partRows.flatMap(r => {
        if (r.entry !== entry) return [];
        const targets = r.kind === "look" ? rowDestinations(r)
          : (r.draws ?? []).map(key => ({ role: r.role, key }));
        if (!targets.length || targets.some(t => t.role !== role)) return [];
        const keys = [...new Set(targets.map(t => t.key))];
        const choices = r.kind === "look" && r.look_kind !== "preset" && keys.length === 1
          ? r.binding.valueMap.map(v => ({ label: v.option, value: r.options[String(v.stored)]?.[keys[0]!] ?? v.stored })) : [];
        return [{ id: r.control, keys, choices, preset: r.look_kind === "preset",
          compound: r.kind !== "look" || r.binding.kind !== "scalar" }];
      });
    }
    Object.assign(reply, { part: { partType, partIndex }, funnelId: funnel?.id ?? null });
  }

  Object.assign(reply, { scope, targetId: id, engine });
  let shadow: ShadowLevels | undefined;
  if (typeof role === "string") {
    if (levels) {
      // What the Cards shadow gives, also where the funnel's own numbers cover it now.
      const without = { ...src, funnelTheme: undefined }, values = effectiveLook(role, without);
      const cards = Object.keys(cardsBehind(role, without)).filter(key => key.startsWith("box.shadow.")).map(key => [key, values[key]!] as const);
      shadow = { own: effectiveLook(role, levels.own), below: effectiveLook(role, levels.below), steps: SHADOW_STEPS,
        ...(cards.length && { cards: Object.fromEntries(cards) }) };
    }
    Object.assign(reply, {
      role, model: { ...lookPanelRole(role, partRows, scope), ...(shadow && { levels: shadow }) }, values: effectiveLook(role, own ?? src),
      ...(grey && { grey: effectiveLook(role, grey) }), sources: lookSources(role, src),
      ...(Object.keys(behind).length && { notes: Object.fromEntries(Object.keys(behind).map(key => [key, CARDS_NOTE])) }),
    });
  }
  // T320.2: an older exact size without a look value is still the number drawn: its box shows it.
  if (scope === "part" && typeof role === "string" && isObj(reply["values"])) for (const r of partRows) {
    const group = r.kind === "look" && FIELD_NUMBER.test(r.binding?.path ?? "");
    const key = r.draws?.[0] ?? (group ? r.look[0] : undefined), old = (r.binding?.path ?? "").split(".").reduce<unknown>((v, k) => isObj(v) ? v[k] : undefined, isObj(current) ? current["node"] : undefined);
    if (!key || r.role !== role || r.binding.valueMap?.length || typeof old !== "number" || reply["values"][key] != null || !(group || partRows.some(name => sameSize(name, r)))) continue;
    const [min, max] = ANSWER_HEIGHT_LIMITS[r.binding.path ?? ""] ?? [-Infinity, Infinity];
    if (old < min || old > max) continue;
    reply["values"][key] = key === "size.height" ? old + "px" : old;
  }
  // T320.2: the number typed on an answer's card is stored as its words' own: the card's box shows it.
  if (scope === "part" && typeof role === "string" && isObj(reply["values"]) && isObj(reply["sources"])) for (const exact of partRows) {
    const above = sizeAbove(exact);
    if (above?.role !== role || !partRows.some(name => sameSize(name, exact))) continue;
    const words = effectiveLook(exact.role, own ?? src), from = lookSources(exact.role, src);
    for (const key of [above.key, above.key + "@desktop"]) {
      const source = from[key];
      if (words[key] == null || !source || (source.level ?? source.from) !== "part") continue;
      reply["values"][key] = words[key];
      reply["sources"][key] = source;
    }
  }
  // T320.2: an older Story's number without its mark isn't drawn (look/project.ts STORY_TEXT_SIZE): the box is empty, the number stays stored.
  if (scope === "part" && partType === "Story" && role === STORY_TEXT_SIZE.role && isObj(current) && isObj(current["node"])) {
    const node = current["node"], props = isObj(node["props"]) ? node["props"] : {};
    if (props["text_size_drawn"] !== true) for (const key of STORY_TEXT_SIZE.keys) for (const shown of [reply["values"], reply["sources"]]) {
      if (isObj(shown)) delete shown[key];
    }
  }
  if (changes !== undefined) {
    if (engine === "classic") return c.json({ error: OLDER_ENGINE_REFUSAL }, 409);
    try {
      const { requests, refused } = saveLooks([{
        scope, targetId: id, role: role as string, changes: shadow ? shadowChanges(changes as LookChanges, shadow, takenBack as string[]) : changes as LookChanges,
        ...(scope === "part" && { part: { partType, partIndex } }),
      }], { scope, current, rows, dryRun: true, below: levels?.below ?? grey ?? {}, behind: Object.fromEntries(Object.entries(behind).filter(([key]) => !takenBack.includes(key))) });
      if (!requests.length && refused.length) {
        const fields = Object.fromEntries(refused.map(({ key, reason }) => [`changes.${key}`, reason]));
        return c.json({ error: refused[0]!.reason, fields, refused }, 400);
      }
      // The panel sends the two requests in order. Keep the opened frame bytes
      // and advance only the theme that our first, conditional PUT will store.
      const [theme, frame] = requests;
      if (opened && theme && frame && isObj(theme.body)) {
        const prepared = await prepareFunnelTheme(c, opened, theme.body);
        if (prepared instanceof Response) return prepared;
        const version = frameVersion(opened.frame_config_json, opened.theme_json);
        theme.headers = { ...LOOK_VERSION, "If-Match": frameThemeTag(version)! };
        frame.headers = { ...LOOK_VERSION, "If-Match": frameVersion(opened.frame_config_json, prepared.serialized) };
      }
      if (scope === "part" && partType === "Story" && role === "picture") {
        // The number is drawn only with this mark, so a Story that stored one before keeps its drawing.
        const sizes = Object.entries(changes as LookChanges).filter(([key]) => key.split("@")[0] === "text.size" && !refused.some(r => r.key === key));
        const node = locatePart(requests[0]?.body as Obj | undefined, partType, partIndex)?.node as Obj | undefined;
        if (sizes.length && node && isObj(node["props"])) {
          const own = isObj(node["look"]) ? node["look"]["picture"] : undefined, look = isObj(own) ? own : {};
          if (sizes.some(([, value]) => value !== null)) {
            node["props"]["text_size_drawn"] = true;
            // The number takes the place of the name (look/project.ts STORY_TEXT_SIZE).
            const [, , group, name] = STORY_TEXT_SIZE.path.split(".") as [string, string, string, string], dyn = node["props"]["dyn"];
            if (isObj(dyn) && isObj(dyn[group])) {
              delete dyn[group][name];
              if (!Object.keys(dyn[group]).length) delete dyn[group];
              if (!Object.keys(dyn).length) delete node["props"]["dyn"];
            }
          }
          else if (!Object.keys(look).some(key => key.split("@")[0] === "text.size")) delete node["props"]["text_size_drawn"];
        }
      }
      reply["requests"] = requests;
      if (refused.length) reply["refused"] = refused;
      // The part with the changes in it, as the editor is shown a part. The editor puts it into its draft and saves it itself.
      const changed = draft === undefined ? undefined : (requests[0]?.body as Obj | undefined)?.["content_json"];
      if (changed) {
        const node = locatePart({ content_json: partReadBack(changed) }, partType, partIndex)?.node;
        const kept = keptPresets(locatePart({ content_json: changed }, partType, partIndex)?.node);
        reply["node"] = node && kept ? { ...node, kept_presets: kept } : node;
      }
    } catch (error) {
      return c.json({ error: (error as Error).message }, 400);
    }
  }
  if (scope !== "part" && (role === undefined || customStyling !== undefined)) {
    // CR-S9-16: the stored text, last in the reply, on a read without a role (the custom styling box's load) or a
    // custom styling save; a reply that names a role is byte-identical to before. A theme's looks, or the funnel's OWN
    // theme_json looks (the record the save writes), never the saved theme's under it.
    const stored = looksOf(scope === "theme" ? current : (current as Obj)["theme"])?.[CUSTOM_STYLING];
    if (customStyling !== undefined) {
      if (engine === "classic") return c.json({ error: OLDER_ENGINE_REFUSAL }, 409);
      try {
        reply["requests"] = saveLooks([{ scope, targetId: id, customStyling: customStyling as string | null }],
          { scope, current, dryRun: true }).requests;
      } catch (error) {
        return c.json({ error: (error as Error).message }, 400);
      }
    }
    reply["customStyling"] = typeof stored === "string" ? stored : null;
  }
  return c.json(reply);
}
