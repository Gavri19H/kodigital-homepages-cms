import { clipped, wraps } from "./helpers/checks-wrapping";
// T119.2 The menu behind Checks: five rows at 390 and 1280, from the page of the task only.
import { afterEach, describe, expect, it } from "vitest";
import { LINE, W03, W38, WALK, above, answered, badgeIs, differs, distinct, inside, j, js, levelOf, lines, noForeign, openMenu, promise, reply, rows, rowsOf, says, sectionOf, standsIn, startWorld, unfoldRow, withRows, word, wordsOf, type Obj, type Row, type World } from "./helpers/dyn-t119-menu";
import { UNCHECKED, make } from "./helpers/dyn-t119-reply";
import { picture } from "./helpers/cms-design";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 280_000 }, CALC = "The calculation “Daily goal” divides by zero";
/** Five equal warnings about a calculation and a sixth with another key, on Walk 38. */
/** Any part of Walk 38, read from the committed configuration. */
const aPart = () => String(/"question_id":"([^"]+)"/.exec(String(Object.values(w.s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(w.sections[W38][0])).find(v => String(v).includes('"question_id"'))))?.[1]);
const calc = (which: string, json: Obj) => which === "funnel" ? withRows(json, [...rowsOf(json), ...[1, 2, 3, 4, 5, 6].map(i => make({ words: CALC, key: i < 6 ? "calc-a" : "calc-b", section: w.sections[W38][0], part: aPart(), rule: "calc" }))]) : json;
const split = (id: string) => { const all = [...reply(w, "own"), ...reply(w, "funnel")], mine = [...reply(w, "own"), ...reply(w, "funnel").filter(r => sectionOf(r) === id)], rest = all.filter(r => !mine.includes(r)); return { mine: lines(mine), rest: lines(rest.filter(r => levelOf(r) !== "ok")), passes: distinct(rest).filter(r => levelOf(r) === "ok").length }; };
/** The lines of a fold: what passed counts nowhere (S0), it may stand there. */
const count = (l: ReturnType<typeof lines>) => l.words.length + Object.keys(l.offers).length;
/** Opened by hand, not by a finding: a fold that isn't there is said, never a stop. */
const need = async (kind: "fold" | "group", name: string, under = "") => { expect.soft(await unfoldRow(w, kind, name, under), `${name} stands there closed and opens: ${j((await rows(w)).slice(0, 6))}`).toBe(true); };

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`T119.2 rows 1 and 2 ${width} Walk 38: one menu, this screen first, Walk closed with the number of its lines; unfolded, each once, unchecked ids by offer, every line its Fix`, T, async () => {
    w = await startWorld(width); w.change = calc; await w.open(W38); await openMenu(w);
    const id = w.sections[W38][0], { mine, rest, passes } = split(id); expect(Object.keys({ ...mine.offers, ...rest.offers }).length, "set-up: unchecked ids").toBeGreaterThan(0);
    const menus = async () => { const n = await js<number>(w.page, "T119.q('body *').filter(e => T119.own(e) === 'Check again').length"); return n === 1 ? [] : [`${n} menus with Check again`]; };
    await promise(w, "T119.2 row 1", "one menu", menus, "a second menu", "T119.twin(T119.menu())");
    await js(w.page, "T119.badge().click()"); await w.page.waitForTimeout(400); expect.soft(await js<number>(w.page, "T119.q('body *').filter(e => T119.own(e) === 'Check again').length"), "pressed twice: never two").toBeLessThan(2); await openMenu(w);
    const first = async () => { const L = above(await rows(w)); return [...differs("the calculation's lines above", L.filter(r => r.words.includes(CALC)).map(r => r.fix), [1, 1]), ...differs("lines above", L.length, count(mine))]; };
    await promise(w, "T119.2 row 1", "this screen's findings first, equal ones once", first, "one of them repeated", `T119.twin(T119.bar(T119.rows().find(r => r.words.includes(${j(CALC)}))))`);
    const fold = async () => { const R = await rows(w); return [...differs("folds", R.filter(r => r.kind === "fold").map(r => [r.name, r.n]), [[WALK, count(rest)]]), ...differs("lines in the closed fold", inside(R, WALK).length, 0)]; };
    await promise(w, "T119.2 row 1", "Walk closed with the number of its lines", fold, "the number of findings instead", `T119.say(T119.rows().find(r => r.kind === "fold").S, ${j(WALK + " · 205")})`);
    await need("fold", WALK);
    const open = async () => { const L = inside(await rows(w), WALK); return [...differs("lines in Walk", L.length, count(rest) + passes), ...differs("offers", Object.fromEntries(L.filter(r => r.kind === "group").map(r => [r.name, r.n])), rest.offers), ...L.filter(r => r.kind === "line" && r.fix !== 1).map(r => `${r.fix} Fix in the line ${r.words}`), ...L.filter(r => r.kind === "line" && UNCHECKED.test(r.title || r.words)).map(r => "an unchecked id outside its offer's line: " + r.words)]; };
    await promise(w, "T119.2 row 2", "each once, unchecked ids by offer, every other line its Fix", open, "a line without Fix", `T119.set(T119.rows().filter(r => r.kind === "line" && r.F).at(-1).F, "display", "none")`);
    const twice = async () => { const L = inside(await rows(w), WALK).filter(r => r.kind === "line").map(r => r.words + r.to), d = L.filter((x, i) => L.indexOf(x) !== i); return d.length ? ["twice: " + d[0]] : []; };
    await promise(w, "T119.2 row 2", "no line twice", twice, "a line repeated", `T119.twin(T119.bar(T119.rows().filter(r => r.kind === "line" && r.F).at(-1)))`);
    const offer = Object.keys(rest.offers)[0] ?? "Walk Stripe", n = rest.offers[offer] ?? 0, before = inside(await rows(w), WALK).length; await need("group", offer, WALK);
    const ids = async () => { const L = inside(await rows(w), WALK), at = L.findIndex(r => r.kind === "group" && r.name === offer), I = at < 0 ? [] : L.slice(at + 1, at + 1 + n); return [...differs("lines after opening " + offer, L.length, before + n), ...differs("ids with their own Fix", I.filter(r => r.fix === 1).length, n)]; };
    await promise(w, "T119.2 row 2", "opened, each id has its own Fix", ids, "an id without Fix", `(() => { const R = T119.rows(), f = R.findIndex(r => r.kind === "fold"), i = R.findIndex((r, k) => k > f && r.kind === "group" && r.name === ${j(offer)}); T119.set(R[i + 1].F, "display", "none"); })()`);
    const own = Object.keys(mine.offers); expect.soft(above(await rows(w)).filter(r => r.kind === "group").map(r => r.name), "this screen's own unchecked ids are grouped above").toEqual(own);
  });

  it(`T119.2 row 3 ${width} white, corners 8, line #D6DDE8, soft shadow, readable 11.5 px rows, … only at the end`, T, async () => {
    w = await startWorld(width); await w.open(W38); await openMenu(w); await unfoldRow(w, "fold", WALK);
    const box = () => js<string[]>(w.page, `(() => { const s = getComputedStyle(T119.menu()), out = [], sh = s.boxShadow.match(/rgba?\\([^)]*\\)/g) || []; if (T119.hex(s.backgroundColor) !== "#ffffff") out.push("ground " + s.backgroundColor); for (const d of ["Top", "Right", "Bottom", "Left"]) if (T119.hex(s["border" + d + "Color"]) !== "#d6dde8" || s["border" + d + "Width"] !== "1px" || s["border" + d + "Style"] !== "solid") out.push("line " + d + " " + s["border" + d + "Width"] + " " + s["border" + d + "Color"]); if (s.borderTopLeftRadius !== "8px") out.push("corner " + s.borderTopLeftRadius); if (!sh.length || sh.some(c => { const m = c.match(/[\\d.]+/g); return m.length < 4 || +m[3] > 0.35; }) || !/ (\\d{2,})px/.test(s.boxShadow)) out.push("shadow " + s.boxShadow); return out; })()`);
    await promise(w, "T119.2 row 3", "the box of a menu", box, "corners of 12 px", "T119.set(T119.menu(), 'border-radius', '12px')");
    const small = () => js<string[]>(w.page, `(() => { const L = T119.rows().filter(r => ["line", "group", "fold"].includes(r.kind)), out = [], whole = r => { const t = T119.own(r.S), W = t.replace(/^Checkout \\d+: /, "").match(/[\\p{L}\\p{N}_-]{4,}/gu) || []; return r.title.includes(t) || r.title.length > t.length && W.every(x => r.title.toLowerCase().includes(x.toLowerCase())); }; if (!L.length) out.push("no rows"); for (const r of L) { const s = getComputedStyle(r.S), g = document.createRange(); g.selectNodeContents(r.S); const y = [...g.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top)); if (${wraps}(r.S) ? ${clipped}(r.S) : Math.max(...y) - Math.min(...y) > 5) out.push("clipped or unexpected wrap: " + r.words); if (parseFloat(s.fontSize) !== 11.5) out.push(s.fontSize + ": " + r.words); const m = r.S.scrollWidth > r.S.clientWidth + 1 && r.S.clientWidth > 0; if (m && (s.textOverflow !== "ellipsis" || !whole(r))) out.push("cut without … or without its whole title: " + r.words + " // " + r.title); if (/…|\\.\\.\\./.test(r.words.slice(0, -3))) out.push("… in the middle: " + r.words); } return out.slice(0, 12); })()`);
    await promise(w, "T119.2 row 3", "readable 11.5 px rows", small, "a row wrapped and clipped", `(() => { const r = T119.rows().find(r => r.kind === "line" && r.words.length > 20); T119.set(r.S, "white-space", "normal"); T119.set(r.S, "max-width", "90px"); if (innerWidth <= 900) T119.set(r.S, "max-height", "12px"); T119.set(r.S, "display", "block"); })()`);
    const none = async () => js<string[]>(w.page, `T119.q("*", T119.menu()).map(T119.own).filter(t => /Check before publishing|^Blocked|\\d+ warnings?$/.test(t)).map(t => "still there: " + t)`);
    await promise(w, "T119.2 row 3", "no title, no pills", none, "the old pill", "T119.add(T119.menu(), '', '205 warnings')");
    /** A finding whose own sentence is about a funnel's page may name it; nothing is put behind a sentence. */
    const said = reply(w, "funnel").map(wordsOf);
    await promise(w, "T119.2 row 3", "no funnel's name in a line", async () => (await rows(w)).filter(r => r.kind === "line" && r.words.includes(WALK) && !said.some(m => m === r.words && m.includes(WALK))).map(r => "names the funnel: " + r.words + " // " + r.title).slice(0, 3), "the name behind a sentence", `(() => { const r = T119.rows().find(r => r.kind === "line"); T119.say(r.S, "Screen 43 has no way forward ${WALK}"); })()`);
  });

  it(`T119.2 row 4 ${width} Check again cut in the middle: first the failure, then the findings; both checks asked`, T, async () => {
    w = await startWorld(width); await w.open(W38); await openMenu(w); const closed = await rows(w);
    w.fail = (_, n) => n === 2 ? "cut" : null; const was = w.asked.length; await word(w, "Check again"); await answered(w, 2); await w.page.waitForTimeout(500);
    expect.soft(w.asked.slice(was).map(a => a.which).sort(), "both checks asked again").toEqual(["funnel", "own"]);
    await promise(w, "T119.2 row 4", "the failure is said once", standsIn(w, LINE.notLoaded), "said twice", `T119.twin(T119.bar(T119.rows().find(r => r.words.startsWith("Checks not loaded"))))`);
    const kept = async () => { const L = (R: Row[]) => R.filter(r => !["tabs", "head"].includes(r.kind) && !r.words.startsWith(LINE.notLoaded)).map(r => r.words); return differs("findings", L(await rows(w)), L(closed)); };
    await promise(w, "T119.2 row 4", "the old findings stay", kept, "a fold gone", "T119.rows().filter(r => r.kind === 'fold').forEach(r => T119.set(r.S, 'display', 'none'))");
    const top = async () => { const L = above(await rows(w)); return L[0]?.words.startsWith(LINE.notLoaded) ? [] : ["first stands " + (L[0]?.words ?? "nothing")]; };
    await promise(w, "T119.2 row 4", "the line stands above them", top, "a finding above it", "(() => { const b = T119.bar(T119.rows().find(r => r.words.startsWith('Checks not loaded'))); T119.set(b, 'position', 'fixed'); T119.set(b, 'top', '88vh'); T119.set(b, 'left', T119.box(T119.menu()).left + 9 + 'px'); })()");
    expect.soft(await badgeIs(w, "Checks")(), "no tick").toEqual([]); expect.soft(await noForeign(w)()).toEqual([]);
    await word(w, "Check again"); await answered(w, 3);
    expect.soft(await standsIn(w, LINE.notLoaded, 0)(), "a whole answer: the line goes").toEqual([]); expect.soft(await kept(), "and the findings stand").toEqual([]);
  });

  it(`T119.2 row 5 ${width} the coupon that isn't found has a warning of its own: MTW_BF26_4W, 4-Week, Walk Stripe`, T, async () => {
    w = await startWorld(width); let hit = 0;
    w.change = (which, json, n) => { if (which !== "funnel" || n < 2) return json; let first = true; return withRows(json, rowsOf(json).map(r => { if (!first || !/MTW_BF26_4W/.test(wordsOf(r)) || !UNCHECKED.test(wordsOf(r))) return r; first = false; hit++; const k = Object.keys(r).find(k => r[k] === wordsOf(r))!; return { ...r, [k]: wordsOf(r).replace("has not been checked yet", "is not found in Stripe") }; })); };
    await w.open(W03); const coupons = distinct(reply(w, "funnel")).filter(r => /MTW_BF26_4W/.test(wordsOf(r))).length; expect(coupons, "set-up: the coupon's lines").toBeGreaterThan(0); const stripe = lines(reply(w, "funnel")).offers["Walk Stripe"]!;
    await openMenu(w); await word(w, "Check again"); await answered(w, 2); expect(hit, "set-up: one coupon changed").toBe(1); await need("fold", WALK);
    const L = async () => inside(await rows(w), WALK), named = async () => { const R = (await L()).filter(r => r.kind === "line" && /MTW_BF26_4W/.test(r.words)); return [...differs("lines of its own", R.length, 1), ...R.flatMap(r => ["MTW_BF26_4W", "4-Week", "Walk Stripe", "is not found in Stripe"].filter(x => !r.words.includes(x)).map(x => `${x} isn't named: ${r.words}`)), ...R.filter(r => r.fix !== 1).map(() => "no Fix")]; };
    await promise(w, "T119.2 row 5", "the coupon's own warning", named, "the plan's name gone", "(() => { const r = T119.rows().find(r => /MTW_BF26_4W/.test(r.words)); T119.say(r.S, r.words.replace('4-Week', 'plan')); })()");
    await promise(w, "T119.2 row 5", "the offer's line holds one less", async () => differs("ids not checked", (await L()).find(r => r.kind === "group" && r.name === "Walk Stripe")?.n, stripe - 1), "the old number", `T119.say(T119.rows().find(r => r.kind === "group" && r.name === "Walk Stripe").S, "Walk Stripe · ${stripe} ids not checked")`);
    expect.soft(await badgeIs(w, "Checks")(), "still a warning of the funnel: no number").toEqual([]);
  });

  it(`T119 S0 ${width} no scroll place outside the menu moves: Checks opened, folds opened, Check again, Close, a refused Save`, T, async () => {
    w = await startWorld(width); await w.open(W38); await w.page.waitForTimeout(1200);
    /** Every place that scrolls (page, Layers, canvas and its frame, settings), scrolled down a bit; one drawn anew is found again by its way from the top. */
    const collect = () => js<string[]>(w.page, `(() => { const P = window.T119P = []; const way = e => { const L = []; for (; e.parentElement; e = e.parentElement) L.unshift([...e.parentElement.children].indexOf(e)); return L; };
      const look = (d, where) => { for (const e of [d.scrollingElement, ...d.body.querySelectorAll("*")]) { if (!e || e.closest("[data-t119=menu]")) continue; if (e.tagName === "IFRAME") { try { e.contentDocument && look(e.contentDocument, "frame "); } catch {} continue; }
        if (e !== d.scrollingElement && (e === d.body || !/auto|scroll/.test(getComputedStyle(e).overflowY) || !e.checkVisibility())) continue; if (e.scrollHeight < e.clientHeight + 12) continue; e.style.scrollBehavior = "auto"; e.scrollTo({ top: 37, behavior: "instant" }); if (e.scrollTop < 5) continue;
        P.push({ e, d, way: way(e), name: where + (e === d.scrollingElement ? "page" : e.tagName.toLowerCase() + (e.id ? "#" + e.id : "." + String(e.className).split(" ")[0])) }); } }; look(document, "");
      window.T119AT = () => P.map(p => { let e = p.e; if (!e.isConnected) { e = p.d.documentElement; for (const i of p.way) e = e?.children[i]; } return [p.name, e ? Math.round(e.scrollTop) : -1]; }); return P.map(p => p.name); })()`);
    // Let the nested preview establish its scroll range before setting the baseline.
    // The preview replaces its first document. Wait for the current set of frames
    // to stand together, twice the same, before measuring any of their scroll positions.
    // Not by their animation frames: the browser gives none to a frame that is hidden or out of sight.
    await expect.poll(async () => {
      const frames = w.page.frames(), look = () => Promise.all(frames.map(frame => frame.evaluate(async () => {
        const win = globalThis as any, d = win.document;
        await d.fonts.ready;
        return [d.readyState, win.performance.timeOrigin, d.documentElement.scrollHeight];
      })));
      try {
        const first = await look();
        await w.page.waitForTimeout(500);
        const now = w.page.frames();
        return first.every(([state]) => state === "complete") && j(await look()) === j(first) && now.length === frames.length && now.every((frame, i) => frame === frames[i]);
      } catch (error) {
        if (/Execution context was destroyed|Frame was detached/i.test(String(error))) return false;
        throw error;
      }
    }, { timeout: 10000 }).toBe(true);
    const places = await collect();
    console.log(`scroll places at ${width}: ${j(places)}`); expect(places.length, "set-up: places that scroll: " + j(places)).toBeGreaterThan(width < 800 ? 0 : 1); await w.page.waitForTimeout(300);
    const at = () => js<[string, number][]>(w.page, "window.T119AT()"); // A scroll requested during preview layout can still be mid-flight (16 of 37).
    // Establish the requested, clamped position in each document before the first tap.
    await w.page.waitForFunction(`() => window.T119P.every(({e}) =>
      Math.round(e.scrollTop) === Math.min(37, e.scrollHeight - e.clientHeight))`, undefined, { timeout: 3000 });
    let was = await at();
    /** Pressed where it stands; the test itself scrolls nothing. */
    const tap = async (e: string) => { const p = await js<[number, number] | null>(w.page, `(() => { const e = ${e}; if (!e) return null; const r = T119.box(e), x = r.left + r.width / 2, y = r.top + r.height / 2, t = document.elementFromPoint(x, y); if (t && (e.contains(t) || t.contains(e))) return [x, y]; e.click(); return [-1, -1]; })()`); expect.soft(p, "set-up: nothing to press at " + e).not.toBeNull(); if (p && p[0] >= 0) await w.page.mouse.click(...p); await w.page.waitForTimeout(600); };
    const moved = (free = 0) => async () => { const now = await at(); return now.filter(([, y], i) => Math.abs(y - was[i]![1]) > free + 1 || y <= 0).map(([n, y]) => `${n} moved from ${was.find(([m]) => m === n)![1]} to ${y}`); };
    const still = async (step: string, free = 0) => { await promise(w, "T119 S0 scroll", `${step}: no place moves`, moved(free), `${step}: a place jumps to the top`, "window.T119P.at(-1).e.scrollTop = 0", async () => { await js(w.page, `window.T119P.at(-1).e.scrollTop = ${was.at(-1)![1]}`); }); };
    const row = (kind: string, name: string, from = "0") => `(() => { const R = T119.rows(), k = ${from}; return R.find((r, i) => i >= k && r.kind === "${kind}" && r.name === ${j(name)})?.S; })()`;
    await tap("T119.badge()"); expect(await js(w.page, "!!T119.menu()"), "set-up: the menu is open").toBe(true); await still("Checks opened");
    await tap(row("fold", WALK)); await still("the funnel unfolded");
    await tap(row("group", "Walk Stripe", 'R.findIndex(r => r.kind === "fold")')); await still("an offer unfolded");
    await tap("T119.word('Check again')"); await answered(w, 2); await still("Check again");
    await tap("T119.word('Close')"); await still("Close");
    await js(w.page, "(() => { const e = document.querySelector('#lg-section-name'); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()"); await w.page.waitForTimeout(2000); await collect(); await w.page.waitForTimeout(300); was = await at(); // typing draws the canvas anew (so it did before this batch): scroll again, then press Save
    await tap("document.querySelector('#lg-section-save')"); await w.page.waitForTimeout(900);
    if (await js(w.page, "!!T119.q('[data-insp-save-all]')[0]")) { await tap("T119.q('[data-insp-save-all]')[0]"); await w.page.waitForTimeout(900); } // Walk is live: Save asks for whom first
    await picture(w.page, "state-refused-scrolled");
    const high = await js<number>(w.page, `(() => { const e = T119.q("body *").find(e => T119.own(e).includes(${j(LINE.noName)})); return e ? Math.ceil(T119.box(e.closest("[role=alert], [role=status], .alert") || e).height) : -1; })()`);
    expect(high, "set-up: the Save is refused with its line: " + (await says(w)).filter(x => /name|save/i.test(x)).join(" | ").slice(0, 500)).toBeGreaterThan(0); await still("a refused Save", high);
  });
});
