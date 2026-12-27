// T165: the line that refuses a picture in a funnel's Settings looks like every refusal of the CMS. Words, colours, sizes and places are
// those of the task's page and of the approved design; the world, the eyes and the hands are T133's (its row R1), the measuring is the shared one.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { LANDER, clean, enter, hit, js, openMenu, openSettings, shownPictures, startWorld, there, unfold, until, uploadFile, type Page, type Upload, type World } from "./helpers/dyn-t133-page";

const T = { timeout: 120_000 }, S = "T133.settings()", ROOT = "[data-t133=settings]", LINE = "[data-t133=line]", BUSY = "Uploading…";
const REFUSED = {
  large: { as: "size", line: "This picture is too large. Pick a smaller one." },
  text: { as: "type", line: "This file isn’t a picture. Pick another one." },
  storage: { as: "storage", line: "No picture came back. Try again." },
} as const satisfies Record<string, { as: Upload; line: string }>;
type Refusal = keyof typeof REFUSED;
const EVERY = [...Object.values(REFUSED).map(r => r.line), BUSY];

/** In the page: what a line looks like, what stands next to it, and hands that put one fault in and take it out again. */
const LOOK = String.raw`window.T165 = (() => {
  const T = () => window.T133, S = () => T().settings(), box = e => e.getBoundingClientRect(), one = s => document.querySelector(s);
  const texts = e => [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()), short = e => (T().spoken(e) || T().own(e) || e.tagName.toLowerCase()).slice(0, 30);
  /** The lines of an element's own words; a line is as high as its line height, not as its letters. */
  const rows = e => { const r = document.createRange(), h = parseFloat(getComputedStyle(e).lineHeight), all = new Map(); for (const n of texts(e)) { r.selectNodeContents(n); for (const q of r.getClientRects()) { if (q.width < 1) continue; const m = q.top + q.height / 2, half = (h || q.height) / 2, k = Math.round(m), old = all.get(k); all.set(k, { left: Math.min(q.left, old?.left ?? q.left), right: Math.max(q.right, old?.right ?? q.right), top: m - half, bottom: m + half }); } } return [...all.values()]; };
  const joined = L => ({ left: Math.min(...L.map(r => r.left)), right: Math.max(...L.map(r => r.right)), top: Math.min(...L.map(r => r.top)), bottom: Math.max(...L.map(r => r.bottom)) });
  const line = t => T().mark("line", T().at(t)[0]);
  const upload = () => T().press(/^Upload$/, S())[0], buttons = () => ["Upload", "Library", "AI image"].map(n => T().press(new RegExp("^" + n + "$"), S())[0]).filter(Boolean);
  /** Everything painted in the panel but the line itself: words, controls, pictures, lines, grounds. */
  const painted = me => { const out = [], add = (e, r) => out.push({ what: short(e), left: r.left, right: r.right, top: r.top, bottom: r.bottom }); for (const e of [S(), ...T().q("*", S())]) { if (me.contains(e)) continue; const s = getComputedStyle(e), r = box(e), around = e.contains(me);
      if (!around) { if (e.matches("button, input, select, textarea, img, svg, video, [role=switch], [role=button]") || s.backgroundImage !== "none" || !["", "#ffffff"].includes(T().rgb(s.backgroundColor))) add(e, r); else for (const x of rows(e)) add(e, x); }
      for (const [side, at] of [["Top", r.top], ["Bottom", r.bottom]]) { const c = T().rgb(s["border" + side + "Color"]); if (parseFloat(s["border" + side + "Width"]) > 0 && s["border" + side + "Style"] !== "none" && c && c !== "#ffffff") add(e, { left: r.left, right: r.right, top: at, bottom: at }); } } return out; };
  const facts = t => { const all = T().at(t), e = line(t); if (!e) return { n: 0 }; e.scrollIntoView({ block: "center" });
    const s = getComputedStyle(e), L = rows(e), b = joined(L), mid = (b.top + b.bottom) / 2, grounds = [], cuts = []; let above = null, below = null;
    for (let p = e; p && p !== S(); p = p.parentElement) { const c = getComputedStyle(p), g = T().rgb(c.backgroundColor); if (g && g !== "#ffffff" || c.backgroundImage !== "none") grounds.push((g || c.backgroundImage) + " behind " + p.tagName.toLowerCase()); if (["Top", "Right", "Bottom", "Left"].every(d => parseFloat(c["border" + d + "Width"]) > 0 && c["border" + d + "Style"] !== "none")) grounds.push("a frame around " + p.tagName.toLowerCase()); }
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) { const c = getComputedStyle(p), r = box(p); if (c.overflowX !== "visible" && (b.left < r.left - 1 || b.right > r.right + 1) || c.overflowY !== "visible" && !/auto|scroll/.test(c.overflowY) && (b.top < r.top - 2 || b.bottom > r.bottom + 2)) cuts.push("cut by " + p.tagName.toLowerCase()); }
    if (b.left < box(S()).left || b.right > box(S()).right + 0.5 || b.left < 0 || b.right > innerWidth) cuts.push("past the panel's edge"); if (/\u2026$/.test(T().own(e)) && t !== "Uploading\u2026") cuts.push("ends in \u2026");
    for (const r of L) for (const x of [r.left + 2, (r.left + r.right) / 2, r.right - 2]) { const top = document.elementFromPoint(x, (r.top + r.bottom) / 2); if (!top || top !== e && !top.contains(e) && !e.contains(top)) cuts.push("covered by " + (top ? short(top) : "the window's edge")); }
    for (const r of painted(e)) { if (Math.min(r.right, b.right) - Math.max(r.left, b.left) < 1) continue; const up = (r.top + r.bottom) / 2 < mid, gap = Math.round((up ? b.top - r.bottom : r.top - b.bottom) * 10) / 10; if (up ? !above || gap < above.gap : !below || gap < below.gap) up ? above = { gap, what: r.what } : below = { gap, what: r.what }; }
    return { n: all.length, color: T().rgb(s.color), size: s.fontSize, weight: s.fontWeight, font: s.fontFamily.split(",")[0].replace(/["']/g, ""), see: s.opacity, grounds, cuts: [...new Set(cuts)], lines: L.length, above, below, under: buttons().length ? Math.round((b.top - Math.max(...buttons().map(x => box(x).bottom))) * 10) / 10 : null }; };
  /** Places where a file could be chosen that a person sees. */
  const fileBoxes = () => [...T().q("input[type=file]", S()).map(() => "a file box"), ...T().q("button, a[href], [role=button], label", S()).filter(e => /^(Upload|Browse|Choose|Pick|Select)\b/i.test(T().spoken(e))).filter((e, i, a) => !a.some(x => x !== e && x.contains(e))).map(T().spoken)];
  const words = () => T().q("*", S()).filter(e => T().own(e)).map(e => T().own(e));
  /** Words on the buttons' line and under it that weren't in the panel before. */
  const fresh = before => { const u = box(upload()), old = [...before]; return T().q("*", S()).filter(e => T().own(e)).filter(e => { const i = old.indexOf(T().own(e)); if (i >= 0) { old.splice(i, 1); return false; } return box(e).top > u.top - 4 && box(e).top < u.bottom + 80; }).map(e => T().own(e)); };
  const drawn = file => T().q("*", S()).some(e => e.matches("img") && e.src.includes(file) && e.complete && e.naturalWidth > 0 || getComputedStyle(e).backgroundImage.includes(file));
  const editor = () => { const h = T().holder([T().press(/^Screens$/), T().press(/^Launch$/)]); if (!h) return ["no tabs Screens and Launch"]; T().mark("tabs", h); const names = T().q("[role=tab], button, a[href]", h).map(T().text), out = [], low = box(h).bottom, top = T().q("button, a[href], [role=button]").filter(e => box(e).bottom <= low && !h.contains(e)).map(T().spoken);
    if (names.join() !== "Screens,Look,Logic,Data,Launch") out.push("tabs " + JSON.stringify(names)); for (const [n, w] of [["Back", /\bback\b|^quotes$/i], ["Preview", /^preview\b/i], ["Publish", /^publish\b/i], ["Save", /^save$/i]]) if (!top.some(t => w.test(t))) out.push("no " + n + " on top, only " + JSON.stringify(top)); return out; };
  const minimal = t => { const f = T().fold(/^Opening lander/, S()), out = []; if (!f) return ["no fold Opening lander"];
    const five = { "Show it": T().sw(/^Show it$/i, S()), "As a pop-up": T().sw(/^As a pop-up$/i, S()), Headline: T().field(/^headline$/i, S()), Subheadline: T().field(/^subheadline$/i, S()), Picture: T().at("Picture", S())[0], Upload: upload() }; for (const [n, e] of Object.entries(five)) if (!e) out.push(n + " isn't there");
    if (!T().fold(/^Tracking/, S())) out.push("no fold Tracking"); const l = t && line(t), low = Math.max(...buttons().map(e => box(e).bottom), l ? box(l).bottom : 0), high = low - box(f).top, saves = T().press(/^Save$/).filter(e => !S().contains(e)).map(e => box(e).bottom), room = innerWidth < 900 ? innerHeight : innerHeight - Math.min(...saves) - 8;
    if (high > room) out.push("Opening lander to its last button is " + Math.round(high) + " px high, room for " + Math.round(room)); return out; };
  const standing = () => ["Opening lander", "Tracking"].filter(n => { const f = T().fold(new RegExp("^" + n), S()); return !f || T().open(f); }).map(n => n + " isn't folded away when Settings opens");
  const names = () => [...T().q("input:not([type=file], [type=hidden]), select, textarea, [role=switch]", S()).map(e => T().nameOf(e)[0]), ...T().q("button:not([role=switch], [aria-expanded])", S()).map(T().spoken)].filter(Boolean);
  let undo = []; const put = {
    style: (s, set) => { const e = one(s), old = e.getAttribute("style"); for (const [k, v] of Object.entries({ transition: "none", ...set })) e.style.setProperty(k, v, "important"); undo.push(() => old === null ? e.removeAttribute("style") : e.setAttribute("style", old)); },
    words: (s, t) => { const n = document.createTextNode(t); one(s).append(n); undo.push(() => n.remove()); },
    html: (s, h) => { const d = document.createElement("div"); d.innerHTML = h; const e = d.firstElementChild; one(s).append(e); undo.push(() => e.remove()); },
    out: () => { for (const u of undo.splice(0)) u(); } };
  return { facts, line, upload, buttons, fileBoxes, words, fresh, drawn, editor, minimal, standing, names, put };
})();`;

interface Facts { n: number; color: string; size: string; weight: string; font: string; see: string; grounds: string[]; cuts: string[]; lines: number; above: { gap: number; what: string } | null; below: { gap: number; what: string } | null; under: number | null }
const facts = (page: Page, line: string) => js<Facts>(page, `T165.facts(${JSON.stringify(line)})`);
const RED = { color: "#c0392b", size: "11.5px", weight: "600" }, FAINT = { color: "#8a93a3", size: "10.5px", weight: "" };

/** What is wrong with a line, rule by rule. */
function wrongs(line: string, f: Facts, width: number): Finding[] {
  const out: Finding[] = [], say = (rule: string, says: string) => out.push({ rule, says: `“${line}” ${says}` }), want = line === BUSY ? FAINT : RED;
  if (f.n !== 1) say("Look", `stands ${f.n} times`); if (!f.n) return out;
  if (f.color !== want.color || f.size !== want.size || want.weight && f.weight !== want.weight || f.font !== "Inter" || f.see !== "1") say("Look", `is ${f.color} ${f.font} ${f.size}/${f.weight}, opacity ${f.see}, instead of ${want.color} Inter ${want.size}${want.weight && "/" + want.weight}`);
  if (f.grounds.length) say("Look", "has a ground: " + JSON.stringify(f.grounds));
  if (f.under === null || f.under < 0) say("Look", `doesn't stand under the picture's buttons: ${f.under} px`);
  for (const [side, g] of [["above", f.above], ["below", f.below]] as const) if (g && (g.gap < 2.9 || g.gap > 16.1)) say("Look", `stands ${g.gap} px from ${g.what} ${side}, not 3 to 16`);
  if (f.lines > (width === 390 ? 2 : 1)) say("Phone and computer", `stands on ${f.lines} lines`); if (f.cuts.length) say("Phone and computer", "isn't whole: " + JSON.stringify(f.cuts));
  return out;
}
const flat = (all: Finding[]) => all.map(f => `${f.rule}: ${f.says}`);

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let started: Promise<World> | undefined;
  const world = () => started ??= startWorld(width, { pictures: true }).then(async w => { await w.page.addInitScript(LOOK); return w; });
  afterAll(async () => { await (await started?.catch(() => undefined))?.close(); }, 60_000);
  /** The board, freshly loaded, with nothing left from the case before. */
  const board = async () => { const w = await world(); w.slow = false; w.upload = "good"; for (const h of w.held.splice(0)) h(); await enter(w); return w; };
  const lander = async (page: Page) => { const f = `T133.fold(/^${LANDER}/, ${S})`; if (!await js<boolean>(page, `!!${f}`)) throw new Error("no fold Opening lander; there stands: " + await there(page, S)); if (!await js<boolean>(page, `T133.open(${f})`)) await hit(page, f, LANDER); if (!await until(page, () => js<boolean>(page, "!!T165.upload()"), Boolean, 4000)) throw new Error("no Upload in Opening lander; there stands: " + await there(page, S)); await page.waitForTimeout(250); };
  const settings = async () => { const w = await board(); await openSettings(w, "West", false); await lander(w.page); return w; };
  const stands = (page: Page, line: string, ms = 6000) => until(page, () => js<number>(page, `T133.at(${JSON.stringify(line)}).length`), n => n > 0, ms);
  const refuse = async (w: World, r: Refusal) => { w.upload = REFUSED[r].as; await uploadFile(w.page, r === "text" ? "notes.txt" : "mine.png", r === "text" ? "text/plain" : "image/png"); await stands(w.page, REFUSED[r].line); await w.page.waitForTimeout(300); };
  /** A good picture on its way, its answer held. */
  const send = async (w: World) => { w.upload = "good"; w.slow = true; await uploadFile(w.page); if (await until(w.page, () => w.held.length, n => n === 1) !== 1) throw new Error("the good picture isn't on its way; there stands: " + await there(w.page, S)); await stands(w.page, BUSY, 3000); };
  const come = async (w: World) => { w.slow = false; for (const h of w.held.splice(0)) h(); await until(w.page, () => js<boolean>(w.page, "T165.drawn('hero.webp')"), Boolean); await w.page.waitForTimeout(500); };
  const left = (page: Page) => js<string[]>(page, `${JSON.stringify(EVERY)}.filter(t => T133.at(t).length)`);

  for (const r of Object.keys(REFUSED) as Refusal[]) it(`T165.1 row 1 ${r}: refused with its one line, red, under the buttons, nothing stored`, T, async () => {
    const w = await settings(), page = w.page, { line } = REFUSED[r], before = w.store(), sent = w.writes.length, ups = w.uploads, boxes = await js<string[]>(page, "T165.fileBoxes()"), old = await js<string[]>(page, "T165.words()");
    await refuse(w, r); const f = await facts(page, line), wrong = flat(wrongs(line, f, width));
    const news = await js<string[]>(page, `T165.fresh(${JSON.stringify(old)})`); if (news.join("|") !== line) wrong.push("new at the buttons: " + JSON.stringify(news));
    const now = await js<string[]>(page, "T165.fileBoxes()"); if (now.join() !== "Upload") wrong.push(`places to choose a file: ${JSON.stringify(now)}, before the refusal ${JSON.stringify(boxes)}`);
    if (r !== "text" && w.uploads !== ups + 1) wrong.push(`${w.uploads - ups} uploads reached the server`); if (w.store() !== before || w.writes.length !== sent) wrong.push("something was stored or sent: " + JSON.stringify(w.writes.slice(sent)));
    clean(`row 1 ${r} ${width}, seen ${JSON.stringify(f)}`, wrong);
  });

  it("T165.1 row 2: Uploading… alone and faint for three seconds, then the picture and no line", T, async () => {
    const w = await settings(), page = w.page, wrong: string[] = [], old = await js<string[]>(page, "T165.words()"), before = w.store(), sent = w.writes.length;
    await refuse(w, "large"); if (!await stands(page, REFUSED.large.line, 100)) wrong.push("no refusal came first; there stands: " + await there(page, S));
    await send(w); const f = await facts(page, BUSY); wrong.push(...flat(wrongs(BUSY, f, width)));
    for (let i = 0; i < 12; i++) { const news = await js<string[]>(page, `T165.fresh(${JSON.stringify(old)})`), all = await left(page); if (news.join("|") !== BUSY || all.join("|") !== BUSY) { wrong.push(`${i * 250} ms into the wait: new at the buttons ${JSON.stringify(news)}, lines ${JSON.stringify(all)}`); break; } await page.waitForTimeout(250); }
    const boxes = await js<string[]>(page, "T165.fileBoxes()"); if (boxes.join() !== "Upload") wrong.push(`not alone, places to choose a file: ${JSON.stringify(boxes)}`);
    await come(w); if (!await js<boolean>(page, "T165.drawn('hero.webp')")) wrong.push("the new picture doesn't show, only " + JSON.stringify(await shownPictures(page)));
    const rest = (await js<string[]>(page, `T165.fresh(${JSON.stringify(old)})`)).filter(t => !/hero/.test(t)), lines = await left(page); if (rest.length || lines.length) wrong.push(`after the picture came: ${JSON.stringify([...lines, ...rest])}`);
    if (w.store() !== before || w.writes.length !== sent) wrong.push("stored without Save: " + JSON.stringify(w.writes.slice(sent)));
    clean(`row 2 ${width}, seen ${JSON.stringify(f)}`, wrong);
  });

  /** The picture for the reviewer, taken also when the shared helper finds a fault on it. */
  const shoot = async (page: Page, name: string): Promise<Finding[]> => { try { await picture(page, name); return []; } catch (e) { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: join(dir, `${name}-${width}.png`) }); } return [{ rule: "Look", says: `picture ${name}: ${(e as Error).message.slice(0, 300)}` }]; } };

  it("T165 pictures of the used screens: the board, a funnel's menu, Settings", T, async () => {
    const w = await board(), page = w.page, bad = await shoot(page, "screens-funnel");
    await openMenu(w); await page.waitForTimeout(250); bad.push(...await shoot(page, "screens-actions"));
    await board(); await openSettings(w, "West", false); bad.push(...await shoot(page, "screens-settings")); clean("pictures", flat(bad));
  });

  // The changed screen in its states. One look a state, every rule of it a case of its own. Layout, Side panel and Canvas have nothing to say here; Clear is the reviewer's.
  const RULES = ["Funnel editor", "Words", "Look", "Controls", "One place", "Minimal", "Phone and computer"] as const;
  const STATES: { name: string; shot: string; line?: string; reach(w: World): Promise<void> }[] = [
    { name: "opened", shot: "screens-settings-more", reach: async w => { await unfold(w.page); } },
    ...(Object.keys(REFUSED) as Refusal[]).map(r => ({ name: "refused-" + r, shot: "state-refused-" + r, line: REFUSED[r].line, reach: (w: World) => refuse(w, r) })),
    { name: "uploading", shot: "state-uploading", line: BUSY, reach: async w => { await refuse(w, "large"); await send(w); } },
    { name: "picture-shown", shot: "state-picture-shown", reach: async w => { await refuse(w, "large"); await send(w); await come(w); if (!await js<boolean>(w.page, "T165.drawn('hero.webp')")) throw new Error("the new picture doesn't show"); } },
  ];
  const look = async (s: (typeof STATES)[number]): Promise<Finding[]> => {
    const w = await board(), page = w.page, region = { root: ROOT, panelSpacing: true }, out: Finding[] = [], at = `${s.name} ${width}`;
    await openSettings(w, "West", false); const standing = () => js<string[]>(page, "T165.standing()"), open = await standing(); for (const says of open) out.push({ rule: "Minimal", says });
    await lander(page); if (!open.length) { const red = await standing(); if (red[0]) noteBreak("Minimal", `${at}: the fold Opening lander pressed open`, red[0]); else out.push({ rule: "Minimal", says: "the check doesn't notice an open fold" }); }
    await s.reach(w); await js(page, `(${S}, T165.upload().scrollIntoView({ block: "center" }))`); await page.waitForTimeout(200); out.push(...await shoot(page, s.shot));
    // The checks of this file, each read again after its break.
    const own: Record<string, () => Promise<Finding[]>> = {
      line: async () => s.line ? wrongs(s.line, await facts(page, s.line), width) : (await left(page)).map(t => ({ rule: "Look", says: `“${t}” stands there` })),
      boxes: async () => { const b = await js<string[]>(page, "T165.fileBoxes()"); return b.join() === "Upload" ? [] : [{ rule: "Controls", says: `places to choose a file: ${JSON.stringify(b)}` }]; },
      editor: async () => (await js<string[]>(page, "T165.editor()")).map(says => ({ rule: "Funnel editor", says })),
      twice: async () => { await js(page, S); return [...twice(await labels(page, ROOT)), ...twice(await js<string[]>(page, "T165.names()"))]; },
      minimal: async () => (await js<string[]>(page, `T165.minimal(${JSON.stringify(s.line ?? "")})`)).map(says => ({ rule: "Minimal", says })),
    };
    for (const read of Object.values(own)) out.push(...await read());
    await js(page, S); const judged = await judge(page, region); if (judged.some(f => f.rule === "Clear")) throw new Error(JSON.stringify(judged)); out.push(...judged);
    const there = !!s.line && await js<boolean>(page, `!!T165.line(${JSON.stringify(s.line)})`), style = (sel: string, set: object) => `T165.put.style(${JSON.stringify(sel)}, ${JSON.stringify(set)})`, html = (sel: string, h: string) => `T165.put.html(${JSON.stringify(sel)}, ${JSON.stringify(h)})`, mark = "T133.mark('press', T165.upload())", PRESS = "[data-t133=press]", target = there ? LINE : PRESS;
    const mine = async (check: keyof typeof own, rule: string, what: string, put: string) => { const old = flat(await own[check]!()); await js(page, `(${S}, ${mark}, ${put}, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))`); const red = (await own[check]!()).find(f => f.rule === rule && !old.includes(`${f.rule}: ${f.says}`)); await js(page, "T165.put.out()"); if (red) noteBreak(rule, `${at}: ${what}`, red.says); else out.push({ rule, says: `the check doesn't notice: ${what}` }); };
    const shared = async (rule: string, what: string, put: string) => { await js(page, `(${S}, ${mark}, 1)`); if (!await breakIt(page, region, rule, `${at}: ${what}`, put, "T165.put.out()")) out.push({ rule, says: `the shared check doesn't notice: ${what}` }); };
    await mine("editor", "Funnel editor", "a sixth tab", html("[data-t133=tabs]", "<button type=button>Extra</button>"));
    await shared("Words", there ? "twelve words more in the line" : "a label of six words", there ? `T165.put.words(${JSON.stringify(LINE)}, " and then please go and look for one that is really much smaller")` : html(ROOT, "<label>The picture of this opening lander</label>"));
    await shared("Look", `${there ? "the line" : "Upload"} in bright red`, style(target, { color: "#ff0000" }));
    if (there) { await mine("line", "Look", "the line in ink", style(LINE, { color: "#1a1f36" })); await mine("line", "Look", "the line 13 px", style(LINE, { "font-size": "13px" })); await mine("line", "Look", "the line on a light ground", style(LINE, { "background-color": "#fbf1dc" })); await mine("line", "Look", "the line pushed up to the buttons", style(LINE, { position: "relative", top: "-14px" })); await mine("line", "Phone and computer", "the line in a narrow place", style(LINE, { display: "block", width: s.line === BUSY ? "16px" : "60px", "word-break": s.line === BUSY ? "break-all" : "normal" })); }
    else await mine("line", "Look", "a refusal that stayed", html(ROOT, `<p>${REFUSED.large.line}</p>`));
    await shared("Controls", "a slider of the browser", html(ROOT, "<input type=range>")); await mine("boxes", "Controls", "a second file box", html(ROOT, "<input type=file>"));
    await mine("twice", "One place", "a second Upload", html(ROOT, "<button type=button>Upload</button>"));
    await mine("minimal", "Minimal", "a hole of 900 px over the buttons", style(PRESS, { "margin-top": "900px" }));
    await shared("Phone and computer", `${there ? "the line" : "Upload"} cut off`, style(target, { display: "block", width: "30px", "min-width": "0", "max-width": "30px", overflow: "hidden", "white-space": "nowrap" }));
    return out;
  };
  for (const s of STATES) { let seen: Promise<Finding[]> | undefined; for (const rule of RULES) it(`Design ${rule} screens-settings-more ${s.name} ${width}px`, T, async () => { const all = await (seen ??= look(s)); clean(`${rule}, ${s.name} ${width}`, [...new Set(all.filter(f => f.rule === rule).map(f => f.says))]); }); }
});
