// T232: the approved CMS design on the five changed screens, 390 and 1280, and the two fullest ones: one check for each rule that can be
// measured, beside it its break. Clear is the reviewer's. Funnel editor has nothing to say in the side panel, Side panel nothing in Page frame (the page).
import { afterEach, describe, expect, it } from "vitest";
import { breakIt, judge, noteBreak, picture, type Region } from "./helpers/cms-design";
import { canvas, visitor } from "./helpers/dyn-t125-page";
import { settle, toTop } from "./helpers/dyn-t232-pieces";
import { idlePaint } from "./helpers/dyn-t232-readers";
import { THE_PLACES, js, lookAt, openPlace, parentOf, startWorld, take, turn, wrongLook, type Place, type World } from "./helpers/dyn-t232-page";
import { editSection } from "./helpers/t39-stage";

const N = JSON.stringify, T = { timeout: 120_000 }, ROOT = "[data-t232-root]", GONE = `document.getElementById("t232-put")?.remove()`;
/** How high the pop-up's Content may stand at 390, in px. S0 allows it (S0-0711): the three speeds make it long, and where they go is S0:POPUP-SPEEDS-PLACE. */
const POPUP_CONTENT_390 = 864;
let w: World | undefined;
afterEach(async () => { await w?.close(); w = undefined; });

/** What this file reads in the page beside T232: the places of the editor, the top bar, the names in the phone, the settings with their fold. */
const EYES2 = String.raw`window.T232d = (() => {
  const seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1; }, clean = t => (t || "").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), says = e => clean([e.innerText, e.getAttribute("aria-label"), e.title].join(" ")), box = e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
  const q = (s, r = document) => [...r.querySelectorAll(s)].filter(seen), R = () => document.querySelector("[data-t232-root]"), press = re => q("button, a, [role=button], [role=tab], [role=link]").filter(e => re.test(says(e)));
  /** list, canvas, settings: from left to right, or one under the other. */
  const order = (r, wide) => { const out = []; if (r.some(x => !x)) return ["list, canvas or settings isn't there"]; const b = r.map(box); if (b.some((x, i) => i && (wide ? b[i - 1].right > x.left + 2 : b[i - 1].bottom > x.top + 2))) out.push("list, canvas, settings aren't " + (wide ? "left to right" : "one under the other") + ": " + JSON.stringify(b.map(x => [x.left, x.right, x.top, x.bottom].map(Math.round)))); if (wide && Math.abs(b[2].width - 270) > 2) out.push("the settings are " + Math.round(b[2].width) + " px wide instead of 270"); return out; };
  const layoutSide = () => { const at = s => q(s)[0], wide = innerWidth > 900, out = order([at(".studio-cell-library"), at(".studio-cell-canvas"), R()], wide), bar = at("[data-studio-topbar]"); if (!bar) return [...out, "no top bar"];
    const all = q("*", bar), has = re => all.some(e => re.test(own(e)) || re.test(e.getAttribute("aria-label") || "") || re.test(e.title || "") || e.matches("input") && re.test(e.value));
    for (const [what, re] of [["Back", /back|^‹$/i], ["the name", /^Pieces/], ["the state", /draft|live|active|used in|not used|saved/i], ["Checks", /check/i], ["Preview", /preview|^▶$/i], ["Save", /^save/i]]) if (!has(re)) out.push(what + " isn't in the top bar: " + clean(bar.innerText).slice(0, 160));
    const f = at("#lg-studio-canvas-frame"); if (!f) out.push("no phone in the middle"); else if (f.contentWindow.innerWidth > 430) out.push("the canvas doesn't open on Phone: " + f.contentWindow.innerWidth + " px"); return out; };
  const layoutFrame = () => { const out = order([T125.list(), T125.middle(), R()], innerWidth > 900), h = T125.q("*", R()).map(T125.own).find(Boolean); if (h !== "Background") out.push("on top of the settings stands " + h); return out; };
  const FIVE = ["Screens", "Look", "Logic", "Data", "Launch"], tabEls = () => FIVE.map(n => q("button, a, [role=tab]").find(e => clean(e.innerText).replace(/[\d•·]+$/, "").trim() === n));
  const funnel = () => { const t = tabEls(), out = []; if (t.some(e => !e)) out.push("not there: the tabs " + FIVE.filter((n, i) => !t[i]).join(", ")); const have = t.filter(Boolean); if (have.length > 1) { let p = have[0].parentElement; while (!have.every(e => p.contains(e))) p = p.parentElement; const names = q("button, a, [role=tab]", p).map(e => clean(e.innerText).replace(/[\d•·]+$/, "").trim()); if (names.join() !== FIVE.join()) out.push("the tabs are " + names.join(", ").slice(0, 200)); if (new Set(have.map(e => Math.round(box(e).height))).size > 1 || new Set(have.map(e => Math.round(box(e).top))).size > 1) out.push("the tabs don't stand in one row of one height"); }
    for (const [what, re] of [["Back", /back|^‹/i], ["Preview", /preview|^▶/i], ["Publish", /^publish/i], ["Save", /^save/i]]) if (!press(re).length) out.push("no " + what); return out; };
  const tabs = want => { const t = q("[data-insp-tab-btn]", R()), names = t.map(e => clean(e.innerText)), out = []; if (names.join() !== want.join()) out.push("the tabs are " + names.join(", ") + " instead of " + want.join(", ")); if (new Set(t.map(e => Math.round(box(e).height))).size > 1 || new Set(t.map(e => Math.round(box(e).top))).size > 1) out.push("the tabs aren't one row of one height: " + t.map(e => Math.round(box(e).height)).join(", ")); return out; };
  const settings = () => q("input:not([type=hidden]), select, textarea, button, summary, [role=switch]", R()).filter(e => !e.matches("[data-insp-tab-btn]") && !e.closest("#t232-put")).length;
  /** Every label in sight: its words, its fold, what it stores. The rows of the answers stand outside: each answer has its own. */
  const TOGGLE = "[role=switch], input[type=checkbox]", toggles = e => !!(e.querySelector(TOGGLE) || e.control?.matches(TOGGLE) || [e.nextElementSibling, e.previousElementSibling].some(x => x && (x.matches(TOGGLE) || x.querySelector(TOGGLE))));
  /** A switch in a head belongs to the name on its left, on the same line: "Title · Show". */
  const headOf = e => { if (!toggles(e)) return null; const b = box(e), mid = x => (x.top + x.bottom) / 2; return q("*", R()).filter(x => !x.contains(e) && !e.contains(x) && !x.closest("button, select") && /[a-z]/i.test(own(x)) && box(x).right <= b.left + 2 && Math.abs(mid(box(x)) - mid(b)) <= 10).sort((x, y) => box(y).right - box(x).right)[0] || null; };
  /** The words of a label. Where its own text is only a pair of quotes, what stands between them (an answer's name in an element of its own) belongs to it. */
  const words = e => { const t = own(e); if (/[a-z0-9]/i.test(t)) return t; const out = [], walk = document.createTreeWalker(e, 4); for (let n; n = walk.nextNode();) if (seen(n.parentElement) && !n.parentElement.closest("select, button, textarea, [role=switch]")) out.push(n.data); const all = clean(out.join(" ")); return /[a-z0-9]/i.test(all) ? all : clean([all, ...q("input", e).map(i => i.value)].join(" ")); };
  const rows = sel => { for (const e of document.querySelectorAll("[data-t232-answer]")) e.removeAttribute("data-t232-answer"); const l = T232.list(sel), h = T232.heads(sel); l.forEach((k, i) => { if (!k.startsWith("More of ")) return; let p = h[i].parentElement; while (p !== R() && ![...p.querySelectorAll("button")].some(b => seen(b) && /↑|\bup\b/i.test(says(b)))) p = p.parentElement; if (p !== R()) p.setAttribute("data-t232-answer", ""); });
    const foldOf = e => { const d = e.closest("details"); if (d && R().contains(d)) { const s = d.querySelector(":scope > summary"); if (s && s !== e && !s.contains(e)) return clean(s.innerText).replace(/[▸▾]/g, "").trim(); } return ""; };
    return q("label, legend, .form-label", R()).filter(e => !e.closest("[data-t232-answer]") && own(e) && !e.parentElement.closest("label")).map(e => { const head = headOf(e); return { e, head, label: (head ? own(head) + " · " : "") + words(e), fold: foldOf(e) + (foldOf(e) === "Parts" ? " line " + Math.round(e.getBoundingClientRect().top + R().scrollTop) : "") /* each part has its own line there */, stores: (e.closest("[data-insp-control]") || e.querySelector("[data-insp-control]"))?.getAttribute("data-insp-control") || "" }; }); };
  const labels = sel => rows(sel).map(({ label, fold, stores }) => ({ label, fold, stores }));
  /** The same setting a second time: a copy of a row that stands there (a switch in a head with its head), put at the end of the settings. */
  const again = sel => { const l = rows(sel), x = l.find(x => x.head && !x.fold) || l.find(x => !x.fold) || l.find(x => x.stores); if (!x) return; let p = x.e.closest("[data-insp-control]") || x.e; while (p.parentElement !== R() && !(p.querySelector("input:not([type=hidden]), select, textarea, button, [role=switch]") && (!x.head || p.contains(x.head)))) p = p.parentElement;
    const d = document.createElement("div"), c = p.cloneNode(true); for (const e of [c, ...c.querySelectorAll("[name]")]) e.removeAttribute("name"); /* a copied radio would take the choice from the real one */ d.id = "t232-put"; d.style.cssText = "display:block!important;width:100%"; d.append(c); R().append(d); };
  /** At 390 the settings stand under the phone: brings their head to the window's top (under a bar that stays there), or their foot where the folds must be seen and don't fit. */
  const inWindow = e => { const b = box(e), hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2); return b.top >= 0 && b.bottom <= innerHeight && !!hit && (e.contains(hit) || hit.contains(e) && R().contains(hit)); };
  const first = () => q("*", R()).find(e => own(e)), unseen = (sel, folds) => folds ? T232.heads(sel).filter(e => !inWindow(e)).map(e => "the fold " + clean(e.innerText) + " isn't in the picture") : first() && inWindow(first()) ? [] : ["the head of the settings isn't in the picture"];
  const show390 = (sel, folds) => { const r = R(), old = r.style.scrollMarginTop; for (let m = 0; m <= 200; m += 10) { r.style.scrollMarginTop = m + "px"; r.scrollIntoView({ block: "start", behavior: "instant" }); if (first() && inWindow(first())) break; } r.style.scrollMarginTop = old; if (folds && unseen(sel, folds).length) r.scrollIntoView({ block: "end", behavior: "instant" }); };
  /** Where the last closed fold ends in the window, and whatever stands under it. */
  const ends = (sel, last) => { const h = T232.heads(sel).pop(); if (!h || T232.isOpen(h)) return ["the last fold isn't there or isn't closed"]; const low = Math.max(...[h, ...q("*", R()).filter(e => own(e) || e.matches("input:not([type=hidden]), select, textarea, img, svg"))].map(e => box(e).bottom)); return low > last + 0.5 ? ["the last closed fold, or what stands under it, ends at " + Math.round(low) + " instead of " + last + " at most"] : []; };
  /** S0's list "No mark and no check", by place, and the person's own names: data-t232-own. */
  const mark = () => { for (const e of R().querySelectorAll("[data-t232-own]")) e.removeAttribute("data-t232-own"); const m = e => e && e !== R() && e.setAttribute("data-t232-own", "");
    for (const e of q("input[type=number], input[inputmode=numeric], input[inputmode=decimal]", R())) m(e);
    for (const e of R().querySelectorAll("[role=switch], input[type=checkbox]")) { m(e); m(e.closest("label")); }
    for (const e of q("*", R())) if (/^(Pieces|Overview|Which one|Red one|Green one|Cedar|Welcome|Details|Start|Finish)$/.test(own(e)) || e.matches("input") && /^(Pieces|Overview|Which one|Red one|Green one)$/.test(e.value)) m(e);
    const speed = q("button, [role=radio], label", R()).filter(e => /^(Slow|Normal|Fast)$/.test(clean(e.innerText))); if (speed.length === 3) for (const e of speed) m(e); };
  const spots = () => q("select", R()).filter(s => { const r = box(s); return [...s.parentElement.querySelectorAll("*")].some(e => { const b = box(e); return e !== s && seen(e) && b.width >= 8 && b.width <= 20 && !own(e) && b.left >= r.left && b.right <= r.left + 31 && b.top >= r.top && b.bottom <= r.bottom; }); }).map(s => (own(s) || s.getAttribute("aria-label") || s.value).slice(0, 40));
  /** Names the editor paints over the phone (an element or a ::before/::after lying outside the flow), and the words of the page under them. */
  const phone = () => { const f = document.querySelector("#lg-studio-canvas-frame"), d = f.contentDocument, W = f.contentWindow, names = [], words = [], tag = e => { const i = String(names.length); e.setAttribute("data-t232-name", ((e.getAttribute("data-t232-name") || "") + " " + i).trim()); return i; }, letters = t => /[a-z]{2}/i.test(t), afloat = e => { for (let p = e, i = 0; p && p !== d.body && i < 4; p = p.parentElement, i++) if (/absolute|fixed/.test(W.getComputedStyle(p).position)) return true; return false; };
    for (const e of d.querySelectorAll("[data-t232-name]")) e.removeAttribute("data-t232-name"); const walk = d.createTreeWalker(d.body, 4); for (let n; n = walk.nextNode();) { const t = clean(n.data), p = n.parentElement; if (!letters(t) || p.closest("script, style, template") || !seen(p)) continue; const r = d.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width < 2) continue; const x = { text: t.slice(0, 40), left: b.left, right: b.right, top: b.top, bottom: b.bottom }; if (afloat(p)) names.push({ ...x, tag: tag(p), painted: "" }); else words.push(x); }
    for (const e of d.body.querySelectorAll("*")) for (const x of ["::before", "::after"]) { const c = W.getComputedStyle(e, x), t = c.content.replace(/^["']|["']$/g, ""); if (/^(none|normal)$/.test(t) || !letters(t) || c.display === "none" || c.visibility === "hidden" || +c.opacity === 0 || !seen(e)) continue; let p = e; while (p && p !== d.body && W.getComputedStyle(p).position === "static") p = p.parentElement; const b = p.getBoundingClientRect(), z = parseFloat, m = c.transform === "none" ? { e: 0, f: 0 } : new W.DOMMatrix(c.transform), side = c.boxSizing === "border-box" ? [0, 0] : [z(c.paddingLeft) + z(c.paddingRight), z(c.paddingTop) + z(c.paddingBottom)], left = b.left + p.clientLeft + (z(c.left) || 0) + m.e, top = b.top + p.clientTop + (z(c.top) || 0) + m.f; names.push({ text: t.slice(0, 40), left, right: left + (z(c.width) || 0) + side[0], top, bottom: top + (z(c.height) || 0) + side[1], tag: tag(e), painted: x }); }
    return { names, words }; };
  /** Takes one name out of the picture and says whether that worked; show puts it back. */
  let sheet = null; const inside = () => document.querySelector("#lg-studio-canvas-frame"), show = () => { const d = inside().contentDocument; d.adoptedStyleSheets = [...d.adoptedStyleSheets].filter(x => x !== sheet); };
  const hide = (tag, painted) => { const d = inside().contentDocument, W = inside().contentWindow, at = '[data-t232-name~="' + tag + '"]', e = d.querySelector(at); if (!e) return false; sheet = new W.CSSStyleSheet(); sheet.replaceSync(at + ":not(#t1#t2#t3#t4)" + painted + " { visibility: hidden !important; transition: none !important; }"); d.adoptedStyleSheets = [...d.adoptedStyleSheets, sheet]; return W.getComputedStyle(e, painted || null).visibility === "hidden"; };
  const covers = () => { const { names, words } = phone(), out = []; for (const n of names) for (const x of words) if (Math.min(n.right, x.right) - Math.max(n.left, x.left) > 1 && Math.min(n.bottom, x.bottom) - Math.max(n.top, x.top) > 1) out.push("the name " + n.text + " covers " + x.text); return [...new Set(out)]; };
  /** With Position open the shared reader takes the panel's own More for an answer's; only Red one and Green one are answers here. */
  const mend = () => { const list = T232.list, find = T232.find, other = /^More of (?!Red one|Green one|\?)/; T232.list = s => list(s).map(k => other.test(k) ? "More" + (k.endsWith(" open") ? " open" : "") : k); T232.find = (s, key) => find(s, key === "More" && list(s).map(k => k.replace(/ open$/, "")).find(k => other.test(k)) || key); };
  return { mend, seen, q, R, press, layoutSide, layoutFrame, funnel, tabEls, tabs, settings, labels, again, ends, unseen, show390, mark, spots, phone, hide, show, covers, box };
})()`;

const put = (html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${N(html)}; const e = d.firstElementChild; e.id = "t232-put"; document.querySelector(${N(ROOT)}).append(e); }`;
/** A fault in the style of a thing that stands there, inline and important; taken back whole. */
const restyle = (what: string, css: string): [string, string] => [`{ window.__t232 = [${what}].flat().filter(Boolean).map(e => [e, e.getAttribute("style")]); for (const [e] of window.__t232) e.style.cssText += ";transition:none!important;" + ${N(css)}; }`, `for (const [e, s] of window.__t232 || []) s === null ? e.removeAttribute("style") : e.setAttribute("style", s)`];
interface Seen { wrong: string[]; blind: string[] }
const tell = (row: string, s: Seen) => { const all = [...s.wrong, ...s.blind.map(b => "BLIND: " + b)]; process.stdout.write(`${row}: ${all.length ? "WRONG\n  " + all.join("\n  ") : "RIGHT"}\n`); expect(all.length, row + "\n" + all.join("\n")).toBe(0); };
const step = async (s: Seen, what: string, go: () => Promise<unknown>) => { try { await go(); } catch (e) { s.wrong.push(what + ": " + (e as Error).message.slice(0, 500)); } };
/** A check of this file: what it says of the page, then its break, which must bring a message that wasn't there before, and one of the property it breaks (must). */
async function own(s: Seen, rule: string, at: string, ask: () => Promise<string[]>, what: string, plant: string, back: string, must = /./) {
  const { page } = w!, old = await ask(); s.wrong.push(...old.map(x => `${rule} | ${x}`)); let red: string | undefined;
  for (let i = 0; i < 2 && !red; i++) { await js(page, plant); await idlePaint(page); red = (await ask()).find(x => !old.includes(x) && must.test(x)); await js(page, back); await idlePaint(page); }
  if (red) noteBreak(rule, `${at}: ${what}`, red); else s.blind.push(`${rule}: ${what}`);
}
/** The names DRAWN in the phone: one is drawn when the picture of the phone changes without it. An element that is only there, unseen, is none. */
async function drawnNames(): Promise<string[]> {
  const { page } = w!, { names } = await js<any>(page, "T232d.phone()"), shot = () => page.locator("#lg-studio-canvas-frame").screenshot({ animations: "disabled" }), out: string[] = [], unseen: string[] = []; if (!names.length) return out;
  let still = await shot(), same = false; for (let i = 0; i < 5 && !same; i++) { const next = await shot(); same = next.equals(still); still = next; } if (!same) throw new Error("the phone doesn't stand still, so what is drawn can't be told");
  for (const n of names) { const gone = await js<boolean>(page, `T232d.hide(${N(n.tag)}, ${N(n.painted)})`), without = await shot(); await js(page, "T232d.show()"); if (!gone) throw new Error(`the name ${n.text} can't be taken out of the picture`); (without.equals(still) ? unseen : out).push(n.text); }
  process.stdout.write(`T232 names in the phone, drawn: ${N(out)}; there but not drawn: ${N(unseen)}\n`); return out;
}
/** The rules of the shared measure and their breaks. */
async function shared(s: Seen, at: string, region: Region, only?: string) {
  const { page } = w!, width = page.viewportSize()!.width; await js(page, "T232d.mark()"); const spots = await js<string[]>(page, "T232d.spots()");
  for (const f of await judge(page, region)) { const under = Number(f.says.match(/^ends (\d+) px under the window/)?.[1]), [, long, room] = f.says.match(/^scrolls inside: (\d+) px in (\d+)/) ?? [], inside = Number(long) - Number(room);
    if (only && f.rule !== only || at.startsWith("section-popup") && (inside <= 6 || Number(room) > 800 /* the panel itself: Minimal measures where its last fold ends */) || under && (width === 390 || at.startsWith("section-popup") && under <= 6) /* 390: measured by itself; the pop-up: S0 */ || /^box inside 6px x \d/.test(f.says) && spots.some(n => f.says.endsWith(": " + n))) continue; s.wrong.push(`${f.rule} | ${f.says}`); }
  const breaks: [string, string, string][] = [["Words", "a label of seven words", put("<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", put("<input type='range'>")],
    ["Look", "a button in orange", put("<button type='button' style='background:#ff8800!important;color:#fff;border-radius:7px;transition:none!important'>Go</button>")], ["Phone and computer", "a sheet over the words", put("<div style='position:fixed!important;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
    ...(region.fits ? [["Minimal", "a block 2,000 px high", put("<div style='width:20px;height:2000px!important;flex:none'>x</div>")] as [string, string, string]] : [])];
  for (const [rule, what, plant] of breaks) { if (only && rule !== only) continue; let ok = false; for (let i = 0; i < 2 && !ok; i++) ok = await breakIt(page, region, rule, `${at}: ${what}`, plant, GONE); if (!ok) s.blind.push(`${rule}: ${what}`); }
}
const doubles = (l: { label: string; fold: string; stores: string; tab: string }[]) => { const n = new Map<string, number>(); for (const x of l) for (const k of new Set([`${x.label} | ${x.tab} | ${x.fold}`, ...(x.stores ? [`${x.label} | stores ${x.stores}`] : [])])) n.set(k, (n.get(k) ?? 0) + 1); return [...n].filter(([, c]) => c > 1).map(([k, c]) => `${k}: ${c} times`); };
const openAll = async (place: Place) => { const done = new Set<string>(); for (let i = 0; i < 20; i++) { const shut = (await js<string[]>(w!.page, `T232.list(${N(place.root)})`)).filter(k => !k.endsWith(" open") && !k.startsWith("More of ") && !done.has(k)), one = shut[0]; if (!one) return; done.add(one); await js(w!.page, `(() => { const l = T232.list(${N(place.root)}), i = l.indexOf(${N(one)}); T232.heads(${N(place.root)})[i].click(); })()`); await w!.page.waitForTimeout(150); await idlePaint(w!.page); } };
const remark = (place: Place) => js(w!.page, `(document.querySelectorAll("${ROOT}").forEach(e => e.removeAttribute("data-t232-root")), T232.root(${N(place.root)}).setAttribute("data-t232-root", ""))`);

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const place of THE_PLACES) it(`T232 design ${place.name} ${width}`, T, async () => {
    const s: Seen = { wrong: [], blind: [] }, side = !place.name.startsWith("Page frame"), at = `${place.screen} ${width}`; w = await startWorld(width, place); const { page } = w; await page.addInitScript(EYES2);
    await step(s, "open", async () => {
      await openPlace(w!, place); await js(page, "T232d.mend()"); const region: Region = { root: ROOT, content: "[data-t232-own], [data-t125=canvas], [data-insp-drawing]", fits: true, panelSpacing: true };
      // Minimal: as it opens, before anything is pressed.
      const high = () => js<string[]>(page, `(() => { const h = Math.round(T232d.R().scrollHeight); return h > ${place.screen === "section-popup" ? POPUP_CONTENT_390 : 844} ? ["the settings are " + h + " px high"] : []; })()`);
      if (!side) { await turn(w!, place, "Size and place", true); await toTop(page.locator(ROOT).first()); await page.mouse.move(2, 2); await settle(page); }
      const below = side && width === 390, popup = place.screen === "section-popup", bring = `T232d.show390(${N(place.root)}, ${popup})`;
      if (below) await step(s, "settings in the picture", async () => { await js(page, bring); await settle(page); await idlePaint(page);
        await own(s, "Phone and computer", at, () => js<string[]>(page, `T232d.unseen(${N(place.root)}, ${popup})`), "the window back at the list, the settings out of the picture", `for (let e = T232d.R(); e; e = e.parentElement) e.scrollTop = 0`, bring, /in the picture/); await settle(page); });
      await step(s, "picture", () => picture(page, place.screen)); if (below) await toTop(page.locator(ROOT).first());
      if (!side) await turn(w!, place, "Size and place", false);
      if (width === 390) await own(s, "Minimal", at, high, "a block 2,000 px high", put("<div style='width:20px;height:2000px!important;flex:none'>x</div>"), GONE);
      else if (place.screen === "section-popup") await own(s, "Minimal", at, () => js<string[]>(page, `T232d.ends(${N(place.root)}, ${place.last})`), "a block 2,000 px high under the last fold", put("<div style='width:20px;height:2000px!important;flex:none'>x</div>"), GONE, /ends at/);
      await step(s, "shared", () => shared(s, at, region));
      if (!side) await step(s, "open fold", async () => { await turn(w!, place, "Size and place", true); const { fits: _, ...open } = region; await shared(s, `${at} open`, open); });
      // Look: each fold of the place, as row 1 asks it.
      await step(s, "folds", async () => { const keys = place.folds.filter(k => !parentOf(k)), ask = async (list: string[]) => { const out: string[] = []; for (const k of list) out.push(...wrongLook(k, await lookAt(w!, place, k))); return out; };
        s.wrong.push(...(await ask(keys.slice(1))).map(x => "Look | " + x)); const first = keys[0]!; await take(w!, place, first);
        await own(s, "Look", at, () => ask([first]), "the name of a fold in 13 px", ...restyle(`(() => { const h = T232.head(); return [h, ...h.querySelectorAll("*")]; })()`, "font-size:13px!important")); });
      await step(s, "Layout", () => own(s, "Layout", at, () => js<string[]>(page, side ? "T232d.layoutSide()" : "T232d.layoutFrame()"), "the settings on the left", ...restyle("T232d.R()", "position:fixed!important;left:0!important;top:0!important;right:auto!important")));
      // One place: the folds of all tabs open, the three More and the answers' own rows are no doubles.
      await step(s, "One place", async () => { const every: { label: string; fold: string; stores: string; tab: string }[] = [], tab = place.name.split(", ")[1]!, read = async (t: string) => (await js<any[]>(page, `T232d.labels(${N(place.root)})`)).map(x => ({ ...x, tab: t }));
        if (side) for (const t of place.tabs!.filter(t => t !== tab)) { await page.locator(`${ROOT} [data-insp-tab-btn]`).filter({ visible: true }).filter({ hasText: new RegExp(`^\\s*${t}\\s*$`) }).first().click({ timeout: 5000 }); await page.waitForTimeout(300); await remark(place); const n = await js<number>(page, "T232d.settings()"); if (!n) s.wrong.push(`Side panel | the tab ${t} holds no setting`); await openAll(place); every.push(...await read(t)); }
        if (side) { await page.locator(`${ROOT} [data-insp-tab-btn]`).filter({ visible: true }).filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first().click({ timeout: 5000 }); await page.waitForTimeout(300); await remark(place); } await openAll(place);
        const here = await read(tab); process.stdout.write(`T232 labels ${at}: ${N([...every, ...here].map(x => [x.tab, x.fold, x.label, x.stores].join("/"))).slice(0, 6000)}\n`); if (!here.length) process.stdout.write(`T232 ${at}: no label is seen in ${tab}\n`);
        await own(s, "One place", at, async () => doubles([...every, ...await read(tab)]), "a setting twice", `T232d.again(${N(place.root)})`, GONE, /: \d+ times$/);
        if (side) await own(s, "Side panel", at, () => js<string[]>(page, `T232d.tabs(${N(place.tabs)})`), "one tab higher than the others", ...restyle(`T232d.q("[data-insp-tab-btn]", T232d.R()).pop()`, "height:60px!important;max-height:none!important;align-self:flex-start!important"), /one row of one height/); });
      if (side) await step(s, "Canvas", async () => {
        const read = () => js<any>(page, "T232d.phone()"), over = `{ const f = document.querySelector("#lg-studio-canvas-frame"), d = f.contentDocument, x = T232d.phone().words[0], n = d.createElement("div"); n.id = "t232-name"; n.textContent = "Part name"; n.style.cssText = "position:fixed!important;z-index:2147483647;background:#1b3a5c;color:#fff;font:11px Inter;left:" + x.left + "px;top:" + x.top + "px"; d.body.append(n); }`, off = `document.querySelector("#lg-studio-canvas-frame").contentDocument.getElementById("t232-name")?.remove()`;
        const picked = await read(); process.stdout.write(`T232 names in the phone ${at}, picked: ${N(picked.names.map((x: any) => x.text))}; words ${N(picked.words.map((x: any) => x.text)).slice(0, 300)}\n`);
        for (const t of ["Overview", "Which one", "Red one", "Green one", "Continue"]) if (!picked.words.some((x: any) => x.text.startsWith(t))) s.wrong.push(`Canvas | ${t} isn't seen in the phone`);
        await own(s, "Canvas", at, () => js<string[]>(page, "T232d.covers()"), "a name over the page's words", over, off);
        await page.goto(editSection((w as any).pieces, (w as any).quote), { waitUntil: "domcontentloaded" }); await page.locator("[data-outline-current-section]").filter({ visible: true }).first().waitFor({ timeout: 15_000 }); await page.mouse.move(2, 2); await settle(page); await page.waitForTimeout(800); /* nothing is touched */
        const names = async () => (await drawnNames()).map(x => `nothing is picked or pointed at, yet the name ${x} shows`); await own(s, "Canvas", at, names, "a name with nothing picked", over, off, /Part name/);
        await page.locator("[data-outline-current-section]").filter({ visible: true }).first().click(); /* the section, no part */ await page.mouse.move(2, 2); await settle(page); await page.waitForTimeout(800); s.wrong.push(...(await names()).map(x => "Canvas | the section is picked: " + x)); });
      else { await step(s, "Canvas", async () => { const v = await visitor(w as any, 390, "Welcome"), theirs = [...v.words].sort().join(" | "); await v.page.close(); await own(s, "Canvas", at, async () => { const have = (await canvas(page)).sort().join(" | "); return have === theirs ? [] : [`the drawing shows ${have}; the visitor sees ${theirs}`]; }, "a note in the drawing", `{ const p = document.createElement("p"); p.id = "t232-put"; p.textContent = "No logo"; T125.middle().append(p); }`, GONE); });
        await step(s, "Funnel editor", async () => { const ask = () => js<string[]>(page, "T232d.funnel()"); await own(s, "Funnel editor", at, ask, "the tab Logic is gone", ...restyle("T232d.tabEls()[2]", "display:none!important")); await own({ wrong: [], blind: s.blind }, "Funnel editor", at, ask, "Publish is gone", ...restyle("T232d.press(/^publish/i)", "display:none!important"));
          for (const [i, t] of ["Screens", "Look", "Logic", "Data", "Launch"].entries()) { await js(page, `T232d.tabEls()[${i}].click()`); await page.waitForTimeout(700); s.wrong.push(...(await ask()).map(x => `Funnel editor | on ${t}: ${x}`)); } }); }
    });
    tell(`T232 design ${place.name} ${width}`, s);
  });

  // S0's FULLEST: every fold open, scrolled to the end.
  for (const [screen, name, extra] of [["folds-fullest-card", "Card, Style", ""], ["folds-fullest-choice", "Choice, Content", "More of Red one"]] as const) it(`T232 design ${screen} ${width}`, T, async () => {
    const s: Seen = { wrong: [], blind: [] }, base = THE_PLACES.find(p => p.name === name)!, at = `${screen} ${width}`, place = base; w = await startWorld(width, place); const { page } = w; await page.addInitScript(EYES2);
    await step(s, "open", async () => {
      await openPlace(w!, place); await js(page, "T232d.mend()"); const keys = place.folds.filter(k => !k.startsWith("More of ") || k === extra); for (const k of keys) await turn(w!, place, k, true);
      const now = await js<string[]>(page, `T232.list(${N(place.root)})`), shut = keys.map(k => k.split(" > ").pop()!).filter(k => !now.includes(k + " open")); if (shut.length) s.wrong.push("not open at the same time: " + shut.join(", "));
      await js(page, `(() => { document.activeElement?.blur(); const l = T232d.q("*", T232d.R()); l[l.length - 1].scrollIntoView({ block: "end" }); T232d.R().scrollTop = T232d.R().scrollHeight; })()`); await page.mouse.move(2, 2); await settle(page); await step(s, "picture", () => picture(page, screen));
      const region: Region = { root: ROOT, content: "[data-t232-own], [data-insp-drawing]" }; await step(s, "shared", () => shared(s, at, region, "Phone and computer"));
      const ask = async (k: string) => wrongLook(k, await lookAt(w!, place, k)); for (const k of keys.slice(1)) await step(s, k, async () => { s.wrong.push(...(await ask(k)).map(x => "Look | " + x)); });
      const k = keys[0]!, m = await lookAt(w!, place, k), old = wrongLook(k, m), white = `{ const h = T232.head(); h.style.setProperty("position", "relative", "important"); const d = document.createElement("i"); d.id = "t232-put"; d.style.cssText = "position:absolute!important;left:-1px;top:-10px;width:40px;height:14px;background:#fff!important;z-index:9"; h.append(d); }`;
      if (old.some(x => /no line above|as wide as/.test(x))) { s.wrong.push(...old.map(x => "Look | " + x)); process.stdout.write(`T232 ${at}: no whole line here, its break can't be shown\n`); }
      else await own(s, "Look", at, () => ask(k), "the line of a fold cut short", white, `${GONE}; T232.head().style.removeProperty("position")`);
      if (old.some(x => /right end|no sign is drawn/.test(x))) process.stdout.write(`T232 ${at}: no sign at the right end here, its break can't be shown\n`);
      else await own({ wrong: [], blind: s.blind }, "Look", at, () => ask(k), "the sign of a fold pushed aside", ...restyle("T232.head()", "padding-right:30px!important;box-sizing:border-box!important"), /right end/);
    });
    tell(`T232 design ${screen} ${width}`, s);
  });
});
