// T125 rows 1 to 4: the list beside the canvas, the canvas as the visitor's page, the device, and an old drawing that comes late.
import { describe, expect, it } from "vitest";
import { canvas, clean, hide, inWorld, js, pickElement, pickScreen, proven, until, visitor, press, openList, type World } from "./helpers/dyn-t125-page";
import type { Page } from "playwright";

const T = { timeout: 90_000 };
const layout = (page: Page) => js<string[]>(page, `(() => { const l = T125.list(), m = T125.middle(), p = T125.panel(), b = T125.bar(), out = []; if (!l || !m || !p) return ["list, canvas or settings isn't there: " + [!!l, !!m, !!p]]; const [L, M, P] = [l, m, p].map(T125.box), near = (a, b, d) => Math.abs(a - b) <= d;
  const ground = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\\)$/.test(c)) return c; } return ""; };
  if (ground(l) !== "rgb(255, 255, 255)" || ground(p) !== "rgb(255, 255, 255)") out.push("list or settings aren't white: " + ground(l) + ", " + ground(p));
  const wide = (e, w) => { for (let x = e; x && x !== document.body; x = x.parentElement) if (near(T125.box(x).width, w, 1)) return true; return T125.q("*", e).some(x => near(T125.box(x).width, w, 1)); };
  if (innerWidth > 900) { if (!wide(l, 230)) out.push("the list is " + Math.round(L.width) + " px instead of 230"); if (!wide(p, 270)) out.push("the settings are " + Math.round(P.width) + " px instead of 270"); if (!(L.right <= M.left + 2 && M.right <= P.left + 2)) out.push("list, canvas, settings aren't left to right: " + [L, M, P].map(r => Math.round(r.left) + "-" + Math.round(r.right))); }
  else if (!(L.bottom <= M.top + 2 && M.bottom <= P.top + 2)) out.push("list, canvas, settings aren't one under the other: " + [L, M, P].map(r => Math.round(r.top) + "-" + Math.round(r.bottom)));
  let d = m, dots = false; for (const e of [...T125.q("*", m), m, m.parentElement]) if (/radial-gradient/.test(getComputedStyle(e).backgroundImage)) dots = true; if (!dots) out.push("no dots behind the canvas");
  if (!b) out.push("no bar with Phone, Desktop, Apply and A/B"); else { const on = T125.press("Phone", b)[0]; if (!T125.navy(on)) out.push("Phone isn't picked"); if (!T125.picker()) out.push("no list with the picked template's name in the bar"); const B = T125.box(b), above = innerWidth > 900 ? B : T125.box(T125.list()), gap = M.top - above.bottom; if (gap > (above === B ? 16 : 32) || gap < -2) out.push("the canvas doesn't start right under the " + (above === B ? "bar: " : "elements: ") + Math.round(gap)); }
  if (innerWidth > 900 && M.top > 260) out.push("the canvas starts at " + Math.round(M.top) + " px"); return out; })()`);
const same = async (w: World, width: number, screen: string) => { const v = await visitor(w, width, screen); await v.page.close(); const want = [...v.words].sort(), have = (await canvas(w.page)).sort(); return JSON.stringify(want) === JSON.stringify(have) ? [] : [`the drawing shows ${JSON.stringify(have)}, the visitor sees ${JSON.stringify(want)}`]; };
const eleven = (page: Page) => js<{ name: string; navy: boolean; high: number; pic: boolean }[]>(page, `T125.rows().map(e => ({ name: T125.read(e), navy: T125.navy(e) || T125.q("*", e).some(x => T125.navy(x) && T125.box(x).width > 100), high: Math.round(T125.box(e).height), pic: T125.q("svg, img", e).length > 0 || T125.q("span, i", e).some(x => (!T125.text(x) || x.matches("[aria-hidden=true]") && !/^[A-Z]$/.test(T125.text(x))) && T125.box(x).width >= 8) }))`);

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`T125.1 row 1 ${width}: list, canvas on Phone and settings stand as approved, Progress is picked`, T, () => inWorld(width, {}, async (_, page) => {
    const read = async () => [...await layout(page), ...(await eleven(page)).filter(r => r.navy !== /Progress/.test(r.name)).map(r => `${r.name} is ${r.navy ? "" : "not "}picked`)];
    await proven(`row 1 ${width}`, read, "the settings taken from their place", () => js(page, `(() => { const p = T125.panel(); p.style.setProperty("position", "fixed", "important"); p.style.setProperty("top", "0", "important"); p.style.setProperty("left", "0", "important"); })()`));
  }));
  it(`T125.1 row 1 ${width}: Welcome is drawn as the visitor sees it, with Start and Finish, and nothing more`, T, () => inWorld(width, {}, async (w, page) => {
    const words = await canvas(page); expect(words.join(" | ")).toMatch(/Start/); expect(words.join(" | ")).toMatch(/Finish/);
    await page.mouse.move(2, 2); await proven(`row 1 the drawing ${width}`, () => same(w, 390, "Welcome"), "a note under the drawing", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "No logo"; T125.middle().append(p); })()`));
  }));
  it(`T125.1 row 1 ${width}: a picked element's name covers no word of the drawing`, T, () => inWorld(width, {}, async (_, page) => {
    await pickElement(page, "Logo"); await page.waitForTimeout(300);
    const read = () => js<string[]>(page, `(() => { const all = T125.walk(T125.middle()).filter(e => T125.seen(e) && (T125.own(e) || e.matches("img"))), tag = all.filter(e => /^(Logo|Header)$/.test(T125.own(e)) || e.id === "t125-tag"), out = []; for (const t of tag) for (const e of all) if (e !== t && !e.contains(t) && !t.contains(e)) { const a = T125.box(t), b = T125.box(e); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(T125.own(t) + " covers " + (T125.own(e) || "the picture")); } return out; })()`);
    await proven(`row 1 the name ${width}`, read, "a name laid over Continue", () => js(page, `(() => { const c = T125.walk(T125.middle()).find(e => T125.own(e) === "Continue"), t = c.ownerDocument.createElement("div"); t.id = "t125-tag"; t.textContent = "Logo"; const r = T125.box(c); t.style.cssText = "position:fixed;width:60px;height:20px;left:" + r.left + "px;top:" + r.top + "px"; (c.getRootNode().body || c.getRootNode()).append(t); })()`));
  }));
  it(`T125.1 row 2 ${width}: eleven elements, compact, with a picture; each picked twice is one navy row with its own settings`, { timeout: 150_000 }, () => inWorld(width, {}, async (_, page) => {
    const rows = await eleven(page), bad = rows.length === 12 ? [] : [`${rows.length} elements: ${rows.map(r => r.name).join(", ")}`]; const heads: string[] = [];
    for (const r of rows) { if (Math.abs(r.high - 32) > 1) bad.push(`${r.name} is ${r.high} px high`); if (!r.pic) bad.push(`${r.name} has no picture`); if (/^[A-K] /.test(r.name)) bad.push(`a letter: ${r.name}`); }
    for (const r of rows) for (const again of [false, true]) {
      await pickElement(page, r.name.replace(/^[A-K] /, "")); await page.waitForTimeout(150); const on = (await eleven(page)).filter(x => x.navy).map(x => x.name); if (on.join() !== r.name) bad.push(`${r.name} pressed${again ? " again" : ""}: picked is ${on.join(", ") || "nothing"}`);
      const p = await js<{ text: string; forms: number }>(page, `(() => { const p = T125.panel(), n = ${JSON.stringify(r.name.replace(/^[A-K] /, ""))}; return { text: p ? T125.text(p).slice(0, 400) : "", forms: p ? T125.q("*", p).filter(e => T125.own(e).replace(/^[A-K] ?[·.-] ?/, "") === n && +getComputedStyle(e).fontWeight >= 600 && !e.closest("button, label, .form-label")).length : 0 }; })()`);
      if (!p.text) bad.push(`${r.name} has no settings`); else if (p.forms > 1) bad.push(`${r.name}: ${p.forms} forms`); if (!again) heads.push(p.text);
    }
    if (new Set(heads).size !== heads.length) bad.push("two elements show the same settings");
    clean(`row 2 ${width}`, bad);
    await proven(`row 2 one navy row ${width}`, async () => { const n = (await eleven(page)).filter(x => x.navy).length; return n === 1 ? [] : [n + " navy rows"]; }, "a second navy row", () => js(page, `T125.rows()[0].style.setProperty("background-color", "rgb(27, 58, 92)", "important")`));
  }));
  it(`T125.1 row 3 ${width}: Desktop shows the whole page width and the four choices stay readable`, T, () => inWorld(width, {}, async (w, page) => {
    await press(page, /^Desktop$/, "T125.bar()"); await page.waitForTimeout(900);
    const read = () => js<string[]>(page, `(() => { const m = T125.middle(), b = T125.bar(), out = []; if (!b) return ["no bar"]; const M = T125.box(m); if (!T125.navy(T125.press("Desktop", b)[0])) out.push("Desktop isn't picked"); if (M.right > innerWidth + 1) out.push("the canvas goes past the window");
      for (const e of [m, ...T125.q("*", m)]) if (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1) out.push("the page scrolls sideways in its frame: " + e.scrollWidth + " in " + e.clientWidth);
      const four = [["the template", T125.picker()], ["the device", T125.press("Desktop", b)[0]], ["the screen", T125.q("select, button, summary", b).find(e => /Welcome/.test(e.matches("select") ? e.selectedOptions[0].text : T125.text(e)))], ["Apply", T125.press(/^Apply/, b)[0]], ["A/B", T125.press(/^A\\/B/, b)[0]]];
      for (const [n, e] of four) { if (!e) { out.push(n + " isn't in the bar"); continue; } const r = T125.box(e); if (r.left < 0 || r.right > innerWidth + 1 || r.width < 24) out.push(n + " is cut"); else { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (r.top >= 0 && r.bottom < innerHeight && t && t !== e && !e.contains(t) && !t.contains(e)) out.push(n + " is covered"); } }
      const tops = new Set(four.filter(f => f[1]).map(f => Math.round((T125.box(f[1]).top + T125.box(f[1]).height / 2) / 6))); if (tops.size > (innerWidth > 900 ? 1 : 2)) out.push("the bar stands in " + tops.size + " rows"); return out; })()`);
    clean(`row 3 the drawing ${width}`, await same(w, 1280, "Welcome"));
    await proven(`row 3 ${width}`, read, "Apply taken out of the bar", () => hide(page, "T125.press(/^Apply/, T125.bar())[0]"));
  }));
  for (const [what, then] of [["Details picked", "screen"], ["Desktop pressed too", "device"]] as const) it(`T125.1 row 4 ${width}: Welcome's drawing comes late, ${what}: Details stays`, T, () => inWorld(width, {}, async (w, page) => {
    await pickScreen(page, "Details"); await until(page, () => canvas(page), t => t.includes("Details")); w.hold = /^DRAWING/; await pickScreen(page, "Welcome");
    expect(await until(page, () => w.held.length, n => n > 0), "Welcome's drawing was asked for").toBeGreaterThan(0); w.hold = null; const late = w.held.splice(0);
    await pickScreen(page, "Details"); if (then === "device") await press(page, /^Desktop$/); await until(page, () => canvas(page), t => t.includes("Details")); await page.waitForTimeout(500); for (const h of late) h.go(); await page.waitForTimeout(1200);
    const read = async () => { const t = await canvas(page); return t.includes("Details") && !t.includes("Welcome") ? [] : ["the canvas shows " + JSON.stringify(t)]; };
    await proven(`row 4 ${what} ${width}`, read, "Welcome drawn over it", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "Welcome"; T125.middle().append(p); })()`));
  }));
  it(`T125.1 pair 9 ${width}: an unsaved change stays, and its dot, through the list, the devices and a new template's Cancel`, T, () => inWorld(width, {}, async (w, page) => {
    await pickElement(page, "Redirect"); if (!await js<boolean>(page, `T125.hit(T125.q("input:not([type]), input[type=text]", T125.panel())[0])`)) throw new Error("no box in the settings of Redirect"); const at = page.locator("[data-t125-hit]"); await at.fill("Begin"); await at.blur(); await until(page, () => js<boolean>(page, "T125.dot()"), Boolean, 3000);
    // The dot follows a change within 300 ms.
    await until(page, () => js<boolean>(page, "T125.dot()"), Boolean, 3000);
    const read = () => js<string[]>(page, `[T125.dot() ? "" : "the orange dot is gone", T125.q("input", T125.panel()).some(e => e.value === "Begin") ? "" : "the typed word is gone"].filter(Boolean)`);
    clean("typed", await read()); await openList(w); await page.keyboard.press("Escape"); await press(page, /^Desktop$/); await press(page, /^Phone$/); await page.waitForTimeout(700); if (w.writes.length) clean("no write", w.writes);
    await proven(`pair 9 ${width}`, read, "the typed word taken out", () => js(page, `T125.q("input", T125.panel()).filter(e => e.value === "Begin").forEach(e => { e.value = ""; })`));
  }));
  it(`T125.1 pair 12 ${width}: to Screens and back: the same element, one form`, T, () => inWorld(width, {}, async (_, page) => {
    await pickElement(page, "Logo"); const read = async () => { const on = (await eleven(page)).filter(r => r.navy).map(r => r.name.replace(/^[A-K] /, "")), n = await js<number>(page, "T125.rows().length"); return on.join() === "Logo" && n === 12 && await js<boolean>(page, "T125.rows().filter(e => e.dataset.tplboxPick === 'help').length === 1") ? [] : [`picked is ${on.join(", ")}, ${n} rows`]; };
    await press(page, /^Screens$/); await page.waitForTimeout(700); await press(page, /^Look$/); await page.waitForTimeout(300); await press(page, /^Templates$/); await until(page, () => js<boolean>(page, "!!T125.list()"), Boolean); await page.waitForTimeout(500);
    await proven(`pair 12 ${width}`, read, "another row in navy", () => js(page, `T125.rows()[0].style.setProperty("background-color", "rgb(27, 58, 92)", "important")`));
  }));
  it(`T125.1 pair 13 ${width}: two funnels in one quote: the list Funnel ends the tabs' line`, T, () => inWorld(width, { second: true }, async (_, page) => {
    const read = () => js<string[]>(page, `(() => { const t = T125.press("Layout")[0], f = T125.q("select, button, summary").filter(e => /Second way|Cedar/.test(e.matches("select") ? [...e.options].map(o => o.text).join() : T125.text(e)) && T125.box(e).top > T125.box(T125.press("Look")[0]).bottom); if (!t || f.length !== 1) return [f.length + " lists of funnels"]; const a = T125.box(t), b = T125.box(f[0]), out = []; if (Math.abs(a.top + a.height / 2 - b.top - b.height / 2) > 4) out.push("it isn't on the tabs' line"); if (innerWidth - b.right > 24) out.push("it isn't at the right end: " + Math.round(innerWidth - b.right)); return out; })()`);
    await proven(`pair 13 ${width}`, read, "the list moved away", () => js(page, `T125.q("select, button, summary").filter(e => /Second way|Cedar/.test(e.matches("select") ? [...e.options].map(o => o.text).join() : T125.text(e))).forEach(e => { e.style.setProperty("position", "relative", "important"); e.style.setProperty("top", "60px", "important"); })`));
  }));
});
