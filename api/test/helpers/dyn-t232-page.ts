// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T232: the world of the batch, THE PLACES (one table, a later order adds a line) and what a fold looks like as it is drawn.
import { enter, go, js, startWorld as t127World, until, type World } from "./dyn-t127-page";
import { settle, toTop } from "./dyn-t232-pieces";
import { chooseRow, exact, idlePaint, panel, visible } from "./dyn-t232-readers";
import { editSection } from "./t39-stage";
export { js, until, type World };
const N = JSON.stringify;

export interface Place { name: string; root: string; screen: string; /** opens the place anew, no fold pressed */ open: (w: World) => Promise<unknown>; /** "A > B": B stands in A. "More of X": the More of the answer X. */ folds: string[]; /** its last closed fold may end here */ last: number; tabs?: string[] }
const SIDE = panel, FRAME = "[data-t127=place]";
const side = (pick: (w: World) => Promise<unknown>, tab: string, popup = false) => async (w: World) => {
  w.kit.database.prepare("UPDATE leadgen_sections SET display_mode = ? WHERE public_id = ?").run(popup ? "popup" : "screen", w.pieces);
  await w.page.goto(editSection(w.pieces, w.quote), { waitUntil: "domcontentloaded" }); await visible(w.page, "[data-outline-current-section]").first().waitFor({ timeout: 15_000 }); await settle(w.page); await w.page.waitForTimeout(600);
  await pick(w); const btn = visible(w.page.locator(panel), "[data-insp-tab-btn]").filter({ hasText: exact(tab) }).first(); await btn.click({ timeout: 5000 });
  if (!await until(w.page, async () => await btn.getAttribute("aria-selected") === "true", Boolean, 4000)) throw new Error("the tab " + tab + " doesn't open"); await w.page.waitForTimeout(300);
};
const section = async (w: World) => { await visible(w.page, "[data-outline-current-section]").first().click(); await visible(w.page.locator(panel), "[data-insp-entry=section-settings]").first().waitFor({ timeout: 8000 }); };
const PART = ["Content", "Style", "Animation", "Show when"], SECTION = ["Content", "Timing", "Show when"];
export const THE_PLACES: Place[] = [
  { name: "Section, Content, as a pop-up", root: SIDE, screen: "section-popup", open: side(section, "Content", true), folds: ["Screen look", "Colours", "Colours > All 14 colours", "Advanced"], last: 906, tabs: SECTION },
  { name: "Section, Timing", root: SIDE, screen: "section-timing", open: side(section, "Timing"), folds: ["Parts"], last: 900, tabs: SECTION },
  { name: "Card, Style", root: SIDE, screen: "card-style", open: side(w => chooseRow(w.page, "p_card", "part-card"), "Style"), folds: ["Size", "Colour", "Corners", "Border", "Shadow", "Spacing", "Spacing > Gap after", "Spacing > Gap after > Other parts", "Position", "More"], last: 900, tabs: PART },
  { name: "Choice, Content", root: SIDE, screen: "choice-content", open: side(w => chooseRow(w.page, "p_choice", "part-choice"), "Content"), folds: ["Answer units", "Answer message", "More", "After", "Advanced", "More of Red one", "More of Green one"], last: 900, tabs: PART },
  { name: "Page frame, Background", root: FRAME, screen: "frame-background", open: async w => { await enter(w); await go(w, "Layout Background"); await w.page.waitForTimeout(300); }, folds: ["Size and place"], last: 900 },
];

/** Cedar with a third section Pieces; for the side panel its funnel is a draft. The Page frame has Cedar untouched, as in T127. */
export async function startWorld(width: number, place: Place): Promise<World> {
  const w = await t127World(width) as any, { kit } = w, db = kit.database; w.sends = [];
  w.page.on("request", (r: any) => { if (r.method() !== "GET" && /\/api\//.test(r.url()) && !/preview|\/plan\b|check-save|double-count|compare|validate-payload|variables\/example/.test(r.url())) w.sends.push(r.method() + " " + new URL(r.url()).pathname); });
  if (place.root === SIDE) {
    const make = (role: string) => kit.send("POST", "/sections", { section_name: "Pieces", headline_text: "Pieces", activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components: [
      { type: "QuestionHeadline", question_id: "p_title", bind: "section_headline" },
      { type: "CardPanel", question_id: "p_card", props: { background: "wash", radius: "md", shadow: "sm", dyn: { card_border: "accent", card_colour: { colour: "accent" } } }, children: [{ type: "TextBlock", question_id: "p_heading", props: { role, text: "Overview" } }] },
      { type: "ButtonAnswerGroup", question_id: "p_choice", question_key: "which", internal_field: "which", answer_type: "enum", required: true, props: { label: "Which one", auto_advance: false }, choices: [{ label: "Red one", value: "red", analytics_id: "red" }, { label: "Green one", value: "green", analytics_id: "green" }] },
      { type: "ContinueButton", question_id: "p_go", props: { label: "Continue" } }] } });
    let made: any, no = ""; for (const role of ["heading", "body"]) try { made = await make(role); if (made?.public_id) { process.stdout.write("T232 Pieces taken with the role " + role + "\n"); break; } no += N(made).slice(0, 300); } catch (e) { no += (e as Error).message.slice(0, 300); }
    if (!made?.public_id) throw new Error("the server doesn't take Pieces: " + no); w.pieces = String(made.public_id);
    const details = db.prepare("SELECT id FROM leadgen_sections WHERE section_name = 'Details'").get().id;
    await kit.send("PUT", "/variants/" + w.variant, { pages: [{ slots: [{ kind: "fixed", section_id: details }] }, { slots: [{ kind: "fixed", section_id: made.id }] }] });
    db.prepare("UPDATE leadgen_quotes SET status = 'draft' WHERE public_id = ?").run(w.quote); db.prepare("UPDATE leadgen_site_quotes SET enabled = 0").run();
  }
  await w.page.addInitScript(EYES); return w;
}
export async function openPlace(w: World, place: Place) { await place.open(w); await w.page.mouse.move(2, 2); await settle(w.page); await js(w.page, `T232.root(${N(place.root)}).setAttribute("data-t232-root", "")`); await toTop(w.page.locator("[data-t232-root]").first()); }

const EYES = String.raw`window.T232 = (() => {
  const clean = t => (t || "").replace(/\s+/g, " ").trim(), GLYPH = /[▸▾►▼▶▹▿⌄›˅>]/, seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1; };
  const root = s => [...document.querySelectorAll(s)].find(seen), says = e => clean([e.innerText, e.getAttribute("aria-label"), e.title].join(" ")), name = e => clean(clean(e.innerText).replace(/[▸▾►▼▶▹▿⌄˅]/g, ""));
  const heads = s => [...root(s).querySelectorAll("summary, [aria-expanded]")].filter(e => seen(e) && !e.matches("input, select") && !e.closest("[role=menu], dialog") && !/menu|listbox|dialog/.test(e.getAttribute("aria-haspopup") || "") && /[a-z]/i.test(name(e)));
  const isOpen = e => e.tagName === "SUMMARY" ? e.parentElement.open : e.getAttribute("aria-expanded") === "true";
  /** The answer a More belongs to: the nearest thing round it that holds an arrow up and no other More; "" = the panel's More. */
  const answer = (e, s) => { const label = e.closest("[data-choice-row]")?.querySelector("[data-choice-field=label]"); if (label && seen(label) && label.value) return label.value; const alone = p => heads(s).filter(h => p.contains(h) && name(h) === "More").length === 1; const own = e.tagName === "SUMMARY" ? e.parentElement : e, out = x => !own.contains(x); let row = null;
    for (let p = e.parentElement; p && p !== root(s) && alone(p); p = p.parentElement) { row ||= [...p.querySelectorAll("button")].some(b => out(b) && seen(b) && /↑|\bup\b/i.test(says(b))) ? p : null; if (!row) continue; const i = [...p.querySelectorAll("input:not([type=checkbox], [type=radio])")].find(i => out(i) && seen(i) && i.value); if (i) return i.value; const t = p.innerText.match(/(Red|Green) one/); if (t) return t[0]; } return row ? "?" : ""; };
  const list = s => heads(s).map(e => { const a = name(e) === "More" ? answer(e, s) : ""; return (a ? "More of " + a : name(e)) + (isOpen(e) ? " open" : ""); });
  const find = (s, key) => { key = key.split(" > ").pop(); const l = list(s).map(x => x.replace(/ open$/, "")), h = heads(s), at = l.map((x, i) => x === key ? i : -1).filter(i => i >= 0); for (const e of document.querySelectorAll("[data-t232-head]")) e.removeAttribute("data-t232-head"); if (at.length === 1) h[at[0]].setAttribute("data-t232-head", ""); return at.length; };
  const head = () => document.querySelector("[data-t232-head]"), box = e => { const b = e.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
  const body = e => e.tagName === "SUMMARY" ? [...e.parentElement.children].filter(c => c !== e) : [document.getElementById(e.getAttribute("aria-controls")) || e.nextElementSibling].filter(Boolean);
  /** What stands in a fold: each control by its place's name; by its own words where that place holds the fold itself. No control: the words that stand there. Closed: nothing. */
  const holds = () => { const CTRL = "input:not([type=hidden]), select, textarea, button, summary, a[href], [role=switch], [role=radio], [role=slider], [contenteditable=true]", drawnAt = e => e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0, h = head();
    const own = e => e.getAttribute("aria-label") || (e.labels && e.labels[0] || e).innerText || e.placeholder || e.tagName, named = e => { const g = e.closest("[data-insp-control]"); return clean(g && !g.contains(h) ? g.getAttribute("data-insp-control") : own(e)).slice(0, 60); };
    const all = see => body(h).flatMap(b => [b, ...b.querySelectorAll(CTRL)].filter(e => e.matches(CTRL) && see(e))).map(named).filter((x, i, l) => l.indexOf(x) === i), first = all(seen); if (first.length) return first; const second = all(drawnAt); if (second.length) return second;
    return body(h).filter(drawnAt).map(b => clean(b.innerText)).filter(Boolean).map(t => "words: " + t.slice(0, 120)); };
  const look = () => { const e = head(), signs = []; let words = null; const walk = document.createTreeWalker(e, 4);
    for (let n; n = walk.nextNode();) { const t = clean(n.data), p = n.parentElement, c = getComputedStyle(p); if (!t || !seen(p)) continue; if (/[a-z]/i.test(t) && !words) { const raw = n.data, from = raw.search(/[a-z]/i), to = raw.replace(/[\s▸▾►▼▶▹▿⌄˅]+$/, "").length; for (const g of raw.slice(0, from) + raw.slice(to)) if (GLYPH.test(g)) signs.push({ glyph: g, look: c.fontSize + " " + c.color, turned: c.transform }); const r = document.createRange(); r.setStart(n, from); r.setEnd(n, to); const b = r.getBoundingClientRect(), lh = parseFloat(c.lineHeight) || b.height, mid = (b.top + b.bottom) / 2; words = { left: b.left, right: b.right, top: mid - lh / 2, bottom: mid + lh / 2, mid, font: [c.fontFamily.split(",")[0].replace(/["']/g, ""), c.fontSize, c.fontWeight, c.color].join(" ") }; } else if (GLYPH.test(t)) signs.push({ glyph: t, look: c.fontSize + " " + c.color, turned: c.transform }); }
    for (const x of [e, ...e.querySelectorAll("*")]) for (const w of ["::before", "::after"]) { const c = getComputedStyle(x, w), t = c.content.replace(/["']/g, ""); if (c.display !== "none" && t !== "none" && t !== "normal" && t !== "") signs.push({ glyph: t, look: c.fontSize + " " + c.color, turned: c.transform }); }
    return { open: isOpen(e), words, signs, head: box(e), fold: box(e.tagName === "SUMMARY" ? e.parentElement : e), wide: innerWidth, high: innerHeight }; };
  /** What the picture shows: the nearest straight line over the name (over an answer's More one as short as the word counts too), and the ink in the band of the name. */
  const drawn = async (png, o) => { const im = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: "image/png" })), c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, im.width, im.height).data, W = im.width, k = im.width / o.width, at = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; }, far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const mid = Math.round((o.mid - o.y) * k), n = new Map(); for (let y = mid - 6; y < mid + 6; y++) for (let x = 0; x < W; x++) { const s = at(x, y).join(); n.set(s, (n.get(s) || 0) + 1); } const ground = [...n].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number), M = Math.round(o.answer ? (o.mean - o.x) * k : W / 2), least = o.answer ? (o.right - o.left) * k * 0.8 : W * 0.3;
    let line = null; for (let y = Math.round((o.top - o.y) * k); y >= 0 && !line; y--) { const m = at(M, y); if (far(m, ground) < 6) continue; let a = M, b = M; while (a > 0 && far(at(a - 1, y), m) < 4) a--; while (b < W - 1 && far(at(b + 1, y), m) < 4) b++; if (b - a < least) continue; let t = 1; while (y - t >= 0 && far(at(M, y - t), m) < 4) t++; line = { top: o.y + (y - t + 1) / k, bottom: o.y + (y + 1) / k, left: o.x + a / k, right: o.x + (b + 1) / k, colour: m.join(", ") }; }
    const ink = []; for (let x = 0; x < W; x++) for (let y = mid - 6; y <= mid + 6; y++) if (far(at(x, y), ground) > 60) { ink.push(o.x + x / k); break; }
    const after = ink.filter(x => x > o.right + 1); return { ground: ground.join(", "), line, first: ink[0] ?? null, sign: after.length ? [after[0], after[after.length - 1] + 1] : null }; };
  /** Planted faults: each inline and important, moving nothing over time, on the element that decides; undo() takes it away. Returns what it was put on, "" = nothing found to put it on. */
  let undoes = []; const put = (e, k, v) => { const was = e.getAttribute("style"); undoes.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was)); e.style.setProperty("transition", "none", "important"); e.style.setProperty(k, v, "important"); return e.tagName + "." + String(e.className).slice(0, 40) + " " + k + ":" + v; };
  const nameNode = e => { const t = document.createTreeWalker(e, 4); for (let n; n = t.nextNode();) if (/[a-z]/i.test(n.data) && seen(n.parentElement)) return n; }, foldOf = e => e.tagName === "SUMMARY" ? e.parentElement : e;
  const css = t => { const s = document.createElement("style"); s.textContent = t; document.head.append(s); undoes.push(() => s.remove()); };
  const plants = {
    "the line gone": () => { const e = head(), y = nameNode(e).parentElement.getBoundingClientRect().top, out = [], near = v => v <= y + 3 && v >= y - 16; for (let p = e; p && p !== document.body; p = p.parentElement) { for (const x of [p, p.previousElementSibling].filter(Boolean)) { const c = getComputedStyle(x), b = x.getBoundingClientRect(); if (x === p && parseFloat(c.borderTopWidth) && near(b.top)) out.push(put(x, "border-top-color", "transparent")); if (x !== p && parseFloat(c.borderBottomWidth) && near(b.bottom)) out.push(put(x, "border-bottom-color", "transparent")); if (x === p && c.boxShadow !== "none" && near(b.top)) out.push(put(x, "box-shadow", "none")); } } return out.join(" + "); },
    "the sign of an open fold on a closed one": () => { const e = head(), t = document.createTreeWalker(e, 4); for (let n; n = t.nextNode();) { const m = n.data.match(/[▸▾►▼▶▹▿⌄˅]/); if (m) { const was = n.data; undoes.push(() => { n.data = was; }); n.data = was.replace(m[0], "▾"); return put(n.parentElement, "transform", "none"); } } for (const x of [e, ...e.querySelectorAll("*")]) for (const w of ["::before", "::after"]) if (GLYPH.test(getComputedStyle(x, w).content)) { x.setAttribute("data-t232-sign", ""); undoes.push(() => x.removeAttribute("data-t232-sign")); css("[data-t232-sign][data-t232-sign][data-t232-sign]" + w + "{content:'▾'!important;transform:none!important;transition:none!important}"); return x.tagName + w; } return ""; },
    "the name 12 px": () => put(nameNode(head()).parentElement, "font-size", "12px"),
    "12 px above the name": () => put(head(), "padding-top", parseFloat(getComputedStyle(head()).paddingTop) + 4 + "px"),
    "a sign before the name": () => { const n = nameNode(head()), was = n.data; undoes.push(() => { n.data = was; }); n.data = "▸ " + was.trimStart(); return "the name's own text"; },
    "a line over an answer's More": () => put(head(), "border-top", "1px solid #E4E8EF"),
    "a line over the row of an answer's More": () => put(foldOf(head()), "border-top", "1px solid #E4E8EF"),
    "opens by click, not by Enter": () => { const e = head(), stop = v => { if (v.key === "Enter" && head() && head().contains(v.target)) { v.preventDefault(); v.stopImmediatePropagation(); } }; for (const k of ["keydown", "keypress", "keyup"]) { addEventListener(k, stop, true); undoes.push(() => removeEventListener(k, stop, true)); } return e.tagName + " keys"; },
    lower: by => { const f = foldOf(head()); return put(f, "margin-top", parseFloat(getComputedStyle(f).marginTop) + by + "px"); },
  };
  const plant = (what, by) => plants[what](by), undo = () => { const n = undoes.length; for (const u of undoes.reverse()) u(); undoes = []; return n; };
  return { root, heads, list, find, head, isOpen, body, holds, look, drawn, plant, undo };
})()`;

export interface Look { open: boolean; words: any; signs: { glyph: string; look: string; turned: string }[]; head: any; fold: any; wide: number; high: number; line: any; first: number | null; sign: number[] | null; ground: string }
export async function take(w: World, place: Place, key: string) { const n = await js<number>(w.page, `T232.find(${N(place.root)}, ${N(key)})`); if (n !== 1) throw new Error(`${key} stands there ${n} times; the folds in sight: ${N(await js(w.page, `T232.list(${N(place.root)})`))}`); return w.page.locator("[data-t232-head]"); }
/** Opens or closes a fold by a click or by Enter, and waits until it is so. */
export async function turn(w: World, place: Place, key: string, open: boolean, how: "click" | "Enter" = "click") {
  const at = await take(w, place, key), is = () => js<boolean>(w.page, "!!T232.head() && T232.isOpen(T232.head())"); if (await is() === open) return;
  if (how === "click") await at.click({ timeout: 5000 }); else { await at.focus(); await w.page.keyboard.press("Enter"); }
  if (!await until(w.page, async () => { await take(w, place, key); return await is() === open; }, Boolean, 3000)) throw new Error(`${key} doesn't ${open ? "open" : "close"} by ${how}`); await w.page.waitForTimeout(200); await idlePaint(w.page);
}
/** The fold as it is styled and as it is drawn, brought into the middle of the window. */
export async function lookAt(w: World, place: Place, key: string): Promise<Look> {
  const { page } = w; await take(w, place, key); await js(page, `(T232.head().scrollIntoView({ block: "center" }), document.activeElement?.blur(), 1)`); await page.mouse.move(2, 2); await page.waitForTimeout(150); await settle(page);
  const s = await js<any>(page, "T232.look()"); if (!s.words) throw new Error(key + " has no name that is seen"); const x = Math.max(0, Math.floor(s.fold.left) - 6), y = Math.max(0, Math.floor(s.head.top) - 14), width = Math.min(s.wide, Math.ceil(s.fold.right) + 6) - x, height = Math.min(s.high, Math.ceil(s.head.bottom) + 2) - y;
  const png = (await page.screenshot({ clip: { x, y, width, height } })).toString("base64"); return { ...s, ...await js<any>(page, `T232.drawn(${N(png)}, ${N({ x, y, width, mid: s.words.mid, top: s.words.top, left: s.words.left, right: s.words.right, mean: (s.words.left + s.words.right) / 2, answer: key.startsWith("More of ") })})`) };
}
const r1 = (x: number) => Math.round(x * 10) / 10;
export const brief = (m: Look) => N({ open: m.open, name: [r1(m.words.left), r1(m.words.right), r1(m.words.top), r1(m.words.bottom), m.words.font], signs: m.signs, drawnSign: m.sign, fold: [r1(m.fold.left), r1(m.fold.right)], head: [r1(m.head.top), r1(m.head.bottom)], line: m.line, first: m.first });
/** Row 1, for every fold of every place alike; only an answer's More has no line, no 8 px, its sign beside the word. */
export function wrongLook(key: string, m: Look): string[] {
  const out: string[] = [], no = (what: string, saw: unknown) => out.push(`${key} ${m.open ? "open" : "closed"}: ${what}; saw ${N(saw)}`), answer = key.startsWith("More of "), W = m.words, L = m.line;
  if (W.font !== "Inter 11.5px 600 rgb(26, 31, 54)") no("the name isn't Inter 11.5 px 600 #1A1F36", W.font);
  const s = m.signs[0], sign = s?.glyph === "▸" && /^matrix\((-?0|[-\d.]+e-\d+), 1,/.test(s.turned) ? "▾" : s?.glyph; if (m.signs.length !== 1 || sign !== (m.open ? "▾" : "▸")) no(`not one sign ${m.open ? "▾" : "▸"}`, m.signs); else if (s!.look !== "10px rgb(107, 118, 136)") no("the sign isn't 10 px #6B7688", s!.look);
  if (m.first === null || m.first < W.left - 1.5) no("something stands before the name", { first: m.first, name: r1(W.left) }); if (!m.sign) no("no sign is drawn behind the name", m.sign);
  if (answer) { if (m.sign && m.sign[0]! - W.right > 10) no("the sign doesn't stand beside the word", { word: r1(W.right), sign: m.sign }); if (L && L.bottom > Math.min(m.head.top, m.fold.top) - 1) no("a line stands over it", L); return out; }
  if (m.sign && (m.sign[1]! < m.fold.right - 6 || m.sign[1]! > m.fold.right + 0.6)) no("the sign isn't at the right end", { sign: m.sign, right: r1(m.fold.right) });
  if (!L || W.top - L.bottom > 14) { no("no line above it", L); return out; }
  if (L.colour !== "228, 232, 239") no("the line isn't #E4E8EF", L.colour); if (Math.abs(L.bottom - L.top - 1) > 0.1) no("the line isn't 1 px", L); if (Math.abs(L.left - m.fold.left) > 1 || Math.abs(L.right - m.fold.right) > 1) no("the line isn't as wide as the fold", { line: [L.left, L.right], fold: [r1(m.fold.left), r1(m.fold.right)] });
  const over = r1(W.top - L.bottom), under = r1(m.head.bottom - W.bottom), high = r1(m.head.bottom - L.top); if (Math.abs(over - 8) > 1 || Math.abs(under - 8) > 1) no("not 8 px above and below the name", { over, under }); if (!m.open && (high < 32.9 || high > 35.1)) no("closed it isn't 33 to 35 px high", high);
  return out;
}
export const parentOf = (key: string) => key.includes(" > ") ? key.split(" > ")[0]! : "";
