// T133 cases A, B, C and PAIRS 1, 2, 7: refusals, lost answers, two Saves. The lines are those of the task's page, letter for letter.
import { afterEach, describe, expect, it } from "vitest";
import { GOOD, L, LONG, clean, enter, flip, get, item, js, message, noteBreak, openName, openSettings, press, put, saveOwn, saveTop, startWorld, there, until, type Options, type Reply, type World } from "./helpers/dyn-t133-page";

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
    await press(page, /^Cancel$/, D); await page.waitForTimeout(300); expect((await js<string[]>(page, "T133.above('West').map(T133.own)")).join(" "), "the number of versions stands in the head").toMatch(/\b2\b/);
  });
});
