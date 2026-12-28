// T343.3, After 3 and 4: New section, written from the page of the order, blind to the build.
import { afterAll, beforeAll, describe, it } from "vitest";
import { SECTIONS, button, editSection, go, next, openStage, run, words, type Obj, type Stage } from "./helpers/t39-stage";
import { byName, tell } from "./helpers/dyn-t343b";
let s: Stage, old = ""; const T = 170_000;
describe("T343.3 New section", () => {
  beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    old = await s.section("Saved before", [words("Good to see you."), next(1)]); }, T);
  afterAll(async () => { await s.close(); });
  for (const width of [390, 1280]) it(`opens and finds, ${width}px`, () => run(`343.3 finds ${width}`, async c => {
    const p = await s.open(width, width === 390 ? 844 : 900); c.look(p); p.setDefaultTimeout(6000);
    const made = async (what: string) => console.log(`T343B ${what} at ${p.url()} asked ${JSON.stringify(p.asked)} said ${JSON.stringify(p.said)} sent ${JSON.stringify(p.sent).slice(0, 1800)}`);
    await go(p, editSection(old)); await tell(p, `SAVED SECTION ${width}`, "[data-studio-topbar]", 3000);
    await go(p, SECTIONS); await (await byName(p, "+ New section")).click(); await p.waitForLoadState("load"); await p.waitForTimeout(1500);
    await tell(p, `NEW SECTION ${width}`, "[data-studio-topbar]", 5000);
    await go(p, SECTIONS + "/new"); await p.waitForTimeout(800); await tell(p, `BY ADDRESS ${width}`, ".studio-cell-inspector", 4000);
    c.ok("Save", await button(p, "Save").count() === 1); c.ok("Layers", await button(p, "Layers").count() === 1); c.ok("Add", await button(p, "Add").count() === 1);
    await button(p, "Save").click(); await p.waitForTimeout(1200); await made("EMPTY SAVE"); await tell(p, `EMPTY SAVE ${width}`, ".studio-cell-inspector", 3500);
    await button(p, "Add").click(); await p.waitForTimeout(600); await tell(p, `ADD TAB ${width}`, "[data-studio-topbar]", 3500);
    await (await byName(p, "Button")).click(); await p.waitForTimeout(900); await tell(p, `BUTTON ADDED ${width}`, ".studio-cell-inspector", 3500);
    for (const id of ["#lg-section-name"]) await p.locator(id).fill("Meadow").catch(e => console.log("T343B name " + e.message.slice(0, 300)));
    await button(p, "Save").click(); await p.waitForTimeout(2500); await made("SAVED"); await tell(p, `SAVED ${width}`, "[data-studio-topbar]", 2500);
    const rows = s.db.prepare("SELECT * FROM leadgen_sections ORDER BY id DESC LIMIT 1").all() as Obj[]; console.log(`T343B ROW ${JSON.stringify(rows).slice(0, 2500)}`);
  }), T);
});
