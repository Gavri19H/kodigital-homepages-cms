// T325.1 After 1, 2 and 4 and the page behind 'Funnel rules': two windows on the funnel. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, funnelMenu, hit, lost, nap, note, older, open, planted, rest, survey, tap, together, trial, world, yes, type Row, type World } from "./helpers/dyn-t325";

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
const base = (w: World) => `/variants/${w.q.variant}/rules`;
const shares: Row = { name: "Save allocations", url: w => w.q.edit, tables: VERSIONS, place: ab,
  ready: async p => { await tap(p, "Launch"); await rest(p); await tap(p, "A/B"); await rest(p); await ab(p).locator("[data-alloc-input]").nth(1).waitFor(); },
  type: async (p, n) => { const a = [0, 70, 60, 55, 45, 35][n]!, i = ab(p).locator("[data-alloc-input]"); await i.nth(0).fill(String(a)); await i.nth(1).fill(String(100 - a)); return i.nth(0); }, press: p => tap(p, "Save allocations") };
const makeDefault: Row = { ...board, name: "Make default", tables: ["leadgen_quotes"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/default-funnel`, { funnel_id: funnels(w)[0] }), press: (p, n) => funnelMenu(p, [, "West", "North", "East", "West", "North"][n]!, "Make default") };
const order: Row = { ...board, name: "Move left and Move right", tables: ["leadgen_funnels"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/funnel-order`, { order: funnels(w) }), press: (p, n) => funnelMenu(p, "West", n % 2 ? "Move right" : "Move left") };
const change: Row = { ...second, name: "second rules page, change", ready: async (p, w) => { await toSecond(p, w); await pick(p, "Winter"); }, type: async (p, n) => { const f = p.getByLabel(/^Priority/).filter({ visible: true }).first(); await f.fill(String(10 + n)); return f; }, press: p => hit(p, /^Save( rule| changes)?$/),
  there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "eligibility")}`, { priority: 40 + Math.floor(Math.random() * 50) }) };
const remove: Row = { ...second, name: "second rules page, delete", once: true, ready: async (p, w) => { await toSecond(p, w); await pick(p, "No renters"); }, press: async p => { await hit(p, /^Delete( rule)?$/); await yes(p, /^(Delete|Yes)/); }, there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "disqualification")}`, { priority: 77 }) };
const ROWS = [shares, makeDefault, order, change, remove];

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
  it("After 4: routing rules after a lost answer", () => trial("After 4 " + width, async (add, step) => {
    const rules = () => w.rows("SELECT * FROM leadgen_quote_routing_rules ORDER BY id"), { p, a } = await open(w, width, w.q.edit), box = (n: RegExp) => p.getByLabel(n).filter({ visible: true }).first();
    const menu = async (item: RegExp) => { await p.getByText(String(rules()[0]!.rule_name), { exact: true }).filter({ visible: true }).first().click(); await nap(300); await hit(p, item); await rest(p); };
    const save = async () => { const d = p.locator("dialog[open], [role=dialog]").filter({ visible: true }); await hit(await d.count() ? d.last() : p, /^Save( rule)?$/); await rest(p); };
    await board.ready(p); await step("a new name, its answer lost, there Priority, here Priority", async () => {
      await menu(/^Edit$/); await box(/^Rule name/).fill("Summer"); a.way = "lost"; await save(); add("SET-UP: the name is stored", rules()[0]!.rule_name === "Summer" || rules());
      await w.s.send("PATCH", `/routing-rules/${rules()[0]!.public_id}`, { priority: 5 }); await box(/^Priority/).fill("9"); await save();
      add("the other's Priority stays", Number(rules()[0]!.priority) === 5 || rules()[0]!.priority); add("the sentence stands once", await p.getByText("Changed in another window. Copy your change, reload, then save again.", { exact: true }).filter({ visible: true }).count() === 1 || (await p.locator("body").innerText()).slice(-400));
      add("9 stays typed", await box(/^Priority/).inputValue() === "9"); });
    await step("Enabled off without an answer, then Edit and Save", async () => { await p.reload(); await rest(p); await board.ready(p); const was = rules()[0]!.status; a.way = "lost"; await menu(/^Enabled/); add("SET-UP: Enabled is off", rules()[0]!.status !== was || was);
      await rest(p); await p.keyboard.press("Escape"); await menu(/^Edit$/); await box(/^Priority/).fill("12"); await save(); add("Edit and Save are stored", Number(rules()[0]!.priority) === 12 || a.asked.slice(-2).map(x => x.status)); add("no sentence about another window", await p.getByText(/^Changed in another window/).filter({ visible: true }).count() === 0); });
  }), 170_000);
  it("planted faults", async () => { await planted(w, width, shares, "After 1"); await planted(w, width, makeDefault, "After 2"); await planted(w, width, order, "After 2"); await planted(w, width, change, "After 3 (second rules page)"); }, 170_000);
});
