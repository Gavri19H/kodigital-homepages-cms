// LeadGen §21 auction rule evaluation (contract 07 §21 + §21.4). Phase 9
// STAGE A — PURE, deterministic, no I/O.
//
// SEPARATE file from rules.ts: rules.ts is the Phase-4 Offer REGION-BLOCK
// evaluator (`leadgen_offer_region_rules`, geo pass/block lists). This module
// is the Phase-9 ANSWER/carrier rule system (`leadgen_auction_rules`, two
// levels — 07 §21) that P10's runtime consults at pipeline steps 5 (offer
// rules) and 10 (carrier rules).
//
// Both levels REUSE the single condition-op evaluator `conditionalMet`
// (payload.ts) — a §21.4 `groups[]` is OR-within-a-field / AND-across-fields
// over `conditionalMet`, so payload-build, dependency show/hide, and auction
// rules can never diverge on op semantics. `conditionsHash` reuses the
// synchronous `sha256Hex` (parse.ts) for the `conditions_hash` column.

import type {
  LeadgenAuctionExcludedOffer,
  LeadgenRuleAction,
  LeadgenRuleConditionGroup,
  LeadgenRuleConditions,
  LeadgenWaterfallTier,
} from "../admin/leadgen/db-types";
import { conditionalMet, type LeadgenPayloadConditional } from "./payload";
import { sha256Hex } from "../public/leadgen/auction/parse";
import { TRAFFIC_SHARE_ROUTING_FIELD } from "./rule-checkpoint";

const INCLUDE_ACTIONS: ReadonlySet<LeadgenRuleAction> = new Set(["include_only", "allow_list"]);
const EXCLUDE_ACTIONS: ReadonlySet<LeadgenRuleAction> = new Set(["exclude", "block_list"]);

function isEnabled(enabled: number | boolean | undefined): boolean {
  return enabled === undefined || enabled === 1 || enabled === true;
}

function isOverride(strictly: number | boolean | undefined): boolean {
  return strictly === 1 || strictly === true;
}

// ---------------------------------------------------------------------------
// §21.4 typed conditions — OR within a unit (an or_group, else a field), the
// units combined by the rule's match mode (AND by default)
// ---------------------------------------------------------------------------

// One §21.4 group entry → the `conditionalMet` conditional shape (field→when).
function toConditional(group: LeadgenRuleConditionGroup): LeadgenPayloadConditional {
  return {
    when: group.field,
    op: group.op,
    value: group.value,
    values: group.values,
    from: group.from,
    to: group.to,
  };
}

// OWNER 2026-10-01 (review: a multi-select answer never matched — the visitor's
// answer is a LIST, ["loans"], and "is Loans" compared the list to "loans").
// For a list answer a rule entry asks about its items: "is X" = the list holds
// X, "is not X" = it does not, "is one of" = any overlap, "is none of" = no
// overlap, numbers/ranges = any item; "is empty" = nothing picked. A scalar
// answer is evaluated exactly as before.
function entryMet(entry: LeadgenRuleConditionGroup, context: Readonly<Record<string, unknown>>): boolean {
  const actual = context[entry.field];
  // PM follow-up (review N5): a Time of day window that crosses midnight
  // ("between 22:00 and 2:00", stored 2200 → 200) means late OR early.
  if (entry.field === "time_et" && entry.op === "range" && typeof entry.from === "number" && typeof entry.to === "number" && entry.from > entry.to) {
    return typeof actual === "number" && (actual >= entry.from || actual <= entry.to);
  }
  if (!Array.isArray(actual)) return conditionalMet(toConditional(entry), context);
  const emptySugar = entry.value === "" && (entry.op === "eq" || entry.op === "neq");
  if (emptySugar) return entry.op === "eq" ? actual.length === 0 : actual.length > 0;
  const itemMet = (op: LeadgenRuleConditionGroup["op"], item: unknown): boolean =>
    conditionalMet(toConditional({ ...entry, field: "__item", op }), { __item: item });
  if (entry.op === "neq") return !actual.some((item) => itemMet("eq", item));
  if (entry.op === "not_in") return !actual.some((item) => itemMet("in", item));
  return actual.some((item) => itemMet(entry.op, item));
}

// OWNER 2026-10-22 ("the "or" operand isn't working when trying to use answers
// from more than 1 question … Business duration is "Haven't started yet" or
// Credit Score is "Unsure / Below 550" … the "or" changes automatically to
// "and""): an entry may carry an OPTIONAL `or_group` name. Entries sharing an
// or_group form ONE matching unit — any of them is enough — whatever their
// questions. An entry without the key (every rule saved before this) keeps
// the legacy unit: the entries on its own field. An or_group carried by ONE
// entry has nothing to "or" with, so that entry is read like a legacy one (by
// its field) — the builder writes the key only on groups of two or more, and
// dropping a lonely key therefore never changes a verdict.
export const OR_GROUP_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

function orGroupOf(entry: { or_group?: unknown }): string | null {
  const og = entry.or_group;
  return typeof og === "string" && og !== "" ? og : null;
}

// The matching-unit key of every entry, index-aligned: "g:<or_group>" for an
// or_group shared by two or more entries, else "f:<field>" (legacy). PURE —
// the builder (ui-rules-builder.ts, TS + island twin) and the routing card
// chips group by exactly this key, so the words can never drift from the
// verdict.
export function conditionUnitKeys(entries: ReadonlyArray<{ field: string; or_group?: unknown }>): string[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const og = orGroupOf(entry);
    if (og !== null) counts.set(og, (counts.get(og) ?? 0) + 1);
  }
  return entries.map((entry) => {
    const og = orGroupOf(entry);
    return og !== null && (counts.get(og) ?? 0) >= 2 ? `g:${og}` : `f:${entry.field}`;
  });
}

// Save-time check shared by every validator that accepts §21.4 conditions
// (auction rules, quote routing rules, funnel rules, ruled slots): an or_group
// is 1-32 letters / digits / "_" / "-", and a Share of traffic is never one of
// several "or" conditions (it owns a slice of the traffic; resolver.ts
// quoteRuleMatches evaluates it as its own yes/no fact). `at` names the entry
// in the message ("conditions.groups[0]"). Null = acceptable.
export function orGroupConditionError(group: Readonly<Record<string, unknown>>, at: string): string | null {
  if (!("or_group" in group) || group["or_group"] === undefined) return null;
  const og = group["or_group"];
  if (typeof og !== "string" || !OR_GROUP_PATTERN.test(og)) {
    return `${at}.or_group must be 1-32 letters, digits, "_" or "-"`;
  }
  if (group["field"] === TRAFFIC_SHARE_ROUTING_FIELD) {
    return 'Share of traffic can\'t be one of several "or" conditions — keep it as its own condition.';
  }
  return null;
}

// 07 §21.4 (NORMATIVE): a rule's entries form matching UNITS — entries sharing
// an or_group (above), else entries sharing a `field` (legacy) — and a unit
// matches when ANY of its entries matches. Units combine by matchMode:
// "all" (the DEFAULT — byte/behavior-identical for every EXISTING caller,
// which never passes a 3rd argument) ANDs them; "any" (P4a routing-rule
// ANY/ALL, opt-in) ORs them. Empty/absent groups = an UNCONDITIONAL rule
// (always matches, regardless of matchMode). Each entry is evaluated by the
// shared `conditionalMet` (an ABSENT context value never satisfies a
// conditional — deterministic). Rules without or_group evaluate exactly as
// before (same-field OR, cross-field AND/OR by matchMode).
export function conditionsMatch(
  conditions: LeadgenRuleConditions | null | undefined,
  context: Readonly<Record<string, unknown>>,
  matchMode: "any" | "all" = "all",
): boolean {
  const groups = conditions?.groups;
  if (!Array.isArray(groups) || groups.length === 0) return true;

  const keys = conditionUnitKeys(groups);
  const units = new Map<string, LeadgenRuleConditionGroup[]>();
  groups.forEach((group, i) => {
    const key = keys[i] as string;
    const list = units.get(key) ?? [];
    list.push(group);
    units.set(key, list);
  });
  if (matchMode === "any") {
    for (const entries of units.values()) {
      const unitMet = entries.some((entry) => entryMet(entry, context));
      if (unitMet) return true; // OR across units — first satisfied unit wins
    }
    return false;
  }
  for (const entries of units.values()) {
    const unitMet = entries.some((entry) => entryMet(entry, context));
    if (!unitMet) return false; // AND across units
  }
  return true;
}

// ---------------------------------------------------------------------------
// conditions_hash (stable, synchronous)
// ---------------------------------------------------------------------------

// Deterministic canonical JSON (recursively sorted object keys, undefined
// keys dropped) so logically-identical conditions always hash identically —
// what the `conditions_hash` column + `matched_rule_json_hash` analytics key
// on (07 §21.4). Arrays keep their order (order is significant in `values`).
function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(",")}}`;
}

// Canonicalize a §21.4 conditions object so LOGICALLY-identical rule sets hash
// identically (the analytics `matched_rule_json_hash` must not split one logical
// rule into two). §21.4 semantics are order-independent: AND across `groups`
// (group order is irrelevant) and OR within a group's `values` (value order is
// irrelevant). So sort `groups` by their own canonical string, and sort each
// group's `values` by canonical string, before hashing. Evaluation
// (evaluateOfferRules/evaluateCarrierRules) is already order-independent, so this
// only affects the stored hash, never a verdict.
//
// Review 1 (MINOR-1): an `or_group` NAME carries no meaning — only which
// entries share one does. So before hashing, a name used by a single entry is
// dropped (conditionUnitKeys reads that entry by its field, exactly like a
// legacy one), and every shared name is renamed g1, g2, … by first appearance
// in a canonical order (the groups ordered by their sorted member entries,
// names excluded) — so swapped names or another entry order never split one
// logical rule into two hashes. Rules without or_group hash exactly as before.
function canonicalizeConditions(conditions: LeadgenRuleConditions): unknown {
  const groups = Array.isArray(conditions?.groups) ? conditions.groups : [];
  const keys = conditionUnitKeys(groups);
  const bodies = groups.map((g) => {
    const { or_group: _name, ...group } = g as unknown as Record<string, unknown>;
    const values = Array.isArray(group["values"])
      ? [...(group["values"] as unknown[])].sort((a, b) => (stableStringify(a) < stableStringify(b) ? -1 : 1))
      : group["values"];
    return { ...group, ...(values !== undefined ? { values } : {}) };
  });
  const members = new Map<string, string[]>();
  keys.forEach((key, i) => {
    if (!key.startsWith("g:")) return;
    const list = members.get(key) ?? [];
    list.push(stableStringify(bodies[i]));
    members.set(key, list);
  });
  const signatureOf = (key: string): string => stableStringify([...(members.get(key) ?? [])].sort());
  const canonNames = new Map<string, string>();
  [...members.keys()]
    .sort((a, b) => {
      const sa = signatureOf(a);
      const sb = signatureOf(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    })
    .forEach((key, n) => canonNames.set(key, `g${n + 1}`));
  const canonGroups = bodies
    .map((body, i) => {
      const name = canonNames.get(keys[i] as string);
      return name === undefined ? body : { ...body, or_group: name };
    })
    .sort((a, b) => (stableStringify(a) < stableStringify(b) ? -1 : 1));
  return { ...conditions, groups: canonGroups };
}

// sha256Hex over the CANONICAL conditions JSON (reuses parse.ts's synchronous
// SHA-256; no divergent hash impl). Order-independent per §21.4.
export function conditionsHash(conditions: LeadgenRuleConditions): string {
  return sha256Hex(stableStringify(canonicalizeConditions(conditions)));
}

// ---------------------------------------------------------------------------
// §21 Offer-level rules (answer-based participation — issue 4)
// ---------------------------------------------------------------------------

export interface OfferRuleInput {
  // public_id or numeric id — for §19.2 explainability. Also breaks
  // same-priority ties deterministically.
  rule_id?: string | number | null;
  // The Offer (public_id) this rule includes/excludes.
  target_offer_id: string;
  action: LeadgenRuleAction;
  conditions?: LeadgenRuleConditions | null;
  strictly_override?: number | boolean;
  priority?: number;
  enabled?: number | boolean;
  // 0062: the share of visitors the rule applies to (null = all). The engine
  // drops a rule this visitor is outside of BEFORE evaluation.
  traffic_share_pct?: number | null;
}

export interface OfferRulesContext {
  // Merged §21.4 evaluation namespace: internal normalized answers PLUS the
  // device/geo dims the runtime derived (the §21.4 example mixes `homeowner`,
  // `age`, `state`, `device`). conditionalMet reads this flat record.
  context: Readonly<Record<string, unknown>>;
  // The Offers in play BEFORE answer rules (region rules + caps already
  // applied upstream). include_only restricts participation to a subset of THIS
  // set; every id here gets a participate/exclude verdict.
  candidate_offer_ids: readonly string[];
}

export interface OfferParticipation {
  // Offer public_ids that participate, in candidate order.
  participating: string[];
  // Offers removed by a rule, with a typed reason (feeds offers_excluded_json).
  excluded: LeadgenAuctionExcludedOffer[];
}

function ruleIdString(id: string | number | null | undefined): string {
  return id === null || id === undefined ? "" : String(id);
}

// Sort key for deterministic precedence: lower priority first; on a tie an
// EXCLUDE-family rule outranks an include-family one (fail-safe: a block wins
// an ambiguous same-priority conflict); then by rule id for total order.
function precedenceCmp(a: OfferRuleInput, b: OfferRuleInput): number {
  const pa = a.priority ?? 100;
  const pb = b.priority ?? 100;
  if (pa !== pb) return pa - pb;
  const ea = EXCLUDE_ACTIONS.has(a.action) ? 0 : 1;
  const eb = EXCLUDE_ACTIONS.has(b.action) ? 0 : 1;
  if (ea !== eb) return ea - eb;
  return ruleIdString(a.rule_id) < ruleIdString(b.rule_id) ? -1 : 1;
}

// 07 §21 Offer-level evaluation → the participating Offer set.
//
// Precedence:
//   1. If ANY strictly_override rule targets an Offer AND its context matches,
//      the highest-precedence such rule is DECISIVE for that Offer
//      (include-family → force in; exclude-family → force out).
//   2. Otherwise: an active include_only/allow_list (a matching include rule
//      anywhere) RESTRICTS participation to the union of matched include
//      targets; a matching exclude/block_list removes its target. Within the
//      included set, exclude wins over include (safe default).
export function evaluateOfferRules(
  rules: readonly OfferRuleInput[],
  ctx: OfferRulesContext,
): OfferParticipation {
  const enabledRules = rules.filter((rule) => isEnabled(rule.enabled));
  const matching = enabledRules.filter((rule) => conditionsMatch(rule.conditions, ctx.context));

  // include_only restriction (pass 1).
  const includeMatches = matching.filter((rule) => INCLUDE_ACTIONS.has(rule.action));
  const restrictionActive = includeMatches.length > 0;
  const allowed = new Set(includeMatches.map((rule) => rule.target_offer_id));

  const participating: string[] = [];
  const excluded: LeadgenAuctionExcludedOffer[] = [];

  for (const offerId of ctx.candidate_offer_ids) {
    const forOffer = matching.filter((rule) => rule.target_offer_id === offerId);

    // strictly_override — highest-precedence override rule is decisive.
    const override = forOffer
      .filter((rule) => isOverride(rule.strictly_override))
      .sort(precedenceCmp)[0];
    if (override !== undefined) {
      if (INCLUDE_ACTIONS.has(override.action)) {
        participating.push(offerId);
      } else {
        excluded.push({ offer_id: offerId, reason: `rule_${override.action}_override` });
      }
      continue;
    }

    const inAllowed = !restrictionActive || allowed.has(offerId);
    const excludeRule = forOffer.filter((rule) => EXCLUDE_ACTIONS.has(rule.action)).sort(precedenceCmp)[0];

    if (!inAllowed) {
      excluded.push({ offer_id: offerId, reason: "rule_include_only_restriction" });
    } else if (excludeRule !== undefined) {
      excluded.push({ offer_id: offerId, reason: `rule_${excludeRule.action}` });
    } else {
      participating.push(offerId);
    }
  }

  return { participating, excluded };
}

// ---------------------------------------------------------------------------
// §21 Carrier-level rules (post-parse device/geo/answer/carrier_key/name)
// ---------------------------------------------------------------------------

// carrier_match_json — matches by carrier identity (07 §21). A carrier
// satisfies the match when it matches ANY present dimension (OR); an absent /
// empty match constrains nothing (matches every carrier that passes the
// context conditions).
export interface LeadgenCarrierMatch {
  // Exact carrier_key membership (07 §18.8 identity; keys are already
  // normalized so matching is exact).
  carrier_keys?: string[];
  // carrier_name membership, case-insensitive + trimmed.
  carrier_names?: string[];
}

// The canonical-Carrier fields a carrier rule matches on (a LeadgenParsedCarrier
// is assignable — only carrier_key is guaranteed, carrier_name is optional).
export interface CarrierRuleTarget {
  carrier_key: string;
  carrier_name?: string | null;
  // #11: the public id of the Offer whose reply carried this carrier (a rule
  // tied to one Offer touches only that Offer's carriers).
  offer_public_id?: string;
}

export interface CarrierRuleInput {
  rule_id?: string | number | null;
  action: LeadgenRuleAction;
  // Context conditions (device/geo/answer) via §21.4 groups[].
  conditions?: LeadgenRuleConditions | null;
  // Carrier-identity match (carrier_key/name).
  carrier_match?: LeadgenCarrierMatch | null;
  priority?: number;
  enabled?: number | boolean;
  traffic_share_pct?: number | null;
  // #11 "From offer": the Offer public id this rule is tied to. null/absent =
  // any Offer; a string = only that Offer's carriers ("" = an Offer that is
  // not in this auction, so it touches no carrier).
  target_offer_id?: string | null;
  // #11 "If none of them is there" for Show only: 0/false = "Show the others"
  // (the rule is skipped when none of its companies qualified — see
  // unmetShowOnlyRules); 1/true or absent = "Show nothing" (today's strict).
  strictly_override?: number | boolean;
}

export interface CarrierRuleMatch {
  rule_id: string | number | null;
  action: LeadgenRuleAction;
  reason: string;
}

export interface CarrierRuleVerdict {
  // PRE-floor: removed by a matching exclude/block_list carrier rule (07 §21
  // "carrier exclude applied pre-floor — excluded carriers don't set the
  // floor"). The caller drops these BEFORE computeFloor.
  excluded_pre_floor: boolean;
  // POST-winner: an include_only/allow_list carrier rule matched the request
  // context, so an include-only RESTRICTION is active (07 §21 "include-only
  // applied post-winner"). Only carriers with included_post_winner survive it.
  include_only_active: boolean;
  included_post_winner: boolean;
  matched: CarrierRuleMatch[];
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

// #11: a rule tied to one Offer applies only to that Offer's carriers.
function ruleCoversOffer(rule: CarrierRuleInput, carrier: CarrierRuleTarget): boolean {
  return rule.target_offer_id === null || rule.target_offer_id === undefined || rule.target_offer_id === carrier.offer_public_id;
}

// Does this carrier satisfy the carrier_match (identity) part? Absent/empty
// match ⇒ true (constrains nothing). Present dimensions are OR'd.
function carrierMatchMatches(
  match: LeadgenCarrierMatch | null | undefined,
  carrier: CarrierRuleTarget,
): boolean {
  if (match === null || match === undefined) return true;
  const keys = Array.isArray(match.carrier_keys) ? match.carrier_keys : [];
  const names = Array.isArray(match.carrier_names) ? match.carrier_names : [];
  if (keys.length === 0 && names.length === 0) return true;

  if (keys.includes(carrier.carrier_key)) return true;
  if (names.length > 0 && typeof carrier.carrier_name === "string") {
    const target = normalizeName(carrier.carrier_name);
    if (names.map(normalizeName).includes(target)) return true;
  }
  return false;
}

// 07 §21 carrier-level verdict for ONE carrier. A rule FIRES when its context
// conditions match AND its carrier_match matches this carrier. The
// exclude-pre-floor / include-only-post-winner ORDERING is expressed as two
// verdict flags the P10 caller applies at the right pipeline step — an
// exclude removes the carrier before the floor is computed; an include-only
// restriction (active whenever any include rule's context matches) keeps only
// carriers matched by an include rule, applied after the winner.
export function evaluateCarrierRules(
  rules: readonly CarrierRuleInput[],
  carrier: CarrierRuleTarget,
  context: Readonly<Record<string, unknown>>,
): CarrierRuleVerdict {
  let excluded_pre_floor = false;
  let include_only_active = false;
  let included_post_winner = false;
  const matched: CarrierRuleMatch[] = [];

  for (const rule of rules) {
    if (!isEnabled(rule.enabled)) continue;
    if (!ruleCoversOffer(rule, carrier)) continue;
    if (!conditionsMatch(rule.conditions, context)) continue;

    const identityMatches = carrierMatchMatches(rule.carrier_match, carrier);

    if (INCLUDE_ACTIONS.has(rule.action)) {
      // The restriction is auction-wide: active if ANY include rule's context
      // matches (independent of THIS carrier's identity).
      include_only_active = true;
      if (identityMatches) {
        included_post_winner = true;
        matched.push({ rule_id: rule.rule_id ?? null, action: rule.action, reason: `carrier_${rule.action}` });
      }
    } else if (EXCLUDE_ACTIONS.has(rule.action) && identityMatches) {
      excluded_pre_floor = true;
      matched.push({ rule_id: rule.rule_id ?? null, action: rule.action, reason: `carrier_${rule.action}` });
    }
  }

  return { excluded_pre_floor, include_only_active, included_post_winner, matched };
}

// #11: the company "Show only" rules set to "Show the others" (non-strict)
// whose companies are not among `qualified` (the after-floor carriers in the
// rule's Offer scope, D6). The caller leaves these out of the Show only step,
// so the others show. A strict rule (or one without the flag) is never
// returned: with none of its companies there it shows nothing, as today.
export function unmetShowOnlyRules(
  rules: readonly CarrierRuleInput[],
  qualified: readonly CarrierRuleTarget[],
  context: Readonly<Record<string, unknown>>,
): Set<CarrierRuleInput> {
  const unmet = new Set<CarrierRuleInput>();
  for (const rule of rules) {
    if (!INCLUDE_ACTIONS.has(rule.action)) continue;
    if (!(rule.strictly_override === 0 || rule.strictly_override === false)) continue;
    if (!isEnabled(rule.enabled) || !conditionsMatch(rule.conditions, context)) continue;
    if (!qualified.some((c) => ruleCoversOffer(rule, c) && carrierMatchMatches(rule.carrier_match, c))) unmet.add(rule);
  }
  return unmet;
}

// Which pipeline phase a carrier rule action applies in (07 §21 ordering):
// exclude/block → pre-floor; include_only/allow → post-winner.
export function carrierRulePhase(action: LeadgenRuleAction): "pre_floor" | "post_winner" {
  return EXCLUDE_ACTIONS.has(action) ? "pre_floor" : "post_winner";
}

// ---------------------------------------------------------------------------
// Traffic share + offer waterfalls (0062)
// ---------------------------------------------------------------------------
//
// OWNER 2026-10-01 ("Auction → Rules: setting any rule dictated by a given
// amount of traffic" + "applying a specific offer waterfall as an action").
// A visitor's place in the traffic is a session-sticky bucket 0..9999 — the
// same SHA-256 idiom as A/B tests (ab-hash.ts) and redirect_pct (funnel.ts),
// so the same visitor always lands in the same share for the same salt.

export function trafficBucket(salt: string, sessionKey: string): number {
  return parseInt(sha256Hex(`${salt}:${sessionKey}`).slice(0, 8), 16) % 10000;
}

// Basis points of a 0..100 percentage (0.01% steps).
export function trafficShareBp(pct: number): number {
  return Math.round(pct * 100);
}

// Does an include/exclude rule apply to this visitor? NULL/absent = every
// visitor (every pre-0062 rule). A rule limited to a share needs a visitor to
// place: with no session it applies to nobody (it can never be "half on").
// Each rule has its own bucket space (salted with its id), like redirect_pct.
export function ruleAppliesToVisitor(
  pct: number | null | undefined,
  ruleId: string,
  sessionKey: string,
): boolean {
  if (pct === null || pct === undefined) return true;
  if (pct >= 100) return true;
  if (pct <= 0 || sessionKey === "") return false;
  return trafficBucket(`auction_rule:${ruleId}`, sessionKey) < trafficShareBp(pct);
}

// tiers_json → tiers (numeric offer ids). Garbage degrades to [] (an inert
// waterfall), never a throw — the stored shape is {"tiers":[{"offer_ids":[…]}]}.
export function parseWaterfallTiers(raw: string | null | undefined): LeadgenWaterfallTier[] {
  if (typeof raw !== "string" || raw === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const tiers = parsed !== null && typeof parsed === "object" ? (parsed as { tiers?: unknown }).tiers : undefined;
  if (!Array.isArray(tiers)) return [];
  const out: LeadgenWaterfallTier[] = [];
  for (const t of tiers) {
    const ids = t !== null && typeof t === "object" ? (t as { offer_ids?: unknown }).offer_ids : undefined;
    if (!Array.isArray(ids)) continue;
    const offerIds = ids.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0);
    if (offerIds.length > 0) out.push({ offer_ids: offerIds });
  }
  return out;
}

export interface WaterfallRuleInput {
  rule_id: string;
  traffic_share_pct: number;
  conditions?: LeadgenRuleConditions | null;
  // Offer public ids per tier, in order; tier 1 first.
  tiers: Array<{ offer_ids: string[] }>;
  priority?: number;
}

export interface WaterfallPick {
  rule: WaterfallRuleInput;
  bucket: number;
  // The visitor's share range [from, to) in basis points.
  range: { from: number; to: number };
}

// Shared slices (the A/B split): items ALREADY in precedence order each own
// the next slice of one 0..9999 bucket space, pct×100 basis points wide, so
// slices never overlap and whatever is left over belongs to nobody. Returns
// the item whose slice holds `bucket`, with that slice, or null. Used by the
// auction waterfalls below and by the quote routing rules' share of traffic
// (resolver.ts) — one slice model for both.
export function pickTrafficSlice<T>(
  ordered: readonly T[],
  sharePctOf: (item: T) => number,
  bucket: number,
): { item: T; range: { from: number; to: number } } | null {
  let from = 0;
  for (const item of ordered) {
    const to = Math.min(10000, from + trafficShareBp(sharePctOf(item)));
    if (bucket >= from && bucket < to) return { item, range: { from, to } };
    from = to;
  }
  return null;
}

// The waterfalls of ONE auction split the traffic like an A/B test (owner
// ruling 2026-10-01): in priority order each owns the next slice of one
// shared bucket space (salted with the auction), so 50/25/10/15 are four
// non-overlapping groups. The share left over gets the normal auction.
// Returns the waterfall owning this visitor's bucket, or null.
export function pickWaterfall(
  waterfalls: readonly WaterfallRuleInput[],
  auctionPublicId: string,
  sessionKey: string,
): WaterfallPick | null {
  if (waterfalls.length === 0 || sessionKey === "") return null;
  const bucket = trafficBucket(`auction_waterfall:${auctionPublicId}`, sessionKey);
  const ordered = [...waterfalls].sort(
    (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || (a.rule_id < b.rule_id ? -1 : a.rule_id > b.rule_id ? 1 : 0),
  );
  const hit = pickTrafficSlice(ordered, (rule) => rule.traffic_share_pct, bucket);
  return hit === null ? null : { rule: hit.item, bucket, range: hit.range };
}
