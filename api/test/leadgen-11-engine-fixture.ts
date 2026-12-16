// Ticket #11 A-engine: a small world for the engine tests — a node:sqlite D1
// with every migration (0097 included), real offer / auction / Bucket / share /
// rule rows, partners answered by a stubbed fetch, and runAuction run exactly
// as the live route runs it (loadAuctionBundle → runAuction), dry run.
// Not a test file itself (vitest runs *.test.ts only).

import { vi } from "vitest";
import type { AuctionShareSettings } from "../src/leadgen/auction-buckets";
import { mintPublicId } from "../src/leadgen/ids";
import { loadAuctionBundle, runAuction, type AuctionBundle, type AuctionFunnelRule, type RunAuctionInput, type RunAuctionResult } from "../src/public/leadgen/auction/engine";
import type { LeadgenAuctionRow } from "../src/admin/leadgen/db-types";
import { attachOffer, carrierBody, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer, stubLeadgenFetch, type SeedAuctionOpts } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Today's create defaults (auctions-handlers.ts:356-371) = the 0097 column defaults.
export const DEFAULT_SHARE: AuctionShareSettings = {
  timeout_ms: 2500,
  winner_logic: "highest_bid",
  floor_type: "percentage_of_max",
  floor_value: 10,
  floor_counts: "all",
  mixed_payout_warn: 1,
  multi_offer: "disabled",
  surface_static_bid_offers: 1,
  show_at_most: 5,
  per_offer_at_most: 3,
  backfill: "disabled",
  backfill_trigger: "on_slot_exhaustion",
  backfill_source_offer_id: null,
};

export type Carrier = { name: string; bid: number };
export interface PartnerReply {
  carriers: Carrier[];
  delayMs?: number;
}

export interface World {
  sqlite: SqliteDb;
  bindings: ReturnType<typeof env>;
  auction: LeadgenAuctionRow;
  // A partner (calls the provider, bids in its reply). Returns ids.
  partner(name: string, reply: PartnerReply): { id: number; public_id: string };
  // A fixed-price offer (no request): one card at `bid`, named `brand`.
  fixed(brand: string, bid: number): { id: number; public_id: string };
  reply(publicId: string, reply: PartnerReply): void;
  setAuction(cols: Record<string, unknown>): void;
  bucket(name: string, opts: { conditions?: unknown; position: number; enabled?: boolean; revision?: number }): number;
  share(bucketId: number, pct: number, settings?: Partial<AuctionShareSettings>, position?: number): { id: number; public_id: string };
  rule(shareId: number | null, rule: {
    rule_level: "offer" | "carrier" | "tier";
    action: string;
    target_offer_id?: number | null;
    carrier_match?: { carrier_keys?: string[]; carrier_names?: string[] } | null;
    conditions?: unknown;
    strictly_override?: 0 | 1;
    priority?: number;
    tiers?: Array<{ offer_ids: number[] }>;
  }): string;
  run(opts?: {
    answers?: Record<string, unknown>;
    visitor?: string;
    input?: Partial<RunAuctionInput>;
    bundle?: (b: AuctionBundle) => AuctionBundle;
  }): Promise<RunAuctionResult & { calls: string[] }>;
  close(): void;
}

export function makeWorld(auctionOpts: SeedAuctionOpts = {}): World {
  const sqlite = createDb();
  const bindings = env(sqlite);
  const auction = seedAuction(sqlite, auctionOpts);
  const replies = new Map<string, PartnerReply>();
  const endpoints = new Map<string, string>();
  let order = 0;
  let calls: string[] = [];
  stubLeadgenFetch(async (url) => {
    const publicId = endpoints.get(url) ?? "";
    calls.push(publicId);
    const r = replies.get(publicId) ?? { carriers: [] };
    if (r.delayMs !== undefined) await new Promise((res) => setTimeout(res, r.delayMs));
    return new Response(carrierBody(r.carriers), { status: 200 });
  });

  const world: World = {
    sqlite,
    bindings,
    auction,
    partner(name, reply) {
      const o = seedAuctionOffer(sqlite);
      const url = `https://provider.example/${o.offer_public_id}`;
      sqlite.prepare("UPDATE leadgen_offers SET endpoint_production = ?, offer_name = ?, provider = ? WHERE id = ?").run(url, name, name, o.offer_id);
      attachOffer(sqlite, auction.id, o, order++);
      endpoints.set(url, o.offer_public_id);
      replies.set(o.offer_public_id, reply);
      return { id: o.offer_id, public_id: o.offer_public_id };
    },
    fixed(brand, bid) {
      const o = seedAuctionOffer(sqlite);
      sqlite
        .prepare("UPDATE leadgen_offers SET calls_provider_api = 0, bid_source = 'static', offer_type = 'cpl', static_bid_value = ?, provider = ?, offer_name = ? WHERE id = ?")
        .run(bid, brand, brand, o.offer_id);
      attachOffer(sqlite, auction.id, o, order++);
      return { id: o.offer_id, public_id: o.offer_public_id };
    },
    reply(publicId, reply) {
      replies.set(publicId, reply);
    },
    setAuction(cols) {
      const keys = Object.keys(cols);
      sqlite.prepare(`UPDATE leadgen_auctions SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((k) => cols[k]), auction.id);
    },
    bucket(name, opts) {
      const publicId = mintPublicId("auction_bucket");
      sqlite
        .prepare("INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, position, enabled, revision) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(publicId, auction.id, name, JSON.stringify(opts.conditions ?? { groups: [] }), opts.position, opts.enabled === false ? 0 : 1, opts.revision ?? 1);
      return (sqlite.prepare("SELECT id FROM leadgen_auction_buckets WHERE public_id = ?").get(publicId) as { id: number }).id;
    },
    share(bucketId, pct, settings = {}, position = 0) {
      const s = { ...DEFAULT_SHARE, ...settings };
      const publicId = mintPublicId("auction_share");
      const cols = Object.keys(s) as Array<keyof AuctionShareSettings>;
      sqlite
        .prepare(
          `INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position, ${cols.join(", ")})
           VALUES (?, ?, ?, ?, ?, ${cols.map(() => "?").join(", ")})`,
        )
        .run(publicId, bucketId, `Share ${pct}`, pct, position, ...cols.map((c) => s[c]));
      return { id: (sqlite.prepare("SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = ?").get(publicId) as { id: number }).id, public_id: publicId };
    },
    rule(shareId, r) {
      const publicId = mintPublicId("auction_rule");
      sqlite
        .prepare(
          `INSERT INTO leadgen_auction_rules
             (public_id, auction_id, rule_level, target_offer_id, action, conditions_json, conditions_hash, carrier_match_json,
              strictly_override, priority, enabled, share_id, tiers_json)
           VALUES (?, ?, ?, ?, ?, ?, 'h', ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          publicId,
          auction.id,
          r.rule_level,
          r.target_offer_id ?? null,
          r.action,
          JSON.stringify(r.conditions ?? { groups: [] }),
          r.carrier_match === undefined || r.carrier_match === null ? null : JSON.stringify(r.carrier_match),
          r.strictly_override ?? 0,
          r.priority ?? 100,
          shareId,
          r.tiers === undefined ? null : JSON.stringify({ tiers: r.tiers }),
        );
      return publicId;
    },
    async run(opts = {}) {
      calls = [];
      const row = sqlite.prepare("SELECT * FROM leadgen_auctions WHERE id = ?").get(auction.id) as unknown as LeadgenAuctionRow;
      const visitor = opts.visitor ?? "visitor-1";
      let bundle = await loadAuctionBundle(bindings.DB, row, null, { visitorKey: visitor });
      if (opts.bundle !== undefined) bundle = opts.bundle(bundle);
      const result = await runAuction(
        bindings,
        {
          resolved: makeResolved(),
          bundle,
          environment: "production",
          binding: NO_BINDING,
          session_id: visitor,
          raw_answers: {},
          normalizedAnswersOverride: opts.answers ?? {},
          clicked: [],
          mintId: (() => {
            let n = 0;
            return () => `01TEST${String(++n).padStart(20, "0")}`;
          })(),
          now: 1_800_000_000_000,
          ...(opts.input ?? {}),
        },
        { dryRun: true },
      );
      return { ...result, calls: [...calls] };
    },
    close() {
      vi.unstubAllGlobals();
      sqlite.close();
    },
  };
  return world;
}

// The shown cards as "offer:carrier_key", in slot order.
export function cards(r: RunAuctionResult): string[] {
  return r.banners.map((b) => `${b.offer_public_id}:${b.carrier_key}`);
}

export function keys(r: RunAuctionResult): string[] {
  return r.banners.map((b) => b.carrier_key);
}

// An "After the offer is shown" funnel rule (F11), in the loaded runtime shape.
export function afterRule(targetOfferId: number, redirectPct: number): AuctionFunnelRule {
  return {
    public_id: mintPublicId("funnel_rule"),
    rule_type: "redirect_direct_offer",
    conditions: { groups: [] },
    target_offer_id: targetOfferId,
    target_section_id: null,
    redirect_url: null,
    redirect_url_allowlisted: 0,
    priority: 1,
    enabled: 1,
    redirect_pct: redirectPct,
    redirect_show_seconds: 5,
    redirect_display: "banner",
  };
}
