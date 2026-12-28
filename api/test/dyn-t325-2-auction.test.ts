// T325.1 After 3: two windows on one auction. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, named, note, open, rest, survey, tap, trial, world, type World } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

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
});
