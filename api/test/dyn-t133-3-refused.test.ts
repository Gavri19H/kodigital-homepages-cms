// T133 cases A, B, C and PAIRS 1, 2, 7: refusals, lost answers, two Saves. The lines are those of the task's page, letter for letter.
import { afterEach, describe, expect, it } from "vitest";
import { GOOD, L, LONG, clean, enter, flip, get, item, js, message, noteBreak, openName, openSettings, press, put, saveOwn, saveTop, shownPictures, startWorld, there, until, uploadFile, type Options, type Reply, type Upload, type World } from "./helpers/dyn-t133-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 200_000 }, S = "T133.settings()", N = "T133.name()", D = "T133.dialog()";
const open = async (width: number, o: Options = {}) => { w = await startWorld(width, o); await enter(w); return w.page; };
const ask = async (name = "West") => { await item(w, "Delete", name); if (!await until(w.page, () => js<boolean>(w.page, `!!${D}`), Boolean, 6000)) throw new Error("no question; there stands: " + await there(w.page)); };
const REFUSALS: { name: string; world: Options; funnel: "East" | "West"; line: string }[] = [
  { name: "East, the default", world: {}, funnel: "East", line: L.other }, { name: "West, the target of the rule Moon", world: { rule: "Moon" }, funnel: "West", line: L.rule("Moon") },
  { name: "West with a running test", world: { testing: true }, funnel: "West", line: L.test }, { name: "East, no default stored and a site link on", world: { noDefault: true }, funnel: "East", line: L.other },
];
/** Values of a save that isn't confirmed; for a 5xx either line is right, the page doesn't say which. */
const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.", EITHER = /^(Not saved|Save not confirmed)\. Try again\.$/;
const REPLIES: [Reply, string | RegExp][] = [["400", REFUSED], ["field", REFUSED], ["empty", REFUSED], ["unreadable", REFUSED], ["500", EITHER], ["503", EITHER], ["dropped", UNSURE], ["lost", UNSURE], ["cut", UNSURE], ["letters", UNSURE]];

for (const width of [1280, 390]) describe(`T133 refused ${width}px`, () => {
  for (const c of REFUSALS) if (width === 1280 || c.world.rule) it(`T133 case A ${width} ${c.name}: refused with its line, nothing deleted`, T, async () => {
    const page = await open(width, c.world), before = w.store(); await ask(c.funnel); await press(page, /^Delete for good$/, D);
    clean("the line", await message(page, c.line)); expect(w.replies.filter(r => r.method === "DELETE").map(r => r.status), "answered").toEqual([409]); expect(w.store() === before, "nothing deleted").toBe(true);
    await js(page, `document.body.append(Object.assign(document.createElement("p"), { textContent: ${JSON.stringify(c.line)} }))`); const red = await message(page, c.line); expect(red.length).toBeGreaterThan(0); noteBreak("State", `case A ${width} ${c.name}: the line twice`, red[0]!.slice(0, 200));
  });
  if (width === 1280) it("T133 case B seven switched-off rules: the first three and 4 more; after the delete they lead nowhere", T, async () => {
    const page = await open(width, { seven: true }); await ask(); const t = await until(page, () => js<string>(page, `T133.text(${D})`), x => /4 more/.test(x), 5000);
    expect(t).toMatch(/First rule.*Second rule.*Third rule.*and 4 more/); expect(t).not.toMatch(/(Fourth|Fifth|Sixth|Seventh) rule/);
    await press(page, /^Delete for good$/, D); await until(page, () => w.funnels().length, n => n === 1); expect(w.funnels().map(f => f.funnel_name)).toEqual(["East"]); expect(w.rules().map(r => [r.rule_name, r.status, r.target_funnel_id])).toEqual(["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh"].map(n => [n + " rule", "disabled", null]));
  });
  // S0-0579. West: Winter, a long name, Harvest and garden 3, one without a name, Harvest and garden 5; its second version: Spring. Five named pages, three shown.
  if (width === 1280) it("T133 case B2 (S0-0579) five named pages in two versions: the first three and 2 more, a long name ends in … with its whole name as title", T, async () => {
    w = await startWorld(width, { versions: true, pages: 5 }); const page = w.page; w.kit.database.prepare("UPDATE leadgen_funnel_pages SET name = ? WHERE name = 'Harvest and garden 2'").run(LONG); await enter(w); await ask();
    const t = await until(page, () => js<string>(page, `T133.text(${D})`), x => /2 more/.test(x), 5000); expect(t).toMatch(/Winter.*M{5,}.*Harvest and garden 3.*and 2 more/); expect(t, "the other named pages are only counted").not.toMatch(/Harvest and garden 5|Spring/);
    expect(t).toMatch(/2 versions/); expect(t, "the pages of both versions, all of them go").toMatch(/\b6 pages\b/); expect(t, "pages without a name are counted apart").toMatch(/\b1 without a name\b/);
    const long = await js<{ dots: boolean; inside: boolean }[]>(page, `T133.q("[title]", ${D}).filter(e => e.title === ${JSON.stringify(LONG)}).map(e => { const a = T133.box(e), b = T133.box(${D}); return { dots: /…$/.test(e.innerText.trim()) || getComputedStyle(e).textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth, inside: a.left >= b.left && a.right <= b.right }; })`);
    expect(long, "the long name, with its whole name as title; there stands: " + t).toEqual([{ dots: true, inside: true }]);
  });
  it(`T133 R1 ${width} an upload that is refused says the CMS's own line, once, and stores nothing`, T, async () => {
    const page = await open(width, { pictures: true }), before = w.store(), wrong: string[] = [], none = "No picture came back. Try again.";
    const all: [Upload, string][] = [["size", "This picture is too large. Pick a smaller one."], ["type", "This file isn’t a picture. Pick another one."], ["storage", none], ["strange", none], ["dropped", none], ["letters", none]];
    for (const [as, line] of width === 1280 ? all : all.slice(0, 3)) try {
      await enter(w); await openSettings(w); w.upload = as; const n = w.uploads; await uploadFile(page, as === "type" ? "notes.txt" : "mine.png", as === "type" ? "text/plain" : "image/png"); for (const f of await message(page, line)) wrong.push(`${as}: ${f}`);
      if (as !== "type" && w.uploads === n) wrong.push(as + ": nothing was uploaded"); for (const t of await js<string[]>(page, "T133.says()")) if (/file too large|maximum size|invalid file type|failed to upload/i.test(t)) wrong.push(`${as}: the server's words: ${t}`);
      if (w.store() !== before || w.writes.length) wrong.push(`${as}: something was stored or sent: ${JSON.stringify(w.writes)}`);
    } catch (e) { wrong.push(`${as}: ${(e as Error).message.slice(0, 300)}`); }
    clean("R1", wrong);
  });
  if (width === 1280) it("T133 R2 Save while the upload runs sends nothing and says so; when the picture has come, Save stores it for West only", T, async () => {
    const page = await open(width, { pictures: true }), url = (n: string) => String(w.version(n).lander_hero_media_url); await openSettings(w); w.slow = true; await uploadFile(page); expect(await until(page, () => w.held.length, n => n === 1), "the upload is on its way").toBe(1);
    await saveOwn(page); clean("the line", await message(page, "Wait for the picture, then save.")); await page.waitForTimeout(500); expect([w.writes, url("West")], "nothing is sent").toEqual([[], "/media/west.webp"]); expect(await js<boolean>(page, `!!${S}`), "the panel stays").toBe(true);
    w.slow = false; for (const h of w.held.splice(0)) h(); expect(await until(page, () => shownPictures(page), x => x.includes("hero")), "the picture has come").toContain("hero"); await page.waitForTimeout(300);
    await saveOwn(page); await until(page, () => url("West"), u => /hero/.test(u)); expect([url("West"), url("East")], "sent " + JSON.stringify(w.writes)).toEqual(["/media/hero.webp", "/media/east.webp"]);
  });
  if (width === 1280) it("T133 R3 Escape closes the delete question only: the Headline typed in West's Settings still stands", T, async () => {
    const page = await open(width), wrong: string[] = [];
    for (const n of ["East", "West"]) { await enter(w); await openSettings(w); await put(page, "headline", "Hello"); await press(page, /^Funnel$/); await ask(n); await page.keyboard.press("Escape");
      if (await until(page, () => js<boolean>(page, `!!${D}`), x => !x, 3000)) wrong.push(n + ": the question still stands"); await page.waitForTimeout(400); if (!await js<boolean>(page, `!!${S}`)) await page.locator('[data-insp-tab-btn="Settings"]:visible').first().click();
      if (!await until(page, () => js<boolean>(page, `!!${S}`), Boolean, 5000)) { wrong.push(`${n}: no Settings; there stands: ${await there(page)}`); continue; } const now = await get(page, "headline"); if (now !== "Hello") wrong.push(`${n}: the headline is ${JSON.stringify(now)}, asked ${JSON.stringify(w.asked)}; there stands: ${await there(page, S)}`); }
    clean("R3", wrong); expect(w.writes).toEqual([]);
  });
  if (width === 1280) it("T133 R4 a delete answered with 500 says that nobody knows whether West is still there", T, async () => {
    const page = await open(width); await ask(); w.answer = { to: /^DELETE/, as: "500", times: 1 }; await press(page, /^Delete for good$/, D); clean("R4", await message(page, "No answer from the server. Reload the page to see whether “West” is still there.")); expect(w.writes.map(x => x.method), "sent once").toEqual(["DELETE"]);
  });
  if (width === 1280) it("T133 R5 Tab leaves the open menu: it is gone, and the arrows, Home and End aren't taken by it", T, async () => {
    const page = await open(width); await js(page, "T133.more('West').focus()"); await page.keyboard.press("Enter"); expect(await until(page, () => js<boolean>(page, "!!T133.menu()"), Boolean, 3000), "the menu is open").toBe(true);
    await page.keyboard.press("Tab"); expect(await until(page, () => js<boolean>(page, "!!T133.menu()"), x => !x, 3000), "the menu after Tab").toBe(false);
    await js(page, "document.activeElement?.blur(); addEventListener('keydown', () => { window.t133Taken = 'never came through'; }, true); addEventListener('keydown', e => { window.t133Taken = e.defaultPrevented; })");
    for (const key of ["ArrowDown", "Home", "End"]) { await page.keyboard.press(key); expect(await js(page, "window.t133Taken"), key + " is taken").toBe(false); }
  });
  it(`T133 case C ${width} Home off, an empty new Activity, no Name: one line each at its field, nothing stored`, T, async () => {
    const page = await open(width), old = JSON.stringify({ ...w.quoteRow(), updated_at: 0 }), wrong: string[] = [];
    const near = async (line: string, at: string) => { for (const f of await message(page, line)) wrong.push(f); const gap = await js<number | null>(page, `T133.gapTo(${JSON.stringify(line)}, ${at})`); if (gap === null || gap > 24) wrong.push(`${line} stands ${gap} px from its field`); if (JSON.stringify({ ...w.quoteRow(), updated_at: 0 }) !== old) wrong.push(line + ": something was stored"); };
    await openName(w); await flip(page, /^Home$/, N); await saveTop(page); await near(L.vertical, `T133.at("Verticals", ${N})[0] && T133.holder([T133.at("Verticals", ${N}), T133.at("Life", ${N})])`);
    await openName(w); const sent = w.writes.length; await put(page, "activity", "New activity", N).catch(e => wrong.push("no New activity in the list: " + e.message.slice(0, 200)));
    const boxes = `T133.q("input:not([type=checkbox])", ${N}).filter(e => T133.after(T133.at("Activity", ${N})[0], e) && !/^lgq_/.test(e.value))`; await until(page, () => js<number>(page, boxes + ".length"), n => n > 0, 3000); await saveTop(page); await near(L.activity, `(${boxes}[0] || T133.field(/^Activity$/, ${N}))`); expect(w.writes.length, "an empty new Activity sends nothing").toBe(sent);
    await openName(w); await put(page, "name", "", N); await saveTop(page); await near(L.name, `T133.field(/^Name$/, ${N})`); clean("case C", wrong);
  });
  it(`T133 pairs 2 ${width} Settings: every answer that isn't good keeps the panel and what was typed, with the CMS's own line`, T, async () => {
    const page = await open(width), wrong: string[] = [];
    for (const [as, line] of width === 1280 ? REPLIES : REPLIES.filter(r => /^(field|lost)$/.test(r[0]))) try {
      await enter(w); const n = w.writes.length, typed = "Hello " + as; await openSettings(w); await put(page, "headline", typed); w.answer = { to: /PUT|PATCH/, as, times: 1 }; await saveOwn(page);
      for (const f of await message(page, line)) wrong.push(`${as}: ${f}`); if (!await js<boolean>(page, `!!${S}`)) { wrong.push(`${as}: the panel is closed`); continue; } if (await get(page, "headline") !== typed) wrong.push(`${as}: the headline is ${await get(page, "headline")}`);
      if (w.writes.length === n) wrong.push(as + ": nothing was sent"); await saveOwn(page); await until(page, () => w.version("West").lander_headline, h => h === typed, 5000); await page.waitForTimeout(400);
      if (w.version("West").lander_headline !== typed) wrong.push(`${as}: Save again stores ${w.version("West").lander_headline}`); if ((await js<string[]>(page, "T133.says()")).some(t => EITHER.test(t))) wrong.push(as + ": the line still stands after a good Save");
    } catch (e) { wrong.push(`${as}: ${(e as Error).message.slice(0, 300)}`); }
    clean("answers", wrong);
  });
  if (width === 1280) it("T133 pairs 2 after a lost answer the change is taken back: the store follows", T, async () => {
    const page = await open(width); await openSettings(w); await put(page, "headline", "Hello"); w.answer = { to: /PUT/, as: "lost", times: 1 }; await saveOwn(page); clean("lost", await message(page, UNSURE)); expect(w.version("West").lander_headline).toBe("Hello");
    await put(page, "headline", ""); await saveOwn(page); await until(page, () => w.version("West").lander_headline || "", h => h === "", 5000); expect(w.version("West").lander_headline || "").toBe("");
  });
  if (width === 1280) it("T133 pairs 7 the pages can't be read: the question says no word of the server and deletes nothing by itself", T, async () => {
    const page = await open(width), before = w.store(); w.reads = { to: /^GET \/(?!.*\/edit)/, as: "500" }; await item(w, "Delete"); const t = await until(page, () => js<string>(page, `${D} ? T133.text(${D}) : ""`), Boolean, 6000); await page.waitForTimeout(800);
    const now = await js<string>(page, `${D} ? T133.text(${D}) : ""`); expect(now, "a question; before: " + t).toMatch(/West/); expect(now).not.toMatch(/zebra|\(500\)|undefined/); expect(now, "the page's name, or that the pages can't be read").toMatch(/Winter|not (loaded|read)|try again|reload/i); expect(w.store() === before && !w.writes.length).toBe(true);
  });
  if (width === 1280) it("T133 pairs 7 a funnel with two versions: the question names the pages of both", T, async () => {
    const page = await open(width, { versions: true }); await ask(); const t = await until(page, () => js<string>(page, `T133.text(${D})`), x => /Winter/.test(x) && /Spring/.test(x), 5000); expect(t).toMatch(/Winter/); expect(t).toMatch(/Spring/); expect(t).toMatch(/2 versions/); expect(t).toContain(GOOD);
    await press(page, /^Cancel$/, D); await page.waitForTimeout(300); expect((await js<string[]>(page, `(() => {
      // 17d8be2389 shortened the action to + Page.
      const { more, q, box, isMore, CLICK, own } = T133, menu = more('West');
      const column = menu.closest('[data-funnel-col]');
      const stops = [...q('[data-add-page]', column), ...q(CLICK, column).filter(e => e !== menu && isMore(e))];
      const bottom = Math.min(...stops.map(e => box(e).top));
      return q('*', column).filter(e => box(e).bottom <= bottom + 1).map(own);
    })()`)).join(" "), "the number of versions stands in the head").toMatch(/\b2\b/);
  });
});
