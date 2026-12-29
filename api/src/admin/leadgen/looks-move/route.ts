// S9 F5 "Move to the new engine" (draw-api v1 CR-S9-1 lane "looks-move", CR-S9-3 marker + compare token). The one
// deliberate engine switch (CONTRACT §6 rule 4 "No silent engine switch"): the compare hands out a token naming what was
// compared; the move writes the funnel's engine marker only when that token still matches the funnel, and writes
// nothing else. Served under /api/admin/leadgen/dyn/ (router.ts).
import type { Context } from "hono";
import type { Env } from "../../../env";
import type { DynAdminRoute } from "../../../public/leadgen/dynamic/registry";
import { writeEngineMarker } from "../../../public/leadgen/look/engine";
import { dedupeSharedFirstPage, loadSharedPages, loadVariantPages, sectionsFromPages } from "../../../public/leadgen/resolver";
import type { LeadgenSectionRow } from "../db-types";
import { sectionRevision } from "../section-revision";
import { compareToken } from "./token";

type Ctx = Context<{ Bindings: Env }>;

// CR-S9-14 (S0): after a move the router purges the funnel's live pages (publicChange; no database write), so live and
// preview switch engines at the same time (§6 rule 1).
declare module "hono" {
  interface ContextVariableMap {
    looksMoveSavedQuoteId?: number;
  }
}

const STALE_COMPARE_MESSAGE = "The funnel changed since the comparison. Compare again.";

interface FunnelRef { public_id: string; id: number; quote_id: number; funnel_name: string }

function findFunnel(db: D1Database, publicId: string): Promise<FunnelRef | null> {
  return db.prepare("SELECT public_id, id, quote_id, funnel_name FROM leadgen_funnels WHERE public_id = ? LIMIT 1").bind(publicId).first<FunnelRef>();
}

/** What the visitor page serves: every active version of the funnel (one, or a running test's arms; resolver.ts order,
 *  the first is the one the page engine is decided over) and their placed sections — the quote's shared first page,
 *  then each version's pages, every slot candidate — once each, in served order. */
async function servedState(db: D1Database, funnel: FunnelRef): Promise<{ token: string; sections: LeadgenSectionRow[]; versions: number }> {
  const [variants, shared] = await Promise.all([
    db.prepare(`SELECT id, public_id, content_version FROM leadgen_funnel_variants
                WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label ASC, id ASC`)
      .bind(funnel.id).all<{ id: number; public_id: string; content_version: number }>(),
    loadSharedPages(db, funnel.quote_id).catch(() => []),
  ]);
  const versions = variants.results ?? [];
  const sections = new Map<string, LeadgenSectionRow>();
  for (const variant of versions) {
    const pages = dedupeSharedFirstPage([...shared, ...await loadVariantPages(db, variant.id)], shared.length);
    for (const { section } of sectionsFromPages(pages)) if (!sections.has(section.public_id)) sections.set(section.public_id, section);
  }
  // Lazy: sections-handlers.ts imports the lane list (dynamic/index.ts), which imports this lane. The If-Match tag.
  const { sectionRowToApi } = await import("../sections-handlers");
  const token = compareToken({
    versionId: versions.map(v => `${v.public_id}@${v.content_version}`).join(","),
    sections: await Promise.all([...sections.values()].map(async row =>
      ({ id: row.public_id, revision: await sectionRevision(sectionRowToApi(row)) }))),
  });
  return { token, sections: [...sections.values()], versions: versions.length };
}

async function compareHandler(c: Ctx): Promise<Response> {
  const funnel = await findFunnel(c.env.DB, c.req.param("funnelId") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const { token, sections } = await servedState(c.env.DB, funnel);
  const pictures = await c.env.CACHE.get("looks-move:pictures:" + funnel.public_id, "json");
  return c.json({ ...(pictures ? { pictures } : {}), token, funnel_name: funnel.funnel_name,
    cards: sections.map(section => ({ section_public_id: section.public_id, section_name: section.section_name })) });
}

async function moveHandler(c: Ctx): Promise<Response> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = undefined;
  }
  const token = body !== null && typeof body === "object" ? (body as { token?: unknown }).token : undefined;
  if (typeof token !== "string" || token === "") {
    return c.json({ error: "Validation failed", fields: { token: "Compare the funnel first, then move it." } }, 400);
  }
  const funnel = await findFunnel(c.env.DB, c.req.param("funnelId") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const state = await servedState(c.env.DB, funnel);
  if (state.token !== token) return c.json({ error: STALE_COMPARE_MESSAGE }, 409);
  await writeEngineMarker(c.env.DB, String(funnel.id));
  c.set("looksMoveSavedQuoteId", funnel.quote_id);
  // One marker on the funnel: every version of its A/B test moves with it, or none.
  return c.json({ engine: "dyn", ...(state.versions > 1 && { versions: state.versions }) });
}

async function savePictures(c: Ctx): Promise<Response> {
  const funnel = await findFunnel(c.env.DB, c.req.param("funnelId") ?? "");
  if (!funnel) return c.json({ error: "Not Found" }, 404);
  const report = await c.req.json().catch(() => null);
  const { sections } = await servedState(c.env.DB, funnel);
  const ids = new Set(sections.map(s => s.public_id));
  if (!Array.isArray(report?.cards) || !report.cards.every((r: any) =>
    Array.isArray(r?.sections) && r.sections.every((id: string) => ids.has(id)) &&
    [390, 1280].includes(r.width) && (r.pixelPct === null ||
      (Number.isFinite(r.pixelPct) && r.pixelPct >= 0 && r.pixelPct <= 100))))
    return c.json({ error: "Invalid picture difference" }, 422);
  const cards = report.cards.map(({ sections, width, pixelPct }: any) => ({ sections, width, pixelPct }));
  await c.env.CACHE.put("looks-move:pictures:" + funnel.public_id, JSON.stringify({ cards }));
  return c.json({ ok: true });
}

export const looksMoveRoutes: DynAdminRoute[] = [
  { lane: "looks-move", method: "PUT", path: "looks-move/:funnelId/picture-differences", handler: savePictures },
  { lane: "looks-move", method: "GET", path: "looks-move/:funnelId/compare", handler: compareHandler },
  { lane: "looks-move", method: "POST", path: "looks-move/:funnelId", handler: moveHandler,
    publicChange: { quoteId: async c => c.get("looksMoveSavedQuoteId") ?? null } },
];
