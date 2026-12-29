import { creation } from "./create-once";
// F27 (migration 0084) — Auction Buckets: the Admin API.
//
// OWNER 2026-12-07 (Ido, plan "Auction Buckets"): an Auction can have
// Buckets, checked in Admin order; a visitor goes to the FIRST Bucket their
// answers match, then to one of its shares by taking turns (shares add up to
// 100%), and that share's own Rules set runs. These routes add, edit,
// reorder, turn off and delete Buckets and their shares; the rules of a share
// are saved through the existing /auctions/:id/rules routes with a share_id.
//
// Cache guard (plan "Cache guard", decision D10): a Bucket edit changes what
// the RESULTS request decides, never a cached funnel page. So these routes
// write ONLY the Bucket tables (and, for the first Bucket, the rules'
// share_id): never leadgen_auctions.updated_at / carrier_normalization_version
// (the setup step binds that stamp) and never a column the every-minute cache
// safety net fingerprints (edge/fingerprint-cron.ts — share_id is not one).
// Each route is listed "effect: none" in test/fixtures/public-change-manifest.json.
//
// Bucket and share names are shown only here, in the Simulator and in the
// results log — never to visitors, Offers, partners or ad platforms.

import { bucketOrderTag, bucketTag, lostRace, rowUnchanged, takeSent, unchanged, withTag, type Held } from "./auction-tags";
import { conditionsHash } from "../../leadgen/auction-rules";
import { mintPublicId } from "../../leadgen/ids";
import { idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "./offers-handlers";
import {
  buildShareSettings,
  checkWaterfallWait,
  checkFkExists,
  defaultShareSettings,
  insertShareStatement,
  NOTHING_LEFT_NEEDS_CLICK_HIDE,
  resolveAuctionRow,
  SHARE_SETTING_KEYS,
  validateConditions,
} from "./auctions-handlers";
import type { LeadgenAuctionRow, LeadgenRuleConditionGroup, LeadgenRuleConditions } from "./db-types";
import type { AuctionShareSettings } from "../../leadgen/auction-buckets";
import { questionRuleFields, SERVER_VISITOR_RULE_FIELDS } from "./rule-fields";

const MAX_SHARES = 10;
const MAX_NAME = 80;

type FieldErrors = Record<string, string>;

interface BucketRow {
  id: number;
  public_id: string;
  auction_id: number;
  name: string;
  conditions_json: string;
  conditions_hash: string;
  position: number;
  enabled: number;
  revision: number;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

type ShareRow = {
  id: number;
  public_id: string;
  bucket_id: number;
  name: string;
  share_pct: number;
  position: number;
} & AuctionShareSettings;

// #11: the share columns every read selects (its settings included, 0097).
const SHARE_COLUMNS = ["id", "public_id", "bucket_id", "name", "share_pct", "position", ...SHARE_SETTING_KEYS];

function shareSettingsOf(row: ShareRow): AuctionShareSettings {
  return {
    timeout_ms: Number(row.timeout_ms),
    winner_logic: row.winner_logic,
    floor_type: row.floor_type,
    floor_value: Number(row.floor_value),
    floor_counts: row.floor_counts,
    mixed_payout_warn: Number(row.mixed_payout_warn) === 0 ? 0 : 1,
    multi_offer: row.multi_offer,
    surface_static_bid_offers: Number(row.surface_static_bid_offers) === 0 ? 0 : 1,
    show_at_most: Number(row.show_at_most),
    per_offer_at_most: Number(row.per_offer_at_most),
    backfill: row.backfill,
    backfill_trigger: row.backfill_trigger,
    backfill_source_offer_id: row.backfill_source_offer_id === null || row.backfill_source_offer_id === undefined ? null : Number(row.backfill_source_offer_id),
  };
}

function sameSettings(a: AuctionShareSettings, b: AuctionShareSettings): boolean {
  return SHARE_SETTING_KEYS.every((k) => a[k] === b[k]);
}

export interface AuctionShareApi {
  id: number;
  public_id: string;
  name: string;
  share_pct: number;
  position: number;
  rule_count: number;
  // Visitors placed in this share since the Bucket's last edit (its current
  // revision): the "taking turns" count.
  visitors_since_edit: number;
  // #11: who wins and how many cards show, for this share.
  settings: AuctionShareSettings;
  // The share runs a waterfall (the Bucket edit summary says "· waterfall").
  has_waterfall: boolean;
}

export interface AuctionBucketApi {
  id: number;
  public_id: string;
  name: string;
  conditions_json: LeadgenRuleConditions;
  position: number;
  enabled: boolean;
  revision: number;
  created_at: number;
  updated_at: number;
  shares: AuctionShareApi[];
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function parseStoredConditions(raw: string | null): LeadgenRuleConditions {
  const parsed = parseJsonColumn(raw) as LeadgenRuleConditions | null;
  return parsed !== null && typeof parsed === "object" && Array.isArray(parsed.groups) ? parsed : { groups: [] };
}

function bpOf(pct: number): number {
  return Math.round(pct * 100);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

type StoredBucketConditions = Pick<BucketRow, "public_id" | "name" | "conditions_json">;

function readBuckets(db: D1Database, auctionId: number): Promise<AuctionBucketApi[]>;
function readBuckets(db: D1Database, auctionId: number, view: "conditions"): Promise<StoredBucketConditions[]>;
async function readBuckets(db: D1Database, auctionId: number, view?: "conditions") {
  const columns = view === "conditions" ? "public_id, name, conditions_json" : "*";
  const bucketQuery = db.prepare(
    `SELECT ${columns} FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC`,
  ).bind(auctionId);
  // The overview needs the stored conditions before the editor's catch-all fallback.
  if (view === "conditions") return (await bucketQuery.all<StoredBucketConditions>()).results;
  const [bucketRes, shareRes, ruleRes, turnRes] = await db.batch([
    bucketQuery,
    db
      .prepare(
        `SELECT ${SHARE_COLUMNS.map((c) => `s.${c}`).join(", ")}
           FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
          WHERE b.auction_id = ? AND b.deleted_at IS NULL AND s.deleted_at IS NULL
          ORDER BY s.position ASC, s.id ASC`,
      )
      .bind(auctionId),
    db
      .prepare(
        "SELECT share_id, COUNT(*) AS n, MAX(action = 'waterfall') AS waterfall FROM leadgen_auction_rules WHERE auction_id = ? AND share_id IS NOT NULL GROUP BY share_id",
      )
      .bind(auctionId),
    db
      .prepare(
        `SELECT t.share_id, t.visitors
           FROM leadgen_auction_share_turns t
           JOIN leadgen_auction_bucket_shares s ON s.id = t.share_id
           JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
          WHERE b.auction_id = ? AND t.bucket_revision = b.revision AND b.deleted_at IS NULL AND s.deleted_at IS NULL`,
      )
      .bind(auctionId),
  ]);
  const ruleCount = new Map<number, number>();
  const waterfall = new Set<number>();
  for (const r of (ruleRes?.results ?? []) as Array<{ share_id: number; n: number; waterfall: number }>) {
    ruleCount.set(r.share_id, Number(r.n) || 0);
    if (Number(r.waterfall) === 1) waterfall.add(r.share_id);
  }
  const visitors = new Map<number, number>();
  for (const t of (turnRes?.results ?? []) as Array<{ share_id: number; visitors: number }>) visitors.set(t.share_id, Number(t.visitors) || 0);
  const sharesByBucket = new Map<number, AuctionShareApi[]>();
  for (const s of (shareRes?.results ?? []) as ShareRow[]) {
    const list = sharesByBucket.get(s.bucket_id) ?? [];
    list.push({
      id: s.id,
      public_id: s.public_id,
      name: s.name,
      share_pct: Number(s.share_pct),
      position: s.position,
      rule_count: ruleCount.get(s.id) ?? 0,
      visitors_since_edit: visitors.get(s.id) ?? 0,
      settings: shareSettingsOf(s),
      has_waterfall: waterfall.has(s.id),
    });
    sharesByBucket.set(s.bucket_id, list);
  }
  return ((bucketRes?.results ?? []) as BucketRow[]).map((b) => ({
    id: b.id,
    public_id: b.public_id,
    name: b.name,
    conditions_json: parseStoredConditions(b.conditions_json),
    position: b.position,
    enabled: b.enabled !== 0,
    revision: b.revision,
    created_at: b.created_at,
    updated_at: b.updated_at,
    shares: sharesByBucket.get(b.id) ?? [],
  }));
}

async function resolveBucketRow(db: D1Database, auctionId: number, param: string): Promise<BucketRow | null> {
  const selector = idSelector("auction_bucket", param);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_auction_buckets WHERE id = ? AND auction_id = ? AND deleted_at IS NULL LIMIT 1"
      : "SELECT * FROM leadgen_auction_buckets WHERE public_id = ? AND auction_id = ? AND deleted_at IS NULL LIMIT 1";
  return (await db.prepare(sql).bind(selector.value, auctionId).first<BucketRow>()) ?? null;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

interface ShareInput {
  public_id: string | null; // an existing share (PATCH) or null (new)
  name: string;
  share_pct: number;
  settings: unknown; // as sent (undefined: keep, or for a new share copy the first)
}

export const LAST_BUCKET_ERROR = "The last Bucket catches everyone else, so it can't have conditions, be paused or be removed.";

// #11 (C2): the Buckets in order, as they would be after a change. The last
// one catches everyone else: no conditions, turned on, and there is one.
function lastBucketError(list: ReadonlyArray<{ conditions_json: string; enabled: number | boolean }>): string | null {
  const last = list[list.length - 1];
  if (last === undefined) return LAST_BUCKET_ERROR;
  return parseStoredConditions(last.conditions_json).groups.length > 0 || !last.enabled ? LAST_BUCKET_ERROR : null;
}

function lastBucketRefused(c: AdminContext): Response {
  return c.json({ error: LAST_BUCKET_ERROR, fields: { bucket: LAST_BUCKET_ERROR } }, 400);
}

// #11 (C1): each share's settings, in list order. A share sent with settings
// merges them over its own (or, for a new share, over the first share's); a
// new share sent without copies the first ("+ Add share"). The first share of
// a new Bucket starts from the create defaults (K8).
async function resolveShareSettings(
  db: D1Database,
  auction: LeadgenAuctionRow,
  shares: ShareInput[],
  stored: ReadonlyMap<string, AuctionShareSettings>,
  firstStored: AuctionShareSettings | null,
  errors: FieldErrors,
): Promise<AuctionShareSettings[]> {
  const out: AuctionShareSettings[] = [];
  shares.forEach((share, i) => {
    const own = share.public_id !== null ? stored.get(share.public_id) : undefined;
    const base = own ?? (i === 0 ? firstStored ?? defaultShareSettings() : out[0]!);
    const { errors: settingErrors, value } = buildShareSettings(share.settings, base);
    for (const [key, message] of Object.entries(settingErrors)) errors[`shares[${i}].${key}`] = message;
    if (value.backfill_trigger === "on_nothing_left" && auction.click_behavior !== "new_tab_hide" && settingErrors["backfill_trigger"] === undefined) {
      errors[`shares[${i}].backfill_trigger`] = NOTHING_LEFT_NEEDS_CLICK_HIDE;
    }
    out.push(value);
  });
  const sources = new Set(out.map((s) => s.backfill_source_offer_id).filter((id): id is number => id !== null));
  for (const id of sources) {
    if (!(await checkFkExists(db, "leadgen_offers", id))) {
      const i = out.findIndex((s) => s.backfill_source_offer_id === id);
      errors[`shares[${i}].backfill_source_offer_id`] = `offer ${id} does not exist`;
    }
  }
  return out;
}

function validateName(raw: unknown, field: string, label: string, errors: FieldErrors): string | null {
  if (typeof raw !== "string" || raw.trim() === "") {
    errors[field] = `Give the ${label} a name.`;
    return null;
  }
  const name = raw.trim();
  if (name.length > MAX_NAME) {
    errors[field] = `The ${label} name can be at most ${MAX_NAME} characters.`;
    return null;
  }
  return name;
}

function validateShares(raw: unknown, errors: FieldErrors): ShareInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors["shares"] = "A Bucket needs at least one share.";
    return null;
  }
  if (raw.length > MAX_SHARES) {
    errors["shares"] = `A Bucket has at most ${MAX_SHARES} shares.`;
    return null;
  }
  const out: ShareInput[] = [];
  const seen = new Set<string>();
  let totalBp = 0;
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (s === null || typeof s !== "object" || Array.isArray(s)) {
      errors[`shares[${i}]`] = "Each share needs a name and a %.";
      return null;
    }
    const rec = s as Record<string, unknown>;
    const name = validateName(rec["name"], `shares[${i}].name`, "share", errors);
    const pct = rec["share_pct"];
    let sharePct: number | null = null;
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
      errors[`shares[${i}].share_pct`] = "A share's % must be above 0 and at most 100.";
    } else if (Math.abs(pct * 100 - Math.round(pct * 100)) > 1e-9) {
      errors[`shares[${i}].share_pct`] = "A share's % allows at most 2 decimals.";
    } else sharePct = pct;
    let publicId: string | null = null;
    const id = rec["public_id"] ?? rec["id"];
    if (id !== undefined && id !== null && id !== "") {
      if (typeof id !== "string" || idSelector("auction_share", id)?.column !== "public_id") {
        errors[`shares[${i}].public_id`] = "Unknown share.";
      } else if (seen.has(id)) {
        errors[`shares[${i}].public_id`] = "The same share is listed twice.";
      } else {
        publicId = id;
        seen.add(id);
      }
    }
    if (name === null || sharePct === null) continue;
    totalBp += bpOf(sharePct);
    out.push({ public_id: publicId, name, share_pct: sharePct, settings: rec["settings"] });
  }
  if (Object.keys(errors).some((k) => k.startsWith("shares"))) return null;
  if (totalBp !== 10000) {
    errors["shares"] = `Shares must add up to 100%. They add up to ${totalBp / 100}% now.`;
    return null;
  }
  return out;
}

function readToggle(raw: unknown): boolean | null {
  if (raw === true || raw === 1 || raw === "1" || raw === "true") return true;
  if (raw === false || raw === 0 || raw === "0" || raw === "false") return false;
  return null;
}

// What a tagged change of one Bucket needs: its tag as stored now, and the check that goes into the write.
const SHARES_SQL = `(SELECT json_group_array(json_array(${["public_id", "name", "share_pct", ...SHARE_SETTING_KEYS].join(", ")}))
  FROM (SELECT * FROM leadgen_auction_bucket_shares WHERE bucket_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC))`;
async function bucketNow(db: D1Database, auctionId: number, bucket: BucketRow, held: Held) {
  const shares = (await db.prepare(`SELECT ${SHARES_SQL} AS shares`).bind(bucket.id).first<{ shares: string }>())?.shares;
  const item = (await readBuckets(db, auctionId)).find((b) => b.id === bucket.id) ?? null;
  const tag = item ? await bucketTag(item) : "";
  held.is(tag);
  return {
    item, tag,
    checks: [
      rowUnchanged(db, "leadgen_auction_buckets", bucket, ["position", "revision"]),
      unchanged(db, `${SHARES_SQL} IS ?`, [bucket.id, shares]),
    ],
  };
}

// ---------------------------------------------------------------------------
// GET /auctions/:id/buckets
// ---------------------------------------------------------------------------

export async function listAuctionBucketsHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const items = await readBuckets(c.env.DB, auction.id);
  const outside = await c.env.DB
    .prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules WHERE auction_id = ? AND share_id IS NULL")
    .bind(auction.id)
    .first<{ n: number }>();
  return c.json({ items, auction_rule_count: Number(outside?.n ?? 0) });
}

// GET /dyn/l8/quotes/:quote_id/answer-buckets
type AnswerBucket = {
  auction_public_id: string;
  auction_name: string;
  bucket_public_id: string;
  bucket_name: string;
};

type AnswerBucketField = {
  field: string;
  values: unknown[];
  buckets: Array<AnswerBucket & { op: string; href: string }>;
};

function comparisonValues(group: LeadgenRuleConditionGroup): unknown[] {
  if (group.op === "range") return [group.from, group.to];
  if (group.op === "in" || group.op === "not_in") return group.values!;
  return [group.value];
}

function storedComparisonGroups(raw: string): LeadgenRuleConditionGroup[] | null {
  const parsed = parseJsonColumn(raw);
  // A saved catch-all has { groups: [] }. A missing envelope is a damaged row.
  if (parsed === null || typeof parsed !== "object" || !("groups" in parsed)) return null;
  const { conditions, error } = validateConditions(parsed);
  return error === null ? conditions.groups : null;
}

export async function listQuoteAnswerBucketsHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const selector = idSelector("quote", c.req.param("quote_id") ?? "");
  const quote = selector && await db.prepare(`SELECT id FROM leadgen_quotes WHERE ${selector.column} = ?`)
    .bind(selector.value).first<{ id: number }>();
  if (!quote) return c.json({ error: "Not Found" }, 404);

  const rows = await db.prepare(
    `SELECT a.public_id AS auction_public_id, a.auction_name,
            b.public_id AS bucket_public_id, b.name AS bucket_name, b.conditions_json
       FROM leadgen_auctions a JOIN leadgen_auction_buckets b ON b.auction_id = a.id
      WHERE b.deleted_at IS NULL AND a.id IN (
        SELECT v.auction_id FROM leadgen_funnel_variants v
        JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE f.quote_id = ? AND v.status = 'active'
      )
      ORDER BY a.id, b.position, b.id`,
  ).bind(quote.id).all<AnswerBucket & Pick<BucketRow, "conditions_json">>();

  const fields = new Map<string, AnswerBucketField>();
  const skipped: string[] = [];
  for (const { conditions_json, ...bucket } of rows.results) {
    const groups = storedComparisonGroups(conditions_json);
    if (groups === null) {
      skipped.push(bucket.bucket_public_id);
      continue;
    }

    const href = `/admin/leadgen/auction/${encodeURIComponent(bucket.auction_public_id)}/edit?tab=rules`;
    for (const group of groups) {
      const values = comparisonValues(group);
      // Different comparisons on the same question must keep their own links.
      const key = JSON.stringify([group.field, values]);
      let entry = fields.get(key);
      if (!entry) {
        entry = { field: group.field, values, buckets: [] };
        fields.set(key, entry);
      }
      if (!entry.buckets.some(link => link.bucket_public_id === bucket.bucket_public_id && link.op === group.op)) {
        entry.buckets.push({ ...bucket, op: group.op, href });
      }
    }
  }
  return c.json({ fields: [...fields.values()], ...(skipped.length ? { skipped } : {}) });
}

// GET /dyn/l8/split-overview
async function overviewBuckets(db: D1Database, auctionId: number, skipped: string[]) {
  const rows = await readBuckets(db, auctionId, "conditions");
  const buckets = rows.flatMap(row => {
    const groups = storedComparisonGroups(row.conditions_json);
    if (groups !== null) return [{ name: row.name, groups }];
    skipped.push(row.public_id);
    return [];
  });

  const labels = new Map(SERVER_VISITOR_RULE_FIELDS.map(field => [field.internal_field, field.label]));
  if (buckets.some(bucket => bucket.groups.length > 0)) {
    // Match the auction rule builder's variant and shared-page order (rule-fields.ts:185,250).
    const sections = await db.prepare(`
      SELECT s.id, s.section_name, s.content_json
      FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id
      JOIN leadgen_funnel_variant_sections p ON p.variant_id = v.id OR p.quote_id = f.quote_id
      JOIN leadgen_sections s ON s.id = p.section_id
      WHERE v.auction_id = ?
      ORDER BY v.id, (p.quote_id IS NULL), p.position, p.id
    `).bind(auctionId).all<{ id: number; section_name: string; content_json: string | null }>();
    for (const field of questionRuleFields(sections.results)) labels.set(field.internal_field, field.label);
  }
  return buckets.map(({ name, groups }) => ({
    name,
    fields: groups.map(group => ({
      field: group.field, label: labels.get(group.field) ?? group.field, op: group.op, values: comparisonValues(group),
    })),
  }));
}

export async function splitOverviewHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const auctions = await db.prepare(`
    SELECT a.id, a.public_id, a.auction_name,
      EXISTS (SELECT 1 FROM leadgen_dyn_auction_members m WHERE m.auction_id = a.id) AS has_product_members,
      (SELECT json_group_array(json_object('id', o.public_id, 'name', o.offer_name) ORDER BY o.offer_name COLLATE NOCASE, o.id)
       FROM leadgen_offers o WHERE o.id IN (
         SELECT ao.offer_id FROM leadgen_auction_offers ao WHERE ao.auction_id = a.id
       )) AS lead_offers
    FROM leadgen_auctions a ORDER BY a.id
  `).all<{ id: number; public_id: string; auction_name: string; has_product_members: number; lead_offers: string }>();

  const splits = [];
  const skipped: string[] = [];
  for (const auction of auctions.results) {
    const id = encodeURIComponent(auction.public_id);
    const editor = `/admin/leadgen/auction/${id}/edit`;
    const kind = auction.has_product_members ? "product" : "lead";
    const offers = JSON.parse(auction.lead_offers) as Array<{ id: string; name: string }>;
    splits.push({
      auction_public_id: auction.public_id,
      name: auction.auction_name,
      kind,
      buckets: await overviewBuckets(db, auction.id, skipped),
      links: {
        split: kind === "product" ? `/admin/leadgen/dyn/l8/auctions/${id}` : editor,
        funnel_rules: editor + "?tab=rules",
        offers: offers.map(offer => ({ name: offer.name, href: `/admin/leadgen/offers/${encodeURIComponent(offer.id)}/edit` })),
      },
    });
  }
  if (skipped.length) c.header("X-Skipped-Buckets", skipped.join(", "));
  return c.json({ splits });
}

// ---------------------------------------------------------------------------
// POST /auctions/:id/buckets
// ---------------------------------------------------------------------------
//
// Body: { name, conditions_json?, enabled?, shares?: [{ name, share_pct }] }
// (no shares → one share "Share A", 100%). The new Bucket goes LAST.
// Plan: "When the first Bucket is added to an Auction, its existing rules move
// into that Bucket's first share, so nothing is lost" — an UPDATE of share_id
// only, in the same transaction as the inserts.
export async function createAuctionBucketHandler(c: AdminContext): Promise<Response> {
  const { id: bucketPublicId, stored: alreadyCreated } = await creation(c.env.DB, "leadgen_auction_buckets", mintPublicId("auction_bucket"), c.req.header("X-Creation-Id"));
  if (alreadyCreated) return c.json({ public_id: bucketPublicId });
  const db = c.env.DB;
  const auction = await resolveAuctionRow(db, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const errors: FieldErrors = {};
  const name = validateName(body["name"], "name", "Bucket", errors);
  const { conditions, error: conditionsError } = validateConditions(body["conditions_json"] ?? body["conditions"]);
  if (conditionsError !== null) errors["conditions_json"] = conditionsError;
  let enabled = true;
  if (body["enabled"] !== undefined) {
    const t = readToggle(body["enabled"]);
    if (t === null) errors["enabled"] = "enabled must be a boolean";
    else enabled = t;
  }
  const shares: ShareInput[] | null =
    body["shares"] === undefined ? [{ public_id: null, name: "Share A", share_pct: 100, settings: undefined }] : validateShares(body["shares"], errors);
  if (shares !== null && shares.some((s) => s.public_id !== null)) errors["shares"] = "A new Bucket's shares are new.";
  const settings = shares === null ? [] : await resolveShareSettings(db, auction, shares, new Map(), null, errors);
  if (Object.keys(errors).length > 0 || name === null || shares === null) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  // #11 (C2): the last Bucket catches everyone else, so a new Bucket goes just
  // above it (it stays last); the first Bucket of an Auction is that last one.
  const live = (
    await db
      .prepare("SELECT id, position, conditions_json, enabled FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC")
      .bind(auction.id)
      .all<{ id: number; position: number; conditions_json: string; enabled: number }>()
  ).results ?? [];
  const lastLive = live[live.length - 1];
  const newRow = { conditions_json: JSON.stringify(conditions), enabled: enabled ? 1 : 0 };
  if (lastBucketError(lastLive === undefined ? [newRow] : [...live.slice(0, -1), newRow, lastLive]) !== null) return lastBucketRefused(c);
  const position = lastLive === undefined ? 1 : lastLive.position;
  const sharePublicIds = shares.map(() => mintPublicId("auction_share"));
  const now = nowSeconds();

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO leadgen_auction_buckets
           (public_id, auction_id, name, conditions_json, conditions_hash, position, enabled, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(bucketPublicId, auction.id, name, JSON.stringify(conditions), conditionsHash(conditions), position, enabled ? 1 : 0, now, now),
    ...shares.map((s, i) =>
      insertShareStatement(
        db,
        { public_id: sharePublicIds[i]!, name: s.name, share_pct: s.share_pct, position: i + 1, settings: settings[i]! },
        { public_id: bucketPublicId },
        now,
      ),
    ),
    // The first live Bucket of the Auction: its rules move into the first
    // share. Only share_id changes — every other rule value stays as it was.
    db
      .prepare(
        `UPDATE leadgen_auction_rules
            SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = ?)
          WHERE auction_id = ? AND share_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets
                             WHERE auction_id = ? AND deleted_at IS NULL AND public_id <> ?)`,
      )
      .bind(sharePublicIds[0], auction.id, auction.id, bucketPublicId),
  ];
  // The last Bucket moves down one place (its position only: its revision and
  // turn counts stay).
  if (lastLive !== undefined) {
    statements.push(db.prepare("UPDATE leadgen_auction_buckets SET position = ?, updated_at = ? WHERE id = ?").bind(lastLive.position + 1, now, lastLive.id));
  }
  let moved = 0;
  try {
    const res = await db.batch(statements);
    moved = Number(res[shares.length + 1]?.meta?.changes ?? 0);
  } catch {
    return c.json({ error: "Couldn't save. Nothing was changed. Try again." }, 500);
  }
  const items = await readBuckets(db, auction.id);
  const created = items.find((b) => b.public_id === bucketPublicId);
  if (created === undefined) return c.json({ error: "Insert failed" }, 500);
  return c.json({ ...created, moved_rules: moved }, 201);
}

// ---------------------------------------------------------------------------
// PATCH /auctions/:id/buckets/:bucket_id
// ---------------------------------------------------------------------------
//
// Body: any of { name, conditions_json, enabled, shares }. `shares` is the
// FULL list in order: a listed share with its public_id is kept (renamed /
// new %), one without is added, a live share left out is deleted (soft: its
// rules stay in the database, unused). Plan: "a share's count restarts when
// its Bucket's conditions or shares change" — the revision goes up, so the
// turn counts and the visitors' remembered shares start fresh. A rename or
// turning the Bucket off/on keeps the count.
export const patchAuctionBucketHandler = withTag(async (c, held) => {
  const db = c.env.DB;
  const auction = await resolveAuctionRow(db, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const bucket = await resolveBucketRow(db, auction.id, c.req.param("bucket_id") ?? "");
  if (bucket === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const now0 = held && await bucketNow(db, auction.id, bucket, held);

  const errors: FieldErrors = {};
  let name = bucket.name;
  if (body["name"] !== undefined) name = validateName(body["name"], "name", "Bucket", errors) ?? name;
  let conditionsJson = bucket.conditions_json;
  let hash = bucket.conditions_hash;
  let conditionsChanged = false;
  if (body["conditions_json"] !== undefined || body["conditions"] !== undefined) {
    const { conditions, error } = validateConditions(body["conditions_json"] ?? body["conditions"]);
    if (error !== null) errors["conditions_json"] = error;
    else {
      const next = conditionsHash(conditions);
      conditionsChanged = next !== conditionsHash(parseStoredConditions(bucket.conditions_json));
      conditionsJson = JSON.stringify(conditions);
      hash = next;
    }
  }
  let enabled = bucket.enabled;
  if (body["enabled"] !== undefined) {
    const t = readToggle(body["enabled"]);
    if (t === null) errors["enabled"] = "enabled must be a boolean";
    else enabled = t ? 1 : 0;
  }
  const shares = body["shares"] !== undefined ? validateShares(body["shares"], errors) : null;
  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);

  // #11 (C2): the last Bucket can't take conditions or be turned off.
  const siblings = (
    await db
      .prepare("SELECT id, conditions_json, enabled FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC")
      .bind(auction.id)
      .all<{ id: number; conditions_json: string; enabled: number }>()
  ).results ?? [];
  const after = siblings.map((b) => (b.id === bucket.id ? { conditions_json: conditionsJson, enabled } : b));
  if (lastBucketError(after) !== null) return lastBucketRefused(c);

  const now = nowSeconds();
  const statements: D1PreparedStatement[] = [];
  let sharesChanged = false;
  let sharesStored = true;
  if (shares !== null) {
    const current = ((
      await db
        .prepare(`SELECT ${SHARE_COLUMNS.join(", ")} FROM leadgen_auction_bucket_shares WHERE bucket_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC`)
        .bind(bucket.id)
        .all<ShareRow>()
    ).results ?? []) as ShareRow[];
    const byPublic = new Map(current.map((s) => [s.public_id, s]));
    for (const s of shares) {
      if (s.public_id !== null && !byPublic.has(s.public_id)) {
        return c.json({ error: "Validation failed", fields: { shares: "A listed share is not part of this Bucket." } }, 400);
      }
    }
    const storedSettings = new Map(current.map((s) => [s.public_id, shareSettingsOf(s)]));
    const settings = await resolveShareSettings(db, auction, shares, storedSettings, current[0] ? shareSettingsOf(current[0]) : null, errors);
    for (const [i, share] of shares.entries()) {
      const ms = settings[i]!.timeout_ms;
      if (!share.public_id || storedSettings.get(share.public_id)?.timeout_ms === ms) continue;
      const wait = await checkWaterfallWait(db, auction.id, ms, share.public_id);
      if (wait) errors[`shares[${i}].timeout_ms`] = wait;
    }
    if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
    // A share that was added has no id in the window yet: it is told by its place and its values.
    sharesStored = shares.length === current.length && shares.every((s, i) => {
      const old = current[i]!;
      return (s.public_id === null || s.public_id === old.public_id) && s.name === old.name &&
        bpOf(s.share_pct) === bpOf(Number(old.share_pct)) && sameSettings(shareSettingsOf(old), settings[i]!);
    });
    const kept = new Set(shares.map((s) => s.public_id).filter((id): id is string => id !== null));
    for (const s of current) {
      if (!kept.has(s.public_id)) {
        sharesChanged = true;
        statements.push(db.prepare("UPDATE leadgen_auction_bucket_shares SET deleted_at = ? WHERE id = ?").bind(now, s.id));
      }
    }
    shares.forEach((s, i) => {
      const next = settings[i]!;
      if (s.public_id === null) {
        sharesChanged = true;
        statements.push(
          insertShareStatement(db, { public_id: mintPublicId("auction_share"), name: s.name, share_pct: s.share_pct, position: i + 1, settings: next }, { id: bucket.id }, now),
        );
        return;
      }
      const old = byPublic.get(s.public_id)!;
      if (bpOf(Number(old.share_pct)) !== bpOf(s.share_pct)) sharesChanged = true;
      // A settings-only change keeps the turn count (no revision bump).
      if (old.name !== s.name || bpOf(Number(old.share_pct)) !== bpOf(s.share_pct) || old.position !== i + 1 || !sameSettings(shareSettingsOf(old), next)) {
        statements.push(
          db
            .prepare(`UPDATE leadgen_auction_bucket_shares SET name = ?, share_pct = ?, position = ?, ${SHARE_SETTING_KEYS.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
            .bind(s.name, s.share_pct, i + 1, ...SHARE_SETTING_KEYS.map((k) => next[k]), old.id),
        );
      }
    });
  }
  if (held && now0?.item) {
    const sent = new Set(Object.keys(body).filter((key) => body[key] !== undefined).map((key) => (key === "conditions_json" ? "conditions" : key)));
    // A share's settings count as sent when all of them came, or when this window added the share.
    now0.item.shares.forEach((s, i) => {
      const own = shares?.[i];
      const settings = own?.settings as Record<string, unknown> | undefined;
      if (own && (own.public_id === null || (settings && SHARE_SETTING_KEYS.every((key) => settings[key] !== undefined)))) sent.add(s.public_id);
    });
    const same = sharesStored && name === bucket.name && !conditionsChanged && enabled === bucket.enabled;
    const done = held.answer(same, takeSent(held.tag, now0.tag, sent), { ...now0.item, count_restarted: false });
    if (done) return done;
  }
  const restart = conditionsChanged || sharesChanged;
  statements.unshift(
    db
      .prepare(
        `UPDATE leadgen_auction_buckets
            SET name = ?, conditions_json = ?, conditions_hash = ?, enabled = ?, revision = revision + ?, updated_at = ?
          WHERE id = ?`,
      )
      .bind(name, conditionsJson, hash, enabled, restart ? 1 : 0, now, bucket.id),
  );
  if (now0) statements.unshift(...now0.checks);
  try {
    await db.batch(statements);
  } catch (error) {
    if (held && lostRace(error)) throw error;
    return c.json({ error: "Couldn't save. Nothing was changed. Try again." }, 500);
  }
  const items = await readBuckets(db, auction.id);
  const updated = items.find((b) => b.id === bucket.id);
  if (updated === undefined) return c.json({ error: "Update failed" }, 500);
  return c.json({ ...updated, count_restarted: restart });
});

// ---------------------------------------------------------------------------
// PUT /auctions/:id/buckets/order — { order: [bucket public ids, first → last] }
// ---------------------------------------------------------------------------
export const orderAuctionBucketsHandler = withTag(async (c, held) => {
  const db = c.env.DB;
  const auction = await resolveAuctionRow(db, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const order = body["order"];
  const live = await readBuckets(db, auction.id);
  const shown = held && await bucketOrderTag(live);
  if (held && shown) held.is(shown);
  const liveIds = new Set(live.map((b) => b.public_id));
  if (
    !Array.isArray(order) ||
    order.length !== live.length ||
    new Set(order).size !== order.length ||
    !order.every((id) => typeof id === "string" && liveIds.has(id))
  ) {
    return c.json({ error: "Validation failed", fields: { order: "List every Bucket of this Auction once, in the new order." } }, 400);
  }
  // #11 (C2): the Bucket that ends up last must catch everyone else.
  const byId = new Map(live.map((b) => [b.public_id, b]));
  const ordered = (order as string[]).map((id) => {
    const b = byId.get(id)!;
    return { conditions_json: JSON.stringify(b.conditions_json), enabled: b.enabled };
  });
  if (lastBucketError(ordered) !== null) return lastBucketRefused(c);
  const now = nowSeconds();
  const statements = (order as string[]).map((id, i) =>
    db
      .prepare("UPDATE leadgen_auction_buckets SET position = ?, updated_at = ? WHERE public_id = ? AND auction_id = ? AND deleted_at IS NULL")
      .bind(i + 1, now, id, auction.id),
  );
  if (held && shown) {
    const done = held.answer((order as string[]).every((id, i) => live[i]!.public_id === id), shown, { items: live });
    if (done) return done;
    statements.unshift(unchanged(db, `(SELECT json_group_array(public_id) FROM (SELECT public_id FROM leadgen_auction_buckets
      WHERE auction_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC)) IS ?`, [auction.id, JSON.stringify(live.map((b) => b.public_id))]));
  }
  try {
    if (statements.length > 0) await db.batch(statements);
  } catch (error) {
    if (held && lostRace(error)) throw error;
    return c.json({ error: "Couldn't save. Nothing was changed. Try again." }, 500);
  }
  return c.json({ items: await readBuckets(db, auction.id) });
});

// ---------------------------------------------------------------------------
// DELETE /auctions/:id/buckets/:bucket_id — soft delete (the Bucket and its
// shares). Their rules stay in the database untouched, and unused.
// ---------------------------------------------------------------------------
export const deleteAuctionBucketHandler = withTag(async (c, held) => {
  const db = c.env.DB;
  const auction = await resolveAuctionRow(db, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const bucket = await resolveBucketRow(db, auction.id, c.req.param("bucket_id") ?? "");
  if (bucket === null) return c.json({ error: "Not Found" }, 404);
  const now0 = held && await bucketNow(db, auction.id, bucket, held);
  const done = held && now0?.item && held.answer(false, now0.tag, now0.item);
  if (done) return done;
  // #11 (C2): the last Bucket can't be removed, nor can a Bucket whose removal
  // would leave a Bucket with conditions (or turned off) last.
  const remaining = (
    await db
      .prepare("SELECT conditions_json, enabled FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL AND id <> ? ORDER BY position ASC, id ASC")
      .bind(auction.id, bucket.id)
      .all<{ conditions_json: string; enabled: number }>()
  ).results ?? [];
  if (lastBucketError(remaining) !== null) return lastBucketRefused(c);
  const now = nowSeconds();
  try {
    await db.batch([
      ...(now0?.checks ?? []),
      db.prepare("UPDATE leadgen_auction_buckets SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(now, now, bucket.id),
      db.prepare("UPDATE leadgen_auction_bucket_shares SET deleted_at = ? WHERE bucket_id = ? AND deleted_at IS NULL").bind(now, bucket.id),
    ]);
  } catch (error) {
    if (held && lostRace(error)) throw error;
    return c.json({ error: "Couldn't delete. Nothing was changed. Try again." }, 500);
  }
  return c.json({ id: bucket.id, public_id: bucket.public_id, deleted: true });
});
