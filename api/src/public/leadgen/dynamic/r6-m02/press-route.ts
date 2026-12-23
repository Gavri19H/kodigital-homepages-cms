// What a press of "Use for whole funnel" saves for the kinds in look/funnel-look-roles.json (PLAN-P05 W20).
//   POST /api/admin/leadgen/dyn/r6-m02/funnel-look { funnel, section, entry, question_id, look, unsaved, save }
//     -> { today: true }          no listed kind on this part, or nothing of it to carry: the box sends today's save
//     -> { changes, clearOld? }   what the press will save; the box asks first, then sends the same with save: true
// Writes nothing yet: saveLooks takes clearOld with P01's S1-29, and save: true runs it here. The part is
// read as it is stored, so with unsaved edits a listed kind is refused (REQUESTS, S0:
// "Save the section first, then use its look."); a part that is only in the editor is an unsaved edit too.
import { declareElements } from "../../look/roles";
import type { DynAdminRoute } from "../registry";
import type { AdminContext } from "../../../../admin/leadgen/offers-handlers";
import { parseJsonColumn, readJsonBody } from "../../../../admin/leadgen/offers-handlers";
import FUNNEL_LOOK_ROLES from "../../look/funnel-look-roles.json";
import { MAP_ROWS } from "../../look/map/index";
import type { Looks, RoleId } from "../../look/shape";
import type { PartLooks } from "./funnel-look";
import { funnelLookSave } from "./press";
import { funnelsUsingSection, partLooksChangeIssues, quoteRow } from "./routes";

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

    // Every quote that shows this screen: on a page, on its shared page, in a pop-up rule.
    const using = new Set((await funnelsUsingSection(c.env.DB, section.public_id) ?? []).map(q => q.quote_id));
    if (!using.has(funnel.quote_id)) return c.json({ error: "This funnel does not use this section." }, 400);
    const { results: others } = await c.env.DB.prepare(`SELECT quote_id, theme_json FROM leadgen_funnels
      WHERE id <> ? AND quote_id IN (SELECT value FROM json_each(?))`)
      .bind(funnel.id, JSON.stringify([...using])).all<{ quote_id: number; theme_json: string | null }>();
    const quote = await quoteRow(c.env.DB, String(funnel.quote_id));
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
    const save = funnelLookSave({
      funnel: funnel.public_id, section: section.public_id, part: { partType: part.partType, partIndex: part.partIndex }, node: part.node, look,
      kinds, rows: MAP_ROWS, quoteId: funnel.quote_id, before: (parseJsonColumn(quote.json) ?? {}) as PartLooks,
      others: others.filter(f => f.quote_id === funnel.quote_id).map(f => ownFunnelLooks(f.theme_json)),
      // ponytail: a quote's funnel counts even if only a sister funnel shows the screen; the part then keeps its value.
      sharing: others.map(f => ownFunnelLooks(f.theme_json)),
    });
    if (!save) return c.json({ today: true });
    const notYet = (status: 409 | 501) => c.json({ error: "This look can't be used for the whole funnel yet." }, status);
    if (save === "lost") return notYet(409);
    if (!(await sectionOnNewerEngine(c, section))) return c.json({ error: "This funnel runs on the older page engine, so its looks can't be changed here." }, 409);
    // The old store is the last write of the press: what it would refuse is refused here, before the first one.
    const issues = save.clearOld ? await partLooksChangeIssues(save.clearOld.before, save.clearOld.after) : [];
    if (issues.length) return c.json({ error: "Check the funnel look.", issues }, 400);
    return body?.["save"] === true ? notYet(501) : c.json(save);
  },
};
