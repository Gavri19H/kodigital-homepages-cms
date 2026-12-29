import type { Env } from "../../../../env";
import { fieldsOf } from "../../../../leadgen/answers";
import { flattenComponents, conditionalFieldRefs, leadgenComponentName, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { funnelImagePixels, sectionLogoUrls } from "../../../../public/leadgen/components/presets";
import { parseSectionComponents } from "../../../../public/leadgen/config-dto";
import { parseSavedFrameTemplateDefaults } from "../../../../public/leadgen/designs/frames";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import type { Problem } from "../../../../public/leadgen/designs/theme";
import { groups as mediaGroups } from "../../../../public/leadgen/dynamic/l2/media";
import { MEDIA_SIZE_PX, TILE_SIZE_PX, type PublicAnswerMedia } from "../../../../public/leadgen/dynamic/l2/shared/media-markup";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { checkoutTimedListWarning } from "../../../../public/leadgen/dynamic/l9/rules";
import { fixedSlotSection, loadSharedPages, loadVariantPages } from "../../../../public/leadgen/resolver";
import { resolveFrameComposition, type LeadgenFrameSource } from "../../../../public/leadgen/serve";
import { isPendingMediaRef, mediaUrl } from "../../../../public/view-models/media-url";
import { pictureSizeFindings, type MediaCrudRow, type PictureBox } from "../../../media-crud-handlers";
import { idSelector, parseJsonColumn, type AdminContext } from "../../offers-handlers";
import { RULES as CODE_RULES } from "./codes";
import { fixUrl } from "./fix-links";
import { RULES as JUMP_RULES } from "./jumps";
import { RULES as LAYOUT_RULES } from "./layout";
import { isLiveQuote, levelFor, liveChangeRows, publishLevel, publishStateOf } from "./live";
import { lostPartnerFields } from "./lost-partner-fields";
import { RULES as PAYMENT_RULES } from "./payment";
import { deletedDestinations, readDeleted } from "./destinations";
import { popupOpeners, RULES as POPUP_RULES } from "./popups";
import { RULES as READABLE_RULES, textReadable } from "./readable";
import { sameSaveName } from "./save-names";
import { RULES as SCREEN_RULES } from "./screens";
import { RULES as SWITCH_RULES } from "./switches";
import {
  isRecord, numberedPages, pagesOf, RULES as TRAP_RULES, walkNodes,
  type CheckContext, type CheckFinding, type CheckModel, type CheckNode, type CheckRule, type CheckScreen,
} from "./traps";

type Quote = { id: number; public_id: string; quote_name: string };
type LinkedFinding = CheckFinding & { fix_url?: string };
type Funnel = CheckModel["funnels"][number];
type Placement = CheckScreen["continuePlacement"];
type RouteRow = Funnel & LeadgenFrameSource & {
  variant: string | null; funnel_design_id: string | null; frame_json: string | null;
};
type SectionRow = Pick<CheckScreen, "section" | "sectionName" | "continueMode" | "displayMode"> & {
  content_json: string; continue_timing_json: string | null; dyn_json: string | null;
};
type Location = Pick<CheckScreen, "funnel" | "variant" | "pageId" | "slotId" | "position">;
const sectionColumns = `s.public_id AS section, s.section_name AS sectionName, s.continue_mode AS continueMode,
  s.display_mode AS displayMode, s.content_json, s.continue_timing_json, s.dyn_json`;

function screenAt(row: SectionRow, location: Location, continuePlacement: Placement): CheckScreen {
  const dyn = parseJsonColumn(row.dyn_json);
  return {
    ...location, page: row.displayMode === "popup" ? "popup" : location.variant === null ? "shared" : "funnel",
    section: row.section, sectionName: row.sectionName, continueMode: row.continueMode, displayMode: row.displayMode,
    continuePlacement, nodes: parseSectionComponents(row.content_json),
    timing: parseJsonColumn(row.continue_timing_json), dyn: isRecord(dyn) ? dyn : null,
  };
}

async function referencedPopups(db: D1Database, model: CheckModel): Promise<CheckScreen[]> {
  const ids = new Set<string>();
  const area = model.areas.popups;
  if (isRecord(area) && Array.isArray(area.rules)) {
    for (const rule of area.rules) if (isRecord(rule) && typeof rule.popup === "string") ids.add(rule.popup);
  }
  for (const id of popupOpeners(model).keys()) ids.add(id);
  const placed = new Set(model.screens.map(screen => screen.section));
  for (const id of placed) ids.delete(id);
  if (!ids.size) return [];

  // resolver.ts:2046-2057 loads active, unplaced pop-ups by public id. A pop-up
  // can itself open another one. Fetch candidate destinations in the same trip
  // (UNION breaks cycles), then follow only the real popupOpeners edges below.
  const rows = await db.prepare(`WITH RECURSIVE targets(id) AS (
    SELECT value FROM json_each(?)
    UNION
    SELECT ref.atom FROM targets
    JOIN leadgen_sections parent ON parent.public_id = targets.id
    JOIN json_tree(CASE WHEN json_valid(parent.content_json) THEN parent.content_json END, '$.components') ref
    WHERE parent.display_mode = 'popup' AND parent.status = 'active'
      AND ref.key IN ('popup', 'then_popup') AND ref.type = 'text'
  )
  SELECT ${sectionColumns} FROM targets JOIN leadgen_sections s ON s.public_id = targets.id
  WHERE s.display_mode = 'popup' AND s.status = 'active'`).bind(JSON.stringify([...ids])).all<SectionRow>();
  const byId = new Map(rows.results.map(row => [row.section, row]));
  const popups: CheckScreen[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) continue;
    const popup = screenAt(row, { funnel: null, variant: null, pageId: null, position: model.screens.length + popups.length }, null);
    popups.push(popup);
    for (const target of popupOpeners({ ...model, screens: [popup] }).keys()) {
      if (!placed.has(target)) ids.add(target);
    }
  }
  return popups;
}

export async function loadCheckModel(db: D1Database, quote: Quote): Promise<CheckModel> {
  // quotes-handlers.ts:1555-1581,7603-7626: all funnels in id order, active versions in label/id order.
  // Its saved-template reader (:7784-7811) and composed preview (:6387-6391) use variant, funnel,
  // then quote default. Joining their single winning row avoids a frame read per version.
  const [routes, shared, variants, settings, live] = await Promise.all([
    db.prepare(`SELECT f.public_id, f.funnel_name AS name, f.status, f.meta_pixel_id,
        f.frame_config_json, f.theme_json, v.public_id AS variant, v.funnel_design_id, v.frame_overrides_json, ft.frame_json
      FROM leadgen_funnels f
      LEFT JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND f.status = 'active' AND v.status = 'active'
      LEFT JOIN leadgen_quote_default_template qdt ON qdt.quote_public_id = ?
      LEFT JOIN leadgen_frame_templates ft ON ft.id = COALESCE(v.frame_template_id, f.frame_template_id, qdt.frame_template_id)
      WHERE f.quote_id = ? ORDER BY f.id ASC, v.variant_label ASC, v.id ASC`)
      .bind(quote.public_id, quote.id).all<RouteRow>(),
    // quotes-handlers.ts:2905-2911,2918-2937. Keep every placement, including alternative candidates for one slot.
    db.prepare(`SELECT ${sectionColumns}, p.page_id AS pageId, p.slot_id AS slotId, p.position
      FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
      WHERE p.quote_id = ?1 OR p.page_id IN (
        SELECT pg.id FROM leadgen_funnel_pages pg WHERE pg.quote_id = ?1
          AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = pg.id)
      ) ORDER BY p.position ASC, p.id ASC`)
      .bind(quote.id).all<SectionRow & Pick<Location, "pageId" | "slotId" | "position">>(),
    db.prepare(`SELECT ${sectionColumns}, f.public_id AS funnel, v.public_id AS variant, p.page_id AS pageId, p.slot_id AS slotId, p.position
      FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
      JOIN leadgen_funnel_variant_sections p ON p.variant_id = v.id JOIN leadgen_sections s ON s.id = p.section_id
      WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'
      ORDER BY v.variant_label ASC, v.id ASC, p.position ASC, p.id ASC`)
      .bind(quote.id).all<SectionRow & Location & { variant: string }>(),
    db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ?")
      .bind(quote.id).all<{ area: string; json: string }>(),
    isLiveQuote(db, quote.id),
  ]);

  const funnels = new Map<string, Funnel>();
  const placements = new Map<string, Placement>();
  for (const row of routes.results) {
    const { public_id, name, status, meta_pixel_id } = row;
    funnels.set(public_id, { public_id, name, status, meta_pixel_id });
    if (row.variant === null) continue;
    // serve.ts:960-963,1066-1069: the rendered frame supplies the Continue slot.
    const frame = resolveFrameComposition({
      ...row, saved_template_defaults: parseSavedFrameTemplateDefaults(row.frame_json),
    }, getFunnelDesign(row.funnel_design_id));
    placements.set(row.variant, frame?.frame.section_slot.continue_placement ?? null);
  }
  // A shared screen occurs once in the check, but visitors can enter it in any active version.
  // It can rely on the frame's below-unit Continue only if every version supplies one.
  const frames = [...placements.values()];
  const withoutButton = frames.find(placement => placement !== "below_unit");
  const sharedPlacement = withoutButton === undefined ? frames[0] ?? null : withoutButton;
  const screens = [
    ...shared.results.map(row => screenAt(row, {
      funnel: null, variant: null, pageId: row.pageId, slotId: row.slotId, position: row.position,
    }, sharedPlacement)),
    ...variants.results.map(row => screenAt(row, {
      funnel: row.funnel, variant: row.variant, pageId: row.pageId, slotId: row.slotId, position: row.position,
    }, placements.get(row.variant) ?? null)),
  ];
  const model: CheckModel = {
    quote: { id: quote.id, public_id: quote.public_id, name: quote.quote_name }, live,
    funnels: [...funnels.values()], screens,
    areas: Object.fromEntries(settings.results.map(row => [row.area, parseJsonColumn(row.json)])),
  };
  return { ...model, screens: screens.concat(await referencedPopups(db, model)) };
}

export const timerWaiting: CheckRule = model => {
  const variables = model.areas.variables;
  const timers = isRecord(variables) && Array.isArray(variables.timers) ? variables.timers : [];
  const timerIds = timers.flatMap(timer => isRecord(timer) && typeof timer.id === "string" ? [timer.id] : []);
  const popups = model.screens.filter(screen => screen.page === "popup" || screen.displayMode === "popup");
  const screens = [...pagesOf(model).flat(), ...popups];
  const findings: CheckFinding[] = [];
  for (const [section, screen] of new Map(screens.map(screen => [screen.section, screen]))) {
    let checkoutNumber = 0;
    walkNodes(screen.nodes, node => {
      if (node.type !== "Checkout") return;
      checkoutNumber++;
      // l9/rules.ts:15-18 checks the saved list, including one whose timer was never picked.
      if (!checkoutTimedListWarning(node.props ?? {}, timerIds)) return;
      findings.push({
        rule: "timer_waiting", key: `timer_waiting.${section}.${node.question_id || `#${checkoutNumber}`}`,
        level: "warning", message: "A timer discount is waiting for a timer: the price list is kept; pick a timer",
        section, qid: node.question_id, tab: "content",
      });
    });
  }
  return findings;
};

type PictureUse = { ref: string; slot: string; box: PictureBox };
const answerMedia = mediaGroups.find(group => group.key === L2_KEYS.media)!;
// Width presets from presets.ts:2971; the full-width image request uses the design column at :5527.
const pictureWidths = { s: 300, m: 384, l: 480, full: funnelImagePixels(getFunnelDesign(null).content.maxWidth, 600) };
// media-crud-handlers.ts:163–165 accepts exactly 10 MB. pictureSizeFindings takes an exclusive limit.
const uploadLimit = 10 * 1024 * 1024 + 1;

function picturesOn(node: LeadgenComponentNode): PictureUse[] {
  const uses: PictureUse[] = [];
  function add(ref: unknown, slot: string, box: PictureBox) {
    if (typeof ref !== "string" || isPendingMediaRef(ref)) return;
    const url = mediaUrl(ref);
    if (url?.startsWith("/media/")) uses.push({ ref: url.slice("/media/".length), slot, box });
  }
  const dyn = isRecord(node.props?.dyn) ? node.props.dyn : {};
  if (node.type === "BackgroundPanel" || (node.type === "ImageBlock" && node.props?.source !== "auto_logo")) {
    const stored = node.layout?.width;
    const width = typeof stored === "object" && stored ? stored.custom_px : pictureWidths[stored ?? "full"];
    const compare = node.type === "ImageBlock" && isRecord(dyn.compare) ? dyn.compare : null;
    // The side-by-side comparison has two equal columns and a 2px gap (l3/client/compare.ts:60).
    const box = { width: compare?.look === "side_by_side" ? (width - 2) / 2 : width, maxBytes: uploadLimit };
    add(node.type === "BackgroundPanel" ? node.props?.imageMediaId : node.props?.logoMediaId, "picture", box);
    add(compare?.right, "right", box);
  }
  // These logos have natural widths (presets.ts:4878–4888). Only their byte limits apply here.
  sectionLogoUrls(node).forEach((ref, index) => add(ref, `logo.${index}`, { width: 0, maxBytes: uploadLimit }));
  if (!answerMedia.forTypes.includes(node.type)) return uses;
  const storedMedia = dyn[L2_KEYS.media];
  const options = storedMedia === undefined ? undefined : answerMedia.project(storedMedia, node) as PublicAnswerMedia | undefined;
  // presets.ts:2110–2113 and l2/shared/media-markup.ts:19–33 supply the actual answer-picture widths.
  const width = options?.tile_size ? TILE_SIZE_PX[options.tile_size] : MEDIA_SIZE_PX[options?.size ?? "m"];
  // Catalogue part-picture-answers: at least twice the tile width, strictly under 300 KB.
  const box = node.type === "ImageCardAnswerGrid" || options?.tile_size
    ? { width, scale: 2, maxBytes: 300 * 1024 } : { width, maxBytes: uploadLimit };
  if (node.type === "ImageCardAnswerGrid" && node.props?.choice_source !== "vehicle" && Array.isArray(node.choices)) {
    for (const choice of node.choices) {
      if (choice && !options?.items?.[String(choice.value)]) add(choice.imageMediaId, String(choice.value), box);
    }
  }
  for (const [value, item] of Object.entries(options?.items ?? {})) {
    if (item.kind === "picture") add(item.src, value, box);
  }
  return uses;
}

const pictureSizes: CheckRule = async (model, { db }) => {
  const first = new Set<string>();
  for (const { number, page } of numberedPages(model)) {
    if (number === 1) for (const screen of page) first.add(screen.section);
  }
  const uses: (PictureUse & { section: string; qid?: string; part: string })[] = [];
  for (const [section, screen] of new Map(model.screens.map(s => [s.section, s]))) {
    let ordinal = 0;
    walkNodes(screen.nodes, node => {
      ordinal++;
      for (const use of picturesOn(node as LeadgenComponentNode)) {
        uses.push({ ...use, section, qid: node.question_id, part: node.question_id || `#${ordinal}` });
      }
    });
  }
  if (!uses.length) return [];
  const keys = [...new Set(uses.map(use => use.ref))];
  const { results } = await db.prepare(`SELECT storage_key, width, height, size_bytes FROM media
    WHERE storage_key IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(keys))
    .all<Pick<MediaCrudRow, "storage_key" | "width" | "height" | "size_bytes">>();
  const pictures = new Map(results.map(row => [row.storage_key, row]));
  const findings: CheckFinding[] = [];
  for (const { ref, slot, box, section, part, qid } of uses) {
    const row = pictures.get(ref);
    if (!row) continue;
    // L6b-21 (media-crud-handlers.ts:488–518) owns all comparisons, including unknown dimensions.
    for (const finding of pictureSizeFindings(row, { ...box, firstScreen: first.has(section) })) {
      let message = finding.message;
      if (finding.code === "smaller_than_box" && !box.scale) message = `Picture is ${row.width} px wide; it shows at ${box.width}`;
      if (finding.code === "too_heavy" && box.maxBytes === uploadLimit) message = "Picture is over the 10 MB size limit";
      findings.push({ rule: finding.code, key: `${finding.code}.${section}.${part}.${slot}`, message,
        level: finding.code === "too_heavy" ? "block" : "warning", section, qid, tab: "content" });
    }
  }
  return findings;
};

const duplicateScreens: CheckRule = async (model, { db }) => {
  const sharedIds = new Set(model.screens.filter(s => s.page === "shared").map(s => s.section));
  const candidates = model.screens.flatMap(s => s.variant && sharedIds.has(s.section) ? [s.variant] : []);
  if (!candidates.length) return [];
  // L10-12, quotes-handlers.ts:7704–7722: only fixed slots on both first pages.
  // Use its page loaders, including their handling of pre-slot placements and A/B arms.
  const [shared] = await loadSharedPages(db, model.quote.id);
  const fixed = new Set(shared?.slots.map(slot => fixedSlotSection(slot)?.id));
  const { results } = await db.prepare(`SELECT v.id, v.public_id, v.variant_label, f.funnel_name, f.public_id AS funnel
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE v.public_id IN (SELECT value FROM json_each(?)) ORDER BY f.id, v.variant_label, v.id`)
    .bind(JSON.stringify([...new Set(candidates)])).all<{ id: number; public_id: string; variant_label: string; funnel_name: string; funnel: string }>();
  const groups = await Promise.all(results.map(async variant => {
    const [page] = await loadVariantPages(db, variant.id);
    const findings = new Map<string, LinkedFinding>();
    for (const slot of page?.slots ?? []) {
      const s = fixedSlotSection(slot);
      if (!s || !fixed.has(s.id)) continue;
      // INT-F11e ruling (9ba28caa): the public page skips the repeat, so a stored repeat is a warning everywhere, never a block.
      const finding: CheckFinding = { rule: "section_overlap", key: `section_overlap.${variant.public_id}.${s.public_id}`, level: "warning",
        message: `“${s.section_name}” is on the Shared first page and page 1 of “${variant.funnel_name}” (variant ${variant.variant_label})`,
      };
      findings.set(s.public_id, { ...finding, section: s.public_id,
        fix_url: fixUrl(finding, model) + "?variant=" + encodeURIComponent(variant.public_id)
          + "#tab=builder&funnel=" + encodeURIComponent(variant.funnel) });
    }
    return [...findings.values()];
  }));
  return groups.flat();
};

const leadConditions: CheckRule = async (model, { db }) => {
  const variables = model.areas.variables;
  if (!isRecord(variables)) return [];
  const reasons = new Map<string, string>();
  for (const calc of Array.isArray(variables.calcs) ? variables.calcs : []) {
    if (isRecord(calc)) reasons.set(`dyn:l1:calc_${calc.id}`, `calculation “${calc.label}”`);
  }
  for (const timer of Array.isArray(variables.timers) ? variables.timers : []) {
    if (isRecord(timer)) reasons.set(`dyn:l1:timer_${timer.id}_ended`, `timer “${timer.label}”`);
  }
  if (!reasons.size) return [];
  const { results } = await db.prepare(`SELECT DISTINCT v.public_id
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    JOIN leadgen_auction_offers ao ON ao.auction_id = v.auction_id
    JOIN leadgen_offer_placements p ON p.id = ao.offer_placement_id
    JOIN leadgen_offers o ON o.id = ao.offer_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'
      AND ao.enabled = 1 AND o.status = 'active' AND o.calls_provider_api = 1`)
    .bind(model.quote.id).all<{ public_id: string }>();
  if (!results.length) return [];
  const variants = new Set(results.map(row => row.public_id));
  const findings = new Map<string, CheckFinding>();
  for (const screen of model.screens) {
    if (screen.page !== "shared" && (!screen.variant || !variants.has(screen.variant))) continue;
    walkNodes(screen.nodes, node => {
      for (const ref of conditionalFieldRefs(node.conditional)) {
        const reason = reasons.get(ref);
        if (!reason) continue;
        const questions = flattenComponents([node as LeadgenComponentNode]).filter(part => fieldsOf(part).length);
        const first = questions[0];
        if (!first) continue;
        const label = typeof first.props?.label === "string" ? first.props.label.trim() : "";
        const more = questions.length > 1 ? ` + ${questions.length - 1} more` : "";
        const key = `lead_condition.${screen.section}.${node.question_id}.${ref}`;
        findings.set(key, { rule: "lead_condition", level: "block", key, section: screen.section,
          qid: node.question_id, tab: "show when",
          message: `“${label || leadgenComponentName(first.type)}”${more} on “${screen.sectionName}” can’t use ${reason}: only the browser knows it.` });
      }
    });
  }
  return [...findings.values()];
};

export const CHECK_RULES: readonly CheckRule[] = [
  ...TRAP_RULES, ...SCREEN_RULES, ...POPUP_RULES, ...CODE_RULES, ...PAYMENT_RULES, liveChangeRows, timerWaiting,
  ...READABLE_RULES, pictureSizes, duplicateScreens, sameSaveName, leadConditions, lostPartnerFields, deletedDestinations,
  ...JUMP_RULES, ...SWITCH_RULES, ...LAYOUT_RULES,
];

/** An older schema has nothing to check; any other error is a check that didn't answer. */
export const olderSchema = (error: unknown): boolean => /no such (table|column)/.test(String(error));

async function findingsFor(model: CheckModel, ctx: CheckContext, rules = CHECK_RULES, failed?: (rule: CheckRule) => void): Promise<CheckFinding[]> {
  const screens = new Map(model.screens.map(screen => [screen.section, screen]));
  const parts = new Map<string, Map<string, CheckNode>>();
  if (model.live) {
    for (const [section, screen] of screens) {
      const byId = new Map<string, CheckNode>();
      walkNodes(screen.nodes, node => { if (node.question_id) byId.set(node.question_id, node); });
      parts.set(section, byId);
    }
  }
  let lookup: Promise<readonly CheckFinding[]> | undefined;
  // Both rules depend on the same read. Skip both on failure and report it once.
  const unavailable = new Error("Could not check where these buttons and answers lead. Try again.");
  const context = { ...ctx, deleted: () => lookup ??= readDeleted(model, ctx.db).catch(() => { throw unavailable; }) };
  const groups = await Promise.all(rules.map(async rule => {
    try {
      const findings = await rule(model, context);
      return findings.map(finding => {
        const screen = finding.section ? screens.get(finding.section) ?? null : null;
        const part = screen && finding.qid ? parts.get(screen.section)?.get(finding.qid) ?? null : null;
        return { ...finding, ...levelFor(finding, model.live, part, screen) };
      });
    } catch (error) {
      if (error === unavailable) {
        return rule === deletedDestinations ? [{
          rule: "destinations_unavailable", key: "destinations_unavailable", level: "warning" as const, message: unavailable.message,
        }] : [];
      }
      if (!olderSchema(error)) failed?.(rule);
      return []; // A failed rule contributes no rows of its own; publish names it.
    }
  }));
  return groups.flat();
}

export async function runCheck(db: D1Database, quote: Quote, env?: Env): Promise<CheckFinding[]> {
  return findingsFor(await loadCheckModel(db, quote), { db, env, cache: env?.CACHE });
}

export async function quotesPlacingSections(db: D1Database, sectionIds: readonly number[]): Promise<Quote[]> {
  // readSectionUsageRows (sections-handlers.ts:2845-2864): variant placements,
  // quote-owned placements and older shared pages whose sections have no slots.
  const { results } = await db.prepare(`
    WITH sections AS (
      SELECT id, public_id FROM leadgen_sections WHERE id IN (SELECT value FROM json_each(?))
    ), owners(quote_id) AS (
      SELECT f.quote_id FROM leadgen_funnel_variant_sections p
      JOIN leadgen_funnel_variants v ON v.id = p.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE p.section_id IN (SELECT id FROM sections)
      UNION ALL
      SELECT p.quote_id FROM leadgen_funnel_variant_sections p WHERE p.section_id IN (SELECT id FROM sections)
      UNION ALL
      SELECT pg.quote_id FROM leadgen_funnel_variant_sections p JOIN leadgen_funnel_pages pg ON pg.id = p.page_id
      WHERE p.section_id IN (SELECT id FROM sections) AND pg.quote_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = pg.id)
      UNION ALL
      SELECT settings.quote_id FROM leadgen_dyn_quote_settings settings
      JOIN json_each(CASE WHEN json_valid(settings.json) THEN settings.json END, '$.rules') rule
      WHERE settings.area = 'popups' AND json_extract(CASE WHEN rule.type = 'object' THEN rule.value END, '$.popup')
        IN (SELECT public_id FROM sections)
    )
    SELECT id, public_id, quote_name FROM leadgen_quotes WHERE id IN (SELECT quote_id FROM owners)
    ORDER BY quote_name, id
  `).bind(JSON.stringify(sectionIds)).all<Quote>();
  return results;
}

// A finding without a part is about the whole screen: its link names no question and opens the Section.
function studioFix(finding: LinkedFinding, model: CheckModel): LinkedFinding {
  if (finding.fix_url) return finding;
  let href = fixUrl(finding, model);
  if (href.startsWith("/admin/leadgen/sections/")) {
    href += (href.includes("?") ? "&" : "?") + "quote_id=" + encodeURIComponent(model.quote.public_id);
  }
  return { ...finding, fix_url: href };
}

export async function sectionCheckHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const selector = idSelector("section", c.req.param("id") ?? "");
  const section = selector && await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE ${selector.column} = ?`)
    .bind(selector.value).first<{ id: number; public_id: string }>();
  if (!section) return c.json({ error: "Not Found" }, 404);
  // The part-warnings widget reads its section only. The Studio board also
  // needs findings elsewhere in each owning quote, with their edit destinations.
  const wholeQuote = c.req.query("scope") === "quotes";
  const quotes = await quotesPlacingSections(db, [section.id]);
  const findings = [];
  let warnedAboutDestinations = false, failed = false;
  for (const quote of quotes) {
    const model = await loadCheckModel(db, quote);
    const ctx = { db, env: c.env, cache: c.env.CACHE };
    const [found, text, state] = await Promise.all([
      findingsFor(model, ctx, CHECK_RULES, () => { failed = true; }), wholeQuote ? textReadable(model, ctx).catch(() => { failed = true; return []; }) : [], publishStateOf(db, quote.id),
    ]);
    const checks = found.map(finding => ({ ...finding, level: publishLevel(finding.rule, finding.level, state) }));
    const owner = { quote: quote.public_id, quote_name: quote.quote_name };
    for (const finding of checks) {
      if (finding.rule === "destinations_unavailable") {
        if (!warnedAboutDestinations) findings.push(finding);
        warnedAboutDestinations = true;
      } else if (wholeQuote) findings.push({ ...studioFix(finding, model), ...owner });
      else if (finding.section === section.public_id) findings.push({ ...finding, ...owner });
    }
    for (const finding of text) findings.push({ ...finding, ...owner });
  }
  // One line for the menu behind Checks; publishing names each one (checkQuoteProblems).
  if (failed && wholeQuote) findings.push({ rule: "check_failed", key: "check_failed", level: "warning", message: "One check didn't run. Press Check again." });
  return c.json({ findings });
}

export async function checkQuoteProblems(db: D1Database, quote: Quote, env?: Env, cache = env?.CACHE): Promise<Problem[]> {
  const model = await loadCheckModel(db, quote);
  // L10-12 already publishes activation.section_overlap; theme.palette.* is also
  // produced by the existing preflight. Neither Studio projection adds a publish row.
  const failed: Problem[] = [];
  const findings = await findingsFor(model, { db, env, cache }, CHECK_RULES.filter(rule => rule !== duplicateScreens), ({ name }) => failed.push({
    path: `activation.check.unavailable.${name}`, scope: "section", severity: "error",
    message: `The check “${name.replace(/(?=[A-Z])/g, " ").toLowerCase()}” couldn't run. Try again.`,
    fix_url: `/admin/leadgen/quotes/${encodeURIComponent(quote.public_id)}/edit`,
  }));
  // quotes-handlers.ts:7051-7055 drops and recomputes activation.* rows on a stored verdict.
  const rows = findings.map((finding): Problem => ({
    path: `activation.check.${finding.key}`, scope: finding.qid ? "component" : "section",
    severity: finding.level === "block" ? "error" : "warning", message: finding.message, fix_url: fixUrl(finding, model),
  }));
  return rows.concat(failed);
}
