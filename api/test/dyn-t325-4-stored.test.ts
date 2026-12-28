// T325.2, After 3 and 4: what a press stores and what a window shows after it.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { addConnection, calm, chosen, continueCopy, goTo, hear, holdTheme, inventory, isWrite, leaves, list, lines, openStage, ownSave, picture, pickInThemes, planted, press, question, row, say, settingsPart, stored as funnelRow, templatesPicker, themesPicker, topSave, unsaved, world, type Stage, type Tab, type World } from "./helpers/dyn-t325b";
import { check, openAt } from "./helpers/dyn-t325-pieces-b";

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

  for (const first of [false, true]) it(`3a put back to the inherited one while Save runs${first ? ", Progress goes first" : ""}`, async () => {
    const w = await world(stage), r = row(`3a${first ? " Progress first" : ""}`, width); let a!: Awaited<ReturnType<typeof hear>>;
    const p = await open(w, async t => { a = await hear(stage, t, isWrite); }), themes = () => a.asked.filter(x => /\/theme$/.test(x.path));
    // The tab stores by itself after some seconds (decision 15): so the held Save is judged by what its request carried.
    const plain = async (label: string) => { await list(p, SIZE).selectOption({ label }); await topSave(p).click(); await calm(p); return leaves(themes().at(-1)!.body); };
    await r.step("the press", async () => {
      const large = await plain("Large"), none = await plain(INHERIT), at = Object.keys({ ...large, ...none }).filter(k => large[k] !== none[k] && !/version|token|revision/i.test(k));
      check(at.length > 0, "Large and the inherited one are sent differently", [large, none]);
      const carries = (x: { body: string }) => { const l = leaves(x.body); return at.every(k => l[k] === large[k]) ? "Large" : at.every(k => l[k] === none[k]) ? INHERIT : "something else"; };
      if (first) { await goTo(p, "Look", "Templates"); await list(p, "Style").selectOption({ label: "Dots" }); await goTo(p, "Look", "Themes"); }
      const n = themes().length, m = a.asked.length; await list(p, SIZE).selectOption({ label: "Large" }); a.way = "late"; await topSave(p).click();
      for (let i = 0; i < 100 && a.asked.length === m; i++) await p.waitForTimeout(50);
      r.is("Save sent something", a.asked.length > m, true); say(`rows-${width}.txt`, `3a held: ${a.asked[m]?.path}`);
      await list(p, SIZE).selectOption({ label: INHERIT }); a.release();
      for (let i = 0; i < 200 && !(themes()[n]?.status); i++) await p.waitForTimeout(20);
      r.is("the held Save carried the choice of the press", carries(themes()[n]!), "Large"); await p.waitForTimeout(450);
      if (themes().length === n + 1) r.is("unsaved right after its answer", await unsaved(p), true);
      const l = list(p, SIZE), set = (x: string) => l.evaluate((e: any, t) => { e.selectedIndex = [...e.options].findIndex((o: any) => o.text.trim() === t); }, x);
      const back = async () => await chosen(l) === INHERIT ? [] : [`the choice jumped back to ${await chosen(l)}`]; r.bad.push(...await back());
      const heard = await planted("After 3", width, back, () => set("Large"), () => set(INHERIT)); if (heard) r.bad.push(heard);
      await topSave(p).click(); await calm(p); r.is("then the inherited one is sent", carries(themes().at(-1)!), INHERIT); });
    r.is("nothing unsaved after the next Save", await unsaved(p), false);
    r.is("the inherited one is stored", await stored(w, SIZE), INHERIT);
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
    await picture(p, `after4-${width}-${name}-${end}`); say(`rows-${width}.txt`, `4d ${name} ${end} asked by the browser ${JSON.stringify(p.asked)}, lines ${JSON.stringify(await lines(p))}`);
    r.is("the picker shows", await chosen(funnels), name === "Stay" ? "East" : "West");
    if (name === "Stay") { r.is("the change stays", await chosen(style), "Dots"); r.is("still unsaved", await unsaved(p), true); }
    r.is("nothing was sent", p.sent.filter(x => isWrite(x.method, x.path)).length, 0);
    if (name === "Leave") await r.step("back on East", async () => { await funnels.selectOption({ label: "East" }); await p.waitForTimeout(900); r.is("without the change", await chosen(style), was); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  const CARDS = "Cards and pop-ups colour value", card = (p: Tab) => p.getByLabel(CARDS, { exact: true }).filter({ visible: true }).first();
  const storedCard = async (w: World) => { const p = await open(w); try { await settingsPart(p, "Colours"); return (await card(p).inputValue()).toUpperCase(); } finally { await p.context().close(); } };
  const setCard = async (p: Tab, v: string) => { await card(p).fill(v); await card(p).press("Tab"); await p.waitForTimeout(400); };

  for (const order of ["Save on top first", "Save settings first"]) it(`3b two Saves in one second: ${order}`, async () => {
    const w = await world(stage), r = row(`3b ${order}`, width), p = await open(w);
    await p.route(u => /\/(theme|dyn)\b/.test(u.pathname), async route => { if (route.request().method() !== "GET") await new Promise(d => setTimeout(d, 250)); await route.fallback(); });
    await r.step("both", async () => { await list(p, SIZE).selectOption({ label: "Large" }); await settingsPart(p, "Colours"); await setCard(p, "#224466");
      const two = [topSave(p), await ownSave(p)]; if (order !== "Save on top first") two.reverse(); for (const b of two) await b.click({ noWaitAfter: true, timeout: 1500 }).catch(e => { say(`rows-${width}.txt`, `3b ${order}: the second Save took no press: ${String(e).slice(0, 100)}`); }); await calm(p, 1500); });
    r.is("theme choice after a reload", await stored(w, SIZE), "Large"); r.is("setting after a reload", await storedCard(w), "#224466");
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("4b two windows, settings of two places; 4c an unsaved change here", async () => {
    const w = await world(stage), r = row("4b 4c", width), here = await open(w), there = await open(w); let loads = 0; here.on("load", () => { loads++; });
    await r.step("there", async () => { await list(there, SIZE).selectOption({ label: "Large" }); await topSave(there).click(); await calm(there); });
    await r.step("here", async () => { await settingsPart(here, "Colours"); await setCard(here, "#224466"); await (await ownSave(here)).click(); await calm(here); await goTo(here, "Look", "Themes"); });
    const shows = async () => { const v = await chosen(list(here, SIZE)); return v === "Large" ? [] : [`here shows ${v}, the other window stored Large`]; };
    await r.step("shows and plant", async () => { r.bad.push(...await shows()); const set = (v: string) => list(here, SIZE).evaluate((e: any, x) => { e.selectedIndex = [...e.options].findIndex((o: any) => o.text.trim() === x); }, v), was = await chosen(list(here, SIZE)); const m = await planted("After 4", width, shows, () => set("Small"), () => set(was)); if (m) r.bad.push(m); });
    await r.step("an unsaved change here", async () => { await settingsPart(here, "Colours"); await setCard(here, "#446688"); await goTo(there, "Look", "Templates"); await settingsPart(there, "Colours"); await setCard(there, "#AA3344"); await (await ownSave(there)).click(); await calm(there);
      await goTo(here, "Look", "Themes"); await list(here, FILL).selectOption({ label: "Outline" }); await here.waitForTimeout(6000); await calm(here); await settingsPart(here, "Colours"); r.is("the unsaved change stays", (await card(here).inputValue()).toUpperCase(), "#446688"); });
    r.is("no reload", loads, 0); expect(r.end(here)).toEqual([]);
  }, 170_000);

  for (const [name, end] of [["Stay", "button"], ["Stay", "Escape"], ["Leave", "button"]] as const) it(`4e Themes picker: ${name} by ${end}`, async () => {
    const w = await world(stage), r = row(`4e ${name} ${end}`, width), p = await open(w), picker = themesPicker(p), ask = question(p), hold = await holdTheme(p); r.corrected("change and pick: West picked at once after the choice and the tab's own PUT theme held until the answer, was a wait of 400 ms and no hold");
    await r.step("change and pick", async () => { hold.mark("choice"); await list(p, SIZE).selectOption({ label: "Large" }); await pickInThemes(p, "West"); hold.mark("West picked"); await ask.waitFor({ timeout: 3000 }); hold.mark("question"); await picture(p, `after4-themes-${width}-${name}-${end}`); });
    if (await ask.count()) await r.step("the answer", async () => { if (end === "Escape") await p.keyboard.press("Escape"); else await press(p, name).click(); hold.mark("answered"); hold.go(); for (let i = 0; i < 40 && name === "Leave" && !/West/.test(await picker.innerText().catch(() => "")); i++) await p.waitForTimeout(150); await p.waitForTimeout(900); });
    r.is("the picker shows", (await picker.innerText()).trim(), name === "Stay" ? "East" : "West"); r.is("the choice shows", await chosen(list(p, SIZE)), name === "Stay" ? "Large" : INHERIT);
    if (name === "Leave") r.is("East's store is as before", await stored(w, SIZE), INHERIT);
    hold.go(); say(`rows-${width}.txt`, `4e ${name} ${end}: ${hold.log.join(", ")}`);
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  for (const where of ["Themes", "Templates"]) it(`4f Leave with a changed connection, over ${where}`, async () => {
    const w = await world(stage), r = row(`4f ${where}`, width), p = await openAt(stage, w.url, width, "text=Launch"); let browser = 0; p.on("dialog", () => { browser++; });
    let east: unknown, west: unknown; const shows = async () => where === "Themes" ? (await themesPicker(p).innerText()).trim() : chosen(templatesPicker(p));
    await r.step("a connection, then another funnel", async () => { await addConnection(p, "Harbour tag"); await goTo(p, "Look", where); if (where === "Themes") await pickInThemes(p, "West"); else await templatesPicker(p).selectOption({ label: "West" });
      await question(p).waitFor({ timeout: 4000 }); r.is("questions on the page", await question(p).count(), 1); await picture(p, `after4-connection-${width}-${where}`); await press(p, "Leave").click();
      for (let i = 0; i < 40 && await shows().catch(() => "") !== "West"; i++) await p.waitForTimeout(150); await p.waitForTimeout(1500);
      r.is("a second question", await question(p).count(), 0); r.is("windows of the browser", [browser, p.asked.length], [0, 0]); r.is("the funnel shown", await shows(), "West"); });
    await r.step("a theme choice after it", async () => { await calm(p); east = funnelRow(stage, w.east); west = funnelRow(stage, w.west); await goTo(p, "Look", "Themes"); r.is("the funnel shown in Themes", (await themesPicker(p).innerText()).trim(), "West");
      await list(p, SIZE).selectOption({ label: "Large" }); await topSave(p).click(); await calm(p); await picture(p, `after4-connection-saved-${width}-${where}`);
      const l = leaves(String(funnelRow(stage, w.west).theme_json || "{}")), old = leaves(String((west as any).theme_json || "{}")); r.is("West's theme has the choice", Object.keys(l).filter(k => l[k] !== old[k]).length > 0, true); say(`rows-${width}.txt`, `4f ${where}: West's theme ${JSON.stringify(l)}`);
      r.is("East's row", funnelRow(stage, w.east), east); r.is("windows of the browser", browser, 0); r.is("nothing unsaved", await unsaved(p), false); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("4g a funnel's own values beside a saved theme, stored by the tab itself", async () => {
    const w = await world(stage), r = row("4g", width), OWN = { roles: { accent: "#C2410C" }, controls: { corners: "sharp" } }, theme = () => String(funnelRow(stage, w.east).theme_json);
    stage.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: w.theme, ...OWN }), w.east);
    const p = await open(w), before = theme(), l0 = leaves(before); let copies = 0; const copy = async (ms: number) => { if (await continueCopy(p, ms)) copies++; };
    r.corrected("a choice, no press: Continue pressed in 'Create a copy of this theme without ...?' when it comes, was left standing; the same around the second choice and Save on top");
    // A copy is inline. Compare the same two funnel overrides in the stored format.
    const kept = (json: string) => {
      const l = leaves(json);
      const paths = [["/roles/accent", "/palette/accent"], ["/controls/corners", "/scales/radius"]] as const;
      return paths.flatMap(([own, inline]) => {
        const path = l["/theme_id"] === undefined ? inline : own;
        return l[path]?.toLowerCase() === l0[own]?.toLowerCase() ? [] : [`the own value ${own} was ${l0[own]}, now ${l[path]} at ${path}`];
      });
    };
    await r.step("a choice, no press", async () => { await picture(p, `after4-own-${width}-before`); await list(p, SIZE).selectOption({ label: "Large" }); for (let i = 0; i < 150 && theme() === before; i++) await copy(100);
      await calm(p); say(`rows-${width}.txt`, `4g: before ${before} after ${theme()}`); r.is("the tab stored by itself", theme() !== before, true); r.bad.push(...kept(theme())); r.is("a planted loss is heard", kept(JSON.stringify({ theme_id: w.theme })).length, 2); await picture(p, `after4-own-${width}-after`); });
    r.is("a window opened afresh shows the choice", await stored(w, SIZE), "Large");
    await r.step("a second choice, Save on top", async () => { await list(p, FILL).selectOption({ label: "Outline" }); await copy(600); await topSave(p).click(); await copy(1500); await calm(p); await picture(p, `after4-own-${width}-second`); r.bad.push(...kept(theme()).map(b => "after Save on top: " + b)); });
    await r.step("printed, not judged", async () => say(`rows-${width}.txt`, `4g: Continue pressed ${copies} times; after Save on top ${theme()}; a window opened afresh shows ${SIZE} ${await stored(w, SIZE)}, ${FILL} ${await stored(w, FILL)}`));
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("4h two windows: a theme choice there, the Templates layout here", async () => {
    const w = await world(stage), r = row("4h", width), here = await openAt(stage, w.url, width, "text=Launch"), there = await open(w);
    await r.step("there", async () => { await list(there, SIZE).selectOption({ label: "Large" }); await topSave(there).click(); await calm(there); });
    await r.step("here, one press", async () => { await goTo(here, "Look", "Templates"); await list(here, "Style").selectOption({ label: "Dots" }); await here.waitForTimeout(400); await topSave(here).click(); await calm(here); await picture(here, `after4-layout-${width}`);
      r.is("no refusal", (await lines(here)).filter(l => /another window|not saved|not confirmed/i.test(l)), []); r.is("nothing unsaved", await unsaved(here), false); });
    r.is("stored: there", await stored(w, SIZE), "Large");
    await r.step("stored: here", async () => { const q = await openAt(stage, w.url, width, "text=Launch"); try { await goTo(q, "Look", "Templates"); r.is("the style", await chosen(list(q, "Style")), "Dots"); } finally { await q.context().close(); } });
    expect(r.end(here)).toEqual([]);
  }, 170_000);

  it("4i Save on top with an open connection, a theme choice in another window", async () => {
    const w = await world(stage), r = row("4i", width), here = await open(w), there = await open(w);
    await r.step("there", async () => { await list(there, SIZE).selectOption({ label: "Large" }); await topSave(there).click(); await calm(there); });
    await r.step("here", async () => { await addConnection(here, "Harbour tag"); await goTo(here, "Look", "Templates"); await list(here, "Style").selectOption({ label: "Dots" }); await here.waitForTimeout(400); await topSave(here).click(); await calm(here); await picture(here, `after4-open-connection-${width}`);
      const all = await lines(here); r.is("the line names the connection", all.filter(l => l.includes("Funnel connections")).length, 1); r.is("'Saved.' alone", all.filter(l => /^Saved\.? @/.test(l)), []);
      await goTo(here, "Look", "Themes"); r.is("the other window's choice shows", await chosen(list(here, SIZE)), "Large"); });
    await r.step("the connection is still open", async () => { await goTo(here, "Data"); await press(here, "Funnel connections").first().click(); await here.waitForTimeout(300); r.is("Harbour tag stands", await here.getByText("Harbour tag").filter({ visible: true }).count() > 0, true); r.is("it is unsaved", await unsaved(here), true); });
    expect(r.end(here)).toEqual([]);
  }, 170_000);
});
