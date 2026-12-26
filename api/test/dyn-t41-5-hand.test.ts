import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { THEME, editor, go_on, openPart, openStage, picture, run, save, stored, text, type Obj } from "./helpers/t41-stage";
describe.skipIf(!hasSqlite)("HAND T41.3", () => { it("add", () => run("5 what the Add list makes", async c => {
  const s = await openStage(), sec = await s.section("Add", [text("t", "Page words"), go_on()]), f = await s.funnel("add", await s.section("Welcome add", [text("w", "Welcome"), go_on("w_go")]), [sec]); s.link("one", f.id, "add");
  await s.send("PUT", `/funnels/${f.funnel}/theme`, { theme_json: { theme_id: (await s.send("POST", "/themes", { name: "add", ...THEME, button_style: { fill: "fill", layout: "grid" } })).item.id } });
  const ed = await editor(s, 1280); c.look(ed); await openPart(ed, sec, f.id, "t");
  for (const sel of ['[data-rail-tab="add"]', '[data-part-id="part-picture-answers"]']) { await ed.locator(sel).first().evaluate((e: any) => e.click()); await ed.waitForTimeout(700); } await picture(ed, "3-added"); await save(ed);
  c.note(JSON.stringify((stored(s, sec).components as Obj[]).find(x => x.type === "ImageCardAnswerGrid"))); await s.close(); }), 90_000); });
