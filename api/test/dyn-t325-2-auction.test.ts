// T325.1 After 3: two windows on one auction. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, hit, lost, named, note, older, open, planted, rest, survey, together, trial, world, yes, type Page, type Row, type World } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

const edit = (w: World) => `${EDITOR}/admin/leadgen/auction/${w.auction}/edit`, saveTop = (p: Page) => hit(p, /^Save$/);
const tab = (name: string) => async (p: Page) => { const all = named(p, name); await all.nth(await all.count() - 1).click(); await rest(p); };
const A = { url: edit, auction: true }, BUCKETS = ["leadgen_auction_buckets", "leadgen_auction_bucket_shares", "leadgen_auction_share_settings"];
const inPanel = (p: Page) => p.locator('[role=tabpanel], .insp-panel, main').filter({ visible: true }).last();
const settings: Row = { ...A, name: "settings", tables: ["leadgen_auctions"], ready: tab("Settings"), press: saveTop,
  type: async (p, n) => { const f = inPanel(p).locator('input[type=number], input[type=text], input:not([type]), textarea').filter({ visible: true }).first(); await f.fill(await f.getAttribute("type") === "number" ? String(n) : "Leads split " + n); return f; } };
const offers: Row = { ...A, name: "offers", tables: ["leadgen_auction_offers"], once: true, ready: tab("Offers"), press: saveTop, type: async (p, n) => { await hit(p, /^(Remove|✕|×)|^Remove/, n === 1 ? 0 : 1); } };
const bucket: Row = { ...A, name: "bucket, change", tables: BUCKETS, ready: async p => { await tab("Who goes where")(p); await p.locator("[data-bucket-edit]").filter({ visible: true }).first().click(); await p.locator("#lg-bk-name").waitFor(); },
  type: async (p, n) => { if (!await p.locator("#lg-bk-name").isVisible()) await bucket.ready(p, w); await p.locator("#lg-bk-name").fill("Owners " + n); return p.locator("#lg-bk-name"); }, press: p => p.locator("#lg-bk-save").click() };
const share: Row = { ...bucket, name: "a share of a bucket", type: async (p, n) => { if (!await p.locator("#lg-bk-name").isVisible()) await bucket.ready(p, w); const s = p.locator("[data-bk-share-pct]").filter({ visible: true }); await s.nth(0).fill(String(20 + n)); await s.nth(1).fill(String(80 - n)); return s.nth(0); } };
const shareSettings: Row = { ...bucket, name: "a share's settings", type: async (p, n) => { if (!await p.locator("#lg-bk-name").isVisible()) await bucket.ready(p, w);
  const f = p.locator("[data-bk-share-row] input[type=number]:not([data-bk-share-pct]), [data-bk-share-row] ~ * input[type=number], #lg-bk-form input[type=number]:not([data-bk-share-pct])").filter({ visible: true }).first();
  if (!await f.count()) { await p.locator("[data-bk-share-open]").filter({ visible: true }).first().click(); await rest(p); await survey(p, "share-settings", false); } await f.fill(String(n)); return f; } };
const inBuckets = (name: string, what: RegExp, there: Record<string, unknown>, nth = 0): Row => ({ ...A, name, tables: BUCKETS, once: true, ready: tab("Who goes where"), press: async p => { await hit(p, what, nth); await yes(p, /^(Delete|Yes|Turn off|Disable|Switch off)/); },
  there: async w => { const b = w.rows("SELECT public_id, name FROM leadgen_auction_buckets ORDER BY id"); if (there.order) return w.s.send("PUT", `/auctions/${w.auction}/buckets/order`, { order: b.map(x => x.public_id).reverse() }); return w.s.send("PATCH", `/auctions/${w.auction}/buckets/${b[0]!.public_id}`, { name: "Elsewhere " + Math.floor(Math.random() * 1000) }); } });
const look: Row = { ...A, name: "card look", tables: ["leadgen_auctions", "leadgen_auction_banners"], ready: tab("Card look"), press: saveTop, type: async (p, n) => { const f = inPanel(p).locator('input[type=text], input:not([type]), textarea').filter({ visible: true }).first(); await f.fill("Look " + n); return f; } };
const inRules = (name: string, button: RegExp, change: boolean): Row => ({ name, auction: true, once: !change, tables: ["leadgen_funnel_rules"], url: w => edit(w) + "?tab=rules&screen=scr-funnel-offer-rules",
  ready: async p => { await p.locator("#lg-frr-quote").waitFor(); await p.locator("#lg-frr-quote").selectOption(w.q.id); await rest(p); await p.locator("#lg-frr-funnel").selectOption({ label: "East" }); await rest(p); await p.locator("#lg-frr-variant").selectOption({ label: "A" }); await rest(p); await p.locator("[data-frr-row]").filter({ visible: true }).first().waitFor(); },
  type: change ? async (p, n) => { if (!await p.locator("#lg-frr-name").isVisible()) { await hit(p.locator("[data-frr-row]").filter({ visible: true }).first(), /^Edit$/); await p.locator("#lg-frr-name").waitFor(); await rest(p); } await p.locator("#lg-frr-name").fill("Winter " + n); return p.locator("#lg-frr-name"); } : undefined,
  press: async p => { if (change) return hit(p.locator("#lg-frr-modal"), button); await hit(p.locator("[data-frr-row]").filter({ visible: true }).first(), button); await yes(p, /^(Delete|Yes)/); },
  there: async w => w.s.send("PATCH", `/variants/${w.q.variant}/rules/${w.rows("SELECT r.public_id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? ORDER BY r.priority", w.q.variant)[0]!.public_id}`, { rule_name: "There " + Math.floor(Math.random() * 1000) }) });
const ROWS: Row[] = [settings, look, bucket, share, shareSettings, inRules("rule, change", /^Save/, true), inRules("rule, switch", /^(Disable|Enable)$/, false), inBuckets("order of the buckets", /down|▼|↓/i, { order: true }),
  inBuckets("bucket, switch", /^(On|Off|Enabled|Disabled|Disable|Turn off|Switch off)$/, {}), offers, inBuckets("bucket, delete", /^(Delete|Remove)/, {}), inRules("rule, delete", /^Delete$/, false)];

for (const width of [390, 1280]) describe(width + "px", () => {
  it("opens every screen of the auction", () => trial("open auction " + width, async (_add, step) => {
    const { p } = await open(w, width, `${EDITOR}/admin/leadgen/auction/${w.auction}/edit`);
    await survey(p, "auction-" + width);
    for (const tab of ["Offers", "Who goes where", "Settings", "Card look", "List"]) await step(tab, async () => {
      const all = named(p, tab), n = await all.count(); if (!n) throw new Error("no tab " + tab); await all.nth(n - 1).click(); await rest(p); await survey(p, `auction-${tab.replace(/ /g, "-")}-${width}`);
      if (tab === "Who goes where") for (const press of ["Edit", "Settings"]) await step("bucket " + press, async () => { const e = named(p.locator("main, body").first(), press); note("inventory.txt", press + " in buckets: " + await e.count());
        if (press === "Edit" && await e.count()) { await e.first().click(); await rest(p); await survey(p, "bucket-edit-" + width); } });
    });
    await step("Offer rules", async () => { await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`); await rest(p);
      await p.locator("#lg-frr-quote").selectOption(w.q.id); await rest(p); await survey(p, "offer-rules-" + width);
      for (const name of ["Rule", "Rules"]) if (await named(p, name).count()) { await named(p, name).last().click(); await rest(p); await survey(p, `offer-rules-${name}-${width}`); } });
  }), 170_000);
  it("planted faults", async () => { await planted(w, width, settings, "After 3 (settings)"); await planted(w, width, bucket, "After 3 (bucket)"); }, 170_000);
  for (const r of ROWS) it("older window: " + r.name, () => trial(`older ${r.name} ${width}`, (add, step) => older(w, width, r, add, step)), 170_000);
  for (const r of [settings, bucket, look]) it("lost answers: " + r.name, () => trial(`lost ${r.name} ${width}`, (add, step) => lost(w, width, r, add, step)), 170_000);
  it("the same moment: settings", () => trial("moment settings " + width, add => together(w, width, settings, add)), 170_000);
});
