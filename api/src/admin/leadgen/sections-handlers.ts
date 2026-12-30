import { namedInSectionsSql, popupStays } from "./dynamic/l7/new-popup-handler";
import { creation } from "./create-once";
// LeadGen Sections admin API — the full contract 03 §8.2 Sections block
// (Phase-5 Stage B). Registered from router.ts, so the Cloudflare Access gate
// + ADMIN_HOST 404 wall + no-store headers apply unchanged (03 §8.1).
//
// Conventions (03 §8.4/§8.5, mirroring admin/listicles + leadgen offers):
//   success → `{ ...entity }` / `{ items, paging }`; failure → `{ error,
//   fields? }` with 4xx. Handlers map Row→API on read and validate API→Row on
//   write via the pure Stage-A/B domain modules (leadgen/sections.ts +
//   leadgen/answers.ts). All SQL is .bind() parameterized over fixed-literal
//   table names; JSON columns parse defensively (D1 rule).
//
// POST and PATCH validate the section and its Offer references before saving
// content and derived indexes in one batch. An existing answer map keeps its
// schema pin until its mapping inputs change.

import { destinationsOf, sameDestination } from "./dynamic/check/destinations";
import { servedFirstSql } from "../../leadgen/served-version";
import { getFunnelDesign, type FunnelDesign } from "../../public/leadgen/designs/registry";
import { popupLook, popupLookCss, projectPopupPart } from "../../public/leadgen/dynamic/r6-p09/model";
import { headerScreenFor } from "../../public/leadgen/dynamic/l6/progress-types";
import { funnelColourCss, isFunnelTokenRole, ownColourInk } from "../../public/leadgen/designs/colour";
import { POPUP_PANEL_TEXT, type PopupsSettings } from "../../public/leadgen/dynamic/l7/popups-model";
import type { L12PublicSettings } from "../../public/leadgen/dynamic/l12/area";
import { screenBackgroundCss } from "./studio/screen-background";
import {
  collectAnswerKeyClaims,
  foreignAnswerKeysIn,
  hasFieldMapsConfig,
  leadgenAddressZipAnswerField,
  mapsJobsFor,
  renderComponent,
  renderSectionComponents,
  renderSectionComponentsVisible,
  type LeadgenSectionRenderCtx,
} from "../../public/leadgen/components/presets";
// v2.5 Phase C (13 §13.4): the frame_context preview branch composes through
// the SAME serve-owned pieces as the live /lg frame path and the variant
// preview (resolveFrameComposition + renderQuoteFrame + the §13.1 legacy-shell
// fail-safe fork) — parity by construction, never a fork.
import { stuckRowPacks } from "../../public/leadgen/dynamic/looks-css/stuck-now";
import { DYN_DIMMED_BUTTON_CSS, drawnParts, dynamicPageCss, hasMultipleContinueButtons, onDemandFonts, resolveFrameComposition } from "../../public/leadgen/serve";
import { validateLook } from "../../public/leadgen/look/shape";
import { LOOK_SCOPE, funnelLooksOf, mergeThemeLooks, partLookSheet, themeLookSheet, type LookCssOptions, type Looks } from "../../public/leadgen/look/index";
import { hasPhoneInsetLooks, hasStoredLooks, type LookLevels } from "../../public/leadgen/look/css";
import { customStickyRow, dynFrameCss } from "../../public/leadgen/designs/dyn-frame";
import { dynamicPartCss, stuckLayoutResetCss } from "../../public/leadgen/designs/default-funnel/styles";
import type { LeadgenFrameComposition, LeadgenFrameSource } from "../../public/leadgen/serve";
import {
  LG_BANNERS_MOUNT_HTML, renderLegacyShell,
  renderQuoteFrame,
} from "../../public/leadgen/designs/frame";
import { resolveSiteBranding, type SiteBranding } from "../../leadgen/branding";
import { picturePreviewBranding } from "./picture-preview-branding";
// R2 P3 (element J) D2 — the SAME pure, synchronous frame-merge used just
// below (resolveFrameComposition's own inputs) to find a footer's picked
// legal-links leg before resolveSiteBranding runs.
import { dedupeSharedFirstPage, getBundleQuote, getControlVariantForFunnel, loadSharedPages, loadVariantPages, planPages, resolveEffectiveFrameOnly, resolveQuoteDyn, sectionsFromPages, singleControlAssignmentDims } from "../../public/leadgen/resolver";
import type { ResolvedActivatedFunnel, ResolvedFunnelSection } from "../../public/leadgen/resolver";
import { footerLegalPagePicks, parseSavedFrameTemplateDefaults, registeredFrameProgressStyle } from "../../public/leadgen/designs/frames";
import type { EffectiveFrameConfig } from "../../public/leadgen/designs/frames";
import { evictVariantPublishKv } from "../../public/leadgen/invalidate";
import { cacheExecutionCtx } from "../../public/html-pipeline";
import { copyNames, isCopyId, partsOf, questionNames, renamedColumns, type CopyNames } from "./section-copy-identity";
import { SECTION_CHANGED_MESSAGE, sectionGuardColumns, sectionPartsFor, sectionPartsMatch, sectionRevision } from "./section-revision";
import { leadgenPublicChange } from "../../edge/leadgen-change";
// v3.1 §10.6/§12: the preview theme_id override re-uses the SAME PURE
// resolveTokens the runtime/composed-preview path already calls (theme.ts);
// getThemeRecord is the KV `lg-funnel-themes` lookup (themes-handlers.ts owns
// the store — this handler only reads it, never writes).
import { resolveTokens, winningThemeId, withFunnelOwnValues } from "../../public/leadgen/designs/theme";
import type { EffectiveTokens, Problem, ThemeRecord } from "../../public/leadgen/designs/theme";
import { readThemeForDisplay, sentThemeProblems } from "../../public/leadgen/designs/theme-display";
import { tabletColumnsCss } from "../../public/leadgen/dynamic/r6-p07";
import {
  dynRoleVarsCss, dynThemeCss, effectiveThemeDyn, funnelOwnDyn, touchSafeAnswerHover, type ThemeDyn,
} from "../../public/leadgen/designs/theme-dyn";
import { storyPhotoCss } from "../../public/leadgen/dynamic/story/photo-colours";
import { getThemeRecord } from "../../public/leadgen/designs/theme-store";
// §8.5 layout containers: question/mapping/ZIP walks consume the canonical
// flattened projection; ONLY the renderer receives the full tree (it recurses).
// v2.5 06 §6.6: named component presets validate against the SAME curated
// override-key set the content schema enforces (never a second list).
import {
  CURATED_DESIGN_OVERRIDE_KEYS,
  flattenComponents,
  onlyOutlineNamesChanged,
  parsePhoneMaskPattern,
  withoutOutlineName,
} from "../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../public/leadgen/components/registry";
import type {
  LeadgenComponentNode,
  LeadgenSectionContent,
} from "../../public/leadgen/components/content-schema";
import { isPublicId, mintPublicId } from "../../leadgen/ids";
import {
  buildOfferPayload,
  fieldsOf as answerFieldsOf,
  type LeadgenAnswerMapping,
  type LeadgenRawAnswers,
  computedForOffer,
  normalizeAnswers,
} from "../../leadgen/answers";
// Stage-A pure engines (P6) — CONSUMED here, never modified: the §12.3 IF/THEN
// dependency evaluator (admin preview + P7 runtime share it) and the §12.8
// server-side ZIP validator (`/^\d{5}$/`).
import { evaluateDependencies, isConditionMet, serverRuleFieldLookup, type LeadgenDependencyState } from "../../leadgen/dependencies";
// §9.2 (E5) preview sims: typed `sim` parse + the pure post-render markup
// transform (preview-only — the shared preset renderer stays untouched, §9.1).
import { applyPreviewSimMarkup, parsePreviewSim } from "./preview-sim";
// §9.1 (Slice D2) events document: the Studio preview iframe runs the SAME
// generated runtime bundle the live shell's /lg/runtime/{version}.js serves
// (LEADGEN_RUNTIME_JS) and uses the live config projection. Inline the
// bundle because the admin host has no tenant site context. Every /lg/*
// path (including the bundle URL) rides publicSiteContextMiddleware and 404s
// on ADMIN_HOST, so a script-src from the studio srcdoc cannot load there.
import {
  applyContainerRules, applyDynamicSectionRules, buildPublicConfig, hasPublicDynamicValue, parseSectionContinueVisibleWhen,
  pageSectionComponents, parseSectionComponents, parseSectionDesignOverrides, projectSectionComponents, sectionDynPartId, toPublicComponent,
  type LeadgenPublicConfig, type PublicSectionComponent,
} from "../../public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { headerDisplayModeIssues, projectHeaderArea, validateHeaderArea, type HeaderArea } from "../../public/leadgen/dynamic/header-area/model";
import { renderHeaderSlots } from "../../public/leadgen/dynamic/header-area/render";
import { applyPartLooksToNodes, applyQuotePartLooks, sectionLookKind } from "../../public/leadgen/dynamic/r6-m02/looks";
import { dynCloneSteps, dynComponents, dynContinueTimingValidators, dynSectionFields, packsFor, type DynIssue } from "../../public/leadgen/dynamic/registry";
import { decideEngine, readEngineMarker, type Engine } from "../../public/leadgen/look/engine";
import { frameChange, frameVersion } from "./frame-handlers";
import { affectedFunnels, ahead, engineSwitchRefusal, funnelEngines, funnelsDrawingLooks, rowAfterSave } from "../../public/leadgen/look/engine-guard";
import { withRequestReadCache } from "./request-read-cache";
import { MAP_ROWS } from "../../public/leadgen/look/map/index";
import { markupRecord } from "../../public/leadgen/look/reader";
import { partCountsInField, partKeptBack, partLookEdits, partLookRows, partReadBack, partWithoutEchoes, writePartEdits } from "../../public/leadgen/look/write-through";
import { frameConfigWithLooks, funnelLooksWithOldFields, nodesWithOldLooks, sectionsWithOldLooks } from "../../public/leadgen/look/precedence";
import { answerMediaPreviewCss } from "../../public/leadgen/dynamic/l2/media";
import { withPlainMediaUrls } from "../../public/templates/responsive-img";
import { LEADGEN_RUNTIME_JS } from "../../public/leadgen/runtime/engine-bundle.generated";
import { LEADGEN_TEMPLATE_VERSION } from "../../cache/cache-keys";
import { escapeHtml } from "../templates/layout";
import { validateZip } from "../../leadgen/maps";
import {
  closedAnswerValuesByQuestion,
  edgeAnswerValues,
  edgeValidationStatus,
  mappingCompleteness,
  toMappingStatusColumn,
  vehicleAsksByQuestion,
  ownRowsMappingState,
  rebuildDerivedIndexes,
  sectionValidationStatus,
  validateMappingReferences,
  validateSection,
  type LeadgenAnswerMapEdge,
  type LeadgenSectionInput,
  type OfferSchemaInfo,
  type RebuildResult,
} from "../../leadgen/sections";
import type { FieldErrors } from "../../leadgen/validation";
import {
  LEADGEN_TRANSFORM_KINDS,
  readAnswerSendAs,
  type LeadgenPayloadNodeType,
  type LeadgenTransformStep,
} from "../../leadgen/payload";
// F18 Vehicle database: the live list for previews / the stored content_html,
// and the Offer names for the payload preview.
import { loadVehicleRenderData } from "../../leadgen/vehicles/store";
import { collectVehicleQuestions, resolveVehicleAnswerValues } from "../../leadgen/vehicle-answers";
import { buildWhereClause, type FilterCondition } from "../query-filters";
import { wantsLookVersion } from "./record-etag";
import {
  buildPaging,
  commitLeadgenContentChange,
  deriveFieldLabel,
  escapeLike,
  idSelector,
  parseDateRange,
  parseJsonColumn,
  parsePaging,
  readJsonBody,
  type AdminContext,
} from "./offers-handlers";
import type {
  LeadgenFunnelRow,
  LeadgenFunnelVariantRow,
  LeadgenSectionAnswerMapApi,
  LeadgenSectionAnswerMapRow,
  LeadgenSectionApi,
  LeadgenSectionAvailableOfferRow,
  LeadgenSectionRow,
  LeadgenSectionStatus,
} from "./db-types";

/** S2-T3d: the effective answer_card picked tick (funnel looks over saved theme looks), as serve.ts passes it. */
const pickedTick = (saved?: Looks, funnel?: Looks): unknown => mergeThemeLooks(saved, funnel).answer_card?.["state.picked.tick"];

// ---------------------------------------------------------------------------
// small local helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// D1 100-binding safety: batch IN(?) reads in chunks of 80 (d1-database-safety).
function chunk<T>(items: readonly T[], size = 80): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const SECTION_STATUSES = ["active", "archived"] as const satisfies readonly LeadgenSectionStatus[];
const PAYLOAD_NODE_TYPES: ReadonlySet<string> = new Set([
  "string",
  "number",
  "boolean",
  "enum",
  "object",
  "array",
]);
// R2 P5 (SRC-7B): the answer-map `value_transform` allow-list is the payload
// module's OWN exported list — never a hand-copy. This set was a verbatim
// duplicate of payload.ts's TRANSFORM_KINDS, so adding the SRC-7B
// `formatCurrency` kind to the runtime union alone would have left the admin
// save gate rejecting ("value_transform contains an unknown step") a pipeline
// the builder honors. ONE source of truth, imported (the same idiom
// LEADGEN_PAYLOAD_NODE_TYPES already carries for node types).
const TRANSFORM_KINDS: ReadonlySet<string> = new Set(LEADGEN_TRANSFORM_KINDS);

// F18 (0069): a stored answer-map row may carry "Send as" (send_as). Read with
// `SELECT *`, so the column is absent on a database without 0069 — read as
// the default (NULL = the name).
type AnswerMapRowWithSendAs = LeadgenSectionAnswerMapRow & { send_as?: string | null };

// ---------------------------------------------------------------------------
// Row → API mapping (03 §8.5)
// ---------------------------------------------------------------------------

export async function resolveSectionRow(
  db: D1Database,
  idParam: string,
): Promise<LeadgenSectionRow | null> {
  const selector = idSelector("section", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_sections WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_sections WHERE public_id = ? LIMIT 1";
  const row = await db.prepare(sql).bind(selector.value).first<LeadgenSectionRow>();
  return row ?? null;
}

export function sectionRowToApi(row: LeadgenSectionRow) {
  const { display_mode, continue_timing_json, dyn_json, ...legacy } = row;
  return {
    ...legacy,
    image_json: parseJsonColumn(row.image_json),
    content_json: parseJsonColumn(row.content_json),
    design_overrides_json: parseJsonColumn(row.design_overrides_json),
    address_validation_enabled: row.address_validation_enabled !== 0,
    ...(display_mode != null && { display_mode }),
    ...(continue_timing_json != null && { continue_timing: parseObjectColumn(continue_timing_json) }),
    ...(dyn_json != null && { dyn: parseObjectColumn(dyn_json) }),
  } satisfies LeadgenSectionApi;
}

function availableOfferRowToApi(row: LeadgenSectionAvailableOfferRow): Record<string, unknown> {
  return { ...row, selected: row.selected !== 0 };
}

// §8.5 Row-vs-API split: the API shape uses the §12.11 stable snake_case names
// (output_value_map / value_transform) with the JSON columns PARSED — never the
// DB `_json` column names. Emitting the `_json` names here caused the read shape
// to diverge from the write shape (parseAnswerMaps reads output_value_map /
// value_transform), so any read-modify-write silently wiped the per-Offer value
// map + transform. Read and write now share one key vocabulary end-to-end.
function answerMapRowToApi(row: LeadgenSectionAnswerMapRow): LeadgenSectionAnswerMapApi {
  const { output_value_map_json, transform_json, ...rest } = row;
  return {
    ...rest,
    output_value_map: parseObjectColumn(output_value_map_json),
    value_transform: parseTransformColumn(transform_json),
    required_for_offer: row.required_for_offer !== 0,
  };
}

// The parsed content components (defensive: a corrupt content_json yields []).
function parseComponents(contentJson: string): LeadgenSectionContent {
  const parsed = parseJsonColumn(contentJson);
  if (isRecord(parsed) && Array.isArray(parsed["components"])) {
    return { components: parsed["components"] as LeadgenSectionContent["components"] };
  }
  return { components: [] };
}

function countQuestions(content: LeadgenSectionContent): number {
  // A "question" is any component that carries an internal_field or is a
  // multi-field question (name/address) — i.e. it collects an answer. §8.5:
  // counted over the flattened projection so nested questions count too
  // (containers carry no internal_field and are excluded by construction).
  return flattenComponents(content.components).filter(
    (n) =>
      isRecord(n) &&
      (typeof (n as { internal_field?: unknown }).internal_field === "string" ||
        (n as { type?: unknown }).type === "NameFieldsGroup" ||
        (n as { type?: unknown }).type === "AddressAutocompleteQuestion"),
  ).length;
}

// ---------------------------------------------------------------------------
// Offer schema info loader (injected into the pure sections.ts checks)
// ---------------------------------------------------------------------------

interface OfferRefRow {
  id: number;
  public_id: string;
  status: string;
  activity: string;
  vertical: string;
  active_payload_schema_id: number | null;
}

// Extract (field path → node type) + required field paths from a parsed
// payload schema_json (the §11.5 flat-node shape). Defensive against corrupt
// stored JSON.
function schemaFieldInfo(schemaJson: string | null): {
  fieldTypes: Map<string, LeadgenPayloadNodeType>;
  requiredFieldPaths: string[];
} {
  const fieldTypes = new Map<string, LeadgenPayloadNodeType>();
  const requiredFieldPaths: string[] = [];
  const parsed = parseJsonColumn(schemaJson);
  if (isRecord(parsed) && isRecord(parsed["root"]) && Array.isArray(parsed["root"]["children"])) {
    for (const node of parsed["root"]["children"]) {
      if (!isRecord(node)) continue;
      const path = node["path"];
      const type = node["type"];
      if (typeof path !== "string" || typeof type !== "string" || !PAYLOAD_NODE_TYPES.has(type)) continue;
      fieldTypes.set(path, type as LeadgenPayloadNodeType);
      // OWNER DEFECT 2026-08-12: "a user mapped field per offer for a certain
      // question and got this error" — the Section showed every mapping complete
      // and the banner still read "Blocked from publish · 4 required mappings
      // missing". This line was why: it counted EVERY required node, including
      // static / macro / computed / token ones. Those are filled by the payload
      // itself, no question can ever map them, so they demanded mappings that
      // could never exist and blocked publish forever. A required field is a
      // required MAPPING only when its source is "answer" — the same rule the
      // studio's own per-Offer counter always used (offerLiveState reads
      // answer_fields), which is why the two disagreed.
      if (node["required"] === true && node["source"] === "answer") requiredFieldPaths.push(path);
    }
  }
  return { fieldTypes, requiredFieldPaths };
}

async function readPayloadSchemas(db: D1Database, schemaIds: readonly number[]) {
  const schemaById = new Map<number, { public_id: string; schema_json: string | null }>();
  for (const ids of chunk([...new Set(schemaIds)])) {
    if (ids.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT id, public_id, schema_json FROM leadgen_offer_payload_schemas WHERE id IN (${ids
          .map(() => "?")
          .join(",")})`,
      )
      .bind(...ids)
      .all<{ id: number; public_id: string; schema_json: string | null }>();
    for (const row of rows.results ?? []) {
      schemaById.set(row.id, { public_id: row.public_id, schema_json: row.schema_json });
    }
  }
  return schemaById;
}

// Build the injected Map<offer_id, OfferSchemaInfo> for a set of numeric offer
// ids. Reads the offers + their ACTIVE payload schema_json. Chunked at 80 to
// respect the D1 100-binding limit.
async function loadOfferSchemas(
  db: D1Database,
  offerIds: readonly number[],
): Promise<Map<number, OfferSchemaInfo>> {
  const out = new Map<number, OfferSchemaInfo>();
  const unique = [...new Set(offerIds)];
  if (unique.length === 0) return out;

  const offers: OfferRefRow[] = [];
  for (const ids of chunk(unique)) {
    if (ids.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT id, public_id, status, activity, vertical, active_payload_schema_id
         FROM leadgen_offers WHERE id IN (${ids.map(() => "?").join(",")})`,
      )
      .bind(...ids)
      .all<OfferRefRow>();
    for (const row of rows.results ?? []) offers.push(row);
  }

  // Load each referenced active schema's field info.
  const schemaIds = offers
    .map((o) => o.active_payload_schema_id)
    .filter((v): v is number => typeof v === "number");
  const schemaById = await readPayloadSchemas(db, schemaIds);

  for (const offer of offers) {
    const schema =
      offer.active_payload_schema_id !== null ? schemaById.get(offer.active_payload_schema_id) : undefined;
    const info = schema !== undefined ? schemaFieldInfo(schema.schema_json) : { fieldTypes: new Map(), requiredFieldPaths: [] };
    out.set(offer.id, {
      status: offer.status,
      activity: offer.activity,
      vertical: offer.vertical,
      active_schema_id: offer.active_payload_schema_id,
      active_schema_public_id: schema?.public_id ?? null,
      fieldTypes: info.fieldTypes,
      requiredFieldPaths: info.requiredFieldPaths,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Authored answer-map parsing (the editor's mapping-grid rows)
// ---------------------------------------------------------------------------

interface ParsedAnswerMaps {
  edges: LeadgenAnswerMapEdge[];
  explicitOfferIds?: Set<number>;
  selectedOfferIds: Set<number>;
  errors: FieldErrors;
  // P2 review-round: non-blocking §3.6 Problem-shaped warnings (currently
  // just the formatPhone x phone_format incoherence check below) — rides
  // the SAME problems[] the section save response already carries (FIX 5,
  // 03 §3.6), never a new response key.
  warnings: Problem[];
}

// P2 adversarial review: props.phone_format (content-schema.ts, Round-4
// A-6b) lets an author accept e164_intl/il/custom phone shapes, but the
// answer-map value_transform step `formatPhone` (payload.ts
// transformFormatPhone) hard-requires exactly 10 NANP digits and silently
// drops (returns undefined for) anything else — a lead's phone answer
// validated under a non-NANP format vanishes from the dispatched payload
// with NO signal to the author. absent/'nanp' is the coherent pairing;
// anything else (a preset string OR a {custom:{...}} object) warns, never
// blocks (the combination exists in shipped content already).
function phoneFormatIncoherenceWarning(node: Record<string, unknown>, path: string): Problem | null {
  const props = isRecord(node["props"]) ? node["props"] : {};
  const phoneFormat = props["phone_format"];
  if (phoneFormat === undefined || phoneFormat === null || phoneFormat === "nanp") return null;
  // Rework M8 (§6.9): a MASK phone format is COHERENT with the US-only
  // formatPhone transform iff it collects exactly 10 digits (NANP). S2.1 exposed
  // digit_count via parsePhoneMaskPattern (the single grammar source) — a
  // 10-digit mask (e.g. the default "(3) 3-4") pairs cleanly, so it does NOT
  // warn; any other digit_count would be silently dropped by transformFormatPhone
  // exactly like a non-NANP preset, so it still warns. Preset strings
  // (e164_intl/il) and the legacy {custom:{regex}} shape keep warning below.
  if (isRecord(phoneFormat) && isRecord(phoneFormat["mask"])) {
    const parsed = parsePhoneMaskPattern((phoneFormat["mask"] as Record<string, unknown>)["pattern"]);
    if (parsed !== null && parsed.digit_count === 10) return null;
  }
  return {
    path,
    scope: "mapping",
    severity: "warning",
    message:
      "This field uses an international phone format, but the offer mapping applies a US-only phone transform — the phone may be dropped from the lead. Align the format or the transform.",
  };
}

function parseTransformSteps(raw: unknown, key: string, errors: FieldErrors): LeadgenTransformStep[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    errors[key] = "Value transform must be an array of steps";
    return null;
  }
  const steps: LeadgenTransformStep[] = [];
  for (const step of raw) {
    if (!isRecord(step) || typeof step["kind"] !== "string" || !TRANSFORM_KINDS.has(step["kind"])) {
      errors[key] = "value_transform contains an unknown step";
      return null;
    }
    if (step["kind"] === "mapEnum" && !isRecord(step["map"])) {
      errors[key] = "mapEnum step requires a map object";
      return null;
    }
    if (step["kind"] === "formatDate" && (typeof step["format"] !== "string" || step["format"].trim() === "")) {
      errors[key] = "formatDate step requires a format string";
      return null;
    }
    steps.push(step as unknown as LeadgenTransformStep);
  }
  return steps;
}

async function readOfferIdsByPublicId(db: D1Database, publicIds: readonly string[]): Promise<Map<string, number>> {
  const offerIds = new Map<string, number>();
  for (const ids of chunk(publicIds)) {
    const rows = await db
      .prepare(`SELECT id, public_id FROM leadgen_offers WHERE public_id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .all<{ id: number; public_id: string }>();
    for (const row of rows.results ?? []) offerIds.set(row.public_id, row.id);
  }
  return offerIds;
}

// Parse the body's `answer_maps[]` (+ optional `selected_offers[]`), resolving
// each edge's offer reference (numeric id OR lgo_ public id) to the numeric id.
// Content-node defaults fill an omitted question_key / internal_field /
// answer_type. Structural errors are field-keyed by edge index.
async function parseAnswerMaps(
  db: D1Database,
  body: Record<string, unknown>,
  content: LeadgenSectionContent,
): Promise<ParsedAnswerMaps> {
  const errors: FieldErrors = {};
  const warnings: Problem[] = [];
  const rawMaps = body["answer_maps"];
  const nodesByQuestionId = new Map<string, Record<string, unknown>>();
  // OWNER 2026-09-28: the keys each question really records (answers.ts
  // fieldsOf), to keep an edge off a key no visitor ever records.
  const answerKeyClaims = collectAnswerKeyClaims(content.components);
  // §8.5: mappable questions come from the flattened projection — an edge may
  // bind to a question nested inside a layout container; container nodes
  // themselves are not mappable (they never appear in the flattened list).
  for (const node of flattenComponents(content.components)) {
    if (isRecord(node) && typeof node["question_id"] === "string") {
      nodesByQuestionId.set(node["question_id"], node);
    }
  }

  // Resolve every referenced offer (numeric or public) to a numeric id.
  const publicRefs = new Set<string>();
  const rawList = Array.isArray(rawMaps) ? rawMaps : [];
  for (const item of rawList) {
    if (!isRecord(item)) continue;
    const ref = item["offer_id"] ?? item["offer_public_id"];
    if (typeof ref === "string" && isPublicId("offer", ref)) publicRefs.add(ref);
  }
  const rawSelected = body["selected_offers"];
  if (Array.isArray(rawSelected)) {
    for (const ref of rawSelected) {
      if (typeof ref === "string" && isPublicId("offer", ref)) publicRefs.add(ref);
    }
  }
  const offerIdByPublicId = await readOfferIdsByPublicId(db, [...publicRefs]);

  const edges: LeadgenAnswerMapEdge[] = [];
  if (rawMaps !== undefined && !Array.isArray(rawMaps)) {
    errors["answer_maps"] = "Answer maps must be an array";
  }
  rawList.forEach((item, index) => {
    const base = `answer_maps[${index}]`;
    if (!isRecord(item)) {
      errors[base] = "Each answer map must be an object";
      return;
    }
    const questionId = trimmedString(item["question_id"]);
    if (questionId === null) {
      errors[`${base}.question_id`] = "Question ID is required";
      return;
    }
    const node = nodesByQuestionId.get(questionId);
    if (node === undefined) {
      errors[`${base}.question_id`] = `Question ID '${questionId}' is not a component in the Section content`;
      return;
    }

    // offer reference → numeric id.
    let offerId: number | null = null;
    const ref = item["offer_id"] ?? item["offer_public_id"];
    if (typeof ref === "number" && Number.isInteger(ref)) offerId = ref;
    else if (typeof ref === "string" && isPublicId("offer", ref)) offerId = offerIdByPublicId.get(ref) ?? null;
    if (offerId === null) {
      errors[`${base}.offer_id`] = "Offer ID must be a numeric id or an lgo_ public id for an existing Offer";
      return;
    }

    const fieldPath = trimmedString(item["offer_payload_field_path"]);
    if (fieldPath === null) {
      errors[`${base}.offer_payload_field_path`] = "Offer payload field path is required";
      return;
    }
    const providerType = trimmedString(item["provider_expected_type"]);
    if (providerType === null || !PAYLOAD_NODE_TYPES.has(providerType)) {
      errors[`${base}.provider_expected_type`] =
        "Provider expected type must be one of string|number|boolean|enum|object|array";
      return;
    }

    // Primary key names are the §12.11 API names (output_value_map /
    // value_transform); the DB `_json` column names are accepted defensively as
    // aliases so a legacy client resending the raw column shape still round-trips
    // (B1 read/write key-consistency safety net).
    const rawOutputValueMap = item["output_value_map"] ?? item["output_value_map_json"];
    let outputValueMap: Record<string, unknown> | null = null;
    if (rawOutputValueMap !== undefined && rawOutputValueMap !== null) {
      if (!isRecord(rawOutputValueMap)) {
        errors[`${base}.output_value_map`] = "Output value map must be an object";
        return;
      }
      outputValueMap = rawOutputValueMap;
    }
    const transform = parseTransformSteps(
      item["value_transform"] ?? item["transform_json"],
      `${base}.value_transform`,
      errors,
    );
    if (errors[`${base}.value_transform`] !== undefined) return;

    // P2 review-round: formatPhone x a non-NANP phone_format is a silent
    // lead-drop, never a save-blocker (the combination exists in shipped
    // content already) — warn, don't reject.
    // X09: formatPhoneE164 ("Phone with country code") is US-only too.
    if (transform !== null && transform.some((step) => step.kind === "formatPhone" || step.kind === "formatPhoneE164")) {
      const warning = phoneFormatIncoherenceWarning(node, `${base}.value_transform`);
      if (warning !== null) warnings.push(warning);
    }

    // F18 (owner decision Q4): "Send as: Name / ID" for a Vehicle database
    // question. The Studio writes "id" for ID and leaves the key out for Name;
    // anything other than "id" reads as the default (the name, stored NULL).
    // Kept as saved on any question (inert unless the question uses the
    // vehicle database), so a Source switched to Typed choices and back keeps
    // the operator's pick.
    const sendAs: "id" | null = item["send_as"] === "id" ? "id" : null;

    // Defaults from the content node fill omitted fields.
    const questionKey =
      trimmedString(item["question_key"]) ??
      (typeof node["question_key"] === "string" ? node["question_key"] : questionId);
    let internalField =
      trimmedString(item["internal_field"]) ??
      (typeof node["internal_field"] === "string" ? node["internal_field"] : "");
    let answerType =
      trimmedString(item["answer_type"]) ??
      (typeof node["answer_type"] === "string" ? node["answer_type"] : "string");
    // OWNER 2026-09-28 — an edge on a key its question never records fills
    // nothing (section 25's Address records "address_zip"; its edges said
    // "address"). A question recording exactly ONE key gets that key.
    if (internalField !== "") {
      const recorded = answerFieldsOf(
        node as unknown as LeadgenComponentNode,
        foreignAnswerKeysIn(answerKeyClaims, node as unknown as LeadgenComponentNode),
      );
      if (recorded.length === 1 && !recorded.some((spec) => spec.field === internalField)) {
        internalField = recorded[0]!.field;
        answerType = recorded[0]!.answerType;
      }
    }

    edges.push({
      question_id: questionId,
      question_key: questionKey,
      internal_field: internalField,
      answer_type: answerType,
      offer_id: offerId,
      offer_payload_field_path: fieldPath,
      provider_expected_type: providerType,
      output_value_map: outputValueMap,
      value_transform: transform,
      required_for_offer: item["required_for_offer"] === true,
      default_value: typeof item["default_value"] === "string" ? item["default_value"] : null,
      fallback_value: typeof item["fallback_value"] === "string" ? item["fallback_value"] : null,
      send_as: sendAs,
    });
  });

  // Optional explicit selection set (offers picked but perhaps not yet mapped).
  const selectedOfferIds = new Set<number>();
  if (Array.isArray(rawSelected)) {
    for (const item of rawSelected) {
      if (typeof item === "number" && Number.isInteger(item)) selectedOfferIds.add(item);
      else if (typeof item === "string" && isPublicId("offer", item)) {
        const resolved = offerIdByPublicId.get(item);
        if (resolved !== undefined) selectedOfferIds.add(resolved);
      }
    }
  }
  const explicitOfferIds = rawSelected === undefined ? undefined : new Set(selectedOfferIds);
  // Every mapped offer is implicitly selected.
  for (const edge of edges) selectedOfferIds.add(edge.offer_id);

  return { edges, explicitOfferIds, selectedOfferIds, errors, warnings };
}

// ---------------------------------------------------------------------------
// content_html render (Stage-A funnel presets)
// ---------------------------------------------------------------------------

// v2.5 03 §3.4: the persisted content_html renders through the SAME
// sectionCtx contract as serve/preview — a BOUND QuestionHeadline/Subheadline
// node persists the Section's canonical column text (so a headline_text edit
// re-renders content_html with the new text on save), continue_mode threads
// the §11.5 ownership, and design_overrides_json applies as layer 4. No frame
// context in Phase A (content_html is funnel-agnostic; placement is a
// composition-time concern). Legacy content (no bound nodes, no overrides)
// renders byte-identically.
// F18: a Vehicle database question renders from the live vehicle list, with
// its usual fallback when the list is unavailable.
async function renderContentHtml(c: AdminContext, value: Pick<LeadgenSectionInput,
  "content" | "headline_text" | "subheadline_text" | "continue_mode" | "design_overrides_json">): Promise<string> {
  const vehicle = await loadVehicleRenderData(c.env, value.content.components);
  const ctx: LeadgenSectionRenderCtx = {
    headline_text: value.headline_text,
    subheadline_text: value.subheadline_text,
    continue_mode: value.continue_mode,
    design_overrides: parseSectionDesignOverrides(value.design_overrides_json),
  };
  if (vehicle) ctx.vehicle = vehicle;
  return renderSectionComponents(value.content.components, getFunnelDesign(null), ctx);
}

// ---------------------------------------------------------------------------
// Derived-index write statements (§12.1)
// ---------------------------------------------------------------------------

type SectionIdRef = { id: number } | { publicId: string };

function availableOfferInsert(
  db: D1Database,
  ref: SectionIdRef,
  row: RebuildResult["availableOffers"][number],
): D1PreparedStatement {
  const cols = "(section_id, offer_id, selected, mapping_state, required_fields_total, required_fields_mapped)";
  if ("id" in ref) {
    return db
      .prepare(`INSERT INTO leadgen_section_available_offers ${cols} VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(ref.id, row.offer_id, row.selected ? 1 : 0, row.mapping_state, row.required_fields_total, row.required_fields_mapped);
  }
  return db
    .prepare(
      `INSERT INTO leadgen_section_available_offers ${cols} VALUES ((SELECT id FROM leadgen_sections WHERE public_id = ?), ?, ?, ?, ?, ?)`,
    )
    .bind(ref.publicId, row.offer_id, row.selected ? 1 : 0, row.mapping_state, row.required_fields_total, row.required_fields_mapped);
}

// Update an edited binding in its original slot. Competing bindings are read
// in ascending id order (leadgen/answer-bindings.ts), including when they
// belong to different questions in the same section.
function answerMapWrites(
  db: D1Database,
  ref: SectionIdRef,
  row: RebuildResult["answerMaps"][number],
  previous?: AnswerMapRowWithSendAs,
): D1PreparedStatement[] {
  if (row.payload_schema_id === null || row.payload_schema_public_id === null) return [];
  const fields = {
    question_id: row.question_id,
    question_key: row.question_key,
    internal_field: row.internal_field,
    answer_type: row.answer_type,
    offer_id: row.offer_id,
    payload_schema_id: row.payload_schema_id,
    payload_schema_public_id: row.payload_schema_public_id,
    offer_payload_field_path: row.offer_payload_field_path,
    provider_expected_type: row.provider_expected_type,
    output_value_map_json: row.output_value_map === null ? null : JSON.stringify(row.output_value_map),
    transform_json: row.value_transform === null ? null : JSON.stringify(row.value_transform),
    required_for_offer: Number(row.required_for_offer),
    default_value: row.default_value,
    fallback_value: row.fallback_value,
    mapping_status: row.mapping_status,
    validation_status: row.validation_status,
    // A database predating 0069 has no send_as column. Address it only
    // when setting ID or clearing an existing ID setting.
    ...((row.send_as === "id" || previous?.send_as === "id") && { send_as: row.send_as ?? null }),
  };
  const columns = Object.keys(fields) as (keyof typeof fields)[];
  if (previous) {
    const changed = columns.filter(key => {
      if (key === "output_value_map_json") return !sameJsonValue(row.output_value_map, parseObjectColumn(previous[key]));
      if (key === "transform_json") return !sameJsonValue(row.value_transform, parseTransformColumn(previous[key]));
      return fields[key] !== previous[key];
    });
    if (!changed.length) return [];
    return [db.prepare(`UPDATE leadgen_section_answer_maps SET ${changed.map(key => key + " = ?").join(", ")}
      WHERE section_id = ? AND id = ?`).bind(...changed.map(key => fields[key]), previous.section_id, previous.id)];
  }
  const sectionId = "id" in ref ? "?" : "(SELECT id FROM leadgen_sections WHERE public_id = ?)";
  return [db.prepare(`INSERT INTO leadgen_section_answer_maps (public_id, section_id, ${columns.join(", ")})
    VALUES (?, ${sectionId}, ${columns.map(() => "?").join(", ")})`)
    .bind(mintPublicId("answer_field_map"), "id" in ref ? ref.id : ref.publicId, ...Object.values(fields))];
}

// ---------------------------------------------------------------------------
// GET /sections — list + §9.3 filters + derived counts + pager
// ---------------------------------------------------------------------------

type SectionListRow = LeadgenSectionRow & {
  mapped_offer_count: number;
  invalid_offer_count: number;
  incomplete_offer_count: number;
};

// The overall completeness badge (§9.3 "mapping-completeness badge"): worst
// state across the Section's mapped Offers.
function overallCompleteness(row: SectionListRow): "complete" | "incomplete" | "invalid" | "none" {
  if (row.mapped_offer_count === 0) return "none";
  if (row.invalid_offer_count > 0) return "invalid";
  if (row.incomplete_offer_count > 0) return "incomplete";
  return "complete";
}

export async function listSectionsHandler(c: AdminContext): Promise<Response> {
  const search = c.req.query("search")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const vertical = c.req.query("vertical")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";
  const used = c.req.query("used") ?? "";

  if (used !== "" && used !== "live" && used !== "none") {
    return c.json({ error: "Validation failed", fields: { used: "used must be one of live|none" } }, 400);
  }
  if (status !== "" && !(SECTION_STATUSES as readonly string[]).includes(status)) {
    return c.json(
      { error: "Validation failed", fields: { status: `status must be one of ${SECTION_STATUSES.join("|")}` } },
      400,
    );
  }

  const like = `%${escapeLike(search)}%`;
  const filters: FilterCondition[] = [
    {
      when: search !== "",
      clause: "(section_name LIKE ? ESCAPE '\\' OR headline_text LIKE ? ESCAPE '\\')",
      params: [like, like],
    },
    { when: activity !== "", clause: "activity = ?", params: [activity] },
    { when: vertical !== "", clause: "vertical = ?", params: [vertical] },
    { when: status !== "", clause: "status = ?", params: [status] },
  ];
  if (used !== "") {
    const includeSettings = await hasSectionQuoteSettings(c.env.DB);
    const usageClause = used === "live"
      ? `EXISTS (SELECT 1 ${liveSectionFunnelsFromSql("s.id", includeSettings)})`
      : unusedSectionSql("s.id", includeSettings);
    filters.push({ when: true, clause: usageClause, params: [] });
  }
  const { clause, params } = buildWhereClause(filters);
  const { page, pageSize, offset } = parsePaging(c);

  const rows = await c.env.DB.prepare(
    `SELECT s.*,
        (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id) AS mapped_offer_count,
        (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state = 'invalid') AS invalid_offer_count,
        (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state IN ('incomplete','selected')) AS incomplete_offer_count
     FROM leadgen_sections s WHERE ${clause}
     ORDER BY s.updated_at DESC, s.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<SectionListRow>();
  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM leadgen_sections s WHERE ${clause}`)
    .bind(...params)
    .first<{ n: number }>();
  const total = Number(totalRow?.n ?? 0);

  return c.json({
    items: (rows.results ?? []).map((row) => {
      const content = parseComponents(row.content_json);
      return {
        ...sectionRowToApi(row),
        question_count: countQuestions(content),
        mapped_offer_count: Number(row.mapped_offer_count ?? 0),
        completeness: overallCompleteness(row),
      };
    }),
    paging: buildPaging(page, pageSize, total),
  });
}

// ---------------------------------------------------------------------------
// The shared SAVE core (create + patch)
// ---------------------------------------------------------------------------

type DynamicSectionColumns = Pick<LeadgenSectionRow, "display_mode" | "continue_timing_json" | "dyn_json">;

function hasButtonTimingFields(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (Object.hasOwn(value, "part") || Object.hasOwn(value, "until"));
}

function parseDynamicSectionFields(
  body: Record<string, unknown>, errors: FieldErrors, content?: LeadgenSectionContent,
): DynamicSectionColumns {
  const columns: DynamicSectionColumns = {};
  function addIssues(base: string, issues: DynIssue[]): void {
    for (const issue of issues) {
      const path = issue.path ? `${base}.${issue.path}` : base;
      errors[path] = errors[path] ? `${errors[path]} ${issue.message}` : issue.message;
    }
  }
  const mode = body.display_mode;
  if (mode !== undefined) {
    const field = dynSectionFields().find(def => def.key === "display_mode");
    if (field) addIssues("display_mode", field.validate(mode));
    else if (mode !== "popup" && mode !== "screen") {
      errors.display_mode = 'Choose "screen" or "popup" for the display mode.';
    }
    if (!errors.display_mode && typeof mode === "string") columns.display_mode = mode === "screen" ? null : mode;
  }
  // The quote owns the assignment. A library save can check its shape without selecting a funnel.
  if (body.header !== undefined) addIssues("header", validateHeaderArea(body.header));
  if (body.continue_timing !== undefined) {
    const timing = body.continue_timing;
    if (timing === null || isRecord(timing)) {
      columns.continue_timing_json = timing === null ? null : JSON.stringify(timing);
    } else {
      errors.continue_timing = "Continue timing must be an object. Use null to clear it.";
    }
    if (timing !== null) {
      if (hasButtonTimingFields(timing)) {
        const field = dynSectionFields().find(def => def.key === "continue_timing");
        if (field) addIssues("continue_timing", field.validate(timing));
        if (typeof timing.part === "string" && content && !flattenComponents(content.components).some(node => node.question_id === timing.part)) {
          errors["continue_timing.part"] = "Choose a part on this screen.";
        }
      }
      for (const validator of dynContinueTimingValidators()) {
        addIssues("continue_timing", validator.validate(timing));
      }
    }
  }
  if (body.dyn !== undefined) {
    if (!isRecord(body.dyn)) {
      errors.dyn = "Dynamic section settings must be an object.";
    } else {
      for (const [key, value] of Object.entries(body.dyn)) {
        if (key === "display_mode" && value === "header") {
          errors["dyn.display_mode"] = "Save the header as the section’s display mode.";
          continue;
        }
        if (key === "continue_timing" && hasButtonTimingFields(value)) {
          errors["dyn.continue_timing"] = "Save these button settings in the section’s continue timing.";
          continue;
        }
        const field = dynSectionFields().find(def => def.key === key);
        if (!field) {
          errors[`dyn.${key}`] = `Unknown dynamic section setting "${key}".`;
          continue;
        }
        addIssues(`dyn.${key}`, field.validate(value));
      }
      columns.dyn_json = Object.keys(body.dyn).length ? JSON.stringify(body.dyn) : null;
    }
  }
  return columns;
}

// Omitted settings keep their stored bytes, including on a concurrent scalar PATCH.
// Legacy saves do not need to address any of the optional 0084 columns.
function dynamicSectionWrites(db: D1Database, publicId: string, columns: DynamicSectionColumns): D1PreparedStatement[] {
  const { display_mode, continue_timing_json, dyn_json } = columns;
  if (display_mode === undefined && continue_timing_json === undefined && dyn_json === undefined) return [];
  return [db.prepare(`UPDATE leadgen_sections SET
    display_mode = CASE WHEN ? THEN ? ELSE display_mode END,
    continue_timing_json = CASE WHEN ? THEN ? ELSE continue_timing_json END,
    dyn_json = CASE WHEN ? THEN ? ELSE dyn_json END
    WHERE public_id = ?`).bind(
    Number(display_mode !== undefined), display_mode ?? null,
    Number(continue_timing_json !== undefined), continue_timing_json ?? null,
    Number(dyn_json !== undefined), dyn_json ?? null, publicId,
  )];
}

type SaveOutcome = { errors: FieldErrors } | {
  value: LeadgenSectionInput & DynamicSectionColumns;
  parsed: ParsedAnswerMaps;
  matched: ReturnType<typeof matchAnswerMaps>;
  offerSchemas: Map<number, OfferSchemaInfo>;
  problems: ReturnType<typeof validateSection>["problems"];
};

function pausedOfferWarning(path: string): Problem {
  return {
    path, scope: "mapping", severity: "warning",
    message: "This offer is paused — it receives nothing until you turn it back on.",
  };
}

/** Destinations that were deleted: a visitor would get stuck there. A new one is refused. One the part already had is
 *  only named after the save, so that it doesn't stop every other edit of the section. */
async function missingDestinations(db: D1Database, content: LeadgenSectionContent, before?: unknown): Promise<{ refused: FieldErrors; kept: Problem[] }> {
  const uses = destinationsOf(content.components);
  if (!uses.length) return { refused: {}, kept: [] };
  const found = await db.prepare("SELECT public_id FROM leadgen_sections WHERE public_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify([...new Set(uses.map(use => use.id))])).all<{ public_id: string }>();
  const there = new Set(found.results.map(row => row.public_id));
  const stored = destinationsOf(isRecord(before) ? before.components : undefined);
  const held = (use: (typeof uses)[number]) => stored.some(old => sameDestination(old, use));
  const missing = uses.filter(use => !there.has(use.id));
  return {
    refused: Object.fromEntries(missing.filter(use => !held(use)).map(use => [`content.${use.path}`, use.says])),
    kept: missing.filter(held).map(use => ({ path: use.path, scope: "component", severity: "warning", message: use.says })),
  };
}

// Both create and PATCH validate the whole submitted graph before any writes.
async function prepareSave(
  c: AdminContext, body: Record<string, unknown>, stored: StoredSectionMappings = { answerMaps: [], availableOffers: [] }, before?: unknown,
  existing?: LeadgenSectionRow,
): Promise<SaveOutcome> {
  ensureDynamicRegistered();
  const { errors, value, problems } = validateSection(body, before);
  const dyn = parseDynamicSectionFields(body, errors, value?.content);
  if (value === null || Object.keys(errors).length > 0) {
    return { errors };
  }

  const parsed = await parseAnswerMaps(c.env.DB, body, value.content);
  const mergedErrors: FieldErrors = { ...parsed.errors };
  if (Object.keys(mergedErrors).length > 0) {
    return { errors: mergedErrors };
  }

  const matched = matchAnswerMaps((body.answer_maps ?? []) as Record<string, unknown>[], parsed.edges, stored);
  const nameNow = existing && matched.maps.length ? currentAnswerKey(parseComponents(existing.content_json), value.content) : null;
  const previouslyMapped = new Set(stored.answerMaps.map(row => row.offer_id));
  const previouslySelected = new Set(stored.availableOffers.filter(row => row.selected).map(row => row.offer_id));
  const offerIds = new Set(parsed.selectedOfferIds);
  // A PATCH that omits selected_offers also keeps the stored, unmapped selections.
  if (parsed.explicitOfferIds === undefined) {
    for (const id of previouslySelected) {
      if (!previouslyMapped.has(id)) offerIds.add(id);
    }
  }
  const offerSchemas = await loadOfferSchemas(c.env.DB, [...offerIds]);
  const retainedPausedMaps = new Set<number>();
  const warnedOffers = new Set<number>();
  for (const [index, map] of matched.maps.entries()) {
    const { input, previous } = map;
    // A link made before renaming in the same PATCH still has the old answer key.
    map.carriedKey = nameNow ? nameNow(previous ?? input, input) : null;
    // The same stored row must still connect the same answer and destination.
    // Reusing its id for a different binding is a new mapping.
    if (previous && offerSchemas.get(input.offer_id)?.status === "paused" &&
        input.offer_id === previous.offer_id && input.offer_payload_field_path === previous.offer_payload_field_path &&
        input.question_id === previous.question_id && (input.internal_field === previous.internal_field || input.internal_field === map.carriedKey)) {
      retainedPausedMaps.add(index);
      warnedOffers.add(input.offer_id);
      problems.push(pausedOfferWarning(`answer_maps[${index}].offer_id`));
    }
  }

  // §12.4: block mapping into an archived / mismatched / schema-less Offer.
  const refErrors = validateMappingReferences(
    { activity: value.activity, vertical: value.vertical },
    parsed.edges,
    offerSchemas,
    retainedPausedMaps,
  );
  // Also block SELECTING an offer that mismatches the Section activity/vertical
  // or is archived (a selected-but-unmapped offer still surfaces in the index).
  for (const offerId of offerIds) {
    const info = offerSchemas.get(offerId);
    const path = `selected_offers.${offerId}`;
    const retainedPaused = info?.status === "paused" && (previouslySelected.has(offerId) || previouslyMapped.has(offerId));
    if (retainedPaused && !warnedOffers.has(offerId)) problems.push(pausedOfferWarning(path));
    if (!parsed.selectedOfferIds.has(offerId)) continue;
    if (info === undefined) {
      refErrors[path] = `unknown offer id ${offerId}`;
    } else if (info.status !== "active" && !retainedPaused) {
      refErrors[path] = `offer is ${info.status} — only active Offers can be selected`;
    } else if (info.activity !== value.activity || info.vertical !== value.vertical) {
      refErrors[path] = "offer activity/vertical does not match the Section";
    }
  }
  if (Object.keys(refErrors).length > 0) {
    return { errors: refErrors };
  }

  // P2 review-round: the answer-map warnings (formatPhone x phone_format
  // incoherence) ride the SAME problems[] the content-validator warnings
  // already use — one non-blocking-warning surface, never a second key.
  return {
    parsed,
    matched,
    offerSchemas,
    value: { ...value, ...dyn },
    problems: [...problems, ...parsed.warnings],
  };
}

// ---------------------------------------------------------------------------
// POST /sections — create (§12.1)
// ---------------------------------------------------------------------------

async function existingCreation(c: AdminContext, publicId: string) {
  const stored = await resolveSectionRow(c.env.DB, publicId);
  if (!stored) return null;
  c.header("ETag", await sectionRevision(sectionRowToApi(stored)));
  return c.json(await sectionDetailJson(c.env.DB, stored), 200);
}

async function prepareSectionCreate(c: AdminContext, replay = false) {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const publicId = body.public_id;
  if (publicId !== undefined) {
    if (typeof publicId !== "string" || !isPublicId("section", publicId) || publicId[4]! > "7") {
      return c.json({ error: "Invalid section public id" }, 400);
    }
    if (replay) {
      const response = await existingCreation(c, publicId);
      if (response) return response;
    }
  }

  const prepared = await prepareSave(c, body);
  if ("errors" in prepared) return c.json({ error: "Validation failed", fields: prepared.errors }, 400);
  const { refused } = await missingDestinations(c.env.DB, prepared.value.content);
  if (Object.keys(refused).length) return c.json({ error: "Validation failed", fields: refused }, 400);
  return { ...prepared, publicId };
}

export async function createSectionHandler(c: AdminContext): Promise<Response> {
  const prepared = await prepareSectionCreate(c, true);
  if (prepared instanceof Response) return prepared;
  const { value, parsed, offerSchemas } = prepared;
  const rebuild = rebuildDerivedIndexes({
    content: value.content, answerMaps: parsed.edges, offerSchemas, selectedOfferIds: parsed.selectedOfferIds,
  });

  const publicId = prepared.publicId ?? mintPublicId("section");
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_sections
         (public_id, section_name, activity, vertical, headline_text, subheadline_text, image_json,
          content_json, content_html, continue_mode, design_overrides_json, address_validation_enabled, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      publicId,
      value.section_name,
      value.activity,
      value.vertical,
      value.headline_text,
      value.subheadline_text,
      value.image_json,
      value.content_json,
      await renderContentHtml(c, value),
      value.continue_mode,
      value.design_overrides_json,
      value.address_validation_enabled ? 1 : 0,
      value.status,
      null,
    ),
    ...rebuild.availableOffers.map(row => availableOfferInsert(c.env.DB, { publicId }, row)),
    ...rebuild.answerMaps.flatMap(row => answerMapWrites(c.env.DB, { publicId }, row)),
    ...dynamicSectionWrites(c.env.DB, publicId, value),
  ];
  try {
    // The unique section insert leads the atomic batch. A concurrent retry
    // cannot repeat its derived writes when the first request wins.
    await c.env.DB.batch(statements);
  } catch (error) {
    if (prepared.publicId) {
      const response = await existingCreation(c, publicId);
      if (response) return response;
    }
    throw error;
  }

  const row = await c.env.DB.prepare("SELECT * FROM leadgen_sections WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenSectionRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  // FIX 5 (03 §3.6): the success response carries the save's non-blocking
  // validation problems (frame_scope_component / duplicate_continue) so the
  // editor can surface them inline — the save itself is unaffected.
  c.header("ETag", await sectionRevision(sectionRowToApi(row)));
  return c.json({ ...(await sectionDetailJson(c.env.DB, row)), problems: prepared.problems }, 201);
}

createSectionHandler.checkSave = async function (c: AdminContext): Promise<Response> {
  const prepared = await prepareSectionCreate(c);
  return prepared instanceof Response ? prepared : c.json({ ok: true });
};

// ---------------------------------------------------------------------------
// GET /sections/:id — detail (+ available offers, answer maps, validation)
// ---------------------------------------------------------------------------

async function readAvailableOffers(db: D1Database, sectionId: number): Promise<LeadgenSectionAvailableOfferRow[]> {
  const rows = await db
    .prepare("SELECT * FROM leadgen_section_available_offers WHERE section_id = ? ORDER BY offer_id ASC")
    .bind(sectionId)
    .all<LeadgenSectionAvailableOfferRow>();
  return rows.results ?? [];
}

async function readAnswerMaps(db: D1Database, sectionId: number): Promise<LeadgenSectionAnswerMapRow[]> {
  const rows = await db
    .prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id = ? ORDER BY id ASC")
    .bind(sectionId)
    .all<LeadgenSectionAnswerMapRow>();
  return rows.results ?? [];
}

async function readSectionMappings(db: D1Database, sectionId: number) {
  const [availableOffers, answerMaps] = await Promise.all([
    readAvailableOffers(db, sectionId), readAnswerMaps(db, sectionId),
  ]);
  return { availableOffers, answerMaps };
}

type StoredSectionMappings = Awaited<ReturnType<typeof readSectionMappings>>;

// v2.5 07 §7.3 / 12 §12.2 (DEV-55 C1 data leg): the per-Offer provider-value
// PROJECTION the Choices tab's read-only "Provider values: k/n Offers" chip
// consumes. One row per SELECTED offer — offer identity (name + public id for
// the deep link) + this Section's mapping edges for that offer keyed by
// internal_field with the edge's parsed output_value_map. Derived ENTIRELY
// from the existing mapping model (leadgen_section_answer_maps +
// leadgen_section_available_offers) — no new storage; additive response key.
async function offerValueProjection(
  db: D1Database,
  availableOffers: readonly LeadgenSectionAvailableOfferRow[],
  answerMaps: readonly LeadgenSectionAnswerMapRow[],
): Promise<Array<Record<string, unknown>>> {
  const selectedIds = availableOffers.filter((o) => o.selected !== 0).map((o) => o.offer_id);
  if (selectedIds.length === 0) return [];
  const names = new Map<number, { public_id: string; offer_name: string }>();
  for (const ids of chunk(selectedIds)) {
    if (ids.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT id, public_id, offer_name FROM leadgen_offers WHERE id IN (${ids.map(() => "?").join(",")})`,
      )
      .bind(...ids)
      .all<{ id: number; public_id: string; offer_name: string }>();
    for (const row of rows.results ?? []) names.set(row.id, { public_id: row.public_id, offer_name: row.offer_name });
  }
  return selectedIds.map((offerId) => {
    const identity = names.get(offerId);
    const fields: Record<string, unknown> = {};
    for (const edge of answerMaps) {
      if (edge.offer_id !== offerId || edge.internal_field === "") continue;
      fields[edge.internal_field] = {
        path: edge.offer_payload_field_path,
        values: parseObjectColumn(edge.output_value_map_json),
      };
    }
    return {
      offer_id: offerId,
      offer_public_id: identity?.public_id ?? null,
      offer_name: identity?.offer_name ?? String(offerId),
      fields,
    };
  });
}

async function sectionDetailJson(db: D1Database, row: LeadgenSectionRow, stored?: StoredSectionMappings): Promise<Record<string, unknown>> {
  const { availableOffers, answerMaps } = stored ?? await readSectionMappings(db, row.id);
  return {
    ...sectionRowToApi(row),
    available_offers: availableOffers.map(availableOfferRowToApi),
    answer_maps: answerMaps.map(answerMapRowToApi),
    // DEV-55 (12 §12.2): the studio SSR blob's chip data source.
    offer_values: await offerValueProjection(db, availableOffers, answerMaps),
  };
}

export async function getSectionHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  c.header("ETag", await sectionRevision(sectionRowToApi(row)));
  return c.json(await readLooksBack(c, row, await sectionDetailJson(c.env.DB, row)));
}

// S2-B4 (spec-fix1 R-a): the record the editor opens, on request only (?look_view=1: the editor page; and the reply to
// a save made from that view, X-Lg-Look-Read-Back). On a section every funnel using it runs on the newer engine, each part's mapped look
// control shows its value from the part's new key (node.look) through its row, where the part keeps none of the
// control's old fields (look/write-through.ts partReadBack). Never stored: the PATCH drops what comes back unchanged
// (writeLooksThrough). Any other reader, section, or no part look a control can show: today's reply.
async function readLooksBack(c: AdminContext, row: LeadgenSectionRow, reply: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (c.req.query("look_view") !== "1" && c.req.header("X-Lg-Look-Read-Back") !== "1") return reply;
  const shown = partReadBack(reply["content_json"]);
  if (shown === reply["content_json"] || !(await sectionOnNewerEngine(c, row))) return reply;
  // The revision is always the stored record's (the PATCH guard compares the stored row), never the view's.
  return { ...reply, content_json: shown, look_view_revision: await sectionRevision(sectionRowToApi(row)) };
}

// ---------------------------------------------------------------------------
// PATCH /sections/:id — merge-then-revalidate + derived rebuild (§12.1)
// ---------------------------------------------------------------------------

// Single-section queries bind ?1. The library correlates the same predicates to its current row.
type SectionIdSql = "?1" | "s.id";

function sectionPublicIdSql(sectionId: SectionIdSql): string {
  return sectionId === "s.id" ? "s.public_id" : "(SELECT public_id FROM leadgen_sections WHERE id = ?1)";
}

// A quote-level trigger references the section's whole, quoted public ID.
function sectionSettingsQuoteIdsSql(sectionId: SectionIdSql): string {
  const publicId = sectionPublicIdSql(sectionId);
  return `SELECT quote_id FROM leadgen_dyn_quote_settings
    WHERE instr(json, '"' || ${publicId} || '"') > 0`;
}

function unusedSectionSql(sectionId: SectionIdSql, includeSettings: boolean): string {
  const settingsGuard = includeSettings
    ? ` AND NOT EXISTS (SELECT 1 FROM leadgen_quotes WHERE id IN (${sectionSettingsQuoteIdsSql(sectionId)}))
    AND (display_mode IS NOT 'popup' OR NOT EXISTS (${namedInSectionsSql(sectionPublicIdSql(sectionId))}))`
    : "";
  return `NOT EXISTS (SELECT 1 FROM leadgen_funnel_variant_sections WHERE section_id = ${sectionId})
    AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_rules WHERE target_section_id = ${sectionId})${settingsGuard}`;
}

async function hasSectionQuoteSettings(db: D1Database): Promise<boolean> {
  return Boolean(await db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
  ).bind("leadgen_dyn_quote_settings").first());
}

// Only reachable active versions lock their own sections. Draft tests do not route visitors.
const REACHABLE_VARIANT_SQL = `(CASE WHEN EXISTS (
  SELECT 1 FROM leadgen_funnel_ab_tests ab WHERE ab.funnel_id = v.funnel_id AND ab.status = 'running'
) THEN v.traffic_allocation_bp > 0 ELSE v.id = (
  SELECT id FROM leadgen_funnel_variants WHERE funnel_id = v.funnel_id AND status = 'active'
  ORDER BY ${servedFirstSql()} LIMIT 1) END)`;

// Shared pages and rule-only pop-ups belong to every active variant of their quote.
// Before 0084 only the placement branches apply. SELECT * on the patched section
// already tells us which schema is in use.
function activeSectionVariantSql(sectionId: SectionIdSql, includeSettings: boolean, reachable = false): string {
  return `v.status = 'active' AND f.status = 'active' AND (
    (v.id IN (SELECT variant_id FROM leadgen_funnel_variant_sections WHERE section_id = ${sectionId})${reachable ? ` AND ${REACHABLE_VARIANT_SQL}` : ""})
    OR f.quote_id IN (
      SELECT quote_id FROM leadgen_funnel_variant_sections WHERE section_id = ${sectionId}
      UNION SELECT p.quote_id FROM leadgen_funnel_variant_sections fvs JOIN leadgen_funnel_pages p ON p.id = fvs.page_id
        WHERE fvs.section_id = ${sectionId} AND p.quote_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = p.id)
    )` + (includeSettings ? ` OR f.quote_id IN (${sectionSettingsQuoteIdsSql(sectionId)})` : "") + ")";
}

const SECTION_VARIANTS_SQL = async (db: D1Database, hasQuoteSettings?: boolean): Promise<string> => {
  const includeSettings = hasQuoteSettings ?? await hasSectionQuoteSettings(db);
  return `SELECT v.id FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE ${activeSectionVariantSql("?1", includeSettings)}`;
};

async function evictSectionKv(c: AdminContext, sectionId: number): Promise<void> {
  const rows = await c.env.DB.prepare(`SELECT DISTINCT sq.site_id, f.public_id
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id
    WHERE v.id IN (` + await SECTION_VARIANTS_SQL(c.env.DB) + ")")
    .bind(sectionId).all<{ site_id: string; public_id: string }>();
  await Promise.all(rows.results.map(row => evictVariantPublishKv(c.env, row.site_id, row.public_id)));
}

const SECTION_PATCH_FIELDS = [
  "section_name",
  "activity",
  "vertical",
  "headline_text",
  "subheadline_text",
  "image_json",
  "image",
  "content_json",
  "content",
  "continue_mode",
  "display_mode",
  "continue_timing",
  "dyn",
  "design_overrides_json",
  "design_overrides",
  "address_validation_enabled",
  "status",
  "answer_maps",
  "selected_offers",
] as const;

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, i) => sameJsonValue(value, right[i]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]));
}

function sameJsonColumn(input: unknown, stored: string | null): boolean {
  if (input === stored) return true;
  try {
    const submitted = typeof input === "string" ? JSON.parse(input) : input;
    return sameJsonValue(submitted, stored === null ? null : JSON.parse(stored));
  } catch {
    return false;
  }
}

function sameSectionValues(input: Record<string, unknown>, value: LeadgenSectionInput, stored: LeadgenSectionRow): boolean {
  const scalars = ["section_name", "activity", "vertical", "headline_text"] as const;
  const json = ["image_json", "content_json", "design_overrides_json"] as const;
  // Compare the submitted text before validateSection trims it. collectSection
  // sends a blank optional subheadline as null.
  return scalars.every(key => input[key] === stored[key]) &&
    (input.subheadline_text === stored.subheadline_text ||
      (input.subheadline_text === null && trimmedString(stored.subheadline_text) === null)) &&
    value.continue_mode === stored.continue_mode && value.status === stored.status &&
    value.address_validation_enabled === (stored.address_validation_enabled !== 0) &&
    json.every(key => sameJsonColumn(input[key], stored[key])) &&
    (input.display_mode === undefined || input.display_mode === (stored.display_mode ?? "screen")) &&
    (input.continue_timing === undefined || sameJsonColumn(input.continue_timing, stored.continue_timing_json ?? null)) &&
    (input.dyn === undefined || sameJsonColumn(input.dyn, stored.dyn_json ?? "{}"));
}

// Compare the submitted fields before trimming or repairing a legacy answer
// key. The parser supplies defaults, resolves Offer IDs and reads JSON aliases.
function authoredMapInput(raw: Record<string, unknown>, edge: LeadgenAnswerMapEdge): LeadgenAnswerMapEdge {
  const input = { ...edge };
  for (const key of ["question_id", "question_key", "internal_field", "answer_type",
    "offer_payload_field_path", "provider_expected_type"] as const) {
    if (typeof raw[key] === "string") input[key] = raw[key];
  }
  return input;
}

function matchAnswerMaps(raw: Record<string, unknown>[], edges: LeadgenAnswerMapEdge[], stored: StoredSectionMappings) {
  const maps = edges.map((edge, i) => ({
    edge, carriedKey: null as string | null, raw: raw[i]!, input: authoredMapInput(raw[i]!, edge), previous: undefined as AnswerMapRowWithSendAs | undefined,
  }));
  const remaining = new Map(stored.answerMaps.map(row => [row, storedAnswerMapAsInput(row)]));
  function match(test: (map: typeof maps[number], row: AnswerMapRowWithSendAs, input: LeadgenAnswerMapEdge) => boolean) {
    for (const map of maps) {
      if (map.previous) continue;
      for (const [row, input] of remaining) {
        if (!test(map, row, input)) continue;
        map.previous = row;
        remaining.delete(row);
        break;
      }
    }
  }
  // The Studio sometimes reconstructs an edge without ids. Reserve named
  // rows first, then exact matches, before pairing edited id-less bindings.
  match((map, row) => map.raw.id === row.id || map.raw.public_id === row.public_id);
  match((map, _row, input) => sameJsonValue(map.input, input));
  match(({ input }, row) => input.offer_id === row.offer_id && input.offer_payload_field_path === row.offer_payload_field_path &&
    input.question_id === row.question_id);

  // The stored id determines an existing binding's payload priority. A
  // different array position alone cannot transfer that id or its schema pin.
  return { maps, removed: [...remaining.keys()] };
}

function answerValuesFor(content: LeadgenSectionContent) {
  const closed = closedAnswerValuesByQuestion(content);
  const vehicles = vehicleAsksByQuestion(content);
  return (edge: LeadgenAnswerMapEdge) => edgeAnswerValues(edge, closed, vehicles);
}

type OfferMapStatus = Pick<LeadgenSectionAnswerMapRow, "offer_id" | "offer_payload_field_path" | "mapping_status">;

// The §12.1 rollup (leadgen/sections.ts:843–874) uses the final map statuses.
// On PATCH some of those statuses belong to bindings on older schemas.
function availableOfferAfterEdit(
  offerId: number, maps: OfferMapStatus[], offerSchema: OfferSchemaInfo | undefined,
): RebuildResult["availableOffers"][number] {
  const required = offerSchema?.requiredFieldPaths ?? [];
  const edges = maps.filter(row => row.offer_id === offerId);
  const mapped = new Set(edges.filter(row => row.mapping_status === "complete" && required.includes(row.offer_payload_field_path))
    .map(row => row.offer_payload_field_path));
  return {
    offer_id: offerId, selected: true, required_fields_total: required.length, required_fields_mapped: mapped.size,
    mapping_state: ownRowsMappingState(edges.map(row => row.mapping_status)),
  };
}

/** Recognize the same binding whether the editor sent its old or new key.
 * A different valid key is an explicit change. Keep stale editors from restoring obsolete keys. */
function currentAnswerKey(before: LeadgenSectionContent, after: LeadgenSectionContent) {
  const questions = (content: LeadgenSectionContent) => {
    const claims = collectAnswerKeyClaims(content.components);
    return new Map(flattenComponents(content.components).flatMap(node => typeof node.question_id !== "string" ? [] : [[node.question_id, {
      name: node.internal_field, byPlace: node.type === "NameFieldsGroup" && !node.internal_field,
      keys: answerFieldsOf(node, foreignAnswerKeysIn(claims, node)).map(spec => spec.field),
    }] as const]));
  };
  const old = questions(before), now = questions(after);
  return (row: Pick<LeadgenAnswerMapEdge, "question_id" | "internal_field">, sent: LeadgenAnswerMapEdge): string | null => {
    const was = old.get(row.question_id), is = now.get(row.question_id);
    if (!is || sent.question_id !== row.question_id) return null;
    const valid = is.keys.includes(sent.internal_field);
    if (is.keys.includes(row.internal_field)) return valid ? null : row.internal_field;
    if (!was || !was.keys.includes(row.internal_field)) return null;
    let next: string | undefined;
    if (was.byPlace && is.byPlace) {
      next = is.keys[was.keys.indexOf(row.internal_field)];
    } else if (was.name && is.name && was.name !== is.name && row.internal_field.startsWith(was.name)) {
      // One question can save several answers under its name: size_min, address_zip, make_snapshot.
      next = is.name + row.internal_field.slice(was.name.length);
    }
    return next && is.keys.includes(next) && (!valid || sent.internal_field === next) ? next : null;
  };
}

async function patchMappingStatements(
  db: D1Database, { maps, removed }: ReturnType<typeof matchAnswerMaps>, value: LeadgenSectionInput, parsed: ParsedAnswerMaps,
  offerSchemas: Map<number, OfferSchemaInfo>, section: LeadgenSectionRow, stored: StoredSectionMappings,
): Promise<D1PreparedStatement[]> {
  const statements = removed.map(row => db.prepare(
    "DELETE FROM leadgen_section_answer_maps WHERE section_id = ? AND id = ?",
  ).bind(section.id, row.id));
  const touchedOffers = new Set(removed.map(row => row.offer_id));
  const finalMaps: OfferMapStatus[] = [];
  const contentChanged = value.content_json !== section.content_json;
  for (const { edge, input, previous, carriedKey: name } of maps) {
    if (name === null) continue;
    edge.internal_field = name;
    if (!previous) continue;
    input.internal_field = previous.internal_field; // not an edit of its own
    // Only the name: the row keeps its id, its schema and its status.
    if (name !== previous.internal_field) statements.push(db.prepare("UPDATE leadgen_section_answer_maps SET internal_field = ? WHERE section_id = ? AND id = ?")
      .bind(name, section.id, previous.id));
  }
  const edited = maps.filter(map => !map.previous || !sameJsonValue(map.input, storedAnswerMapAsInput(map.previous)));
  const edits = new Set(edited);
  if (edited.length) {
    const rebuilt = rebuildDerivedIndexes({ content: value.content, offerSchemas, answerMaps: edited.map(map => map.edge) });
    for (const [i, row] of rebuilt.answerMaps.entries()) {
      const previous = edited[i]!.previous;
      statements.push(...answerMapWrites(db, { id: section.id }, row, previous));
      finalMaps.push(row);
      if (!previous || previous.offer_id !== row.offer_id || previous.offer_payload_field_path !== row.offer_payload_field_path ||
        previous.mapping_status !== row.mapping_status || previous.payload_schema_id !== row.payload_schema_id) {
        touchedOffers.add(row.offer_id);
        if (previous) touchedOffers.add(previous.offer_id);
      }
    }
  }

  // Changing a question's saved answer values can change type compatibility.
  // Revalidate that input against the binding's own schema, keeping its pin.
  const oldValues = contentChanged ? answerValuesFor(parseComponents(section.content_json)) : null;
  const newValues = contentChanged ? answerValuesFor(value.content) : null;
  const revalidate = [];
  for (const map of maps) {
    if (edits.has(map)) continue;
    const row = map.previous!;
    if (oldValues && newValues) {
      const before = oldValues(map.input);
      const after = newValues(map.input);
      if (!sameJsonValue(before, after)) {
        revalidate.push({ row, input: map.input, before, after });
        continue;
      }
    }
    finalMaps.push(row);
  }
  const olderSchemas = await readPayloadSchemas(db, revalidate
    .filter(({ row }) => row.payload_schema_id !== offerSchemas.get(row.offer_id)?.active_schema_id)
    .map(({ row }) => row.payload_schema_id));
  for (const { row, input, before, after } of revalidate) {
    const active = offerSchemas.get(row.offer_id)!;
    const older = olderSchemas.get(row.payload_schema_id);
    const schema = row.payload_schema_id === active.active_schema_id ? active :
      older ? { ...active, ...schemaFieldInfo(older.schema_json), active_schema_id: row.payload_schema_id } : null;
    const completeness = mappingCompleteness(input, schema, after);
    if (completeness === mappingCompleteness(input, schema, before)) {
      finalMaps.push(row);
      continue;
    }
    const status = toMappingStatusColumn(completeness);
    const validation = edgeValidationStatus(completeness);
    if (row.mapping_status !== status || row.validation_status !== validation) {
      statements.push(db.prepare(`UPDATE leadgen_section_answer_maps SET mapping_status = ?, validation_status = ?
        WHERE section_id = ? AND id = ?`).bind(status, validation, section.id, row.id));
      touchedOffers.add(row.offer_id);
    }
    finalMaps.push({ ...row, mapping_status: status });
  }

  const offers = new Map(stored.availableOffers.map(row => [row.offer_id, row]));
  if (parsed.explicitOfferIds) {
    for (const id of parsed.explicitOfferIds) {
      if (!offers.get(id)?.selected) touchedOffers.add(id);
    }
    for (const row of offers.values()) {
      if (row.selected && !parsed.explicitOfferIds.has(row.offer_id)) touchedOffers.add(row.offer_id);
    }
  }
  for (const id of touchedOffers) {
    const previous = offers.get(id);
    if (!parsed.selectedOfferIds.has(id)) {
      if (previous) statements.push(db.prepare(
        "DELETE FROM leadgen_section_available_offers WHERE section_id = ? AND offer_id = ?",
      ).bind(section.id, id));
      continue;
    }
    const next = availableOfferAfterEdit(id, finalMaps, offerSchemas.get(id));
    if (!previous) statements.push(availableOfferInsert(db, { id: section.id }, next));
    else if (!previous.selected || previous.mapping_state !== next.mapping_state ||
      previous.required_fields_total !== next.required_fields_total || previous.required_fields_mapped !== next.required_fields_mapped) {
      statements.push(db.prepare(`UPDATE leadgen_section_available_offers
        SET selected = 1, mapping_state = ?, required_fields_total = ?, required_fields_mapped = ?
        WHERE section_id = ? AND offer_id = ?`)
        .bind(next.mapping_state, next.required_fields_total, next.required_fields_mapped, section.id, id));
    }
  }
  return statements;
}

function sectionChanged(c: AdminContext) {
  return c.json({ error: SECTION_CHANGED_MESSAGE, code: "section_changed" }, 412);
}

type CopyPatch = { id: string; body: Record<string, unknown>; revision: string; writes: D1PreparedStatement[] };
async function prepareSectionPatch(c: AdminContext, checkOnly = false, copy?: CopyPatch) {
  const existing = await resolveSectionRow(c.env.DB, copy?.id ?? c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);

  const body = copy?.body ?? await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const provided = SECTION_PATCH_FIELDS.filter((f) => body[f] !== undefined);
  if (provided.length === 0) return c.json({ error: "No updatable fields provided" }, 400);
  // A save that names the revision it opened is refused when a column it changes was
  // saved by someone else since. Changes to other columns merge.
  const ifMatch = copy?.revision ?? c.req.header("If-Match")?.trim();
  const guardParts = ifMatch !== undefined && ifMatch !== "*" ? sectionPartsFor(provided) : null;
  const stale = guardParts !== null && !(await sectionPartsMatch(ifMatch!, sectionRowToApi(existing), guardParts));
  if (stale && checkOnly) return sectionChanged(c);

  const stored = await readSectionMappings(c.env.DB, existing.id);
  // Merge the provided fields over the stored state, then re-validate the whole
  // (a partial update can never leave the Section invalid).
  const merged: Record<string, unknown> = {
    section_name: existing.section_name,
    activity: existing.activity,
    vertical: existing.vertical,
    headline_text: existing.headline_text,
    subheadline_text: existing.subheadline_text,
    image_json: existing.image_json,
    content_json: existing.content_json,
    continue_mode: existing.continue_mode,
    design_overrides_json: existing.design_overrides_json,
    address_validation_enabled: existing.address_validation_enabled,
    status: existing.status,
    header: body.header,
    // answer_maps default to the stored derived rows re-expressed as authored
    // edges, so a scalar-only PATCH preserves the mapping graph.
    answer_maps: body["answer_maps"] ?? stored.answerMaps.map(storedAnswerMapAsInput),
  };
  for (const field of provided) {
    if (field === "image") merged["image_json"] = body["image"];
    else if (field === "design_overrides") merged["design_overrides_json"] = body["design_overrides"];
    else if (field === "content") merged["content_json"] = body["content"];
    else merged[field] = body[field];
  }
  if (body["image_json"] === null || body["image"] === null) merged["image_json"] = null;
  if (body["design_overrides_json"] === null || body["design_overrides"] === null) merged["design_overrides_json"] = null;
  if (body["subheadline_text"] === null) merged["subheadline_text"] = null;
  await writeLooksThrough(c, existing, merged, c.req.header("X-Lg-Look-Read-Back") === "1", stale,
    !copy && body["undo"] === true);

  const prepared = await prepareSave(c, merged, stored, parseJsonColumn(existing.content_json), existing);
  if ("errors" in prepared) return stale ? sectionChanged(c) : c.json({ error: "Validation failed", fields: prepared.errors }, 400);
  const patch = { existing, body, stored, merged, prepared, guardParts, stale };
  // A stale PATCH can only acknowledge a no-op. It cannot proceed to a write.
  if (stale) return patch;
  const mode = prepared.value.display_mode === undefined ? existing.display_mode : prepared.value.display_mode;
  if (mode === "header") {
    // A header can be referenced by a quote outside the page order. Read only stored inputs
    // for every placement, so the proposed section cannot qualify itself for the newer engine.
    const placed = await affectedFunnels(c.env.DB, { sections: [existing] });
    const attached = await c.env.DB.prepare(`SELECT id FROM leadgen_funnels WHERE quote_id IN (
      ${sectionSettingsQuoteIdsSql("?1")} AND area = 'header')`).bind(existing.id).all<{ id: number }>();
    const ids = [...new Set([...placed, ...attached.results.map(row => row.id)])];
    const engines = await funnelEngines(c.env.DB, c.env, ids);
    if (engines.size !== ids.length) {
      return c.json({ error: "Could not determine the engine for every funnel using this section." }, 409);
    }
    for (const engine of engines.values()) {
      const [issue] = headerDisplayModeIssues(engine);
      if (issue) return c.json({ error: issue.message, fields: { [issue.path]: issue.message } }, 409);
    }
  }
  const tapOrder = await tapOrderProblems(c.env.DB, existing.id, parseJsonColumn(existing.content_json), prepared.value.content);
  if (tapOrder) return c.json({ error: "Validation failed", fields: tapOrder }, 400);
  // A save that leaves the content alone (a new name, the status) isn't stopped by a destination deleted since.
  if (provided.some(field => field === "content" || field === "content_json")) {
    const { refused, kept } = await missingDestinations(c.env.DB, prepared.value.content, parseJsonColumn(existing.content_json));
    if (Object.keys(refused).length) return c.json({ error: "Validation failed", fields: refused }, 400);
    prepared.problems.push(...kept);
  }
  return patch;
}

// S2-B3a (spec-fix1 R-a; CONTRACT §6 rule 2 "Each value is stored once."): on a section every funnel using it runs on
// the newer engine, an existing mapped control the save changed is stored as the part's new key through its row, its
// old fields cleared (look/write-through.ts → saveLooks). A section no funnel uses, or one any older-engine funnel
// uses, keeps today's path byte for byte (the classic page draws no look). The engine is read only when the save
// changes a mapped look control or sends back a field the read-back showed (S2-B4: dropped first, never stored).
// `resets`: the Studio's part save, made from the read-back record (header X-Lg-Look-Read-Back: 1): a shown field it
// removes is the control put back to its default.
// `undo`: the body's `undo: true` (looks-copy/save-plan.ts restoreRequests): these parts were stored before, so they are
// no new choices and go on to the save's checks as sent. Never for the read-back view, whose shown fields are not stored.
const VIEW_ONLY = /"(?:kept|unmatched)_presets":/;
async function writeLooksThrough(c: AdminContext, existing: LeadgenSectionRow, merged: Record<string, unknown>,
  resets: boolean, stale = false, undo = false): Promise<void> {
  const raw = merged["content_json"];
  // A save from the read-back view that only takes a shown field away is byte-equal to the stored record (the view
  // added that field): it is still a reset to look at.
  if (raw === existing.content_json && !resets) return;
  const sent = typeof raw === "string" ? parseJsonColumn(raw) : raw;
  if (!isRecord(sent)) return;
  if (undo && !resets && !VIEW_ONLY.test(JSON.stringify(sent))) return;
  const before = parseJsonColumn(existing.content_json), after = partKeptBack(before, sent);
  const kept = partWithoutEchoes(before, after, undefined, resets);
  // Restoring a kept preset hides the displayed sides. On a replay, those missing
  // sides are not a reset if the original view has no edits and the entire tree matches.
  const replay = stale && after !== sent && sameJsonValue(kept, before) && !partLookEdits(before, sent, undefined, resets).length;
  const edits = replay ? [] : partLookEdits(before, after, undefined, resets);
  if ((!edits.length && kept === sent && partCountsInField(before, sent) === sent) || !(await sectionOnNewerEngine(c, existing))) return;
  const next = partCountsInField(before, writePartEdits(kept, edits));
  if (next !== sent) merged["content_json"] = typeof raw === "string" ? JSON.stringify(next) : next;
}

/** The content the editor holds open (its read-back view with what was edited since), as a save would store it now. Writes nothing. */
export async function draftAsStored(c: AdminContext, section: LeadgenSectionRow, content: Record<string, unknown>): Promise<Record<string, unknown>> {
  const merged: Record<string, unknown> = { content_json: content };
  await writeLooksThrough(c, section, merged, true);
  return merged["content_json"] as Record<string, unknown>;
}

/** `draft`, the editor's unsaved view of `stored`, as a save would store it: on a part that has a look, every change is written there.
 *  Without a look, only mapped height steps need conversion for the canvas. `resets`: as in writeLooksThrough. */
function partsAsStored(stored: unknown, sent: Record<string, unknown>, resets: boolean): Record<string, unknown> {
  const draft = partKeptBack(stored, sent);
  const edits = partLookEdits(stored, draft, undefined, resets).filter(({ nodePath, row }) => {
    let nodes: unknown = draft["components"], node: Record<string, unknown> | undefined;
    for (const i of nodePath ?? []) { node = (nodes as Record<string, unknown>[])[i]; nodes = node?.["children"]; }
    // A first height choice must go through the same preset mapping as Save.
    return isRecord(node?.["look"]) || (resets && row.binding.path === "design_overrides.size.height");
  });
  return writePartEdits(partWithoutEchoes(stored, draft, undefined, resets), edits);
}

/** True when at least one funnel uses the section and every one of them runs on the newer engine (engine-guard's
 *  reading: the served version, decideEngine). The look plan route (part scope) refuses changes by the same rule. */
export async function sectionOnNewerEngine(c: Pick<AdminContext, "env">, section: LeadgenSectionRow): Promise<boolean> {
  const ids = await affectedFunnels(c.env.DB, { sections: [section] });
  if (!ids.length) return false;
  const engines = await funnelEngines(c.env.DB, c.env, ids);
  return engines.size > 0 && [...engines.values()].every(engine => engine === "dyn");
}

// R-TAPVAL: a Ranked list ordered "By the tap order of an answer" (props.dyn.limit.tap_order / tap_rows,
// public/leadgen/dynamic/l3/options.ts) names a multi-choice answer of the funnel and options of it. The shape is
// checked by the option validator; here a changed pick is checked against the answers of every funnel that uses
// this section (the same list the Studio picker offers: GET dyn/l1/variables, l1/samples.ts readVariableSamples).
// A pick saved before, or a section no funnel uses, is accepted unchanged.
type TapPick = { order: unknown; rows: unknown };
function tapPicks(components: unknown, into = new Map<string, TapPick>()): Map<string, TapPick> {
  if (!Array.isArray(components)) return into;
  for (const node of components) {
    if (!isRecord(node)) continue;
    const dyn = isRecord(node.props) ? node.props.dyn : undefined;
    const limit = isRecord(dyn) ? dyn.limit : undefined;
    if (isRecord(limit) && limit.tap_order !== undefined && typeof node.question_id === "string") {
      into.set(node.question_id, { order: limit.tap_order, rows: limit.tap_rows });
    }
    tapPicks(node.children, into);
  }
  return into;
}

async function tapOrderProblems(
  db: D1Database, sectionId: number, before: unknown, after: unknown,
): Promise<Record<string, string> | null> {
  const old = tapPicks(isRecord(before) ? before.components : undefined);
  const changed = [...tapPicks(isRecord(after) ? after.components : undefined)].filter(([id, pick]) =>
    typeof pick.order === "string" && JSON.stringify(old.get(id) ?? null) !== JSON.stringify(pick));
  if (!changed.length) return null;
  const quotes = await db.prepare(
    `SELECT DISTINCT COALESCE(fvs.quote_id, f.quote_id) AS quote_id
       FROM leadgen_funnel_variant_sections fvs
       LEFT JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
       LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE fvs.section_id = ? AND COALESCE(fvs.quote_id, f.quote_id) IS NOT NULL`,
  ).bind(sectionId).all<{ quote_id: number }>();
  const quoteIds = (quotes.results ?? []).map(row => row.quote_id).filter(id => Number.isSafeInteger(id));
  if (!quoteIds.length) return null;
  const { readL1Settings } = await import("../../public/leadgen/dynamic/l1/area");
  const { readVariableSamples } = await import("../../public/leadgen/dynamic/l1/samples");
  const problems: Record<string, string> = {};
  for (const quoteId of quoteIds) {
    const { answersByRef } = await readVariableSamples(db, quoteId, await readL1Settings(db, quoteId), Date.now());
    for (const [id, pick] of changed) {
      if (problems[id]) continue;
      const answer = answersByRef.get(pick.order as string)?.variable;
      if (!answer || answer.multiChoice !== true) {
        problems[id] = "Ranked list: the tap-order answer is not a multi-choice answer of the funnel that uses this " +
          "section. Pick it again from the list.";
        continue;
      }
      const options = new Set((answer.choices ?? []).flatMap(choice =>
        choice.authoredValue === undefined ? [choice.value] : [choice.value, choice.authoredValue]));
      const rows = isRecord(pick.rows) ? Object.values(pick.rows) : [];
      if (rows.some(option => typeof option !== "string" || !options.has(option))) {
        problems[id] = "Ranked list: an item is linked to an option the tap-order answer does not have. " +
          "Pick the option again.";
      }
    }
  }
  const ids = Object.keys(problems);
  return ids.length ? Object.fromEntries(ids.map(id => [`content.${id}.tap_order`, problems[id]!])) : null;
}

export async function patchSectionHandler(c: AdminContext): Promise<Response> {
  return stageSectionPatch(c);
}

export async function stageSectionPatch(c: AdminContext, copy?: CopyPatch): Promise<Response> {
  const patch = await prepareSectionPatch(c, !!copy, copy);
  if (patch instanceof Response) return patch;
  const { existing, body, stored, merged, prepared, guardParts, stale } = patch;
  const { value, parsed, offerSchemas } = prepared;
  const mappingWrites = await patchMappingStatements(c.env.DB, prepared.matched, value, parsed, offerSchemas, existing, stored);
  if (!mappingWrites.length && sameSectionValues(merged, value, existing)) {
    c.header("ETag", await sectionRevision(sectionRowToApi(existing)));
    return c.json({ ...(await readLooksBack(c, existing, await sectionDetailJson(c.env.DB, existing, stored))), problems: prepared.problems });
  }
  // A retry can carry the tag from before its own write. Only the exact no-op above may pass a stale guard.
  if (stale) return sectionChanged(c);
  // Slice 3.1c: a save that would switch a funnel's engine is refused (the row as this save stores it).
  const changes: ReturnType<typeof frameChange>[] = [];
  const refused = await engineSwitchRefusal(c.env, {
    sections: [rowAfterSave(existing, { ...value, address_validation_enabled: value.address_validation_enabled ? 1 : 0 })],
    markerWritten: (before, theme) => changes.push(frameChange(before, frameVersion(before.frame_config_json, theme))),
  });
  if (refused) return c.json(refused, 409);
  if (changes.length) c.header("X-Frame-Change", JSON.stringify(changes.length === 1 ? changes[0] : changes));

  const contentChanged = value.content_json !== existing.content_json;
  if (!copy && contentChanged && !mappingWrites.length &&
      sameSectionValues({ ...merged, content_json: existing.content_json }, value, existing) &&
      onlyOutlineNamesChanged(parseJsonColumn(existing.content_json), value.content, sameJsonValue)) {
    // The edit is private to Studio. Preserve the visitor's content, mapping
    // and variant versions, and refuse to overwrite a concurrent content edit.
    const renamed = await c.env.DB.prepare(`UPDATE leadgen_sections SET content_json = ?, updated_at = unixepoch()
      WHERE id = ? AND content_json = ? RETURNING *`).bind(value.content_json, existing.id, existing.content_json).first<LeadgenSectionRow>();
    if (!renamed) return c.json({ error: "The section changed. Reload it before saving the outline name.", code: "section_changed" }, 409);
    c.header("ETag", await sectionRevision(sectionRowToApi(renamed)));
    return c.json({ ...(await readLooksBack(c, renamed, await sectionDetailJson(c.env.DB, renamed))), problems: prepared.problems });
  }
  const dynamicChanged = (["display_mode", "continue_timing_json", "dyn_json"] as const)
    .some(key => value[key] !== undefined && value[key] !== (existing[key] ?? null));
  const mappingProvided = body["answer_maps"] !== undefined || body["selected_offers"] !== undefined;
  const contentVersion = existing.content_version + (contentChanged || dynamicChanged ? 1 : 0);
  const mappingVersion = existing.section_mapping_version + (mappingProvided || contentChanged ? 1 : 0);

  // The row must still hold the copy checked above when the batch runs: otherwise json()
  // fails on the marker text and the whole batch rolls back (no partial write).
  const guardColumns = guardParts ? sectionGuardColumns(existing) : [];
  const unchangedSql = "SELECT 1 FROM leadgen_sections WHERE id = ?" + guardColumns.map(({ column }) => ` AND ${column} IS ?`).join("");
  const unchangedBindings = [existing.id, ...guardColumns.map(({ value }) => value)];
  const statements: D1PreparedStatement[] = [
    ...(guardColumns.length ? [c.env.DB.prepare(
      `SELECT json(CASE WHEN EXISTS (${unchangedSql}) THEN '1' ELSE 'section changed since it was opened' END) AS guard`,
    ).bind(...unchangedBindings)] : []),
    c.env.DB.prepare(
      `UPDATE leadgen_sections
         SET section_name = ?, activity = ?, vertical = ?, headline_text = ?, subheadline_text = ?,
             image_json = ?, content_json = ?, content_html = ?, continue_mode = ?,
             design_overrides_json = ?, address_validation_enabled = ?, status = ?,
             content_version = ?, section_mapping_version = ?, updated_at = unixepoch()
       WHERE id = ?`,
    ).bind(
      value.section_name,
      value.activity,
      value.vertical,
      value.headline_text,
      value.subheadline_text,
      value.image_json,
      value.content_json,
      await renderContentHtml(c, value),
      value.continue_mode,
      value.design_overrides_json,
      value.address_validation_enabled ? 1 : 0,
      value.status,
      contentVersion,
      mappingVersion,
      existing.id,
    ),
    ...mappingWrites,
    ...dynamicSectionWrites(c.env.DB, existing.public_id, value),
  ];
  if (copy) {
    copy.writes.push(...statements);
    return c.json({ ok: true });
  }
  // The bundle stores the full placed section, including metadata and the save
  // timestamp. Return all its consumers. Advance the shell version only for a
  // shell/config change. Mapped sections retain their existing variant bump.
  const affected = c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET content_version = content_version +
    EXISTS (SELECT 1 FROM leadgen_sections WHERE id = ?1 AND (
      content_version != ?2 OR section_mapping_version != ?3 OR content_json != ?4
      OR headline_text != ?5 OR subheadline_text IS NOT ?6 OR continue_mode != ?7
      OR design_overrides_json IS NOT ?8 OR address_validation_enabled != ?9 OR ?10
      OR EXISTS (SELECT 1 FROM leadgen_section_answer_maps WHERE section_id = ?1)
    )) WHERE id IN (` + await SECTION_VARIANTS_SQL(c.env.DB, "dyn_json" in existing) + ") RETURNING id")
    .bind(existing.id, contentVersion, mappingVersion, value.content_json, value.headline_text, value.subheadline_text,
      value.continue_mode, value.design_overrides_json, Number(value.address_validation_enabled), Number(parsed.edges.length > 0));
  let consumers: number;
  try {
    consumers = await commitLeadgenContentChange(c, statements, affected, "leadgen.section.update");
  } catch (err) {
    if (guardColumns.length && !(await c.env.DB.prepare(unchangedSql).bind(...unchangedBindings).first())) {
      return c.json({ error: SECTION_CHANGED_MESSAGE, code: "section_changed" }, 412);
    }
    throw err;
  }
  if ((contentChanged || dynamicChanged) && consumers > 0) {
    const eviction = evictSectionKv(c, existing.id).catch(err => console.error("leadgen section KV eviction failed", err));
    const ctx = cacheExecutionCtx(c);
    if (ctx) ctx.waitUntil(eviction);
    else await eviction;
  }

  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_sections WHERE id = ? LIMIT 1")
    .bind(existing.id)
    .first<LeadgenSectionRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  c.header("ETag", await sectionRevision(sectionRowToApi(updated)));
  // FIX 5 (03 §3.6): non-blocking validation problems ride the PATCH success
  // response (same shape as the POST leg — the island surfaces them inline).
  return c.json({ ...(await readLooksBack(c, updated, await sectionDetailJson(c.env.DB, updated))), problems: prepared.problems });
}

patchSectionHandler.checkSave = async function (c: AdminContext): Promise<Response> {
  const patch = await prepareSectionPatch(c, true);
  return patch instanceof Response ? patch : c.json({ ok: true });
};

// The stored derived answer-map rows re-expressed as authored edge inputs, so a
// scalar-only PATCH round-trips the mapping graph unchanged.
function storedAnswerMapAsInput(row: AnswerMapRowWithSendAs): LeadgenAnswerMapEdge {
  return {
    question_id: row.question_id,
    question_key: row.question_key,
    internal_field: row.internal_field,
    answer_type: row.answer_type,
    offer_id: row.offer_id,
    offer_payload_field_path: row.offer_payload_field_path,
    provider_expected_type: row.provider_expected_type,
    output_value_map: parseObjectColumn(row.output_value_map_json),
    value_transform: parseTransformColumn(row.transform_json),
    required_for_offer: row.required_for_offer !== 0,
    default_value: row.default_value,
    fallback_value: row.fallback_value,
    // F18: keep "Send as" through a scalar-only PATCH.
    send_as: row.send_as === "id" ? "id" : null,
  };
}

// ---------------------------------------------------------------------------
// DELETE /sections/:id (Round-4 P1d gap, A-2) — guarded hard delete, in line
// with the quote/auction pattern. Fix-round-3 migration sweep (every FK in
// migrations/*.sql that REFERENCES leadgen_sections(id), so the guard covers
// every non-cascading reference): leadgen_section_available_offers.
// section_id and leadgen_section_answer_maps.section_id are ON DELETE
// CASCADE (own children); leadgen_funnel_variant_sections.section_id and
// leadgen_funnel_rules.target_section_id are BOTH plain (non-cascading)
// REFERENCES. Placements, rule targets and quote settings can each keep a
// section in use. Any such reference blocks hard deletion (409), with Archive
// available as before (PATCH {status:'archived'} stays reachable
// regardless of usage — the guard applies to DELETE only, and status has NO
// bearing on it: an ALREADY-archived-but-still-referenced section is
// refused exactly like an active one).
//
// Adversarial-review finding 5 (race-free): the guard check and the delete
// are now ONE atomic SQL statement — the NOT EXISTS subqueries and the
// DELETE run together, so there is no separate read-then-act window a
// concurrent variant-attach or rule-retarget could land in between. `meta.
// changes` (the SAME idiom leadgen/retention.ts's pruneTable already uses)
// tells us definitively whether the row was actually removed:
//   changes === 0 → the row exists (resolved above) but the conditional
//     failed — a reference appeared. Build the informative 409 ONLY here
//     (read-only-on-failure, never pre-read on the happy path); the guard
//     message + usage payload shape is unchanged for the caller.
//   changes === 1 → the parent is confirmed gone, atomically. Its own
//     children are declared ON DELETE CASCADE, but NOT relied upon: D1/
//     SQLite only cascades when `PRAGMA foreign_keys=ON`, and this
//     codebase's own documented understanding (offers-handlers.ts's
//     hard-delete comment "D1 FKs are not enforced"; migrations 0007/0008's
//     "D1 migrations run with PRAGMA foreign_keys=OFF by default") is that
//     production D1 does NOT cascade. VERIFIED directly against this repo's
//     own node:sqlite harness: it defaults foreign_keys=ON and DOES cascade
//     — the OPPOSITE of documented production behavior — so relying on
//     cascade here would pass in tests while silently orphaning rows in
//     production. Deleted explicitly instead, now that the parent's absence
//     is confirmed (a plain follow-up statement, not part of the atomic
//     conditional delete — safe because nothing else references these two
//     child tables by FK).
// ---------------------------------------------------------------------------

export async function deleteSectionHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);

  const attempt = await c.env.DB
    .prepare(`DELETE FROM leadgen_sections WHERE id = ?1 AND ${unusedSectionSql("?1", "dyn_json" in row)}`)
    .bind(row.id)
    .run();

  if (Number(attempt.meta?.changes ?? 0) === 0) {
    const referencingVariants = await readSectionUsageRows(c.env.DB, row);
    const referencingRules = await readSectionRuleReferences(c.env.DB, row.id);
    let error = "This section is used by quotes — archive it instead";
    if (row.display_mode === "popup") {
      const names = [...new Map(referencingVariants.map(v => [v.quote_id, v.quote_name])).values()];
      const places = names.slice(0, 2).join(names.length > 2 ? ", " : " and ")
        + (names.length > 2 ? ` and ${names.length - 2} more` : "");
      const opener = await c.env.DB.prepare(`${namedInSectionsSql("?1")} LIMIT 1`).bind(row.public_id).first<{ place: string }>();
      error = places ? `This pop-up is used in ${places}. Archive it instead.`
        : opener ? popupStays(row.section_name, opener.place)
        : "This pop-up is in use. Archive it instead.";
    }
    return c.json(
      {
        error,
        usage: { variants: referencingVariants, rules: referencingRules },
      },
      409,
    );
  }

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM leadgen_section_answer_maps WHERE section_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_section_available_offers WHERE section_id = ?").bind(row.id),
  ]);
  return c.json({ ok: true, id: row.id, public_id: row.public_id, deleted: "hard" });
}

// ---------------------------------------------------------------------------
// POST /sections/:id/duplicate (Round-4 A-2, row R4-02) — mirrors the offers
// duplicate idiom (offers-handlers.ts duplicateOfferHandler): a fresh public
// id, name + " (copy)", every authored column copied verbatim (activity/
// vertical/headline/subheadline/image/content/content_html/continue_mode/
// design_overrides/address_validation) so the clone renders byte-identically
// to its source. NOTE: the dispatch text asked for "status draft" — Sections
// has NO draft state (LeadgenSectionStatus is CHECK-constrained to
// active|archived only, migration 0036:97); the clone lands 'active', the
// same resting state createSectionHandler's own default produces.
//
// Fix-round ruling: leadgen_section_answer_maps + leadgen_section_available_
// offers ARE copied (re-keyed to the new section id) — they are the
// section's OWN authored offer-mapping config (like offers' duplicate
// cloning its own active payload schema), not a cross-entity USAGE
// reference, and the operator's "Duplicate" must produce a fully-usable
// copy. Answer-map rows mint a FRESH public_id each (their own identity
// column); available-offer rows have no public_id (composite PK). Copied
// verbatim (including mapping_status/validation_status) — nothing about the
// mapping facts has changed, so nothing needs recomputing. Only the
// section's own analytics history (leadgen_analytics_section, keyed by the
// OLD public_id) is never copied.
// ---------------------------------------------------------------------------

// Clone steps take numeric ids before D1 executes their statements. Keep SQLite's
// AUTOINCREMENT allocation and guard the prediction inside the same INSERT. If
// another writer advances the sequence, the required public_id is NULL and D1
// rolls the batch back before any hook can attach data to the wrong row.
export async function nextCloneId(db: D1Database, table: "leadgen_sections" | "leadgen_quotes" | "leadgen_funnel_variants"): Promise<number> {
  const row = await db.prepare("SELECT seq FROM sqlite_sequence WHERE name = ?").bind(table).first<{ seq: number }>();
  return (row?.seq ?? 0) + 1;
}

// Binds: public id, expected numeric id (NULL = ordinary insert), table name.
export const CLONE_PUBLIC_ID_SQL =
  "(SELECT ?1 WHERE ?2 IS NULL OR ?2 = 1 + COALESCE((SELECT seq FROM sqlite_sequence WHERE name = ?3), 0))";

export async function retryCloneIdConflict(c: AdminContext, copy: () => Promise<Response>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await copy();
    } catch (error) {
      const message = error instanceof Error ? `${error.message} ${error.cause ?? ""}` : String(error);
      if (!/NOT NULL constraint failed: leadgen_(sections|quotes|funnel_variants)\.public_id\b/.test(message)) throw error;
      if (attempt === 2) return c.json({ error: "Another copy was saved at the same time. Please try again." }, 409);
    }
  }
}

type OwnQuestions = { row: LeadgenSectionRow; names: CopyNames["names"] };

/** `src` as a copy that asks its own questions (REQUESTS row 2954). `group`: every section copied by the same action. */
export async function withOwnQuestions(
  c: AdminContext, src: LeadgenSectionRow, copyId = mintPublicId("section").slice(-6).toLowerCase(), group: readonly LeadgenSectionRow[] = [src],
): Promise<OwnQuestions | null> {
  const copy = copyNames(group.map(row => row.content_json), copyId);
  const renamed = renamedColumns(src, copy);
  if (!renamed) return null;
  const content_html = await renderContentHtml(c, {
    ...src, content: renamed.content, continue_mode: src.continue_mode as LeadgenSectionInput["continue_mode"],
  });
  return { row: { ...renamed.row, content_html }, names: copy.names };
}

/** Does this version of the funnel (its pages, the shared pages and the pop-ups) already ask one of these questions? */
export async function versionAsks(db: D1Database, variantPublicId: string, sections: readonly LeadgenSectionRow[]): Promise<boolean | null> {
  const quote = await db.prepare(`SELECT q.id, q.public_id, q.quote_name FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id JOIN leadgen_quotes q ON q.id = f.quote_id
    WHERE v.public_id = ? AND v.status = 'active' AND f.status = 'active'`)
    .bind(variantPublicId).first<{ id: number; public_id: string; quote_name: string }>();
  if (!quote) return null;
  const { loadCheckModel } = await import("./dynamic/check");
  const { screens } = await loadCheckModel(db, quote);
  const asked = new Set(screens.filter(s => s.variant === null || s.variant === variantPublicId).flatMap(s => [...questionNames(s.nodes)]));
  return sections.some(section => [...questionNames(partsOf(section.content_json))].some(name => asked.has(name)));
}

export async function prepareSectionDuplicate(
  db: D1Database,
  original: LeadgenSectionRow,
  toSectionId: number | null,
  name = `${original.section_name} (copy)`,
  requireVariantBump = false,
  own: OwnQuestions | null = null,
  publicId = mintPublicId("section"),
) {
  const src = own?.row ?? original;
  const renamed = (stored: string) => own?.names.get(stored) ?? stored;
  const [availableOfferRows, answerMapRows] = await Promise.all([
    readAvailableOffers(db, src.id),
    readAnswerMaps(db, src.id),
  ]);
  // A scoped copy immediately follows its conditional version bump in the batch.
  // If the page plan changed, reuse the clone constraint to roll back and re-read it.
  const publicIdSql = requireVariantBump ? `CASE WHEN changes() = 1 THEN ${CLONE_PUBLIC_ID_SQL} END` : CLONE_PUBLIC_ID_SQL;
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO leadgen_sections
         (public_id, section_name, activity, vertical, headline_text, subheadline_text, image_json,
          content_json, content_html, continue_mode, design_overrides_json, address_validation_enabled,
          status, created_by)
       VALUES (` + publicIdSql + `, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    ).bind(
      publicId,
      toSectionId,
      "leadgen_sections",
      name,
      src.activity,
      src.vertical,
      src.headline_text,
      src.subheadline_text,
      src.image_json,
      src.content_json,
      src.content_html,
      src.continue_mode,
      src.design_overrides_json,
      src.address_validation_enabled,
      null,
    ),
    ...dynamicSectionWrites(db, publicId, src),
  ];

  for (const offer of availableOfferRows) {
    statements.push(
      db.prepare(
        `INSERT INTO leadgen_section_available_offers
           (section_id, offer_id, selected, mapping_state, required_fields_total, required_fields_mapped)
         VALUES ((SELECT id FROM leadgen_sections WHERE public_id = ?), ?, ?, ?, ?, ?)`,
      ).bind(
        publicId,
        offer.offer_id,
        offer.selected,
        offer.mapping_state,
        offer.required_fields_total,
        offer.required_fields_mapped,
      ),
    );
  }

  for (const map of answerMapRows) {
    // F18 (0069): copy "Send as" only when the source row set it — a copy of
    // a row without it is the exact pre-0069 statement.
    const sendAs = readAnswerSendAs((map as AnswerMapRowWithSendAs).send_as);
    const withSendAs = sendAs !== undefined && sendAs !== "name";
    statements.push(
      db.prepare(
        `INSERT INTO leadgen_section_answer_maps
           (public_id, section_id, question_id, question_key, internal_field, answer_type, offer_id,
            payload_schema_id, payload_schema_public_id, offer_payload_field_path, provider_expected_type,
            output_value_map_json, transform_json, required_for_offer, default_value, fallback_value,
            mapping_status, validation_status${withSendAs ? ", send_as" : ""})
         VALUES (?, (SELECT id FROM leadgen_sections WHERE public_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${withSendAs ? ", ?" : ""})`,
      ).bind(
        mintPublicId("answer_field_map"),
        publicId,
        renamed(map.question_id),
        map.question_key === null ? null : renamed(map.question_key),
        renamed(map.internal_field),
        map.answer_type,
        map.offer_id,
        map.payload_schema_id,
        map.payload_schema_public_id,
        map.offer_payload_field_path,
        map.provider_expected_type,
        map.output_value_map_json,
        map.transform_json,
        map.required_for_offer,
        map.default_value,
        map.fallback_value,
        map.mapping_status,
        map.validation_status,
        ...(withSendAs ? [sendAs] : []),
      ),
    );
  }

  if (toSectionId !== null) {
    ensureDynamicRegistered();
    for (const step of dynCloneSteps()) {
      if (step.onSectionDuplicate) statements.push(...await step.onSectionDuplicate(db, { fromSectionId: src.id, toSectionId }));
    }
  }
  return { publicId, statements, copied: { available_offers: availableOfferRows.length, answer_maps: answerMapRows.length } };
}

type SectionCopyVariant = Pick<LeadgenFunnelVariantRow, "id" | "public_id" | "content_version">;

// pushPageCloneStatements (quotes-handlers.ts:4324) remaps these same three
// references: case targets, the default target and A/B allocation targets.
function remappedSlotTargets(raw: string | null, fromId: number, toId: number): string | null {
  const value = parseJsonColumn(raw);
  const entries = isRecord(value) ? value.cases : value;
  if (!Array.isArray(entries)) return null;
  let changed = false;
  for (const entry of entries) {
    if (isRecord(entry) && entry.section_id === fromId) {
      entry.section_id = toId;
      changed = true;
    }
  }
  if (isRecord(value) && value.default_section_id === fromId) {
    value.default_section_id = toId;
    changed = true;
  }
  return changed ? JSON.stringify(value) : null;
}

async function commitSectionSwap(
  c: AdminContext, variant: SectionCopyVariant, fromId: number, toId: number, copy: D1PreparedStatement[],
) {
  const db = c.env.DB;
  const slots = await db.prepare(`SELECT s.id, s.rules_json, s.ab_allocations_json
    FROM leadgen_funnel_page_slots s JOIN leadgen_funnel_pages p ON p.id = s.page_id
    WHERE p.variant_id = ?1 AND (s.rules_json IS NOT NULL OR s.ab_allocations_json IS NOT NULL)
      AND s.id IN (SELECT slot_id FROM leadgen_funnel_variant_sections WHERE variant_id = ?1 AND section_id = ?2)`)
    .bind(variant.id, fromId).all<{ id: number; rules_json: string | null; ab_allocations_json: string | null }>();
  const slotWrites: D1PreparedStatement[] = [];
  for (const slot of slots.results) {
    const fields: string[] = [];
    const values: string[] = [];
    for (const column of ["rules_json", "ab_allocations_json"] as const) {
      const remapped = remappedSlotTargets(slot[column], fromId, toId);
      if (remapped !== null) {
        fields.push(column + " = ?");
        values.push(remapped);
      }
    }
    if (fields.length) {
      // preparePages (quotes-handlers.ts:4213) advances the revision on a slot settings change.
      slotWrites.push(db.prepare(`UPDATE leadgen_funnel_page_slots SET ${fields.join(", ")}, slot_revision = slot_revision + 1
        WHERE id = ? AND page_id IN (SELECT id FROM leadgen_funnel_pages WHERE variant_id = ?)`)
        .bind(...values, slot.id, variant.id));
    }
  }

  // Same commit order as commitLeadgenContentChange (offers-handlers.ts:124).
  // Keep the two UPDATE results for the exact counts from the committed swap.
  const results = await db.batch([
    db.prepare(`UPDATE leadgen_funnel_variants SET content_version = content_version + 1
      WHERE id = ?1 AND content_version = ?2 AND EXISTS
        (SELECT 1 FROM leadgen_funnel_variant_sections WHERE variant_id = ?1 AND section_id = ?3)
      RETURNING id`).bind(variant.id, variant.content_version, fromId),
    ...copy, ...slotWrites,
    db.prepare("UPDATE leadgen_funnel_variant_sections SET section_id = ? WHERE variant_id = ? AND section_id = ?")
      .bind(toId, variant.id, fromId),
    db.prepare("UPDATE leadgen_funnel_rules SET target_section_id = ? WHERE variant_id = ? AND target_section_id = ?")
      .bind(toId, variant.id, fromId),
  ]);
  await leadgenPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
    variantIds: [variant.id], reason: "leadgen.section.duplicate-for-variant",
  });
  return {
    variant_public_id: variant.public_id,
    placements: results.at(-2)!.meta.changes,
    rules: results.at(-1)!.meta.changes,
  };
}

export async function duplicateSectionHandler(c: AdminContext): Promise<Response> {
  const body = (await readJsonBody(c)) ?? {};
  const name = trimmedString(body["section_name"] ?? body["name"]) ?? undefined;
  const forVariant = body["for_variant"];
  if (forVariant !== undefined && typeof forVariant !== "string") return c.json({ error: "Funnel version not found." }, 404);
  // Sections of one page are copied one request at a time: the same copy_id and the whole list let them name each other's questions.
  const { copy_id: copyId, with: together = [], into_variant: intoVariant } = body;
  if ((copyId !== undefined && !isCopyId(copyId)) || (intoVariant !== undefined && typeof intoVariant !== "string") ||
    !Array.isArray(together) || together.length > 200 || !together.every(id => typeof id === "string" || typeof id === "number")) {
    return c.json({ error: "The copy request isn't valid. Reload the page and try again." }, 400);
  }
  return retryCloneIdConflict(c, async () => {
    const variant = forVariant === undefined ? null : await c.env.DB.prepare(
      "SELECT id, public_id, content_version FROM leadgen_funnel_variants WHERE public_id = ?",
    ).bind(forVariant).first<SectionCopyVariant>();
    if (forVariant !== undefined && !variant) return c.json({ error: "Funnel version not found." }, 404);
    const src = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
    if (src === null) return c.json({ error: "Not Found" }, 404);
    const copy = await creation(c.env.DB, "leadgen_sections", mintPublicId("section"), variant ? c.req.header("X-Creation-Id") : undefined);
    if (variant && copy.stored) {
      const prior = await resolveSectionRow(c.env.DB, copy.id);
      if (!prior || !await c.env.DB.prepare(
        "SELECT 1 FROM leadgen_funnel_variant_sections WHERE variant_id = ? AND section_id = ? LIMIT 1",
      ).bind(variant.id, prior.id).first()) return c.json({ error: "The page changed." }, 412);
      c.header("ETag", await sectionRevision(sectionRowToApi(prior)));
      return c.json({ public_id: prior.public_id, swapped: { variant_public_id: variant.public_id } });
    }
    if (variant) {
      const placement = await c.env.DB.prepare(
        "SELECT 1 FROM leadgen_funnel_variant_sections WHERE variant_id = ? AND section_id = ? LIMIT 1",
      ).bind(variant.id, src.id).first();
      if (!placement) return c.json({ error: "Only sections placed on this version’s own pages can be copied here." }, 409);
    }
    ensureDynamicRegistered();
    const toSectionId = variant || dynCloneSteps().some(step => step.onSectionDuplicate)
      ? await nextCloneId(c.env.DB, "leadgen_sections") : null;
    // A copy that takes the section's place in a version keeps its questions. Any other stands beside the original,
    // unless it goes into a version that doesn't ask them yet.
    let own: OwnQuestions | null = null;
    if (!variant) {
      const others = await Promise.all([...new Set(together.map(String))].map(id => resolveSectionRow(c.env.DB, id)));
      const group = others.filter(row => row !== null);
      if (!group.some(row => row.id === src.id)) group.push(src);
      const asks = typeof intoVariant === "string" ? await versionAsks(c.env.DB, intoVariant, group) : true;
      if (asks === null) return c.json({ error: "Funnel version not found." }, 404);
      if (asks) own = await withOwnQuestions(c, src, copyId, group);
    }
    const { publicId, statements, copied } = await prepareSectionDuplicate(c.env.DB, src, toSectionId, name, variant !== null, own, copy.id);
    let swapped;
    if (variant) {
      // Slice 3.1c: the copy takes the section's place on this version.
      const refused = await engineSwitchRefusal(c.env, { placed: [{ variantId: variant.id, replaces: src.id,
        section: { ...src, id: toSectionId!, public_id: publicId, status: "active" } }] });
      if (refused) return c.json(refused, 409);
      swapped = await commitSectionSwap(c, variant, src.id, toSectionId!, statements);
    } else await c.env.DB.batch(statements);

    const dup = await resolveSectionRow(c.env.DB, publicId);
    if (!dup) return c.json({ error: "Duplicate failed" }, 500);
    if (swapped) c.header("ETag", await sectionRevision(sectionRowToApi(dup)));
    return c.json({
      ...(await sectionDetailJson(c.env.DB, dup)),
      duplicated_from: { id: src.id, public_id: src.public_id, name: src.section_name },
      copied,
      not_copied: ["analytics"],
      ...(swapped && { swapped }),
    }, 201);
  });
}

// ---------------------------------------------------------------------------
// POST /sections/preview — server-render desktop + mobile from draft content
// ---------------------------------------------------------------------------

// §14.9: render a (possibly mid-edit) Section from a DRAFT content_json — no
// persist. Structural parse only (malformed JSON — or a malformed §9.2
// parameter — is the only rejection; a mapping-less draft still previews).
// Returns BOTH viewports' HTML + the scoped chrome CSS; the editor's preview
// iframe injects the CSS.
//
// §9.2 (E5) parameterization — ADDITIVE body params over the legacy shape:
//   design_id?  → getFunnelDesign(design_id) (absent/unknown → default,
//                 §14.1); the wrapper's data-funnel-design + the chrome-CSS
//                 scope carry the RESOLVED id (the :962 hardcode is gone).
//   viewport?   → "desktop"|"mobile"; when present the response ALSO carries
//                 preview.html = that viewport's markup.
//   sim?        → { state?, answers?, auto_advance?, flow? } — every sim is
//                 SERVER-rendered into the markup (preview-sim.ts), never a
//                 cosmetic attribute for the client to interpret.
// A legacy body (none of the new params) produces byte-identical
// preview.{css,desktop,mobile,component_count} — regression-pinned.
//
// v2.5 Phase C (13 §13.4, ADDITIVE): `frame_context?: {funnel_public_id,
// variant_public_id?, site_id?}` — when present the CURRENT unit renders
// INSIDE that funnel's effective frame via the SAME renderQuoteFrame the
// runtime shell embeds (05 §5.3 mode 5); absent → the unit-only path above,
// byte-identical (pinned in leadgen-section-preview-frame.test.ts). The
// existing design_id/viewport/sim params stay honored in-frame. Unknown
// funnel/variant/site → 404; a NULL/invalid stored frame composes through the
// byte-pinned legacy shell — the same §13.1 fail-safe fork serve.ts and the
// variant preview take.

// The resolved §13.4 frame context for one preview render. Identity fields
// are ID-LEVEL (not rows) so the §5.3 mode-5 DEFAULT-frame leg — no funnel at
// all — composes with the established honest lg?_preview placeholders.
interface SectionPreviewFrame {
  funnelPublicId: string;
  variantPublicId: string | null;
  variantContentVersion: number | null;
  quotePublicId: string;
  branding: SiteBranding | null;
  progressCounter?: Parameters<typeof renderQuoteFrame>[0]["progressCounter"];
  // R6-INT3: the funnel's own theme record and the live page's public config (null: no served version or an
  // older schema) — the inputs of the live page's dyn-page check (serve.ts renderFunnelShell).
  themeRecord?: ThemeRecord | null;
  // C-34: the funnel's own saved-theme style settings (theme_json.dyn); the theme record's values win.
  funnelDyn?: ThemeDyn;
  funnelLooks?: Looks;
  funnelTheme?: Record<string, unknown> | null;
  liveConfig?: LeadgenPublicConfig | null;
  // The stored page, for its font files.
  stored?: ResolvedActivatedFunnel | null;
  // The header is projected separately, after the page's engine has been chosen.
  headerSource?: ResolvedActivatedFunnel;
  // draw-api §7: the funnel's stored engine marker (theme_json.engine = "dyn"; readEngineMarker), an engine input.
  engineMarker?: boolean;
  // null = NULL/invalid stored frame → the legacy-shell fork.
  composition: LeadgenFrameComposition | null;
  frameSource?: LeadgenFrameSource;
  // The BASE (layer-1) design the composition resolved over.
  design: FunnelDesign;
  // Progress/footer total: the variant's ordered-section count (§11.1), 1 when
  // no variant participates (the unit previews as a single slide).
  sectionCount: number;
}

type SectionPreviewFrameResult =
  | { kind: "ok"; frame: SectionPreviewFrame }
  | { kind: "invalid"; fields: FieldErrors }
  | { kind: "not_found" };

// Rework §8.8 (follow-up round): the SAME real admin route quotes-handlers.ts's
// own SITE_SETTINGS_LINK / activation-preflight fix_url already builds
// (ui.ts's GET /admin/settings?site_id=<id> — the per-site settings editor,
// verified by grep, not invented). Duplicated as a small local helper rather
// than imported (this repo's own harness-duplication convention for a
// one-line, self-contained string builder) — reads the RAW, not-yet-resolved
// frame_context body param directly (no SectionPreviewFrame type widening
// needed just to carry a site_id through one render call). Absent/malformed
// frame_context or site_id -> null, never a fabricated href.
function siteSettingsHrefFromFrameContext(rawFrameContext: unknown): string | null {
  if (!isRecord(rawFrameContext)) return null;
  const rawSiteId = rawFrameContext["site_id"];
  if (typeof rawSiteId !== "string" || rawSiteId.trim() === "") return null;
  return `/admin/settings?site_id=${encodeURIComponent(rawSiteId.trim())}`;
}

// R2 P3 tail (item 4): the admin-preview TWIN of resolver.ts's exported
// resolveSavedFrameTemplateDefaultsFor — same table, same parser
// (frames.ts's parseSavedFrameTemplateDefaults), same null-degrade — so the
// Sections-tab preview's footer-picks lookup never disagrees with what the
// live page (resolver.ts) and the activation preview (quotes-handlers.ts)
// resolve. A LOCAL loader taking an already-collapsed ftid (this file's own
// D1 convention, mirroring quotes-handlers.ts's own loadSavedFrameTemplateDefaults)
// rather than the exported resolveSavedFrameTemplateDefaultsFor, because THIS
// caller's variant may be null (frame_context with no variant_public_id) and
// that export requires a real ResolvedActivatedFunnel-shaped variant.
async function loadSavedFrameTemplateDefaults(
  db: D1Database,
  ftid: number | null,
  quotePublicId?: string,
  prepared = false,
): Promise<EffectiveFrameConfig | null> {
  if (ftid !== null) {
    const row = await db
      .prepare("SELECT frame_json FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
      .bind(ftid)
      .first<{ frame_json: string | null }>();
    return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
  }
  if (quotePublicId === undefined) return null;
  try {
    const row = await db
      .prepare(
        `SELECT ft.frame_json AS frame_json
           FROM leadgen_quote_default_template qdt
           JOIN leadgen_frame_templates ft ON ft.id = qdt.frame_template_id
          WHERE qdt.quote_public_id = ? LIMIT 1`,
      )
      .bind(quotePublicId)
      .first<{ frame_json: string | null }>();
    return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
  } catch (error) {
    if (prepared) throw error;
    return null;
  }
}

async function previewFunnel(db: D1Database, publicId: string | null) {
  return db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ? LIMIT 1")
    .bind(publicId).first<LeadgenFunnelRow>();
}

async function drawingPages(db: D1Database, owner: "quote_id" | "variant_id", id: number) {
  const pages = (await planPages(db, owner, [id])).get(id)!;
  // Only the serial loaders can distinguish an empty page from missing attachments on a slotless shared page.
  if (pages.some(page => page.slots.every(slot => slot.candidates.length === 0))) {
    throw new Error("Preview page has no sections");
  }
  return pages;
}

// Missing identity refuses the frame. A missing bundle only disables the live page.
async function previewQuoteId(db: D1Database, id: number) {
  return db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(id).first<{ public_id: string }>();
}

function drawingQuote(db: D1Database, id: number) {
  return {
    identity: ahead(previewQuoteId(db, id)),
    // getBundleQuote can also throw synchronously while preparing the query.
    bundle: ahead(Promise.resolve().then(() => getBundleQuote(db, id))),
    shared: ahead(drawingPages(db, "quote_id", id)),
  };
}

// Parse + resolve the §13.4 frame_context body param. `explicitDesignId` is
// the request's own design_id (when sent it stays the layer-1 base in-frame —
// "existing design_id honored"); otherwise the funnel's variant design drives
// the composition exactly like the variant preview (getFunnelDesign registry
// rule for the variant-less call).
async function resolveSectionPreviewFrame(
  db: D1Database,
  raw: unknown,
  explicitDesignId: string | null,
  cache: KVNamespace,
  drawingFunnel?: ReturnType<typeof previewFunnel>,
): Promise<SectionPreviewFrameResult> {
  if (!isRecord(raw)) {
    return {
      kind: "invalid",
      fields: { frame_context: "frame_context must be a JSON object" },
    };
  }
  // §5.3 mode-5 empty state (ADDITIVE): `frame_context: { default: true }` —
  // no funnel exists (the Section is used by zero Quotes), so the unit
  // composes inside the DEFAULT template frame (effectiveFrame("centered")
  // via the same resolveFrameComposition path), template defaults only: no
  // theme, no variant overrides, no site branding. Identity fields are the
  // honest lg?_preview placeholders (the events-doc idiom — never faked live
  // ids).
  if (raw["default"] === true && raw["funnel_public_id"] === undefined) {
    const defaultDesign = getFunnelDesign(explicitDesignId);
    const composition = resolveFrameComposition(
      {
        frame_config_json: JSON.stringify({ version: 1, template: "centered" }),
        theme_json: null,
        frame_overrides_json: null,
      },
      defaultDesign,
    );
    return {
      kind: "ok",
      frame: {
        funnelPublicId: "lgf_preview",
        variantPublicId: null,
        variantContentVersion: null,
        quotePublicId: "lgq_preview",
        branding: null,
        composition,
        design: defaultDesign,
        sectionCount: 1,
      },
    };
  }
  const fields: FieldErrors = {};
  const funnelPublicId = trimmedString(raw["funnel_public_id"]);
  if (funnelPublicId === null) {
    fields["frame_context.funnel_public_id"] = "frame_context.funnel_public_id is required";
  }
  let variantPublicId: string | null = null;
  if (raw["variant_public_id"] !== undefined && raw["variant_public_id"] !== null) {
    variantPublicId = trimmedString(raw["variant_public_id"]);
    if (variantPublicId === null) {
      fields["frame_context.variant_public_id"] =
        "frame_context.variant_public_id must be a variant public id string";
    }
  }
  let siteId: string | null = null;
  if (raw["site_id"] !== undefined && raw["site_id"] !== null) {
    siteId = trimmedString(raw["site_id"]);
    if (siteId === null) {
      fields["frame_context.site_id"] = "frame_context.site_id must be a site id string";
    }
  }
  // R2 P2 FIX-FIRST (MAJOR-1 leg 2): `frame_context.draft_theme` — the
  // WORKING (not-yet-relied-on-storage) theme_json the caller wants this
  // composition resolved under, so a rail edit shows in the canvas without
  // depending on the write round-trip. This is the Templates canvas's OWN
  // established idiom (quotes-tabs/templates.ts posts draft_frame_config/
  // draft_theme to POST /variants/:id/preview, validated by
  // composedVariantPreviewResponse), brought to the section-preview endpoint
  // the Themes canvas uses — the Themes tab's section chooser previews ANY
  // active section, including ones that belong to no variant, so it cannot
  // use the variant endpoint (which 400s "section_public_id is not a section
  // of this variant"). Validated like its save, but for what the
  // funnel already stores (sentThemeProblems): structurally invalid → 400 (never a silent fallback);
  // absent → the funnel's STORED theme_json, byte-identical to today.
  let draftTheme: Record<string, unknown> | null = null;
  if (raw["draft_theme"] !== undefined && raw["draft_theme"] !== null) {
    const rawDraftTheme = raw["draft_theme"];
    if (!isRecord(rawDraftTheme)) {
      fields["frame_context.draft_theme"] = "frame_context.draft_theme must be a JSON object";
    } else if (readThemeForDisplay(rawDraftTheme).theme === null) {
      fields["frame_context.draft_theme"] = "frame_context.draft_theme is not a valid theme";
    } else {
      draftTheme = rawDraftTheme;
    }
  }
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  // Unknown funnel → 404 (§13.4).
  const funnel = await (drawingFunnel ?? previewFunnel(db, funnelPublicId));
  if (funnel === null) return { kind: "not_found" };
  const refused = draftTheme === null ? [] : sentThemeProblems(draftTheme, parseJsonColumn(funnel.theme_json));
  if (refused.length) return { kind: "invalid", fields: { "frame_context.draft_theme": refused.map(p => p.message).join(" ") } };

  // Optional variant — must belong to THIS funnel (layer-3 overrides + the
  // §11.1 progress total ride the variant).
  let variant: LeadgenFunnelVariantRow | null = null;
  let sectionCount = 1;
  // Only an editor drawing with a named version has a pending funnel read.
  const early = drawingFunnel ? drawingQuote(db, funnel.quote_id) : undefined;
  let liveRead: ReturnType<typeof loadPreviewLivePage> | undefined;
  let templateRead: ReturnType<typeof loadSavedFrameTemplateDefaults> | undefined;
  let themeRead: ReturnType<typeof getThemeRecord> | undefined;
  // An unsaved theme without looks of its own keeps the funnel's, as the theme save does (the version preview too).
  const ownLooks = previewObject(funnel.theme_json)?.["looks"];
  if (draftTheme !== null && draftTheme["looks"] === undefined && ownLooks !== undefined) draftTheme = { ...draftTheme, looks: ownLooks };
  const funnelTheme = draftTheme ?? previewObject(funnel.theme_json);
  const readTheme = async () => {
    const id = winningThemeId(funnelTheme, parseJsonColumn(variant?.frame_overrides_json ?? null));
    return id === null ? null : getThemeRecord(cache, id);
  };
  const readTemplate = (quoteId: string) => loadSavedFrameTemplateDefaults(
    db, variant?.frame_template_id ?? funnel.frame_template_id, quoteId, !!early);
  if (variantPublicId !== null) {
    variant = await db
      .prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ? AND funnel_id = ? LIMIT 1")
      .bind(variantPublicId, funnel.id)
      .first<LeadgenFunnelVariantRow>();
    if (variant === null) return { kind: "not_found" };
    // Start the version's reads alongside the count. Observe failures in the original order below.
    if (early) {
      liveRead = ahead(loadPreviewLivePage(db, funnel, variant, early));
      templateRead = ahead(early.identity.then(q => q && readTemplate(q.public_id)));
      themeRead = ahead(readTheme());
    }
    // Rework §4.3-11: the LIVE progress-bar total = shared-page sections +
    // the routed funnel's own sections (resolver.ts owns that exact
    // computation as a separate P1 slice — serve.ts's `resolved.sections`
    // is untouched here). This PREVIEW-only convenience number mirrors the
    // same two-part shape at the SAME rough fidelity it already had
    // pre-rework (a raw section COUNT, never a page/slot resolution): the
    // chosen variant's own count PLUS its owning quote's shared-page
    // (quote_id-owned) section count, so previewing a Section inside a
    // variant whose quote also has a shared page doesn't under-report steps
    // relative to what a live visitor would actually see.
    const counted = await db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM leadgen_funnel_variant_sections WHERE variant_id = ?1) +
           (SELECT COUNT(*) FROM leadgen_funnel_variant_sections WHERE quote_id = ?2) AS n`,
      )
      .bind(variant.id, funnel.quote_id)
      .first<{ n: number }>();
    if (early && !counted) return { kind: "not_found" };
    sectionCount = Math.max(1, Number(counted?.n ?? 0));
  }

  // The owning quote's public id (root identity attr — the funnel always has
  // one; a broken FK degrades to Not Found rather than a corrupt render).
  const quote = await (early?.identity ?? previewQuoteId(db, funnel.quote_id));
  if (quote === null) return { kind: "not_found" };
  // R6-INT3: one read of the quote's saved dyn settings feeds both the header counter and the live dyn-page check.
  const live = await (liveRead ?? loadPreviewLivePage(db, funnel, variant));
  if (early && live === null) return { kind: "not_found" }; // Let the serial read decide a missing bundle.
  const progressCounter = (live?.dyn?.quote as { progress?: { counter?: SectionPreviewFrame["progressCounter"] } } | undefined)
    ?.progress?.counter;

  // R2 P3 tail (item 4) — resolved ONCE, unconditionally (coordinator
  // ruling: "the clause is one truth on every surface, so both calls in
  // this function are yours" — the composition call below needs this
  // exactly as much as the branding-picks call inside the site_id branch,
  // and both must read the IDENTICAL saved-template row, never two
  // independent lookups that could disagree). Same precedence/null-degrade
  // as resolver.ts's resolveSavedFrameTemplateDefaultsFor and quotes-
  // handlers.ts's own loadSavedFrameTemplateDefaults: variant.frame_template_id
  // ?? funnel.frame_template_id ?? the per-quote default (quote.public_id).
  const previewSavedTemplateDefaults = await (templateRead ?? readTemplate(quote.public_id));

  // site_id (C4): ANY CMS site is legal — branding preview needs no
  // activation and creates none. Unknown site → 404 (the variant-preview rule).
  let branding: SiteBranding | null = null;
  if (siteId !== null) {
    const site = await db
      .prepare("SELECT id FROM sites WHERE id = ? LIMIT 1")
      .bind(siteId)
      .first<{ id: string }>();
    if (site === null) return { kind: "not_found" };
    // R2 P3 (element J) D2 — the SAME raw frame_config_json/frame_overrides_json
    // resolveFrameComposition below reads, merged once here purely to find a
    // footer's picked legal-links leg (unrelated to that call's theme_json
    // resolution, so this needs none of it).
    //
    // R2 P3 tail (item 4) — the third resolveEffectiveFrameOnly caller the
    // blocker round missed: without saved_template_defaults, a template-seeded
    // funnel (frame_template_id set, frame_config_json never written) resolved
    // NO frame here, so the Sections-tab preview showed no footer region while
    // the live page (resolver.ts) and the Templates-tab activation preview
    // (quotes-handlers.ts) — both already carrying this fix — rendered one.
    const previewFrame = resolveEffectiveFrameOnly({
      frame_config_json: funnel.frame_config_json,
      theme_json: funnel.theme_json,
      frame_overrides_json: variant?.frame_overrides_json ?? null,
      saved_template_defaults: previewSavedTemplateDefaults,
    });
    branding = await resolveSiteBranding(db, siteId, footerLegalPagePicks(previewFrame));
  }

  // Layer-1 base: the request's explicit design_id when sent (honored
  // in-frame), else the variant's stored design, else the registry default.
  const design = getFunnelDesign(explicitDesignId ?? variant?.funnel_design_id ?? null);
  // v3.1 §10.1/§12 (fix round): resolve the funnel/variant's OWN assigned
  // theme_id (winningThemeId — variant frame_overrides_json.theme_id over
  // funnel theme_json.theme_id) the SAME way the live path does, so a
  // section-in-frame preview with NO explicit theme_id override (§10.6, the
  // separate mechanism in previewSectionHandler below) still matches what a
  // real visitor would see — "runtime, quote preview, and section-in-frame
  // preview share identical resolution." An unknown/deleted id degrades to
  // null (never throws), same as the live path.
  // R2 P2 FIX-FIRST (MAJOR-1 leg 2): a supplied draft_theme REPLACES the
  // funnel's stored theme_json for THIS render only (nothing persists) —
  // including for the winning-theme_id resolution, so a draft that is itself
  // a {theme_id} reference still fetches + composes its KV record.
  const effectiveThemeJson = draftTheme !== null ? JSON.stringify(draftTheme) : funnel.theme_json;
  // D9/B3: with the funnel's own values beside theme_id on top, as the live page draws it.
  const naturalThemeRecord = withFunnelOwnValues(await (themeRead ?? readTheme()), effectiveThemeJson);
  // R2 P3 tail (item 4, coordinator-extended scope) — the SIBLING call the
  // named fix alone left blind: without saved_template_defaults here, a
  // template-seeded funnel (frame_config_json truly absent) resolved
  // composition === null (serve.ts resolveFrameComposition's own
  // frameColumnTrulyAbsent gate, no explicit theme/inline-design signal to
  // synthesize the narrow default either), so previewSectionHandler's
  // composition===null fork always took renderLegacyShell — which takes NO
  // siteBranding/branding param at all — regardless of the branding fix
  // above. Same resolved row (previewSavedTemplateDefaults, computed once
  // above) threaded through, exactly like resolver.ts's live serve and
  // quotes-handlers.ts's activation preview: one truth on every surface.
  const frameSource = {
    frame_config_json: funnel.frame_config_json,
    theme_json: effectiveThemeJson,
    frame_overrides_json: variant?.frame_overrides_json ?? null,
    saved_template_defaults: previewSavedTemplateDefaults,
  };
  let composition = resolveFrameComposition(frameSource, design, naturalThemeRecord);
  // S2-B2: the frame's old fields at funnel precedence where the saved theme stores the key (look/precedence.ts).
  const funnelLooks = funnelLooksWithOldFields(funnelLooksOf(funnelTheme), naturalThemeRecord?.looks, funnelTheme,
    funnel.frame_config_json);
  const resolved = live && previewLiveBundle(live);
  const marker = readEngineMarker(funnel.theme_json);
  const liveConfig = resolved && buildPublicConfig(
    resolved, composition?.effectiveTokens.design ?? design, undefined, undefined, undefined, marker,
  );
  // S2 item 5 (serve.ts renderFunnelShell): on a newer-engine funnel the frame draws each frame look control's stored
  // value through its old field too, in memory (look/precedence.ts frameConfigWithLooks; progress look fields only).
  const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
  if (decideEngine({ config: liveConfig ?? ({ sections: [] } as unknown as LeadgenPublicConfig), themeDyn: naturalThemeRecord?.dyn,
    framePacks: framePacks.length, marker }) === "dyn") {
    const shownFrame = frameConfigWithLooks(funnel.frame_config_json, { saved: naturalThemeRecord?.looks, funnel: funnelLooks });
    if (shownFrame !== funnel.frame_config_json) {
      frameSource.frame_config_json = shownFrame as string;
      composition = resolveFrameComposition(frameSource, design, naturalThemeRecord);
    }
  }
  return {
    kind: "ok",
    frame: {
      funnelPublicId: funnel.public_id,
      variantPublicId: variant?.public_id ?? null,
      variantContentVersion: variant?.content_version ?? null,
      quotePublicId: quote.public_id,
      branding,
      progressCounter,
      themeRecord: naturalThemeRecord,
      funnelDyn: funnelOwnDyn(effectiveThemeJson),
      funnelLooks,
      funnelTheme,
      liveConfig,
      stored: resolved,
      headerSource: resolved?.dyn?.quote?.header ? resolved : undefined,
      engineMarker: marker,
      composition,
      frameSource,
      design,
      sectionCount,
    },
  };
}

// R6-INT3: serve.ts decides "is this a dyn page" from the page's public config (usesDynamic) — and that config's
// dyn comes from the quote's saved dyn settings, so a quote can be dyn through a quote-level setting alone (the
// header progress counter). The preview builds the same config from the same stored rows the live resolver reads
// (shared first page + the served version's pages, resolveQuoteDyn), so both sides take the same branch.
async function loadPreviewLivePage(db: D1Database, funnel: LeadgenFunnelRow, variant: LeadgenFunnelVariantRow | null,
  early?: ReturnType<typeof drawingQuote>) {
  try {
    const own = early && variant ? ahead(drawingPages(db, "variant_id", variant.id)) : undefined;
    const [bundleQuote, served] = await Promise.all([
      early?.bundle ?? getBundleQuote(db, funnel.quote_id),
      variant !== null ? variant : getControlVariantForFunnel(db, funnel.id),
    ]);
    if (bundleQuote === null) return null;
    const { quote_settings_json: settings, ...quote } = bundleQuote;
    const [sharedPages, variantPages, { dyn }] = await Promise.all([
      early?.shared ?? loadSharedPages(db, quote.id).catch(() => []),
      served === null ? [] : own ?? loadVariantPages(db, served.id),
      // No served version: the quote's own areas still give the counter (the preview-progress.ts -1 idiom).
      resolveQuoteDyn(db, settings, { quoteId: quote.id, funnelId: funnel.id, variantId: served?.id ?? -1 }, funnel.theme_json),
    ]);
    return { quote, funnel, served, dyn, pages: dedupeSharedFirstPage([...sharedPages, ...variantPages], sharedPages.length) };
  } catch (error) {
    if (early) throw error;
    // An older schema without the dyn settings or page tables previews as before (no counter, no saved dyn).
    if (/no such (?:table|column)/i.test(String(error) + String((error as Error)?.cause ?? ""))) return null;
    throw error;
  }
}

function previewLiveBundle(live: NonNullable<Awaited<ReturnType<typeof loadPreviewLivePage>>>): ResolvedActivatedFunnel | null {
  const { quote, funnel, served, dyn, pages } = live;
  if (served === null) return null;
  return {
    site_quote: { id: 0, site_id: "preview", quote_id: quote.id, enabled: 0, slug: null,
      settings_overrides_json: null, created_at: 0, updated_at: 0 },
    quote, funnel, variant: served, sections: sectionsFromPages(pages), pages, ga4_measurement_id: null,
    assignment: singleControlAssignmentDims(served), ...(dyn !== undefined && { dyn }),
  };
}

// Both preview routes can render without a site activation. Match resolvedBundle's
// active, off-page header lookup against the quote settings already read for the preview.
export async function loadPreviewHeader(
  db: D1Database, dyn: LeadgenPublicConfig["dyn"], sections: readonly LeadgenSectionRow[],
): Promise<ResolvedFunnelSection[] | undefined> {
  const area = dyn?.quote?.header === undefined ? undefined : projectHeaderArea(dyn.quote.header);
  if (!area || sections.some(section => section.public_id === area.section)) return;
  const section = await db.prepare(`SELECT * FROM leadgen_sections
    WHERE public_id = ? AND display_mode = 'header' AND status = 'active'`)
    .bind(area.section).first<LeadgenSectionRow>().catch(() => null);
  if (!section) return;
  const header = [{ position: 0, section }];
  applyQuotePartLooks(header, dyn);
  return header;
}

// As in renderFunnelShell, slots follow top-level parts. Nested parts share
// the section's answer claims and positional ids, even across different slots.
export function renderPreviewHeader(
  section: LeadgenSectionRow, slots: HeaderArea["slots"], tokens: EffectiveTokens, branding?: SiteBranding | null,
  nodes = parseSectionComponents(section.content_json),
) {
  const partId = sectionDynPartId(nodes);
  const answerKeyClaims = collectAnswerKeyClaims(nodes);
  const ctx: LeadgenSectionRenderCtx = {
    headline_text: section.headline_text,
    subheadline_text: section.subheadline_text ?? null,
    design_overrides: parseSectionDesignOverrides(section.design_overrides_json),
    theme_controls: tokens.theme_controls,
    picture_branding: branding ?? null,
  };
  const parts = nodes.map(node => renderComponent(node, tokens.design as FunnelDesign, 1, {
    ctx, suppressContinue: false, deferContinue: false, continueSeen: false, deferredContinue: undefined,
    errorBoundFields: new Set(), answerKeyClaims,
  }, partId));
  return renderHeaderSlots(parts, slots);
}

/** R-h′ (§6 rule 4): the engine inputs of the page a preview is opened in, as serve.ts renderFunnelShell decides (its
 *  live config, the theme drawn, the frame's progress packs, the funnel's marker), plus the preview override. A
 *  standalone section preview (no funnel frame, no theme_from page) has none: it decides from the section alone, as
 *  before. */
interface PreviewPageEngine {
  liveConfig?: LeadgenPublicConfig | null;
  themeDyn?: Record<string, unknown> | null;
  framePacks: number;
  marker?: boolean;
  previewOverride?: Engine;
}

// The unsaved draft of the edited section, as the public config would carry it once saved (config-dto.ts
// section projection: dyn parts, section dyn fields, continue timing, pop-up mode). A preview engine override wins.
// R-h′: decided with the page's own inputs (none for a standalone preview).
function draftUsesDynamic(body: Record<string, unknown>, nodes: LeadgenComponentNode[], page: PreviewPageEngine): boolean {
  const draftDyn = previewObject(body.dyn ?? body.dyn_json);
  const timing = previewObject(body.continue_timing ?? body.continue_timing_json);
  const dyn: Record<string, unknown> = {};
  for (const field of dynSectionFields()) {
    if (!draftDyn || !Object.hasOwn(draftDyn, field.key)) continue;
    const projected = field.project(draftDyn[field.key]);
    if (projected !== undefined) dyn[field.key] = projected;
  }
  const section = {
    components: draftPackComponents(nodes),
    ...(Object.keys(dyn).length > 0 && { dyn }),
    ...(hasPublicDynamicValue(timing) && { continue_timing: timing }),
    ...(body["display_mode"] === "popup" && { display_mode: "popup" }),
  };
  return decideEngine({ config: { sections: [section] } as unknown as LeadgenPublicConfig, themeDyn: page.themeDyn,
    framePacks: page.framePacks, marker: page.marker, previewOverride: page.previewOverride }) === "dyn";
}
function previewObject(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "string" ? parseObjectColumn(raw) : isRecord(raw) ? raw : null;
}

// A binding can create props.dyn. Use the result for drawing, hydration and pack selection,
// keeping the draft for engine decisions. nodesWithOldLooks has already lifted part overrides.
function previewMarkupNodes(nodes: LeadgenComponentNode[], theme?: Looks): LeadgenComponentNode[] {
  let out: LeadgenComponentNode[] | undefined;
  for (const [i, node] of nodes.entries()) {
    if (!isRecord(node)) continue;
    const looks = theme && node.look ? mergeThemeLooks(theme, node.look) : node.look ?? theme;
    let shown = looks ? markupRecord(node, looks, partLookRows(node)) : node;
    if (Array.isArray(shown.children)) {
      const children = previewMarkupNodes(shown.children, theme);
      if (children !== shown.children) shown = { ...shown, children };
    }
    if (shown !== node) (out ??= nodes.slice())[i] = shown;
  }
  return out ?? nodes;
}

// A draft may use options on a layout container that disappears in the public
// projection. Give the registry its usual component.dyn shape for pack lookup.
// Fix round 1 (R-f, §6 rule 4): each part's option group is the one the public projection publishes for it
// (toPublicComponent), so an empty or unknown group decides the engine as on the visitor page.
function draftPackComponents(nodes: LeadgenComponentNode[]): PublicSectionComponent[] {
  return nodes.map(node => withoutOutlineName(node)).map(node => {
    const dyn = node.props?.dyn === undefined ? undefined : toPublicComponent(structuredClone(node)).dyn;
    return {
      type: node.type,
      question_id: node.question_id,
      props: {},
      ...(dyn !== undefined && { dyn }),
      ...(node.look !== undefined && { look: node.look }),
      ...(Array.isArray(node.children) && { children: draftPackComponents(node.children) }),
    };
  });
}

// R5-REV-B: dynamic parts paint with the theme's --lg-dyn-role-* colours (a Text soft box mixes Brand into
// the Card colour). The visitor page defines them in its dynamic theme sheet; the Studio canvas and preview
// get the same block for the theme they draw, so the operator sees the visitor's colours. A unit with no
// dynamic setting keeps its stylesheet bytes.
// draw-api §8 (S2-3.5): `looks` adds the look sheets under the shared scope root — the theme looks given, then the
// draft parts' own looks (the edits not saved yet). Newer engine only; absent ⇒ unchanged bytes.
// R-h′: the page's engine, over its screens and inputs with the draft's parts beside them, so a newer-engine page draws
// an unsaved part look; usesDynamic only adds up, so a classic page (and a standalone preview) decides as the draft
// parts alone did. `visitorSheet`: this css already carries the newer-engine visitor page's own dyn sheet (serve.ts
// dynamicPageCss: its role colours inside dynThemeCss, its packs' rules, its looks), so the framed preview
// adds only the draft's pack rules in the inspector. Standalone canvases supply their own looks here.
function hasPartLook(node: LeadgenComponentNode): boolean {
  return Object.keys(previewObject(node.look) ?? {}).length > 0 ||
    (Array.isArray(node.children) && node.children.some(hasPartLook));
}

type LookSheetPlace = Required<Pick<LookCssOptions, "place" | "reduce">>;
function previewDynRoleCss(
  nodes: LeadgenComponentNode[], roles: EffectiveTokens["roles"], inspector: boolean, page: PreviewPageEngine,
  looks?: { levels: LookLevels; parts: LeadgenComponentNode[]; design: EffectiveTokens["design"]; at: LookSheetPlace }, visitorSheet = false,
): string {
  const config = { sections: [{ components: draftPackComponents(nodes) }] } as unknown as LeadgenPublicConfig;
  const onPage = page.liveConfig ? { ...page.liveConfig, sections: [...page.liveConfig.sections, ...config.sections] } : config;
  // A frameless canvas still draws stored looks, including the containers flattenComponents skips.
  const stored = looks && nodes.some(hasPartLook);
  const dyn = decideEngine({ config: onPage, themeDyn: page.themeDyn, framePacks: page.framePacks, marker: page.marker,
    previewOverride: page.previewOverride }) === "dyn";
  if (!dyn && !stored) return "";
  const css = (visitorSheet ? "" : dynRoleVarsCss(roles)) + storyPhotoCss(flattenComponents(nodes), roles) +
    (inspector && dyn ? dynamicPartCss(packsFor(config, undefined, undefined, page.marker).first) : "");
  if (!looks) return css;
  const { levels, parts, design, at } = looks;
  return css + (visitorSheet ? "" : themeLookSheet(LOOK_SCOPE, levels, design.breakpoints, { design, ...at })) +
    partLookSheet(LOOK_SCOPE, parts, design.breakpoints, { design, levels, ...at });
}

async function previewRuntimeScripts(
  config: LeadgenPublicConfig, nodes: LeadgenComponentNode[], draftDyn: Record<string, unknown> | null,
  markupParts: PublicSectionComponent[] | undefined,
  themeDyn?: Record<string, unknown> | null,
  // C-34/C-37: the saved theme's groups with the funnel's own under them choose packs; only themeDyn makes it dynamic.
  packDyn: Record<string, unknown> | null | undefined = themeDyn,
  // draw-api §7: the theming funnel's engine marker and the preview engine override (draws only, never stored).
  // R-h′: and its frame's progress packs (0 with no theming funnel).
  engine: { framePacks?: number; marker?: boolean; previewOverride?: Engine } = {},
  themeLooks?: Looks,
): Promise<string> {
  const draftConfig = { ...config, sections: [{
    ...config.sections[0]!,
    ...(draftDyn && Object.keys(draftDyn).length > 0 && { dyn: draftDyn }),
    components: draftPackComponents(nodes),
  }] };
  const inlineJs = (js: string) => js.replace(/<\/script/gi, "<\\/script");
  // P15 A1: a saved theme's dyn groups make a visitor page dynamic and choose packs (serve.ts packsFor(config, dyn)).
  const { framePacks = 0, marker, previewOverride } = engine;
  if (decideEngine({ config, themeDyn, framePacks, marker, previewOverride }) !== "dyn" &&
    decideEngine({ config: draftConfig, themeDyn, framePacks, marker, previewOverride }) !== "dyn") {
    return `<script data-lg-runtime-version="${LEADGEN_TEMPLATE_VERSION}">${inlineJs(LEADGEN_RUNTIME_JS)}</script>`;
  }
  const [{ LG_DYN_ENGINE_JS }, { LG_DYN_PACKS }] = await Promise.all([
    import("../../public/leadgen/dynamic/client/dyn-engine.generated"),
    import("../../public/leadgen/dynamic/packs.generated"),
  ]);
  // One screen. The registry visits stored and drawn options together, before the always packs.
  const names = [...new Set([...packsFor(config, packDyn, markupParts && [markupParts], marker, themeLooks, { first: nodes }).first,
    ...(themeLooks ? stuckRowPacks(themeLooks) : [])])];
  let scripts = `<script data-lg-dyn-engine>${inlineJs(LG_DYN_ENGINE_JS)}</script>`;
  for (const name of names) {
    const pack = LG_DYN_PACKS[name];
    if (pack) scripts += `<script data-lg-dyn-pack="${escapeHtml(name)}">${inlineJs(pack.js)}</script>`;
  }
  if (names.includes("reviews") && !names.includes("l3-containers")) {
    const slides = LG_DYN_PACKS["l3-containers"];
    if (slides) scripts += `<script type="text/plain" data-studio-review-slides>${inlineJs(slides.js)}</script>`;
  }
  return scripts;
}

// The visitor page draws nothing where the logo is missing. The editor's hint and its link lie over the picture
// there, right under the header, so they cover neither the brand name nor the back arrow. Beside a brand name they share one box.
const hintBox = ".lg-header-inner>div:has(>.lg-frame-logo-fallback)", ownHint = ":not(.lg-header-inner>div)>.lg-frame-logo-fallback";
export const logoHintCss = `.lg-frame-header--static:has(.lg-frame-logo-fallback){position:relative}` +
  `:is(${hintBox},${ownHint},${ownHint}-link){position:absolute;z-index:5;top:100%;left:50%;transform:translateX(-50%);white-space:nowrap}` +
  `${ownHint}-link{margin-top:40px!important}`;

export async function previewSectionHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  ensureDynamicRegistered();

  const rawContent = body["content_json"] ?? body["content"];
  let content: LeadgenSectionContent = { components: [] };
  if (typeof rawContent === "string") {
    if (rawContent.trim() === "") {
      return c.json({ error: "Validation failed", fields: { content_json: "content_json is required" } }, 400);
    }
    try {
      const parsed = JSON.parse(rawContent) as unknown;
      content = isRecord(parsed) && Array.isArray(parsed["components"])
        ? { components: parsed["components"] as LeadgenSectionContent["components"] }
        : { components: [] };
    } catch {
      return c.json({ error: "Validation failed", fields: { content_json: "content_json must be valid JSON" } }, 400);
    }
  } else if (isRecord(rawContent) && Array.isArray(rawContent["components"])) {
    content = { components: rawContent["components"] as LeadgenSectionContent["components"] };
  } else {
    return c.json({ error: "Validation failed", fields: { content_json: "content_json is required" } }, 400);
  }

  // --- §9.2 parameter parse (design_id / viewport / sim) --------------------
  const rawDesignId = body["design_id"];
  if (rawDesignId !== undefined && rawDesignId !== null && typeof rawDesignId !== "string") {
    return c.json(
      { error: "Validation failed", fields: { design_id: "design_id must be a string" } },
      400,
    );
  }
  // Absent/unknown → the default design (§14.1 registry rule). The RESOLVED
  // design drives the wrapper attribute, the CSS scope, and the echo below —
  // this replaces the previous getFunnelDesign(null) hardcode.
  const design = getFunnelDesign(typeof rawDesignId === "string" ? rawDesignId : null);

  // --- v3.1 §10.6/§12 preview theme_id (ADDITIVE) ----------------------------
  // Optional operator override for the Section Builder's "Preview theme"
  // switcher: re-renders THIS unit under a chosen KV `lg-funnel-themes`
  // record via the identical resolveTokens the composed frame_context branch
  // below already calls (§12 parity — one token-resolution function, never a
  // second rendering system). Absent theme_id → themeTokens stays null and
  // every downstream read below falls back to its pre-existing source
  // (frame composition, then the plain resolved design) — BYTE-IDENTICAL to
  // today.
  const rawThemeId = body["theme_id"];
  if (rawThemeId !== undefined && rawThemeId !== null && typeof rawThemeId !== "string") {
    return c.json({ error: "Validation failed", fields: { theme_id: "theme_id must be a string" } }, 400);
  }
  let themeTokens: EffectiveTokens | null = null;
  let pickedThemeRecord: ThemeRecord | null = null;
  let pickedFunnelDyn: ThemeDyn | undefined;
  if (typeof rawThemeId === "string" && rawThemeId.trim() !== "") {
    const themeRecord = pickedThemeRecord = await getThemeRecord(c.env.CACHE, rawThemeId.trim());
    if (themeRecord === null) {
      return c.json(
        { error: "Validation failed", fields: { theme_id: `theme '${rawThemeId}' does not exist` } },
        400,
      );
    }
    themeTokens = resolveTokens(design, { theme_id: themeRecord.id }, null, themeRecord);
  }

  const rawViewport = body["viewport"];
  if (rawViewport !== undefined && rawViewport !== null && rawViewport !== "desktop" && rawViewport !== "mobile") {
    return c.json(
      { error: "Validation failed", fields: { viewport: 'viewport must be "desktop" or "mobile"' } },
      400,
    );
  }
  const viewport = rawViewport === "desktop" || rawViewport === "mobile" ? rawViewport : undefined;

  const simParse = parsePreviewSim(body["sim"]);
  if (simParse.error !== null) {
    return c.json({ error: "Validation failed", fields: simParse.error }, 400);
  }
  const sim = simParse.sim;

  // draw-api §7 preview override (ADDITIVE): `engine: "dyn" | "classic"` draws this preview with that engine at every
  // engine decision below; it only draws and is never stored. Absent → every decision is today's, byte-identical.
  const rawEngine = body["engine"];
  if (rawEngine !== undefined && rawEngine !== "dyn" && rawEngine !== "classic") {
    return c.json({ error: "Validation failed", fields: { engine: 'engine must be "dyn" or "classic"' } }, 400);
  }
  const previewOverride: Engine | undefined = rawEngine;

  // --- v2.5 03 §3.4 sectionCtx (ADDITIVE body params) ------------------------
  // The draft's Section-row fields, when the caller sends them: canonical
  // headline/subheadline text (bound-node resolution), continue_mode (§11.5
  // ownership), design_overrides (§9.5 layer 4). A legacy body carries none →
  // the ctx is the empty-text default and every unbound node renders
  // byte-identically (regression-pinned). No frame context in Phase A
  // (`frame_context` is the 13 §13.4 Phase-C extension).
  const ctxHeadlineRaw = body["headline"] ?? body["headline_text"];
  const ctxSubheadlineRaw = body["subheadline"] ?? body["subheadline_text"];
  const ctxContinueRaw = body["continue_mode"];
  const ctxOverridesRaw = body["design_overrides"] ?? body["design_overrides_json"];
  // The V2 canvas and Play can render a draft with no ImageBlock at all.
  const studioRequest = body.studio_preview === true || body.studio_canvas === true || body.studio_play === true;
  const inspector = studioRequest || body.picture_editor === true || body.match_live === true || isRecord(body.theme_from);
  // The editor's view holds the old field beside the look it is stored as (partReadBack), so its panel can show it. Drawn like that the
  // two compete: the shown width ran past a phone's edge, and a new pick stayed unseen until it was saved. Draw what a save stores.
  // ponytail: a text search for a stored look, cards and groups included (flattenComponents leaves those out). A false hit costs one read.
  const draftJson = inspector ? JSON.stringify(content.components) : "";
  const drawnId = (draftJson.includes('"look":{') || (body.look_read_back === true && /"height":"(small|medium|large)"/.test(draftJson))) && body["section_public_id"];
  const context = body["frame_context"];
  const funnelId = inspector && isRecord(context) && trimmedString(context.variant_public_id) && trimmedString(context.funnel_public_id);
  const request = c;
  const readDrawing = async (prepare = false) => {
    // The retry must read fresh rows even when the prepared attempt cached an empty answer.
    const c: Pick<AdminContext, "env"> = prepare
      ? { env: { ...request.env, DB: withRequestReadCache(request.env.DB) } } : request;
    const sectionRead = typeof drawnId === "string" && drawnId ? resolveSectionRow(c.env.DB, drawnId) : null;
    const drawingFunnel = prepare && funnelId ? ahead(previewFunnel(c.env.DB, funnelId)) : undefined;
    const readFrame = () => resolveSectionPreviewFrame(
      c.env.DB, context, typeof rawDesignId === "string" ? rawDesignId : null, c.env.CACHE, drawingFunnel);
    const earlyFrame: Promise<SectionPreviewFrameResult> | undefined = prepare ? ahead(readFrame()) : undefined;
    // Start on the named row unless we already know there's nothing to convert. Only the full lookup decides.
    let needsLookup: boolean | undefined;
    if (sectionRead && drawingFunnel) {
      sectionRead.catch(() => { needsLookup = false; });
      ahead(drawingFunnel.then(async f => {
        if (needsLookup === undefined) await Promise.resolve(); // Allow a simultaneous section read to settle.
        if (f && needsLookup !== false) await funnelEngines(c.env.DB, c.env, [f.id]);
      }));
    }
    const drawnRow = sectionRead && await sectionRead;
    if (!drawnRow) needsLookup = false;
    let draftContent = content;
    if (drawnRow) {
      const draft = content as unknown as Record<string, unknown>;
      let own = draft;
      // An edit the save would refuse (a bar's colour typed halfway) is drawn as the editor sent it. The save itself still refuses it.
      try { own = partsAsStored(parseJsonColumn(drawnRow.content_json), draft, body["look_read_back"] === true); } catch { /* as sent */ }
      needsLookup = own !== draft;
      if (own !== draft && await sectionOnNewerEngine(c, drawnRow)) draftContent = own as unknown as LeadgenSectionContent;
    }
    const resolvedFrame = context == null ? null : await (earlyFrame ?? readFrame());
    return { drawnRow, draftContent, resolvedFrame };
  };
  // Only a complete drawing can use prepared reads. Re-read everything once in the original order on any failure or refusal.
  const prepared = funnelId ? await readDrawing(true).catch(() => null) : null;
  const { drawnRow, draftContent, resolvedFrame } = prepared?.resolvedFrame?.kind === "ok" ? prepared : await readDrawing();
  content = draftContent;
  const sectionCtx: LeadgenSectionRenderCtx = {
    classic_studio: !inspector,
    headline_text: typeof ctxHeadlineRaw === "string" ? ctxHeadlineRaw : "",
    subheadline_text: typeof ctxSubheadlineRaw === "string" ? ctxSubheadlineRaw : null,
    design_overrides: parseSectionDesignOverrides(
      typeof ctxOverridesRaw === "string"
        ? ctxOverridesRaw
        : isRecord(ctxOverridesRaw)
          ? JSON.stringify(ctxOverridesRaw)
          : null,
    ),
  };
  if (ctxContinueRaw === "button" || ctxContinueRaw === "auto_advance") {
    sectionCtx.continue_mode = ctxContinueRaw;
  }
  // I-F3 (ADDITIVE): the Studio canvas asks to see buttons visitors don't
  // (a second plain Continue) so the operator can select and finish them.
  // Only the literal `true` opts in; every other body renders as before.
  if (body["studio_hidden_buttons"] === true) sectionCtx.studio_hidden_buttons = true;

  // --- v2.5 13 §13.4 frame_context (ADDITIVE, Phase C) ----------------------
  // Present → resolve (funnel ⊕ optional variant ⊕ optional site) into the
  // effective composition; the unit below renders under the EFFECTIVE design
  // and composes inside renderQuoteFrame. Absent → frame stays null and the
  // unit-only path runs byte-identically (regression-pinned).
  let frame: SectionPreviewFrame | null = null;
  let header: ResolvedFunnelSection[] | undefined;
  let editingHeader = false;
  if (resolvedFrame) {
    if (resolvedFrame.kind === "invalid") {
      return c.json({ error: "Validation failed", fields: resolvedFrame.fields }, 400);
    }
    if (resolvedFrame.kind === "not_found") return c.json({ error: "Not Found" }, 404);
    frame = resolvedFrame.frame;
    // Both Studio views echo the assigned theme. Keep the funnel overrides when the pick is unchanged.
    const studioTheme = body.picture_editor === true || (body.look_read_back === true && body.match_live === true);
    if (studioTheme && pickedThemeRecord && frame.themeRecord?.id === pickedThemeRecord.id && frame.composition) {
      pickedThemeRecord = frame.themeRecord;
      themeTokens = frame.composition.effectiveTokens;
    }
    // A saved theme shown without a funnel: a page made with it starts on the newer engine (POST /quotes), which draws the theme's looks.
    if (pickedThemeRecord && frame.liveConfig === undefined) frame.engineMarker = true;
    if (frame.headerSource) {
      header = await loadPreviewHeader(c.env.DB, frame.headerSource.dyn, frame.headerSource.sections.map(row => row.section));
      // The canvas sends the edited id even when it omits display_mode.
      editingHeader = typeof body.section_public_id === "string" && body.section_public_id === header?.[0]?.section.public_id
        && body.display_mode !== "popup";
    }
    // 13 §13.1 bullet 4 / §11.5: a composed frame owns the Continue placement —
    // thread the section_slot fields exactly like renderVariantSectionsHtml.
    if (frame.composition !== null) {
      sectionCtx.continue_placement = frame.composition.frame.section_slot.continue_placement;
      sectionCtx.continue_style_role = frame.composition.frame.section_slot.continue_style_role;
      if (body["match_live"] === true && !editingHeader) {
        // The live parser preserves positional dynamic part IDs before the
        // top-level frame-scope filter in serve.ts:1059–1060. Read from the draft as a save stores it (above), not from the
        // text the editor sent: there the look's earlier value still stands beside a new pick, and wins.
        // Keep the converted draft above, including any dissolved row joins.
        const nodes = parseSectionComponents(JSON.stringify(content));
        content.components = nodes.filter((n) => COMPONENT_CATALOG[n.type]?.scope !== "frame");
      }
    }
  }
  // P15 A1: Play renders bare screens (no frame_context) but must look like the visitor page. theme_from names the
  // picked funnel/version; its theme resolves exactly as the composed frame_context branch resolves it (winning saved
  // theme, or the funnel's inline theme) and themes this unit like a "Preview theme" pick. An explicit theme_id wins.
  // Absent → nothing changes.
  // A saved theme's dyn styles apply inside a composed frame (#lg-funnel-root[data-frame-template], theme-dyn.ts), so
  // the Play document carries the visitor root's frame-template mark when the funnel composes a frame.
  let themeFrameTemplate: string | null = null;
  let themeEngineMarker: boolean | undefined;
  let themeFrame: SectionPreviewFrame | null = null;
  if (frame === null && themeTokens === null && body["theme_from"] !== undefined && body["theme_from"] !== null) {
    const themed = await resolveSectionPreviewFrame(
      c.env.DB, body["theme_from"], typeof rawDesignId === "string" ? rawDesignId : null, c.env.CACHE);
    if (themed.kind === "invalid") return c.json({ error: "Validation failed", fields: themed.fields }, 400);
    if (themed.kind === "not_found") return c.json({ error: "Not Found" }, 404);
    // resolveSectionPreviewFrame reads it with getThemeRecord: the whole saved record.
    const record = themed.frame.themeRecord ?? null;
    themeFrame = themed.frame;
    pickedThemeRecord = record;
    pickedFunnelDyn = themed.frame.funnelDyn;
    themeEngineMarker = themed.frame.engineMarker;
    themeFrameTemplate = themed.frame.composition?.frame.template ?? null;
    themeTokens = themed.frame.composition?.effectiveTokens
      ?? (record !== null ? resolveTokens(design, { theme_id: record.id }, null, record) : null);
  }
  // v3.1 §7/§12 (adversarial review MAJOR-1): thread the resolved theme_
  // controls into sectionCtx too — the explicit theme_id override
  // (themeTokens) wins over the frame's natural resolution, mirroring the
  // SAME precedence renderDesign already applies below, and scoped to
  // `frame !== null` for the SAME reason (a theme_id override has no effect
  // outside the composed branch — see the renderDesign comment above).
  // R5-B2: with no frame picked, a "Preview theme" pick (theme_id) themes the unit too: its controls here, its
  // design for the markup and the unit-only stylesheet below. No theme_id leaves the unit-only path unchanged.
  const themeControls = frame !== null
    ? themeTokens?.theme_controls ?? frame.composition?.effectiveTokens.theme_controls
    : themeTokens?.theme_controls;
  if (themeControls !== undefined) sectionCtx.theme_controls = themeControls;
  if (body["picture_editor"] === true) {
    const site = body["picture_site"], quote = body["picture_quote"], section = body["section_public_id"];
    sectionCtx.picture_branding = frame?.branding ?? null;
    if (!sectionCtx.picture_branding && flattenComponents(content.components).some(part => part.type === "ImageBlock" && part.props?.source === "auto_logo")) {
      sectionCtx.picture_branding = await picturePreviewBranding(c.env.DB, typeof section === "string" ? section : null,
        typeof quote === "number" && Number.isSafeInteger(quote) ? quote : 0, typeof site === "string" && site ? site : undefined);
    }
  }
  // The design the UNIT renders under. theme_id (§10.6 "Preview theme" switcher) wins in both branches.
  // R5-B2: the unit-only tail now builds its stylesheet from the same themed design (unitDesign below), so the
  // markup and the sheet stay consistent; with no theme_id both are the plain `design`, byte-identical to before.
  const renderDesign = (frame !== null
    ? (themeTokens?.design ?? frame.composition?.effectiveTokens.design ?? design)
    : themeTokens?.design ?? design) as FunnelDesign;

  // §12.3/§14.9 conditional-dependency preview: the answers BASIS is the
  // legacy `sample_answers` record overlaid by `sim.answers` overlaid by the
  // §9.2 flow reduction (later entries win). Any basis — or the explicit
  // "dependency" sim — normalizes (answers.ts §12.7) and runs the Stage-A
  // evaluateDependencies over the draft component nodes, so hidden components
  // are ACTUALLY hidden in the markup, exactly as the P7 runtime hides them.
  // No basis ⇒ the classic full-render preview (unchanged, byte-compatible).
  // M02: opened from a funnel, the canvas draws that funnel's part looks as its visitors see them.
  let nodes = applyPartLooksToNodes(content.components as LeadgenComponentNode[],
    ((frame?.liveConfig as { dyn?: { quote?: Record<string, unknown> } } | null | undefined)?.dyn?.quote)?.part_looks);
  const canvasParts = nodes !== content.components ? nodes : undefined;
  // The V2 Studio's separate events frame also boots the visitor checkout
  // pack. It must get an unsigned local answer even when no offer is available.
  const hasCheckout = inspector && body.runtime === true &&
    flattenComponents(nodes).some((part: { type: string }) => part.type === "Checkout");
  const eventsCheckout = hasCheckout && body.studio_play !== true;
  const studio = studioRequest || eventsCheckout ? await import("./studio/dynamic-preview") : null;
  const pageFrame = frame ?? themeFrame;
  const drawing = studio && await studio.studioDrawing(c.env.DB, nodes, body,
    frame?.funnelPublicId ?? body.studio_funnel, frame?.variantPublicId ?? body.studio_variant, pageFrame?.stored?.pages);
  if (drawing) {
    nodes = drawing.nodes;
    if (body.runtime !== true) sectionCtx.studio_checkout = part => drawing.checkout(part, sectionCtx.preview?.theme?.checkout,
      (themeTokens?.design ?? design).breakpoints.desktopMin);
  }
  // R-h′: the page this preview is opened in (the Preview pane's frame, or Play's theme_from page) and its engine
  // inputs, for the draft check and the look sheet; a standalone section preview has none (today's rule).
  const framePacks = registeredFrameProgressStyle(pageFrame?.composition?.frame.progress?.style)?.packs ?? [];
  const pageEngine: PreviewPageEngine = pageFrame === null ? { framePacks: 0, previewOverride } : {
    liveConfig: pageFrame.liveConfig, themeDyn: (pickedThemeRecord ?? pageFrame.themeRecord)?.dyn,
    framePacks: framePacks.length, marker: pageFrame.engineMarker, previewOverride,
  };
  // The stored page's own engine (its visitor page loads the dyn sheet), then the page with the unsaved draft.
  const framePageDyn = pageFrame !== null && decideEngine({ config: pageFrame.liveConfig ?? ({ sections: [] } as unknown as LeadgenPublicConfig),
    themeDyn: pageEngine.themeDyn, framePacks: framePacks.length, marker: pageEngine.marker,
    previewOverride }) === "dyn";
  // A header's parts never participate in the page's engine decision.
  const headerDraft = editingHeader || body.display_mode === "header";
  const dynPage = framePageDyn || (!headerDraft && draftUsesDynamic(body, nodes, pageEngine));
  if (frame?.composition && inspector && dynPage && hasMultipleContinueButtons(nodes)) {
    // The full canvas sends the section id even when it leaves the mode out of the draft.
    let mode = body.display_mode;
    if (mode === undefined && body.picture_editor === true && typeof body.section_public_id === "string") {
      mode = (drawnRow ?? await resolveSectionRow(c.env.DB, body.section_public_id))?.display_mode;
    }
    if (mode === "popup") sectionCtx.continue_placement = "inside_unit";
  }
  // S2-B2: keep old part fields at part precedence in the sheet and in the drawing.
  const theme = pickedThemeRecord ?? pageFrame?.themeRecord;
  const levels = { saved: theme?.looks, funnel: pageFrame?.funnelLooks, theme, funnelTheme: pageFrame?.funnelTheme };
  if (studioRequest && body.copy_looks !== undefined) {
    if (validateLook(body.copy_looks, "funnel").length) return c.json({ error: "Invalid looks" }, 400);
    levels.funnel = mergeThemeLooks(levels.funnel, body.copy_looks as Looks);
  }
  const lookNodes = dynPage || (frame === null && inspector) ? nodesWithOldLooks(nodes, levels) : nodes;
  let headerSlots: Parameters<typeof renderQuoteFrame>[0]["headerSlots"];
  let headerNodes: LeadgenComponentNode[] = [];
  let projectedHeader: LeadgenPublicConfig["header"];
  if (framePageDyn && frame?.composition?.frame.header.enabled && frame.headerSource && header?.[0]) {
    const tokens = themeTokens ?? frame.composition.effectiveTokens;
    const drawn = editingHeader ? header : sectionsWithOldLooks({ sections: header }, levels).sections;
    const section = drawn[0]!.section;
    if (editingHeader) {
      // Substitute the unsaved parts and bound text in this request's detached row only.
      section.content_json = JSON.stringify({ components: lookNodes });
      if (typeof ctxHeadlineRaw === "string") section.headline_text = ctxHeadlineRaw;
      if ("subheadline" in body || "subheadline_text" in body) section.subheadline_text = sectionCtx.subheadline_text ?? null;
      if ("design_overrides" in body || "design_overrides_json" in body) {
        section.design_overrides_json = sectionCtx.design_overrides ? JSON.stringify(sectionCtx.design_overrides) : null;
      }
    }
    projectedHeader = buildPublicConfig({ ...frame.headerSource, header: drawn }, tokens.design, undefined, null,
      { themeDyn: pageEngine.themeDyn, framePacks: framePacks.length, headerEnabled: true }, pageEngine.marker).header;
    if (projectedHeader) {
      const { slots } = projectedHeader;
      headerNodes = parseSectionComponents(section.content_json);
      headerSlots = withPlainMediaUrls(() => renderPreviewHeader(section, slots, tokens, frame.branding, headerNodes));
    }
  }
  const draftInHeader = editingHeader && !!projectedHeader;
  // F18: the Studio canvas shows the real vehicle list — every make for a
  // Make question; for Year / Model a sample make (Toyota). Reads nothing when
  // the Section has no Vehicle database question; null when the list can't be
  // read (the question then renders its fallback).
  const vehicle = await loadVehicleRenderData(c.env, nodes, { sample: true });
  if (vehicle) sectionCtx.vehicle = vehicle;
  const rawSample = body["sample_answers"] ?? body["answers"];
  const flowAnswers: Record<string, unknown> = {};
  for (const step of sim.flow) flowAnswers[step.internal_field] = step.value;
  const hasAnswerBasis = isRecord(rawSample) || sim.answers !== null || sim.flow.length > 0;
  const mergedRawAnswers: Record<string, unknown> = {
    ...(isRecord(rawSample) ? (rawSample as Record<string, unknown>) : {}),
    ...(sim.answers ?? {}),
    ...flowAnswers,
  };

  let dependencies: LeadgenDependencyState | null = null;
  let normalizedAnswers: Record<string, unknown> = {};
  let visible: Set<string> | null = null;
  // Fix round 1 (R-e, X58): the Preview pane (frame_context) and Play (theme_from) draw the parts in the picture
  // context the funnel's visitor page draws them in (serve.ts pictureEnabled = its dyn-page check), decided before
  // the parts are drawn — the same check the frame preview runs below, without the unsaved draft's own parts. A
  // classic page keeps today's drawing; the canvas (picture_editor) keeps its own rule above.
  if (pageFrame !== null && body["picture_editor"] !== true && framePageDyn) sectionCtx.picture_branding = pageFrame.branding ?? null;
  sectionCtx.preview = {
    runtime: frame === null && body["runtime"] === true,
    studio: inspector,
    theme: effectiveThemeDyn(pickedThemeRecord ?? frame?.themeRecord, pickedFunnelDyn ?? frame?.funnelDyn),
  };
  let rendered: string;
  let componentCount: number;
  // Still previews may prune parts against sample answers. In Play the next answer can reveal them.
  // RQ-P04-32: what a look writer may know about this drawing. Only the canvas names its picture_quote (ui-section-studio.ts studioCanvasDraftFetch).
  const at: LookSheetPlace = { place: body.runtime === true ? "play" : body.picture_quote !== undefined ? "canvas" : "preview",
    reduce: sectionCtx.preview.theme?.motion?.reduce !== false };
  const interactivePlay = sectionCtx.preview.runtime && body["play_screen"] === true;
  if (hasAnswerBasis || sim.state === "dependency" || (inspector && !sectionCtx.preview.runtime)) {
    const normalized = normalizeAnswers(content, mergedRawAnswers as LeadgenRawAnswers);
    normalizedAnswers = normalized.answers;
    // evaluateDependencies runs over the §8.5 flattened LEAF projection (its
    // own canonical flatten) — nested questions participate like top-level.
    dependencies = evaluateDependencies(nodes, normalized.answers);
  }
  // Preview and Play share this render boundary. In particular, a drawn progress style cannot select frame packs.
  const themeLooks = dynPage && (levels.saved || levels.funnel) ? mergeThemeLooks(levels.saved, levels.funnel) : undefined;
  const renderNodes = dynPage ? previewMarkupNodes(lookNodes, themeLooks) : lookNodes;
  let renderFrame = frame?.composition?.frame;
  if (renderFrame && themeLooks && frame?.frameSource) {
    // Apply the look at funnel precedence, leaving the variant last. A theme-only frame keeps
    // the template and header visibility that resolveFrameComposition supplied for it.
    const source = frame.frameSource;
    const config = previewObject(source.frame_config_json) ??
      { template: renderFrame.template, header: { enabled: renderFrame.header.enabled } };
    const shown = markupRecord(config, themeLooks, MAP_ROWS.filter(row => row.binding?.owner === "frame"));
    if (shown !== config) renderFrame = resolveEffectiveFrameOnly({ ...source, frame_config_json: JSON.stringify(shown) }) ?? renderFrame;
  }
  if (renderFrame) sectionCtx.custom_sticky_row = customStickyRow(renderFrame);
  // Play still reports sample dependencies to the inspector, including blocking questions.
  if (draftInHeader) {
    rendered = "";
    componentCount = nodes.length;
  } else if (dependencies !== null && !interactivePlay) {
    const shown = new Set(
      dependencies.components.filter((cc) => cc.visible).map((cc) => cc.question_id),
    );
    if (inspector) {
      const values = serverRuleFieldLookup(normalizedAnswers, { answers: normalizedAnswers, facts: {} });
      function hideChildren(parts: typeof nodes) {
        for (const part of parts) {
          if (!part.children) continue;
          if (isConditionMet(part.conditional, values)) hideChildren(part.children);
          else for (const leaf of flattenComponents(part.children)) shown.delete(leaf.question_id);
        }
      }
      hideChildren(nodes);
    }
    visible = shown;
    // Still previews keep the layout wrappers and omit hidden leaves,
    // including those with an unanswered condition (§8.5). For flat content
    // this matches the classic filter-then-render byte for byte. Pass the
    // §3.4 context through the tree for bound text and design overrides,
    // with empty defaults for legacy previews.
    rendered = withPlainMediaUrls(() => renderSectionComponentsVisible(renderNodes, renderDesign, shown, sectionCtx));
    // The count mirrors what renders: visible LEAF nodes (flat content: the
    // exact pre-§8.5 filtered-list length — flatten is the identity there).
    componentCount = flattenComponents(nodes).filter(
      (n) => isRecord(n) && typeof n.question_id === "string" && visible!.has(n.question_id),
    ).length;
  } else {
    // Play or no basis ⇒ the full-render preview. The renderer receives the
    // FULL tree (container presets recurse) + the §3.4 sectionCtx (legacy
    // bodies produce the empty-default ctx → byte-identical output).
    rendered = withPlainMediaUrls(() => renderSectionComponents(renderNodes, renderDesign, sectionCtx));
    componentCount = nodes.length;
  }

  if (studio && body.runtime !== true) {
    rendered = studio.maskStudioInputs(rendered);
    rendered = studio.previewContinue(rendered, nodes, previewObject(body.continue_timing), previewObject(body.dyn), body.studio_answers);
  }
  // §9.2: every sim is SERVER-rendered INTO the markup (selected classes,
  // error markup, success markup) — the outer-iframe attribute hacks are
  // gone. Selection also rides a provided flow (its record is the
  // dependency+selected basis).
  const markSelection = sim.state === "selected" || sim.flow.length > 0;
  if (
    markSelection ||
    sim.state === "error" ||
    sim.state === "validation_success" ||
    sim.state === "validation_error"
  ) {
    const simRendered = rendered;
    rendered = withPlainMediaUrls(() => applyPreviewSimMarkup(simRendered, nodes, renderDesign, {
      state: sim.state,
      markSelection,
      answers: normalizedAnswers,
      visibleIds: visible,
      requiredNow:
        dependencies === null
          ? null
          : new Map(dependencies.components.map((cc) => [cc.question_id, cc.required_now])),
    }));
  }

  // --- v2.5 13 §13.4 frame_context render (composed early-return) -----------
  // The CURRENT unit — sim/dependency markup included — rides ONE §3.2 section
  // wrapper (byte-exactly the renderVariantSectionsHtml shape, index 0
  // visible) inside renderQuoteFrame; a NULL/invalid stored frame composes
  // through the byte-pinned legacy shell (§13.1 fork). The response keeps the
  // unit-only shape; the composed body is viewport-invariant (the builder
  // iframes the real widths — the variant-preview §8.9 idiom), so desktop /
  // mobile / html carry the same bytes. The unit-only tail below stays
  // untouched — the legacy path is byte-identical by construction.
  if (frame !== null) {
    const sectionPublicId =
      typeof body["section_public_id"] === "string" && body["section_public_id"] !== ""
        ? (body["section_public_id"] as string)
        : "lgs_preview";
    const screenLabel = `01 · ${sectionCtx.headline_text}`;
    // The scriptless canvas has no L7 dialog to paint the section.
    let panel = "";
    let close = "";
    if (inspector && body.display_mode === "popup") {
      const quote = frame.liveConfig?.dyn?.quote;
      const screen = (quote?.flow as L12PublicSettings | undefined)?.screens?.find(row => row.section === sectionPublicId);
      const rule = (quote?.popups as PopupsSettings | undefined)?.rules.find(row => row.popup === sectionPublicId);
      const colour = rule?.panel ?? (screen?.background === "role" && screen.background_role);
      const ink = rule?.panel && (isFunnelTokenRole(rule.panel)
        ? funnelColourCss(POPUP_PANEL_TEXT[rule.panel as keyof typeof POPUP_PANEL_TEXT])
        : ownColourInk(rule.panel));
      if (colour) panel = ` style="background-color:${funnelColourCss(colour, "var(--lg-card)")}${ink ? ";color:" + ink : ""}"`;
      if (rule?.panel) panel += ` data-lg-dyn-panel="${escapeHtml(rule.panel)}"`;
      if (!body.runtime && popupLook(projectPopupPart(previewObject(body.dyn)?.popup_part)).close !== "none") {
        close = '<button type="button" tabindex="-1" aria-label="Close" data-lg-dyn-popup-x>✕</button>';
      }
    }
    const sectionsHtml = draftInHeader ? "" :
      `<section data-lg-section data-lg-section-id="${escapeHtml(sectionPublicId)}"` +
      ` data-lg-index="0" data-screen-label="${escapeHtml(screenLabel)}"${panel}>` +
      rendered + close +
      `</section>`;
    // Use real funnel and quote IDs. Use the resolved variant's ID and content
    // version when pinned, otherwise the same preview placeholder as the events doc.
    const composition = frame.composition;
    const headerScreen = headerScreenFor(frame.liveConfig ?? null, sectionPublicId);
    const composed = withPlainMediaUrls(() =>
      composition === null || !renderFrame
        ? renderLegacyShell({
            designId: frame.design.id,
            funnelId: frame.funnelPublicId,
            funnelVariantId: frame.variantPublicId ?? "lgn_preview",
            quoteId: frame.quotePublicId,
            contentVersion: frame.variantContentVersion ?? 0,
            sectionsHtml,
            bannersMountHtml: LG_BANNERS_MOUNT_HTML,
          })
        : renderQuoteFrame({
            // theme_id (an explicit operator override) wins over whatever
            // the frame's stored funnel/variant theme_json would otherwise
            // resolve to (§10.6 parity with the Style-tab "Manage theme"
            // override intent).
            effectiveTokens: themeTokens ?? composition.effectiveTokens,
            frame: renderFrame,
            siteBranding: frame.branding,
            progressCounter: frame.progressCounter, headerScreen, headerSlots,
            // Rework §8.8 (follow-up round, conductor-granted): this whole
            // endpoint (POST /api/admin/leadgen/sections/preview) is ONLY
            // ever reached from admin-side code (the Section Studio canvas,
            // the Themes-manager live canvas, the Templates canvas, the
            // funnel-theme mini-preview) — never a live visitor path (that is
            // serve.ts, a wholly separate module) — so it is unconditionally
            // an admin preview leg. siteSettingsHref uses the SAME
            // SITE_SETTINGS_LINK(siteId) pattern quotes-handlers.ts's own
            // activation-preflight fix_url already establishes; null when no
            // frame_context.site_id was supplied (never a fabricated href).
            adminPreview: body.as_visitor !== true,
            siteSettingsHref: siteSettingsHrefFromFrameContext(body["frame_context"]),
            sectionsHtml,
            bannersMountHtml: LG_BANNERS_MOUNT_HTML,
            sectionCount: frame.sectionCount,
            root: {
              funnelId: frame.funnelPublicId,
              funnelVariantId: frame.variantPublicId ?? "lgn_preview",
              quoteId: frame.quotePublicId,
              contentVersion: frame.variantContentVersion ?? 0,
            },
          }));
    const { funnelChromeCss, FUNNEL_DESIGN_SCOPE_ATTR } = await import(
      "../../public/leadgen/designs/default-funnel/styles"
    );
    const scope = `[${FUNNEL_DESIGN_SCOPE_ATTR}="${frame.design.id}"]`;
    // The SAME css fork the runtime shell + variant preview take: effective
    // tokens + frame-region rules when composed; the plain base sheet on the
    // legacy-shell fork.
    const chromeCss =
      frame.composition === null
        ? funnelChromeCss(frame.design, scope)
        : funnelChromeCss((themeTokens ?? frame.composition.effectiveTokens).design, scope, {
            frameRegions: true,
          });
    // R6-INT3: the live page's own dyn-page check (serve.ts renderFunnelShell) over the live config, the theme
    // drawn and the frame's progress packs; a dyn page serves the touch-safe answer hover (W2-D).
    const liveConfig = frame.liveConfig ?? ({ sections: [] } as unknown as LeadgenPublicConfig);
    // C-37: the funnel's own dyn group never makes a page dynamic by itself (serve.ts renderFunnelShell). dynPage and
    // framePacks: decided above (S2-B2), over the same inputs.
    // P15 A1: use the visitor's dynamic theme sheet, deferring part looks until after the draft packs.
    const canvasRoles = (themeTokens ?? frame.composition?.effectiveTokens)?.roles ?? resolveTokens(frame.design).roles;
    // The page's sheet writes a part's own sizes and colours under its section's id, which outranks the draft's rules below. The section
    // being edited goes in as the draft, or its last saved values stay drawn over every new pick.
    const sheetConfig = !inspector ? liveConfig : { ...liveConfig, sections: liveConfig.sections.map(section =>
      section.section_public_id !== sectionPublicId ? section : { ...section, components: pageSectionComponents(
        parseSectionComponents(JSON.stringify(content)), !!(liveConfig.dyn?.quote as Record<string, unknown> | undefined)?.variables) }) };
    // Only a section present in the page sheet gets its answer rules there. New sections still need the preview rules.
    const draft = !draftInHeader && (body.picture_editor === true || body.studio_canvas === true || body.look_read_back === true)
      ? { section: sectionPublicId, components: renderNodes } : undefined;
    const answersInSheet = dynPage && draft && sheetConfig.sections.some(section => section.section_public_id === draft.section);
    const dynSheet = dynPage ? dynamicPageCss(projectedHeader ? { ...sheetConfig, header: projectedHeader } : sheetConfig,
      theme ?? null, canvasRoles, framePacks, dynFrameCss(renderFrame, frame.design.breakpoints,
        (themeTokens ?? frame.composition?.effectiveTokens)?.design, hasStoredLooks(levels), hasPhoneInsetLooks(levels)) + stuckLayoutResetCss(frame.design.breakpoints),
      frame.funnelDyn, renderDesign, { ...levels, frame: renderFrame, parts: [], place: at.place }, undefined, pageEngine.marker, draft) : "";
    let css = (dynPage ? touchSafeAnswerHover(chromeCss, scope) : chromeCss) + dynSheet;
    if (inspector && body.display_mode === "popup" && !body.runtime) {
      const look = popupLook(projectPopupPart(previewObject(body.dyn)?.popup_part));
      const box = "#lg-funnel-root .lg-content > [data-lg-section]";
      // The still frame has no full-viewport L7 overlay. Size against the iframe instead.
      css += `${box}{position:relative;box-sizing:border-box;flex:none;left:50%;transform:translateX(-50%);
        margin:0;width:${look.width ? "100vw" : "calc(100vw - 48px)"};max-width:420px;max-height:calc(var(--lg-studio-device-height,100vh) - 48px);
        padding:max(44px,2.75rem) var(--lg-space-md,1rem) var(--lg-space-md,1rem);overflow:auto}
        ${box}>.lg-question-card{margin:0;padding:0;border:0;border-radius:inherit;box-shadow:none;background:transparent;width:100%;max-width:none;box-sizing:border-box;overflow-wrap:normal}
        ${box}[data-lg-dyn-panel] :is(.lg-headline,.lg-subheadline){color:inherit}
        ${box} .lg-headline{text-align:center}
        ${box} [data-lg-continue]{box-sizing:border-box;width:100%;max-width:none}
        ${box}>[data-lg-dyn-popup-x]{position:absolute;inset-block-start:0;inset-inline-end:0;width:2.75rem;height:2.75rem;min-width:44px;min-height:44px;border:0;border-radius:inherit;background:transparent;color:inherit;font:inherit;pointer-events:none}
        @media(min-width:640px){${box}{width:var(--lg-dyn-popups-width-desktop,480px)}}`;
      // As in the open dialog, space belongs to the panel, never the inner card.
      css += popupLookCss(box, look).replaceAll("calc(100% - 24px)", "calc(100vw - 24px)");
    }
    const drawn = await (await import("./dynamic/l6/preview-progress")).withPreviewProgress(composed, // W2-I: dyn progress
      { db: c.env.DB, cache: c.env.CACHE, body, frame, current: sectionPublicId, counterNumber: headerScreen?.counter_number });
    const preview: Record<string, unknown> = {
      ...(canvasParts && { drawn_parts: canvasParts }),
      ...(drawing && { chart_answers: drawing.chartAnswers }),
      css: (wantsLookVersion(c) ? onDemandFonts(renderDesign, [theme, frame.frameSource, frame.stored, nodes]) : "") + // the theme manager asks
        css + answerMediaPreviewCss(renderNodes, !dynPage, renderDesign, sectionCtx.preview.theme, pickedTick(levels.saved, levels.funnel),
          undefined, answersInSheet ? false : draft?.section) +
        (draftInHeader || (headerDraft && !dynPage) ? "" : previewDynRoleCss(nodes, canvasRoles, inspector, pageEngine,
          undefined, framePageDyn)) +
        // Write header and draft looks once, together, after the draft pack's pin rules.
        (dynPage ? partLookSheet(LOOK_SCOPE, drawnParts(draftInHeader ? headerNodes : headerNodes.concat(renderNodes)),
          renderDesign.breakpoints, { design: renderDesign, levels, ...at }) : "") +
        (panel ? "#lg-funnel-root [data-lg-section] > .lg-question-card{background:transparent}" : "") +
        (inspector && body.display_mode !== "popup" && (composition === null || renderFrame)
          ? screenBackgroundCss(frame.liveConfig?.dyn?.quote?.flow as L12PublicSettings | undefined) : "") +
        (inspector && frame.composition !== null ? logoHintCss : "") + (at.place === "canvas" ? "" : tabletColumnsCss(drawn)),
      desktop: drawn,
      mobile: drawn,
      component_count: componentCount,
      design_id: frame.design.id,
      sim_state: sim.state,
    };
    if (viewport !== undefined) preview["html"] = drawn;
    const responseBody: Record<string, unknown> = { preview };
    if (dependencies !== null) {
      responseBody["dependencies"] = {
        components: dependencies.components,
        continue_blocked: dependencies.continue_blocked,
        blocking_question_ids: dependencies.blocking_question_ids,
        visible_question_ids: dependencies.components
          .filter((cc) => cc.visible)
          .map((cc) => cc.question_id),
      };
    }
    return c.json(responseBody);
  }

  const wrap = (wrapViewport: "desktop" | "mobile", maxWidth: string): string =>
    `<div data-funnel-design="${design.id}" data-viewport="${wrapViewport}" class="lg-preview lg-preview-${wrapViewport}" style="max-width:${maxWidth};margin:0 auto"><div class="lg-content">${rendered}</div></div>`;

  // The scoped chrome CSS is imported lazily so this handler stays free of the
  // styles module unless a preview is requested. The scope attribute value is
  // the RESOLVED design id (the serve.ts funnel-shell pattern) — for the
  // default design this equals the module's DEFAULT_FUNNEL_SCOPE, so legacy
  // bodies stay byte-identical.
  const { funnelChromeCss, FUNNEL_DESIGN_SCOPE_ATTR } = await import(
    "../../public/leadgen/designs/default-funnel/styles"
  );
  const desktopHtml = wrap("desktop", design.header.contentMaxWidth);
  const mobileHtml = wrap("mobile", design.breakpoints.mobileMax);
  const unitDesign = themeTokens?.design ?? design;
  const preview: Record<string, unknown> = {
    ...(drawing && { chart_answers: drawing.chartAnswers }),
    ...(drawing && body.studio_play === true && hasCheckout &&
      { studio_offers: drawing.offers, studio_version: drawing.version }),
    css: funnelChromeCss(unitDesign, `[${FUNNEL_DESIGN_SCOPE_ATTR}="${design.id}"]`) +
      (inspector && rendered.includes('data-l2-wait="valid_answers"')
        ? DYN_DIMMED_BUTTON_CSS.replaceAll("#lg-funnel-root", "[data-funnel-design].lg-preview") : "") +
      answerMediaPreviewCss(renderNodes, !inspector && !dynPage, unitDesign, sectionCtx.preview.theme,
        inspector ? pickedTick(levels.saved, levels.funnel) : undefined) +
      previewDynRoleCss(nodes, themeTokens?.roles ?? resolveTokens(design).roles, inspector, pageEngine, inspector
        ? { levels, parts: lookNodes, design: unitDesign, at }
        : undefined) +
      // Edit on canvas has no frame sheet to supply the offer's badge and contrast colours.
      (drawing && body.runtime !== true && rendered.includes("data-l9-priced")
        ? dynThemeCss(pickedThemeRecord as ThemeRecord | null, themeTokens?.roles ?? resolveTokens(design).roles, pickedFunnelDyn) : "") +
      (at.place === "canvas" ? "" : tabletColumnsCss(rendered)),
    desktop: desktopHtml,
    mobile: mobileHtml,
    component_count: componentCount,
    // §9.2 additive echoes: the RESOLVED design id + the RESOLVED sim state
    // ("default" when the caller sent none).
    design_id: design.id,
    sim_state: sim.state,
  };
  // When the caller names a viewport, ALSO return that viewport's markup as
  // preview.html (the Studio srcdoc consumes it directly).
  if (viewport !== undefined) preview["html"] = viewport === "mobile" ? mobileHtml : desktopHtml;

  // --- §9.1 / §8.9 (Slice D2) runtime-hydrated events document -------------
  // ADDITIVE `runtime: true` body flag: the response gains
  // preview.events_html — a COMPLETE srcdoc document that mirrors the live
  // funnel shell's structural contract (03 §3.2): #lg-funnel-root +
  // data-lg-mount + ONE [data-lg-section] block wrapping the SAME rendered
  // markup, the #lg-config LeadgenPublicConfig-shaped blob (components through
  // the REAL toPublicComponent projection), and the SAME versioned runtime
  // script URL the shell embeds. The root carries data-lg-preview="1", so the
  // engine (engine.ts §9.1 contract) suppresses real beacons and postMessages
  // would-fire events to the parent — the Studio's "events that would fire"
  // panel. The auction call is disabled by the same flag. Identity fields are
  // HONEST preview placeholders (lg?_preview) — never faked live ids.
  if (body["runtime"] === true) {
    const sectionPublicId =
      typeof body["section_public_id"] === "string" && body["section_public_id"] !== ""
        ? (body["section_public_id"] as string)
        : "lgs_preview";
    const headline = typeof body["headline"] === "string" ? (body["headline"] as string) : "";
    const continueMode = body["continue_mode"] === "auto_advance" ? "auto_advance" : "button";
    const addressValidation = body["address_validation_enabled"] === true;
    const timing = previewObject(body.continue_timing ?? body.continue_timing_json);
    const draftDyn = previewObject(body.dyn ?? body.dyn_json);
    const dyn: Record<string, unknown> = {};
    for (const field of dynSectionFields()) {
      if (draftDyn && Object.hasOwn(draftDyn, field.key)) {
        const projected = field.project(draftDyn[field.key]);
        if (projected !== undefined) dyn[field.key] = projected;
      }
    }
    const containerRules = interactivePlay || body.studio_play === true;
    const previewConfig: LeadgenPublicConfig = {
      quote_id: "lgq_preview" as LeadgenPublicConfig["quote_id"],
      funnel_id: "lgf_preview" as LeadgenPublicConfig["funnel_id"],
      funnel_variant_id: "lgn_preview" as LeadgenPublicConfig["funnel_variant_id"],
      funnel_name: "Studio preview",
      content_version: 0,
      funnel_design_id: design.id,
      design_tokens: design as unknown as Record<string, unknown>,
      section_order_hash: "preview",
      ga4_measurement_id: null,
      funnel_ab_test_id: "",
      funnel_ab_test_revision: 0,
      variant_label: "preview",
      traffic_allocation_bp: 10000,
      assignment_reason: "single_control",
      ...(drawing && Object.keys(drawing.chartUnits).length && { preview_units: drawing.chartUnits }),
      sections: [
        {
          section_public_id: sectionPublicId,
          section_index: 0,
          headline,
          continue_mode: continueMode,
          address_validation_enabled: addressValidation,
          section_mapping_version: 0,
          answer_mapping_version: "",
          ...(body.display_mode === "popup" && { display_mode: "popup" as const }),
          ...(timing && { continue_timing: timing }),
          ...(Object.keys(dyn).length > 0 && { dyn }),
          // Give the engine the full visitor projection so it can update
          // dependencies on each answer. Layout containers flatten while
          // each QuestionGrid keeps its children together (R2 P1 §①).
          // Studio Play (R7-X1) and rule-driven Play screens (R7-X4) both
          // carry the visitor's live layout rules.
          components: projectSectionComponents(nodes, containerRules),
        },
      ],
    };
    const stored = previewConfig.sections[0]!;
    const drawn = renderNodes === lookNodes ? undefined
      : { ...stored, components: projectSectionComponents(renderNodes, containerRules) };
    const projections = drawn ? [stored, drawn] : previewConfig.sections;
    if (interactivePlay) {
      const rule = parseSectionContinueVisibleWhen(typeof rawContent === "string" ? rawContent : JSON.stringify(rawContent));
      if (rule) for (const section of projections) section.continue_visible_when = rule;
      applyDynamicSectionRules(projections);
    } else if (body.studio_play === true) {
      // Later screens and Ask me still need the visitor's live layout rules.
      applyContainerRules(projections);
    }
    // Play assembles this section into the client document. Keep previewConfig on stored inputs.
    const hydrationConfig = drawn ? { ...previewConfig, sections: [drawn] } : previewConfig;
    drawing?.applyPlayPicks(hydrationConfig.sections[0]!.components);
    const configJson = JSON.stringify(hydrationConfig).replace(/</g, "\\u003c");
    const screenLabel = `01 · ${headline}`;
    // One shell-shaped srcdoc builder for BOTH preview documents. With
    // extraRootAttrs="" and the config+runtime scripts the output is
    // byte-identical to the pre-§14.9-fix events_html (regression-pinned).
    const runtimeScripts = await previewRuntimeScripts(previewConfig, nodes, draftDyn, drawn?.components, pickedThemeRecord?.dyn,
      effectiveThemeDyn(pickedThemeRecord, pickedFunnelDyn, levels.funnel), { framePacks: pageEngine.framePacks, marker: themeEngineMarker, previewOverride },
      mergeThemeLooks(levels.saved, levels.funnel));
    // P15 A1: a dynamic document carries the visitor page's #lg-dyn-theme sheet (serve.ts dynamicPageCss) over the
    // theme this unit renders under; a classic document (inline runtime) stays byte-identical.
    const dynSheet = runtimeScripts.startsWith("<script data-lg-dyn-engine>")
      ? dynamicPageCss(previewConfig, pickedThemeRecord,
        themeTokens?.roles ?? resolveTokens(design).roles, [], "", pickedFunnelDyn, unitDesign, { ...levels, parts: renderNodes, place: at.place },
        drawn ? [{ nodes: renderNodes, answers: drawn.components }] : undefined, themeEngineMarker)
      : "";
    const dynSheetTag = dynSheet ? `<style id="lg-dyn-theme">${dynSheet.replace(/</g, "\\3c ")}</style>` : "";
    const shellDoc = (extraRootAttrs: string, scripts: string): string =>
      "<!doctype html>" +
      '<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      `<style>${preview["css"] as string}</style>${dynSheetTag}</head><body>` +
      `<div id="lg-funnel-root" data-lg-preview="1"${extraRootAttrs}` +
      (themeFrameTemplate !== null ? ` data-frame-template="${escapeHtml(themeFrameTemplate)}"` : "") +
      ` ${FUNNEL_DESIGN_SCOPE_ATTR}="${escapeHtml(design.id)}"` +
      ` data-funnel-id="lgf_preview" data-funnel-variant-id="lgn_preview" data-quote-id="lgq_preview"` +
      ` data-content-version="0" data-viewport="${viewport === "mobile" ? "mobile" : "desktop"}"` +
      ` class="lg-preview lg-preview-${viewport === "mobile" ? "mobile" : "desktop"}"` +
      ` style="max-width:${viewport === "mobile" ? design.breakpoints.mobileMax : design.header.contentMaxWidth};margin:0 auto">` +
      '<main class="lg-content" data-lg-mount>' +
      `<section data-lg-section data-lg-section-id="${escapeHtml(sectionPublicId)}" data-lg-index="0" data-screen-label="${escapeHtml(screenLabel)}">` +
      rendered +
      "</section>" +
      '<div class="lg-banners" data-lg-banners hidden></div>' +
      "</main></div>" +
      scripts +
      "</body></html>";
    const offersScript = eventsCheckout && drawing
      ? (await import("./studio/play")).studioOffersScript(drawing.offers) : "";
    preview["events_html"] = shellDoc(
      "",
      `<script type="application/json" id="lg-config">${configJson}</script>` + offersScript + runtimeScripts,
    );
    // §9.2/§14.9: a NON-default sim is a server-rendered STILL. The MAIN
    // preview document must NOT hydrate — engine boot re-applies dependency
    // visibility from an EMPTY answer store (preview skips snapshot restore,
    // engine.ts §3.5.1) and re-hides the very reveal the sim rendered. A
    // static document has nothing to hydrate, so it carries data-lg-ready="1"
    // by construction. The events panel keeps its §8.9 stream from
    // events_html above — the SEPARATE runtime-bearing document the island
    // loads into its hidden probe frame. Default state keeps full hydration
    // (events_html IS the main document there — unchanged).
    if (sim.state !== "default") {
      preview["static_html"] = shellDoc(' data-lg-ready="1"', "");
    }
  }
  const responseBody: Record<string, unknown> = { preview };
  if (dependencies !== null) {
    responseBody["dependencies"] = {
      components: dependencies.components,
      continue_blocked: dependencies.continue_blocked,
      blocking_question_ids: dependencies.blocking_question_ids,
      visible_question_ids: dependencies.components
        .filter((cc) => cc.visible)
        .map((cc) => cc.question_id),
    };
  }
  return c.json(responseBody);
}

// ---------------------------------------------------------------------------
// GET /sections/:id/usage — Quotes/variants using it (P7 join)
// ---------------------------------------------------------------------------

interface SectionUsageRow {
  quote_id: number;
  quote_public_id: string;
  quote_name: string;
  quote_status: string;
  // Shared pages and triggers belong to the quote and have no owning variant.
  funnel_public_id: string | null;
  funnel_name: string | null;
  variant_public_id: string | null;
  variant_label: string | null;
  variant_status: string | null;
  position: number | null; // Detached pop-ups have no page position (D5).
  served?: false; // An active version no visitor gets (REACHABLE_VARIANT_SQL); absent on every other row.
}

// GET /usage and the DELETE conflict share these rows. Keep quote-wide triggers
// alongside variant placements unless a shared placement already covers the quote.
async function readSectionUsageRows(db: D1Database, section: LeadgenSectionRow): Promise<SectionUsageRow[]> {
  const placements = `SELECT DISTINCT q.id AS quote_id, q.public_id AS quote_public_id, q.quote_name, q.status AS quote_status,
              f.public_id AS funnel_public_id, f.funnel_name,
              v.public_id AS variant_public_id, v.variant_label, v.status AS variant_status,
              fvs.position, CASE WHEN v.status = 'active' THEN ${REACHABLE_VARIANT_SQL} END AS served
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
       JOIN leadgen_funnels f ON f.id = v.funnel_id
       JOIN leadgen_quotes q ON q.id = f.quote_id
       WHERE fvs.section_id = ?1 AND fvs.variant_id IS NOT NULL
       UNION ALL
       SELECT DISTINCT q.id AS quote_id, q.public_id AS quote_public_id, q.quote_name, q.status AS quote_status,
              NULL AS funnel_public_id, NULL AS funnel_name,
              NULL AS variant_public_id, NULL AS variant_label, NULL AS variant_status,
              fvs.position, NULL AS served
       FROM leadgen_funnel_variant_sections fvs
       LEFT JOIN leadgen_funnel_pages p ON p.id = fvs.page_id AND p.quote_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = p.id)
       JOIN leadgen_quotes q ON q.id IN (fvs.quote_id, p.quote_id)
       WHERE fvs.section_id = ?1`;
  const usageSql = "dyn_json" in section
    ? "WITH placements AS (" + placements + `)
       SELECT * FROM placements
       UNION ALL
       SELECT q.id, q.public_id, q.quote_name, q.status,
              NULL AS funnel_public_id, NULL AS funnel_name,
              NULL AS variant_public_id, NULL AS variant_label, NULL AS variant_status, NULL AS position, NULL AS served
       FROM leadgen_quotes q
        WHERE q.id IN (${sectionSettingsQuoteIdsSql("?1")} EXCEPT SELECT quote_id FROM placements WHERE variant_public_id IS NULL)`
    : placements;
  const usage = await db.prepare(usageSql + " ORDER BY quote_name ASC, variant_label ASC, position ASC")
    .bind(section.id)
    .all<Omit<SectionUsageRow, "served"> & { served: number | null }>();
  return (usage.results ?? []).map(({ served, ...row }) => ({ ...row, ...(served === 0 && { served: false as const }) }));
}

// Round-4 P1c fix-round-3 (guard-expansion ruling): a funnel RULE (e.g.
// show_section/skip_section) can target a Section via target_section_id
// WITHOUT that section ever being placed in a variant's ordered list — a
// second, independent, non-cascading reference the migration-sweep below
// found. Same shared-query discipline: this is the ONE query both
// sectionUsageHandler AND deleteSectionHandler's guard read for the "rules"
// leg, so they can never disagree.
//
// Rework M2 reader sweep (examined, unchanged): leadgen_funnel_rules.
// variant_id stays NOT NULL in this migration wave (M2 only re-axises
// leadgen_funnel_pages + leadgen_funnel_variant_sections), so the join below
// through `r.variant_id` is unaffected — out of this slice's scope (§5-M3
// eventually moves quote-scoped routing to a NEW table, separately).
interface SectionRuleReference {
  id: number;
  public_id: string;
  name: string;
  link: string;
}

async function readSectionRuleReferences(db: D1Database, sectionId: number): Promise<SectionRuleReference[]> {
  const result = await db
    .prepare(
      `SELECT DISTINCT r.id AS id, r.public_id AS public_id,
              q.quote_name || ' — ' || f.funnel_name || ' (' || v.variant_label || ') rule ' || r.rule_type AS name,
              '/admin/leadgen/quotes/' || q.public_id || '/edit' AS link
       FROM leadgen_funnel_rules r
       JOIN leadgen_funnel_variants v ON v.id = r.variant_id
       JOIN leadgen_funnels f ON f.id = v.funnel_id
       JOIN leadgen_quotes q ON q.id = f.quote_id
       WHERE r.target_section_id = ?
       ORDER BY q.quote_name ASC, v.variant_label ASC, r.id ASC`,
    )
    .bind(sectionId)
    .all<SectionRuleReference>();
  return result.results ?? [];
}

// L10-07 follows resolver.ts:2159–2163. Both the library and the usage count use this live rule.
function liveSectionFunnelsFromSql(sectionId: SectionIdSql, includeSettings: boolean): string {
  return `FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id
    JOIN leadgen_quotes q ON q.id = f.quote_id
    JOIN leadgen_site_quotes sq ON sq.quote_id = q.id AND sq.enabled = 1
    WHERE ${activeSectionVariantSql(sectionId, includeSettings, true)}`;
}

export async function sectionUsageHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const [variants, rules, count] = await Promise.all([
    readSectionUsageRows(c.env.DB, row),
    readSectionRuleReferences(c.env.DB, row.id),
    c.env.DB.prepare(`SELECT COUNT(DISTINCT f.id) AS live_funnels ${liveSectionFunnelsFromSql("?1", "dyn_json" in row)}`)
      .bind(row.id).first<{ live_funnels: number }>(),
  ]);
  // A row without a position comes from the quote's settings; for a pop-up it is the rule that opens it.
  return c.json({ usage: { variants, rules }, live_funnels: count?.live_funnels ?? 0, ...(row.display_mode === "popup" && { popup: true }) });
}

// ---------------------------------------------------------------------------
// GET /sections/:id/offers — available Offers for activity+vertical + mappings
// ---------------------------------------------------------------------------

// §8.7 (E2): one ANSWER-source field of an Offer's ACTIVE payload schema —
// the mapping panel's grid rows. Projected from the §11.5 flat-node shape;
// only `source:"answer"` nodes are mappable (macro/token/computed nodes are
// server-side concerns and never appear here).
export interface SectionOfferAnswerField {
  path: string;
  type: string;
  required: boolean;
  internal_field: string | null;
  label: string | null;
  // v2.5 12 §12.5 ADDITIVE: the operator display label the §12.1 mapping
  // panel's Field column shows — authored schema label, else the humanized
  // leaf segment. Derived at projection time; no storage change.
  field_label: string;
  valid_values: Array<string | number | boolean> | null;
  // OWNER 2026-08-27: "I see this field type as 'Text' … even though I defined
  // it as 'Date'." He is right, and this is why: the payload builder's Type =
  // Date is NOT a storage type (LEADGEN_PAYLOAD_NODE_TYPES has no "date") — it
  // stores `type:"string"` PLUS a single formatDate transform, exactly as that
  // panel's own help line says ("Stored as the formatDate transform — no JSON
  // type"). This projection carried `type` and DROPPED the transform, so the
  // Section's Offers picker had nothing to read and printed "text".
  //
  // `date_format` is the format string off that transform when the node is the
  // date shape (the same test ui-payload-builder.ts's own isDateNode applies:
  // string type + exactly one formatDate step), else null. Non-null IS the
  // "this field is a date" signal, and it carries the field's OWN format —
  // which the owner's second ask needs too ("if the field itself has another
  // format the field format is the winner").
  date_format: string | null;
}

// OWNER 2026-08-27 — the date shape, read the SAME way the payload builder's own
// isDateNode reads it (ui-payload-builder.ts): `type:"string"` carrying exactly
// one `formatDate` step. Returns that step's format string, or null when the
// node is not a date. Deliberately strict about "exactly one step": a string
// with formatDate PLUS other transforms is a different, composed thing and
// calling it a plain date would be a guess.
function dateFormatOfNode(node: Record<string, unknown>, type: string): string | null {
  if (type !== "string") return null;
  const steps = node["transform"];
  if (!Array.isArray(steps) || steps.length !== 1) return null;
  const step = steps[0];
  if (!isRecord(step) || step["kind"] !== "formatDate") return null;
  const format = step["format"];
  return typeof format === "string" && format.trim() !== "" ? format : null;
}

// Parse a schema_json blob into its answer-source field list. Defensive
// against corrupt stored JSON (D1 rule) — a bad blob yields [].
// OWNER 2026-09-28 — the payload's FIXED-value fields (source "static"), so the
// Offers tab can say why a field is not offered: prod QuinStreet's contact.zip
// is the fixed "94105" and can only take the visitor's ZIP once it is switched
// to "filled from an answer" in the Offer's Payload tab.
function schemaFixedFields(schemaJson: string | null): Array<{ path: string; value: string }> {
  const out: Array<{ path: string; value: string }> = [];
  const parsed = parseJsonColumn(schemaJson);
  if (!isRecord(parsed) || !isRecord(parsed["root"]) || !Array.isArray(parsed["root"]["children"])) return out;
  for (const node of parsed["root"]["children"]) {
    if (!isRecord(node) || node["source"] !== "static" || typeof node["path"] !== "string" || node["path"] === "") continue;
    // never ship a fixed credential to the page (the hint only names answer-like fields)
    if (/token|secret|password|passwd|api[_-]?key|auth|signature|credential/i.test(node["path"])) continue;
    const value = node["value"];
    out.push({ path: node["path"], value: value === undefined || value === null ? "" : String(value) });
  }
  return out;
}

function schemaAnswerSourceFields(schemaJson: string | null): SectionOfferAnswerField[] {
  const out: SectionOfferAnswerField[] = [];
  const parsed = parseJsonColumn(schemaJson);
  if (!isRecord(parsed) || !isRecord(parsed["root"]) || !Array.isArray(parsed["root"]["children"])) {
    return out;
  }
  for (const node of parsed["root"]["children"]) {
    if (!isRecord(node)) continue;
    if (node["source"] !== "answer") continue;
    const path = node["path"];
    const type = node["type"];
    if (typeof path !== "string" || path === "" || typeof type !== "string" || !PAYLOAD_NODE_TYPES.has(type)) {
      continue;
    }
    const validValues = Array.isArray(node["valid_values"])
      ? (node["valid_values"] as unknown[]).filter(
          (v): v is string | number | boolean =>
            typeof v === "string" || typeof v === "number" || typeof v === "boolean",
        )
      : null;
    out.push({
      path,
      type,
      required: node["required"] === true,
      internal_field: trimmedString(node["internal_field"]),
      label: trimmedString(node["label"]),
      field_label: deriveFieldLabel(node["label"], path),
      valid_values: validValues !== null && validValues.length > 0 ? validValues : null,
      date_format: dateFormatOfNode(node, type),
    });
  }
  return out;
}

// OWNER 2026-09-28 — the keys each question REALLY records, per question_id,
// from the ONE derivation normalizeAnswers and the renderer use (answers.ts
// fieldsOf + the section's key-claim map). The Offers tab maps THESE, never the
// component's own internal_field: an Address that renders only a ZIP box
// records "<base>_zip", so an edge on the bare base (section 25's "address")
// was complete-looking and never filled QuinStreet's tracking.ni_zc.
function sectionAnswerKeys(
  content: LeadgenSectionContent,
): Record<string, Array<{ key: string; answer_type: string }>> {
  const out: Record<string, Array<{ key: string; answer_type: string }>> = {};
  const claims = collectAnswerKeyClaims(content.components);
  for (const node of flattenComponents(content.components)) {
    if (!isRecord(node) || typeof node.question_id !== "string" || node.question_id === "") continue;
    const specs = answerFieldsOf(node, foreignAnswerKeysIn(claims, node));
    if (specs.length === 0) continue;
    out[node.question_id] = specs.map((spec) => ({ key: spec.field, answer_type: spec.answerType }));
  }
  return out;
}

export async function sectionOffersHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);

  // §12.4: only Offers matching the Section's activity AND vertical are shown.
  // §8.7 additive columns: the ACTIVE schema's version/public_id/schema_json
  // (for the answer_fields projection) + the Offer's DEFAULT placement id —
  // the mapping table's Placement/Payload-schema-version cells.
  const offers = await c.env.DB.prepare(
    `SELECT o.id, o.public_id, o.offer_name, o.provider, o.activity, o.vertical, o.offer_type,
            o.status, o.active_payload_schema_id,
            ps.version AS payload_schema_version, ps.public_id AS payload_schema_public_id,
            ps.schema_json AS active_schema_json,
            pl.placement_id AS default_placement_id,
            sao.selected, sao.mapping_state, sao.required_fields_total, sao.required_fields_mapped
     FROM leadgen_offers o
     LEFT JOIN leadgen_offer_payload_schemas ps ON ps.id = o.active_payload_schema_id
     LEFT JOIN leadgen_offer_placements pl ON pl.offer_id = o.id AND pl.is_default = 1
     LEFT JOIN leadgen_section_available_offers sao ON sao.offer_id = o.id AND sao.section_id = ?
     WHERE o.activity = ? AND o.vertical = ? AND o.status = 'active'
     ORDER BY o.offer_name ASC, o.id ASC`,
  )
    .bind(row.id, row.activity, row.vertical)
    .all<{
      id: number;
      public_id: string;
      offer_name: string;
      provider: string | null;
      activity: string;
      vertical: string;
      offer_type: string;
      status: string;
      active_payload_schema_id: number | null;
      payload_schema_version: number | null;
      payload_schema_public_id: string | null;
      active_schema_json: string | null;
      default_placement_id: string | null;
      selected: number | null;
      mapping_state: string | null;
      required_fields_total: number | null;
      required_fields_mapped: number | null;
    }>();

  const maps = await readAnswerMaps(c.env.DB, row.id);
  return c.json({
    // §8.2: echo the SAVED pair the derivation used — the E9 empty state names
    // exactly these values.
    activity: row.activity,
    vertical: row.vertical,
    answer_keys: sectionAnswerKeys(parseComponents(row.content_json)),
    offers: (offers.results ?? []).map((o) => ({
      id: o.id,
      public_id: o.public_id,
      offer_name: o.offer_name,
      provider: o.provider,
      activity: o.activity,
      vertical: o.vertical,
      offer_type: o.offer_type,
      status: o.status,
      has_active_schema: o.active_payload_schema_id !== null,
      // §8.7 additive fields (the E2 mapping panel):
      payload_schema_version: o.payload_schema_version,
      payload_schema_public_id: o.payload_schema_public_id,
      default_placement_id: o.default_placement_id,
      answer_fields: schemaAnswerSourceFields(o.active_schema_json),
      fixed_fields: schemaFixedFields(o.active_schema_json),
      selected: o.selected !== null && o.selected !== 0,
      mapping_state: o.mapping_state,
      required_fields_total: o.required_fields_total ?? 0,
      required_fields_mapped: o.required_fields_mapped ?? 0,
    })),
    mappings: maps.map(answerMapRowToApi),
  });
}

// ---------------------------------------------------------------------------
// GET /sections/:id/analytics — §12.9 metrics (NULLIF ratios; no raw free-text)
// ---------------------------------------------------------------------------

interface SectionMetricRow {
  views: number | null;
  clicks: number | null;
  continued: number | null;
  validation_errors: number | null;
  default_applied: number | null;
  user_confirmed_default: number | null;
  user_selected: number | null;
  time_on_section_ms_sum: number | null;
  dropoffs: number | null;
  continue_rate: number | null;
  validation_error_rate: number | null;
  default_answer_rate: number | null;
  user_changed_default_rate: number | null;
  dropoff_rate: number | null;
  avg_time_on_section_ms: number | null;
}

export async function sectionAnalyticsHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const range = parseDateRange(c);
  if ("error" in range) {
    return c.json({ error: "Validation failed", fields: { range: range.error } }, 400);
  }

  // §12.9 ratios computed at read, NULLIF-guarded (a zero denominator → NULL,
  // never a fake 0; the UI renders "—", §9.1).
  const metrics = await c.env.DB.prepare(
    `SELECT
        SUM(views) AS views,
        SUM(clicks) AS clicks,
        SUM(continued) AS continued,
        SUM(validation_errors) AS validation_errors,
        SUM(default_applied) AS default_applied,
        SUM(user_confirmed_default) AS user_confirmed_default,
        SUM(user_selected) AS user_selected,
        SUM(time_on_section_ms_sum) AS time_on_section_ms_sum,
        SUM(dropoffs) AS dropoffs,
        CAST(SUM(continued) AS REAL) / NULLIF(SUM(views), 0) AS continue_rate,
        CAST(SUM(validation_errors) AS REAL) / NULLIF(SUM(views), 0) AS validation_error_rate,
        CAST(SUM(default_applied) AS REAL) / NULLIF(SUM(default_applied) + SUM(user_confirmed_default) + SUM(user_selected), 0) AS default_answer_rate,
        CAST(SUM(user_selected) AS REAL) / NULLIF(SUM(default_applied) + SUM(user_confirmed_default) + SUM(user_selected), 0) AS user_changed_default_rate,
        CAST(SUM(dropoffs) AS REAL) / NULLIF(SUM(views), 0) AS dropoff_rate,
        CAST(SUM(time_on_section_ms_sum) AS REAL) / NULLIF(SUM(views), 0) AS avg_time_on_section_ms
     FROM leadgen_analytics_section
     WHERE section_public_id = ? AND date BETWEEN ? AND ?`,
  )
    .bind(row.public_id, range.from, range.to)
    .first<SectionMetricRow>();

  // §12.9 answer_distribution — value · count · percentage per question. The
  // mirror stores answer_value_normalized ONLY (raw free-text is suppressed at
  // the source per §30.3), so this read never exposes raw PII. Percentage is
  // per-question (NULLIF-guarded against a zero question total).
  const distRows = await c.env.DB.prepare(
    `SELECT question_key, answer_value_normalized, answer_source,
            SUM(count) AS count, SUM(continued_count) AS continued_count
     FROM leadgen_analytics_answer_distribution
     WHERE section_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY question_key, answer_value_normalized, answer_source
     ORDER BY question_key ASC, count DESC`,
  )
    .bind(row.public_id, range.from, range.to)
    .all<{
      question_key: string;
      answer_value_normalized: string;
      answer_source: string;
      count: number;
      continued_count: number;
    }>();

  const perQuestionTotal = new Map<string, number>();
  for (const d of distRows.results ?? []) {
    perQuestionTotal.set(d.question_key, (perQuestionTotal.get(d.question_key) ?? 0) + Number(d.count ?? 0));
  }
  const answer_distribution = (distRows.results ?? []).map((d) => {
    const total = perQuestionTotal.get(d.question_key) ?? 0;
    return {
      question_key: d.question_key,
      answer_value_normalized: d.answer_value_normalized,
      answer_source: d.answer_source,
      count: Number(d.count ?? 0),
      continued_count: Number(d.continued_count ?? 0),
      // NULLIF-equivalent: a zero question total → null percentage, not 0.
      percentage: total > 0 ? Number(d.count ?? 0) / total : null,
    };
  });

  return c.json({
    analytics: {
      from: range.from,
      to: range.to,
      views: metrics?.views ?? 0,
      clicks: metrics?.clicks ?? 0,
      users_continued_to_next_page: metrics?.continued ?? 0,
      validation_errors: metrics?.validation_errors ?? 0,
      default_applied: metrics?.default_applied ?? 0,
      user_confirmed_default: metrics?.user_confirmed_default ?? 0,
      user_selected: metrics?.user_selected ?? 0,
      dropoffs: metrics?.dropoffs ?? 0,
      time_on_section_ms_sum: metrics?.time_on_section_ms_sum ?? 0,
      continue_rate: metrics?.continue_rate ?? null,
      validation_error_rate: metrics?.validation_error_rate ?? null,
      default_answer_rate: metrics?.default_answer_rate ?? null,
      user_changed_default_rate: metrics?.user_changed_default_rate ?? null,
      dropoff_rate: metrics?.dropoff_rate ?? null,
      avg_time_on_section_ms: metrics?.avg_time_on_section_ms ?? null,
      answer_distribution,
    },
  });
}

// ---------------------------------------------------------------------------
// POST /sections/:id/validate-payload — §12.11 per-Offer preview
// ---------------------------------------------------------------------------

// Given sample answers + selected Offers, return per Offer: the generated
// payload (answers.ts→payload.ts), a completeness score (mapped required /
// total required), and the missing/invalid fields. The mapping edges are the
// PERSISTED ones (this validates the saved Section against sample input).
export async function validateSectionPayloadHandler(c: AdminContext): Promise<Response> {
  const row = await resolveSectionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const rawAnswers: LeadgenRawAnswers = isRecord(body["answers"]) ? (body["answers"] as LeadgenRawAnswers) : {};
  const content = parseComponents(row.content_json);
  const normalized = normalizeAnswers(content, rawAnswers);
  // Same closed-value facts the save-time rebuild judges by, so this tool's
  // verdict can never disagree with the stored one for the same Section.
  const closedValues = closedAnswerValuesByQuestion(content);
  // F18: a Vehicle database question is judged by what it sends (its name or
  // id per "Send as"), and previews the names production sends (Q4).
  const vehicleAsks = vehicleAsksByQuestion(content);
  const vehicleValues = await resolveVehicleAnswerValues(
    c.env,
    collectVehicleQuestions([Array.isArray(content.components) ? content.components : []]),
    normalized.answers,
  );

  const storedMaps = (await readAnswerMaps(c.env.DB, row.id)) as AnswerMapRowWithSendAs[];
  // Optional offer filter (numeric ids or lgo_ public ids).
  const filter = new Set<number>();
  const rawOffers = body["offer_ids"] ?? body["offers"];
  const publicFilter = new Set<string>();
  if (Array.isArray(rawOffers)) {
    for (const item of rawOffers) {
      if (typeof item === "number" && Number.isInteger(item)) filter.add(item);
      else if (typeof item === "string" && isPublicId("offer", item)) publicFilter.add(item);
    }
  }
  if (publicFilter.size > 0) {
    for (const ids of chunk([...publicFilter])) {
      const rows = await c.env.DB.prepare(
        `SELECT id, public_id FROM leadgen_offers WHERE public_id IN (${ids.map(() => "?").join(",")})`,
      )
        .bind(...ids)
        .all<{ id: number; public_id: string }>();
      for (const r of rows.results ?? []) filter.add(r.id);
    }
  }

  // Load the ACTIVE payload schemas for every stored-map Offer ONCE — the
  // superset that the filtered per-Offer preview AND the section-level rebuild
  // both read (loadOfferSchemas returns a Map; a filtered id looks up the same
  // info). Avoids the prior duplicate load of the same schemas.
  const allOfferIds = [...new Set(storedMaps.map((m) => m.offer_id))];
  const offerSchemas = await loadOfferSchemas(c.env.DB, allOfferIds);
  const offerIds = allOfferIds.filter((id) => filter.size === 0 || filter.has(id));

  const results = offerIds.map((offerId) => {
    const edges = storedMaps.filter((m) => m.offer_id === offerId);
    const offerSchema = offerSchemas.get(offerId) ?? null;
    // OWNER 2026-09-28 (review o1): the preview builds from the mappings the
    // live request uses — complete ones only (answer-bindings.ts
    // readAnswerBindings). A type-mismatched mapping showed its field here
    // while production never sent it.
    const mappings: LeadgenAnswerMapping[] = edges.filter((e) => e.mapping_status === "complete").map((e) => ({
      internal_field: e.internal_field,
      offer_payload_field_path: e.offer_payload_field_path,
      provider_expected_type: e.provider_expected_type,
      output_value_map: parseObjectColumn(e.output_value_map_json),
      value_transform: parseTransformColumn(e.transform_json),
      required_for_offer: e.required_for_offer !== 0,
      default_value: e.default_value ?? undefined,
      fallback_value: e.fallback_value ?? undefined,
      send_as: readAnswerSendAs(e.send_as) ?? null,
    }));
    // OWNER 2026-09-28: a calculated choice previews its DATE, as production sends it.
    // F09: a mixed choice's date only for the Offers on its list.
    const payload = buildOfferPayload(
      mappings,
      normalized.answers,
      computedForOffer(normalized.computed, normalized.computed_offers, offerId),
      vehicleValues,
    );

    const requiredTotal = offerSchema?.requiredFieldPaths.length ?? 0;
    const mappedRequired = new Set<string>();
    const missing: string[] = [];
    const invalid: Array<{ field: string; reason: string }> = [];
    for (const e of edges) {
      const completeness = mappingCompleteness(
        {
          question_id: e.question_id,
          question_key: e.question_key,
          internal_field: e.internal_field,
          answer_type: e.answer_type,
          offer_id: e.offer_id,
          offer_payload_field_path: e.offer_payload_field_path,
          provider_expected_type: e.provider_expected_type,
          output_value_map: parseObjectColumn(e.output_value_map_json),
          value_transform: parseTransformColumn(e.transform_json),
          required_for_offer: e.required_for_offer !== 0,
          default_value: e.default_value,
          fallback_value: e.fallback_value,
        },
        offerSchema,
        edgeAnswerValues(
          { question_id: e.question_id, send_as: readAnswerSendAs(e.send_as) ?? null },
          closedValues,
          vehicleAsks,
        ),
      );
      if (completeness === "complete" && offerSchema?.requiredFieldPaths.includes(e.offer_payload_field_path)) {
        mappedRequired.add(e.offer_payload_field_path);
      } else if (completeness === "type_mismatch" || completeness === "orphaned") {
        invalid.push({ field: e.offer_payload_field_path, reason: completeness });
      }
    }
    for (const path of offerSchema?.requiredFieldPaths ?? []) {
      if (!mappedRequired.has(path)) missing.push(path);
    }
    return {
      offer_id: offerId,
      offer_public_id: offerSchema?.active_schema_public_id ?? null,
      payload,
      completeness: {
        required_total: requiredTotal,
        required_mapped: mappedRequired.size,
        // NULLIF-equivalent: 0 required fields → a null score (nothing to score).
        score: requiredTotal > 0 ? mappedRequired.size / requiredTotal : null,
      },
      missing,
      invalid,
    };
  });

  // Derive the section-level publish verdict from the SAME rebuild the save
  // uses, so the preview agrees with the stored validation_status. Reuses the
  // offer schemas loaded once above (superset of the filtered preview set).
  const rebuilt = rebuildDerivedIndexes({
    content,
    answerMaps: storedMaps.map((e) => ({
      question_id: e.question_id,
      question_key: e.question_key,
      internal_field: e.internal_field,
      answer_type: e.answer_type,
      offer_id: e.offer_id,
      offer_payload_field_path: e.offer_payload_field_path,
      provider_expected_type: e.provider_expected_type,
      output_value_map: parseObjectColumn(e.output_value_map_json),
      value_transform: parseTransformColumn(e.transform_json),
      required_for_offer: e.required_for_offer !== 0,
      default_value: e.default_value,
      fallback_value: e.fallback_value,
    })),
    offerSchemas,
  });
  const verdict = sectionValidationStatus(rebuilt);

  return c.json({
    answers: normalized.answers,
    answer_sources: normalized.sources,
    offers: results,
    section_validation: { status: verdict.status, publishable: verdict.publishable },
    // §12.8 server-side ZIP validation over the SAME normalized answers. Null
    // when address validation is off or the Section has no ZIP/Address field
    // (the live geocode/autofill is P7 + operator-key-gated; this admin leg is
    // validation-only and never needs the Maps key).
    address_validation: zipValidation(row, content, normalized.answers),
  });
}

// §12.8 ZIP internal-field discovery: a ZIPInputQuestion contributes its own
// `internal_field`; an AddressAutocompleteQuestion contributes the ZIP key its
// RENDERED field set actually records (presets.ts leadgenAddressZipAnswerField
// — maps.fills.<slot> override, else `{base}_zip`; a lone full_address
// composite ⇒ the base). R2 P5 (SRC-6 seam): that is the SAME derivation
// answers.ts fieldsOf now expands with, so the fields checked here == the
// fields normalizeAnswers produced (no divergent field vocabulary). Carries the
// owning NODE alongside each field name (not just the string) so
// zipValidation (below) can read that node's OWN props.maps for the v3.1
// §9.3 per-field precedence gate — a container AddressAutocompleteQuestion's
// several sub-field names all share the ONE owning node's maps config.
function zipFieldsOfContent(
  content: LeadgenSectionContent,
): Array<{ field: string; node: LeadgenComponentNode }> {
  const out: Array<{ field: string; node: LeadgenComponentNode }> = [];
  const seen = new Set<string>();
  const push = (field: string, node: LeadgenComponentNode): void => {
    if (seen.has(field)) return;
    seen.add(field);
    out.push({ field, node });
  };
  // P8-5 L1b — which node in this Section answers which key, built ONCE from the
  // whole tree by the renderer's own function. flattenComponents pushes the very
  // nodes it was handed (content-schema.ts:1014), so the identities below are the
  // identities this map keys on.
  const answerKeyClaims = collectAnswerKeyClaims(content.components);
  // §8.5: probe the flattened projection — the SAME leaf universe
  // normalizeAnswers walks — so a nested ZIP/Address component is found.
  for (const node of flattenComponents(content.components)) {
    if (!isRecord(node)) continue;
    const type = node["type"];
    const topField = trimmedString(node["internal_field"]);
    if (type === "ZIPInputQuestion") {
      if (topField !== null) push(topField, node);
    } else if (type === "AddressAutocompleteQuestion") {
      // R2 P5 (SRC-6 seam): the ZIP key the VISITOR records — presets.ts
      // leadgenAddressZipAnswerField, the SAME resolution answers.ts fieldsOf
      // now expands with, so this check probes a field normalizeAnswers
      // actually produced. The old two-branch read (a zip-ish top-level
      // internal_field, else the bare props.internal_fields entries) named
      // keys no renderer has emitted since M9 — an authored Address's ZIP was
      // never validated here at all.
      //
      // P8-5 L1b — with the Section's foreign keys, "the ZIP key the VISITOR
      // records" is literal. Without them, a props.maps.fills.zip rename onto a
      // key a SIBLING question answers named the fill target even though the
      // renderer had DECLINED that rename, so this report checked the sibling's
      // answer and never looked at the address's ZIP box at all. DRIVEN through
      // POST /sections/:id/validate-payload on a Section whose Address renames
      // its zip box to a sibling's key "pcx" (answers: l1_addr_zip "94043",
      // pcx "not-a-zip"):
      //   before  zip_fields ["pcx"]          malformed ["pcx"]  has_malformed true
      //   after   zip_fields ["l1_addr_zip"]  malformed []       has_malformed false
      // i.e. it used to raise a false alarm on a free-text field that is not a
      // ZIP field at all while giving the real ZIP box zero coverage.
      const zipField = leadgenAddressZipAnswerField(node, foreignAnswerKeysIn(answerKeyClaims, node));
      if (zipField !== null) push(zipField, node);
    }
  }
  return out;
}

// §12.8: validate every ZIP answer with maps.validateZip (`/^\d{5}$/`) when the
// Section enabled address validation. Returns per-field {present, valid} + the
// list of malformed fields; null when the leg does not apply.
function zipValidation(
  row: LeadgenSectionRow,
  content: LeadgenSectionContent,
  answers: Readonly<Record<string, unknown>>,
): {
  enabled: boolean;
  zip_fields: string[];
  checks: Array<{ field: string; present: boolean; valid: boolean | null }>;
  malformed: string[];
  has_malformed: boolean;
} | null {
  const legacyEnabled = row.address_validation_enabled !== 0;
  // v3.1 §9.3 per-field precedence (adversarial review MINOR-1): a field
  // carrying its OWN props.maps (the NEW {enabled,jobs} shape or the
  // pre-§9.2 legacy flat shape) has mapsJobsFor(node).validate as ITS OWN
  // authoritative answer — the SAME precedence the client leg
  // (components/presets.ts renderZIPInputQuestion/
  // renderAddressAutocompleteQuestion) and the key-injection gate
  // (serve.ts funnelNeedsMapsKey) already apply. A field with NO props.maps
  // object at all has no per-field opinion, so it falls through to the
  // Section's legacy address_validation_enabled column — the ONLY gate this
  // leg consulted before this fix, preserved verbatim for content that never
  // authored a maps config (§12 no-regression).
  const fields = zipFieldsOfContent(content)
    .filter(({ node }) => (hasFieldMapsConfig(node) ? mapsJobsFor(node).validate : legacyEnabled))
    .map(({ field }) => field);
  if (fields.length === 0) return null;
  const checks = fields.map((field) => {
    const value = answers[field];
    const present = value !== undefined && value !== null && String(value).trim() !== "";
    return { field, present, valid: present ? validateZip(String(value)) : null };
  });
  const malformed = checks.filter((cc) => cc.present && cc.valid === false).map((cc) => cc.field);
  return { enabled: true, zip_fields: fields, checks, malformed, has_malformed: malformed.length > 0 };
}

function parseObjectColumn(raw: string | null): Record<string, unknown> | null {
  const parsed = parseJsonColumn(raw);
  return isRecord(parsed) ? parsed : null;
}

function parseTransformColumn(raw: string | null): LeadgenTransformStep[] | null {
  const parsed = parseJsonColumn(raw);
  return Array.isArray(parsed) ? (parsed as LeadgenTransformStep[]) : null;
}

// ---------------------------------------------------------------------------
// v2.5 06 §6.6 — named component presets (KV `lg-component-presets`)
// ---------------------------------------------------------------------------
//
// GET/POST /component-presets + DELETE /component-presets/:name. Storage: ONE
// admin-scoped KV list under the repo's existing CACHE binding — no migration
// (§6.6 "admin-scoped, no migration"). Each entry:
//   {name, component_type, overrides, props_subset, created_by, created_at}
// A preset captures the node's TYPE + curated design_overrides + LAYOUT props
// — NEVER content/choices/mapping: `overrides` keys are gated by the schema's
// CURATED_DESIGN_OVERRIDE_KEYS; `props_subset` keys by the layout-prop
// whitelist below (scalar token/enum values only). Apply-side merge is
// island-owned (same-type nodes only); `design_preset` on the node holds the
// NAME as provenance only.

export const COMPONENT_PRESETS_KV_KEY = "lg-component-presets";
const COMPONENT_PRESETS_MAX = 200;

// The §6.6 "layout props" capture whitelist: the §8.5 container/grid token
// props + the A6 image-fit component prop. Content/choices/mapping fields can
// never enter a preset (unknown keys are rejected, the §14.8 discipline).
export const PRESET_LAYOUT_PROP_KEYS = [
  "direction",
  "gap",
  "align",
  "columnsDesktop",
  "columnsTablet",
  "columnsMobile",
  "sizing",
  "ratio",
  "mobile",
  "width",
  "background",
  "shadow",
  "radius",
  "padding",
  "size",
  "gradient",
  "layout",
  "image_fit",
] as const;

const PRESET_PROP_KEY_SET: ReadonlySet<string> = new Set(PRESET_LAYOUT_PROP_KEYS);
const PRESET_OVERRIDE_KEY_SET: ReadonlySet<string> = new Set(CURATED_DESIGN_OVERRIDE_KEYS);

interface ComponentPresetEntry {
  name: string;
  component_type: string;
  overrides: Record<string, string | number | boolean>;
  props_subset: Record<string, string | number | boolean>;
  // FULL-FD (C-18, step 16): a pop-up / create-account look (component_type = its catalogue entry) is a section setting.
  look?: Record<string, unknown>;
  created_by: string | null;
  created_at: number;
}

function isPresetEntry(value: unknown): value is ComponentPresetEntry {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    typeof value["component_type"] === "string" &&
    isRecord(value["overrides"]) &&
    isRecord(value["props_subset"])
  );
}

// Defensive KV read (the D1 JSON-parse rule applied to KV): a corrupt blob
// yields [] and the next write repairs it.
async function readComponentPresets(kv: KVNamespace): Promise<ComponentPresetEntry[]> {
  const raw = await kv.get(COMPONENT_PRESETS_KV_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isPresetEntry) : [];
  } catch {
    return [];
  }
}

// Validate one scalar map side of the preset body (overrides / props_subset):
// keys ⊆ the given whitelist, values scalar token refs (string|number|boolean)
// — never objects/arrays (no content smuggling), never raw CSS strings beyond
// what the schema itself would accept on the node.
function parsePresetScalarMap(
  raw: unknown,
  field: string,
  allowed: ReadonlySet<string>,
  errors: FieldErrors,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (raw === undefined || raw === null) return out;
  if (!isRecord(raw)) {
    errors[field] = `${field} must be an object of token values`;
    return out;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key)) {
      errors[`${field}.${key}`] = `'${key}' is not a preset-capturable key (layout/design tokens only)`;
      continue;
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      errors[`${field}.${key}`] = `${field}.${key} must be a scalar token value`;
      continue;
    }
    out[key] = value;
  }
  return out;
}

export async function listComponentPresetsHandler(c: AdminContext): Promise<Response> {
  const items = await readComponentPresets(c.env.CACHE);
  return c.json({ items });
}

export async function createComponentPresetHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const errors: FieldErrors = {};
  const name = trimmedString(body["name"]);
  if (name === null) errors["name"] = "name is required";
  else if (name.length > 64) errors["name"] = "name must be 64 characters or fewer";
  const componentType = trimmedString(body["component_type"]);
  // R6 M01: Saved looks run on every part, including the dyn part types (Visual, Checkout, Rating, …).
  ensureDynamicRegistered();
  // FULL-FD (C-18, step 16): the pop-up and the create-account form keep their saved looks in this same list,
  // as { component_type: "<entry>", look: { <key>: value } } checked by the kind's own validator.
  const sectionKind = componentType === null ? undefined : sectionLookKind(componentType);
  if (componentType === null || !(sectionKind ||
      componentType in COMPONENT_CATALOG || dynComponents().some((def) => def.type === componentType))) {
    errors["component_type"] = "Component type must be a known component type";
  }
  const overrides = parsePresetScalarMap(body["overrides"], "overrides", PRESET_OVERRIDE_KEY_SET, errors);
  const propsSubset = parsePresetScalarMap(body["props_subset"], "props_subset", PRESET_PROP_KEY_SET, errors);
  if (sectionKind) {
    const issue = sectionKind.validate(body["look"])[0];
    if (issue) errors[issue.path ? `look.${issue.path}` : "look"] = issue.message;
  } else if (body["look"] !== undefined) {
    errors["look"] = "Only a pop-up or create-account look carries look settings";
  }
  if (Object.keys(errors).length > 0) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  const entry: ComponentPresetEntry = {
    name: name as string,
    component_type: componentType as string,
    overrides,
    props_subset: propsSubset,
    ...(sectionKind && { look: structuredClone(body["look"] as Record<string, unknown>) }),
    // Behind Cloudflare Access this header carries the operator identity;
    // absent (tests / bypass) → null, never a fake value.
    created_by: trimmedString(c.req.header("cf-access-authenticated-user-email")),
    created_at: Math.floor(Date.now() / 1000),
  };
  const existing = await readComponentPresets(c.env.CACHE);
  // Upsert by name (an operator re-saving a preset replaces it in place).
  const others = existing.filter((p) => p.name !== entry.name);
  if (others.length >= COMPONENT_PRESETS_MAX) {
    return c.json(
      { error: "Validation failed", fields: { name: `preset list is full (${COMPONENT_PRESETS_MAX} max) — delete one first` } },
      400,
    );
  }
  const items = [...others, entry];
  await c.env.CACHE.put(COMPONENT_PRESETS_KV_KEY, JSON.stringify(items));
  return c.json({ item: entry, items }, 201);
}

export async function deleteComponentPresetHandler(c: AdminContext): Promise<Response> {
  const name = (c.req.param("name") ?? "").trim();
  if (name === "") return c.json({ error: "Not Found" }, 404);
  const existing = await readComponentPresets(c.env.CACHE);
  const items = existing.filter((p) => p.name !== name);
  if (items.length === existing.length) return c.json({ error: "Not Found" }, 404);
  await c.env.CACHE.put(COMPONENT_PRESETS_KV_KEY, JSON.stringify(items));
  return c.json({ ok: true, items });
}

// FULL-FD / FULL-FK (ruling C-25): GET /inspector-widgets.<hash>.js — the full-editor inspector widgets, loaded by the
// served Studio page with a <script src> just before its inline script (inspector/engine.ts lazyWidgetsLoader). The
// hash is the chunk's content hash (adapter.ts lazyWidgetChunkVersion), so the file never changes at its URL: it is
// cached for a year (router.ts lets this route's 200 keep its header). Any other hash (an older deploy's page) is a
// plain 404 that is never cached. Imported lazily, so this module's line layout is unchanged.
export async function inspectorWidgetsChunkHandler(c: AdminContext): Promise<Response> {
  await import("./inspector/engine");
  const { ensureDynamicRegistered } = await import("../../public/leadgen/dynamic");
  ensureDynamicRegistered();
  const { lazyWidgetChunkFile, lazyWidgetChunkVersion } = await import("./inspector/adapter");
  const match = /^inspector-widgets\.([0-9a-f]{8})\.js$/.exec(c.req.param("file") ?? "");
  if (!match || match[1] !== lazyWidgetChunkVersion()) return c.json({ error: "Not Found" }, 404);
  return new Response(lazyWidgetChunkFile(), { headers: {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": INSPECTOR_WIDGETS_CACHE_CONTROL,
  } });
}
export const INSPECTOR_WIDGETS_CACHE_CONTROL = "private, max-age=31536000, immutable";

// C-37: GET /funnels/:id/engine — whether the funnel's visitor page runs on the dyn engine, by serve.ts
// renderFunnelShell's own check over the served version (its dyn parts and quote settings, the winning saved theme's
// dyn groups, the frame's progress packs). The funnel's own dyn group never counts. A funnel with no served version
// has no live page to keep, so it edits as a dyn-engine funnel. The editor hides the settings only the dyn engine
// draws on a classic funnel.
// An A/B test can have versions on both engines, so there are two questions: this answer is "newer" only when EVERY version
// is (the refusal, the Move button); funnelDrawsLooks when ANY is (what a saved look or page setting has to reach).
export async function funnelRunsDynEngine(db: D1Database, cache: KVNamespace, funnelPublicId: string, any = false): Promise<boolean | null> {
  const page = await funnelPageEngine(db, cache, funnelPublicId);
  if (page === null) return null;
  if (page.marker === true) return true; // on every version
  const served = !page.config || decideEngine({ config: page.config, themeDyn: page.themeDyn, framePacks: page.framePacks, marker: page.marker }) === "dyn";
  if (page.config && served === any) return served; // the served version alone settles it
  const funnel = await db.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ? LIMIT 1").bind(funnelPublicId).first<{ id: number }>();
  if (funnel === null) return served;
  const whole = any ? (await funnelsDrawingLooks(db, { CACHE: cache }, [funnel.id])).get(funnelPublicId)
    : (await funnelEngines(db, { CACHE: cache }, [funnel.id])).get(funnelPublicId);
  return whole === undefined ? served : whole === true || whole === "dyn";
}
export const funnelDrawsLooks = (db: D1Database, cache: KVNamespace, funnelPublicId: string): Promise<boolean | null> =>
  funnelRunsDynEngine(db, cache, funnelPublicId, true);

/** The visitor page's own engine inputs (serve.ts renderFunnelShell's): its live config, the winning saved theme's dyn
 *  groups, the frame's progress packs and the funnel's marker; null when the funnel is not found. R-h′: the editor's
 *  canvas first paint decides with them (ui-sections.ts). */
export async function funnelPageEngine(db: D1Database, cache: KVNamespace, funnelPublicId: string): Promise<{
  config: LeadgenPublicConfig | null; themeDyn?: Record<string, unknown> | null; framePacks: number; marker?: boolean;
} | null> {
  // Slice 3.1e: decided over the version the page serves (resolver.ts getControlVariantForFunnel), so that version's
  // own theme_id, frame_template_id and design count as they do on the page.
  const funnel = await db.prepare("SELECT id FROM leadgen_funnels WHERE public_id = ? LIMIT 1").bind(funnelPublicId)
    .first<{ id: number }>();
  const served = funnel === null ? null : await getControlVariantForFunnel(db, funnel.id);
  const result = await resolveSectionPreviewFrame(db,
    { funnel_public_id: funnelPublicId, ...(served !== null && { variant_public_id: served.public_id }) }, null, cache);
  if (result.kind !== "ok") return null;
  const frame = result.frame;
  const framePacks = registeredFrameProgressStyle(frame.composition?.frame.progress?.style)?.packs ?? [];
  return { config: frame.liveConfig ?? null, themeDyn: frame.themeRecord?.dyn, framePacks: framePacks.length, marker: frame.engineMarker };
}

export async function funnelEngineHandler(c: AdminContext): Promise<Response> {
  const dyn = await funnelRunsDynEngine(c.env.DB, c.env.CACHE, c.req.param("id") ?? "");
  if (dyn === null) return c.json({ error: "Not Found" }, 404);
  return c.json({ dyn_engine: dyn });
}
