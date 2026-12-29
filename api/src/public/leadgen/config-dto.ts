// LeadGen §30.4 / §24b — the PUBLIC `/lg/config/:funnel_variant_id` DTO
// builder. `buildPublicConfig` stays deterministic and PURE given (resolved
// funnel, resolved design, per-section answer-map versions): no I/O, no env,
// no secrets — which is what lets serve.ts bake the public render config into the
// visitor-invariant cached shell (#lg-config, fix-contract v2.4 03 §3.2). The
// one I/O member of this module is `loadAnswerMapVersions` (fix-contract v2.4
// 03 §3.8 / 05 §5.4 R6): a read-only D1 lookup the /lg route handlers run at
// resolve time and FEED into the pure builder.
//
// ALLOW (contract 08 §24b "Public config DTO" + 09 §30.4): the funnel's public
// identity (quote_id lgq_, funnel_id lgf_, funnel_variant_id lgn_, funnel_name,
// content_version), the resolved visual design tokens (getFunnelDesign), an
// ordered list of section client-configs (public component types + client
// validation + client-safe conditionals + question_key/internal_field + design
// preset/overrides), a stable `section_order_hash`, and the GA4 measurement id.
//
// DENY (asserted absent in leadgen-config-dto.test.ts): signed_config_token,
// funnel_attempt_id (both come only from no-store /lg/attempt, §24c), provider
// endpoints (endpoint_production/staging), api_token_secret_ref / secret
// headers, bid_source / bid strategy / static_bid_value / winner_logic /
// floor_*, raw payload schemas (schema_json), carrier_parse_json /
// carrier_parse_version, auction/region rules, offer internals — none are read
// by the resolver, so none can leak here. The auction runs server-side; the
// client posts only collected answers + the signed binding (§30.4).

import type { ResolvedActivatedFunnel, ResolvedFunnelSection } from "./resolver";
import { registerForPublicRead } from "./dynamic";
import { projectHeaderArea, type HeaderArea } from "./dynamic/header-area/model";
import { iconListTextUnused } from "./dynamic/l3/options";
import { dynComponents, dynOptionGroups, dynSectionFields } from "./dynamic/registry";
import { decideEngine, readEngineMarker, type EngineInput } from "./look/engine";
import { hasPartMotion } from "./look/motion-played";
import type { Looks } from "./look/shape";
import type { PhoneCountrySettings } from "./dynamic/l1/inputs";
import { projectPagePicks } from "./dynamic/l9/page-picks";
import type { L12Screen } from "./dynamic/l12/area";
import { projectScreenReportNames } from "./dynamic/l12/report-name";
import { personalLinkParameters } from "./personal-answers";
import type { FunnelDesign } from "./designs/registry";
// v2.5 09 §9.2: on the FRAME path the config bakes the EFFECTIVE design
// (resolveTokens(...).design — same structure, widened leaves) so #lg-config
// and /lg/config carry the tokens the composed page actually renders with;
// the legacy path keeps passing the registry design (byte-identical bytes).
import type { EffectiveFunnelDesign } from "./designs/theme";
import type { LeadgenAssignmentReason } from "./ab-hash";
import { sha256Hex } from "./auction/parse";
import { FREE_TEXT_PRESET_RES } from "../../leadgen/payload";
import { readVehicleSource } from "../../leadgen/vehicles/props";
import { VEHICLE_API_BASE } from "../../leadgen/vehicles/format";
import {
  collectAnswerKeyClaims,
  foreignAnswerKeysIn,
  leadgenAddressAnswerFields,
  type LeadgenSectionDesignOverrides,
} from "./components/presets";
// §8.5 layout containers: the config projects the canonical FLATTENED
// component list — layout containers are a server-side rendering concern and
// never appear in /lg/config (the client engine keeps consuming a flat list;
// the server-rendered shell HTML carries the nested DOM and the engine toggles
// [data-question-id] leaves wherever they sit). R2 P1 §① adds the ONE
// exception: a QUESTION GRID is a component the visitor sees, so it projects as
// one entry carrying its N child question configs (projectSectionComponents).
import {
  flattenComponents,
  isLayoutContainerType,
  isQuestionGridType,
  LEADGEN_MAX_CONTAINER_DEPTH,
  resolveDateBound,
  defaultDate,
  isPhoneTypedComponent,
  parsePhoneMaskPattern,
  withoutOutlineName,
} from "./components/content-schema";
import { COMPONENT_CATALOG } from "./components/registry";
import type {
  DynamicComponentNode,
  LeadgenComponentNode,
  LeadgenComponentConditional,
  LeadgenChoice,
  LeadgenDesignOverrides,
} from "./components/content-schema";
import {
  toQuoteId,
  toFunnelId,
  toFunnelVariantId,
  type QuoteId,
  type FunnelId,
  type FunnelVariantId,
} from "../../leadgen/funnel";

// One client-safe component config. Every field is drawn from the component
// CAPABILITY node (content-schema); the server-only answer→payload mapping
// (leadgen_section_answer_maps) is NEVER queried by the resolver, so it can
// never appear here.
export interface PublicSectionComponent {
  type: string;
  dyn_id?: string;
  question_id: string;
  question_key?: string;
  internal_field?: string;
  answer_type?: string;
  required?: boolean;
  valid_values?: Array<string | number | boolean>;
  choices?: LeadgenChoice[];
  conditional?: LeadgenComponentConditional;
  design_preset?: string;
  design_overrides?: LeadgenDesignOverrides;
  // draw-api v1 §2/§8: the part's own sparse look, copied as stored (the page's part look sheet reads it here; the
  // markup's root gets the matching data-lg-look). Absent ⇒ byte-identical config.
  look?: Looks;
  /** A layout listed for its own movement only: it says nothing about whether its screen has something to show. */
  moves_only?: true;
  props: Record<string, unknown>;
  dyn?: Record<string, unknown>;
  client_validation?: Record<string, unknown>;
  default_answer?: { value: unknown; answer_source: "default_applied" };
  // R2 P1 §① — the QuestionGrid container projects as ONE component carrying
  // its N child QUESTIONS (present ONLY on a question-grid component; absent on
  // every other type, so every pre-R2 component config is byte-identical).
  // Each child is a FULL PublicSectionComponent: its own internal_field,
  // answer_type, required, choices, client_validation, default_answer and
  // `conditional` — the owner's model ("Each question in the component is
  // independent field, with independent answers, inefendent defaults!!").
  // The runtime excludes a dependency-hidden child by evaluating THAT child's
  // own `conditional`; the grouping survives the projection because the render
  // needs it (stacked labeled questions, ONE Continue for the group).
  children?: PublicSectionComponent[];
}

export interface PublicSectionConfig {
  section_public_id: string;
  section_index: number;
  headline: string;
  subheadline?: string;
  continue_mode: string;
  display_mode?: "popup";
  continue_timing?: unknown;
  dyn?: Record<string, unknown>;
  address_validation_enabled: boolean;
  section_mapping_version: number;
  // §24b per-section field — POPULATED (fix-contract v2.4 03 §3.8 / R6): the
  // section's answer-mapping version marker from leadgen_section_answer_maps —
  // String(COALESCE(MAX(id), 0)), the SAME per-section value attempt.ts
  // computeAttemptBindingExtras hashes into the signed token's
  // answer_mapping_hash (05 §5.3), so config and token always agree on the
  // mapping generation ("0" = nothing mapped yet). "" ONLY when the caller
  // supplied no versions (the admin quote-preview path) — never a faked value.
  answer_mapping_version: string;
  // P4c (register PC-12): the section-level Continue-visibility rule —
  // present only when content_json authors one. The runtime engine
  // (conditionMet) hides/shows [data-lg-continue] when this is set; absent
  // ⇒ byte-identical pre-P4c behavior (Continue always shown).
  continue_visible_when?: LeadgenComponentConditional;
  components: PublicSectionComponent[];
}

// The `/lg/config` response (contract 08 §24b `LeadgenPublicConfig`). Branded
// id types make the G4 invariant compile-checked: `funnel_id` is a FunnelId
// (lgf_) and `funnel_variant_id` a FunnelVariantId (lgn_) — assigning one where
// the other is expected is a type error, and each serializes as a plain string.
export interface LeadgenPublicConfig {
  quote_id: QuoteId;
  funnel_id: FunnelId;
  funnel_variant_id: FunnelVariantId;
  funnel_name: string;
  content_version: number;
  funnel_design_id: string;
  design_tokens: Record<string, unknown>;
  section_order_hash: string;
  ga4_measurement_id: string | null;
  // §16.3 A/B tracking dims (contract 06). VARIANT/TEST-scoped — stable for this
  // cacheable per-variant config entry — so they belong on /lg/config. The
  // per-SESSION `assignment_bucket` is deliberately NOT here: /lg/config stays
  // fully cacheable with no per-session data (§8.3 / §30.4). The shell injects
  // the bucket per request and the client recomputes it identically from
  // funnel_ab_test_id + funnel_ab_test_revision + its own ko_sid (§16.2
  // edge/client parity). funnel_ab_test_id/revision are ""/0 on single_control.
  funnel_ab_test_id: string;
  funnel_ab_test_revision: number;
  variant_label: string;
  traffic_allocation_bp: number;
  assignment_reason: LeadgenAssignmentReason;
  sections: PublicSectionConfig[];
  // Frame parts have no screen index and never enter the section order or its hash.
  header?: HeaderArea & { components: PublicSectionComponent[] };
  dyn?: { quote?: Record<string, unknown>; ready?: string[]; [k: string]: unknown };
  // F18 Vehicle database: present ONLY when the page was rendered with the
  // live vehicle list (a "Vehicle database" question + a readable snapshot).
  // The engine builds each make's lookup address from it
  // (`${base}/${snapshot}/makes/${make_id}`) and saves `snapshot` next to the
  // Make answer (spec L4). Absent ⇒ every existing config is byte-identical.
  vehicle?: { snapshot: string; base: string };
}

// A stable hash over the ORDERED section public_ids + their content_versions
// (contract 09 §30.4 anti-tampering `section_order_hash`). Exported so the
// per-attempt token binding (attempt.ts) signs the EXACT same hash the config
// exposes — the two can never diverge (the single-source-of-truth pattern
// dependencies.ts uses for condition ops). Deterministic + pure.
export function computeSectionOrderHash(resolved: ResolvedActivatedFunnel): string {
  const material = (resolved.own_sections ?? resolved.sections)
    .map((s) => `${s.section.public_id}:${s.section.content_version}`)
    .join("|");
  return sha256Hex(material);
}

// Parse a section's `content_json` string into its component nodes. Dedicated
// try/catch → a corrupt blob yields an empty component list (never throws) per
// the D1 JSON-parse safety rule. Exported: serve.ts renders the SAME nodes
// into the shell sections (03 §3.2a) — one parser, no drift.
export function parseSectionComponents(contentJson: string): LeadgenComponentNode[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contentJson);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const raw = (parsed as { components?: unknown }).components;
  if (!Array.isArray(raw)) return [];
  const components = raw as LeadgenComponentNode[];
  // A framed shell filters its frame-scope nodes after parsing. Keep the
  // original positions of parts so that filtering cannot renumber them.
  if (components.some(node => COMPONENT_CATALOG[node?.type]?.scope === "frame")) {
    flattenComponents(components).forEach((node, index) => {
      if (node && typeof node.type === "string" && !Object.hasOwn(COMPONENT_CATALOG, node.type)) {
        storedPartIndexes.set(node, index);
      }
    });
  }
  return components;
}

// Optional settings from D1. Invalid JSON omits only the affected setting.
export function parseDynamicJson(raw: string | null | undefined): unknown {
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

export function hasPublicDynamicValue(value: unknown): boolean {
  return value != null && (typeof value !== "object" || Object.keys(value).length > 0);
}

function projectDynamicFields(
  stored: unknown,
  project: (key: string, value: unknown) => unknown,
): Record<string, unknown> | undefined {
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return undefined;
  const fields: [string, unknown][] = [];
  for (const [key, value] of Object.entries(stored)) {
    const projected = project(key, value);
    if (hasPublicDynamicValue(projected)) fields.push([key, projected]);
  }
  return fields.length > 0 ? Object.fromEntries(fields) : undefined;
}

// P4c (register PC-12): parse a section's `content_json` string for its
// OPTIONAL section-level continue_visible_when. Dedicated try/catch (D1
// JSON-parse safety rule) — a corrupt blob yields undefined (never throws),
// same defensive shape as parseSectionComponents. A malformed (non-object)
// value is dropped rather than passed through, since the runtime's
// conditionMet expects a real {when, op, ...} shape — content-schema.ts is
// the authoritative save-time gate; this is a defensive read, not a second
// validator.
export function parseSectionContinueVisibleWhen(
  contentJson: string,
): LeadgenComponentConditional | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contentJson);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const cvw = (parsed as { continue_visible_when?: unknown }).continue_visible_when;
  if (typeof cvw !== "object" || cvw === null || Array.isArray(cvw)) return undefined;
  // Round-4 A-4 (P2a composed groups): a group ({match?, conditions[]}) is
  // detected STRUCTURALLY by an array `conditions` — the SAME discriminator the
  // runtime evaluator uses (dependencies.ts isConditionGroup) — and round-trips
  // untouched. The bare {when, op} shape keeps its existing defensive gate.
  if (Array.isArray((cvw as { conditions?: unknown }).conditions)) {
    return cvw as LeadgenComponentConditional;
  }
  const when = (cvw as { when?: unknown }).when;
  const op = (cvw as { op?: unknown }).op;
  if (typeof when !== "string" || when === "" || typeof op !== "string") return undefined;
  return cvw as LeadgenComponentConditional;
}

// v2.5 09 §9.5 / 03 §3.4: parse a section row's `design_overrides_json` into
// the LeadgenSectionRenderCtx.design_overrides shape. Dedicated try/catch → a
// corrupt/non-object blob yields null (never throws; D1 JSON-parse rule), and
// only the three §9.5 keys are projected (each defensively typed — the preset
// consumers read entries defensively too). Exported: serve.ts + both admin
// preview/persist call sites (03 §3.4) build their sectionCtx through THIS one
// parser, so the layer-4 input can never drift between preview and runtime.
export function parseSectionDesignOverrides(
  raw: string | null | undefined,
): LeadgenSectionDesignOverrides | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  const out: LeadgenSectionDesignOverrides = {};
  const palette = rec["palette"];
  if (typeof palette === "object" && palette !== null && !Array.isArray(palette)) {
    const roles: Record<string, string> = {};
    for (const [role, value] of Object.entries(palette as Record<string, unknown>)) {
      if (typeof value === "string" && value !== "") roles[role] = value;
    }
    if (Object.keys(roles).length > 0) out.palette = roles;
  }
  if (typeof rec["columnsDefault"] === "number" && Number.isFinite(rec["columnsDefault"])) {
    out.columnsDefault = rec["columnsDefault"];
  }
  if (rec["verticalAlign"] === "center") out.verticalAlign = "center";
  if (typeof rec["gapDefault"] === "string" && rec["gapDefault"] !== "") {
    out.gapDefault = rec["gapDefault"];
  }
  return Object.keys(out).length > 0 ? out : null;
}

// Client-safe validation rules for a component: `required`, the enum domain,
// and any bounded numeric/length/pattern props authored on the node. These are
// UI-validation hints only (no server/provider data).
// E1-C2 (register §E.2): the FreeText "Pattern preset" (letters/digits) is
// stored as props.pattern_preset with NO props.pattern (the studio only writes
// props.pattern for the `custom` preset — ui-section-studio.ts:5435-5446), so
// letters/digits enforced NOTHING at the answer layer. Translate them here to
// the SAME anchored regexes the server's §6.5 free-text preset leg uses
// (leadgen/payload.ts FREE_TEXT_PRESET_RES: letters=^[A-Za-z ]+$, digits=
// ^[0-9]+$) so the client validateValue pattern rule enforces the preset's
// promise. `custom` keeps its authored props.pattern (copied below); `none`/
// absent contributes nothing.
const LETTERS_HYPHEN_APOSTROPHE = "letters_hyphen_apostrophe";
const PATTERN_PRESET_REGEX: Readonly<Record<string, string>> = {
  letters: "^[A-Za-z ]+$",
  [LETTERS_HYPHEN_APOSTROPHE]: FREE_TEXT_PRESET_RES[LETTERS_HYPHEN_APOSTROPHE].source,
  digits: "^[0-9]+$",
};

// Round-4 A-6b / Part D: compile a phone field's props.phone_format preset into
// the client phone contract {regex, normalize, message} the runtime checker
// (validation.ts) consumes — strip per `normalize`, test `regex`, emit
// `message`. Built-in presets:
//   nanp       — US/Canada NANP: optional leading country-1, area + exchange
//                first digit 2-9, 10 significant digits (digits-normalized).
//                Byte-equivalent to the runtime normalizeUsPhone default
//                (proven in leadgen-p2b-phone.test.ts), so explicit 'nanp'
//                validates identically to legacy no-prop content.
//   e164_intl  — E.164: '+' then 8-15 digits (keep '+' and digits).
//   il         — Israeli national: 0 + 8-9 digits (incl. 05X mobiles), digits.
// A {custom:{regex, mask?, message?}} rule passes its own regex verbatim, tested
// on the raw value ('none'); its message wins (a plain default otherwise). The
// `mask` is a P2c studio-picker display hint — never a validation input.
interface CompiledPhoneContract {
  regex: string;
  normalize: "digits" | "e164" | "none";
  message: string;
  // Rework M8 (§6.9): a MASK contract also carries the display scaffold + the
  // exact digit count. The runtime CHECKER (validation.ts) consumes only
  // {regex, normalize, message} unchanged (byte-identical to P1); these two are
  // additive — the S2.3 fill UX reads `scaffold`, and the studio's
  // formatPhone-incoherence warning (sections-handlers.ts) reads `digit_count`
  // to fire only when a mask pairs with formatPhone AND digit_count ≠ 10.
  scaffold?: string;
  digit_count?: number;
}
// Rework A-7 (strings.md) — the DEFAULT phone-incomplete message a mask
// contract emits when the author sets none (§6.9 "Continue gates on
// completeness … with the author's message (default: Appendix A-7)").
const PHONE_INCOMPLETE_DEFAULT = "Enter a complete phone number.";
const PHONE_PRESET_CONTRACTS: Readonly<Record<string, CompiledPhoneContract>> = {
  nanp: { regex: "^1?[2-9]\\d{2}[2-9]\\d{2}\\d{4}$", normalize: "digits", message: "Enter a valid US phone number." },
  e164_intl: { regex: "^\\+\\d{8,15}$", normalize: "e164", message: "Enter your phone number with the country code, like +972…" },
  il: { regex: "^0\\d{8,9}$", normalize: "digits", message: "Enter a valid Israeli phone number." },
};

// Resolve a node's props.phone_format to a compiled contract, or undefined —
// undefined means "emit NO cv.phone" so a legacy phone field (no phone_format)
// keeps a BYTE-IDENTICAL DTO and the runtime falls to its NANP default (the
// back-compat gate). Only a phone-typed node with the prop present compiles one.
// A string that is not a known preset returns undefined (content-schema rejected
// it at save; a stale/corrupt config just falls to the NANP default, never
// throws). A custom rule needs a non-empty string regex.
function buildPhoneContract(node: LeadgenComponentNode): CompiledPhoneContract | undefined {
  const props = node.props ?? {};
  if (!isPhoneTypedComponent(node.type, props)) return undefined;
  const pf = props["phone_format"];
  if (pf === undefined) return undefined;
  if (typeof pf === "string") return PHONE_PRESET_CONTRACTS[pf];
  if (pf !== null && typeof pf === "object") {
    // Rework M8 (§6.9): compile the authored digit-group MASK — strip to
    // digits, then test ^\d{digit_count}$ (the recorded answer is the raw digit
    // string). Uses the SAME grammar parser the save gate does (one grammar,
    // never two). A stale/corrupt mask parses to null → NO contract (the
    // runtime falls to its NANP default, never throws). Default incomplete
    // message = A-7 (author may override via mask.message).
    const mask = (pf as { mask?: unknown }).mask;
    if (mask !== null && typeof mask === "object") {
      const parsed = parsePhoneMaskPattern((mask as { pattern?: unknown }).pattern);
      if (parsed === null) return undefined;
      const message = (mask as { message?: unknown }).message;
      return {
        regex: `^\\d{${parsed.digit_count}}$`,
        normalize: "digits",
        message: typeof message === "string" && message !== "" ? message : PHONE_INCOMPLETE_DEFAULT,
        scaffold: parsed.scaffold,
        digit_count: parsed.digit_count,
      };
    }
    // Legacy custom raw-regex path — TOLERATED on read (contract M8 removes it
    // from the editor only; the schema keeps validating stored/authored custom
    // content). New authoring uses the mask above.
    const custom = (pf as { custom?: unknown }).custom;
    if (custom !== null && typeof custom === "object") {
      const regex = (custom as { regex?: unknown }).regex;
      const message = (custom as { message?: unknown }).message;
      if (typeof regex === "string" && regex !== "") {
        return {
          regex,
          normalize: "none",
          message: typeof message === "string" && message !== "" ? message : "Enter a valid phone number.",
        };
      }
    }
  }
  return undefined;
}

// K5b-22 selects the same contracts as props.phone_format. A custom choice
// refers to the part's own mask (or a saved legacy rule). The seven-digit
// choice uses the Studio's existing "3-4" mask chip (ui-section-studio.ts:2552).
function compilePhoneCountries(node: LeadgenComponentNode, { country }: PhoneCountrySettings) {
  const offers = [];
  for (const offer of country.countries_offered) {
    let format: unknown = offer.pattern;
    if (format === "custom") format = node.props?.phone_format;
    if (format === "seven_digits") format = { mask: { pattern: "3-4" } };
    const contract = buildPhoneContract({ ...node, props: { phone_format: format } });
    if (!contract) return undefined;
    offers.push({ ...offer, contract });
  }
  return { country: { ...country, countries_offered: offers } };
}

function buildClientValidation(
  node: LeadgenComponentNode,
  todayIso: string,
): Record<string, unknown> | undefined {
  const cv: Record<string, unknown> = {};
  if (node.required === true) cv["required"] = true;
  if (Array.isArray(node.valid_values) && node.valid_values.length > 0) {
    cv["valid_values"] = node.valid_values;
  }
  const props = node.props ?? {};
  for (const key of ["min", "max", "step", "minLength", "maxLength", "pattern"] as const) {
    const v = props[key];
    if (v !== undefined && v !== null) cv[key] = v;
  }
  // PC-5/PC-A5 (P4b): a DateQuestion's min/max are date BOUNDS (ISO or dynamic
  // token). Resolve them to concrete ISO HERE, at config build, relative to
  // `todayIso` — so the runtime's validateValue date branch is a pure lexical
  // ISO compare with NO token grammar in the bundle, and the native <input
  // type=date> min/max (presets, literal-ISO case) agree with the client gate.
  // An unresolvable bound is dropped (content-schema's isDateBound already
  // rejected garbage at authoring time).
  if (node.type === "DateQuestion") {
    for (const key of ["min", "max"] as const) {
      const raw = props[key];
      if (raw === undefined || raw === null) continue;
      const resolved = resolveDateBound(raw, todayIso);
      if (resolved !== null) cv[key] = resolved;
      else delete cv[key];
    }
  }
  // E1-C2: a letters/digits pattern_preset with no authored regex becomes the
  // grounded preset regex (a custom preset already supplied props.pattern above
  // and is never overridden).
  if (cv["pattern"] === undefined) {
    const preset = props["pattern_preset"];
    if (typeof preset === "string") {
      const regex = PATTERN_PRESET_REGEX[preset];
      if (regex !== undefined) cv["pattern"] = regex;
    }
  }
  // E1-C1 (register §E.2): the authored error_text ("If it's wrong, say …")
  // rides client_validation so the runtime validateValue can use it as the
  // human message override for format/range/pattern/length failures (it hard-
  // coded generic copy before). Whitelisted non-empty string only.
  const errorText = props["error_text"];
  if (typeof errorText === "string" && errorText.trim() !== "") {
    cv["error_text"] = errorText;
  }
  // Round-4 A-6b: compile the phone-format preset into the client contract. Only
  // a phone-typed node WITH props.phone_format emits `cv.phone`; absent ⇒ no key
  // (byte-identical legacy DTO; the runtime uses its NANP default).
  const phoneContract = buildPhoneContract(node);
  if (phoneContract !== undefined) cv["phone"] = phoneContract;
  return Object.keys(cv).length > 0 ? cv : undefined;
}

// Project a capability node to its client-safe config. Only whitelisted,
// public authoring fields are copied; there is no server-only field on the node
// to strip, but the projection is explicit so a future node field is opt-in.
// EXPORTED (fix-contract v2.4 09 §9.1, Phase 4 Slice D2): the Studio preview's
// runtime-hydrated events document builds its #lg-config section through THIS
// projection — one component-config producer, preview and live can never
// disagree on the client component shape.
// ISO date (YYYY-MM-DD) date tokens resolve against. Computed at projection
// time = the request-time day for the live/preview config build. Kept internal
// (NOT a toPublicComponent param) so every existing bare `.map(toPublicComponent)`
// call site stays valid — only DateQuestion token bounds read it; literal ISO
// bounds and all non-date fields are fully deterministic.
function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

// Rework §6.5: the authored "Other" choice VALUES a single-select choice node
// carries (props.other.choices[].value). Empty for any node without an Other
// list — so a node without `other` is byte-identical. Defensive over stored
// shapes (the save gate is content-schema.validateOtherEditor; this is a read).
function otherChoiceValues(node: LeadgenComponentNode): Array<string | number | boolean> {
  const other = node.props?.["other"];
  if (other === null || typeof other !== "object") return [];
  const choices = (other as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return [];
  const out: Array<string | number | boolean> = [];
  for (const c of choices) {
    if (c !== null && typeof c === "object") {
      const v = (c as { value?: unknown }).value;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out.push(v);
    }
  }
  return out;
}

// F09 — a mixed calculated choice's Offer list (value_calc.date_offer_ids) is
// admin wiring the visitor's browser never needs: it is dropped from the public
// config. Choices without one are passed through as the SAME array, so every
// existing config stays byte-identical.
function publicChoices<T>(choices: T): T {
  if (!Array.isArray(choices)) return choices;
  const hasOfferList = choices.some((c) => {
    const calc = (c as { value_calc?: unknown } | null)?.value_calc;
    return typeof calc === "object" && calc !== null && "date_offer_ids" in calc;
  });
  if (!hasOfferList) return choices;
  return choices.map((c) => {
    const calc = (c as { value_calc?: unknown } | null)?.value_calc;
    if (typeof calc !== "object" || calc === null || !("date_offer_ids" in calc)) return c;
    const { date_offer_ids: _omit, ...rest } = calc as Record<string, unknown>;
    void _omit;
    return { ...(c as Record<string, unknown>), value_calc: rest };
  }) as unknown as T;
}

type PublicDynamicPart = DynamicComponentNode & { dyn_id: string; dyn?: Record<string, unknown> };
type AnswerKeyClaims = ReadonlyMap<string, readonly LeadgenComponentNode[]>;

const storedPartIndexes = new WeakMap<DynamicComponentNode, number>();

export function dynPartId(node: DynamicComponentNode, index: number): string {
  for (const id of [node.id, node.question_id, node.question_key]) {
    if (typeof id === "string" && id.length > 0) return id;
  }
  return `p${index}`;
}

// Use the section's flat leaf order across layout containers and question
// grids. Plain sections never need the index, so build it on first use.
export function sectionDynPartId(nodes: readonly LeadgenComponentNode[]) {
  let indexes: Map<DynamicComponentNode, number> | undefined;
  return (node: DynamicComponentNode): string => {
    const storedIndex = storedPartIndexes.get(node);
    if (storedIndex !== undefined) return dynPartId(node, storedIndex);
    indexes ??= new Map(flattenComponents(nodes).map((leaf, index) => [leaf, index]));
    return dynPartId(node, indexes.get(node) ?? 0);
  };
}

type SectionPartId = ReturnType<typeof sectionDynPartId>;

export function toPublicComponent(node: LeadgenComponentNode, index?: number): PublicSectionComponent;
export function toPublicComponent(node: DynamicComponentNode, index?: number): PublicDynamicPart;
export function toPublicComponent(node: DynamicComponentNode, index = 0): PublicSectionComponent | PublicDynamicPart {
  return projectInSection(node, undefined, isQuestionGridType(node.type)
    ? sectionDynPartId([node as LeadgenComponentNode])
    : part => dynPartId(part, index));
}

// The same projection serves preview and live. Section context resolves Maps
// fill names on addresses, including nested questions, before props go public.
function projectInSection(node: LeadgenComponentNode, claims: AnswerKeyClaims | undefined, partId: SectionPartId, gridRequired?: boolean): PublicSectionComponent;
function projectInSection(node: DynamicComponentNode, claims: AnswerKeyClaims | undefined, partId: SectionPartId): PublicDynamicPart;
function projectInSection(
  storedNode: DynamicComponentNode,
  claims: AnswerKeyClaims | undefined,
  partId: SectionPartId,
  inheritedRequired = false,
): PublicSectionComponent | PublicDynamicPart {
  registerForPublicRead();
  const dynamicPart = dynComponents().find(def => def.type === storedNode.type);
  const node = dynamicPart ? withoutOutlineName(storedNode, { omitEmptyOptions: true }) : storedNode;
  const component: PublicSectionComponent | PublicDynamicPart = dynamicPart
    ? {
        type: node.type,
        ...(node.question_id === undefined ? {} : { question_id: node.question_id }),
        ...(node.question_key === undefined ? {} : { question_key: node.question_key }),
        ...dynamicPart.project(node),
        dyn_id: partId(storedNode),
        // S2-3.5b follow-up: a registered dynamic part's own look reaches the page's part sheet too (absent ⇒ unchanged).
        ...(storedNode.look !== undefined && { look: storedNode.look as Looks }),
      }
    : projectCatalogComponent(node as LeadgenComponentNode, claims, partId, inheritedRequired);
  // Name subfields need the dynamic engine's group check even when the preset
  // is the only setting. An empty public dyn selects that engine without a pack.
  const groupPattern = node.type === "NameFieldsGroup" && node.props?.pattern_preset === LETTERS_HYPHEN_APOSTROPHE;
  const gridRequired = node.type === "QuestionGrid" && !!node.props?.requiredWhen;
  if (!node.props || (!Object.hasOwn(node.props, "dyn") && !groupPattern && !gridRequired)) return component;

  // Even a part that projects its props verbatim must publish options only
  // through their group. Copy the props before removing the authored bag.
  if (component.props && Object.hasOwn(component.props, "dyn")) {
    component.props = { ...component.props };
    delete component.props.dyn;
  }
  const dyn = projectDynamicFields(node.props.dyn, (key, value) => {
    const group = dynOptionGroups().find(def => def.key === key);
    if (group && (group.forTypes === "*" || group.forTypes.includes(node.type))) {
      const projected = group.project(value, node);
      if (key === "phone_country" && node.type === "PhoneInputQuestion" && projected) {
        return compilePhoneCountries(node as LeadgenComponentNode, projected as PhoneCountrySettings);
      }
      return projected;
    }
  }) ?? (groupPattern || gridRequired ? {} : undefined);
  if (dyn === undefined) delete component.dyn;
  else component.dyn = dyn;
  // A text that is not the list's words stays out of the page (presets.ts iconListText).
  if (component.props && iconListTextUnused(node)) {
    component.props = { ...component.props };
    delete component.props.text;
  }
  return component;
}

function projectCatalogComponent(node: LeadgenComponentNode, claims: AnswerKeyClaims | undefined, partId: SectionPartId, inheritedRequired: boolean): PublicSectionComponent {
  let props = node.props ?? {};
  if (claims && node.type === "AddressAutocompleteQuestion") {
    props = resolvedFillsProps(node, foreignAnswerKeysIn(claims, node)) ?? props;
  }
  const component: PublicSectionComponent = {
    type: node.type,
    question_id: node.question_id,
    props,
  };
  if (node.question_key !== undefined) component.question_key = node.question_key;
  if (node.internal_field !== undefined) component.internal_field = node.internal_field;
  if (node.answer_type !== undefined) component.answer_type = node.answer_type;
  if (node.required !== undefined) component.required = node.required;
  if (node.valid_values !== undefined) component.valid_values = node.valid_values;
  if (node.choices !== undefined) component.choices = publicChoices(node.choices);
  // Rework §6.5: authored "Other" values share the node's ONE answer domain, so
  // they join valid_values — the runtime accepts an "other" selection exactly
  // like a base choice (the renderer paints base + other). Only when
  // props.other.choices is authored; absent ⇒ byte-identical DTO.
  const otherValues = otherChoiceValues(node);
  if (otherValues.length > 0) {
    const base = component.valid_values ?? (Array.isArray(node.choices) ? node.choices.map((c) => c.value) : []);
    const merged: Array<string | number | boolean> = [...base];
    for (const v of otherValues) if (!merged.includes(v)) merged.push(v);
    component.valid_values = merged;
  }
  if (node.conditional !== undefined) component.conditional = node.conditional;
  if (node.design_preset !== undefined) component.design_preset = node.design_preset;
  if (node.design_overrides !== undefined) component.design_overrides = node.design_overrides;
  if (node.look !== undefined) component.look = node.look;

  const today = isoToday();
  const clientValidation = buildClientValidation(node, today);
  if (clientValidation !== undefined) component.client_validation = clientValidation;

  // §12.6 node-authored default → { value, answer_source: "default_applied" }.
  //
  // R2 P1 FIX-FIRST (BLOCKER 2): read `props.defaultValue` FIRST, then the older
  // `props.default`. The studio now writes `defaultValue` for EVERY default kind
  // (ui-section-studio setGridQuestionDefault / collectDefaultControl), but two
  // kinds — dropdown and range — wrote ONLY `props.default` until this fix, and
  // every node stored before it still carries that key alone. Projecting only
  // `defaultValue` meant such a node shipped `default_answer: null`, the runtime
  // never seeded it (applySectionDefaults), and a REQUIRED dropdown the operator
  // had given a default blocked Continue on an untouched screen — the owner's
  // "if we set a 'default' and the user didn't change it - this is his answer and
  // the 'required' rule is met" read as its exact opposite. Same precedence as
  // presets.ts dropdownDefaultValue and answers.ts authoredDefault: one meaning
  // of "the authored default" across render, config and normalization.
  const defaultValue = node.props?.["defaultValue"] ?? node.props?.["default"] ??
    (node.type === "DateQuestion" ? defaultDate(props, today) : undefined);
  // Keep the authored start for rendering, but don't seed an optional answer
  // that validateValue would reject on Continue. Grid rules are applied later.
  let offStep = false;
  if (node.type === "NumberRangeQuestion" && !node.required && !props.requiredWhen && !inheritedRequired &&
      (props.slider_type === undefined || props.slider_type === "single")) {
    const numeric = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN;
    const start = numeric(defaultValue), min = numeric(props.min), step = numeric(props.step);
    if (Number.isFinite(start) && Number.isFinite(step) && step > 0) {
      const ratio = (start - (Number.isFinite(min) ? min : 0)) / step;
      offStep = Math.abs(ratio - Math.round(ratio)) > 1e-9;
    }
  }
  if (defaultValue !== undefined && !offStep) {
    component.default_answer = { value: defaultValue, answer_source: "default_applied" };
  }

  // R2 P1 §① — a QuestionGrid projects its child questions THROUGH THIS SAME
  // projection (one component-config producer, no second shape): every child
  // keeps its own field / default / required / conditional / choices /
  // client_validation. Only a question grid carries `children` here.
  if (isQuestionGridType(node.type) && Array.isArray(node.children)) {
    component.children = node.children.map(child => projectInSection(child, claims, partId, inheritedRequired || !!props.requiredWhen));
  }

  // F18 Vehicle database: a "Vehicle database" question's choices come from
  // the vehicle list (presets.ts renderVehicleQuestion; Year / Model are filled
  // in the browser), so the typed data it still stores (kept so switching back
  // in the Studio restores it) — the typed choices, the typed "Other" list,
  // the allowed-values list built from them and the typed default (hidden by
  // owner decision Q7) — is left out of the public config: the browser check
  // would otherwise refuse every make_id. The runtime sets the allowed list
  // itself as it fills the choices (runtime/vehicle.ts). Typed-choice nodes
  // never enter this branch (byte-identical).
  if (readVehicleSource(node.type, node.props) !== null) {
    const { other: _other, defaultValue: _dv, default: _d, ...props } = component.props;
    void _other;
    void _dv;
    void _d;
    component.props = props;
    delete component.choices;
    delete component.valid_values;
    delete component.default_answer;
    const cv = component.client_validation;
    if (cv !== undefined) {
      delete cv["valid_values"];
      if (Object.keys(cv).length === 0) delete component.client_validation;
    }
  }
  return component;
}

// Rework §10 / M6: the MultiQuestionGrid 1→N row expansion is REMOVED (the grid
// type is retired; migration M6 rewrites stored grids to independent components,
// which project 1:1). This is now a 1:1 projection seam kept as a named function
// because many call sites flatMap over it (sections/quotes/runtime-routes/resolver
// + the /lg/config builder); every node projects through toPublicComponent, so
// the projected component list is byte-identical to the migrated content.
export function expandPublicComponents(node: LeadgenComponentNode, index = 0): PublicSectionComponent[] {
  return [toPublicComponent(node, index)];
}

// R2 P8-5 X1 — the compiled config carries the RESOLVED props.maps.fills.
//
// presets.ts m9AddressRenderedFieldName DECLINES a props.maps.fills rename that
// would land an Address's box on a key another node in the same section already
// answers: that box keeps its own `{base}_{kind}`. toPublicComponent passes
// `node.props` verbatim, so the compiled client config kept the AUTHORED target
// — and runtime/validation.ts addressFieldKey, the only reader of
// props.maps.fills inside the compiled config, then keyed the address's
// per-subfield checks to the SIBLING'S answer.
//
// MEASURED before this resolution (scripts/p8/probe-p85w1-zipkey.mts — one
// Address `l1_addr` with props.maps.fills={"zip":"pcx"}, plus a sibling
// FreeTextQuestion whose internal_field IS "pcx"; re-run 2026-08-05):
//   1. RENDERED input keys: ["l1_addr_street","l1_addr_zip","pcx"]
//   2. COMPILED props.maps: {"fills":{"zip":"pcx"}}
//   3. validateSection(compiled, {l1_addr_zip:"94043", pcx:"not-a-zip"})
//        → [{"code":"zip_format",…,"internal_field":"pcx"}]
// A visitor who typed a VALID ZIP into the real ZIP box was blocked on the
// sibling's free text, and `l1_addr_zip` was checked in neither direction.
//
// REWRITTEN, never dropped: props.maps.fills is ALSO the Places fill mapping
// (renderAddressFieldSet feeds the same object into the wire `data-lg-maps`
// runtime/maps.ts parses), so rewriting keeps one source of truth for every
// consumer where dropping would silently disable autofill. A fills entry for a
// slot this Address renders NO box for (the external-fill case, where the fill
// lands in a SIBLING'S own input) is left exactly as authored.
//
// Neither half of the rule is re-implemented here — both are read out of the
// renderer's own exported resolution, `leadgenAddressAnswerFields`:
//   · WHEN a rename is declined — `foreign.has(target)` is verbatim
//     m9AddressRenderedFieldName's own predicate, over the SAME claims map
//     (collectAnswerKeyClaims) renderSectionComponents builds for the render;
//   · WHICH key replaces it — `{base}_{kind}`, where `base` is asked of the
//     seam (a lone `full_address` spec resolves to exactly the bare base) rather
//     than re-deriving the internal_field ?? question_id ?? "address" ladder a
//     fourth time; and the rewrite only applies when that key is one the markup
//     ACTUALLY carries, which is what makes the external-fill case a no-op.
const NO_FOREIGN_ANSWER_KEYS: ReadonlySet<string> = new Set<string>();
const BASE_PROBE_FIELDS: ReadonlyArray<{ field: string }> = [{ field: "full_address" }];

function resolvedFillsProps(
  node: LeadgenComponentNode,
  foreign: ReadonlySet<string>,
): Record<string, unknown> | undefined {
  if (node === null || typeof node !== "object") return undefined;
  if (node.type !== "AddressAutocompleteQuestion") return undefined;
  const props = node.props;
  if (props === null || typeof props !== "object") return undefined;
  const maps = props["maps"];
  if (maps === null || typeof maps !== "object" || Array.isArray(maps)) return undefined;
  const mapsObj = maps as Record<string, unknown>;
  const fills = mapsObj["fills"];
  if (fills === null || typeof fills !== "object" || Array.isArray(fills)) return undefined;
  const fillsObj = fills as Record<string, unknown>;

  // The keys the MARKUP carries for this Address, and its namespacing base —
  // both from the renderer's own resolution (see the comment above).
  const rendered = leadgenAddressAnswerFields(node, foreign);
  const base = leadgenAddressAnswerFields(
    { ...node, props: { ...props, fields: BASE_PROBE_FIELDS } },
    NO_FOREIGN_ANSWER_KEYS,
  )[0];
  if (base === undefined || base === "") return undefined;

  const nextFills: Record<string, unknown> = {};
  let changed = false;
  for (const [kind, target] of Object.entries(fillsObj)) {
    const named = typeof target === "string" ? target.trim() : "";
    const own = `${base}_${kind}`;
    if (named !== "" && named !== own && foreign.has(named) && rendered.includes(own)) {
      nextFills[kind] = own;
      changed = true;
    } else {
      nextFills[kind] = target;
    }
  }
  if (!changed) return undefined;
  return { ...props, maps: { ...mapsObj, fills: nextFills } };
}

/** The parts of one screen as the page's config lists them. `values`: the quote has Values. */
export function pageSectionComponents(nodes: readonly LeadgenComponentNode[], values: boolean): PublicSectionComponent[] {
  const components = projectSectionComponents(nodes, true);
  // A library section can keep its picked calculation when used in a quote
  // without Values. Omit just that option before selecting the engine and packs.
  if (!values) {
    for (const component of components) {
      for (const part of component.children ?? [component]) {
        if (!part.dyn?.live_line) continue;
        delete part.dyn.live_line;
        if (!Object.keys(part.dyn).length) delete part.dyn;
      }
    }
  }
  return components;
}

// R2 P1 §① — THE section-content projection for /lg/config. It replaces the
// bare `flattenComponents(...).flatMap(expandPublicComponents)` because the two
// container families project DIFFERENTLY:
//
//   · a §8.5 LAYOUT container (Stack/GridContainer/Columns/CardPanel/
//     BackgroundPanel) is flattened away unless an option on that layout
//     projects public settings. Its children always project in render order.
//   · a QUESTION GRID is a real component the visitor sees as one group →
//     projected as ONE component whose `children` are its N question configs.
//     Flattening it away would destroy the grouping the render needs (the
//     design pin: stacked labeled questions under ONE Continue) and would lose
//     the "these questions belong together" fact the runtime needs to keep the
//     group's continue gate coherent.
//
// Depth-capped like every other tree walk (the validator is the gate; this walk
// just refuses to blow the stack on corrupt/over-deep stored data).
export function projectSectionComponents(
  components: readonly LeadgenComponentNode[],
  // F1: also publish a layout that carries a Rules-tab show-when (either saved
  // shape), so the engine hides and shows it. The dynamic visitor config
  // and interactive Play both opt in. Static previews evaluate rules on the server.
  containerRules = false,
): PublicSectionComponent[] {
  const out: PublicSectionComponent[] = [];
  // P8-5 X1: the WHOLE section's answer-key claims, computed once — the SAME
  // map presets.ts builds for the render (collectAnswerKeyClaims over the same
  // node objects), so config and markup resolve every fills rename identically.
  // expandPublicComponents is a 1:1 projection (§10/M6), so projectInSection is
  // that same single projection plus the section context.
  const claims = collectAnswerKeyClaims(components);
  const partId = sectionDynPartId(components);
  // T10 / N1: the rules of the ruled layouts a part sits inside (outermost first).
  const push = (component: PublicSectionComponent, inherited: readonly LeadgenComponentConditional[]): void => {
    if (inherited.length > 0) containerRulesOf.set(component, inherited);
    out.push(component);
  };
  const walk = (nodes: readonly LeadgenComponentNode[], depth: number, inherited: readonly LeadgenComponentConditional[]): void => {
    for (const node of nodes) {
      const type =
        typeof node === "object" && node !== null ? (node as { type?: unknown }).type : undefined;
      if (isQuestionGridType(type)) {
        push(projectInSection(node, claims, partId), inherited);
        continue;
      }
      if (isLayoutContainerType(type)) {
        if (depth >= LEADGEN_MAX_CONTAINER_DEPTH + 1) continue; // corrupt over-deep data
        // A layout normally flattens away. A public option on the layout
        // itself needs its component id as well as the usual flat children.
        const ruled = containerRules && node.conditional !== undefined;
        let inner = inherited;
        // So does a movement saved as its look: the player finds the layout by this entry.
        const moves = hasPartMotion(node.look as Looks | undefined);
        if (node.props?.dyn !== undefined || ruled || moves) {
          const layout = projectInSection(node, claims, partId);
          if (ruled && layout.conditional) layout.conditional = numericBounds(layout.conditional);
          if (moves && layout.dyn === undefined && !(ruled && layout.conditional)) layout.moves_only = true;
          if (layout.dyn !== undefined || moves || (ruled && layout.conditional !== undefined)) push(layout, inherited);
          if (ruled && layout.conditional !== undefined) inner = [...inherited, layout.conditional];
        }
        const children = (node as { children?: unknown }).children;
        if (Array.isArray(children)) walk(children as LeadgenComponentNode[], depth + 1, inner);
        continue;
      }
      push(projectInSection(node, claims, partId), inherited);
    }
  };
  walk(components, 1, []);
  return out;
}

// T10 / N1: a part inside a ruled layout is hidden with it. The engine hides the
// layout's box, but it checks each published part on its own rule (required
// answers, screen skipping), so a required question inside a hidden box kept
// the visitor on the screen. buildPublicConfig ANDs these rules into the part
// on a dynamic quote only (a plain quote drops layout rules, R9).
const containerRulesOf = new WeakMap<PublicSectionComponent, readonly LeadgenComponentConditional[]>();

// The chunk ceiling for IN(?) lists — D1's 100-binding-per-statement limit,
// batched at 80 per the d1-database-safety rule.
const IN_CHUNK = 80;

// R6 (fix-contract v2.4 03 §3.8 / 05 §5.4): the per-section answer-mapping
// version markers, read from leadgen_section_answer_maps AT RESOLVE TIME by
// the /lg route handlers (serve.ts) and fed into the pure builder.
//
// Version semantics — ONE definition system-wide: a section's
// answer_mapping_version := String(COALESCE(MAX(leadgen_section_answer_maps
// .id), 0)). The table carries no dedicated version column; its rows are
// replace-set re-inserted on every mapping save, so MAX(id) is a
// strictly-monotonic per-section version that bumps on any remap. This is
// BYTE-COMPATIBLE with attempt.ts computeAttemptBindingExtras (05 §5.3): the
// signed token's `answer_mapping_hash` is SHA-256 over EXACTLY these ordered
// strings, so sha256Hex(JSON.stringify(config.sections.map(s =>
// s.answer_mapping_version))) === the minted token's answer_mapping_hash —
// config and token can never disagree on the mapping generation. A section
// with no rows reports "0" (a real, hash-bound value — not a fake).
// Read-only; every query is .bind()-parameterized; section-id lists chunk at
// 80 bindings (the D1 100-binding rule).
export async function loadAnswerMapVersions(
  db: D1Database,
  sections: readonly ResolvedFunnelSection[],
): Promise<Record<string, string>> {
  const versions: Record<string, string> = {};
  if (sections.length === 0) return versions;
  const publicIdBySectionId = new Map<number, string>();
  for (const rs of sections) {
    publicIdBySectionId.set(rs.section.id, rs.section.public_id);
    versions[rs.section.public_id] = "0"; // unmapped default — hash-symmetric
  }
  const ids = [...publicIdBySectionId.keys()];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    const placeholders = chunk.map(() => "?").join(",");
    const result = await db
      .prepare(
        `SELECT section_id, COALESCE(MAX(id), 0) AS v
         FROM leadgen_section_answer_maps
         WHERE section_id IN (${placeholders})
         GROUP BY section_id`,
      )
      .bind(...chunk)
      .all<{ section_id: number; v: number }>();
    for (const row of result.results ?? []) {
      const publicId = publicIdBySectionId.get(row.section_id);
      if (publicId !== undefined && typeof row.v === "number" && Number.isFinite(row.v)) {
        versions[publicId] = String(row.v);
      }
    }
  }
  return versions;
}

// Older Studio records kept numeric comparison bounds as strings even on number rules.
// Work on the public copy only. Equality and membership still use the original answer type.
function numericBounds(rule: LeadgenComponentConditional): LeadgenComponentConditional {
  if (!rule || typeof rule !== "object") return rule;
  if ("conditions" in rule && Array.isArray(rule.conditions)) {
    const group = { ...rule, conditions: rule.conditions.map(numericBounds) };
    return group;
  }
  if (/^(gt|lt|gte|lte)$/.test(rule.op) && typeof rule.value === "string" && rule.value.trim() && Number.isFinite(Number(rule.value))) {
    return { ...rule, value: Number(rule.value) };
  }
  return rule;
}

function projectRuleBounds(component: PublicSectionComponent): void {
  if (component.conditional) component.conditional = numericBounds(component.conditional);
  const required = component.props?.requiredWhen;
  if (required && typeof required === "object") {
    const rule = numericBounds(required as LeadgenComponentConditional);
    component.props = { ...component.props, requiredWhen: rule };
    // The engine validates the visible fields after flattening a question grid.
    // Either the group or a child can independently require that answer.
    if (component.type === "QuestionGrid" && component.children) {
      component.children = component.children.map(child => {
        const own = child.props?.requiredWhen;
        const requiredWhen = own ? { match: "any", conditions: [own, rule] } : rule;
        return { ...child, props: { ...child.props, requiredWhen } };
      });
    }
  }
  component.children?.forEach(projectRuleBounds);
}

// T10 Flow > Screens > "Show this screen only when": the screen's rule joins the
// rule of every part the screen publishes (AND), grid children included. The
// engine skips a screen whose published parts are all hidden and returns to it
// when one shows again (runtime/dependencies.ts isSectionVisible), so the rule
// skips the screen forward, on Back and in progress with no engine change. A
// quote without a screen rule keeps its config byte for byte.
type ScreenRule = NonNullable<L12Screen["show_when"]>;

function withRule(component: PublicSectionComponent, rule: unknown): PublicSectionComponent {
  const own = component.conditional;
  const conditional = (own === undefined ? rule : { match: "all", conditions: [own, rule] }) as LeadgenComponentConditional;
  const ruled: PublicSectionComponent = { ...component, conditional };
  if (component.children) ruled.children = component.children.map(child => withRule(child, rule));
  return ruled;
}

export function applyContainerRules(sections: PublicSectionConfig[]): void {
  for (const section of sections) {
    if (!section.components.some(component => containerRulesOf.has(component))) continue;
    section.components = section.components.map(component => {
      const rules = containerRulesOf.get(component);
      if (rules === undefined) return component;
      return withRule(component, rules.length === 1 ? rules[0] : { match: "all", conditions: rules });
    });
  }
}

function applyScreenRules(sections: PublicSectionConfig[], dyn: LeadgenPublicConfig["dyn"]): void {
  const flow = (dyn?.quote as { flow?: { screens?: readonly L12Screen[] } } | undefined)?.flow;
  const rules = new Map<string, ScreenRule>();
  for (const screen of flow?.screens ?? []) {
    if (screen.show_when !== undefined) rules.set(screen.section, screen.show_when);
  }
  if (rules.size === 0) return;
  for (const section of sections) {
    const rule = rules.get(section.section_public_id);
    if (rule !== undefined) section.components = section.components.map(component => withRule(component, rule));
  }
}

// Play and the live engine both decide visibility after an answer changes.
export function applyDynamicSectionRules(sections: PublicSectionConfig[], dyn?: LeadgenPublicConfig["dyn"]): void {
  applyContainerRules(sections);
  applyScreenRules(sections, dyn);
  for (const section of sections) {
    if (section.continue_visible_when) section.continue_visible_when = numericBounds(section.continue_visible_when);
    section.components.forEach(projectRuleBounds);
  }
}

type SectionMarkup = readonly (readonly LeadgenComponentNode[] | undefined)[];

// Build the public `/lg/config` DTO from a resolved funnel + its resolved
// visual design. `design` is the output of getFunnelDesign(variant.funnel_
// design_id) — OR, on the v2.5 frame path (09 §9.2), the EFFECTIVE design
// from resolveTokens(base, theme, overrides).design, so the baked
// `design_tokens` are the ones the composed shell renders with (the legacy
// path keeps passing the registry design: identity requirement, pin-proven).
// `answerMapVersions` (keyed by section public_id) is the output of
// loadAnswerMapVersions — both passed in so the builder stays pure. The
// optional third arg keeps the admin quote-preview call site (2-arg) valid:
// preview has no activation context and honestly reports "".
export function buildPublicConfig(
  resolved: ResolvedActivatedFunnel,
  design: FunnelDesign | EffectiveFunnelDesign,
  answerMapVersions?: Readonly<Record<string, string>>,
  // F18: the live snapshot the page's vehicle questions were rendered with
  // (VehicleRenderData.snapshot) — null/absent ⇒ no `vehicle` key at all.
  vehicleSnapshot?: string | null,
  page?: Pick<EngineInput, "themeDyn" | "framePacks"> & { headerEnabled: boolean },
  marker = readEngineMarker(resolved.funnel.theme_json),
  // The page can supply nodes lazily so it decides the engine on this same stored projection.
  // Section order includes popups. An undefined entry keeps the stored section.
  markup?: SectionMarkup | ((stored: LeadgenPublicConfig) => SectionMarkup | undefined),
): LeadgenPublicConfig {
  registerForPublicRead();
  // G4: brand the two ids through prefix-validating constructors — a variant id
  // can never be placed in the funnel_id slot, and vice versa.
  const funnel_id = toFunnelId(resolved.funnel.public_id);
  const funnel_variant_id = toFunnelVariantId(resolved.variant.public_id);
  const quote_id = toQuoteId(resolved.quote.public_id);

  const sectionRows = [...resolved.sections, ...(resolved.popups ?? [])];
  const projectSection = (rs: ResolvedFunnelSection, index: number, nodes?: readonly LeadgenComponentNode[]): PublicSectionConfig => {
    // §8.5: flatten-then-project. For flat legacy content the walk is the
    // identity, so the projected shape is byte-identical to pre-§8.5; for
    // nested content the config lists every LEAF (questions/chrome/affordances
    // in depth-first render order) and no LAYOUT container node.
    // expandPublicComponents is a 1:1 projection (§10/M6 retired the grid's
    // per-row expansion). R2 P1 §①: a QuestionGrid is the ONE container that
    // survives as a component — projected once, with its child questions
    // (projectSectionComponents).
    const components = pageSectionComponents(nodes ?? parseSectionComponents(rs.section.content_json), !!resolved.dyn?.quote?.variables);
    const config: PublicSectionConfig = {
      section_public_id: rs.section.public_id,
      section_index: index,
      headline: rs.section.headline_text,
      continue_mode: rs.section.continue_mode,
      address_validation_enabled: rs.section.address_validation_enabled === 1,
      section_mapping_version: rs.section.section_mapping_version,
      // R6: the resolve-time marker when supplied; "" (no rows / no lookup)
      // stays an honest empty — never a faked version.
      answer_mapping_version: answerMapVersions?.[rs.section.public_id] ?? "",
      components,
    };
    if (rs.section.subheadline_text !== null && rs.section.subheadline_text !== undefined) {
      config.subheadline = rs.section.subheadline_text;
    }
    const continueVisibleWhen = parseSectionContinueVisibleWhen(rs.section.content_json);
    if (continueVisibleWhen !== undefined) {
      config.continue_visible_when = continueVisibleWhen;
    }
    if (rs.section.display_mode === "popup") config.display_mode = "popup";
    const timing = parseDynamicJson(rs.section.continue_timing_json);
    if (hasPublicDynamicValue(timing)) config.continue_timing = timing;
    const fields = projectDynamicFields(parseDynamicJson(rs.section.dyn_json), (key, value) =>
      dynSectionFields().find(field => field.key === key)?.project(value));
    if (fields !== undefined) config.dyn = fields;
    return config;
  };
  const sections = sectionRows.map((row, i) => projectSection(row, i));

  const config: LeadgenPublicConfig = {
    quote_id,
    funnel_id,
    funnel_variant_id,
    funnel_name: resolved.funnel.funnel_name,
    content_version: resolved.variant.content_version,
    funnel_design_id: resolved.variant.funnel_design_id,
    design_tokens: design as unknown as Record<string, unknown>,
    section_order_hash: computeSectionOrderHash(resolved),
    ga4_measurement_id: resolved.ga4_measurement_id,
    // §16.3 A/B dims from the resolver's assignment (ab_hash when a test runs,
    // single_control otherwise). The session bucket is intentionally omitted
    // (per-session; see the LeadgenPublicConfig field comment).
    funnel_ab_test_id: resolved.assignment.funnel_ab_test_id,
    funnel_ab_test_revision: resolved.assignment.funnel_ab_test_revision,
    variant_label: resolved.assignment.variant_label,
    traffic_allocation_bp: resolved.assignment.traffic_allocation_bp,
    assignment_reason: resolved.assignment.assignment_reason,
    sections,
  };
  if (typeof vehicleSnapshot === "string" && vehicleSnapshot !== "") {
    config.vehicle = { snapshot: vehicleSnapshot, base: VEHICLE_API_BASE };
  }
  // A header is only available on an already dynamic page. Even an empty dyn
  // object selects that engine, so leave no empty parent behind on a classic page.
  let dyn = resolved.dyn;
  if (dyn?.quote?.header !== undefined) {
    const { header: _header, ...quote } = dyn.quote;
    dyn = { ...dyn, quote };
    if (!Object.keys(quote).length) delete dyn.quote;
  }
  if (dyn && Object.keys(dyn).length > 0) config.dyn = dyn;
  if (resolved.funnel.show_prior_answers === 1) config.dyn = { ...config.dyn, prior_answers: true }; // #14: only when the funnel's setting is on
  // A look save can clear the last dynamic option while the stored marker keeps the layout rules active.
  // Frame progress alone still leaves this projection unchanged.
  const dynamic = decideEngine({ config, marker }) === "dyn";
  if (dynamic) projectScreenReportNames(config, sectionRows);
  // A partner's pixel keeps the link parameters that fill no personal answer in the page address (l11/client/page-address.ts).
  const flow = config.dyn?.quote?.flow as { prefill?: { param: string }[] } | undefined;
  if (dynamic && flow?.prefill?.length && config.dyn?.quote?.connectors) {
    const personal = personalLinkParameters(config, resolved);
    const prefill = flow.prefill.map(row => personal.includes(row.param.toLowerCase()) ? row : { ...row, personal: false });
    config.dyn = { ...config.dyn, quote: { ...config.dyn.quote, flow: { ...flow, prefill } } };
  }
  const themeDynamic = dynamic || decideEngine({ config, themeDyn: page?.themeDyn, marker }) === "dyn";
  const applyRules = (target: PublicSectionConfig[]) => {
    if (themeDynamic) {
      applyDynamicSectionRules(target, config.dyn);
    } else {
      for (const section of target) {
        section.components = section.components.filter(c => {
          if (!isLayoutContainerType(c.type) || c.dyn !== undefined) return true;
          // The page may still be on the newer engine by its progress style: a layout keeps its movement then, not its rule.
          if (!hasPartMotion(c.look) || decideEngine({ config, themeDyn: page?.themeDyn, framePacks: page?.framePacks, marker }) !== "dyn") return false;
          delete c.conditional;
          c.moves_only = true;
          return true;
        });
      }
      applyScreenRules(target, config.dyn);
    }
  };
  applyRules(sections);
  const row = page?.headerEnabled === false ? undefined : resolved.header?.[0];
  const area = row && projectHeaderArea(resolved.dyn?.quote?.header);
  if (row && area && area.section === row.section.public_id &&
      (dynamic || decideEngine({ config, themeDyn: page?.themeDyn, framePacks: page?.framePacks, marker }) === "dyn")) {
    const header = projectSection(row, row.position);
    applyDynamicSectionRules([header]);
    config.header = { ...area, components: header.components };
  }
  // A render copy can introduce component.dyn. Never replace a section seen by decideEngine
  // or apply inherited rules a second time to a section we are keeping.
  const nodes = typeof markup === "function" ? markup(config) : markup;
  let hydrated = config;
  if (nodes) {
    const changed: PublicSectionConfig[] = [];
    sectionRows.forEach((row, i) => {
      if (nodes[i]) changed.push(projectSection(row, i, nodes[i]));
    });
    if (changed.length) {
      applyRules(changed);
      hydrated = { ...config, sections: sections.slice() };
      for (const section of changed) hydrated.sections[section.section_index] = section;
    }
  }
  if (dynamic) projectPagePicks(hydrated.sections, resolved.pages, resolved.route_pages);
  return hydrated;
}
