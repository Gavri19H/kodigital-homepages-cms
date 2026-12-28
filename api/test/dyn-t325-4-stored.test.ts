// T325.2, After 3 and 4: what a press stores and what a window shows after it.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { calm, chosen, goTo, inventory, isWrite, list, lines, openStage, picture, press, row, say, topSave, unsaved, world, type Stage, type Tab, type World } from "./helpers/dyn-t325b";
import { answers, openAt } from "./helpers/dyn-t325-pieces-b";

const INHERIT = "Inherit from base", SIZE = "Body text size", FILL = "Fill";
describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("%ipx", width => {
  let stage: Stage;
  beforeAll(async () => { stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 60_000);
  afterAll(async () => { await stage?.close(); });
  const open = async (w: World, before?: (p: Tab) => Promise<unknown>) => { const p = await openAt(stage, w.url, width, "text=Launch", before); await goTo(p, "Look", "Themes"); await list(p, SIZE).waitFor(); return p; };
  /** What a window opened afresh shows for a theme setting: that is what the store holds. */
  const stored = async (w: World, name: string) => { const p = await open(w); try { return await chosen(list(p, name)); } finally { await p.context().close(); } };

  it("0 the controls of these rows", async () => {
    const w = await world(stage), r = row("0 controls", width), p = await open(w);
    const note = async (what: string) => { await picture(p, `ctl-${width}-${what}`); say(`controls-${width}.txt`, `\n== ${what}\n${(await inventory(p)).filter(l => !/ y([0-9]|[1-9][0-9])$/.test(l)).join("\n")}\nLINES ${JSON.stringify(await lines(p))} unsaved ${await unsaved(p)}`); };
    await r.step("themes, the funnel's list", async () => { await p.locator("summary").filter({ visible: true, hasText: /^\s*East\s*$/ }).first().click(); await note("themes-picker"); await p.keyboard.press("Escape"); });
    await r.step("a theme choice", async () => { await list(p, SIZE).selectOption({ label: "Large" }); await p.waitForTimeout(500); await note("theme-changed"); await topSave(p).click(); await calm(p); await note("theme-saved"); });
    await r.step("templates settings", async () => { await goTo(p, "Look", "Templates"); await press(p, "Settings").last().click(); await p.waitForTimeout(400); await note("tpl-settings"); });
    await r.step("screens settings", async () => { await goTo(p, "Screens", "Settings"); await note("screens-settings"); });
    await r.step("connection", async () => { await goTo(p, "Data"); await press(p, "+ Connection").click(); await p.waitForTimeout(300); await note("connection-add"); });
    await r.step("a test of versions", async () => { await goTo(p, "Launch", "A/B"); await press(p, "Create A/B test").click(); await p.waitForTimeout(700); await note("ab-create"); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("3a put back to the inherited one while Save runs", async () => {
    const w = await world(stage), r = row("3a", width); let a!: Awaited<ReturnType<typeof answers>>;
    const p = await open(w, async t => { a = await answers(stage, t, isWrite); });
    await r.step("the press", async () => {
      await list(p, SIZE).selectOption({ label: "Large" }); a.way = "late"; await topSave(p).click();
      for (let i = 0; i < 100 && !a.asked.length; i++) await p.waitForTimeout(50);
      r.is("Save sent something", a.asked.length > 0, true);
      await list(p, SIZE).selectOption({ label: INHERIT }); await p.waitForTimeout(300); a.release(); await calm(p); });
    r.is("unsaved after the press", await unsaved(p), true);
    r.is("the choice stays put back", await chosen(list(p, SIZE)), INHERIT);
    r.is("the store has the press's value", await stored(w, SIZE), "Large");
    await r.step("the next Save", async () => { await topSave(p).click(); await calm(p); });
    r.is("nothing unsaved after the next Save", await unsaved(p), false);
    r.is("the next Save stores the inherited one", await stored(w, SIZE), INHERIT);
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("4a two windows, two settings of one place", async () => {
    const w = await world(stage), r = row("4a", width), here = await open(w), there = await open(w);
    await r.step("there", async () => { await list(there, SIZE).selectOption({ label: "Large" }); await topSave(there).click(); await calm(there); });
    let loads = 0; here.on("load", () => { loads++; });
    await r.step("here", async () => { await list(here, FILL).selectOption({ label: "Outline" }); await topSave(here).click(); await calm(here); });
    r.is("here shows its own", await chosen(list(here, FILL)), "Outline");
    r.is("here shows the other's", await chosen(list(here, SIZE)), "Large");
    r.is("no reload", loads, 0);
    r.is("stored: here", await stored(w, FILL), "Outline"); r.is("stored: there", await stored(w, SIZE), "Large");
    expect(r.end(here)).toEqual([]);
  }, 170_000);

  for (const [name, end] of [["Stay", "button"], ["Stay", "Escape"], ["Leave", "button"]] as const) it(`4d Templates picker: ${name} by ${end}`, async () => {
    const w = await world(stage), r = row(`4d ${name} ${end}`, width), p = await openAt(stage, w.url, width, "text=Launch");
    await goTo(p, "Look", "Templates"); const funnels = p.getByRole("combobox").filter({ visible: true, has: p.locator("option", { hasText: "West" }) }).first(), style = list(p, "Style");
    const was = await chosen(style);
    await r.step("change and pick", async () => { await style.selectOption({ label: "Dots" }); await p.waitForTimeout(400); await funnels.selectOption({ label: "West" }); });
    const ask = p.getByText("Leave without saving?", { exact: true }).filter({ visible: true });
    await r.step("the page asks", async () => { await ask.waitFor({ timeout: 4000 }); r.is("its sentence", await p.getByText("Your changes here are not saved.", { exact: true }).filter({ visible: true }).count(), 1); });
    if (await ask.count()) await r.step("the answer", async () => { if (end === "Escape") await p.keyboard.press("Escape"); else await press(p, name).click(); await p.waitForTimeout(900); });
    r.is("the picker shows", await chosen(funnels), name === "Stay" ? "East" : "West");
    if (name === "Stay") { r.is("the change stays", await chosen(style), "Dots"); r.is("still unsaved", await unsaved(p), true); }
    r.is("nothing was sent", p.sent.filter(x => isWrite(x.method, x.path)).length, 0);
    if (name === "Leave") await r.step("back on East", async () => { await funnels.selectOption({ label: "East" }); await p.waitForTimeout(900); r.is("without the change", await chosen(style), was); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);
});
