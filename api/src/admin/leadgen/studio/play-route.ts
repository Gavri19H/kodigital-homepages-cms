// Play follows an answer that opens another funnel. The decision is the visitor page's own (resolver.ts
// resolveAnswerSwitch), and so is the engine that carries it out; Play only stands in for /lg/attempt and /lg/ck.
// Both functions read and never write: no outcome is stored, no event or lead is made.
import {
  checkpointPageAnchors, computeResumeSection, dedupeSharedFirstPage, deriveQuoteCheckpointPages, loadQuoteRoutingRules, loadSharedPages,
  loadVariantPages, resolveAnswerSwitch, resolveFunnelEntryVariant, resolvePagePlan, sectionsFromPages, type EntryKnownContext, type ResolvedFunnelPage,
} from "../../../public/leadgen/resolver";
import { checkpointKnownFields, normalizeCheckpointAnswers, requestEntryCtx } from "../../../public/leadgen/runtime-routes";
import type { LeadgenFunnelRow, LeadgenFunnelVariantRow, LeadgenQuoteRow } from "../db-types";

type Context = Parameters<typeof requestEntryCtx>[0];
type Owner = { quote: LeadgenQuoteRow; funnel: LeadgenFunnelRow };

// The device is the one picked for Play; the rest is read from the request, as for a visitor.
const entryOf = (c: Context, device: unknown): EntryKnownContext =>
  ({ ...requestEntryCtx(c, "", Date.now()), ...(typeof device === "string" && device !== "" && { device }) });

/** What the visitor's page gets from /lg/attempt, and the versions its answers can lead to. Null = no answer here opens a funnel. */
export async function playRoute(c: Context, { quote, funnel }: Owner, pages: readonly ResolvedFunnelPage[], session: string, device: unknown) {
  const db = c.env.DB;
  const rules = await loadQuoteRoutingRules(db, quote.id);
  const targets = new Set(rules.flatMap(rule => rule.entry_only || rule.target_funnel_id === null || rule.target_funnel_id === funnel.id ? [] : [rule.target_funnel_id]));
  const variants = (await Promise.all([...targets].map(id => resolveFunnelEntryVariant(db, id, session)))).flatMap(row => row ? [row.public_id] : []);
  if (variants.length === 0) return null;
  const plan = resolvePagePlan(pages, entryOf(c, device), session);
  return { page_plan: plan.winners, cps: checkpointPageAnchors(deriveQuoteCheckpointPages(pages, rules), plan.pages), variants };
}

/** The answer of /lg/ck for Play. `ask`: session, from (the version Play began in), before (the screens it left out), answers, device. */
export async function playAnswer(c: Context, { quote, funnel }: Owner, variant: LeadgenFunnelVariantRow, ask: Record<string, unknown>) {
  const db = c.env.DB, session = String(ask.session ?? ""), entry = entryOf(c, ask.device);
  const shared = await loadSharedPages(db, quote.id).catch(() => []);
  const pagesOf = async (id: number) => dedupeSharedFirstPage([...shared, ...await loadVariantPages(db, id)], shared.length);
  const versionOf = (id: unknown) => db.prepare(`SELECT v.id, v.public_id, v.funnel_id, v.content_version FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.public_id = ? AND f.quote_id = ? LIMIT 1`).bind(String(id), quote.id)
    .first<Pick<LeadgenFunnelVariantRow, "id" | "public_id" | "funnel_id" | "content_version">>();
  const pages = await pagesOf(variant.id);
  const answers = normalizeCheckpointAnswers(ask.answers, checkpointKnownFields({ sections: sectionsFromPages(pages) }));
  const start = ask.from === variant.public_id ? variant : await versionOf(ask.from);
  const next = await resolveAnswerSwitch(db, { quote, funnel }, start === null || start === variant ? null : start.public_id, entry, answers, session);
  // Play's own funnel stays in the version that is played, also when a visitor would draw another one.
  const target = next && (start !== null && next.targetFunnelId === start.funnel_id ? start : await versionOf(next.variantId));
  if (!next || !target) return { sw: false };
  const targetPages = await pagesOf(target.id);
  const before = Array.isArray(ask.before) ? ask.before : [];
  const pp = resolvePagePlan(targetPages, entry, session).winners.filter(row => !before.includes(row.section_public_id));
  return { sw: true, k: "", v: target.public_id, so: "", cv: target.content_version,
    ar: next.match ? `routing_rule:${next.match.hash}` : "single_control", pp, r: computeResumeSection(pp, targetPages, answers, pages) };
}
