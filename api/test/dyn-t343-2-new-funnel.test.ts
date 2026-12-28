// T343.2 New funnel, written from the page of the order and its decisions 6 to 8, blind to the build.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, button, go, openStage, run, type Obj, type Stage } from "./helpers/t39-stage";
import { byName, tell } from "./helpers/dyn-t343b";
let s: Stage; const T = 170_000, LIST = `${EDITOR}/admin/leadgen/quotes`;
describe("T343.2 New funnel", () => {
  beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    await s.send("POST", "/quotes", { quote_name: "Pond", funnel_name: "Pond", activity: "Swimmers", verticals: ["finance"], status: "active" }); }, T);
  afterAll(async () => { await s.close(); });
  for (const width of [390, 1280]) it(`opens and finds, ${width}px`, () => run(`343.2 finds ${width}`, async c => {
    const p = await s.open(width, width === 390 ? 844 : 900); c.look(p); p.setDefaultTimeout(6000);
    const made = async (what: string) => console.log(`T343B ${what} asked ${JSON.stringify(p.asked)} said ${JSON.stringify(p.said)} sent ${JSON.stringify(p.sent)}`);
    await go(p, LIST); await (await byName(p, "+ New funnel")).click(); await p.waitForLoadState("load"); await p.waitForTimeout(900);
    await tell(p, `NEW FUNNEL ${width}`, "form", 6500);
    for (const name of ["Funnel name", "Activity", "Verticals"]) c.ok(name, await p.getByLabel(new RegExp("^" + name)).filter({ visible: true }).count() > 0);
    c.ok("Create funnel", await button(p, "Create funnel").count() === 1);
    for (const one of await p.locator("select").all()) console.log("T343B select " + await one.evaluate((e: any) => e.outerHTML.replace(/\s+/g, " ").slice(0, 900)));
    await button(p, "Create funnel").click(); await p.waitForTimeout(900); await made("EMPTY PRESS"); await tell(p, `EMPTY ${width}`, "form", 1500);
    const act = p.getByLabel(/^Activity/).filter({ visible: true }).first();
    const add = await act.evaluate((e: any) => [...e.options ?? []].find((o: any) => /Add a new/.test(o.textContent))?.value ?? "");
    if (add) { await act.selectOption(add); await p.waitForTimeout(500); await tell(p, `ADD ACTIVITY ${width}`, "form", 2500); await made("ADD ACTIVITY"); }
    await go(p, LIST + "/new"); await p.getByLabel(/^Funnel name/).fill("Meadow");
    await p.getByLabel(/^Activity/).filter({ visible: true }).first().selectOption({ index: 1 }).catch(e => console.log("T343B activity " + e.message));
    await p.getByLabel(/^Verticals/).first().selectOption({ index: 0 }).catch(e => console.log("T343B verticals " + e.message));
    await button(p, "Create funnel").click(); await p.waitForTimeout(2500); await made("CREATED"); console.log(`T343B at ${p.url()}`); await tell(p, `CREATED ${width}`, "[data-studio-topbar], h1", 900);
    const rows = s.db.prepare("SELECT * FROM leadgen_quotes ORDER BY id").all() as Obj[]; console.log(`T343B ROWS ${JSON.stringify(rows).slice(0, 2500)}`);
    const list = await s.send("GET", "/quotes"); console.log(`T343B LIST ${JSON.stringify(list).slice(0, 1200)}`);
  }), T);
});
