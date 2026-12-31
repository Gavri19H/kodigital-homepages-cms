// T133.1 The menu of a funnel: seven rows at 390 and 1280. Expected words from THE SCREEN of the task's page.
import { afterEach, describe, expect, it } from "vitest";
import { GOOD, MENU, board, clean, enter, item, js, noteBreak, openMenu, press, startWorld, there, until, type Options, type World } from "./helpers/dyn-t133-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 150_000 };
const open = async (width: number, o: Options = {}, names?: string[]) => { w = await startWorld(width, o); await enter(w, names); return w.page; };
type Line = { text: string; pad: number[]; color: string };
/** What is wrong with the open menu: its lines, their order, inside, the red of Delete, white, whole in the window. */
async function menuFaults(funnel: string): Promise<string[]> {
  const lines = await js<Line[]>(w.page, "T133.lines()"), out: string[] = [];
  // T223 names the current theme and template. Only West starts with the centered template.
  const expected = MENU.filter(name => name !== (funnel === "East" ? "Move left" : "Move right")).map(name => name === "Theme" ? "Theme Default theme" :
    name === "Template" && funnel === "West" ? "Template Centered card" : name);
  if (JSON.stringify(lines.map(l => l.text)) !== JSON.stringify(expected)) out.push("the lines are " + lines.map(l => l.text).join(", "));
  for (const l of lines) { if (JSON.stringify(l.pad) !== "[4,7,4,7]") out.push(`${l.text} is padded ${l.pad}`); if ((l.color === "#c0392b") !== (l.text === "Delete")) out.push(`${l.text} is ${l.color}`); }
  if (await js(w.page, "T133.rgb(getComputedStyle(T133.menu()).backgroundColor)") !== "#ffffff") out.push("the menu isn't white");
  if (!await js(w.page, "T133.inWindow(T133.menu())")) out.push("the menu isn't whole in the window");
  return out;
}
/** Which funnel is open: its or its version's id in the address, or its name as the picked one. */
const whose = async (page = w.page) => { const u = page.url(), id = (n: "East" | "West") => u.includes(w.ids[n]!) || u.includes(w.variants[n]); const chosen = (await js<string[]>(page, "T133.chosen()")).join(" | "); return { address: id("West") ? "West" : id("East") ? "East" : "", chosen: /\bWest\b/.test(chosen) ? "West" : /\bEast\b/.test(chosen) ? "East" : "" }; };
const names = () => w.funnels().map(f => f.funnel_name);
const question = async () => { if (!await until(w.page, () => js<boolean>(w.page, "!!T133.dialog()"), Boolean, 6000)) throw new Error("no question; there stands: " + await there(w.page)); return js<string>(w.page, "T133.text(T133.dialog())"); };

for (const width of [1280, 390]) describe(`T133.1 ${width}px`, () => {
  it(`T133.1 row 1 ${width} one white menu with the eleven lines, nowhere else in the head, and opening stores nothing`, T, async () => {
    const page = await open(width), before = w.store();
    for (const n of ["East", "West"]) {
      await openMenu(w, n); clean(`the menu of ${n}`, await menuFaults(n));
      if (n === "East") { await page.keyboard.press("Escape"); expect(await until(page, () => js<boolean>(page, "!!T133.menu()"), x => !x, 3000), "Escape closes the menu").toBe(false); expect(await js(page, "document.activeElement === T133.more('East')"), "the focus is back on ⋯").toBe(true); }
    }
    await js(page, "T133.q('[role=menuitem], button', T133.menu())[2].style.setProperty('padding', '9px', 'important')"); const red = await menuFaults("West"); expect(red.length, "blind for a line padded otherwise").toBeGreaterThan(0); noteBreak("Look", `menu ${width}: a line padded 9 px`, red[0]!);
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    const rest = await js<string[]>(page, "['East', 'West'].flatMap(n => T133.above(n).filter(e => e.matches(T133.CLICK) && !T133.isMore(e) && T133.text(e) !== n).map(T133.text))");
    clean("actions in the head beside ⋯", rest);
    expect(w.store() === before && !w.writes.length, "opening alone stores nothing; sent: " + JSON.stringify(w.writes)).toBe(true);
  });
  it(`T133.1 row 1 ${width} the keyboard: arrows go through the lines, Enter takes one, Escape gives the focus back`, T, async () => {
    const page = await open(width); await js(page, "T133.more('West').focus()"); await page.keyboard.press("Enter");
    expect(await until(page, () => js<boolean>(page, "!!T133.menu()"), Boolean, 3000), "Enter on ⋯ opens the menu").toBe(true); await page.waitForTimeout(200);
    if (await js(page, "T133.focus()") !== "Settings") await page.keyboard.press("ArrowDown");
    expect(await js(page, "T133.focus()")).toBe("Settings"); await page.keyboard.press("ArrowDown"); expect(await js(page, "T133.focus()")).toBe("Rename");
    await page.keyboard.press("Escape"); await page.waitForTimeout(200); expect(await js(page, "document.activeElement === T133.more('West')"), "the focus is back on ⋯").toBe(true);
  });
  it(`T133.1 row 1 ${width} Settings, Theme, Template and A/B open West's own`, T, async () => {
    const page = await open(width), wrong: string[] = [];
    for (const [line, place] of [["Settings", /Base visual design/i], ["Theme", /theme/i], ["Template", /template/i], ["A/B", /version|A\/B|traffic/i]] as const) {
      await enter(w); const before = await there(page);
      if (line === "Theme") {
        await openMenu(w, "West");
        await press(page, /^Theme Default theme$/, "T133.menu()");
      } else await item(w, line);
      const at = await until(page, async () => ({ ...await whose().catch(() => ({ address: "", chosen: "" })), says: await there(page).catch(() => "") }), x => x.says !== before && place.test(x.says) && (x.chosen === "West" || x.address === "West"), 8000);
      if (at.says === before || !place.test(at.says) || at.chosen === "East" || at.address !== "West" && at.chosen !== "West" && !/\bWest\b/.test(at.says)) wrong.push(`${line} opens ${JSON.stringify(at)}`);
    }
    clean("West's own", wrong); expect(w.writes, "opening alone stores nothing").toEqual([]);
  });
  it(`T133.1 row 1 ${width} Preview opens West in a new tab: Finish, no Details`, T, async () => {
    const page = await open(width), fresh = page.context().waitForEvent("page", { timeout: 15_000 }); fresh.catch(() => {}); await item(w, "Preview"); const tab = await fresh;
    const read = async () => (await Promise.all(tab.frames().map(f => f.evaluate("document.body ? document.body.innerText : ''").catch(() => "")))).join(" ");
    let all = ""; for (let i = 0; i < 4; i++) { const now = await until(tab, read, t => /Welcome|Finish|Details/.test(String(t).replace(all, "")), 8000); all += " " + now; if (/Finish/.test(all)) break; for (const f of tab.frames()) await f.getByRole("button", { name: "Continue" }).first().click({ timeout: 1500 }).catch(() => {}); await tab.waitForTimeout(500); }
    expect(all.replace(/\s+/g, " ").slice(0, 600)).toMatch(/Finish/); expect(all).not.toMatch(/Details/);
    expect(page.url(), "the editor stays where it was").toContain("/edit");
  });
  it(`T133.1 row 2 ${width} Rename West to Coast: only West's name changes`, T, async () => {
    const page = await open(width), old = w.funnels(); await item(w, "Rename");
    // The name is edited where it stands (role textbox, contenteditable) or in an input. It holds the caret after Rename: a line that does nothing stays red.
    const box = `T133.q("input, [role=textbox], [contenteditable]").find(e => (e.matches("input") ? e.value : e.isContentEditable && T133.text(e)) === "West" && e.contains(document.activeElement))`;
    if (!await until(page, () => js<boolean>(page, `!!${box}`), Boolean, 4000)) throw new Error(`no box with West in it that holds the caret, it is on "${await js(page, "T133.focus()")}"; there stands: ${await there(page)}`);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a"); await page.keyboard.type("Coast"); await page.keyboard.press("Enter");
    await until(page, names, n => n.includes("Coast")); await enter(w, ["East", "Coast"]);
    const plain = (f: any, name?: string) => JSON.stringify({ ...f, updated_at: 0, ...(name && { funnel_name: name }) });
    expect(w.funnels().map(f => plain(f))).toEqual(old.map(f => plain(f, f.funnel_name === "West" ? "Coast" : undefined)));
    expect(w.writes.map(x => [x.method, Object.keys(x.body)])).toEqual([["PATCH", ["funnel_name"]]]);
  });
  it(`T133.1 row 3 ${width} Make default on West`, T, async () => {
    await open(width); await item(w, "Make default"); await until(w.page, () => w.quoteRow().default_funnel_id, id => id === w.funnel("West").id); await enter(w);
    expect(w.quoteRow().default_funnel_id).toBe(w.funnel("West").id);
    const mark = (n: string) => js<boolean>(w.page, `T133.at("Default", T133.head("${n}")).length > 0`); expect([await mark("East"), await mark("West")], "the mark Default stands at East, West").toEqual([false, true]);
  });
  it(`T133.1 row 3 ${width} Move left on West, then Move right`, T, async () => {
    await open(width); expect(await board(w)).toEqual(["East", "West"]);
    await item(w, "Move left"); await until(w.page, names, n => n[0] === "West"); await enter(w); expect([names(), await board(w)]).toEqual([["West", "East"], ["West", "East"]]);
    await item(w, "Move right"); await until(w.page, names, n => n[0] === "East"); await enter(w); expect([names(), await board(w)]).toEqual([["East", "West"], ["East", "West"]]);
  });
  it(`T133.1 row 4 ${width} Duplicate West: West (copy) with Finish`, T, async () => {
    const page = await open(width); await item(w, "Duplicate"); await until(page, names, n => n.length === 3); await enter(w, ["East", "West", "West (copy)"]);
    expect(names()).toContain("West (copy)"); expect(names()).toHaveLength(3);
    const has = w.kit.database.prepare("SELECT s.section_name FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id WHERE p.variant_id = ?").all(w.version("West (copy)").id).map((r: any) => r.section_name); expect(has).toEqual(["Finish"]);
    await openMenu(w, "West (copy)"); expect(await js(page, "T133.inWindow(T133.menu())"), "the menu of the last column stands whole in the window").toBe(true);
  });
  it(`T133.1 rows 5 and 6 ${width} Delete on West asks, Enter sends nothing; Delete for good deletes West, Finish stays`, T, async () => {
    const page = await open(width); await item(w, "Delete");
    const faults = async () => { const t = await question(); return [/\bWest\b/, /\bWinter\b/, /for good/, /1 version\b/, /1 page\b/, /1 screen\b/, /stays? in Sections/].filter(re => !re.test(t)).map(re => `${re} isn't in: ${t}`); };
    clean("row 5, the question", await until(page, faults, f => !f.length, 5000));
    expect(await js(page, "T133.q('button', T133.dialog()).map(T133.text)")).toEqual(["Cancel", GOOD]); expect(await js(page, "T133.focus()"), "the focus").toBe("Cancel");
    await js(page, `(() => { const t = document.createTreeWalker(T133.dialog(), 4); for (let n; (n = t.nextNode());) n.data = n.data.replace(/Winter/, "Page 1"); })()`); const red = await faults(); expect(red.length, "blind for a page that isn't named").toBeGreaterThan(0); noteBreak("State", `delete question ${width}: Winter not named`, red[0]!.slice(0, 200));
    await page.keyboard.press("Enter"); expect(await until(page, () => js<boolean>(page, "!!T133.dialog()"), x => !x, 4000), "Enter closes the question").toBe(false); await page.waitForTimeout(500);
    expect([w.writes, names()], "Enter sends nothing").toEqual([[], ["East", "West"]]);
    await item(w, "Delete"); await question(); await press(page, /^Delete$/, "T133.dialog()"); await until(page, names, n => n.length === 1); await enter(w, ["East"]);
    expect([names(), w.sections()]).toEqual([["East"], ["Welcome", "Details", "Finish", "Extra"]]); expect(w.writes.map(x => x.method)).toEqual(["DELETE"]);
    // 17d8be2389: reopen the section list from the surviving column.
    const stored = w.kit.database.prepare("SELECT section_name FROM leadgen_sections WHERE section_name = 'Finish' AND status != 'archived'").all();
    expect(stored).toHaveLength(1);
    // T138 reveals + Section while its page card has focus or hover.
    const card = page.locator(`[data-funnel-col][data-funnel-public-id="${w.ids.East}"] [data-page-card]`).first();
    await card.focus();
    await card.locator("[data-add-section]").click();
    const finish = page.locator(".lg-section-list-menu:visible").getByText("Finish", { exact: true });
    await finish.waitFor();
    expect(await finish.isVisible(), "Finish still stands in the library").toBe(true);
  });
  it(`T133.1 row 7 ${width} Delete on East, the default, is refused and nothing is deleted`, T, async () => {
    const page = await open(width), before = w.store(); await item(w, "Delete", "East"); await question(); await press(page, /^Delete$/, "T133.dialog()");
    const n = await until(page, () => js<number>(page, `T133.at("Make another funnel the default first.").length`), x => x > 0, 6000); expect(n, "the line of case A; there stands: " + await there(page, "T133.dialog()")).toBe(1);
    expect(w.store() === before, "nothing is deleted").toBe(true);
  });
});
