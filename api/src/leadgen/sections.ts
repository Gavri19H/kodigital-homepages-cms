// LeadGen Section domain logic (contract 05 §12.1/§12.4/§12.11 + §35.1).
// PURE — no DB access; every referential check takes injected Offer/schema
// info, exactly like leadgen/validation.ts keeps its validators pure and lets
// the Stage-B handlers feed the DB findings in. Four jobs:
//
//   validateSection(raw)          — §12.1 scalar fields + content via the
//                                   Stage-A validateSectionContent (§14.8
//                                   curated-override check for the Section-
//                                   level design_overrides bag too).
//   validateMappingReferences()   — §12.4 "mapping into an archived / mismatched
//                                   Offer is blocked at save" (+ an Offer with
//                                   no active payload schema can't be pinned).
//   rebuildDerivedIndexes()       — §12.1 "server rebuilds section_offers +
//                                   section_answer_maps from content_json": the
//                                   leadgen_section_available_offers +
//                                   leadgen_section_answer_maps rows to persist.
//   mappingCompleteness()         — §12.11 per-edge complete | missing_required
//                                   | type_mismatch | orphaned.
//   sectionValidationStatus()     — §12.11 "a Section with any error row cannot
//                                   be included in a published Quote".
//
// mapping_status COLUMN note: the 0036 DDL CHECK is
// ('complete','incomplete','type_mismatch','orphaned') while §12.11 names the
// derived UI states ('complete','missing_required','type_mismatch','orphaned').
// mappingCompleteness() returns the §12.11 semantic; the DDL-storable value is
// toMappingStatusColumn() (missing_required → incomplete).

import {
  CURATED_DESIGN_OVERRIDE_KEYS,
  LEADGEN_THEME_ROLES,
  flattenComponents,
  // The operator's own name for a style control ("Default answer-grid gap"),
  // so a save error never prints the stored key id at a person.
  leadgenControlLabel,
  validateSectionContent,
  type LeadgenSectionContent,
  type SectionContentError,
} from "../public/leadgen/components/content-schema";
import type { Problem } from "../public/leadgen/designs/theme";
import { providerNodeType } from "./answers";
import { olderMissingIds } from "./older-missing-ids";
import { refusedAnew } from "./older-refusals";
import type { FieldErrors } from "./validation";
import type { LeadgenAnswerSendAs, LeadgenPayloadNodeType, LeadgenTransformStep } from "./payload";
// F18 Vehicle database "Source" (pure).
import { readVehicleSource, type VehicleAsks } from "./vehicles/props";
import type {
  LeadgenContinueMode,
  LeadgenMappingState,
  LeadgenMappingStatus,
  LeadgenSectionStatus,
  LeadgenValidationStatus,
} from "../admin/leadgen/db-types";

// ---------------------------------------------------------------------------
// small local helpers (the validation.ts private idiom)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function asToggle(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return null;
}

// Rejects CSS-injection punctuation AND the HTML-attribute breakout quotes
// (" ' `) — §14.10 no-arbitrary-CSS. MUST stay byte-identical to the copy in
// src/public/leadgen/components/content-schema.ts.
const CSS_ESCAPE_RE = /[;{}<>()"'`\\]|url\(|expression|@import|\/\*/i;
const CURATED_OVERRIDE_KEY_SET: ReadonlySet<string> = new Set(CURATED_DESIGN_OVERRIDE_KEYS);

// --- v2.5 09 §9.5 Section-level layer-4 override keys (Phase C) --------------
// `design_overrides_json` additionally accepts the sparse §9.5 shape:
//   palette?        role → role-or-#hex map over the 14 §9.1 roles
//   columnsDefault? integer 1..5 (Round-4 A-7: the presets' renderCardGrid
//                   clampInt range, widened from 2..5 to offer the 1-column
//                   "stack" preset — P1b widened the renderer + per-node
//                   content-schema clamps; this Section-level default seam
//                   was the P1c leg, row R4-41)
//   gapDefault?     fixed spacing-token value (never arbitrary CSS)
// The renderer side already consumes them (config-dto parseSectionDesignOverrides
// → presets layer 4); this is the WRITER that was blocked by the curated-key
// check below. Unknown keys — top-level and palette roles — stay rejected with
// path-precise field errors.
const SECTION_LEVEL_OVERRIDE_KEYS: ReadonlySet<string> = new Set([
  "palette",
  "columnsDefault",
  "gapDefault",
  "verticalAlign",
]);
const THEME_ROLE_SET: ReadonlySet<string> = new Set(LEADGEN_THEME_ROLES);
// P8-6 Q6 (M5 jargon sweep): the palette messages below used to dump the raw
// LEADGEN_THEME_ROLES storage keys at the operator ("brand_primary, accent,
// page_background, …") — the same "Analytics ID" class M5 exists to remove.
// The operator's own words for these 14 keys already live in
// quotes-tabs/shared.ts's ROLE_META (converged VERBATIM with
// ui-theme-manager.ts's ROLE_META for every role both describe) — but both
// live under src/admin/leadgen/** (the admin/UI layer), while this module is
// PURE domain logic several admin files import FROM (sections-handlers.ts,
// ui-sections.ts, quotes-handlers.ts, …); importing a label table back from
// admin would invert that direction. ui-theme-manager.ts's own ROLE_META was
// checked first as the anchor names it, but it keys 3 of these roles
// differently (page_bg/card/text vs. this vocabulary's
// page_background/card_background/text_primary) and has no "error" role at
// all, so it cannot label all 14 correctly — it names a different, reduced
// key-set. shared.ts's ROLE_META covers the full 14 1:1, so its labels are
// copied here as plain data (the same local-copy idiom as FIELD_DISPLAY_NAMES
// below) rather than importing across the layer boundary.
const THEME_ROLE_LABELS: Readonly<Record<string, string>> = {
  brand_primary: "Brand primary",
  brand_secondary: "Brand secondary",
  accent: "Accent",
  success: "Success",
  error: "Error",
  page_background: "Page background",
  card_background: "Card background",
  surface_wash: "Soft fill",
  border: "Border",
  text_primary: "Text",
  text_muted: "Muted text",
  button_primary_bg: "Button",
  button_primary_text: "Button text",
  button_secondary_bg: "Secondary button",
};

function themeRoleLabel(role: string): string {
  return THEME_ROLE_LABELS[role] ?? role;
}

function themeRoleLabelList(): string {
  return LEADGEN_THEME_ROLES.map(themeRoleLabel).join(", ");
}
// MUST stay byte-identical to LEGACY_HEX_RE in content-schema.ts (§9.4 value
// vocabulary: known role OR raw #hex literal).
const LEGACY_HEX_RE = /^#[0-9a-fA-F]{3,8}$/;
// The presets clamp answer-grid columns to 1..5 (renderCardGrid clampInt,
// widened Round-4 A-7 to offer the 1-column "stack" preset) — the save gate
// accepts exactly the renderable range.
const SECTION_COLUMNS_MIN = 1;
const SECTION_COLUMNS_MAX = 5;

// Validate the §9.5 `palette` map into `errors` (path-precise per role).
// The messages are read by an operator in the save banner, so they name the
// control and end on the action — the §9.5 cite lives in this comment.
function validateSectionPaletteOverride(value: unknown, errors: FieldErrors): void {
  if (!isRecord(value)) {
    errors["design_overrides.palette"] =
      "The palette must give each theme colour role a role or a #hex colour. Set the palette again from the Design tab.";
    return;
  }
  for (const [role, entry] of Object.entries(value)) {
    if (!THEME_ROLE_SET.has(role)) {
      errors[`design_overrides.palette.${role}`] =
        `'${role}' is not a theme colour role. Use one of: ${themeRoleLabelList()}.`;
    } else if (typeof entry !== "string" || (!THEME_ROLE_SET.has(entry) && !LEGACY_HEX_RE.test(entry))) {
      // `role` is a confirmed THEME_ROLE_SET member here (the `if` above only
      // falls through on a KNOWN role), so themeRoleLabel(role) always
      // resolves to its operator label — never the bare "?? role" fallback.
      errors[`design_overrides.palette.${role}`] =
        `The palette entry for '${themeRoleLabel(role)}' must be a theme colour role (${themeRoleLabelList()}) or a #hex colour like #1A2B3C. Pick a role, or enter a hex value.`;
    }
  }
}

// Validate one §9.5 section-level key into `errors`. Caller guarantees the key
// is a member of SECTION_LEVEL_OVERRIDE_KEYS.
function validateSectionLevelOverride(key: string, value: unknown, errors: FieldErrors): void {
  if (key === "palette") {
    validateSectionPaletteOverride(value, errors);
    return;
  }
  if (key === "columnsDefault") {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < SECTION_COLUMNS_MIN ||
      value > SECTION_COLUMNS_MAX
    ) {
      errors["design_overrides.columnsDefault"] =
        `Columns must be between ${SECTION_COLUMNS_MIN} and ${SECTION_COLUMNS_MAX}`;
    }
    return;
  }
  if (key === "verticalAlign") {
    if (value !== "center") errors["design_overrides.verticalAlign"] = "Choose Top or Centre for Vertical position.";
    return;
  }
  // gapDefault — a fixed spacing token (the design spacing scale values), the
  // same §14.10 no-arbitrary-CSS rule the per-node gridGap value passes.
  if (typeof value !== "string" || value.trim() === "") {
    errors["design_overrides.gapDefault"] =
      `'${leadgenControlLabel("gapDefault")}' must be one of the theme's spacing values. Pick one from the Design tab.`;
  } else if (CSS_ESCAPE_RE.test(value)) {
    errors["design_overrides.gapDefault"] =
      `'${leadgenControlLabel("gapDefault")}' must be one of the theme's spacing values, not arbitrary CSS. Pick one from the Design tab.`;
  }
}

// Round-4 A-8/P-9 (rows R4-13/R4-42): a display-name map so validateSection's
// save-error MESSAGES read as plain operator language, never the raw field id
// verbatim ("section_name is required" -> "Section name is required"). The
// `fields` object's KEYS stay the raw ids unchanged (the studio maps/links by
// key, P1a) -- only the human-readable message text changes. P8-5 F2
// (verified against ui-section-studio.ts): the client's renderSaveFieldErrors
// no longer runs a display-name/humanizer fallback of its own — it prints
// this message text verbatim, prefixed only with a row-identity label built
// from the resolved node's/choice's own real data (props.label /
// internal_field / type, or a choice's label/value). This map is what turns
// the raw id into that text in the first place.
// P8-6 Q6 class sweep: continue_mode's error used to name its two choices by
// their raw wire ids ("button|auto_advance") — "auto_advance" is jargon no
// operator sees; ui-section-studio.ts's Behavior segmented control (and its
// read-only strip mirror) label the same two values "Wait for Continue" /
// "Go to next" everywhere they render. Mirrored verbatim so a save error
// names the same two choices the operator actually picks from.
const CONTINUE_MODE_LABELS: Readonly<Record<LeadgenContinueMode, string>> = {
  button: "Wait for Continue",
  auto_advance: "Go to next",
};

const FIELD_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  section_name: "Section name",
  activity: "Activity",
  vertical: "Vertical",
  headline_text: "Headline",
  subheadline_text: "Subheadline",
  image_json: "Image",
  content_json: "Content",
  continue_mode: "Continue mode",
  address_validation_enabled: "Address validation",
  status: "Status",
  design_overrides_json: "Design overrides",
};

// ---------------------------------------------------------------------------
// §12.1 create/update — scalar fields + content validation
// ---------------------------------------------------------------------------

export interface LeadgenSectionInput {
  section_name: string;
  activity: string;
  vertical: string;
  headline_text: string;
  subheadline_text: string | null;
  image_json: string | null;
  content: LeadgenSectionContent;
  content_json: string;
  continue_mode: LeadgenContinueMode;
  design_overrides_json: string | null;
  address_validation_enabled: boolean;
  status: LeadgenSectionStatus;
}

export interface LeadgenSectionValidationResult {
  errors: FieldErrors;
  value: LeadgenSectionInput | null;
  // FIX 5 (03 §3.6 + 08 §8.6): the content validator's NON-BLOCKING warnings
  // (frame_scope_component / duplicate_continue), projected to the shared
  // Problem shape — path-precise, scope "component" for a `components[…]`
  // path, "section" otherwise. Empty on a blocked save (`value === null`);
  // the handlers thread it into the PATCH/POST success response as
  // `problems[]` so a save is never silently warning-swallowing.
  problems: Problem[];
}

// Project one content-validator warning to the 03 §3.6 Problem shape.
function contentWarningToProblem(warning: Pick<SectionContentError, "path" | "message">): Problem {
  return {
    path: warning.path,
    scope: warning.path.startsWith("components[") ? "component" : "section",
    severity: "warning",
    message: warning.message,
  };
}

// Parse a `content_json` value that arrived as either a JSON string or an
// already-parsed object. Returns the parsed object or a typed error string.
function parseContentJson(raw: unknown): { content: unknown } | string {
  if (typeof raw === "string") {
    if (raw.trim() === "") return `${FIELD_DISPLAY_NAMES.content_json} is required`;
    try {
      return { content: JSON.parse(raw) as unknown };
    } catch {
      return `${FIELD_DISPLAY_NAMES.content_json} must be valid JSON`;
    }
  }
  if (isRecord(raw)) return { content: raw };
  return `${FIELD_DISPLAY_NAMES.content_json} is required`;
}

// Validate a create/update Section body (§12.1 + §35.1 Section rules).
// Required: section_name, activity, vertical, headline_text, and a content
// body that passes the Stage-A validateSectionContent (≥1 component, each
// question well-formed). PURE — Offer referential checks are
// validateMappingReferences's job. `stored`: the content a PATCH replaces, so
// that an Analytics ID missing there already comes back as a warning.
export function validateSection(raw: unknown, stored?: unknown): LeadgenSectionValidationResult {
  const errors: FieldErrors = {};
  const problems: Problem[] = [];
  if (!isRecord(raw)) {
    return { errors: { body: "request body must be a JSON object" }, value: null, problems: [] };
  }

  const sectionName = trimmedString(raw["section_name"]);
  if (sectionName === null) errors["section_name"] = `${FIELD_DISPLAY_NAMES.section_name} is required`;
  const activity = trimmedString(raw["activity"]);
  if (activity === null) errors["activity"] = `${FIELD_DISPLAY_NAMES.activity} is required`;
  const vertical = trimmedString(raw["vertical"]);
  if (vertical === null) errors["vertical"] = `${FIELD_DISPLAY_NAMES.vertical} is required`;
  const headline = trimmedString(raw["headline_text"]);
  if (headline === null) errors["headline_text"] = `${FIELD_DISPLAY_NAMES.headline_text} is required`;

  // subheadline: optional string | null.
  let subheadline: string | null = null;
  if (raw["subheadline_text"] !== undefined && raw["subheadline_text"] !== null) {
    subheadline = trimmedString(raw["subheadline_text"]);
    if (subheadline === null) {
      errors["subheadline_text"] = `${FIELD_DISPLAY_NAMES.subheadline_text} must be a non-empty string or null`;
    }
  }

  // image_json: optional; a provided object serializes, a provided string must
  // be valid JSON (stored as-is).
  let imageJson: string | null = null;
  const rawImage = raw["image_json"] ?? raw["image"];
  if (rawImage !== undefined && rawImage !== null) {
    if (isRecord(rawImage)) {
      imageJson = JSON.stringify(rawImage);
    } else if (typeof rawImage === "string" && rawImage.trim() !== "") {
      try {
        JSON.parse(rawImage);
        imageJson = rawImage;
      } catch {
        errors["image_json"] = `${FIELD_DISPLAY_NAMES.image_json} must be valid JSON`;
      }
    } else {
      errors["image_json"] = `${FIELD_DISPLAY_NAMES.image_json} must be an object or JSON string`;
    }
  }

  // continue_mode (§12.5), default 'button'.
  let continueMode: LeadgenContinueMode = "button";
  if (raw["continue_mode"] !== undefined && raw["continue_mode"] !== null) {
    const cm = raw["continue_mode"];
    if (cm === "button" || cm === "auto_advance") continueMode = cm;
    else
      errors["continue_mode"] =
        `${FIELD_DISPLAY_NAMES.continue_mode} must be one of ${CONTINUE_MODE_LABELS.button} or ${CONTINUE_MODE_LABELS.auto_advance}`;
  }

  // address_validation_enabled (§12.8) toggle, default false.
  let addressValidation = false;
  if (raw["address_validation_enabled"] !== undefined && raw["address_validation_enabled"] !== null) {
    const toggled = asToggle(raw["address_validation_enabled"]);
    if (toggled === null) {
      errors["address_validation_enabled"] = `${FIELD_DISPLAY_NAMES.address_validation_enabled} must be a boolean`;
    } else addressValidation = toggled;
  }

  // status, default 'active'.
  let status: LeadgenSectionStatus = "active";
  if (raw["status"] !== undefined && raw["status"] !== null) {
    const s = raw["status"];
    if (s === "active" || s === "archived") status = s;
    else errors["status"] = `${FIELD_DISPLAY_NAMES.status} must be one of active|archived`;
  }

  // design_overrides_json (§14.8 + v2.5 09 §9.5): Section-level token bag —
  // the curated per-node keys (unchanged) PLUS the §9.5 layer-4 shape
  // ({palette?, columnsDefault?, gapDefault?}). Unknown keys stay rejected;
  // never arbitrary CSS.
  let designOverridesJson: string | null = null;
  const rawOverrides = raw["design_overrides_json"] ?? raw["design_overrides"];
  if (rawOverrides !== undefined && rawOverrides !== null) {
    let parsed: unknown = rawOverrides;
    if (typeof rawOverrides === "string") {
      try {
        parsed = JSON.parse(rawOverrides) as unknown;
      } catch {
        errors["design_overrides_json"] = `${FIELD_DISPLAY_NAMES.design_overrides_json} must be valid JSON`;
        parsed = undefined;
      }
    }
    if (parsed !== undefined) {
      if (!isRecord(parsed)) {
        errors["design_overrides_json"] =
          `${FIELD_DISPLAY_NAMES.design_overrides_json} must be an object of curated token keys`;
      } else {
        for (const [key, val] of Object.entries(parsed)) {
          if (SECTION_LEVEL_OVERRIDE_KEYS.has(key)) {
            validateSectionLevelOverride(key, val, errors);
          } else if (!CURATED_OVERRIDE_KEY_SET.has(key)) {
            // §14.8 curated-key vocabulary, said in the operator's words.
            errors[`design_overrides.${key}`] =
              `'${key}' is not a style setting you can override. Remove it — the Design tab lists the settings this Section supports.`;
          } else if (typeof val === "string" && CSS_ESCAPE_RE.test(val)) {
            // §14.10 no arbitrary CSS.
            errors[`design_overrides.${key}`] =
              `'${leadgenControlLabel(key)}' must be one of the theme's values, not arbitrary CSS. Pick a value from the Design tab.`;
          }
        }
        const hasOverrideError = Object.keys(errors).some((k) => k.startsWith("design_overrides"));
        if (!hasOverrideError) designOverridesJson = JSON.stringify(parsed);
      }
    }
  }

  // content_json → validateSectionContent (§12.3 / §13.1 / §14.8).
  let content: LeadgenSectionContent | null = null;
  let contentJson = "";
  const parsedContent = parseContentJson(raw["content_json"] ?? raw["content"]);
  if (typeof parsedContent === "string") {
    errors["content_json"] = parsedContent;
  } else {
    // P4a (PC-A1): pass the section's continue_mode so the validator can reject
    // an auto_advance composition the engine could never advance (stuck funnel).
    const verdict = validateSectionContent(parsedContent.content, continueMode);
    const older = olderMissingIds(parsedContent.content, stored);
    const issues = verdict.errors.filter((err) => !older(err.path));
    const olderLooks = isRecord(stored) && issues.some((err) => err.code === "invalid_look")
      ? validateSectionContent(stored).errors.filter((err) => err.code === "invalid_look") : [];
    const refused = refusedAnew(issues, parsedContent.content, olderLooks, stored);
    if (refused.length > 0) {
      // Surface each content error under its field path so the editor can pin
      // it to the offending component.
      for (const err of refused) {
        errors[`content.${err.path}`] = err.message;
      }
    } else {
      content = parsedContent.content as LeadgenSectionContent;
      contentJson = JSON.stringify(content);
      // FIX 5: the validator's non-blocking warnings ride the result as §3.6
      // problems (a warning never blocks — `ok` is errors-keyed).
      for (const warning of verdict.warnings) {
        problems.push(contentWarningToProblem(warning));
      }
      for (const err of verdict.errors.filter((err) => older(err.path))) {
        problems.push(contentWarningToProblem({ ...err, message: "Analytics ID is missing." }));
      }
    }
  }

  if (Object.keys(errors).length > 0 || content === null) return { errors, value: null, problems: [] };
  return {
    errors,
    problems,
    value: {
      section_name: sectionName as string,
      activity: activity as string,
      vertical: vertical as string,
      headline_text: headline as string,
      subheadline_text: subheadline,
      image_json: imageJson,
      content,
      content_json: contentJson,
      continue_mode: continueMode,
      design_overrides_json: designOverridesJson,
      address_validation_enabled: addressValidation,
      status,
    },
  };
}

// ---------------------------------------------------------------------------
// §12.4 mapping-reference guards (archived / mismatched Offer blocked at save)
// ---------------------------------------------------------------------------

// The injected per-Offer info the referential checks + completeness derivation
// need. `fieldTypes` maps every payload field path in the Offer's ACTIVE schema
// to its declared node type; `requiredFieldPaths` are the required ones (§35.1
// "provider-required fields mapped before Quote publish").
export interface OfferSchemaInfo {
  status: string;
  activity: string;
  vertical: string;
  active_schema_id: number | null;
  active_schema_public_id: string | null;
  fieldTypes: ReadonlyMap<string, LeadgenPayloadNodeType>;
  requiredFieldPaths: readonly string[];
}

// One resolved answer-map edge (offer_id already resolved to the numeric id).
export interface LeadgenAnswerMapEdge {
  question_id: string;
  question_key: string;
  internal_field: string;
  answer_type: string;
  offer_id: number;
  offer_payload_field_path: string;
  provider_expected_type: string;
  output_value_map: Record<string, unknown> | null;
  value_transform: LeadgenTransformStep[] | null;
  required_for_offer: boolean;
  default_value: string | null;
  fallback_value: string | null;
  // F18 (owner decision Q4): "Send as" for a Vehicle database question
  // ("name" default / "id"). null/absent = the default. Stored in
  // leadgen_section_answer_maps.send_as (0069).
  send_as?: LeadgenAnswerSendAs | null;
}

// §12.4/§35: a new mapping requires an active Offer. R-N4 lets a PATCH keep
// an existing binding to a paused Offer. The handler warns on each such row.
// The activity, vertical and active payload schema checks still apply.
export function validateMappingReferences(
  section: { activity: string; vertical: string },
  edges: readonly LeadgenAnswerMapEdge[],
  offersById: ReadonlyMap<number, OfferSchemaInfo>,
  retainedPausedMaps?: ReadonlySet<number>,
): FieldErrors {
  const errors: FieldErrors = {};
  edges.forEach((edge, index) => {
    const base = `answer_maps[${index}]`;
    const offer = offersById.get(edge.offer_id);
    if (offer === undefined) {
      errors[`${base}.offer_id`] = `unknown offer id ${edge.offer_id}`;
      return;
    }
    if (offer.status !== "active" && !(offer.status === "paused" && retainedPausedMaps?.has(index))) {
      errors[`${base}.offer_id`] =
        `This Offer is ${offer.status} — a mapping can only send answers to an active Offer. Pick an active Offer, or activate this one.`;
      return;
    }
    if (offer.activity !== section.activity || offer.vertical !== section.vertical) {
      errors[`${base}.offer_id`] =
        `This Offer is for ${offer.activity} / ${offer.vertical}, which does not match the Section's ${section.activity} / ${section.vertical}. Pick an Offer for ${section.activity} / ${section.vertical}.`;
      return;
    }
    if (offer.active_schema_id === null) {
      errors[`${base}.offer_id`] =
        "This Offer has no active payload schema, so there is nothing to map answers into. Publish a payload schema on the Offer first.";
    }
  });
  return errors;
}

// ---------------------------------------------------------------------------
// §12.11 per-edge mapping completeness
// ---------------------------------------------------------------------------

// The §12.11 derived states. The DDL-storable value is toMappingStatusColumn().
export type LeadgenMappingCompleteness = "complete" | "missing_required" | "type_mismatch" | "orphaned";

// The normalized answer_type → the payload node type it produces natively.
function answerTypeNodeType(answerType: string): LeadgenPayloadNodeType {
  switch (answerType) {
    case "currency":
      return "number";
    case "number":
    case "boolean":
    case "enum":
    case "array":
    case "object":
    case "string":
      return answerType;
    default:
      return "string";
  }
}

// One authored choice value → can payload.ts coerceToType turn THAT value into
// the schema node's type? A byte-faithful mirror of coerceToType's per-value
// rules (string case = anything; number = a finite Number(); boolean = only the
// two literals it accepts — "1" is NOT a boolean there; object/array can never
// come from a scalar choice value).
function choiceValueCoercible(value: string, nodeType: LeadgenPayloadNodeType): boolean {
  switch (nodeType) {
    case "string":
    case "enum":
      return true;
    case "number":
      return value.trim() !== "" && Number.isFinite(Number(value));
    case "boolean":
      return value === "true" || value === "false";
    case "object":
    case "array":
      return false;
  }
}

// The CLOSED set of values an answer can actually take: a choice-bearing
// question's authored `choices[].value`. null = open-ended (free text, a number
// input, an address) — nothing is knowable about the value until a visitor
// types it, so only the answer_type can be judged.
//
// WHY this exists (owner 2026-08-23): an answer whose every saved value is a
// number IS a number to the runtime — coerceToType("1","number") === 1 — so
// judging enum→number on the catalog `produces` alone refused a mapping the
// runtime executes perfectly, and parked the whole Quote on validation_status
// 'error'. The verdict now reads the same values the runtime will send.
function closedAnswerValues(node: unknown): readonly string[] | null {
  if (!isRecord(node)) return null;
  // F18: a Vehicle database question's typed choices are kept but ignored —
  // what it sends is judged by vehicleAnswerValues instead.
  if (typeof node["type"] === "string" && readVehicleSource(node["type"], node["props"]) !== null) return null;
  const choices = node["choices"];
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const out: string[] = [];
  for (const choice of choices) {
    if (!isRecord(choice)) return null;
    const value = choice["value"];
    // A blank/absent saved value tells us nothing — fall back to answer_type.
    if (typeof value !== "string" || value.trim() === "") return null;
    out.push(value);
  }
  return out;
}

// question_id → its closed value set, derived from content_json (§12.1: the
// derived index is rebuilt FROM content, never from a stored snapshot that can
// drift). Absent key = open-ended answer.
export function closedAnswerValuesByQuestion(
  content: LeadgenSectionContent,
): Map<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  const components = flattenComponents(Array.isArray(content.components) ? content.components : []);
  for (const node of components) {
    if (!isRecord(node)) continue;
    const questionId = node["question_id"];
    if (typeof questionId !== "string") continue;
    const values = closedAnswerValues(node);
    if (values !== null) out.set(questionId, values);
  }
  return out;
}

// F18 — a Vehicle database question has no typed choices, but what it sends
// has a known SHAPE (owner decision Q4), which is what coercibility is judged
// by: the year is always a number; a make or model sends its name (text) by
// default, and "Send as: ID" sends the make_id (a number) or the model_id
// (text). One representative value per shape — choiceValueCoercible reads
// these exactly as it reads typed choice values, so a name into a text field
// is complete and a make name into a number field is a type mismatch, with no
// per-choice value list demanded.
export function vehicleAnswerValues(
  asks: VehicleAsks,
  sendAs: LeadgenAnswerSendAs | null | undefined,
): readonly string[] {
  if (asks === "year") return ["2023"];
  if (asks === "make") return sendAs === "id" ? ["448"] : ["Toyota"];
  return sendAs === "id" ? ["m_0123456789"] : ["Corolla"];
}

// question_id → what its Vehicle database question asks for (absent = an
// ordinary question), from content_json like closedAnswerValuesByQuestion.
export function vehicleAsksByQuestion(content: LeadgenSectionContent): Map<string, VehicleAsks> {
  const out = new Map<string, VehicleAsks>();
  const components = flattenComponents(Array.isArray(content.components) ? content.components : []);
  for (const node of components) {
    if (!isRecord(node)) continue;
    const questionId = node["question_id"];
    if (typeof questionId !== "string" || typeof node["type"] !== "string") continue;
    const cfg = readVehicleSource(node["type"], node["props"]);
    if (cfg !== null) out.set(questionId, cfg.asks);
  }
  return out;
}

// The value set ONE edge is judged by: a vehicle question's shape for this
// edge's "Send as", else the question's typed choice values (null = open).
export function edgeAnswerValues(
  edge: Pick<LeadgenAnswerMapEdge, "question_id" | "send_as">,
  closedValues: ReadonlyMap<string, readonly string[]>,
  vehicleAsks: ReadonlyMap<string, VehicleAsks>,
): readonly string[] | null {
  const asks = vehicleAsks.get(edge.question_id);
  if (asks !== undefined) return vehicleAnswerValues(asks, edge.send_as);
  return closedValues.get(edge.question_id) ?? null;
}

// Without a value_map/transform, can the raw normalized answer coerce to the
// schema node's declared type? (payload.ts coerceToType semantics.)
// `answerValues` = the question's closed value set when it has one: every
// saved value coercing to the node's type IS coercibility, and it is strictly
// more accurate than the answer_type alone.
function answerCoercible(
  answerType: string,
  nodeType: LeadgenPayloadNodeType,
  answerValues: readonly string[] | null,
): boolean {
  if (nodeType === "string") return true; // anything stringifies
  if (nodeType === "enum") return true; // membership is the valid_values check, not the type (a multi-select is refused before this)
  const answerNodeType = answerTypeNodeType(answerType);
  if (answerNodeType === nodeType) return true;
  // A MULTI-select sends the whole LIST, not one of its values: a text field
  // takes it comma-joined (above); a number/yes-no field never takes it. Only
  // a single-value answer is judged by its value set.
  if (answerNodeType === "array" || answerNodeType === "object") return false;
  if (answerValues === null || answerValues.length === 0) return false;
  return answerValues.every((value) => choiceValueCoercible(value, nodeType));
}

// §12.11 per-edge completeness against the Offer's ACTIVE schema.
//   orphaned       — the field path no longer exists in the active schema vN
//                    (or the Offer has no active schema).
//   type_mismatch  — the edge's provider type disagrees with the schema node,
//                    or the answer_type is not coercible (no map/transform).
//   missing_required — a provider-required edge with no bound internal_field.
//   complete       — field exists, types line up, mapping fully specified.
export function mappingCompleteness(
  edge: LeadgenAnswerMapEdge,
  offerSchema: OfferSchemaInfo | null,
  // REQUIRED, never defaulted: a caller that silently inherited "no values"
  // is exactly how this verdict drifted from the runtime in the first place.
  // Pass null only when the answer genuinely has no closed value set.
  answerValues: readonly string[] | null,
): LeadgenMappingCompleteness {
  if (offerSchema === null || offerSchema.active_schema_id === null) return "orphaned";
  const nodeType = offerSchema.fieldTypes.get(edge.offer_payload_field_path);
  if (nodeType === undefined) return "orphaned";

  // The edge must agree with the schema about the field's declared type.
  if (providerNodeType(edge.provider_expected_type) !== nodeType) return "type_mismatch";

  const hasMap = isRecord(edge.output_value_map) && Object.keys(edge.output_value_map).length > 0;
  const hasTransform = Array.isArray(edge.value_transform) && edge.value_transform.length > 0;
  // OWNER 2026-09-28 (multi-select per-provider values, review M3): a value
  // list maps a multi-select value by value, but the answer is still a LIST —
  // only a text field (comma-joined) or a list field takes it. Into a number,
  // yes/no or fixed-options field it sent nothing while reading "complete".
  if (!hasTransform && answerTypeNodeType(edge.answer_type) === "array" && nodeType !== "string" && nodeType !== "array") {
    return "type_mismatch";
  }
  if (!hasMap && !hasTransform && !answerCoercible(edge.answer_type, nodeType, answerValues)) {
    return "type_mismatch";
  }

  if (edge.required_for_offer && trimmedString(edge.internal_field) === null) {
    return "missing_required";
  }
  return "complete";
}

// §12.11 UI semantic → the 0036 DDL-storable mapping_status enum.
export function toMappingStatusColumn(completeness: LeadgenMappingCompleteness): LeadgenMappingStatus {
  return completeness === "missing_required" ? "incomplete" : completeness;
}

// A single edge is `ok` only when it is complete; every other state (including
// missing_required) is an `error` row that blocks Quote publish (§12.11/§35.1).
export function edgeValidationStatus(completeness: LeadgenMappingCompleteness): LeadgenValidationStatus {
  return completeness === "complete" ? "ok" : "error";
}

// ---------------------------------------------------------------------------
// §12.1 derived-index rebuild (server rebuilds from content_json)
// ---------------------------------------------------------------------------

export interface RebuiltAnswerMapRow {
  question_id: string;
  question_key: string;
  internal_field: string;
  answer_type: string;
  offer_id: number;
  payload_schema_id: number | null;
  payload_schema_public_id: string | null;
  offer_payload_field_path: string;
  provider_expected_type: string;
  output_value_map: Record<string, unknown> | null;
  value_transform: LeadgenTransformStep[] | null;
  required_for_offer: boolean;
  default_value: string | null;
  fallback_value: string | null;
  // F18: carried from the edge ("Send as"; null/absent = the default).
  send_as?: LeadgenAnswerSendAs | null;
  mapping_completeness: LeadgenMappingCompleteness;
  mapping_status: LeadgenMappingStatus;
  validation_status: LeadgenValidationStatus;
}

export interface RebuiltAvailableOfferRow {
  offer_id: number;
  selected: boolean;
  mapping_state: LeadgenMappingState;
  required_fields_total: number;
  required_fields_mapped: number;
}

export interface RebuildResult {
  answerMaps: RebuiltAnswerMapRow[];
  availableOffers: RebuiltAvailableOfferRow[];
}

export interface RebuildInput {
  content: LeadgenSectionContent;
  answerMaps: readonly LeadgenAnswerMapEdge[];
  offerSchemas: ReadonlyMap<number, OfferSchemaInfo>;
  selectedOfferIds?: ReadonlySet<number>;
}

// §12.1 "on save the server rebuilds leadgen_section_available_offers +
// leadgen_section_answer_maps from content_json" — the derived index can never
// drift from the authored Section state. Pure: the caller persists the rows in
// one replace-set batch (delete-all + reinsert). `content` gates the edges to
// question_ids that actually exist in the body (a stale edge is dropped).
export function rebuildDerivedIndexes(input: RebuildInput): RebuildResult {
  const knownQuestionIds = new Set<string>();
  // §8.5 layout containers: the mappable question universe is the canonical
  // flattened projection — an answer map bound to a question nested inside a
  // container survives the rebuild; container nodes themselves are NOT
  // mappable question_ids (they produce nothing). Flat content is unchanged.
  const components = flattenComponents(
    Array.isArray(input.content.components) ? input.content.components : [],
  );
  const closedValues = new Map<string, readonly string[]>();
  for (const node of components) {
    if (isRecord(node) && typeof node["question_id"] === "string") {
      knownQuestionIds.add(node["question_id"]);
      const values = closedAnswerValues(node);
      if (values !== null) closedValues.set(node["question_id"], values);
    }
  }
  const vehicleAsks = vehicleAsksByQuestion(input.content);

  const answerMaps: RebuiltAnswerMapRow[] = [];
  for (const edge of input.answerMaps) {
    // A mapping whose source question no longer exists in content_json is
    // dropped (the rebuild is derived FROM content — §12.1).
    if (!knownQuestionIds.has(edge.question_id)) continue;
    const offerSchema = input.offerSchemas.get(edge.offer_id) ?? null;
    const completeness = mappingCompleteness(
      edge,
      offerSchema,
      edgeAnswerValues(edge, closedValues, vehicleAsks),
    );
    answerMaps.push({
      ...edge,
      payload_schema_id: offerSchema?.active_schema_id ?? null,
      payload_schema_public_id: offerSchema?.active_schema_public_id ?? null,
      mapping_completeness: completeness,
      mapping_status: toMappingStatusColumn(completeness),
      validation_status: edgeValidationStatus(completeness),
    });
  }

  // Group edges by offer to derive leadgen_section_available_offers.
  const byOffer = new Map<number, RebuiltAnswerMapRow[]>();
  for (const row of answerMaps) {
    const list = byOffer.get(row.offer_id);
    if (list === undefined) byOffer.set(row.offer_id, [row]);
    else list.push(row);
  }

  const availableOfferIds = new Set<number>([...byOffer.keys()]);
  if (input.selectedOfferIds !== undefined) {
    for (const id of input.selectedOfferIds) availableOfferIds.add(id);
  }

  const availableOffers: RebuiltAvailableOfferRow[] = [];
  for (const offerId of availableOfferIds) {
    const edges = byOffer.get(offerId) ?? [];
    const offerSchema = input.offerSchemas.get(offerId) ?? null;
    const requiredTotal = offerSchema?.requiredFieldPaths.length ?? 0;
    const requiredSet = new Set(offerSchema?.requiredFieldPaths ?? []);
    const mappedRequired = new Set<string>();
    for (const edge of edges) {
      if (edge.mapping_completeness === "complete" && requiredSet.has(edge.offer_payload_field_path)) {
        mappedRequired.add(edge.offer_payload_field_path);
      }
    }
    const requiredMapped = mappedRequired.size;
    const state = ownRowsMappingState(edges.map((edge) => edge.mapping_completeness));

    availableOffers.push({
      offer_id: offerId,
      selected: input.selectedOfferIds !== undefined ? input.selectedOfferIds.has(offerId) : edges.length > 0,
      mapping_state: state,
      required_fields_total: requiredTotal,
      required_fields_mapped: requiredMapped,
    });
  }

  // Deterministic order: available offers by offer_id.
  availableOffers.sort((a, b) => a.offer_id - b.offer_id);
  return { answerMaps, availableOffers };
}

// #27: a card-offer's state from the card's OWN mapping-row statuses only.
// Required fields that live on other cards are checked per funnel path
// (requiredFieldGaps). Shared by every server writer of mapping_state.
export function ownRowsMappingState(statuses: readonly string[]): LeadgenMappingState {
  if (statuses.length === 0) return "selected";
  if (statuses.some((s) => s === "type_mismatch" || s === "orphaned")) return "invalid";
  if (statuses.some((s) => s !== "complete")) return "incomplete";
  return "complete";
}

// ---------------------------------------------------------------------------
// §12.11 / §35.1 publish gate
// ---------------------------------------------------------------------------

export interface OfferValidationVerdict {
  offer_id: number;
  mapping_state: LeadgenMappingState;
  validation_status: LeadgenValidationStatus;
  reasons: string[];
}

export interface SectionValidationVerdict {
  status: LeadgenValidationStatus;
  publishable: boolean;
  offers: OfferValidationVerdict[];
}

// §12.11: "a Section with any error row cannot be included in a published
// Quote." An Offer is in error when one of this card's own rows is in error
// (type_mismatch/orphaned/missing_required). #27: required fields mapped on
// other cards of the path are checked per funnel path (requiredFieldGaps), not here.
export function sectionValidationStatus(result: RebuildResult): SectionValidationVerdict {
  const edgesByOffer = new Map<number, RebuiltAnswerMapRow[]>();
  for (const row of result.answerMaps) {
    const list = edgesByOffer.get(row.offer_id);
    if (list === undefined) edgesByOffer.set(row.offer_id, [row]);
    else list.push(row);
  }

  const offers: OfferValidationVerdict[] = [];
  let anyError = false;
  for (const available of result.availableOffers) {
    const edges = edgesByOffer.get(available.offer_id) ?? [];
    const reasons: string[] = [];
    for (const edge of edges) {
      if (edge.mapping_completeness === "type_mismatch") {
        reasons.push(`${edge.offer_payload_field_path}: answer type not coercible to ${edge.provider_expected_type}`);
      } else if (edge.mapping_completeness === "orphaned") {
        reasons.push(`${edge.offer_payload_field_path}: field no longer exists in the active Offer schema`);
      } else if (edge.mapping_completeness === "missing_required") {
        reasons.push(`${edge.offer_payload_field_path}: required field is not fully mapped`);
      }
    }
    const validation: LeadgenValidationStatus = reasons.length === 0 ? "ok" : "error";
    if (validation === "error") anyError = true;
    offers.push({
      offer_id: available.offer_id,
      mapping_state: available.mapping_state,
      validation_status: validation,
      reasons,
    });
  }

  const status: LeadgenValidationStatus = anyError ? "error" : "ok";
  return { status, publishable: !anyError, offers };
}

// #27: a partner's required fields are judged on a funnel's whole path, not per card.
// One funnel path = its pages' slots in order (shared first page, then the funnel's own pages).
// Each slot = the section ids of its choices (1 for a fixed slot; 2+ for A/B or answer-based).
// asked: section id -> keys "offerId|fieldPath" of that card's mapping rows with mapping_status 'complete'.
// Always asked = some non-empty slot asks it on every choice -> no gap.
// Sometimes asked = some choice asks it -> "warning"; asked nowhere -> "error".
export function requiredFieldGaps(
  slots: ReadonlyArray<readonly number[]>,
  asked: ReadonlyMap<number, ReadonlySet<string>>,
  required: ReadonlyArray<{ offer_id: number; paths: readonly string[] }>,
): Array<{ offer_id: number; path: string; severity: "error" | "warning" }> {
  const gaps: Array<{ offer_id: number; path: string; severity: "error" | "warning" }> = [];
  const seenOffers = new Set<number>();
  for (const { offer_id, paths } of required) {
    if (seenOffers.has(offer_id)) continue;
    seenOffers.add(offer_id);
    for (const path of new Set(paths)) {
      const key = `${offer_id}|${path}`;
      const asks = (sectionId: number) => asked.get(sectionId)?.has(key) === true;
      if (slots.some((slot) => slot.length > 0 && slot.every(asks))) continue;
      gaps.push({ offer_id, path, severity: slots.some((slot) => slot.some(asks)) ? "warning" : "error" });
    }
  }
  return gaps;
}
