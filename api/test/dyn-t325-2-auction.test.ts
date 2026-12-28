// T325.1 After 3: two windows on one auction. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { stands, both, EDITOR, heard, hit, LINE, lost, lostThen, onPressed, named, note, older, open, planted, rest, survey, together, trial, world, yes, type Page, type Pair, type Row, type Then, type World, PRESS } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

const edit = (w: World) => `${EDITOR}/admin/leadgen/auction/${w.auction}/edit`, saveTop = (p: Page) => hit(p, /^Save$/);
const tab = (name: string) => async (p: Page) => { const all = named(p, name); await all.nth(await all.count() - 1).click(); await rest(p); };
const SAVE = "[data-insp-host-status]"; let salt = 0; // a word no case before has stored: an unchanged value leaves Save off
/** The buckets in the order a visitor meets them; a deleted one is made anew. */
const list = (w: World) => w.rows("SELECT id, public_id, name FROM leadgen_auction_buckets WHERE deleted_at IS NULL ORDER BY position, id"), three = async (w: World) => { salt += 10; while (list(w).length < 4) await w.addBucket("Again " + salt++); };
const allRules = async (w: World) => { salt += 10; for (const [n, t, p] of [["Winter", "eligibility", 1], ["No renters", "disqualification", 3]] as const) if (!w.rows("SELECT 1 FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = ?", t).length) await w.make(n, t, p); };
const twoOffers = async (w: World) => { salt += 10; await w.s.send("PUT", `/auctions/${w.auction}/offers`, { offers: w.placements.slice(0, 2).map(x => ({ offer_placement_id: x.id })) }); };
const fresh = async () => { salt += 10; };
const A = { url: edit, auction: true }, BUCKETS = ["leadgen_auction_buckets", "leadgen_auction_bucket_shares"];
const inPanel = (p: Page) => p.locator('[role=tabpanel], .insp-panel, main').filter({ visible: true }).last();
const settings: Row = { ...A, name: "settings", place: SAVE, last: /^Save$/, reset: fresh, tables: ["leadgen_auctions"], ready: tab("Settings"), press: saveTop,
  type: async (p, n) => { const f = inPanel(p).locator('input[type=number], input[type=text], input:not([type]), textarea').filter({ visible: true }).first(); await f.fill(await f.getAttribute("type") === "number" ? String(salt + n) : "Leads split " + (salt + n)); return f; } };
const offers: Row = { ...A, name: "offers", place: SAVE, reset: twoOffers, tables: ["leadgen_auction_offers"], once: true, ready: tab("Offers"), press: saveTop, type: async (p, n) => { await hit(p, /^(Remove|✕|×)|^Remove/, n === 1 ? 0 : 1); } };
const bucket: Row = { ...A, exact: true, name: "bucket, change", place: "#lg-bk-form", last: /^Save( bucket)?$/, reset: three, tables: BUCKETS, ready: async p => { await tab("Who goes where")(p); await p.locator("[data-bucket-edit]").filter({ visible: true }).first().click(); await p.locator("#lg-bk-name").waitFor(); await stands(p, "#lg-bk-form"); },
  type: async (p, n) => { if (!await p.locator("#lg-bk-name").isVisible()) await bucket.ready(p, w); await p.locator("#lg-bk-name").fill("Owners " + (salt + n)); return p.locator("#lg-bk-name"); }, press: p => hit(p.locator("#lg-bk-form"), /^Save( bucket)?$/) };
const share: Row = { ...bucket, name: "a share of a bucket", type: async (p, n) => { if (!await p.locator("#lg-bk-name").isVisible()) await bucket.ready(p, w); const s = p.locator("[data-bk-share-pct]").filter({ visible: true }); await s.nth(0).fill(String(10 + (salt + n) % 70)); await s.nth(1).fill(String(90 - (salt + n) % 70)); return s.nth(0); } };
/** The settings of a share stand on its own page, behind 'Open' in the bucket's form. Use the Save inside the share's settings card. */
const firstShare = (w: World) => w.rows("SELECT s.public_id FROM leadgen_auction_bucket_shares s WHERE s.bucket_id = ? AND s.deleted_at IS NULL ORDER BY s.position, s.id", list(w)[0]!.id)[0]!.public_id;
const WAIT = "#lg-s-timeout"; // 'Wait for partners at most': no switch or choice of this page puts it away
const shareCard = async (p: Page) => { if (!await p.locator(WAIT).isVisible()) await p.locator('[data-insp-tab-btn="Who goes where"]').filter({ visible: true }).first().click(); await p.locator(WAIT).waitFor(); await rest(p); };
const saveShare = (p: Page) => hit(p.locator("[data-share-settings]"), /^Save$/);
const shareSettings: Row = { ...A, exact: false, name: "a share's settings", url: w => `${edit(w)}?share=${firstShare(w)}`, tables: BUCKETS, last: /^Save$/, reset: three, ready: p => shareCard(p),
  press: saveShare,
  type: async (p, n) => { await shareCard(p); const f = p.locator(WAIT); await f.fill(String(2000 + salt + n)); return f; } };
const inBuckets = (name: string, what: RegExp, there: Record<string, unknown>, nth = 0): Row => ({ ...A, exact: true, name, tables: BUCKETS, once: true, reset: three, ready: tab("Who goes where"), press: async p => { await hit(p, what, nth); await yes(p, /^(Delete|Yes|Turn off|Disable|Switch off)/); },
  there: async w => { const b = list(w); if (there.order) return w.s.send("PUT", `/auctions/${w.auction}/buckets/order`, { order: [b[2], b[0], b[1], ...b.slice(3)].map(x => x!.public_id) }); return w.s.send("PATCH", `/auctions/${w.auction}/buckets/${b[0]!.public_id}`, { name: "Elsewhere " + Math.floor(Math.random() * 1000) }); } });
const look: Row = { ...A, name: "card look", tables: ["leadgen_auctions", "leadgen_auction_banners"], place: SAVE, last: /^Save$/, reset: fresh, ready: tab("Card look"), press: saveTop, type: async (p, n) => { const f = inPanel(p).locator('input[type=text], input:not([type]), textarea').filter({ visible: true }).first(); await f.fill("Look " + (salt + n)); return f; } };
const inRules = (name: string, button: RegExp, change: boolean): Row => ({ name, auction: true, once: !change, reset: allRules, ...(change ? { place: "#lg-frr-modal", last: /^Save/ } : { says: PRESS }), tables: ["leadgen_funnel_rules"], url: w => edit(w) + "?tab=rules&screen=scr-funnel-offer-rules",
  ready: async p => { await p.locator("#lg-frr-quote").waitFor(); await p.locator("#lg-frr-quote").selectOption(w.q.id); await rest(p); await p.locator("#lg-frr-funnel").selectOption({ label: "East" }); await rest(p); await p.locator("#lg-frr-variant").selectOption({ label: "A" }); await rest(p); await p.locator("[data-frr-row]").filter({ visible: true }).first().waitFor(); },
  type: change ? async (p, n) => { if (!await p.locator("#lg-frr-name").isVisible()) { await hit(p.locator("[data-frr-row]").filter({ visible: true }).first(), /^Edit$/); await p.locator("#lg-frr-name").waitFor(); await rest(p); } await p.locator("#lg-frr-name").fill("Winter " + (salt + n)); return p.locator("#lg-frr-name"); } : undefined,
  press: async p => { if (change) return hit(p.locator("#lg-frr-modal"), button); await hit(p.locator("[data-frr-row]").filter({ visible: true }).first(), button); await yes(p, /^(Delete|Yes)/); },
  there: async w => w.s.send("PATCH", `/variants/${w.q.variant}/rules/${w.rows("SELECT r.public_id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? ORDER BY r.priority", w.q.variant)[0]!.public_id}`, { rule_name: "There " + Math.floor(Math.random() * 1000) }) });
const ROWS: Row[] = [settings, look, bucket, share, shareSettings, inRules("rule, change", /^Save/, true), inRules("rule, switch", /^(Disable|Enable)$/, false), inBuckets("order of the buckets", /^↓$/, { order: true }),
  inBuckets("bucket, switch", /^Turn off$/, {}), offers, inBuckets("bucket, delete", /^(Delete|Remove)/, {}), inRules("rule, delete", /^Delete$/, false)];

const at = (w: World, n: number) => w.rows("SELECT id FROM leadgen_auction_buckets WHERE deleted_at IS NULL ORDER BY position, id")[n]!.id, SET = (w: World) => w.rows("SELECT * FROM leadgen_auctions").map(x => Object.fromEntries(Object.entries(x).filter(([k]) => !/^banner_|_at$/.test(k)))), LOOK = (w: World) => w.rows("SELECT * FROM leadgen_auction_banners").map(x => x.field_map_json);
const OFFERS = (w: World) => w.rows("SELECT offer_placement_id, enabled FROM leadgen_auction_offers ORDER BY offer_placement_id"), BUCKET = (n: number) => (w: World) => w.rows("SELECT name FROM leadgen_auction_buckets WHERE id = ?", at(w, n)), RULES = (t: string) => (w: World) => w.rows("SELECT rule_name, priority FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = ?", t);
const send = (what: string, path: (w: World) => string, body: (w: World) => Record<string, unknown>) => (w: World) => w.s.send(what, path(w), body(w)), auction = (w: World) => `/auctions/${w.auction}`;
const renamed = send("PATCH", auction, () => ({ auction_name: "There " + ++salt })), oneOffer = send("PUT", w => auction(w) + "/offers", w => ({ offers: [{ offer_placement_id: w.placements[2]!.id }] })), secondBucket = send("PATCH", w => `${auction(w)}/buckets/${list(w)[1]!.public_id}`, () => ({ name: "There " + ++salt })),
  secondRule = send("PATCH", w => `/variants/${w.q.variant}/rules/${w.rows("SELECT public_id FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = 'disqualification'")[0]!.public_id}`, () => ({ rule_name: "There " + ++salt })), banner = send("PUT", w => auction(w) + "/banner", () => ({ mode: "automatic", field_map_json: { carrier_key: "There " + ++salt }, banner_config_json: {} }));
const ruleForm = inRules("rule, change", /^Save/, true);
const PAIRS: Pair[] = [
  { name: "settings here, offers there", here: { ...settings, reset: twoOffers }, there: oneOffer, mine: SET, theirs: OFFERS }, { name: "offers here, settings there", here: offers, there: renamed, mine: OFFERS, theirs: SET },
  { name: "settings here, card look there", here: settings, there: banner, mine: SET, theirs: LOOK }, { name: "card look here, settings there", here: look, there: renamed, mine: LOOK, theirs: SET },
  { name: "two buckets", here: bucket, there: secondBucket, mine: BUCKET(0), theirs: BUCKET(1) }, { name: "settings here, a bucket there", here: { ...settings, reset: three }, there: secondBucket, mine: SET, theirs: BUCKET(1) },
  { name: "two rules", here: ruleForm, there: secondRule, mine: RULES("eligibility"), theirs: RULES("disqualification") }];

const winter = "SELECT * FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = 'eligibility'", winterPath = (w: World) => `/variants/${w.q.variant}/rules/${w.rows(winter)[0]!.public_id}`;
const winterRow = (p: Page) => p.locator("[data-frr-row]").filter({ hasText: "Winter", visible: true }).first(), owners = (w: World) => w.rows("SELECT * FROM leadgen_auction_buckets WHERE id = ?", at(w, 0))[0]!, rename = (w: World) => w.s.send("PATCH", `${auction(w)}/buckets/${owners(w).public_id}`, { name: "Elsewhere " + ++salt });
const halves = (w: World, a: number) => w.rows("SELECT public_id, name FROM leadgen_auction_bucket_shares WHERE bucket_id = ? AND deleted_at IS NULL ORDER BY position", owners(w).id).map((s, i) => ({ public_id: s.public_id, name: s.name, share_pct: i ? 100 - a : a }));
const THEN: Then[] = [
  { name: "a rule's switch, then its name", at: inRules("rule, switch", /^(Disable|Enable)$/, false), reset: async w => { await allRules(w); await w.s.send("PATCH", winterPath(w), { rule_name: "Winter", priority: 1, status: "active" }); },
    first: w => w.rows(winter)[0]!.status, one: async p => { await hit(winterRow(p), /^(Disable|Enable)$/); await yes(p, /^(Yes|Disable|Turn off)/); }, there: w => w.s.send("PATCH", winterPath(w), { priority: 2 }), theirs: w => w.rows(winter)[0]!.priority,
    two: async p => { await hit(winterRow(p), /^Edit$/); await p.locator("#lg-frr-name").waitFor(); await rest(p); note("then.txt", "Priority in the form: " + await p.locator("#lg-frr-modal input[type=number]").evaluateAll((es: any[]) => es.map(e => e.id + "=" + e.value).join(" "))); await p.locator("#lg-frr-name").fill("Winter own"); }, save: p => hit(p.locator("#lg-frr-modal"), /^Save/),
    shows: async p => (await p.locator("#lg-frr-modal input[type=number]").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.value))).includes("2"), mine: w => w.rows(winter)[0]!.rule_name },
  { name: "a bucket's switch, then its name", at: inBuckets("bucket, switch", /^Turn off$/, {}), reset: async w => { await three(w); await w.s.send("PATCH", `${auction(w)}/buckets/${owners(w).public_id}`, { name: "Owners", enabled: true, shares: halves(w, 50) }); },
    first: w => owners(w).enabled, one: async p => { await hit(p, /^Turn off$/); await yes(p, /^(Yes|Turn off|Disable|Switch off)/); }, there: w => w.s.send("PATCH", `${auction(w)}/buckets/${owners(w).public_id}`, { shares: halves(w, 30) }),
    theirs: w => w.rows("SELECT share_pct FROM leadgen_auction_bucket_shares WHERE bucket_id = ? AND deleted_at IS NULL ORDER BY position", owners(w).id), anew: true, two: async p => { const e = p.locator("[data-bucket-edit]").filter({ visible: true }); if (!await e.count()) await tab("Who goes where")(p); await e.first().click(); await p.locator("#lg-bk-name").waitFor(); await stands(p, "#lg-bk-form"); await p.locator("#lg-bk-name").fill("Owners own"); }, save: p => hit(p.locator("#lg-bk-form"), /^Save( bucket)?$/),
    shows: async p => (await p.locator("#lg-bk-form [data-bk-share-pct]").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.value))).join("/") === "30/70", mine: w => owners(w).name },
  { name: "a share's settings, then again", at: shareSettings, reset: async w => { await three(w); w.s.db.prepare("UPDATE leadgen_auction_bucket_shares SET timeout_ms = 2500, winner_logic = 'highest_bid'").run(); }, first: w => w.rows("SELECT timeout_ms FROM leadgen_auction_bucket_shares WHERE public_id = ?", firstShare(w)), there: rename, theirs: w => owners(w).name,
    anew: true, one: async p => { await p.locator(WAIT).fill("3300"); await saveShare(p); }, two: async p => { await shareCard(p); await hit(p.locator("[data-share-settings]"), /^Average bid$/); }, save: saveShare, after: true, shows: async (p, w) => (await p.locator("[data-share-crumb]").innerText()).includes(String(owners(w).name)), mine: w => w.rows("SELECT winner_logic FROM leadgen_auction_bucket_shares WHERE public_id = ?", firstShare(w)) }];
/** Decision 26: the focus is asked after a refused or an unanswered press on a bucket; after a stored one, which reloads the page, it is only printed. */
const bucketFocus = async (width: number, add: (what: string, bad: unknown) => void, step: (what: string, go: () => Promise<unknown>) => Promise<void>) => { const now = () => JSON.stringify(w.rows("SELECT position, enabled FROM leadgen_auction_buckets ORDER BY id"));
  for (const what of [/^↓$/, /^Turn off$/]) for (const way of ["refused", "lost", "right"] as const) await step(`${what}, ${way}`, async () => {
    await three(w); for (const id of list(w).slice(0, 3).map(b => b.public_id)) await w.s.send("PATCH", `${auction(w)}/buckets/${id}`, { enabled: true });
    const x = await open(w, width, edit(w)); try { await tab("Who goes where")(x.p); const was = now(), from = x.a.asked.length; x.a.way = way; await hit(x.p, what); await yes(x.p, /^(Yes|Turn off|Disable|Switch off)/); await rest(x.p); await rest(x.p);
      if (way === "refused") { add(`SET-UP: ${what} is refused`, x.a.asked.slice(from).some(q => q.status === 422)); add(`SET-UP: ${what} stores nothing`, now() === was); } else add(`SET-UP: ${what} is stored, ${way}`, now() !== was);
      const off = await onPressed(x.p); if (way === "right") { note("focus.txt", `${width} ${what}, stored | ${off || "on the button pressed"}`); console.log(`FOCUS ${width} ${what}, stored (not asked): ${off || "on the button pressed"}`); } else add(`${what}, ${way}, the focus`, off);
    } finally { await x.p.close(); } }); };

for (const width of [390, 1280]) describe(width + "px", () => {
  it("A down, answer cut off, C up", () => trial("two bucket moves " + width, async add => {
    await three(w);
    const ids = list(w).map(b => b.public_id), order = () => list(w).map(b => "ABCD"[ids.indexOf(b.public_id)]).join("");
    const { p, a } = await open(w, width, edit(w));
    const move = (i: number, way: string) => p.locator(`[data-bucket-id="${ids[i]}"][data-bucket-move="${way}"]`).click();
    try {
      await tab("Who goes where")(p); a.way = "lost"; await move(0, "down"); await rest(p);
      add("SET-UP: the first move was stored", order() === "BACD" || order());
      await move(2, "up"); await rest(p);
      const after = order(), lines = await heard(p, LINE, after === "BACD" ? 5000 : 300);
      add("both moves or one refusal", (after === "BCAD" && !lines) || (after === "BACD" && lines === 1) || { after, lines });
    } finally { await p.close(); await w.s.send("PUT", `${auction(w)}/buckets/order`, { order: ids }); }
  }), 170_000);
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
  for (const r of ROWS) it("planted: " + r.name, () => planted(w, width, r, "After 3"), 170_000);
  for (const x of PAIRS) it("both stored: " + x.name, () => trial(`both ${x.name} ${width}`, add => both(w, width, x, add)), 170_000);
  for (const r of ROWS) it("older window: " + r.name, () => trial(`older ${r.name} ${width}`, (add, step) => older(w, width, r, add, step)), 170_000);
  for (const r of [settings, bucket, look]) it("lost answers: " + r.name, () => trial(`lost ${r.name} ${width}`, (add, step) => lost(w, width, r, add, step)), 170_000);
  for (const x of THEN) for (const other of [true, false]) it(`lost, then another press: ${x.name}${other ? ", another window between" : ""}`, () => trial(`then ${x.name}${other ? ", another window" : ""} ${width}`, (add, step) => lostThen(w, width, x, other, add, step)), 170_000);
  it("focus: a bucket's buttons, stored", () => trial("focus bucket " + width, (add, step) => bucketFocus(width, add, step)), 170_000);
  it("the same moment: settings", () => trial("moment settings " + width, add => together(w, width, settings, add)), 170_000);
});
