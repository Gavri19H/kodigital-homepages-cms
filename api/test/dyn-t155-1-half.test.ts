import { isDeepStrictEqual } from "node:util";
// T155.1 Half a Save: West's Settings after a Save that was refused halfway. Rows 1 and 2 of the task's page, then the design of Settings
// in five states: folds open and folds closed again, each as it opens and with the refusal of row 1; folds open with the refusal of row 2.
// Not looked at (the page doesn't ask): a refused first write, a lost answer, two windows.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { IN_LANDER, IN_TRACKING, LANDER, OPEN, TRACKING, clean, enter, get, hit, js, message, noteBreak, openMenu, openSettings, put, saveOwn, startWorld, there, until, type Obj, type Page, type World } from "./helpers/dyn-t133-page";
import { breakIt, judge, picture, twice, type Region } from "./helpers/cms-design";

const T = { timeout: 200_000 }, S = "T133.settings()", HALF = "Saved, except Tracking. Try again.", NONE = "Not saved. Try again.";
const PANEL: Region = { root: '[data-t133="settings"]', panelSpacing: true };
const say = JSON.stringify;

/** West's Settings with both folds open; West has Good morning, bots on and a pixel. */
async function open(width: number) { const w = await startWorld(width, { set: true }); await enter(w); await openSettings(w); return w; }
/** Row 1 (headline too) or row 2: the change, Save, and only the funnel's own write is refused, once. Ends when a refusal is read. */
async function refuse(w: World, headline: boolean) {
  if (headline) await put(w.page, "headline", "Hello"); await put(w.page, "bots", false);
  w.answer = { to: /^(PUT|PATCH|POST) (?!\S*\/variants\/)/, as: "400", times: 1 }; await saveOwn(w.page);
  const read = await until(w.page, () => js<string[]>(w.page, String.raw`T133.says().filter(t => /Try again\.?$/.test(t))`), a => a.length > 0);
  if (!read.length) throw new Error(`no refusal after Save; sent ${say(w.writes)}; there stands: ${await there(w.page)}`); await w.page.waitForTimeout(600);
}
async function closeFolds(page: Page) { for (const f of [LANDER, TRACKING]) { const F = `T133.fold(/^${f}/, ${S})`; if (await js<boolean>(page, `T133.open(${F}) === true`)) await hit(page, F, "the fold " + f); if (await js(page, `T133.open(${F})`) !== false) throw new Error(`${f} doesn't close`); } await page.waitForTimeout(300); }

/** The writes, each one place and one value alone. A mark of the version that was read (updated_at, revision) is no setting. */
type Write = { path: string; body: Obj };
const HELLO = { at: /\/variants\//, key: "lander_headline", is: ["Hello"] as unknown[] }, BOTS = { at: /\/funnels\/(?!\S*\/variants\/)/, key: "bot_check", is: [false, 0] as unknown[] };
function sent(writes: Write[], want: (typeof HELLO)[]): string[] {
  const out: string[] = []; if (writes.length !== want.length) out.push(`${writes.length} writes instead of ${want.length}`);
  want.forEach((x, i) => { const r = writes[i]; if (!r) return; if (!x.at.test(r.path)) out.push(`write ${i + 1} goes to ${r.path}`); if (!x.is.includes(r.body[x.key])) out.push(`write ${i + 1} has ${x.key} ${say(r.body[x.key])}`);
    // T327 sends the previous values for conflict detection, separately from the patch.
    const read = r.body.read;
    const prior = x.key === "lander_headline"
      ? { content_version: read?.content_version, lander_headline: "Good morning" }
      : { meta_pixel_id: "123456789012345", bot_check: true, show_prior_answers: false, updated_at: read?.updated_at };
    if (!Number.isInteger(read?.content_version ?? read?.updated_at) || !isDeepStrictEqual(read, prior))
      out.push(`write ${i + 1} wrong previous values: ${say(read)}`);
    const more = Object.keys(r.body).filter(k => k !== x.key && k !== "read"); if (more.length) out.push(`write ${i + 1} also holds ${more.join(", ")}`); });
  return out.length ? [...out, "sent: " + say(writes)] : out;
}
/** What differs in a stored record, times aside. */
const changed = (a: Obj, b: Obj) => Object.keys({ ...a, ...b }).filter(k => !/_at$|revision/.test(k) && say(a[k]) !== say(b[k])).map(k => `${k}: ${say(a[k])} -> ${say(b[k])}`);
const stored = (w: World) => ({ version: { ...w.version("West") }, funnel: { ...w.funnel("West") }, eastVersion: { ...w.version("East") }, eastFunnel: { ...w.funnel("East") } });
/** What Settings shows. */
async function shows(page: Page, headline: string, bots: boolean): Promise<string[]> {
  if (!await js<boolean>(page, `!!${S}`)) return ["Settings is closed; there stands: " + await there(page)];
  const now = [await get(page, "headline"), await get(page, "bots")]; return say(now) === say([headline, bots]) ? [] : [`headline and bots are ${say(now)} instead of ${say([headline, bots])}`];
}
/** The line: once on the whole page, red 11.5 / 600 without a ground, and no other word on the Save. */
async function line(page: Page, words: string): Promise<string[]> {
  const out = await message(page, words); return [...out, ...await js<string[]>(page, String.raw`(() => { const out = [], L = T133.at(${say(words)});
    for (const e of L) { const s = getComputedStyle(e), is = [T133.rgb(s.color), parseFloat(s.fontSize), s.fontWeight].join(" "), g = T133.rgb(s.backgroundColor); if (is !== "#c0392b 11.5 600") out.push("the line is " + is + " instead of #c0392b 11.5 600"); if (g && g !== "#ffffff") out.push("the line has the ground " + g); }
    for (const e of T133.q("*")) { if (L.some(l => l === e || l.contains(e))) continue; const t = T133.text(e);
      if (/^(Saved\b|Not saved|Save not confirmed)|Try again\.?$/i.test(T133.own(e)) || e.matches("[role=alert]") && t && !L.some(l => e.contains(l) && T133.text(l) === t)) out.push("another word on the Save: " + t.slice(0, 120)); }
    return out; })()`)];
}
/** The line's place: beside Cancel and Save, or in a row of its own under them, 3 to 16 px clear; one line at 1280, at most two at 390. */
const place = (page: Page, words: string, width: number) => js<string[]>(page, String.raw`(() => { const L = T133.at(${say(words)}, ${S}), B = [/^Cancel$/, /^Save$/].map(w => T133.press(w, ${S})[0]); if (L.length !== 1 || !B[0] || !B[1]) return ["in Settings the line stands " + L.length + " times, Cancel and Save " + B.filter(Boolean).length];
  const out = [], r = document.createRange(); r.selectNodeContents(L[0]); const R = [...r.getClientRects()].filter(q => q.width > 1), tops = []; for (const q of R) if (!tops.some(t => Math.abs(t - q.top) < 4)) tops.push(q.top);
  if (tops.length > ${width === 390 ? 2 : 1}) out.push("the line breaks into " + tops.length + " lines");
  const more = ((parseFloat(getComputedStyle(L[0]).lineHeight) || R[0].height) - R[0].height) / 2, a = { left: Math.min(...R.map(q => q.left)), right: Math.max(...R.map(q => q.right)), top: Math.min(...R.map(q => q.top)) - more, bottom: Math.max(...R.map(q => q.bottom)) + more }, b = B.map(T133.box);
  const low = Math.max(...b.map(q => q.bottom)), high = Math.min(...b.map(q => q.top)), beside = a.top < low - 2 && a.bottom > high + 2, gap = Math.round(10 * (beside ? Math.min(...b.map(q => Math.max(q.left - a.right, a.left - q.right))) : a.top - low)) / 10;
  if (gap < 2.5 || gap > 16.5) out.push("the line stands " + gap + " px " + (beside ? "beside" : "under") + " Cancel and Save instead of 3 to 16"); return out; })()`);

/** A fault put on one element, inline and important; reads the same check again and takes the fault out. */
async function bent(page: Page, find: string, css: Record<string, string>, read: () => Promise<string[]>): Promise<string[]> {
  if (!await js<boolean>(page, `(() => { const e = ${find}; if (!e) return false; window.t155 = [e, e.getAttribute("style")]; e.style.setProperty("transition", "none", "important"); for (const [k, v] of Object.entries(${say(css)})) e.style.setProperty(k, v, "important"); return true; })()`)) return [];
  await js(page, "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))"); const red = await read();
  await js(page, `(() => { const [e, s] = window.t155; s === null ? e.removeAttribute("style") : e.setAttribute("style", s); })()`); return red;
}
/** The same check after its fault: red, and written down; a fault that stays unnoticed is a finding. */
const noticed = (wrong: string[], rule: string, what: string, before: string[], red: string[], like: RegExp) => { const r = red.find(t => like.test(t) && !before.includes(t)); if (r) noteBreak(rule, what, r.slice(0, 200)); else wrong.push(`the fault "${what}" isn't noticed: ${say(red).slice(0, 300)}`); };
const theLine = (words: string) => `(T133.at(${say(words)}, ${S})[0] || null)`;
async function placed(page: Page, words: string, width: number, rule: string, where: string): Promise<string[]> {
  const seen = await place(page, words, width), wrong = [...seen]; if (!await js<boolean>(page, `!!${theLine(words)}`)) return wrong;
  noticed(wrong, rule, `${where}: the line 80 px lower`, seen, await bent(page, theLine(words), { position: "relative", top: "80px" }, () => place(page, words, width)), /px (under|beside)/);
  noticed(wrong, rule, `${where}: the line 50 px wide`, seen, await bent(page, theLine(words), { display: "inline-block", width: "50px", "min-width": "0", "max-width": "50px", "white-space": "normal" }, () => place(page, words, width)), /breaks into/);
  return wrong;
}

// ---- The design: every measurable rule in every state. Layout, Side panel and Canvas have nothing to say here; Clear is the reviewer's.
type State = { screen: string; as: string; pic: string; folds: boolean; words?: string };
const STATES: State[] = [
  { screen: "screens-settings-more", as: "as it opens", pic: "screens-settings-more", folds: true },
  { screen: "screens-settings", as: "as it opens", pic: "screens-settings", folds: false },
  { screen: "screens-settings-more", as: "refused halfway", pic: "state-half-open", folds: true, words: HALF },
  { screen: "screens-settings", as: "refused halfway", pic: "state-half-closed", folds: false, words: HALF },
  { screen: "screens-settings-more", as: "refused whole", pic: "state-refused-only", folds: true, words: NONE },
];
const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
const REFUSAL = String.raw`T133.q("*", ${S}).find(e => /Try again\.?$/.test(T133.own(e)))`;
const plant = (html: string) => [`document.querySelector('${PANEL.root}').insertAdjacentHTML("beforeend", ${say(`<div id="t155-plant">${html}</div>`)})`, `document.getElementById("t155-plant").remove()`] as const;
/** Five tabs in this order; Back, Preview, Publish and Save on the line of the top Save. */
const bar = (page: Page) => js<string[]>(page, String.raw`(() => { const N = ["Screens", "Look", "Logic", "Data", "Launch"], h = T133.holder(N.map(n => T133.press(new RegExp("^" + n + "$")))), out = [];
  const tabs = h ? T133.q(T133.CLICK, h).filter(e => !e.parentElement.closest(T133.CLICK)).map(T133.text) : N.filter(n => T133.press(new RegExp("^" + n + "$")).length); if (tabs.join() !== N.join()) out.push("tabs " + tabs.join(", ") + " instead of " + N.join(", "));
  const top = T133.press(/^Save$/).filter(e => !${S}?.contains(e)).sort((a, b) => T133.box(a).top - T133.box(b).top)[0]; if (!top) return [...out, "no Save on top"];
  const mid = e => T133.box(e).top + T133.box(e).height / 2, L = T133.q(T133.CLICK).filter(e => Math.abs(mid(e) - mid(top)) < 20); for (const [n, w] of [["Back", /\b(back|quotes|funnels)\b/i], ["Preview", /preview/i], ["Publish", /^publish/i]]) if (!L.some(e => T133.is(e, w))) out.push("no " + n + " beside the top Save, only " + L.map(T133.spoken).join(", ")); return out; })()`);
/** The name of every setting that can be changed now. */
const names = (page: Page) => js<string[]>(page, `T133.q("input:not([type=hidden], [type=file]), select, textarea, [role=switch]", ${S}).flatMap(e => T133.nameOf(e).slice(0, 1))`);
/** The common settings always stand there, the others only in an open fold. */
const folded = (page: Page, folds: boolean) => js<string[]>(page, `[...${say(OPEN)}.filter(n => !T133.at(n, ${S}).length).map(n => n + " isn't there"), ...${say([...IN_LANDER, ...IN_TRACKING])}.filter(n => !!T133.at(n, ${S}).length !== ${folds}).map(n => n + ${say(folds ? " isn't in its open fold" : " stands there with its fold closed")})]`);

async function check(page: Page, rule: (typeof RULES)[number], s: State, width: number): Promise<string[]> {
  const where = `${s.pic} ${width}`, of = async (o: Region = PANEL) => (await judge(page, o)).filter(f => f.rule === rule).map(f => f.says), wrong: string[] = [];
  const planted = async (what: string, [put, undo]: readonly [string, string], o: Region = PANEL) => { if (!await breakIt(page, o, rule, `${where}: ${what}`, put, undo)) wrong.push(`the fault "${what}" isn't noticed`); };
  if (rule === "Funnel editor") { const seen = await bar(page); wrong.push(...seen); for (const n of ["Launch", "Publish"]) noticed(wrong, rule, `${where}: ${n} hidden`, seen, await bent(page, `T133.press(/^${n}$/)[0]`, { display: "none" }, () => bar(page)), n === "Launch" ? /^tabs/ : /^no Publish/); return wrong; }
  if (rule === "One place") {
    const all = await names(page); if (all.length < 2) wrong.push("only these settings have a name: " + say(all)); wrong.push(...twice(all).map(f => f.says)); const [put, undo] = plant("<label>Auction <select><option>Plain</option></select></label>");
    await js(page, put); const red = twice(await names(page)).map(f => f.says); await js(page, undo); noticed(wrong, rule, `${where}: a second Auction`, twice(all).map(f => f.says), red, /^auction/); return wrong;
  }
  if (rule === "Minimal") {
    const seen = await folded(page, s.folds); wrong.push(...seen); const n = s.folds ? "Facebook pixel ID" : "Auction"; noticed(wrong, rule, `${where}: ${n} gone`, seen, await bent(page, `T133.at("${n}", ${S})[0]`, { display: "none" }, () => folded(page, s.folds)), /isn't/);
    if (s.folds) return wrong; await js(page, width === 390 ? `${S}.scrollIntoView({ block: "start" })` : "scrollTo(0, 0)"); const fits = { ...PANEL, fits: true }; wrong.push(...await of(fits)); await planted("900 px more in the panel", plant('<div style="height:900px !important">Tall</div>'), fits); return wrong;
  }
  wrong.push(...await of());
  if (rule === "Words") await planted("a label of six words", plant('<label style="display:block !important">Check every new visitor for bots</label>'));
  if (rule === "Controls") await planted("a checkbox of the browser", plant('<input type="checkbox" style="appearance:auto !important;width:13px !important;height:13px !important">'));
  const styled = (find: string, css: string) => [`window.t155 = [${find}, ${find}.getAttribute("style")]; window.t155[0].style.cssText += ";transition:none !important;${css}"`, `window.t155[1] === null ? window.t155[0].removeAttribute("style") : window.t155[0].setAttribute("style", window.t155[1])`] as const;
  if (rule === "Look") {
    await planted("the name Auction in 15 px", styled(`T133.at("Auction", ${S})[0]`, "font-size:15px !important"));
    if (s.words) { await planted("the refusal in the colour of text", styled(REFUSAL, "color:#1a1f36 !important")); const seen = await line(page, s.words); wrong.push(...seen); }
  }
  if (rule === "Phone and computer") { await planted("Save 20 px wide", styled(`T133.press(/^Save$/, ${S})[0]`, "width:20px !important;min-width:0 !important;max-width:20px !important;overflow:hidden !important;white-space:nowrap !important")); if (s.words) wrong.push(...await placed(page, s.words, width, rule, where)); }
  return wrong;
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  describe("rows", () => {
    let w: World | undefined; afterEach(async () => { await w?.close(); w = undefined; });
    const start = async (headline: boolean) => { w = await open(width); const before = stored(w), store = w.store(); await refuse(w, headline); return { w, page: w.page, before, store }; };

    it(`T155.1 row 1 ${width} two writes, Hello alone, then bots off alone; stored is Hello, bots still on`, T, async () => {
      const { w, before } = await start(true), wrong = sent(w.writes, [HELLO, BOTS]), now = stored(w), two = w.writes.slice(0, 2);
      if (now.version.lander_headline !== "Hello" || !Number(now.funnel.bot_check)) wrong.push(`stored: ${say([now.version.lander_headline, now.funnel.bot_check])}`);
      // The server's own count of the version's changes goes up with Hello: no setting, so no finding. Only here: East's and every other field stand as they were.
      wrong.push(...changed(before.version, now.version).filter(c => !/^(lander_headline|content_version):/.test(c)), ...changed(before.funnel, now.funnel), ...changed(before.eastVersion, now.eastVersion), ...changed(before.eastFunnel, now.eastFunnel));
      if (two.length === 2) { noticed(wrong, "State", `row 1 ${width}: the two writes the other way round`, [], sent([two[1]!, two[0]!], [HELLO, BOTS]), /goes to/); noticed(wrong, "State", `row 1 ${width}: both values in the first write`, [], sent([{ ...two[0]!, body: { ...two[0]!.body, ...two[1]!.body } }, two[1]!], [HELLO, BOTS]), /also holds/); }
      clean("row 1, writes and store", wrong);
    });
    it(`T155.1 row 1 ${width} the line stands once near Cancel and Save, red, and no other refusal`, T, async () => {
      const { page } = await start(true), wrong = [...await line(page, HALF), ...await placed(page, HALF, width, "State", `row 1 ${width}`)];
      await js(page, `document.body.append(Object.assign(document.createElement("p"), { id: "t155-plant", textContent: ${say(NONE)} }))`); noticed(wrong, "State", `row 1 ${width}: a second refusal`, [], await line(page, HALF), /^another word on the Save: Not saved/); clean("row 1, the line", wrong);
    });
    it(`T155.1 row 1 ${width} Settings stands open with Hello typed and the switch off`, T, async () => {
      const { page } = await start(true), wrong = await shows(page, "Hello", false); clean("row 1, Settings", wrong);
      await put(page, "bots", true); noticed(wrong, "State", `row 1 ${width}: the switch back on`, [], await shows(page, "Hello", false), /^headline and bots/); clean("row 1, Settings", wrong);
    });
    it(`T155.1 row 1 ${width} after a reload Settings shows what is stored: Hello and bots on`, T, async () => {
      const { w, page } = await start(true); await js(page, "window.t155Before = 1"); await enter(w); expect(await js(page, "typeof window.t155Before"), "the page is loaded again").toBe("undefined"); await openSettings(w);
      const wrong = await shows(page, "Hello", true), left = await js<string[]>(page, String.raw`T133.says().filter(t => /Try again\.?$|^Saved, except/.test(t))`); if (left.length) wrong.push("after the reload there stands " + say(left)); clean("row 1, reload", wrong);
      await put(page, "headline", "Good morning"); noticed(wrong, "State", `row 1 ${width}: the old headline after the reload`, [], await shows(page, "Hello", true), /^headline and bots/); clean("row 1, reload", wrong);
    });
    it(`T155.1 row 2 ${width} one write, bots off alone; nothing is stored`, T, async () => {
      const { w, before, store } = await start(false), wrong = sent(w.writes, [BOTS]); if (w.store() !== store) wrong.push("something was stored: " + say([changed(before.version, stored(w).version), changed(before.funnel, stored(w).funnel)]));
      noticed(wrong, "State", `row 2 ${width}: the write sent twice`, [], sent([...w.writes, ...w.writes], [BOTS]), /writes instead of 1/); clean("row 2, writes and store", wrong);
    });
    it(`T155.1 row 2 ${width} Not saved stands once near Cancel and Save, Settings open, the switch still off`, T, async () => {
      const { page } = await start(false), wrong = [...await line(page, NONE), ...await placed(page, NONE, width, "State", `row 2 ${width}`), ...await shows(page, "Good morning", false)];
      await js(page, `document.body.append(Object.assign(document.createElement("p"), { id: "t155-plant", textContent: ${say(HALF)} }))`); noticed(wrong, "State", `row 2 ${width}: the line of row 1 too`, [], await line(page, NONE), /^another word on the Save: Saved, except/);
      await put(page, "bots", true); noticed(wrong, "State", `row 2 ${width}: the switch back on`, [], await shows(page, "Good morning", false), /^headline and bots/); clean("row 2, the line and the switch", wrong);
    });
  });

  // Both screens the task only uses: their pictures (they are proven by their own pass).
  describe("used screens", () => {
    let w: World | undefined; afterAll(async () => { await w?.close(); });
    it(`Design pictures screens-funnel and screens-actions ${width}`, T, async () => {
      w = await startWorld(width, { set: true }); await enter(w); expect(await js(w.page, "T133.columns()")).toEqual(["East", "West"]); await picture(w.page, "screens-funnel");
      await openMenu(w); expect(await js<string[]>(w.page, "T133.lines().map(l => l.text)")).toContain("Settings"); await picture(w.page, "screens-actions");
    });
  });

  for (const s of STATES) describe(`${s.screen} ${s.as}`, () => {
    let w: World | undefined, stands = false; afterAll(async () => { await w?.close(); });
    /** Opens the state once for all its rules; the picture is taken before the first fault. */
    const stand = async () => {
      if (stands) return w!.page; await w?.close(); w = await open(width); const page = w.page; if (s.words) await refuse(w, s.words === HALF); if (!s.folds) await closeFolds(page);
      await js(page, `(() => { const p = ${S}, e = ${s.words ? REFUSAL : "null"}; if (${width === 390} || !T133.inWindow(p)) p.scrollIntoView({ block: "start" }); if (e && !T133.inWindow(e)) e.scrollIntoView({ block: "center" }); })()`); await page.waitForTimeout(200); await picture(page, s.pic); stands = true; return page;
    };
    for (const rule of RULES) it(`Design ${rule} ${s.screen} ${width} ${s.as}`, T, async () => { const page = await stand(); clean(`${rule}, ${s.pic}`, await check(page, rule, s, width)); });
  });
});
