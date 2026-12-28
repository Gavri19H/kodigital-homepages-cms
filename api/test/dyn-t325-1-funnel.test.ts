// T325.1 After 1, 2 and 4 and the page behind 'Funnel rules': two windows on the funnel. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, open, rest, survey, tap, trial, world, note, type World } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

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
    const r = await open(w, width, `${EDITOR}/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?quote=${w.q.id}&version=${w.q.variant}`);
    await survey(r.p, "second-rules-" + width);
    for (const name of ["Rules", "Rule", "Edit", "Winter"]) await step("second page, " + name, async () => {
      const at = r.p.locator("button, a, summary, [role=tab], td, li").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$"), visible: true }); if (!await at.count()) return note("inventory.txt", "second page has no " + name);
      await at.first().click(); await rest(r.p); await survey(r.p, `second-rules-${name}-${width}`); });
  }), 170_000);
});
