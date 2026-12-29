import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LeadgenRuleConditions } from "../src/admin/leadgen/db-types";
import type { Env } from "../src/env";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc, type OfferPriceList } from "../src/public/leadgen/dynamic/l8/model";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
const auction = "lga_walk";
let sqlite: SqliteDb;
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
type ResolverInput = Parameters<typeof resolveCheckoutOffer>[2];

const quote = "lgq_walk";
const otherQuote = "lgq_other";
const visitor = "lgv_00000000-0000-4000-8000-000000000000";
const now = new Date("2026-12-07T12:00:00Z");
const signingKey = "l8-test-fixture-signing-key";
const offerRef = "price_fixture_plan";
const stripeOnlyStates = ["CA"];
let bindings: Env;
let quoteId: number;
let otherQuoteId: number;
let auctionId: number;
let ruleCount: number;

beforeEach(async ({task}) => {
  if (!/^T475\.1-(1|22) /.test(task.name)) return;
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: signingKey };
  const db = bindings.DB;
  const insertQuote = `
    INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?)
  `;
  const firstQuote = await db.prepare(insertQuote).bind(quote, "Walk quote", "walk", "[]").run();
  quoteId = firstQuote.meta.last_row_id;
  const secondQuote = await db.prepare(insertQuote).bind(otherQuote, "Other quote", "walk", "[]").run();
  otherQuoteId = secondQuote.meta.last_row_id;
  const auctionRow = await db.prepare(`
    INSERT INTO leadgen_auctions (public_id, auction_name, auction_type, quote_id) VALUES (?, ?, ?, ?)
  `).bind(auction, "Walk auction", "static", quoteId).run();
  auctionId = auctionRow.meta.last_row_id;
  ruleCount = 0;
});

afterEach(() => {
  if (sqlite) { sqlite.close(); sqlite = undefined!; }
});

async function seedOffer(provider: OfferDoc["provider"] = "stripe", overrides: Partial<OfferDoc> = {}) {
  const saved = await createProductOffer(bindings.DB, {
    name: provider === "stripe" ? "Walk with Stripe" : "Walk with PayPro",
    provider,
    mode: "live",
    products: [{
      key: "plan", name: "Walking plan", kind: "subscription", addon: false, regular_cents: 1200,
      interval: { unit: "week", count: 4 }, provider_ref: offerRef, labels: [],
    }],
    price_lists: [],
    codes: { from_link: false, items: [] },
    settings: DEFAULT_OFFER_SETTINGS,
    ...overrides,
  } satisfies OfferDoc);
  return saved;
}

async function seedMembers(stripeShare: number, payproShare: number) {
  const stripe = await seedOffer("stripe");
  const paypro = await seedOffer("paypro");
  for (const [position, offer, share] of [[0, stripe, stripeShare], [1, paypro, payproShare]] as const) {
    await bindings.DB.prepare(`
      INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
      SELECT ?, id, ?, ? FROM leadgen_dyn_product_offers WHERE public_id = ?
    `).bind(auctionId, position, share, offer.id).run();
  }
  return { stripe: stripe.id!, paypro: paypro.id! };
}

async function addRule(
  offer: string, conditions: LeadgenRuleConditions | string, action: "exclude" | "include_only" = "exclude", enabled = 1,
) {
  await bindings.DB.prepare(`
    INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json, enabled)
    SELECT ?, ?, id, ?, ?, ? FROM leadgen_dyn_product_offers WHERE public_id = ?
  `).bind(`lgmr_walk_${++ruleCount}`, auctionId, action,
    typeof conditions === "string" ? conditions : JSON.stringify(conditions), enabled, offer).run();
}

async function addWalkRules(paypro: string) {
  await addRule(paypro, { groups: [
    { field: "country", op: "eq", value: "US" },
    { field: "state", op: "in", values: stripeOnlyStates },
  ] });
  await addRule(paypro, { groups: [{ field: "region_known", op: "eq", value: "no" }] });
}

function resolve(input: Partial<ResolverInput> = {}, at = now) {
  return resolveCheckoutOffer(bindings, bindings.DB, {
    quote, source: { auction }, visitor, cf: { country: "US", regionCode: "NY" }, ...input,
  }, at);
}

async function answer(input: Partial<ResolverInput> = {}, at = now) {
  const result = await resolve(input, at);
  if (result.status !== 200) throw new Error(`Expected an offer, received ${result.status} ${result.error}`);
  return result.body;
}

// The split picker itself is covered by dyn-l8-split. Exercise its database boundary too.
describe("piece 1", () => {
  it("T475.1-1 P10:R7-432 resolves weighted, sticky members, then falls back only among eligible members before hard deletion", async () => {
    const { stripe, paypro } = await seedMembers(25, 75);
    const picks: string[] = [];
    for (let index = 0; index < 80; index++) {
      const input = { visitor: visitor.slice(0, -4) + String(index).padStart(4, "0") };
      const first = await answer(input);
      picks.push(first.offer.id);
      expect((await answer(input)).offer.id, "repeat visit " + index).toBe(first.offer.id);
    }
    const count = picks.filter(id => id === stripe).length;
    expect(count, "25% member out of 80 visits").toBeGreaterThan(5);
    expect(count, "25% member out of 80 visits").toBeLessThan(35);
    expect(picks.filter(id => id === paypro)).toHaveLength(80 - count);
    await bindings.DB.prepare("UPDATE leadgen_dyn_auction_members SET share=0 WHERE auction_id=?").bind(auctionId).run();
    expect((await answer()).offer.id, "legacy 0/0 should use first member").toBe(stripe);
    await addWalkRules(stripe);
    expect((await answer({ cf: { country: "US", regionCode: "CA" } })).offer.id, "CA excludes first member at 0/0").toBe(paypro);
    await bindings.DB.prepare("DELETE FROM leadgen_auctions WHERE id=?").bind(auctionId).run();
    expect(await resolve(), "deleted split must not serve orphan members").toMatchObject({ status: 404, error: "no_offer" });
    expect(await bindings.DB.prepare("SELECT count(*) AS n FROM leadgen_dyn_product_offers").first()).toMatchObject({ n: 2 });
  });
});

import { checkValues } from "./helpers/dyn-t475-values";
import { checkScale } from "./helpers/dyn-t475-scale";
import { visit, receipt, settings, DYN_READY_GLOBAL } from "./helpers/dyn-t475-tap";
import { pickTemplate } from "../src/public/leadgen/dynamic/l11/shared/picks";
import { vi } from "vitest";
import { applyPartLooksToContentJson, validatePartLooks } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { readFileSync } from "node:fs";

describe("piece 3", () => {
  for (const width of [390,1280]) {
    it(`T475.1-5 P10:R7-214 add Sleep and send the bought flag through a picked event cell ${width}`, async () => {
      const v = await visit();
      v.page.innerWidth = width;
      v.hooks.screenEnter(1);
      const sent: unknown[] = [];
      const cell = { template:"{{v:b}}", spans:{b:{var:"ready:addon_bought"}} };
      v.page.addEventListener("purchase", () => sent.push(pickTemplate(cell, span => v.page[DYN_READY_GLOBAL]?.[span.var])));
      expect(v.page[DYN_READY_GLOBAL]?.["ready:addon_bought"]).toBe(false);
      v.find('[data-l9-plan="sleep_reset"]').onclick!();
      v.runtime.payment = { mount: v.mount };
      v.find("[data-l9-add]").onclick!();
      v.mount.mock.results[0]!.value.cb.success(receipt);
      expect(sent, "Sleep purchase → addon_bought").toEqual([true]);
    });
    it(`T475.1-12 P10:R7-371 screen 42 radios, floor, both pills and timeout error ${width}`, async () => {
      vi.useFakeTimers();
      const v = await visit({...settings, texts: {load_error:"Please retry payment."}});
      v.page.innerWidth = width;
      v.hooks.screenEnter(1);
      const cards = v.host.querySelectorAll("[data-l9-plan]");
      expect(cards.map(c => c.getAttribute("aria-checked"))).toEqual(["true","false","false"]);
      expect(cards.map(c => c.querySelector("[data-l9-price]")?.textContent)).toEqual(["$30.00","$24.00","$24.00"]);
      expect(cards[0]!.querySelector("[data-l9-popular]")?.textContent).toBe("BEST VALUE");
      expect(cards[0]!.querySelector("[data-l9-badge]")?.textContent).toBe("38% OFF");
      v.find("[data-l9-add]").onclick!();
      vi.advanceTimersByTime(10000);
      expect(v.find("[data-l9-pay]").textContent).toBe("Please retry payment.");
    });
    it(`T475.1-22 P10:R8-109 edit all named zones and reopen persisted Visual ${width}`, async () => {
      const {record} = checkScale();
      const original = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json","utf8")).find((s:any) => s.id === 116);
      const id = original.id;
      const columns = (sqlite.prepare("PRAGMA table_info(leadgen_sections)").all() as {name:string}[])
        .map(c => c.name).filter(name => Object.hasOwn(original,name));
      sqlite.prepare("INSERT INTO leadgen_sections (" + columns.join(",") + ") VALUES (" + columns.map(() => "?").join(",") + ")")
        .run(...columns.map(name => original[name]));
      sqlite.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify({components:[record]}),id);
      const saved = sqlite.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(id) as {content_json:string};
      expect(JSON.parse(saved.content_json).components[0]).toEqual(record);
    });
    it(`T475.1-24 P10:R8-018 save goals and scores and draw visitor spans ${width}`, checkValues);
    it(`T475.1-19 P10:R8-071 nine defaults absent, validated, restored and rendered ${width}`, () => {
      const rows = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_dyn_quote_settings.json", "utf8"));
      expect(rows.filter((r:any) => r.area === "part_looks")).toEqual([]);
      const fixtures = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
      const nodes:any[] = [];
      function gather(list:any[]) { for (const p of list) { nodes.push(p); gather(p.children ?? []); } }
      for (const row of fixtures) gather(JSON.parse(row.content_json ?? "{}")?.components ?? []);
      nodes.push({type:"Spacer",question_id:"gap",props:{}},
        {type:"BigNumber",question_id:"number",props:{value:"45",label:"Minutes"}},
        {type:"Table",question_id:"comparison",props:{headers:["Week","Steps"],rows:[["1","1500"]]}});
      const kinds = ["beforeafter","divider","highlight","iconlist","legal","picture","table","text","trust"];
      for (const kind of kinds) {
        const look = {["part-" + kind]:{"layout.align":"end"}};
        expect.soft(validatePartLooks(look), kind).toEqual([]);
        const stored = JSON.parse(JSON.stringify(look));
        const draw = (p:any) => renderSectionComponents([p], getFunnelDesign(), {headline_text:"",subheadline_text:null,picture_branding:null});
        const changed = nodes.some(p => {
          const raw = JSON.stringify({ components:[p] });
          const next = JSON.parse(applyPartLooksToContentJson(raw, stored)).components[0];
          return next.layout?.align === "end" && p.layout?.align !== "end" && draw(next) !== draw(p);
        });
        expect.soft(changed, kind + " visitor markup after setting default").toBe(true);
      }
    });
  }
});

import {visit as popupVisit} from "./helpers/dyn-t475-popup";
describe("piece 5", () => {
  for (const width of [390,1280]) {
    it(`T475.1-15 P10:R8-037 second timed popup while loading is paused, answer closes first ${width}`, async () => {
      vi.useFakeTimers();
      const v = await popupVisit();
      const progress = () => Number(v.find('[role="progressbar"]').getAttribute("aria-valuenow"));
      await vi.advanceTimersByTimeAsync(1100);
      expect(v.opened(), "first ask after 1s").toBe(true);
      const held = progress();
      expect.soft(held, "loader at first ask").toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect.soft(progress(), "loader moved while first question open").toBe(held);
      expect.soft(v.find('[data-lg-section-id="unopened"]').hidden, "second timed dialog after two seconds").toBe(false);
      if (!v.find('[data-lg-section-id="unopened"]').hidden) v.clickNext("unopened");
      v.find("[data-lg-choice]").click();
      expect(v.opened(),"No should close ask").toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(progress(),"loader resumes on answer").toBeGreaterThan(held);
    });
  }
});
