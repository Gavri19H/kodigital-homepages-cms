// T325.1 After 1, 2 and 4 and the page behind 'Funnel rules': two windows on the funnel. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { both, EDITOR, funnelMenu, heard, hit, lost, nap, note, older, open, planted, refused, REFUSED, LINE, LOST, rest, survey, tap, together, trial, world, yes, type Pair, type Row, type World } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

const ab = (p: any) => p.locator('.lg-qpanel.active[data-panel="ab"]'), VERSIONS = ["leadgen_funnel_variants", "leadgen_funnel_ab_tests"], RULES = ["leadgen_funnel_rules"];
const funnels = (w: World) => ["East", "West", "North"].map(n => w.rows("SELECT public_id FROM leadgen_funnels WHERE funnel_name = ?", n)[0]!.public_id);
const board = { url: (w: World) => w.q.edit, ready: async (p: any) => { await p.getByText("North", { exact: true }).filter({ visible: true }).first().waitFor(); } };
const second = { url: (w: World) => `${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`, tables: RULES };
/** The way a person takes: the auction's Offer rules, East, version A, then the link 'Funnel rules'. */
const toSecond = async (p: any, w: World) => { if (new URL(p.url()).pathname.endsWith("/dyn/r6-p16/scr-funnel-offer-rules")) return;
  for (const [id, pick] of [["quote", w.q.id], ["funnel", { label: "East" }], ["variant", { label: "A" }]] as const) { await p.locator("#lg-frr-" + id).selectOption(pick); await rest(p); }
  await hit(p, /^Funnel rules/); await p.waitForURL(/r6-p16\/scr-funnel-offer-rules/); await rest(p); };
const pick = async (p: any, name: string) => { await p.getByText(name, { exact: true }).filter({ visible: true }).first().click(); await rest(p); };
const rule = (w: World, name: string) => w.rows("SELECT r.public_id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? AND r.rule_type = ?", w.q.variant, name)[0]?.public_id;
/** Version A is row 1; B carries copies of its rules. Both rules of version A stand, also after one was deleted. */
const rules = async (w: World) => { for (const [n, t, p] of [["Winter", "eligibility", 1], ["No renters", "disqualification", 3]] as const) if (!rule(w, t)) await w.make(n, t, p); };
const versions = (w: World) => w.rows("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.funnel_name = 'East' ORDER BY v.variant_label").map(x => String(x.public_id));
const half = (w: World) => { const [a, b] = versions(w); return w.s.send("PUT", `/funnels/${funnels(w)[0]}/traffic`, { shares: { [a!]: 5000, [b!]: 5000 } }); };
const base = (w: World) => `/variants/${w.q.variant}/rules`;
const shares: Row = { name: "Save allocations", url: w => w.q.edit, tables: VERSIONS, place: '.lg-qpanel.active[data-panel="ab"]', beside: p => ab(p).locator("#lg-save-allocations"), last: /^Save allocations$/, reset: half,
  ready: async p => { await tap(p, "Launch"); await rest(p); await tap(p, "A/B"); await rest(p); await ab(p).locator("[data-alloc-input]").nth(1).waitFor(); },
  type: async (p, n) => { const a = [0, 70, 60, 55, 45, 35, 40][n]!, i = ab(p).locator("[data-alloc-input]"); await i.nth(0).fill(String(a)); await i.nth(1).fill(String(100 - a)); return i.nth(0); }, press: p => tap(p, "Save allocations") };
const makeDefault: Row = { ...board, name: "Make default", tables: ["leadgen_quotes"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/default-funnel`, { funnel_id: funnels(w)[0] }), press: (p, n) => funnelMenu(p, [, "West", "North", "East", "West", "North", "North"][n]!, "Make default"), last: /^Make default$/ };
const order: Row = { ...board, name: "Move left and Move right", tables: ["leadgen_funnels"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/funnel-order`, { order: funnels(w) }), last: /^Move (left|right)$/, press: (p, n) => n === 6 ? funnelMenu(p, "North", "Move left") : funnelMenu(p, "West", n % 2 ? "Move right" : "Move left") };
const change: Row = { ...second, name: "second rules page, change", ready: async (p, w) => { await toSecond(p, w); await pick(p, "Winter"); }, type: async (p, n) => { const f = p.getByLabel(/^Priority/).filter({ visible: true }).first(); await f.fill(String(10 + n)); return f; }, place: "[role=status], [role=alert]", last: /^Save( rule| changes)?$/, reset: async w => { await rules(w); await w.s.send("PATCH", `${base(w)}/${rule(w, "eligibility")}`, { priority: 1 }); }, press: p => hit(p, /^Save( rule| changes)?$/),
  there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "eligibility")}`, { priority: 40 + Math.floor(Math.random() * 50) }) };
const remove: Row = { ...second, name: "second rules page, delete", once: true, place: "[role=status], [role=alert]", reset: rules, ready: async (p, w) => { await toSecond(p, w); await pick(p, "No renters"); }, press: async p => { await hit(p, /^Delete( rule)?$/); await yes(p, /^(Delete|Yes)/); }, there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "disqualification")}`, { priority: 70 + Math.floor(Math.random() * 900) }) };
const one = (sql: string) => (w: World) => w.rows(sql), SHARES = one("SELECT traffic_allocation_bp FROM leadgen_funnel_variants WHERE funnel_id = 1 ORDER BY id"), DEFAULT = one("SELECT default_funnel_id FROM leadgen_quotes"),
  ORDER = one("SELECT id, display_order FROM leadgen_funnels ORDER BY id"), RULE = (t: string) => one(`SELECT priority FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = '${t}'`);
const west = (w: World) => w.s.send("PUT", `/quotes/${w.q.id}/default-funnel`, { funnel_id: funnels(w)[1] }), turned = (w: World) => w.s.send("PUT", `/quotes/${w.q.id}/funnel-order`, { order: funnels(w).reverse() });
const PAIRS: Pair[] = [
  { name: "default here, order there", here: makeDefault, there: turned, mine: DEFAULT, theirs: ORDER },
  { name: "order here, default there", here: { ...order, reset: async w => { await order.reset!(w); await makeDefault.reset!(w); } }, there: west, mine: ORDER, theirs: DEFAULT },
  { name: "shares here, a rule there", here: { ...shares, reset: async w => { await half(w); await rules(w); } }, there: remove.there!, mine: SHARES, theirs: RULE("disqualification") },
  { name: "a rule here, shares there", here: { ...change, reset: async w => { await change.reset!(w); await half(w); } }, there: w => { const [a, b] = versions(w); return w.s.send("PUT", `/funnels/${funnels(w)[0]}/traffic`, { shares: { [a!]: 6000, [b!]: 4000 } }); }, mine: RULE("eligibility"), theirs: SHARES },
  { name: "two rules", here: change, there: remove.there!, mine: RULE("eligibility"), theirs: RULE("disqualification") }];
const ROWS = [shares, makeDefault, order, change, remove];

const after4 = async (width: number, add: (what: string, bad: unknown) => void, step: (what: string, go: () => Promise<unknown>) => Promise<void>, strip = false) => {
  const list = () => w.rows("SELECT * FROM leadgen_quote_routing_rules ORDER BY id"), { p, a } = await open(w, width, w.q.edit), box = (n: RegExp) => p.getByLabel(n).filter({ visible: true }).first();
  const menu = async (item: RegExp) => { await p.getByText(String(list()[0]!.rule_name), { exact: true }).filter({ visible: true }).first().click(); await nap(300); await hit(p, item); await rest(p); };
  const save = async () => { const d = p.locator("dialog[open], [role=dialog]").filter({ visible: true }); await hit(await d.count() ? d.last() : p, /^Save( rule)?$/); await rest(p); };
  if (strip) await p.route(u => u.origin === EDITOR, route => { const headers = { ...route.request().headers() }; delete headers["if-match"]; return route.fallback({ headers }); });
  await board.ready(p); await step("a new name, its answer lost, there Priority, here Priority", async () => {
    await menu(/^Edit$/); await box(/^Rule name/).fill("Summer"); a.way = "lost"; await save(); add("SET-UP: the name is stored", list()[0]!.rule_name === "Summer" || list());
    await w.s.send("PATCH", `/routing-rules/${list()[0]!.public_id}`, { priority: 5 }); await box(/^Priority/).fill("9"); await save();
    add("the other's Priority stays", Number(list()[0]!.priority) === 5 || list()[0]!.priority); add("the sentence stands once", await p.getByText("Changed in another window. Copy your change, reload, then save again.", { exact: true }).filter({ visible: true }).count() === 1 || (await p.locator("body").innerText()).slice(-400));
    add("9 stays typed", await box(/^Priority/).inputValue() === "9"); });
  if (strip) return;
  await step("Enabled off without an answer, then Edit and Save", async () => { a.way = "right"; await p.reload(); await rest(p); await board.ready(p); const was = list()[0]!.status; a.way = "lost"; await menu(/^Enabled/); add("SET-UP: Enabled is off", list()[0]!.status !== was || was);
    await rest(p); await p.keyboard.press("Escape"); await menu(/^Edit$/); await box(/^Priority/).fill("12"); await save(); add("Edit and Save are stored", Number(list()[0]!.priority) === 12 || a.asked.slice(-2).map(x => x.status)); add("no sentence about another window", await p.getByText(/^Changed in another window/).filter({ visible: true }).count() === 0); });
};

/** 60 and 30 with a running test: the sentence about 100 % keeps its place and stands alone, 60 and 30 stay typed. */
const sum = async (width: number, add: (what: string, bad: unknown) => void) => { await half(w); const { p } = await open(w, width, w.q.edit);
  await shares.ready(p, w); const i = ab(p).locator("[data-alloc-input]"), was = JSON.stringify(SHARES(w)); await i.nth(0).fill("60"); await i.nth(1).fill("30"); await shares.press(p, 1, w); await rest(p); await nap(500);
  const said = (await p.locator("[role=alert], [role=status], .form-error").filter({ visible: true }).allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim()).filter(x => /100/.test(x) && !/^Total/.test(x)); note("sum.txt", width + " | " + said.join(" | "));
  add("one sentence about 100 %", said.length === 1 || (await ab(p).innerText()).slice(0, 700)); add("60 and 30 stay typed", await i.nth(0).inputValue() + "/" + await i.nth(1).inputValue() === "60/30"); add("nothing is stored", JSON.stringify(SHARES(w)) === was);
  for (const words of [REFUSED, LOST, LINE]) if (await heard(p, words, 100)) add("another line for a wrong sum", words); await p.close(); };

for (const width of [390, 1280]) describe(width + "px", () => {
  it("opens every screen of the funnel", () => trial("open funnel " + width, async (_add, step) => {
    for (const [table, sql] of [["funnels", "SELECT * FROM leadgen_funnels"], ["versions", "SELECT id, public_id, variant_label, status, traffic_allocation_bp FROM leadgen_funnel_variants"], ["buckets", "SELECT * FROM leadgen_auction_buckets"], ["auction", "SELECT * FROM leadgen_auctions"]])
      note("db.txt", table + " " + JSON.stringify(w.rows(sql!)).slice(0, 3000));
    const { p } = await open(w, width, w.q.edit);
    await survey(p, "board-" + width);
    for (const tab of ["Pages", "Funnel"]) await step(tab, async () => { await tap(p, tab); await rest(p); });
    await step("menus", async () => { // the menu of each funnel stands beside its name
      const menus = p.locator("button, summary, [role=button]").filter({ hasText: /^\s*(⋮|⋯|…|•••|···|\.\.\.)\s*$/, visible: true }); note("inventory.txt", "menus by sign: " + await menus.count());
      const n = await menus.count(); for (let i = 0; i < n; i++) { await menus.nth(i).click(); await rest(p); await survey(p, `menu-${i}-${width}`, i > 0); await p.keyboard.press("Escape"); } });
    await step("+ Rule", async () => { await tap(p, "+ Rule"); await rest(p); await survey(p, "routing-rule-" + width); await p.keyboard.press("Escape"); await p.reload(); await rest(p); });
    await step("Launch", async () => { await tap(p, "Launch"); await rest(p); await survey(p, "launch-" + width, false); });
    await step("A/B", async () => { await tap(p, "A/B"); await rest(p); await survey(p, "ab-" + width); });
    const r = await open(w, width, second.url(w)); await toSecond(r.p, w);
    await survey(r.p, "second-rules-" + width);
    for (const name of ["Rules", "Rule", "Edit", "Winter"]) await step("second page, " + name, async () => {
      const at = r.p.locator("button, a, summary, [role=tab], td, li").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$"), visible: true }); if (!await at.count()) return note("inventory.txt", "second page has no " + name);
      await at.first().click(); await rest(r.p); await survey(r.p, `second-rules-${name}-${width}`); });
  }), 170_000);
  for (const r of ROWS) it("older window: " + r.name, () => trial(`older ${r.name} ${width}`, (add, step) => older(w, width, r, add, step)), 170_000);
  for (const r of ROWS.filter(r => !r.once)) it("lost answers: " + r.name, () => trial(`lost ${r.name} ${width}`, (add, step) => lost(w, width, r, add, step)), 170_000);
  for (const r of [shares, makeDefault, order]) it("the same moment: " + r.name, () => trial(`moment ${r.name} ${width}`, add => together(w, width, r, add)), 170_000);
  it("After 4: routing rules after a lost answer", () => trial("After 4 " + width, (add, step) => after4(width, add, step)), 170_000);
  for (const x of PAIRS) it("both stored: " + x.name, () => trial(`both ${x.name} ${width}`, add => both(w, width, x, add)), 170_000);
  for (const r of [shares, makeDefault, order, change]) it("refused: " + r.name, () => trial(`refused ${r.name} ${width}`, add => refused(w, width, r, add)), 170_000);
  it("refused: 60 and 30", () => trial("refused 60 and 30 " + width, add => sum(width, add)), 170_000);
  for (const [r, after] of [[shares, "After 1"], [makeDefault, "After 2 (default)"], [order, "After 2 (order)"], [change, "After 3 (second rules page, change)"], [remove, "After 3 (second rules page, delete)"]] as const) it("planted: " + r.name, () => planted(w, width, r, after), 170_000);
  it("planted: After 4", async () => { const saw: string[] = []; await after4(width, (what, bad) => { if (bad !== true && bad !== "") saw.push(what + ": " + JSON.stringify(bad).slice(0, 160)); }, async (_n, go) => { await go().catch(e => saw.push("STEP " + String(e).slice(0, 200))); }, true);
    const red = saw.find(x => x.startsWith("the other's Priority stays")); if (!red) throw new Error("the planted fault was not heard: " + saw.join(" / ")); note("BROKEN.md", `After 4 | PLANTED ${width} (the routing rule's version tag taken off) | red: ${red}`); }, 170_000);
});
