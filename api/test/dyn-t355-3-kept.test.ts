// T355, the one Save of Templates > Layout after a change in each of the six screens: pressed twice, left unsaved, a copied funnel and version B.
import { describe, expect, it } from "vitest";
import { dot, enter, go, inWorld, js, stored } from "./helpers/dyn-t127-page";
import { changed, drawnAs, visit } from "./helpers/dyn-t355-2";
import { foreign, kept, lines, missing, pressSave, six } from "./helpers/dyn-t355-3";
const T = { timeout: 200_000 }, end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG ${out.join("\n")}`); expect(out).toEqual([]); };
for (const width of [1280, 390]) describe(width + "px", () => {
  it(`T355-save-tpl-4 ${width}: pressed twice: sent once, stored once, no line`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; await six(w); const from = w.writes.length; await pressSave(w, true); const sent = w.writes.slice(from).map(x => x.method + " " + x.path + " " + x.body), again = sent.filter((x, i) => sent.indexOf(x) !== i); if (again.length) out.push("sent twice: " + again.map(x => x.slice(0, 80))); if ((await lines(w)).length) out.push("it says " + await lines(w)); if (await dot(w)) out.push("the dot is on");
    out.push(...await foreign(w), ...kept(w)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-4 " + width, out);
  }));
  it(`T355-save-tpl-5 ${width}: left unsaved: kept over another tab, the browser asks before it goes, nothing stored; saved, nobody asks`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], base = stored(w), asks = () => w.asked.filter(a => /^beforeunload/.test(a)).length; await six(w); await js(w.page, `T125.press("Screens")[0].click()`); await w.page.waitForTimeout(500); await js(w.page, `T125.press("Look")[0].click()`); await w.page.waitForTimeout(300); if (!await js<boolean>(w.page, "!!T125.list()")) { await js(w.page, `T125.press("Templates")[0]?.click()`); await w.page.waitForTimeout(400); }
    out.push(...(await missing(w)).map(x => "gone after another tab: " + x)); if (!await dot(w)) out.push("the dot is off"); const n = asks(); await w.page.reload(); if (asks() !== n + 1) out.push(`leaving asked ${asks() - n} times`); if (changed(base, stored(w)).length) out.push("stored without a Save");
    await enter(w); await go(w, "Layout Logo"); await six(w); await pressSave(w); const m = asks(); await w.page.reload(); if (asks() !== m) out.push("it asks though all is saved"); out.push(...kept(w)); end("save-5 " + width, out);
  }));
  it(`T355-save-tpl-6 ${width}: a copied funnel and version B draw all six as the first one does`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], db = w.kit.database; await six(w); await pressSave(w); out.push(...kept(w)); const V = await visit(w, width);
    const b = await w.kit.send("POST", `/variants/${w.variant}/fork`, { arm: { share_bp: 0, start: true } }) as Record<string, any>, B = String(b.public_id ?? b.variant?.public_id ?? b.variant_public_id ?? ""); if (!/^lgn_/.test(B)) throw new Error("no version B: " + JSON.stringify(b).slice(0, 300));
    db.prepare("UPDATE leadgen_funnel_variants SET status = CASE WHEN public_id = ? THEN 'active' ELSE 'archived' END WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)").run(B, w.funnel); out.push(...drawnAs(await visit(w, width), V).map(x => "version B: " + x));
    const c = await w.kit.send("POST", `/quotes/${w.quote}/duplicate`, {}) as Record<string, any>, id = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(String(c.public_id ?? c.quote?.public_id ?? ""))?.id; if (!id) throw new Error("no copy: " + JSON.stringify(c).slice(0, 300));
    db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE id = ?").run(id); db.prepare("UPDATE leadgen_funnels SET status = 'active' WHERE quote_id = ?").run(id); db.prepare("UPDATE leadgen_funnel_variants SET status = 'active' WHERE funnel_id IN (SELECT id FROM leadgen_funnels WHERE quote_id = ?)").run(id); db.prepare("UPDATE leadgen_site_quotes SET quote_id = ? WHERE slug = 'cedar'").run(id);
    out.push(...drawnAs(await visit(w, width), V).map(x => "the copy: " + x)); end("save-6 " + width, out);
  }));
});
