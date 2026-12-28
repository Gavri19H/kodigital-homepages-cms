// T247: the approved CMS design on Checkout's side panel, 390 and 1280: five pictures of the rows of the picked offer and the two fullest ones; one check
// for each rule that can be measured, beside it its break. Clear is the reviewer's; Funnel editor has nothing to say here. Functions of T232's design file.
import type { Page } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import { breakIt, judge, noteBreak, picture, type Region } from "./helpers/cms-design";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { settle, toTop } from "./helpers/dyn-t247-pieces";
import { AMBER, LONG_NAME, LOST, SECTIONS, WHITE, fail, faults, openFolds, openSection, panel, pickCheckout, readIn, rows, rowsWhen, startPay, type Name, type Pay, type Row } from "./helpers/dyn-t247-page";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const N = JSON.stringify, T = { timeout: 120_000 }, ROOT = ".studio-cell-inspector", GONE = `document.getElementById("t247-put")?.remove()`;
const js = <X = unknown>(page: Page, code: string) => page.evaluate(code) as Promise<X>;
let w: Pay | undefined;
afterEach(async () => { await w?.close(); w = undefined; });

/** OLD LOOKS of the rulings that the shared measure names (T238 and others): by name, never a whole rule. */
const OLD = [/Loading problems|Account problems|PayPro \(?\d/, /Unlock/, /Custom \(kept\)/];

/** The fold Warnings comes with T238; before it, the lists of messages stand as folds of their own. */
const WARNINGS = ["Bank errors", "Loading problems", "Account problems", "Price errors", "Busy messages", "PayPro"];

/** What this file reads in the page: the places of the editor, the top bar, the names in the phone, the settings with their fold. */
const EYES2 = String.raw`window.T247d = (() => {
  const seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1; }, clean = t => (t || "").replace(/\s+/g, " ").trim();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), box = e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
  const q = (s, r = document) => [...r.querySelectorAll(s)].filter(seen), R = () => q(".studio-cell-inspector")[0];
  /** list, canvas, settings: from left to right, or one under the other. */
  const order = (r, wide) => { const out = []; if (r.some(x => !x)) return ["list, canvas or settings isn't there"]; const b = r.map(box); if (b.some((x, i) => i && (wide ? b[i - 1].right > x.left + 2 : b[i - 1].bottom > x.top + 2))) out.push("list, canvas, settings aren't " + (wide ? "left to right" : "one under the other") + ": " + JSON.stringify(b.map(x => [x.left, x.right, x.top, x.bottom].map(Math.round)))); if (wide && Math.abs(b[2].width - 270) > 2) out.push("the settings are " + Math.round(b[2].width) + " px wide instead of 270"); return out; };
  const layoutSide = () => { const at = s => q(s)[0], wide = innerWidth > 900, out = order([at(".studio-cell-library"), at(".studio-cell-canvas"), R()], wide), bar = at("[data-studio-topbar]"); if (!bar) return [...out, "no top bar"];
    const all = q("*", bar), has = re => all.some(e => re.test(own(e)) || re.test(e.getAttribute("aria-label") || "") || re.test(e.title || "") || e.matches("input") && re.test(e.value));
    for (const [what, re] of [["Back", /back|^‹$/i], ["the name", /^(BUY|LONGBUY|MAIN|BARE)\b/], ["the state", /draft|live|active|used in|not used|saved/i], ["Checks", /check/i], ["Preview", /preview|^▶$/i], ["Save", /^save/i]]) if (!has(re)) out.push(what + " isn't in the top bar: " + clean(bar.innerText).slice(0, 160));
    const f = at("#lg-studio-canvas-frame"); if (!f) out.push("no phone in the middle"); else if (f.contentWindow.innerWidth > 430) out.push("the canvas doesn't open on Phone: " + f.contentWindow.innerWidth + " px"); return out; };
  const tabs = want => { const t = q("[data-insp-tab-btn]", R()), names = t.map(e => clean(e.innerText)), out = []; if (names.join() !== want.join()) out.push("the tabs are " + names.join(", ") + " instead of " + want.join(", ")); if (new Set(t.map(e => Math.round(box(e).height))).size > 1 || new Set(t.map(e => Math.round(box(e).top))).size > 1) out.push("the tabs aren't one row of one height: " + t.map(e => Math.round(box(e).height)).join(", ")); return out; };
  const settings = () => q("input:not([type=hidden]), select, textarea, button, summary, [role=switch]", R()).filter(e => !e.matches("[data-insp-tab-btn]") && !e.closest("#t247-put")).length;
  const TOGGLE = "[role=switch], input[type=checkbox]", toggles = e => !!(e.querySelector(TOGGLE) || e.control?.matches(TOGGLE) || [e.nextElementSibling, e.previousElementSibling].some(x => x && (x.matches(TOGGLE) || x.querySelector(TOGGLE))));
  /** A switch in a head belongs to the name on its left, on the same line: "Title · Show". */
  const headOf = e => { if (!toggles(e)) return null; const b = box(e), mid = x => (x.top + x.bottom) / 2; return q("*", R()).filter(x => !x.contains(e) && !e.contains(x) && !x.closest("button, select") && /[a-z]/i.test(own(x)) && box(x).right <= b.left + 2 && Math.abs(mid(box(x)) - mid(b)) <= 10).sort((x, y) => box(y).right - box(x).right)[0] || null; };
  /** The words of a label. Where its own text is only a pair of quotes, what stands between them (an answer's name in an element of its own) belongs to it. */
  const words = e => { const t = own(e); if (/[a-z0-9]/i.test(t)) return t; const out = [], walk = document.createTreeWalker(e, 4); for (let n; n = walk.nextNode();) if (seen(n.parentElement) && !n.parentElement.closest("select, button, textarea, [role=switch]")) out.push(n.data); const all = clean(out.join(" ")); return /[a-z0-9]/i.test(all) ? all : clean([all, ...q("input", e).map(i => i.value)].join(" ")); };
  const rows = () => {
    const foldOf = e => { const d = e.closest("details"); if (d && R().contains(d)) { const s = d.querySelector(":scope > summary"); if (s && s !== e && !s.contains(e)) return clean(s.innerText).replace(/[▸▾]/g, "").trim(); } return ""; };
    return q("label, legend, .form-label", R()).filter(e => own(e) && !e.parentElement.closest("label")).map(e => { const head = headOf(e); return { e, head, label: (head ? own(head) + " · " : "") + words(e), fold: foldOf(e), stores: (e.closest("[data-insp-control]") || e.querySelector("[data-insp-control]"))?.getAttribute("data-insp-control") || "" }; }); };
  const labels = () => rows().map(({ label, fold, stores }) => ({ label, fold, stores }));
  /** The same setting a second time: a copy of a row that stands there (a switch in a head with its head), put at the end of the settings. */
  const again = () => { const l = rows(), x = l.find(x => x.head && !x.fold) || l.find(x => !x.fold) || l.find(x => x.stores); if (!x) return; let p = x.e.closest("[data-insp-control]") || x.e; while (p.parentElement !== R() && !(p.querySelector("input:not([type=hidden]), select, textarea, button, [role=switch]") && (!x.head || p.contains(x.head)))) p = p.parentElement;
    const d = document.createElement("div"), c = p.cloneNode(true); for (const e of [c, ...c.querySelectorAll("[name]")]) e.removeAttribute("name"); /* a copied radio would take the choice from the real one */ d.id = "t247-put"; d.style.cssText = "display:block!important;width:100%"; d.append(c); R().append(d); };
  /** Names the editor paints over the phone (an element or a ::before/::after lying outside the flow), and the words of the page under them. */
  const phone = () => { const f = document.querySelector("#lg-studio-canvas-frame"), d = f.contentDocument, W = f.contentWindow, names = [], words = [], tag = e => { const i = String(names.length); e.setAttribute("data-t247-name", ((e.getAttribute("data-t247-name") || "") + " " + i).trim()); return i; }, letters = t => /[a-z]{2}/i.test(t), afloat = e => { for (let p = e, i = 0; p && p !== d.body && i < 4; p = p.parentElement, i++) if (/absolute|fixed/.test(W.getComputedStyle(p).position)) return true; return false; };
    for (const e of d.querySelectorAll("[data-t247-name]")) e.removeAttribute("data-t247-name"); const walk = d.createTreeWalker(d.body, 4); for (let n; n = walk.nextNode();) { const t = clean(n.data), p = n.parentElement; if (!letters(t) || p.closest("script, style, template") || !seen(p)) continue; const r = d.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width < 2) continue; const x = { text: t.slice(0, 40), left: b.left, right: b.right, top: b.top, bottom: b.bottom }; if (afloat(p)) names.push({ ...x, tag: tag(p), painted: "" }); else words.push(x); }
    for (const e of d.body.querySelectorAll("*")) for (const x of ["::before", "::after"]) { const c = W.getComputedStyle(e, x), t = c.content.replace(/^["']|["']$/g, ""); if (/^(none|normal)$/.test(t) || !letters(t) || c.display === "none" || c.visibility === "hidden" || +c.opacity === 0 || !seen(e)) continue; let p = e; while (p && p !== d.body && W.getComputedStyle(p).position === "static") p = p.parentElement; const b = p.getBoundingClientRect(), z = parseFloat, m = c.transform === "none" ? { e: 0, f: 0 } : new W.DOMMatrix(c.transform), side = c.boxSizing === "border-box" ? [0, 0] : [z(c.paddingLeft) + z(c.paddingRight), z(c.paddingTop) + z(c.paddingBottom)], left = b.left + p.clientLeft + (z(c.left) || 0) + m.e, top = b.top + p.clientTop + (z(c.top) || 0) + m.f; names.push({ text: t.slice(0, 40), left, right: left + (z(c.width) || 0) + side[0], top, bottom: top + (z(c.height) || 0) + side[1], tag: tag(e), painted: x }); }
    return { names, words }; };
  /** Takes one name out of the picture and says whether that worked; show puts it back. */
  let sheet = null; const inside = () => document.querySelector("#lg-studio-canvas-frame"), show = () => { const d = inside().contentDocument; d.adoptedStyleSheets = [...d.adoptedStyleSheets].filter(x => x !== sheet); };
  const hide = (tag, painted) => { const d = inside().contentDocument, W = inside().contentWindow, at = '[data-t247-name~="' + tag + '"]', e = d.querySelector(at); if (!e) return false; sheet = new W.CSSStyleSheet(); sheet.replaceSync(at + ":not(#t1#t2#t3#t4)" + painted + " { visibility: hidden !important; transition: none !important; }"); d.adoptedStyleSheets = [...d.adoptedStyleSheets, sheet]; return W.getComputedStyle(e, painted || null).visibility === "hidden"; };
  const covers = () => { const { names, words } = phone(), out = []; for (const n of names) for (const x of words) if (Math.min(n.right, x.right) - Math.max(n.left, x.left) > 1 && Math.min(n.bottom, x.bottom) - Math.max(n.top, x.top) > 1) out.push("the name " + n.text + " covers " + x.text); return [...new Set(out)]; };
  const inWindow = e => { const b = box(e), hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2); return b.top >= 0 && b.bottom <= innerHeight && !!hit && (e.contains(hit) || hit.contains(e) && R().contains(hit)); };
  /** The rows R's reader found last: what of them doesn't stand whole and uncovered in the window. */
  const kept = () => (window.__t247Rows || []).filter(r => r.name.isConnected);
  const unseen = () => { const r = kept(); return r.length ? r.flatMap(x => [x.name, x.value]).filter(e => e && !inWindow(e)).map(e => "the row's " + clean(e.innerText) + " isn't in the picture") : ["no row is in the picture"]; };
  /** Brings the head of the settings to the window's top; where the rows don't fit then, only as far down as they need. end: from the end of the settings. */
  const bring = end => { document.activeElement?.blur(); const r = R(); if (end) { const l = q("*", r); l[l.length - 1].scrollIntoView({ block: "end" }); r.scrollTop = r.scrollHeight; } else { r.scrollTop = 0; if (innerWidth < 900) r.scrollIntoView({ block: "start", behavior: "instant" }); }
    const at = unseen(), l = kept(); if (at.length) for (const x of [l[0], l[l.length - 1]]) if (x) { x.name.style.scrollMargin = "60px 0px 24px"; x.name.scrollIntoView({ block: "nearest", behavior: "instant" }); x.name.style.scrollMargin = ""; } return at.length === 0; };
  /** What the rulings leave out, by its place: the fold Warnings (T238) and the settings of Payment methods and After that stay as they are. */
  const mark = () => { for (const e of R().querySelectorAll("[data-t247-own]")) e.removeAttribute("data-t247-own"); for (const e of R().querySelectorAll("details")) if (/^(Warnings|Bank errors|Loading problems|Account problems|Price errors|Busy messages|PayPro)\b/.test(clean(e.querySelector(":scope > summary")?.innerText).replace(/[▸▾]/g, "").trim())) for (const c of e.children) if (!c.matches("summary")) c.setAttribute("data-t247-own", "");
    for (const n of ["wallet-buttons", "default-payment-method", "card-logos"]) for (const e of R().querySelectorAll('[data-insp-control$="/' + n + '"]')) e.setAttribute("data-t247-own", ""); };
  const folds = () => q("summary", R()).map(e => ({ e, name: clean(e.innerText).replace(/[▸▾]/g, "").trim(), open: e.parentElement.open }));
  const press = name => { const f = folds().find(f => !f.open && (name === undefined || f.name.replace(/\s*\(?\d+\)?$/, "") === name)); if (f) f.e.click(); return !!f; };
  /** Try again: is each one a button; then what of it isn't DESIGN.md's white button (letters 11.5 / 600, inside 5 x 12, white with a line, one line high). Its corner and a cut are the shared measure's. */
  const tries = () => q("*", R()).filter(e => own(e) === "Try again").map(e => e.closest("button, [role=button]"));
  const retry = () => { const l = tries(); if (!l.length) return ["Try again isn't there"]; return l.flatMap(b => { if (!b) return ["Try again is no button"]; const c = getComputedStyle(b), z = parseFloat, out = [], off = (a, n) => Math.abs(z(a) - n) > 0.5, h = box(b).height, sides = ["Top", "Right", "Bottom", "Left"];
    if (off(c.fontSize, 11.5) || c.fontWeight !== "600" || !/^["']?Inter\b/.test(c.fontFamily)) out.push("Try again's letters are " + c.fontSize + " / " + c.fontWeight + " " + c.fontFamily.slice(0, 20) + " instead of 11.5px / 600 Inter");
    if (sides.some((s, i) => off(c["padding" + s], i % 2 ? 12 : 5))) out.push("Try again inside " + c.padding + " instead of 5px 12px");
    if (sides.some(s => off(c["border" + s + "Width"], 1) || c["border" + s + "Style"] !== "solid" || !["rgb(228, 232, 239)", "rgb(225, 230, 238)"].includes(c["border" + s + "Color"]))) out.push("Try again's line is " + c.borderWidth + " " + c.borderStyle + " " + c.borderColor + " instead of 1px solid #e4e8ef or #e1e6ee");
    if (!["rgb(26, 31, 54)", "rgb(27, 58, 92)", "rgb(107, 116, 134)"].includes(c.color)) out.push("Try again's words are in " + c.color + " instead of the text's colours");
    if (h < 23 || h > 31) out.push("Try again is " + Math.round(h * 10) / 10 + " px high instead of one line inside 5 px (23 to 31)"); return out; }); };
  return { q, R, tries, retry, layoutSide, tabs, settings, labels, again, unseen, bring, mark, folds, press, phone, hide, show, covers };
})()`;

const put = (html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${N(html)}; const e = d.firstElementChild; e.id = "t247-put"; document.querySelector(${N(ROOT)}).append(e); }`;
/** A fault in the style of a thing that stands there, inline and important; taken back whole. `__t247` itself is the reader of the helper. */
const restyle = (what: string, css: string): [string, string] => [`{ window.__t247Old = [${what}].flat().filter(Boolean).map(e => [e, e.getAttribute("style")]); for (const [e] of window.__t247Old) e.style.cssText += ";transition:none!important;" + ${N(css)}; }`, `for (const [e, s] of window.__t247Old || []) s === null ? e.removeAttribute("style") : e.setAttribute("style", s)`];
interface Seen { wrong: string[]; blind: string[]; undo: string[] }
const tell = (row: string, s: Seen) => { const all = [...s.wrong, ...s.blind.map(b => "BLIND: " + b), ...s.undo.map(u => "UNDO: " + u)]; process.stdout.write(`${row}: ${all.length ? "WRONG\n  " + all.join("\n  ") : "RIGHT"}\n`); expect(all.length, row + "\n" + all.join("\n")).toBe(0); };
const step = async (s: Seen, what: string, go: () => Promise<unknown>) => { try { await go(); } catch (e) { s.wrong.push(what + ": " + (e as Error).message.slice(0, 500)); } };
/** How the rows, the settings and the phone stand; only read, nothing is pressed or scrolled. */
interface Stand { rows: Row[]; left: number; width: number; put: boolean; name: boolean }
const stand = async (): Promise<Stand> => { const { page } = w!, at = panel(w!), read = await at.count() ? await readIn(at, ["From the offer", "Layout"]) : [];
  return { rows: read, ...await js<Omit<Stand, "rows">>(page, `(() => { const b = document.querySelector(${N(ROOT)})?.getBoundingClientRect(); return { left: b ? b.left : 0, width: b ? b.width : 0, put: !!document.getElementById("t247-put"), name: !!document.querySelector("#lg-studio-canvas-frame")?.contentDocument?.getElementById("t247-name") }; })()`) }; };
/** What differs between two of them; places within 1 px, up and down not at all (the panel may be scrolled). */
const differs = (a: Stand, b: Stand): string => { const out: string[] = [], one = (at: string, x: any, y: any) => { for (const k of Object.keys(x)) if (k !== "rows" && k !== "top" && k !== "bottom" && (typeof x[k] === "number" && k !== "lines" ? Math.abs(x[k] - y[k]) > 1 : N(x[k]) !== N(y[k]))) out.push(`${at}${k} ${N(y[k])} instead of ${N(x[k])}`); };
  if (a.rows.length !== b.rows.length) out.push(`${b.rows.length} rows instead of ${a.rows.length}`); else a.rows.forEach((x, i) => one(`${x.name}: `, x, b.rows[i])); one("", a, b); return out.join("; ").slice(0, 400); };
/** Takes a fault back and looks whether all stands as before it; a slow change of colour gets 2.5 seconds. */
const undone = async (s: Seen, what: string, back: string, before: Stand) => { try { await js(w!.page, back); let left = ""; for (const end = Date.now() + 2500; ;) { await settle(w!.page); left = differs(before, await stand()); if (!left || Date.now() > end) break; await w!.page.waitForTimeout(150); } if (left) s.undo.push(`${what}: ${left}`); }
  catch (e) { s.undo.push(`${what}: ${(e as Error).message.slice(0, 300)}`); } };
/** A check of this file: what it says of the page, then its break, which must bring a message that wasn't there before, and one of the property it breaks (must). */
async function own(s: Seen, rule: string, at: string, ask: () => Promise<string[]>, what: string, plant: string, back: string, must = /./) {
  const { page } = w!, old = await ask(); s.wrong.push(...old.map(x => `${rule} | ${x}`)); const before = await stand(); let red: string | undefined;
  for (let i = 0; i < 2 && !red; i++) { try { await js(page, plant); await settle(page); red = (await ask()).find(x => !old.includes(x) && must.test(x)); } finally { await undone(s, `${at}: ${what}`, back, before); } }
  if (red) noteBreak(rule, `${at}: ${what}`, red); else s.blind.push(`${rule}: ${what}`);
}
/** The names DRAWN in the phone: one is drawn when the picture of the phone changes without it. An element that is only there, unseen, is none. */
async function drawnNames(): Promise<string[]> {
  const { page } = w!, { names } = await js<any>(page, "T247d.phone()"), shot = () => page.locator("#lg-studio-canvas-frame").screenshot({ animations: "disabled" }), out: string[] = [], unseen: string[] = []; if (!names.length) return out;
  let still = await shot(), same = false; for (let i = 0; i < 5 && !same; i++) { const next = await shot(); same = next.equals(still); still = next; } if (!same) throw new Error("the phone doesn't stand still, so what is drawn can't be told");
  for (const n of names) { const gone = await js<boolean>(page, `T247d.hide(${N(n.tag)}, ${N(n.painted)})`), without = await shot(); await js(page, "T247d.show()"); if (!gone) throw new Error(`the name ${n.text} can't be taken out of the picture`); (without.equals(still) ? unseen : out).push(n.text); }
  process.stdout.write(`T247 names in the phone, drawn: ${N(out)}; there but not drawn: ${N(unseen)}\n`); return out;
}
async function shared(s: Seen, at: string, region: Region, only?: string) {
  const { page } = w!; await js(page, "T247d.mark()");
  // Right by the rulings: the long name in Offer from ends in "…" and stands whole in its title.
  const long = await js<boolean>(page, `(() => { const e = T247d.q("#l9-source")[0]; return !!e && getComputedStyle(e).textOverflow === "ellipsis" && e.title.includes(${N(LONG_NAME)}); })()`);
  // Try again is a button (DESIGN.md, Buttons); the shared measure takes it for a list box by the colour of its line. retry() holds it to the button's letters and inside.
  const button = /lost/.test(at) && await js<boolean>(page, "(l => l.length > 0 && l.every(Boolean))(T247d.tries())");
  for (const f of await judge(page, region)) if (button && f.rule === "Look" && /^box (in|at|inside) .*: Try again$/.test(f.says)) continue; else if (long && /^cut off in its box: Offer · The Move/.test(f.says)) continue; else if (!OLD.some(o => o.test(f.says))) s.wrong.push(`${f.rule} | ${f.says}`);
  const breaks: [string, string, string][] = [["Words", "a label of seven words", put("<label class='form-label'>Choose here what the visitor gets first</label>")], ["Controls", "a slider of the browser", put("<input type='range'>")],
    ["Look", "a button in orange", put("<button type='button' style='background:#ff8800!important;color:#fff;border-radius:7px;transition:none!important'>Go</button>")], ["Phone and computer", "a sheet over the words", put("<div style='position:fixed!important;inset:0;z-index:2147483647;background:#fff'>Sheet</div>")],
    ...(region.fits ? [["Minimal", "a block 2,000 px high", put("<div style='width:20px;height:2000px!important;flex:none'>x</div>")] as [string, string, string]] : [])];
  for (const [rule, what, plant] of breaks) { if (only && rule !== only) continue; const before = await stand(); let ok = false; for (let i = 0; i < 2 && !ok; i++) try { ok = await breakIt(page, region, rule, `${at}: ${what}`, plant, GONE); } finally { await undone(s, `${at}: ${what}`, GONE, before); } if (!ok) s.blind.push(`${rule}: ${what}`); }
}
const doubles = (l: { label: string; fold: string; stores: string; tab: string }[]) => { const n = new Map<string, number>(); for (const x of l) for (const k of new Set([`${x.label} | ${x.tab} | ${x.fold}`, ...(x.stores ? [`${x.label} | stores ${x.stores}`] : [])])) n.set(k, (n.get(k) ?? 0) + 1); return [...n].filter(([, c]) => c > 1).map(([k, c]) => `${k}: ${c} times`); };
const openAll = async () => { for (let i = 0; i < 20 && await js<boolean>(w!.page, "T247d.press()"); i++) { await w!.page.waitForTimeout(250); await settle(w!.page); } };
/** The rows as the page wants them; the lost row also in its own colours, its button white and at the right. */
const wrongRows = (read: Row[], wanted: string[]) => [...faults(read, wanted), ...(wanted === LOST ? read.flatMap(r => [...(r.nameColour === AMBER ? [] : [`${r.name}: its words in ${r.nameColour} instead of ${AMBER}`]),
  ...(r.button === WHITE ? [] : [`${r.name}: no white button Try again, but ${r.button || "none"}`]), ...(r.edge - r.right > 16 ? [`${r.name}: Try again ends ${Math.round(r.edge - r.right)} px before the right edge`] : [])]) : [])];
const NAMES = "(window.__t247Rows || []).map(r => r.name)", VALUES = "(window.__t247Rows || []).map(r => r.value || r.name)";
const TRY = `${VALUES}.map(e => e.closest("button, [role=button]"))`;
/** Values 12 px wide, and no title on them or around them: a value that says itself in its title is cut rightly. */
const CUT = ((): [string, string] => { const [plant, back] = restyle(`${VALUES}.map(e => e.closest("button") || e)`, "display:block!important;box-sizing:border-box!important;padding:0!important;min-width:0!important;width:12px!important;max-width:12px!important;overflow:hidden!important;white-space:nowrap!important");
  return [`{ window.__t247Titles = []; for (const v of ${VALUES}) for (let e = v, up = 0; e && up < 7; e = e.parentElement, up++) if (e.title) { window.__t247Titles.push([e, e.title]); e.removeAttribute("title"); } } ${plant}`, `for (const [e, t] of window.__t247Titles || []) e.title = t; ${back}`]; })();
/** Look on the rows with its breaks. Rows that aren't there can't be broken: that is said, and the test is red for the rows. */
async function lookRows(s: Seen, at: string, wanted: string[], breaks: [string, [string, string], RegExp][]) {
  await openFolds(w!); let read: Row[] = await rowsWhen(w!, wanted, 8000); const look = async () => [...wrongRows(read, wanted), ...(wanted === LOST ? await js<string[]>(w!.page, "T247d.retry()") : [])], old = await look(); process.stdout.write(`T247 rows ${at}: ${N(read.map(r => r.words)).slice(0, 600)}\n`);
  if (old.some(x => x.startsWith("rows: "))) { s.wrong.push(...old.map(x => "Look | " + x)); process.stdout.write(`T247 ${at}: other rows here, their breaks can't be shown\n`); return; }
  for (const [i, [what, [plant, back], must]] of breaks.entries()) await own(i ? { ...s, wrong: [] } : s, "Look", at, async () => { read = await rows(w!); return look(); }, what, plant, back, must);
}
/** The picture, before a fault is planted on the rows: they stand in the window whole and with nothing over them. */
const shoot = async (s: Seen, at: string, screen: string, wanted: string[], end: boolean) => { const { page } = w!, bring = `T247d.bring(${end})`;
  await step(s, "rows in the picture", async () => { await openFolds(w!); await rowsWhen(w!, wanted, 8000); await page.mouse.move(2, 2);
    if (end) process.stdout.write(`T247 ${at}: at the very end of the panel the rows ${await js<boolean>(page, bring) ? "stand" : "don't stand whole"} in the window\n`); else await js(page, bring); await settle(page);
    s.wrong.push(...(await js<string[]>(page, "T247d.unseen()")).map(x => "Phone and computer | " + x)); });
  await step(s, "picture", () => picture(page, screen)); };
/** The breaks of that check, after the picture. */
const inPicture = async (s: Seen, at: string, end: boolean) => { const { page, width } = w!, ask = () => js<string[]>(page, "T247d.unseen()"), bring = `T247d.bring(${end})`; await rows(w!).catch(() => []); await page.mouse.move(2, 2); await js(page, bring); await settle(page);
  if ((await ask()).includes("no row is in the picture")) return; // said by shoot
  await own({ ...s, wrong: [] }, "Phone and computer", at, ask, "the rows pushed out of the window", ...restyle(`${NAMES}.concat(${VALUES})`, "position:relative!important;left:3000px!important"), /in the picture/);
  if (width === 390) await own({ ...s, wrong: [] }, "Phone and computer", at, ask, "the window back at the list, the rows out of the picture", `for (let e = T247d.R(); e; e = e.parentElement) e.scrollTop = 0`, bring, /in the picture/); await js(page, bring); await settle(page); };
const openNamed = async (s: Seen, wanted: string[]) => { const there = await js<string[]>(w!.page, "T247d.folds().map(f => f.name)"), names = wanted.flatMap(n => n === "Warnings" && !there.some(x => x.startsWith(n)) ? WARNINGS : [n]);
  for (const n of names) { await js(w!.page, `T247d.press(${N(n)})`); await w!.page.waitForTimeout(250); } await openFolds(w!); const f = await js<{ name: string; open: boolean }[]>(w!.page, "T247d.folds().map(({ name, open }) => ({ name, open }))");
  process.stdout.write(`T247 folds: ${N(f.map(x => x.name + (x.open ? " open" : "")))}\n`); for (const n of names) if (!f.some(x => x.open && x.name.replace(/\s*\(?\d+\)?$/, "") === n)) s.wrong.push(`not open: the fold ${n}`); };

const SCREENS: { screen: string; section: Name; lost?: boolean }[] = [{ screen: "checkout-offer-rows", section: "BUY" }, { screen: "checkout-offer-long", section: "LONGBUY" }, { screen: "checkout-offer-auction", section: "MAIN" }, { screen: "checkout-offer-bare", section: "BARE" }, { screen: "checkout-offer-lost", section: "BUY", lost: true }];
const REGION: Region = { root: ROOT, content: "[data-t247-own], [data-insp-drawing]", panelSpacing: true };
const start = async (width: number, section: Name, lost?: boolean) => { w = await startPay(width); await w.page.addInitScript(EYES2);
  // The editor's own font: the shop's window turns every address outside the admin away.
  const env = w.shop.env as any; await w.page.route(url => url.pathname.startsWith("/lg/runtime/"), async route => { const { ctx, promises } = ctxCapture(), res = await leadgenPublicRouter.request(route.request().url(), { headers: route.request().headers() }, { ...env, EDGE_INNER: "1" }, ctx), body = Buffer.from(await res.arrayBuffer()); await Promise.all(promises); await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {}); });
  if (lost) fail(w, SECTIONS[section].from[0] as "CLUB" | "LONG", "500"); await openSection(w, section); };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const { screen, section, lost } of SCREENS) it(`T247 design ${screen} ${width}`, T, async () => {
    const s: Seen = { wrong: [], blind: [], undo: [] }, at = `${screen} ${width}`, wanted = lost ? LOST : SECTIONS[section].rows;
    await step(s, "open", async () => {
      await start(width, section, lost); const { page } = w!; await pickCheckout(w!); await toTop(page.locator(ROOT).first()); await page.mouse.move(2, 2); await settle(page);
      if (screen === "checkout-offer-rows") await step(s, "picture save-bar", () => picture(page, "save-bar"));
      // Minimal: as it opens, before a fold is pressed.
      const tall = put("<div style='width:20px;height:2000px!important;flex:none'>x</div>");
      await step(s, "Minimal", () => own(s, "Minimal", at, async () => width === 390 ? js<string[]>(page, `(() => { const h = Math.round(T247d.R().scrollHeight); return h > 844 ? ["the settings are " + h + " px high"] : []; })()`)
        : (await judge(page, { ...REGION, fits: true })).filter(f => f.rule === "Minimal").map(f => f.says), "a block 2,000 px high", tall, GONE));
      await step(s, "Layout", () => own(s, "Layout", at, () => js<string[]>(page, "T247d.layoutSide()"), "the settings on the left", ...restyle("T247d.R()", "position:fixed!important;left:0!important;top:0!important;right:auto!important")));
      await step(s, "folds", () => openNamed(s, ["After", "Payment methods"]));
      await shoot(s, at, screen, wanted, false);
      const wide: [string, [string, string], RegExp] = ["the names of the rows in 13 px", restyle(NAMES, "font-size:13px!important"), /letters of the name/];
      await step(s, "rows", () => lookRows(s, at, wanted, [wide, ...(wanted.length > 1 ? [["a red line between the rows", restyle("(window.__t247Rows || []).flatMap(r => r.rules)", "border-color:#c0392b!important;box-shadow:0 1px 0 0 #c0392b!important"), /line below/] as typeof wide] : []),
        ...(lost ? [["the words in red", restyle(NAMES, "color:#c0392b!important"), /its words in/] as typeof wide, ["Try again filled navy", restyle(TRY, "background:#1b3a5c!important"), /no white button/] as typeof wide,
          ["Try again in the letters of a box", restyle(TRY, "font-weight:400!important"), /Try again's letters/] as typeof wide, ["Try again with the inside of a box", restyle(TRY, "padding:6px 8px!important"), /Try again inside/] as typeof wide,
          ["Try again with a red line", restyle(TRY, "border-color:#c0392b!important"), /Try again's line/] as typeof wide, ["Try again in the blue of a jump", restyle(TRY, "color:#2a5d93!important"), /Try again's words/] as typeof wide, ["Try again 60 px high", restyle(TRY, "height:60px!important;max-height:none!important"), /Try again is .* high/] as typeof wide] : [])]));
      await step(s, "rows in the picture", () => inPicture(s, at, false));
      await step(s, "shared", () => shared(s, at, REGION));
      // Side panel and One place: every tab, all its folds open.
      await step(s, "One place", async () => { const every: { label: string; fold: string; stores: string; tab: string }[] = [], read = async (t: string) => (await js<any[]>(page, "T247d.labels()")).map(x => ({ ...x, tab: t }));
        const have = await js<string[]>(page, `T247d.q("[data-insp-tab-btn]", T247d.R()).map(e => e.innerText.trim())`), want = ["Content", "Style", "Animation", "Show when"].filter(t => t === "Content" || have.includes(t));
        for (const t of have.filter(t => t !== "Content")) { await w!.op.tab(t); await settle(page); if (!await js<number>(page, "T247d.settings()")) s.wrong.push(`Side panel | the tab ${t} holds no setting`); await openAll(); every.push(...await read(t)); }
        await w!.op.tab("Content"); await openAll(); const here = await read("Content"); process.stdout.write(`T247 labels ${at}: ${N([...every, ...here].map(x => [x.tab, x.fold, x.label].join("/"))).slice(0, 3000)}\n`);
        await own(s, "One place", at, async () => doubles([...every, ...await read("Content")]), "a setting twice", "T247d.again()", GONE, /: \d+ times$/);
        await own(s, "Side panel", at, () => js<string[]>(page, `T247d.tabs(${N(want)})`), "one tab higher than the others", ...restyle(`T247d.q("[data-insp-tab-btn]", T247d.R()).pop()`, "height:60px!important;max-height:none!important;align-self:flex-start!important"), /one row of one height/); });
      await step(s, "Canvas", async () => {
        const read = () => js<any>(page, "T247d.phone()"), over = `{ const f = document.querySelector("#lg-studio-canvas-frame"), d = f.contentDocument, x = T247d.phone().words[0], n = d.createElement("div"); n.id = "t247-name"; n.textContent = "Part name"; n.style.cssText = "position:fixed!important;z-index:2147483647;background:#1b3a5c;color:#fff;font:11px Inter;left:" + x.left + "px;top:" + x.top + "px"; d.body.append(n); }`, off = `document.querySelector("#lg-studio-canvas-frame").contentDocument.getElementById("t247-name")?.remove()`;
        await toTop(page.locator(ROOT).first()); const picked = await read(); process.stdout.write(`T247 names in the phone ${at}, picked: ${N(picked.names.map((x: any) => x.text))}; words ${N(picked.words.map((x: any) => x.text)).slice(0, 300)}\n`);
        if (!picked.words.some((x: any) => x.text.startsWith("Pick a plan"))) s.wrong.push("Canvas | Pick a plan. isn't seen in the phone");
        await own(s, "Canvas", at, () => js<string[]>(page, "T247d.covers()"), "a name over the page's words", over, off);
        await openSection(w!, section); await page.mouse.move(2, 2); await settle(page); await page.waitForTimeout(800); /* nothing is touched: the editor picks the first part by itself, the one name allowed is that of the part in the head of the settings */
        const untouched = async () => { const head = await js<string>(page, `(T247d.q("*", T247d.R()).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim()).find(t => /[a-z]{2}/i.test(t)) || "")`), part = head.split("·")[0]!.trim(), drawn = await drawnNames();
          process.stdout.write(`T247 untouched ${at}: the head of the settings ${N(head)}, names drawn ${N(drawn)}\n`); if (!part) return ["the settings have no head"]; return drawn.filter(x => part === "Section" || x.toLowerCase() !== part.toLowerCase()).map(x => `untouched, the settings are those of ${part}, yet the name ${x} shows`); };
        await own(s, "Canvas", at, untouched, "a name of no picked part", over, off, /Part name/);
        const whole = page.locator("[data-outline-current-section]").first(); for (let i = 0; i < 20 && !await whole.isVisible(); i++) { await page.locator('[data-rail-tab="layers"]').click(); await page.waitForTimeout(200); }
        await whole.click(); /* the section, no part */ await page.mouse.move(2, 2); await settle(page); await page.waitForTimeout(800); s.wrong.push(...(await drawnNames()).map(x => `Canvas | the section is picked, yet the name ${x} shows`)); });
    });
    tell(`T247 design ${screen} ${width}`, s);
  });

  /** Pictures alone for the design reviewer, no check and no fault: one that can't be taken says so in a line, the others go on. */
  it(`T247 pictures ${width}`, T, async () => {
    const take = async (screen: string, go: () => Promise<unknown>) => { let late: ReturnType<typeof setTimeout> | undefined; const work = (async () => { await go(); await w!.page.mouse.move(2, 2); await settle(w!.page); await picture(w!.page, screen); })();
      try { await Promise.race([work, new Promise((_, no) => { late = setTimeout(() => no(new Error("not ready in 15 seconds")), 15_000); })]); } catch (e) { work.catch(() => {}); process.stdout.write(`T247 picture ${screen} ${width} not taken: ${(e as Error).message.slice(0, 300)}\n`); } finally { clearTimeout(late); } };
    const top = () => js(w!.page, `{ const r = T247d.R(); for (let e = r; e; e = e.parentElement) e.scrollTop = 0; if (innerWidth < 900) r.scrollIntoView({ block: "start", behavior: "instant" }); }`);
    try { await start(width, "BUY"); } catch (e) { process.stdout.write(`T247 pictures ${width}: BUY doesn't open: ${(e as Error).message.slice(0, 300)}\n`); return; }
    const { page, op } = w!;
    await take("canvas-nothing-picked", async () => { await page.mouse.move(2, 2); await page.waitForTimeout(800); const head = await js<string>(page, `(T247d.R()?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 60)`);
      process.stdout.write(`T247 canvas-nothing-picked ${width}: the untouched opening, nothing was pressed; the settings begin with ${N(head)} (another name than Section there: the editor picked that part by itself)\n`);
      await js(page, `document.querySelector("#lg-studio-canvas-frame").scrollIntoView({ block: innerWidth < 900 ? "start" : "nearest", behavior: "instant" })`); });
    await take("opening", async () => { await pickCheckout(w!); await top(); });
    for (const [tab, screen] of [["Style", "tab-style"], ["Animation", "tab-animation"], ["Show when", "tab-show-when"]] as const) await take(screen, async () => {
      const have = await js<string[]>(page, `T247d.q("[data-insp-tab-btn]", T247d.R()).map(e => e.innerText.trim())`); if (!have.includes(tab)) throw new Error(`the page draws no tab ${tab}, only ${have.join(", ")}`); await op.tab(tab); await top(); });
  });

  // The ruling FULLEST: LONGBUY with every named fold open, scrolled to the end; then the same with its offer not loaded.
  for (const lost of [false, true]) { const screen = lost ? "fullest-long-lost" : "fullest-long"; it(`T247 design ${screen} ${width}`, T, async () => {
    const s: Seen = { wrong: [], blind: [], undo: [] }, at = `${screen} ${width}`, wanted = lost ? LOST : SECTIONS.LONGBUY.rows;
    await step(s, "open", async () => {
      await start(width, "LONGBUY", lost); const { page } = w!; await pickCheckout(w!); await step(s, "folds", () => openNamed(s, ["After", "More", "Payment methods", "Warnings"]));
      await shoot(s, at, screen, wanted, true);
      await step(s, "rows", () => lookRows(s, at, wanted, [["a value cut without its title", CUT, /cut without its title/],
        ["the names on two lines", restyle(NAMES, "display:block!important;flex:none!important;width:30px!important;max-width:30px!important;white-space:normal!important"), /: lines /]]));
      await step(s, "rows in the picture", () => inPicture(s, at, true));
      await step(s, "shared", () => shared(s, at, REGION, "Phone and computer"));
    });
    tell(`T247 design ${screen} ${width}`, s);
  }); }
});
