import { sha256Hex } from "../../leadgen/meta-hash";
import type { AuctionBucketApi } from "./auction-buckets-handlers";
import type { LeadgenAuctionApi, LeadgenAuctionRuleApi } from "./db-types";
import type { AdminContext } from "./offers-handlers";
import { recordTag } from "./record-etag";
import { CHANGED_ELSEWHERE } from "./save-fetch";

// An auction in two windows: every Save sends the tag of the record its window showed.
// The tags are made from what the API answers, so the page and the server make the same ones.

// The settings are saved one by one, so their tag has a part for each.
const SETTINGS = [
  "auction_name", "quote_id", "funnel_id", "funnel_variant_id", "banner_design_id", "render_mode",
  "carrier_normalization_version", "banner_config_json", "status", "dynamic_cards", "click_behavior",
] as const;

export async function settingsTag(auction: LeadgenAuctionApi): Promise<string> {
  const values = { ...auction, click_behavior: auction.click_behavior ?? "keep" } as unknown as Record<string, unknown>;
  const parts = await Promise.all(SETTINGS.map(async key => (await sha256Hex(JSON.stringify(values[key] ?? null))).slice(0, 16)));
  return `"a-${parts.join(".")}"`;
}

// The settings their tag was made of, for the page's fields.
export function shownSettings(auction: LeadgenAuctionApi): Record<string, unknown> {
  const values = { ...auction, click_behavior: auction.click_behavior ?? "keep" } as unknown as Record<string, unknown>;
  return Object.fromEntries(SETTINGS.map(key => [key, values[key]]));
}

const partsOf = (tag: string) => tag.replace(/^(?:W\/)?"a-|"$/g, "").split(".");

// The held tag with the parts of what this request sent taken from another one. The rest stays as the window showed it.
export function takeSettings(held: string, from: string, body: Record<string, unknown>): string {
  const next = partsOf(from);
  return `"a-${partsOf(held).map((part, i) => (body[SETTINGS[i]!] === undefined ? part : next[i])).join(".")}"`;
}

interface TaggedOffer { offer_placement_id: number; static_order: number | null; static_bid_override: number | null; enabled: unknown }
export function offersTag(offers: readonly TaggedOffer[]): Promise<string> {
  return recordTag(offers
    .map(o => [o.offer_placement_id, o.static_order ?? null, o.static_bid_override ?? null, o.enabled ? 1 : 0] as const)
    .sort((a, b) => a[0] - b[0]));
}

// A rule and a bucket are refused as a whole, but a Save may send only some of their fields (a switch, a share's settings).
// So their tag names a part for each field.
async function namedTag(values: Record<string, unknown>): Promise<string> {
  const parts = await Promise.all(Object.entries(values).map(async ([key, value]) => `${key}:${(await sha256Hex(JSON.stringify(value ?? null))).slice(0, 16)}`));
  return `"p-${parts.join(".")}"`;
}
export function ruleTag(rule: LeadgenAuctionRuleApi): Promise<string> {
  const { conditions_hash: _, ...values } = rule;
  return namedTag(values);
}
export const bucketTag = (b: AuctionBucketApi): Promise<string> =>
  namedTag({
    name: b.name, conditions: b.conditions_json, enabled: b.enabled, shares: b.shares.map(s => [s.public_id, s.name, s.share_pct]),
    ...Object.fromEntries(b.shares.map(s => [s.public_id, s.settings])),
  });

// After 'stored already' a window holds only what it sent as stored now: another window's change of any other field stays foreign to it.
export function takeSent(held: string, from: string, sent: ReadonlySet<string>): string {
  const split = (tag: string) => tag.replace(/^(?:W\/)?"p-|"$/g, "").split(".").map(part => part.split(":") as [string, string]);
  const shown = new Map(split(held));
  return `"p-${split(from).map(([key, hash]) => `${key}:${sent.has(key) ? hash : shown.get(key) ?? ""}`).join(".")}"`;
}

const RULE_FIELDS: Record<string, string> = { conditions: "conditions_json", carrier_match: "carrier_match_json", tier_offer_ids: "tiers" };
export function sentRule(body: Record<string, unknown>, rule: { rule_level: string; action: string }): Set<string> {
  const sent = new Set(Object.keys(body).filter(key => body[key] !== undefined).map(key => RULE_FIELDS[key] ?? key));
  if (!sent.has("rule_level") || !sent.has("action")) return sent;
  // The level and the action empty the fields they have no use for.
  const waterfall = rule.action === "waterfall";
  const tier = rule.rule_level === "tier";
  if (waterfall || tier) sent.add("target_offer_id"); else sent.add("tiers");
  if (waterfall) sent.add("strictly_override");
  if (rule.rule_level !== "carrier") sent.add("carrier_match_json");
  return sent;
}
export const bucketOrderTag = (buckets: ReadonlyArray<{ public_id: string }>): Promise<string> => recordTag(buckets.map(b => b.public_id));
export const bannerTag = (b: { mode: unknown; field_map_json: unknown; banner_config_json: unknown }): Promise<string> =>
  recordTag([b.mode, b.field_map_json, b.banner_config_json]);

export class Held {
  stale = false;
  constructor(private c: AdminContext, readonly tag: string, private asksOnly: boolean) {}
  is(current: string): void { this.stale = this.tag.replace(/^W\//, "") !== current; }
  // Just before the write. A request that asks only, or whose values are stored already, writes nothing.
  answer(alreadyStored: boolean, current: string, stored: object): Response | null {
    if (this.stale && !alreadyStored) return elsewhere(this.c);
    if (!this.stale && !this.asksOnly) return null;
    this.c.header("ETag", current);
    return this.c.json(stored);
  }
}

function elsewhere(c: AdminContext): Response {
  return c.json({ error: CHANGED_ELSEWHERE }, 412);
}

// First in the batch of a tagged write: D1 undoes the whole batch when a statement fails.
export function unchanged(db: D1Database, condition: string, values: readonly unknown[]): D1PreparedStatement {
  return db.prepare(`SELECT json(CASE WHEN ${condition} THEN '1' ELSE 'changed elsewhere' END)`).bind(...values);
}
export function rowUnchanged(db: D1Database, table: string, row: { id: number }, except: readonly string[] = []): D1PreparedStatement {
  const columns = Object.entries(row).filter(([key]) => key !== "updated_at" && !except.includes(key));
  return unchanged(db, `EXISTS (SELECT 1 FROM ${table} WHERE ${columns.map(([key]) => `${key} IS ?`).join(" AND ")})`, columns.map(([, value]) => value));
}
export const lostRace = (error: unknown): boolean => /malformed JSON/i.test(String(error));

export function withTag(handler: (c: AdminContext, held: Held | null) => Promise<Response>): (c: AdminContext) => Promise<Response> {
  return async c => {
    const tag = c.req.header("If-Match")?.trim();
    if (tag === undefined || tag === "*") return handler(c, null);
    for (let turn = 0; turn < 5; turn++) {
      const held = new Held(c, tag, c.req.header("X-Check-Only") === "1");
      try {
        const reply = await handler(c, held);
        const refused = reply.status === 400 || reply.status === 409;
        // Deleted in another window: only a Delete has what it wanted.
        return (held.stale && refused) || (reply.status === 404 && c.req.method !== "DELETE") ? elsewhere(c) : reply;
      } catch (error) {
        if (!lostRace(error)) throw error;
      }
    }
    return elsewhere(c);
  };
}

// In the page: sendTagged takes the place of fetch. One record's requests wait for each other. After a lost answer
// the next press first asks whether that request was stored; asking writes nothing.
export const SEND_TAGGED = `
  var tags = {};
  try { tags = JSON.parse(byId('lg-auction-tags').textContent) || {}; } catch (e) { tags = {}; }
  var lostSends = {};
  var tagTurns = {};
  // A pressed button is off while its request runs, so it loses the focus: after a refusal it has it again.
  function focusBack(button, tries) {
    if (button.disabled && tries) { setTimeout(function () { focusBack(button, tries - 1); }, 50); return; }
    if (document.activeElement === document.body) { button.focus({ preventScroll: true }); }
  }
  // A stored press reads the page again: there the same button has the focus; for a deleted record the next one's, else the add button.
  function keepFocus(button) {
    function own(name) { return '[' + name + '="' + button.getAttribute(name) + '"]'; }
    var names = ['data-bucket-toggle', 'data-bucket-edit', 'data-toggle-rule'].filter(function (name) { return button.hasAttribute(name); });
    var to = button.id ? ['#' + button.id] : names.map(own);
    if (button.hasAttribute('data-bucket-move')) { to = [own('data-bucket-move') + own('data-bucket-id'), '[data-bucket-move]' + own('data-bucket-id')]; }
    ['data-bucket-delete', 'data-delete-rule'].forEach(function (name) {
      if (!button.hasAttribute(name)) { return; }
      var all = [].slice.call(document.querySelectorAll('[' + name + ']'));
      to = all.slice(all.indexOf(button) + 1).map(function (next) { return '[' + name + '="' + next.getAttribute(name) + '"]'; });
      to.push(name === 'data-bucket-delete' ? '[data-bucket-add]' : '#lg-a-rule-add');
    });
    keepFocusOn(to);
  }
  function keepFocusOn(to) {
    try { sessionStorage.setItem('lg-auction-focus', JSON.stringify({ url: apiBase, to: to })); } catch (e) { /* no store: no focus */ }
  }
  (function () {
    var kept = null;
    try { kept = JSON.parse(sessionStorage.getItem('lg-auction-focus')); sessionStorage.removeItem('lg-auction-focus'); } catch (e) { kept = null; }
    if (!kept || kept.url !== apiBase) { return; }
    function find(tries) {
      if (document.activeElement && document.activeElement !== document.body) { return; }
      var i, node;
      for (i = 0; i < kept.to.length; i++) {
        node = document.querySelector(kept.to[i] + ':not([disabled])');
        if (node && node.getClientRects().length) { node.focus({ preventScroll: true }); return; }
      }
      if (tries) { setTimeout(function () { find(tries - 1); }, 50); }
    }
    setTimeout(function () { find(30); }, 0);
  }());
  function sendTagged(key, url, init) {
    var pressed = typeof document === 'undefined' ? null : document.activeElement;
    function send(one, asks) {
      var headers = {};
      var k;
      for (k in one.headers) { if (Object.prototype.hasOwnProperty.call(one.headers, k)) { headers[k] = one.headers[k]; } }
      if (tags[key]) { headers['If-Match'] = tags[key]; }
      if (asks) { headers['X-Check-Only'] = '1'; }
      var options = { method: one.method, credentials: 'same-origin', headers: headers };
      if (one.body !== undefined) { options.body = one.body; }
      return fetch(url, options).then(function (reply) {
        var tag = reply.ok && reply.headers && reply.headers.get('ETag');
        if (tag) { tags[key] = tag; }
        return reply;
      });
    }
    function press() {
      return send(init).then(function (reply) {
        if (reply.status >= 500) { lostSends[key] = init; } else { delete lostSends[key]; }
        return reply;
      }, function (error) { lostSends[key] = init; throw error; });
    }
    function now() {
      var lost = lostSends[key];
      if (!tags[key] || !lost || !lost.body || lost.body === init.body) { return press(); }
      return send(lost, true).then(function (reply) {
        if (reply.status === 412 || reply.status >= 500) { return reply; }
        delete lostSends[key];
        return press();
      });
    }
    var turn = (tagTurns[key] || Promise.resolve()).then(now, now);
    tagTurns[key] = turn;
    if (pressed && pressed.tagName === 'BUTTON') {
      turn.then(function (reply) { if (reply.status === 412) { setTimeout(function () { focusBack(pressed, 20); }, 50); } }, function () {});
    }
    return turn;
  }
  root.sendTagged = sendTagged;
  root.auctionApi = apiBase;
  try { root.shownRecords = JSON.parse(byId('lg-auction-shown').textContent); } catch (e) { root.shownRecords = null; }
`;
