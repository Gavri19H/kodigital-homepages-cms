// The press of "Use for whole funnel" on a pop-up that has a Panel colour. The colour belongs to the pop-up's rule, so it has no
// place in part_looks: it becomes the funnel's own look for Pop-up, with readable text on it, and the rest goes to part_looks as
// before. Both or neither is stored (look/save.ts saveLooks with clearOld puts the first back when the second is refused or lost).
//   POST /api/admin/leadgen/dyn/r6-m02/popup-press?quote=<id|public id> { look: { "dyn.popup_part.<field>": value }, colour }
//     -> { funnels: [...] }   as PUT part-looks answers
//        colour null takes the funnels' colour back and touches nothing else; { none: true } when there is none
//     -> { error }            nothing is stored, or the words say that a part of it may be
import type { DynAdminRoute } from "../registry";
import type { AdminContext } from "../../../../admin/leadgen/offers-handlers";
import { parseJsonColumn, readJsonBody } from "../../../../admin/leadgen/offers-handlers";
import { isFunnelColour } from "../../designs/colour";
import { saveLooks } from "../../look/save";
import { popupColourLook, type PartLooks } from "./funnel-look";
import { projectPartLooks } from "./looks";
import { lookIssues, quoteRow } from "./routes";

const ENTRY = "part-popup";

export const popupPressRoute: DynAdminRoute = {
  lane: "r6-m02", method: "POST", path: "r6-m02/popup-press",
  async handler(c: AdminContext) {
    const quote = await quoteRow(c.env.DB, c.req.query("quote") ?? "");
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
    const body = await readJsonBody(c), look = body?.["look"], colour = body?.["colour"];
    if (look === null || typeof look !== "object" || Array.isArray(look) || (colour === null ? Object.keys(look).length > 0 : !isFunnelColour(colour))) return c.json({ error: "Check the funnel look." }, 400);
    const rest = look as Record<string, unknown>, more = Object.keys(rest).length > 0;
    const issues = more ? await lookIssues(ENTRY, rest) : [];
    if (issues.length) return c.json({ error: "Check the funnel look.", issues }, 400);
    const before = (parseJsonColumn(quote.json) ?? {}) as PartLooks, after = more ? { ...before, [ENTRY]: rest } : before;
    // A pop-up rule belongs to the quote and so to each of its funnels, as part_looks does.
    const funnels = (await c.env.DB.prepare("SELECT public_id, theme_json FROM leadgen_funnels WHERE quote_id = ? ORDER BY id").bind(quote.quote_id).all<{ public_id: string; theme_json: string | null }>()).results;
    if (!funnels.length) return c.json({ error: "Funnel not found" }, 404);
    const { default: leadgenApi } = await import("../../../../admin/leadgen/router");
    const { adminExecutionCtx } = await import("../../../../admin/workflow-api");
    const changes = funnels.map(funnel => ({ scope: "funnel" as const, targetId: funnel.public_id, role: "popup" as const,
      changes: popupColourLook(colour as string | null, (parseJsonColumn(funnel.theme_json) as { looks?: { popup?: Record<string, unknown> } } | null)?.looks?.popup) }))
      .filter(change => Object.keys(change.changes).length > 0);
    // Older than the looks: a Panel colour in a funnel's own theme is no part of its look and stays.
    const panel = colour === null && funnels.some(funnel => !!(parseJsonColumn(funnel.theme_json) as { dyn?: { popups?: { panel_colour?: unknown } } } | null)?.dyn?.popups?.panel_colour);
    if (!changes.length) return c.json({ none: true, ...(panel && { panel }) });
    const done = await saveLooks(changes, {
      scope: "funnel", admin: "", clearOld: { quoteId: quote.quote_id, before, after },
      fetch: async (url, init) => leadgenApi.request(url, init, c.env, adminExecutionCtx(c)),
    });
    if (done.ok) {
      return c.json({ funnels: [{ quote_id: quote.quote_id, quote_public_id: quote.quote_public_id, name: quote.name, looks: projectPartLooks(after) ?? {} }], ...(panel && { panel }) });
    }
    if (done.written.length) return c.json({ error: "Only a part of this look may be stored. Reload the page and look at your pop-ups before you press again." }, 500);
    if (done.conflict) return c.json({ error: "Someone else changed this funnel. Reload the page and try again." }, done.conflict.status);
    return c.json({ error: done.refused.map(r => r.reason).join(" ") || "Could not save the look. Try again." }, 400);
  },
};
