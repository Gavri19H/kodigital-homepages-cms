// T129.2 rows 9 to 13: the older engine in the way, the new one, test endings, every answer to a Save, and two states at a time.
import { describe, expect, it } from "vitest";
import { LINES, FOREIGN, add, controls, done, enter, hit, inWorld, isOpen, js, message, opened, openRow, plantText, press, proven, rowsOf, saveField, says, set, spoil, store, unfold, until, valueOf, type Obj, type Reply, type World } from "./helpers/dyn-t129-page";
import type { Page } from "playwright";

const AREA = /^PUT .*\/connectors(\?|$)/, FIELD = /^(PUT|POST|PATCH) (?!.*\/vault\/)/, ENDINGS = /ending/i;
const none = (page: Page) => js<string[]>(page, `T129.says().filter(t => ${JSON.stringify(Object.values(LINES))}.includes(t))`);
const typedPost = async (page: Page) => { await add(page, "Web address"); await set(page, /^name$/i, "Post"); await set(page, /^address$/i, "https://post.example/in"); };
/** What was typed is still there: in the open connection, or as a row of the list. */
const kept = async (page: Page, name: string) => (await rowsOf(page, [name]))[0]!.times === 1 || (await controls(page)).some(c => c.value === name) ? [] : [name + " is gone from the page"];
const release = async (w: World, page: Page) => { w.answer = null; w.hold = null; for (const h of w.held.splice(0)) h.go(); await page.waitForTimeout(600); };
/** Funnel started, Start for Pine: the event plan is a tab of its own and not changed here, so its own marks lead the way. */
async function planStart(page: Page) {
  const plus = page.locator('[data-l11-moment="quote_started"] [aria-label^="Add cell for Funnel started and Pine"]:visible');
  if (!await plus.count()) { await press(page, "Event plan"); await page.waitForTimeout(500); }
  await plus.first().click(); const cell = page.locator("[data-l11-cell]:visible"); await cell.locator('[name="event"]').fill("Start");
  await js(page, `T129.hit((T129.controls(document.querySelector("[data-l11-cell]")).find(c => /event or user properties/i.test(c.name)) || {}).e)`); const group = page.locator("select[data-t129-hit]"); if (await group.count()) await group.selectOption({ label: "Event" });
  await page.locator("[data-l11-apply-cell]:visible").click(); await page.waitForTimeout(300);
}
const saveAll = async (page: Page) => { if (await js<boolean>(page, "T129.hit(T129.saves()[0])")) { const at = page.locator("[data-t129-hit]"); if (!await at.isDisabled()) { await at.click(); await page.waitForTimeout(300); return; } } await page.locator("[data-l11-save]:visible").first().click(); await page.waitForTimeout(300); };

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it("T129.2 row 9 (18) older engine, no connection yet: the first one with Start is refused with one line and kept", { timeout: 60_000 }, () => inWorld(width, { older: true }, async (w, page) => {
    await add(page, "Amplitude"); await set(page, /^name$/i, "Pine"); await done(page); if (await isOpen(page)) await store(page); if (!w.writes.length) { await planStart(page); await saveAll(page); }
    await proven("T129.2 row 9 " + width, async () => [...await message(page, LINES.older), ...w.stored().connectors.length ? ["it is stored"] : [], .../Pine/.test((await says(page)).join(" ")) || (await controls(page)).some(c => c.value === "Pine") ? [] : ["Pine is gone from the page"]], "the server's words", () => plantText(page, "Zebra row 7 broke"));
  }));
  it("T129.2 row 10 the same on the new engine: stored with Start", { timeout: 60_000 }, () => inWorld(width, {}, async (w, page) => {
    await add(page, "Amplitude"); await set(page, /^name$/i, "Pine"); await done(page); if (await isOpen(page)) await store(page); await planStart(page); await saveAll(page);
    const read = async () => { const a = w.stored(), c = a.connectors as Obj[], cells = a.plan.flatMap((m: Obj) => m.cells.map((x: Obj) => [m.moment, x.event, x.connector_id === c[0]?.id].join())); return [...c.map(x => x.name).join() === "Pine" ? [] : ["stored: " + c.map(x => x.name).join()], ...cells.join(" ") === "quote_started,Start,true" ? [] : ["cells: " + cells.join(" ")], ...await none(page)]; };
    await until(page, () => w.raw(), t => t.includes("Start")); await proven("T129.2 row 10 " + width, read, "another event stored", () => spoil(w, a => { a.plan[0].cells[0].event = "Stop"; }));
  }));
  it("T129.2 row 11 Test email endings 'bad': one brief example, no word of the server, nothing stored", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await set(page, ENDINGS, "bad"); const was = await says(page); await saveField(page, ENDINGS);
    const read = async () => { const news = await until(page, async () => (await says(page)).filter(t => !was.includes(t)), L => L.some(t => /@/.test(t)), 6000), ex = news.filter(t => /@[a-z.]+/i.test(t)), out: string[] = []; if (ex.length !== 1) out.push("examples: " + JSON.stringify(news)); if (ex.some(t => t.split(/\s+/).length > 12)) out.push("too long: " + ex[0]); for (const t of news) if (FOREIGN.test(t)) out.push("foreign words: " + t);
      if (w.raw().includes('"bad"')) out.push("bad is stored"); if (await valueOf(page, ENDINGS) !== "bad") out.push("what was typed is gone"); return out; };
    await proven("T129.2 row 11 " + width, read, "a second example", () => plantText(page, "Use an ending like @example.com."));
  }));
  it("T129.2 row 13 @test.com is saved on an empty 204, and stays when another setting is saved afterwards (pair 6)", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await set(page, ENDINGS, "@test.com"); w.answer = { to: FIELD, as: "204", times: 1 }; await saveField(page, ENDINGS); await until(page, () => w.raw(), t => t.includes("@test.com")); await page.waitForTimeout(500);
    expect(await none(page), "an empty 204 is a yes").toEqual([]); w.answer = null; if (!await isOpen(page)) await opened(w, "Pine"); await unfold(page); expect(await valueOf(page, ENDINGS)).toBe("@test.com");
    await set(page, /^name$/i, "Spruce"); await store(page); await until(page, () => w.raw(), t => t.includes("Spruce"));
    await proven("T129.2 row 13 " + width, async () => { const c = w.stored().connectors[0]; return [c.name, JSON.stringify(c).includes("@test.com"), (await none(page)).join()].join() === "Spruce,true," ? [] : ["stored: " + JSON.stringify(c).slice(0, 300) + (await none(page)).join()]; }, "the old value back", () => spoil(w, a => { a.connectors[0] = { ...JSON.parse(JSON.stringify(a.connectors[0]).replace("@test.com", "")) }; }));
  }));
  const kinds: [Reply, string][] = width === 1280 ? [["400", LINES.refused], ["412", LINES.refused], ["500", LINES.unsure], ["503", LINES.unsure], ["letters", LINES.unsure], ["cut", LINES.unsure], ["204", LINES.unsure], ["lost", LINES.unsure], ["silence", LINES.unsure]] : [["400", LINES.refused], ["lost", LINES.unsure]];
  for (const [as, line] of kinds) it(`T129.2 row 12 Save of Post answered with ${as}: ${line} The next Save stores it once`, { timeout: 90_000 }, () => inWorld(width, {}, async (w, page) => {
    await typedPost(page); w.answer = { to: AREA, as, times: 1 }; await store(page);
    await proven(`T129.2 row 12 ${as} ${width}`, async () => [...await message(page, line, as === "silence" ? 22_000 : 6000), ...await kept(page, "Post")], "the line taken away", () => js(page, `T129.lines(${JSON.stringify(line)}).forEach(e => e.remove())`));
    await release(w, page); await store(page); await until(page, () => w.stored().connectors.length, n => n > 0); await page.waitForTimeout(600);
    expect((w.stored().connectors as Obj[]).map(c => c.name), "stored once").toEqual(["Post"]); expect(await js<string[]>(page, `T129.says().filter(t => /not (saved|confirmed)|another window/i.test(t))`), "no refusal of one's own write").toEqual([]);
  }));
  it("T129.2 a second window was faster: one line, its change stays, what was typed here stays too", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine", "Fern"] }, async (w, page) => {
    await opened(w, "Pine"); await set(page, /^name$/i, "Mine"); const other = await w.window(); await enter(w, other); await opened(w, "Fern", other); await set(other, /^name$/i, "Theirs"); await store(other); await until(page, () => w.raw(), t => t.includes("Theirs")); await other.close(); await store(page);
    await proven("T129.2 other window " + width, async () => [...await message(page, LINES.other), ...(w.stored().connectors as Obj[]).map(c => c.name).join() === "Pine,Theirs" ? [] : ["stored: " + w.raw().slice(0, 300)], ...await kept(page, "Mine")], "their change overwritten", () => spoil(w, a => { a.connectors[1].name = "Fern"; }));
  }));
  it("T129 pair 2 a refusal and a second row pressed: one row open at most, nothing typed is lost silently", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await add(page, "Web address"); await set(page, /^name$/i, "Post"); await set(page, /^address$/i, "http://post.example/in"); await store(page); await message(page, LINES.https); await openRow(w, "Pine").catch(() => {}); await page.waitForTimeout(300);
    expect(await js<number>(page, `T129.q("input").filter(e => /^name$/i.test(T129.nameOf(e))).length`)).toBeLessThanOrEqual(1); expect([...await kept(page, "Post"), ...w.asked.length ? ["asked"] : []].filter(t => t !== "asked").length === 0 || w.asked.length > 0, "Post stands there or was asked about").toBe(true); expect(w.stored().connectors.length).toBe(1);
  }));
  it("T129 pair 4 a late answer: what was typed since stays, the first Save is stored", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine", "Fern"] }, async (w, page) => {
    await opened(w, "Fern"); await set(page, /^name$/i, "First"); w.hold = AREA; await store(page); await until(page, () => w.held.length, n => n > 0); if (!await isOpen(page)) await opened({ ...w, names: ["Pine", "First"] } as World, "Pine"); await set(page, /^name$/i, "Later"); await release(w, page);
    await proven("T129 pair 4 " + width, async () => [...await valueOf(page, /^name$/i) === "Later" ? [] : ["the box reads " + await valueOf(page, /^name$/i)], ...w.raw().includes('"First"') ? [] : ["First isn't stored"], ...w.raw().includes("Later") ? ["Later is stored"] : []], "the late answer writes over it", () => set(page, /^name$/i, "First"));
  }));
  it("T129 pair 5 a refused Save while a row is open: the typed words stay and are stored by the next one", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); w.answer = { to: AREA, as: "400", times: 1 }; await store(page); expect([...await message(page, LINES.refused), ...await kept(page, "Spruce")]).toEqual([]); expect(w.raw()).not.toContain("Spruce"); await store(page); await until(page, () => w.raw(), t => t.includes("Spruce")); expect(w.stored().connectors[0].name).toBe("Spruce");
  }));
  it("T129 pair 7 Remove, its question, Cancel there: all stays, typed words too; then Remove and Save take only this one", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine", "Adler"] }, async (w, page) => {
    const ask = `(() => { for (const c of T129.q("button").filter(e => /^cancel$/i.test(T129.text(e)))) for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) { if (T129.q("button", p).some(e => /^remove$/i.test(T129.text(e)))) { if (!T129.controls(p).some(k => /^name$/i.test(k.name))) return T129.mark("ask", p); break; } } return null; })()`;
    await opened(w, "Pine"); await set(page, /^name$/i, "Spruce"); await press(page, "Remove", {}, "T129.box()"); expect(await until(page, () => js<boolean>(page, `!!${ask}`), Boolean, 4000), "a question with Remove and Cancel").toBe(true); await hit(page, `T129.pressable(/^cancel$/i, ${ask})[0]`, "Cancel of the question"); expect(await kept(page, "Spruce")).toEqual([]); expect(w.raw()).toContain("Pine"); expect(w.writes).toEqual([]);
    if (!await isOpen(page)) await openRow({ ...w, names: ["Spruce", "Adler"] } as World, "Spruce"); await press(page, "Remove", {}, "T129.box()"); await until(page, () => js<boolean>(page, `!!${ask}`), Boolean, 4000); await hit(page, `T129.pressable(/^remove$/i, ${ask})[0]`, "Remove of the question"); if (w.raw().includes("Pine")) await saveAll(page); await until(page, () => w.raw(), t => !t.includes("Pine"));
    const a = w.stored(); expect([(a.connectors as Obj[]).map(c => c.name).join(), a.plan.flatMap((m: Obj) => m.cells.map((c: Obj) => c.event)).join()]).toEqual(["Adler", "First,Second"]);
  }));
});
