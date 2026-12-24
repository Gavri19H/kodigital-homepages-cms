// What a press of "Use for whole funnel" saves for the kinds in look/funnel-look-roles.json (PLAN-P05 W20).
//   POST /api/admin/leadgen/dyn/r6-m02/funnel-look { funnel, section, entry, question_id, look, unsaved, save }
//     -> { today: true }          no listed kind on this part, or nothing of it to carry: the box sends today's save
//     -> { changes, clearOld? }   what the press will save; the box asks first, then sends the same with save: true
//     -> { ok: true }             with save: true, when everything is stored; a refusal or a conflict stores nothing
// The part is read as it is stored, so with unsaved edits a listed kind is refused (REQUESTS, S0:
// "Save the section first, then use its look."); a part that is only in the editor is an unsaved edit too.
import { declareElements } from "../../look/roles";
import type { DynAdminRoute } from "../registry";
import type { AdminContext } from "../../../../admin/leadgen/offers-handlers";
import { parseJsonColumn, readJsonBody } from "../../../../admin/leadgen/offers-handlers";
import FUNNEL_LOOK_ROLES from "../../look/funnel-look-roles.json";
import { MAP_ROWS } from "../../look/map/index";
import { effectiveLook } from "../../look/project";
import { PART_ENTRIES, saveLooks } from "../../look/save";
import type { Looks, RoleId } from "../../look/shape";
import type { PartLooks } from "./funnel-look";
import { funnelLookSave } from "./press";
import { lookEntryOf, PART_LOOKS_AREA } from "./looks";
import { partLooksChangeIssues, quoteRow } from "./routes";

type PressObject = Record<string, unknown>;
const isPressObject = (v: unknown): v is PressObject => v !== null && typeof v === "object" && !Array.isArray(v);
const ownFunnelLooks = (themeJson: string | null): Looks | undefined => {
  const theme = parseJsonColumn(themeJson);
  return isPressObject(theme) && isPressObject(theme["looks"]) ? theme["looks"] as Looks : undefined;
};

/** The stored part and its number among the parts of its type, in page order (as looks-copy/save-plan.ts locatePart). */
function pressedPart(components: unknown, questionId: string): { node: PressObject; partType: string; partIndex: number } | undefined {
  const seen: Record<string, number> = {};
  const walk = (list: unknown): ReturnType<typeof pressedPart> => {
    for (const node of Array.isArray(list) ? list : []) {
      if (!isPressObject(node)) continue;
      const partType = String(node["type"]), partIndex = seen[partType] ?? 0;
      seen[partType] = partIndex + 1;
      if (node["question_id"] === questionId) return { node, partType, partIndex };
      const inside = walk(node["children"]);
      if (inside) return inside;
    }
  };
  return walk(components);
}

export const funnelLookRoute: DynAdminRoute = {
  lane: "r6-m02", method: "POST", path: "r6-m02/funnel-look",
  async handler(c: AdminContext) {
    const body = await readJsonBody(c);
    const { funnel: funnelRef, section: sectionRef, entry, question_id: questionId, look, unsaved } = body ?? {};
    if (typeof funnelRef !== "string" || typeof sectionRef !== "string" || typeof entry !== "string" || typeof questionId !== "string" || !questionId || !isPressObject(look)) {
      return c.json({ error: "Check the funnel look." }, 400);
    }
    const kinds = FUNNEL_LOOK_ROLES as RoleId[];
    if (!declareElements(entry).some(el => kinds.includes(el.role))) return c.json({ today: true });
    const saveFirst = () => c.json({ error: "Save the section first, then use its look." }, 409);
    if (unsaved) return saveFirst();
    const { resolveFunnelRow } = await import("../../../../admin/leadgen/quotes-handlers");
    const { resolveSectionRow, sectionOnNewerEngine, sectionRowToApi } = await import("../../../../admin/leadgen/sections-handlers");
    const funnel = await resolveFunnelRow(c.env.DB, funnelRef), section = await resolveSectionRow(c.env.DB, sectionRef);
    if (!funnel || !section) return c.json({ error: funnel ? "Section not found" : "Funnel not found" }, 404);
    const content = sectionRowToApi(section)["content_json"];
    const part = pressedPart(isPressObject(content) ? content["components"] : undefined, questionId);
    if (!part) return saveFirst();
    if (!lookEntryOf(PART_ENTRIES, part.node)) return c.json({ error: "Check the funnel look." }, 400);

    // Which funnels show this section: on their own pages, on their quote's shared page, or in a pop-up rule or screen,
    // which belongs to the quote and so to each of its funnels.
    const { affectedFunnels } = await import("../../look/engine-guard");
    const placed = await affectedFunnels(c.env.DB, { sections: [section] });
    const showing = async (places: readonly number[]) => (await c.env.DB.prepare(`SELECT * FROM (SELECT id, quote_id, theme_json,
        id IN (SELECT value FROM json_each(?1)) OR quote_id IN (
          SELECT quote_id FROM leadgen_dyn_quote_settings WHERE area <> ?2 AND instr(json, ?3) > 0) AS shows
      FROM leadgen_funnels) WHERE quote_id = ?4 OR shows`)
      .bind(JSON.stringify(places), PART_LOOKS_AREA, JSON.stringify(section.public_id), funnel.quote_id)
      .all<{ id: number; quote_id: number; theme_json: string | null; shows: number }>()).results;
    const funnels = await showing(placed);
    if (!funnels.some(f => f.id === funnel.id && f.shows)) return c.json({ error: "This funnel does not use this section." }, 400);
    const others = funnels.filter(f => f.id !== funnel.id);
    const quote = await quoteRow(c.env.DB, String(funnel.quote_id));
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
    const save = funnelLookSave({
      funnel: funnel.public_id, section: section.public_id, part: { partType: part.partType, partIndex: part.partIndex }, node: part.node, look,
      kinds, rows: MAP_ROWS, quoteId: funnel.quote_id, before: (parseJsonColumn(quote.json) ?? {}) as PartLooks,
      others: others.filter(f => f.quote_id === funnel.quote_id).map(f => ownFunnelLooks(f.theme_json)),
      sharing: others.filter(f => f.shows).map(f => ownFunnelLooks(f.theme_json)),
    });
    if (!save) return c.json({ today: true });
    if (save === "lost") return c.json({ error: "This look can't be used for the whole funnel yet." }, 409);
    // Over a shadow step of the saved theme the funnel's numbers count with their mark only (model.ts shadowEdit).
    const { getThemeRecord } = await import("../../designs/theme-store");
    const { SHADOW_STEPS, shadowChanges } = await import("../../../../admin/leadgen/look-panel/model");
    const themeId = (parseJsonColumn(funnel.theme_json) as PressObject | null)?.["theme_id"];
    const savedTheme = typeof themeId === "string" ? (await getThemeRecord(c.env.CACHE, themeId))?.looks : undefined;
    for (const change of save.changes) if (change.scope === "funnel") {
      change.changes = shadowChanges(change.changes, { steps: SHADOW_STEPS, below: effectiveLook(change.role, { savedTheme, rows: [] }),
        own: effectiveLook(change.role, { funnelTheme: ownFunnelLooks(funnel.theme_json), rows: [] }) });
    }
    // A pop-up rule or screen already puts the page on the newer engine (engine-guard.ts affectedFunnels).
    if (placed.length && !(await sectionOnNewerEngine(c, section))) return c.json({ error: "This funnel runs on the older page engine, so its looks can't be changed here." }, 409);
    // The old store is the last write of the press: what it would refuse is refused here, before the first one.
    const issues = save.clearOld ? await partLooksChangeIssues(save.clearOld.before, save.clearOld.after) : [];
    if (issues.length) return c.json({ error: "Check the funnel look.", issues }, 400);
    if (body?.["save"] !== true) return c.json(save);
    // The same routes the editor's own saves use, in-process: they check, keep the versions and clear the cache.
    const { default: leadgenApi } = await import("../../../../admin/leadgen/router");
    const { adminExecutionCtx } = await import("../../../../admin/workflow-api");
    // The plan stands on what was read above; saveLooks reads again and guards only from there on. So its first write
    // waits for a look back: did anybody save in between?
    const planned = JSON.stringify([funnels, section.content_json, quote.json]);
    let checked = false;
    const moved = async () => {
      if (checked) return false;
      checked = true;
      const [now, stored, old] = await Promise.all([affectedFunnels(c.env.DB, { sections: [section] }).then(showing), resolveSectionRow(c.env.DB, sectionRef), quoteRow(c.env.DB, String(funnel.quote_id))]);
      return JSON.stringify([now, stored?.content_json, old?.json]) !== planned;
    };
    const done = await saveLooks(save.changes, {
      // Always given, empty when nothing is left to clear: with it a refused value stops the whole save.
      scope: "funnel", admin: "", clearOld: save.clearOld ?? { quoteId: funnel.quote_id, before: {}, after: {} },
      fetch: async (url, init) => (init?.method ?? "GET") !== "GET" && await moved() ? new Response(null, { status: 412 })
        : leadgenApi.request(url, init, c.env, adminExecutionCtx(c)),
    });
    if (done.ok) return c.json({ ok: true });
    if (done.conflict) return c.json({ error: "Someone else changed this funnel or section. Reload the page and try again." }, done.conflict.status);
    return c.json({ error: done.refused.map(r => r.reason).join(" ") || "Could not save the look. Try again." }, 400);
  },
};
