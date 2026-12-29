import { clipped, wraps } from "./helpers/checks-wrapping";
// T119: the approved CMS design on the menu behind Checks, three screens and the states no picture shows, 390 and 1280: one check per
// rule that can be measured, each beside its break. Funnel editor, Side panel and Canvas have nothing to say here; Clear is the reviewer's.
import { afterEach, describe, expect, it } from "vitest";
import { breakIt, judgeSource, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { LINE, TABS, W03, W38, WALK, answered, badge, differs, j, js, only, openMenu, promise, rows, startWorld, unfoldRow, word, type World } from "./helpers/dyn-t119-menu";
import { make } from "./helpers/dyn-t119-reply";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 280_000 }, ROOT = "[data-t119=menu]";
interface Screen { name: string; bay?: boolean; at: string; /** The common settings fit without scrolling. */ fits?: true; scrolls?: true; before?: () => void; do?: () => Promise<unknown>; /** What this state must show. */ shows: () => Promise<string[]>; spoil: string }
const has = async (t: string) => (await rows(w)).some(r => r.words.startsWith(t)) ? [] : [`"${t}" doesn't stand there`], gone = (t: string) => `T119.hide(r => r.words.startsWith(${j(t)}))`;
const mine = (t: string, i = 0) => make({ words: t, level: "block", section: w.bay!.one, part: "t_one", key: "k" + i }), again = async () => { await word(w, "Check again"); await answered(w, 2); };
const folds = async (open: boolean) => { const R = await rows(w), i = R.findIndex(r => r.kind === "fold"); return i < 0 ? ["no fold stands there"] : (R.length > i + 1) === open ? [] : [`the fold is ${open ? "closed" : "open"}`]; };
const noFold = "T119.hide(r => r.kind === 'fold')";
const LONGEST = "The answer “How many minutes a day do you want to walk” decides about a screen that no version of this funnel shows any more after the last change";
const SCREENS: Screen[] = [
  { name: "checks-closed", at: W03, fits: true, shows: () => folds(false), spoil: noFold },
  { name: "checks-open", at: W38, do: () => unfoldRow(w, "fold", WALK), shows: () => folds(true), spoil: noFold },
  { name: "checks-bay", at: "One", bay: true, fits: true, do: () => unfoldRow(w, "fold", "Bay"), shows: () => folds(true), spoil: noFold },
  { name: "state-nothing", at: "One", bay: true, fits: true, before: () => { w.change = only({}); }, shows: () => has(LINE.none), spoil: gone(LINE.none) },
  { name: "state-many", at: "One", bay: true, scrolls: true, before: () => { w.change = only({ funnel: Array.from({ length: 80 }, (_, i) => mine(`Text ${i + 1} is empty`, i)) }); }, shows: async () => differs("lines", (await rows(w)).filter(r => r.kind === "line").length, 80), spoil: gone("Text 7 ") },
  { name: "state-longest", at: "One", bay: true, fits: true, before: () => { w.change = only({ funnel: [mine(LONGEST), mine("Short", 1)] }); }, shows: () => js(w.page, `(() => { const r = T119.rows().find(r => r.words.startsWith("The answer")); return !r ? ["the sentence isn't there"] : r.title.includes(${j(LONGEST)}) && getComputedStyle(r.S).textOverflow === "ellipsis" ? [] : ["title " + r.title + ", " + getComputedStyle(r.S).textOverflow]; })()`), spoil: "T119.set(T119.rows().find(r => r.words.startsWith('The answer')).S, 'text-overflow', 'clip')" },
  { name: "state-running", at: "One", bay: true, fits: true, before: () => { w.change = only({ own: [mine("The text uses {{nobody}}")] }); w.hold = which => which === "funnel"; }, shows: async () => [...await has("The text uses"), ...(await badge(w))?.tick ? ["a tick while a check runs"] : []], spoil: gone("The text uses") },
  { name: "state-not-loaded", at: "One", bay: true, fits: true, before: () => { w.fail = (_, n) => n === 2 ? "500" : null; }, do: again, shows: async () => [...await has(LINE.notLoaded), ...await folds(false)], spoil: gone("Checks not loaded") },
  { name: "state-one-crashed", at: W38, do: async () => { const { COUNT } = await import("./helpers/dyn-t119-reply"); w.s.hook.gate = q => { if (w.inside.funnel && COUNT.test(q.sql)) throw new Error("D1_ERROR"); }; await again(); }, shows: () => has(LINE.crashed), spoil: gone("One check didn") },
  { name: "state-offer-open", at: W38, scrolls: true, do: async () => { await unfoldRow(w, "fold", WALK); const g = (await rows(w)).find(r => r.kind === "group"); if (g) await unfoldRow(w, "group", g.name); }, shows: async () => { const R = await rows(w), i = R.findIndex(r => r.kind === "group"); return i < 0 ? ["no offer's line"] : R[i + 1]?.fix === 1 && /not.*checked/i.test(R[i + 1]!.title || R[i + 1]!.words) ? [] : ["its ids don't stand under it: " + (R[i + 1]?.words ?? "")]; }, spoil: "T119.hide(r => r.kind === 'group')" },
  { name: "state-late-answer", at: "One", bay: true, fits: true, before: () => { w.change = (which, json, n) => only({ funnel: [mine("Answer " + n)] })(which, json); }, do: async () => { w.hold = which => which === "funnel"; await word(w, "Check again"); await word(w, "Check again").catch(() => {}); await w.page.waitForTimeout(700); w.last = Math.max(...w.held.map(h => h.n)); for (const h of w.held.splice(0).reverse()) { h.go(); await w.page.waitForTimeout(600); } }, shows: async () => differs("findings", (await rows(w)).filter(r => /^Answer/.test(r.words)).map(r => r.words), ["Answer " + w.last]), spoil: gone("Answer") },
];

/** Where the menu stands: its right edge under the button, 420 wide, at 390 the window less 10 a side; its top 6 px under the lowest row of
 *  buttons in the top bar (at 1280 the row of Checks, at 390 this version's bar has three); over no control and no word of the bar. */
const place = () => js<string[]>(w.page, `(() => { const m = T119.box(T119.menu()), B = T119.badge(), b = T119.box(B), S = document.querySelector("#lg-section-save"), out = [], near = (a, b, t = 1) => Math.abs(a - b) <= t;
  let top = B.closest(".studio-topbar") || B; while (top && !top.contains(S)) top = top.parentElement; const bar = T119.q("*", top).filter(e => !e.closest("${ROOT}") && (e.matches("button, a, input, select") || T119.own(e)));
  const low = innerWidth < 800 ? Math.max(...bar.filter(e => e.matches("button, a")).map(e => T119.box(e).bottom)) : b.bottom;
  if (innerWidth < 800 ? !near(m.left, 10) || !near(innerWidth - m.right, 10) : !near(m.right, b.right) || !near(m.width, 420)) out.push("left " + m.left + ", right " + m.right + ", " + m.width + " wide; the button ends at " + b.right);
  if (!near(m.top, low + 6)) out.push((m.top - low) + " px under the lowest row of buttons instead of 6"); if (m.bottom > innerHeight + 1) out.push("ends " + (m.bottom - innerHeight) + " px under the window");
  for (const e of bar) { const r = T119.box(e); if (Math.min(r.bottom, m.bottom) > m.top + 1 && r.top < m.bottom - 1 && r.right > m.left + 1 && r.left < m.right - 1) out.push("covers " + T119.text(e).slice(0, 30)); }
  const all = bar.map(e => T119.text(e) + "/" + (e.getAttribute("aria-label") || "")); for (const [n, re] of [["Back", /back|sections|\\u2039/i], ["Checks", /^Checks/], ["Preview", /preview/i], ["Save", /^Save/]]) if (!all.some(t => re.test(t))) out.push(n + " isn't in the bar"); return out; })()`);
/** Line 1 tabs, right Expand and Close; line 2 THIS SCREEN and the blue link Check again; rows 4 x 7; Fix at the right edge. */
const order = () => js<string[]>(w.page, `(() => { const R = T119.rows(), out = [], m = T119.box(T119.menu()); if (R[0]?.kind !== "tabs" || !/^Mapping Check Design/.test(R[0].words)) out.push("line 1: " + R[0]?.words); for (const t of ["Expand", "Close"]) if (!R[0]?.raw.includes(t)) out.push(t + " isn't in line 1");
  const h = T119.q("*", T119.menu()).find(e => /^this screen$/i.test(T119.own(e))), a = T119.word("Check again"); if (R[1]?.kind !== "head" || !h || !a) out.push("line 2: " + R[1]?.raw); if (h) { const s = getComputedStyle(h); if (!(s.textTransform === "uppercase" || T119.own(h) === "THIS SCREEN") || s.fontSize !== "9.5px" || s.fontWeight !== "700") out.push("THIS SCREEN in " + s.fontSize + " " + s.fontWeight + " " + s.textTransform); }
  if (a) { const s = getComputedStyle(a), r = T119.box(a); if (T119.hex(s.color) !== "${"#2a5d93"}" || parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && T119.hex(s.borderTopColor)) out.push("Check again is no blue link: " + s.color + " " + s.border); if (m.right - r.right > 24) out.push("Check again stands " + (m.right - r.right) + " px from the right"); }
  for (const r of R.filter(r => ["line", "group", "fold"].includes(r.kind))) { const p = getComputedStyle(T119.inner(r)).padding; if (p !== "4px 7px") out.push("a line " + p + " inside instead of 4 x 7: " + r.words.slice(0, 50)); if (r.F && m.right - T119.box(r.F).right > 24) out.push("Fix stands " + (m.right - T119.box(r.F).right) + " px from the right"); if (parseFloat(getComputedStyle(r.S).fontSize) !== 11.5) out.push("a line in " + getComputedStyle(r.S).fontSize + ": " + r.words.slice(0, 50)); } return [...new Set(out)].slice(0, 12); })()`);
/** Scrolled to its end, tabs and THIS SCREEN stand where they stood. */
const scrolled = () => js<string[]>(w.page, `(async () => { const m = T119.menu(), S = [m, ...T119.q("*", m)].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1); if (!S.length) return ["nothing scrolls inside"]; const at = () => ["Mapping", "Close", "Check again"].map(t => { const e = T119.word(t), r = e && e.getBoundingClientRect(); return r ? Math.round(r.top) : t + " is gone"; }), a = at(); for (const e of S) e.scrollTop = 1e6; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const b = at(), end = T119.rows().at(-1).S.getBoundingClientRect().bottom; for (const e of S) e.scrollTop = 0; return [...a.join() === b.join() ? [] : ["the head lines move: " + a + " to " + b], ...end > innerHeight + 1 ? ["the last line can't be reached"] : []]; })()`);
/** Not judged by the shared measures: the folds' own words (a name and S0's "12 ids not checked"), the marks (DESIGN.md names no colour for a block or a warning).
 *  A finding's sentence may be longer than a label: it is one line with … and whole in its title (T119.2 row 3). */
const content = () => js(w.page, `T119.rows().forEach(r => { if (r.kind === "fold" || r.kind === "group") T119.bar(r).setAttribute("data-t119-content", ""); for (const e of T119.q("*", T119.bar(r))) if (/^[!\\u2713]$/.test(T119.own(e))) e.setAttribute("data-t119-content", ""); if (r.kind === "line" && r.words.split(" ").length > 12) r.S.setAttribute("data-t119-content", ""); })`);
const add = (html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${j(html)}; const e = d.firstElementChild; e.id = "t119-put"; document.querySelector("${ROOT}").append(e); }`, off = "document.getElementById('t119-put')?.remove()";
const BREAKS: [string, string, string, string][] = [
  ["Words", "a paragraph under the head", add("<p style='font-size:11.5px'>Here you can see everything that has to be put right before this funnel can be published</p>"), off],
  ["Controls", "a slider of the browser", add("<input type='range'>"), off],
  ["Look", "Close in orange", "T119.set(T119.word('Close').closest('button'), 'background-color', '#ff8800')", "T119.back()"],
  ["Phone and computer", "a sheet over the menu", add("<div style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Sheet</div>"), off],
];

for (const width of [1280, 390]) describe(`${width}px`, () => {
  for (const s of SCREENS) it(`Design ${s.name} ${width}`, T, async () => {
    w = await startWorld(width, { bay: s.bay }); s.before?.(); await w.open(s.at, !w.hold); if (w.hold) await answered(w, 1, ["own"]); await openMenu(w); await s.do?.(); await w.page.waitForTimeout(250); await content(); await picture(w.page, s.name);
    const region: Region = { root: ROOT, content: "[data-t119-content]", tabs: TABS, tabsAt: `${ROOT} [role=tab]`, ...(s.fits && { fits: true }) }, F = await checkMenu(region);
    for (const rule of ["Words", "Look", "Controls", "Phone and computer", "Minimal", "Clear"]) { const bad = F.filter(f => f.rule === rule).map(f => f.says); expect.soft(bad.filter(x => !/^choice in 11\.5 px instead of 10\.5: Expand$/.test(x)), `Design ${rule} ${s.name} ${width}: ${j(bad).slice(0, 2500)}`).toEqual([]); };
    await promise(w, "Layout", `${s.name}: the menu's place`, place, "moved 40 px down", "T119.set(T119.menu(), 'transform', 'translateY(40px)')");
    await promise(w, "Look", `${s.name}: its lines from top to bottom`, order, "Check again in grey", "T119.set(T119.word('Check again'), 'color', 'rgb(107, 116, 134)')");
    await promise(w, "One place", `${s.name}: nothing twice`, async () => { const R = await rows(w); return twice([...R.map(r => r.words + (r.fix ? " " + r.title + r.to : "")), ...R.flatMap(r => (r.kind === "tabs" || r.kind === "head" ? r.raw.split(/(?=Check again|Expand|Close)/).slice(1) : []))]).map(f => f.says); }, "Close twice", "T119.twin(T119.word('Close'))");
    if (s.scrolls) await promise(w, "Minimal", `${s.name}: scrolls inside, the head lines stay`, scrolled, "nothing scrolls", `[T119.menu(), ...T119.q("*", T119.menu())].forEach(e => T119.set(e, "overflow", "visible"))`);
    await promise(w, "State", `${s.name}: what it must show`, s.shows, "the state spoiled", s.spoil);
    const deaf: string[] = []; for (const [rule, what, put, undo] of BREAKS) if (!await breakIt(w.page, region, rule, `${s.name} ${width}: ${what}`, put, undo)) deaf.push(`${rule}: ${what}`);
    if (s.fits && !await breakIt(w.page, region, "Minimal", `${s.name} ${width}: a block 2,000 px high`, `{ const d = document.createElement("div"); d.id = "t119-put"; d.textContent = "."; d.style.cssText = "height:2000px;flex:none"; T119.bar(T119.rows().at(-1)).after(d); }`, off)) deaf.push("Minimal"); expect.soft(deaf, "breaks not noticed").toEqual([]);
  });

  it(`Design state-focus ${width}: the ring lies whole and over no other words`, T, async () => {
    w = await startWorld(width); await w.open(W38); await openMenu(w); await unfoldRow(w, "fold", WALK); await js(w.page, "(() => { const e = T119.q('button, a, [tabindex]', T119.menu())[0]; e.focus(); })()");
    const seen: string[] = []; const ring = () => js<string[]>(w.page, `(() => { const e = document.activeElement, m = T119.menu(); if (!m.contains(e)) return []; const s = getComputedStyle(e), r = T119.box(e), n = T119.text(e).slice(0, 30), o = s.outlineStyle !== "none" ? Math.max(0, parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset)) : 0, shade = /0px 0px 0px (\\d+)px/.exec(s.boxShadow), d = Math.max(o, shade ? +shade[1] : 0), out = []; if (s.outlineStyle === "none" && !shade) return ["no ring: " + n]; if (s.outlineWidth !== "2px" || s.outlineOffset !== "-3px") out.push("expected 2px inside ring, 1px from the edge (T266), at " + n + ", saw " + s.outlineWidth + " offset " + s.outlineOffset);
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") { const q = T119.box(p); if (r.left - d < q.left - 0.5 || r.right + d > q.right + 0.5 || r.top - d < q.top - 0.5 || r.bottom + d > q.bottom + 0.5) out.push("cut at " + n); }
      for (const x of T119.q("*", m)) if (T119.own(x) && !e.contains(x) && !x.contains(e)) { const g = document.createRange(); g.selectNodeContents(x); const c = T119.box(x), cut = getComputedStyle(x).overflowX !== "visible"; for (const q of g.getClientRects()) if (Math.min(q.right, cut ? c.right : 1e6, r.right + d) - Math.max(q.left, r.left - d) > 1 && Math.min(q.bottom, r.bottom + d) - Math.max(q.top, r.top - d) > 1) { out.push("the ring of " + n + " lies over " + T119.own(x).slice(0, 30)); break; } } return out; })()`);
    for (let i = 0; i < 9; i++) { await w.page.keyboard.press("Tab"); seen.push(...await ring()); if (i === 3) await picture(w.page, "state-focus"); } expect.soft([...new Set(seen)], j([...new Set(seen)])).toEqual([]);
    await w.page.keyboard.press("Shift+Tab"); await js(w.page, "T119.set(document.activeElement, 'outline', 'none'); T119.set(document.activeElement, 'box-shadow', 'none')"); const red = (await ring())[0]; if (red) noteBreak("Phone and computer", `state-focus ${width}: no ring`, red); expect.soft(red, "the missing ring is noticed").toBeTruthy();
  });

  it(`Design state-tabs ${width}: Mapping and Design keep their width, only Check has the new one`, T, async () => {
    w = await startWorld(width); await w.open(W03); await openMenu(w); const wide = () => js<number>(w.page, "Math.round(T119.box(T119.menu()).width)");
    for (const t of ["Mapping", "Design"]) { await word(w, t); await w.page.waitForTimeout(300); await picture(w.page, "state-" + t.toLowerCase()); await promise(w, "Layout", `${t} keeps its width`, async () => differs(t, await wide(), KEPT[width]), "as narrow as Check", "T119.set(T119.menu(), 'width', '300px'); T119.set(T119.menu(), 'min-width', '0')"); }
    await word(w, "Check"); await promise(w, "Layout", "Check has the new width", async () => differs("Check", await wide(), width < 800 ? 370 : 420), "500 wide", "T119.set(T119.menu(), 'width', '500px'); T119.set(T119.menu(), 'max-width', 'none')");
  });
});
/** Read off today's pictures (T119-now-checks-03-390.png, -38-1280.png): from 511 to 1270, and from 10 to 380. */
const KEPT: Record<number, number> = { 1280: 760, 390: 370 };

// Keep all of the shared CMS checks, including the other Words checks.
async function checkMenu(region: Region) {
  const source = judgeSource();
  const adapted = source.replace("if (lines >", "if (!" + wraps + "(e) && lines >");
  if (source === adapted) throw new Error("Expected the CMS hint line check");
  return js<Finding[]>(w.page, `(async () => {
    const __name = f => f;
    const found = await ${adapted}(${j(region)});
    for (const e of T119.q("[data-check-said]", T119.menu())) {
      if (${wraps}(e) && ${clipped}(e)) found.push({rule: "Words", says: "Clipped finding " + e.innerText});
    }
    return found;
  })()`);
}
