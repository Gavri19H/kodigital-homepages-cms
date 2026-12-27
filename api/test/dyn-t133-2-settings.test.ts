// T133.2 Settings and Name: six rows at 390 and 1280. Expected words and order from THE SCREEN of the task's page.
import { afterEach, describe, expect, it } from "vitest";
import { IN_LANDER, IN_TRACKING, L, LANDER, OPEN, SIX, TRACKING, clean, enter, flip, get, js, message, noteBreak, openName, openSettings, pickPicture, press, put, saveOwn, saveTop, shownPictures, startWorld, there, unfold, until, type Options, type World } from "./helpers/dyn-t133-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 150_000 }, S = "T133.settings()", N = "T133.name()";
const open = async (width: number, o: Options = {}) => { w = await startWorld(width, o); await enter(w); return w.page; };
/** Each of these words stands once in the place, one under the other in this order. */
const order = (root: string, words: readonly string[]) => js<string[]>(w.page, `(() => { const out = []; let last = -1; for (const t of ${JSON.stringify(words)}) { const all = T133.at(t, ${root}); if (all.length !== 1) { out.push(t + " stands " + all.length + " times"); continue; } const y = T133.box(all[0]).top; if (y < last - 1) out.push(t + " stands too high"); last = y; } return out; })()`);
const panelFaults = (root: string, width: number) => js<string[]>(w.page, `(() => { const p = ${root}, r = T133.box(p), out = []; if (T133.rgb(getComputedStyle(p).backgroundColor) !== "#ffffff") out.push("the panel isn't white"); if (${width} > 800 ? Math.abs(r.width - 290) > 1 : r.width < 340) out.push("the panel is " + Math.round(r.width) + " px wide"); return out; })()`);

for (const width of [1280, 390]) describe(`T133.2 ${width}px`, () => {
  it(`T133.2 row 1 ${width} Settings of West: one white panel, the rare settings folded, each once`, T, async () => {
    const page = await open(width), before = w.store(); await openSettings(w, "West", false);
    const closed = async () => [...await panelFaults(S, width), ...await order(S, ["West", ...OPEN, LANDER, TRACKING]), ...(await js<string[]>(page, `[...${JSON.stringify([...IN_LANDER, ...IN_TRACKING])}].filter(t => T133.at(t, ${S}).length)`)).map(t => t + " stands there while its fold is closed"),
      ...(await js<string[]>(page, `T133.says(${S})`)).filter(t => ![..."West,Cancel,Save".split(","), ...OPEN, LANDER, TRACKING].includes(t) && !/^(—|–|-)? ?(none|no auction|choose)/i.test(t) && t !== "Default Funnel Design").map(t => "more than THE SCREEN: " + t)];
    clean("closed", await closed());
    await js(page, `(() => { const e = document.createElement("div"); e.textContent = "Auction"; ${S}.append(e); })()`); const red = await closed(); expect(red.length, "blind for a setting twice").toBeGreaterThan(0); noteBreak("One place", `Settings ${width}: Auction a second time`, red[0]!);
    await enter(w); await openSettings(w);
    clean("open", [...await order(S, ["West", ...OPEN, LANDER, ...IN_LANDER, TRACKING, ...IN_TRACKING]), ...await order(S, ["Cancel"]), ...await order(S, ["Save"])]);
    const feet = await js<any[]>(page, `["Cancel", "Save"].map(t => T133.box(T133.press(new RegExp("^" + t + "$"), ${S})[0])).concat([T133.box(${S})]).map(r => ({ l: r.left, r: r.right, t: r.top, b: r.bottom }))`);
    expect(feet[0].r <= feet[1].l && Math.abs(feet[0].t - feet[1].t) < 2 && feet[2].r - feet[1].r < 20, "Cancel left of Save, Save at the right: " + JSON.stringify(feet)).toBe(true);
    clean("one picker, as today", await order(S, ["Upload"])); clean("Library", await order(S, ["Library"])); clean("AI", await order(S, ["Create with AI"]));
    expect(await js(page, `T133.press(/^Rules$/, ${S}).length`), "no Rules without an auction").toBe(0);
    expect(w.store() === before && !w.writes.length, "opening alone stores nothing: " + JSON.stringify(w.writes)).toBe(true);
  });
  it(`T133.2 row 1 ${width} a fold with something set says so in grey, one with nothing doesn't`, T, async () => {
    const read = (f: string) => js<{ t: string; grey: string[] }>(w.page, `(() => { const e = T133.fold(/^${f}/, ${S}); return { t: T133.text(e), grey: T133.q("*", e).filter(x => T133.own(x) && T133.own(x) !== "${f}").map(x => T133.rgb(getComputedStyle(x).color)) }; })()`);
    await open(width); await openSettings(w, "West", false); expect([(await read(LANDER)).t, (await read(TRACKING)).t]).toEqual([LANDER, TRACKING]); await w.close();
    await open(width, { set: true }); await openSettings(w, "West", false);
    for (const f of [LANDER, TRACKING]) { const r = await read(f); expect(r.t.length, JSON.stringify(r)).toBeGreaterThan(f.length + 1); expect(r.grey.length && r.grey.every(c => c === "#8a93a3" || c === "#6b7486"), JSON.stringify(r)).toBe(true); }
  });
  it(`T133.2 row 2 ${width} Rules opens the rules of the picked auction, before any Save; none without an auction`, T, async () => {
    const page = await open(width); let look: unknown[] = []; await openSettings(w);
    for (const [n, not] of [["Amber", "Plain"], ["Plain", "Amber"]] as const) {
      await put(page, "auction", n); const link = `T133.press(/^(Rules|Eligibility and redirect rules)$/, ${S}).filter(e => e.matches("a[href]"))`; expect(await until(page, () => js<number>(page, link + ".length"), x => x === 1, 3000), "one link Rules; there stands: " + await there(page, S)).toBe(1);
      if (n === "Plain") look = [await js(page, `T133.text(${link}[0])`), await js(page, `T133.rgb(getComputedStyle(${link}[0]).color)`)];
      const tab = await page.context().newPage(); await tab.goto(await js<string>(page, link + "[0].href"), { waitUntil: "domcontentloaded" });
      const seen = await until(tab, async () => (await js<string[]>(tab, "T133.chosen()").catch(() => [])).join(" | ") + " | " + await there(tab).catch(() => ""), t => new RegExp(n).test(t) && /rule/i.test(t), 10_000);
      expect(seen, "the screen behind Rules").toMatch(new RegExp(n)); expect(seen).toMatch(/rules/i); expect((await js<string[]>(tab, "T133.chosen()")).join(" | "), "not the other auction").not.toMatch(new RegExp(not)); await tab.close();
    }
    await put(page, "auction", ""); await page.waitForTimeout(300); expect(await js(page, `T133.press(/^(Rules|Eligibility.*)$/, ${S}).length`), "no link without an auction").toBe(0); expect(w.writes).toEqual([]); expect(look, "the words and the blue of the link").toEqual(["Rules", "#2a5d93"]);
  });
  it(`T133.2 row 3 ${width} Hello as Headline, Save pressed twice: one write, only West's headline`, T, async () => {
    const page = await open(width), east = JSON.stringify(w.version("East")), old = w.version("West"), funnels = JSON.stringify(w.funnels().map(f => ({ ...f, updated_at: 0 }))); await openSettings(w); await put(page, "headline", "Hello");
    w.hold = true; await saveOwn(page); await until(page, () => w.held.length, n => n > 0, 5000); await page.locator("[data-t133-hit]").first().click({ force: true, timeout: 800 }).catch(() => {}); await page.waitForTimeout(3000);
    expect(await js(page, `!!${S}`), "the panel stays until it is stored").toBe(true); expect(await get(page, "headline")).toBe("Hello"); w.hold = false; for (const h of w.held.splice(0)) h(); await until(page, () => w.replies.length, n => n > 0); await page.waitForTimeout(1000);
    expect(w.writes.length, JSON.stringify(w.writes)).toBe(1); const now = w.version("West"), changed = Object.keys(now).filter(k => now[k] !== old[k] && !/^(content_version|updated_at)$/.test(k)); expect(changed).toEqual(["lander_headline"]); expect(now.lander_headline).toBe("Hello");
    expect(Object.keys(w.writes[0]!.body).filter(k => /lander_(?!headline)|auction|design|pixel|bot|prior|pages|sections/.test(k)), "the write names only what changed").toEqual([]);
    expect([JSON.stringify(w.version("East")), JSON.stringify(w.funnels().map(f => ({ ...f, updated_at: 0 })))]).toEqual([east, funnels]);
    await enter(w); await openSettings(w); expect(await get(page, "headline"), "after a reload").toBe("Hello");
  });
  it(`T133.2 row 7 ${width} (S0-0578) the picture belongs to the funnel in the panel's head, not to the one in the address`, T, async () => {
    const page = await open(width, { pictures: true }), urls = () => ["East", "West"].map(n => String(w.version(n).lander_hero_media_url)), stored = ["/media/east.webp", "/media/west.webp"], wrong: string[] = [];
    const shows = async (n: string, want: string, when: string) => { const s = await until(page, () => shownPictures(page), x => x.length === 1 && x[0] === want, 4000); if (JSON.stringify(s) !== JSON.stringify([want])) wrong.push(`${when}: the panel of ${n} shows ${JSON.stringify(s)}, not ${want}`); };
    expect(page.url(), "the address is on East").toContain(w.variants.East); await openSettings(w); await shows("West", "west", "opened"); await pickPicture(page); await shows("West", "hero", "picked");
    await press(page, /^Cancel$/, S); await page.waitForTimeout(600); if (JSON.stringify(urls()) !== JSON.stringify(stored) || w.writes.length) wrong.push(`Cancel: stored is ${JSON.stringify(urls())}, sent ${JSON.stringify(w.writes)}`);
    if (!await js<boolean>(page, `!!${S}`)) await openSettings(w); else await unfold(page); await shows("West", "west", "after Cancel");
    await enter(w); await openSettings(w); await pickPicture(page); await saveOwn(page); await until(page, () => urls()[1], u => /hero/.test(String(u)), 5000); await page.waitForTimeout(600);
    if (!/hero/.test(urls()[1]!) || urls()[0] !== stored[0]) wrong.push(`Save: East and West hold ${JSON.stringify(urls())}, sent ${JSON.stringify(w.writes)}`);
    await enter(w); await openSettings(w); await shows("West", "hero", "after a reload"); await enter(w); await openSettings(w, "East"); await shows("East", "east", "after a reload"); clean("row 7", wrong);
  });
  it(`T133.2 row 4 ${width} Name: Name, Activity, a row with a switch per vertical, each once; Copy copies the reference ID`, T, async () => {
    const page = await open(width); await openName(w); clean("the panel", [...await panelFaults(N, width), ...await order(N, ["Name", "Activity", "Home"])]);
    for (const v of ["Home", ...SIX]) { clean("the row " + v, await order(N, [v])); const s = await js<any>(page, `(() => { const s = T133.sw(/^${v}$/, ${N}), l = T133.at("${v}", ${N})[0]; if (!s || !T133.seen(s)) return null; const a = T133.box(l), b = T133.box(s), p = T133.box(${N}); return { on: T133.on(s), right: b.left > a.left && p.right - b.right < 24, line: Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 8 }; })()`); expect(s, v + "; there stands: " + await there(page, N)).toEqual({ on: v === "Home", right: true, line: true }); }
    expect([await get(page, "name", N), await get(page, "activity", N)]).toEqual(["Cover", "Insurance"]);
    const id = await js<any>(page, `(() => { const e = T133.q("*", ${N}).find(e => T133.own(e).includes("${w.quote}")); return e ? { grey: T133.rgb(getComputedStyle(e).color), high: T133.box(e).height } : null; })()`); expect(id, "a grey line with the reference ID").not.toBeNull(); expect(["#8a93a3", "#6b7486"]).toContain(id.grey); expect(id.high).toBeLessThan(24);
    await press(page, /^Copy( reference ID)?$/i, N, { root: N }); expect(await page.evaluate("navigator.clipboard.readText()")).toBe(w.quote); expect(w.writes).toEqual([]);
  });
  it(`T133.2 rows 5 and 6 ${width} Home off is refused at the top Save; Home on and Summer is stored`, T, async () => {
    const page = await open(width), old = w.quoteRow(), funnels = JSON.stringify([w.version("East"), w.version("West"), w.funnels().map(f => f.funnel_name)]); await openName(w);
    await flip(page, /^Home$/, N); await saveTop(page); clean("row 5", await message(page, L.vertical)); await page.waitForTimeout(500); expect(w.quoteRow().verticals_json).toBe(old.verticals_json);
    await flip(page, /^Home$/, N); await put(page, "name", "Summer", N); await saveTop(page); await until(page, () => w.quoteRow().quote_name, n => n === "Summer"); await page.waitForTimeout(500); await openName(w);
    expect(await get(page, "name", N)).toBe("Summer"); const now = w.quoteRow(); expect([now.quote_name, now.activity, now.verticals_json, now.default_funnel_id]).toEqual(["Summer", old.activity, old.verticals_json, old.default_funnel_id]);
    expect(JSON.stringify([w.version("East"), w.version("West"), w.funnels().map(f => f.funnel_name)]), "East and West unchanged").toBe(funnels);
  });
});
