// @ts-nocheck -- the measures run inside the page, and this build has no DOM types.
// T320: the side panel in its longest state: every option on, the longest word picked, the longest text in every box, all at once.
// Nothing is cut, nothing overlaps, nothing stands alone on its own row, and the eleven design rules of the shared judge hold.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { afterAll, expect, it } from "vitest";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { judge, labels, noteBreak, twice } from "./helpers/cms-design";
import { js, row, text, WIDTHS, world, type World } from "./helpers/dyn-t304-rows";
import { openTab, settle } from "./helpers/dyn-t304-pieces";
import type { Page } from "./helpers/t39-stage";

const N = JSON.stringify, SIDE = ".studio-cell-inspector", T = { timeout: 600_000 }, say = (s: string) => process.stdout.write(s + "\n");
const LONG = "Which of these plans would you like to follow with your whole family during the long winter months, when mornings are dark and evenings are short";
const CARD = { type: "CardPanel", question_id: "p_card", props: { background: "wash", radius: "md", shadow: "sm", dyn: { card_border: "accent", card_colour: { colour: "accent" } } }, children: [{ type: "TextBlock", question_id: "p_inside", props: { role: "heading", text: "Overview" } }] };
const CHOICE = { type: "ButtonAnswerGroup", question_id: "p_choice", internal_field: "goal", props: { label: LONG.slice(0, 118) }, choices: ["beta", "alpha", "gamma"].map(value => ({ label: `${value} ${LONG.slice(0, 74)}`, value, analytics_id: "a_" + value })) };
interface Case { id: string; parts: { qid: string; tab: string; folds: boolean }[] }
const CASES: Case[] = [
  { id: "T320-longest-panel-style", parts: [{ qid: "p_card", tab: "Style", folds: false }] },
  { id: "T320-longest-panel-text", parts: [{ qid: "p_choice", tab: "Content", folds: true }]  },
  { id: "T320-longest-panel-folds", parts: [{ qid: "p_long", tab: "Style", folds: true }] },
  { id: "T320-longest-panel-button-lists", parts: [{ qid: "p_go", tab: "Style", folds: false }] },
];

/** Reads the open tab: each setting with its controls, in the order of the screen; and the three measures. */
const EYES = String.raw`window.T320 = (() => { const T = T304, seen = T.seen, own = T.own, side = T.side, box = T.box, refs = [null], ref = e => { const i = refs.indexOf(e); return i >= 0 ? i : refs.push(e) - 1; }; // references, no marks in the page: a mark between two measures makes the browser lay everything out again
  const said = e => (T.text(e) || e.getAttribute("aria-label") || e.placeholder || e.value || e.tagName.toLowerCase()).slice(0, 44);
  const white = c => { const m = c.match(/[\d.]+/g).map(Number); return m[0] > 235 && m[1] > 235 && m[2] > 235; };
  const hexBox = e => !!e.closest("[data-studio-colour], [data-look-control=colour]") || /^#/.test(e.value || e.placeholder || "");
  const settings = () => { const times = {}, kept = new Map(), box = e => { let b = kept.get(e); if (!b) kept.set(e, b = e.getBoundingClientRect()); return b; }; const shown = [...side().querySelectorAll("select, input:not([type=hidden]), textarea, button, [role=radio]")].filter(x => (seen(x) || x.matches("[data-studio-colour] select, [data-look-control=colour] select")) && !x.disabled); const all = T.names(), heads = T.heads(), stops = [...all, ...heads];
    return all.map(e => { const name = own(e), key = name + "#" + (times[name] = (times[name] ?? 0) + 1), b = box(e);
      const low = Math.min(...stops.filter(o => o !== e && !o.contains(e) && !e.contains(o)).map(o => box(o).top).filter(t => t >= b.bottom - 1), Infinity);
      const here = x => { const r = box(x), y = (r.top + r.bottom) / 2; return y > b.top - 6 && y < low; };
      const inside = shown.filter(here);
      const lists = inside.filter(x => x.matches("select")).map(x => ({ id: ref(x), now: x.selectedOptions[0]?.text.trim() ?? "", offered: [...x.options].filter(o => !o.disabled && !o.hidden).map(o => o.text.trim()) }));
      const bars = new Map(); for (const x of inside.filter(x => x.matches("button, [role=radio]") || x.matches("input[type=radio]"))) { const at = x.matches("input") ? x.closest("label") ?? x : x, p = at.parentElement; if (!bars.has(p)) bars.set(p, []); if (!bars.get(p).includes(at)) bars.get(p).push(at); }
      const choices = [...bars.values()].map(bs => bs.map(x => ({ id: ref(x), says: T.text(x), can: x.hasAttribute("aria-pressed") || x.hasAttribute("aria-checked"), on: x.getAttribute("aria-pressed") === "true" || x.getAttribute("aria-checked") === "true" || !!x.querySelector("input:checked") || white(getComputedStyle(x).color) }))).filter(bs => bs.length > 1 && bs.every(x => x.says) && bs.some(x => x.on || x.can));
      const boxes = inside.filter(x => x.matches("textarea, input:not([type=radio]):not([type=checkbox]):not([type=file]):not([type=color])") && !x.readOnly && !hexBox(x)).map(x => ({ id: ref(x), type: x.matches("textarea") ? "area" : x.type, mode: x.inputMode || "", max: x.max || "", length: x.maxLength || 0, value: x.value, unit: /^(px|%|×|x|s|ms|°)$/.test(own(x.nextElementSibling ?? x)) }));
      const ticks = inside.filter(x => x.matches("input[type=checkbox]")).map(x => ({ id: ref(x), on: x.checked }));
      return { key, name, lists, choices, boxes, ticks }; }); };
  const loose = () => { const got = new Set(settings().flatMap(s => [...s.boxes, ...s.ticks].map(b => b.id))); return [...side().querySelectorAll("textarea, input[type=text], input:not([type]), input[type=url], input[type=number], input[type=checkbox]")].filter(e => seen(e) && !e.disabled && !e.readOnly && !hexBox(e) && !got.has(ref(e))).map(e => ({ id: ref(e), type: e.matches("textarea") ? "area" : e.type, mode: e.inputMode || "", max: e.max || "", length: e.maxLength || 0, value: e.value, on: e.checked, unit: false })); };
  const refused = () => [...side().querySelectorAll("*")].filter(e => own(e) && seen(e) && getComputedStyle(e).color === "rgb(192, 57, 43)" && !e.matches("input")).map(own);
  const tried = new Set(); // a fold is pressed once: a head that opens nothing can't hold the walk up
  const shut = () => { const times = {}; for (const e of T.heads()) { const k = T.text(e), key = k + "#" + (times[k] = (times[k] ?? 0) + 1); const fold = e.matches("summary") ? !e.closest("details").open : e.getAttribute("aria-expanded") === "false" && !e.matches("[aria-haspopup], select, input") && !!k && box(e).width > box(side()).width * .6;
    if (fold && !tried.has(key)) { tried.add(key); return ref(e); } } return ""; };
  const nameOf = e => { const b = box(e), before = T.names().filter(n => box(n).top <= b.top + 4); return before.length ? own(before.at(-1)) : ""; };
  const where = e => { const n = nameOf(e); return "‘" + said(e) + "’" + (n && n !== said(e) ? " under ‘" + n + "’" : ""); };
  const pen = document.createElement("canvas").getContext("2d");
  const spans = () => { const out = []; for (const e of [side(), ...side().querySelectorAll("*")]) { if (!seen(e) || e.closest("svg, option, script, style, textarea, select")) continue;
    for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.data.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width > 1 && b.height > 1) out.push({ e, b }); } } return out; };
  const look = () => { const out = [], add = s => { if (!out.includes(s)) out.push(s); }, S = side(), panel = box(S), right = Math.min(panel.right, innerWidth), r1 = v => Math.round(v * 10) / 10;
    const texts = spans(), controls = [...S.querySelectorAll("button, input:not([type=hidden]), select, textarea, [role=radio], [role=tab]")].filter(seen);
    for (const { e, b } of texts) { const s = getComputedStyle(e);
      let held = false; for (let up = e; up && up !== S; up = up.parentElement) { const u = getComputedStyle(up), c = box(up); if (u.overflowX !== "visible" && !/auto|scroll/.test(u.overflowX) && (b.right > c.right + 1 || b.left < c.left - 1)) { held = true; add((u.textOverflow === "ellipsis" && e.matches("[data-t320-own]") ? "shortened: " : "cut: ") + where(e) + " is " + r1(Math.max(b.right - c.right, c.left - b.left)) + " px wider than its place of " + r1(c.width)); break; }
        if (u.overflowY !== "visible" && !/auto|scroll/.test(u.overflowY) && (b.bottom > c.bottom + 2 || b.top < c.top - 2)) { add("cut: " + where(e) + " is " + r1(Math.max(b.bottom - c.bottom, c.top - b.top)) + " px higher than its place of " + r1(c.height)); break; } }
      if (!held && (b.right > right + 1 || b.left < panel.left - 1)) add("cut: " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px"); }
    for (const e of controls) { const b = box(e), s = getComputedStyle(e); if (b.right > right + 1 || b.left < panel.left - 1) add("cut: the control " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px");
      if (e.matches("select, input[type=number], input[inputmode=numeric], input[inputmode=decimal]") && parseFloat(s.opacity) > 0 && !/0\)$/.test(s.color.startsWith("rgba") ? s.color : "")) { pen.font = s.font || s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const t = e.matches("select") ? e.selectedOptions[0]?.text.trim() ?? "" : e.value, w = pen.measureText(t).width, room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (t && w > room + 1) add("cut: " + t + " in the box under ‘" + nameOf(e) + "’ needs " + r1(w) + " px and has " + r1(room)); } }
    const still = e => { for (let up = e; up && up !== S; up = up.parentElement) if (/sticky|fixed/.test(getComputedStyle(up).position)) return false; return true; };
    const items = [...texts.filter(t => !t.e.closest("button, [role=radio], [role=tab]")).map(t => ({ e: t.e, b: t.b })), ...controls.map(e => ({ e, b: box(e) }))].filter(i => still(i.e));
    for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) { const a = items[i], z = items[k]; if (a.e.contains(z.e) || z.e.contains(a.e)) continue; const same = a.e.closest("[data-studio-colour], [data-look-control=colour]"); if (same && same.contains(z.e)) continue;
      const x = Math.min(a.b.right, z.b.right) - Math.max(a.b.left, z.b.left), y = Math.min(a.b.bottom, z.b.bottom) - Math.max(a.b.top, z.b.top); if (x > 1.5 && y > 1.5) add("overlap: " + where(a.e) + " and " + where(z.e) + " by " + r1(x) + " x " + r1(y) + " px"); }
    for (const e of [S, ...S.querySelectorAll("*")]) { if (!seen(e) || e.closest("svg")) continue; const s = getComputedStyle(e), kids = [...e.children].filter(k => seen(k) && !/absolute|fixed/.test(getComputedStyle(k).position)), wraps = /flex/.test(s.display) && s.flexWrap !== "nowrap" && /^row/.test(s.flexDirection) || /grid/.test(s.display) && s.gridTemplateColumns.split(" ").length > 1 || s.display === "block" && kids.length > 2 && kids.every(k => /^inline/.test(getComputedStyle(k).display));
      if (!wraps || kids.length < 2) continue; const rows = []; for (const k of kids) { const b = box(k), r = rows.find(r => b.top < r.bottom - 2 && b.bottom > r.top + 2); if (r) { r.kids.push(k); r.top = Math.min(r.top, b.top); r.bottom = Math.max(r.bottom, b.bottom); } else rows.push({ top: b.top, bottom: b.bottom, kids: [k] }); }
      if (rows.length < 2) continue; const wide = e.clientWidth; for (const r of rows) if (r.kids.length === 1 && box(r.kids[0]).width < wide * .6 && (rows.some(o => o.kids.length > 1) || r === rows.at(-1))) add("alone on its row: " + where(r.kids[0]) + ", " + r1(box(r.kids[0]).width) + " px of " + r1(wide)); }
    return out; };
  return { refs, settings, loose, refused, shut, look }; })()`;
const eyes = async (p: Page) => { await row(p, "No such setting"); await js(p, EYES); }; // row() puts T304 into the page

/** Every option on: the longest word of each bar and list, a tick in each box, the longest text and the largest number. Runs inside the page: a panel has up to a hundred settings. */
const FILL = String.raw`(async (folds, LONG, URL) => { const T = T304, end = Date.now() + 420000, notes = [], done = new Set(), note = s => notes.push(s), get = id => T320.refs[id];
  const rest = async () => { await new Promise(r => setTimeout(r, 60)); }, many = () => T.names().length;
  const nothing = /^(none|no|not set|off|theme|default|auto|inherit|automatic|funnel default|design default|custom looks.*)$/i, own = o => /^(custom|own|exact)/i.test(o);
  const put = async (e, v) => { e.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, v); for (const k of ["input", "change"]) e.dispatchEvent(new Event(k, { bubbles: true })); e.blur(); await rest(); };
  const unfold = async () => { if (folds) for (let i = 0; i < 40; i++) { const id = T320.shut(); if (!id) return; get(id).click(); await rest(); } };
  const write = async (b, name, find) => { const no = T320.refused(), number = b.type === "number" || /numeric|decimal/.test(b.mode) || b.unit, long = b.length > 0 ? LONG.slice(0, b.length) : LONG;
    for (const v of number ? [...new Set([b.max, "999", "100", "48", "10"].filter(Boolean))] : b.type === "url" ? [URL] : [long, long.slice(0, 118), URL, long.slice(0, 60), long.slice(0, 24)]) { const e = find(); if (!e) return; await put(e, v); if (T320.refused().every(r => no.includes(r))) { note(name + " = " + (find()?.value ?? "gone").slice(0, 40)); return; } }
    const e = find(); if (e) await put(e, b.value); note(name + ": nothing longer is taken, kept ‘" + b.value + "’"); };
  for (let turn = 0; turn < 200; turn++) { if (Date.now() > end) { note("NOT FINISHED: " + T320.settings().filter(s => !done.has(s.key)).map(s => s.key).join(", ")); break; } await unfold(); const s = T320.settings().find(s => !done.has(s.key) && s.name !== "Different here"); if (!s) break; done.add(s.key); const now = () => T320.settings().find(x => x.key === s.key);
    for (const t of s.ticks) if (!t.on) { get(t.id).click(); await rest(); note(s.name + ": ticked"); }
    const offers = [...s.lists.map(l => [l.offered, l.now]), ...s.choices.map(c => [c.map(x => x.says), c.find(x => x.on)?.says ?? ""])];
    for (const [offered, was] of offers) { const before = many(), order = offered.filter(o => !nothing.test(o)).sort((a, b) => own(b) - own(a) || b.length - a.length).slice(0, 3); if (!order.length || order[0] === was) continue;
      const press = async word => { const n = now(); if (!n) return; const l = n.lists.find(l => l.offered.includes(word)), b = n.choices.flat().find(x => x.says === word); if (b) { get(b.id).click(); await rest(); } else if (l) { const e = get(l.id); await put(e, [...e.options].find(o => o.text.trim() === word).value); } };
      for (const want of [...order, was].filter(Boolean)) { await press(want); if (many() < before && want !== was) { note(s.name + ": ‘" + want + "’ hides settings"); continue; } const n = now(), says = n ? [...n.lists.map(l => l.now), ...n.choices.map(c => c.find(x => x.on)?.says ?? "nothing")].join(" + ") : "gone"; note(s.name + " = " + want + (says.includes(want) ? "" : " | SAYS " + says)); break; } }
    const boxes = now()?.boxes ?? []; for (let i = 0; i < boxes.length; i++) await write(boxes[i], s.name, () => { const b = now()?.boxes[i]; return b && get(b.id); }); }
  await unfold(); for (const b of T320.loose()) { if (Date.now() > end + 8000) { note("NOT FINISHED: loose boxes"); break; } const e = get(b.id); if (!e) continue; if (b.type === "checkbox") { if (!b.on) { e.click(); await rest(); note("loose: ticked"); } } else await write(b, "loose box ‘" + (e.getAttribute("aria-label") || e.placeholder) + "’", () => get(b.id)); }
  await unfold(); note(done.size + " settings"); return notes; })`;
async function longest(p: Page, folds: boolean, note: (s: string) => void): Promise<string[]> { await eyes(p); const got = await js<string[]>(p, `${FILL}(${folds}, ${N(LONG)}, ${N("https://example.com/" + "a-long-address/".repeat(8))})`); got.forEach(note); await settle(p); return got.filter(s => s.startsWith("NOT FINISHED")); }

/** The whole panel in pieces of 1000 px: the window is made high for the picture alone, and set back. */
async function pictures(p: Page, name: string): Promise<void> { const dir = process.env.DESIGN_PICS; if (!dir) return; mkdirSync(dir, { recursive: true }); const old = p.viewportSize()!;
  await p.setViewportSize({ width: old.width, height: 8000 }); await p.waitForTimeout(300); await settle(p); const b = await js<any>(p, `(b => ({ x: Math.max(0, b.left), y: Math.max(0, b.top + scrollY), width: Math.min(b.width, innerWidth), height: Math.max(...T304.names().concat(T304.heads(), [...T304.side().querySelectorAll("button, input, textarea")].filter(T304.seen)).map(e => e.getBoundingClientRect().bottom)) - b.top + 20 }))(T304.box(T304.side()))`);
  for (let i = 0, y = 0; y < b.height && i < 8; i++, y += 1000) await p.screenshot({ path: join(dir, `${name}-${old.width}-${i + 1}.png`), clip: { x: b.x, y: b.y + y, width: b.width, height: Math.min(1000, b.height - y) } }).catch(e => say("T320 PICTURE | " + String(e).slice(0, 120)));
  await p.setViewportSize(old); await p.waitForTimeout(200); await settle(p); }

async function open(w: World, qid: string, tab: string) { await w.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().click(); await openTab(w.page, SIDE + " [role=tab], " + SIDE + " [data-insp-tab-btn]", tab); await settle(w.page); }

/** One page per width for all rows: a stage takes twenty seconds to stand. */
const worlds: Record<number, Promise<World>> = {}; afterAll(async () => { for (const w of Object.values(worlds)) await (await w).close(); }, 30_000);
const stand = (width: number) => worlds[width] ??= world(width, {}, [CARD, CHOICE, text("p_long", LONG)]);
/** The operator's own words are content, no words of the panel. */
const mark = (p: Page) => js(p, `T304.side().querySelectorAll("*").forEach(e => { e.toggleAttribute("data-t320-own", !e.matches("script, style, option") && T304.own(e).includes(${N(LONG.slice(0, 24))})); })`);
/** Folds that each answer has for itself ("More") stand once per answer. */
const perAnswer = (p: Page) => js<string[]>(p, `[...T304.side().querySelectorAll("summary")].filter(e => { for (let up = e.parentElement; up && up !== T304.side(); up = up.parentElement) if ([...(up.parentElement?.children ?? [])].filter(k => k !== up && k.querySelector("summary")?.textContent.trim() === e.textContent.trim()).length) return true; return false; }).map(e => T304.own(e).toLowerCase().trim())`);

/** Older than T320 and not of its kind, each with a row of its own at the end, red until its own order: ‘Position’ is a setting
 *  and a fold of the Button; the closed list ‘Pre-picked answer’ cuts an answer of 118 letters. */
const OLDER = (x: string) => x === "p_go Style: One place: position stands there 2 times" || /^p_choice Content: cut: .* in the box under ‘Pre-picked answer’/.test(x) || x === `p_choice Content: Phone and computer: cut off in its box: ${LONG.slice(0, 40)}`;
/** The judge counts the operator's own long answer in its lists as a word of the panel. */
const OWN = `p_choice Content: One place: message ${LONG.slice(0, 24).toLowerCase()} stands there 3 times`;
const measured = async (c: Case, width: number, older = false) => {
  const wrong: string[] = [], start = Date.now(), w = await stand(width), p = w.page;
  for (const part of c.parts) { const name = `${c.id.slice(13)}-${part.qid}`, note = (s: string) => say(`T320 SET | ${name} ${width} | ${s}`);
    await open(w, part.qid, part.tab); wrong.push(...await longest(p, part.folds, note)); await p.mouse.move(2, 2); await eyes(p); await mark(p); const own = await perAnswer(p);
    const seen = await js<string[]>(p, "T320.look()"), rules = [...await judge(p, { root: SIDE, panelSpacing: true, content: "[data-t320-own]" }), ...twice((await labels(p, SIDE)).filter(l => !own.includes(l.toLowerCase())))].map(f => `${f.rule}: ${f.says}`);
    for (const s of seen.filter(s => s.startsWith("shortened"))) say(`T320 SHORTENED | ${name} ${width} | ${s}`);
    for (const s of [...seen.filter(s => !s.startsWith("shortened")), ...rules]) { say(`T320 RED | ${name} ${width} | ${s}`); wrong.push(`${part.qid} ${part.tab}: ${s}`); } await pictures(p, name); say(`T320 TIME | ${name} ${width} | ${Math.round((Date.now() - start) / 1000)} s`); }
  expect(wrong.filter(x => x !== OWN && (older || !OLDER(x)))).toEqual([]); };

for (const n of [2, 1]) for (const width of WIDTHS) it(`${CASES[n]!.id} at ${width}: nothing cut, overlapping or alone on its row, and the design rules hold`, T, () => measured(CASES[n]!, width));

for (const width of WIDTHS) it(`T320 planted at ${width}: a cut word, an overlap and a choice alone on its row are each noticed`, T, async () => { const missed: string[] = [];
  { const w = await stand(width), p = w.page; await open(w, "p_go", "Style"); await eyes(p); const bar = `document.querySelector('[data-t304-at="' + T304.row("Width").all.find(c => c.kind === "bar").id + '"]')`;
    for (const [kind, what, put] of [["cut", "a name wider than its place", `e => { const x = T304.named("Width")[0]; x.dataset.t320Old = x.getAttribute("style") ?? ""; x.style.cssText += ";display:block!important;width:14px!important;min-width:0!important;overflow:hidden!important;white-space:nowrap!important"; }`], ["overlap", "a bar pushed up over its name", `e => { e.style.cssText += ";position:relative!important;top:-18px!important"; }`],
      ["alone on its row", "the third choice falls into a second row", `e => { e.style.cssText += ";display:flex!important;flex-wrap:wrap!important;height:auto!important"; for (const x of e.children) x.style.cssText += ";flex:0 0 42%!important;min-width:0!important"; }`]] as const) {
      const before = await js<string[]>(p, "T320.look()"); await js(p, `(() => { const e = window.__at = ${bar}; window.__old = [e, ...e.children].map(x => x.getAttribute("style")); (${put})(e); })()`); await settle(p);
      const red = (await js<string[]>(p, "T320.look()")).find(s => s.startsWith(kind + ":") && !before.includes(s)); await js(p, `document.querySelectorAll("[data-t320-old]").forEach(x => { x.setAttribute("style", x.dataset.t320Old); delete x.dataset.t320Old; }); [window.__at, ...window.__at.children].forEach((x, i) => window.__old[i] === null ? x.removeAttribute("style") : x.setAttribute("style", window.__old[i]))`); await settle(p);
      say(`T320 PLANT | ${width} | ${kind} | ${red ?? "NOT NOTICED"}`); if (red) noteBreak(kind, `${what} at ${width}`, red); else missed.push(`${kind}: ${what}`); expect(await js(p, "T320.look()"), "the fault is out again").toEqual(before); } }
  expect(missed).toEqual([]); });

for (const n of [3, 0]) for (const width of WIDTHS) it(`${CASES[n]!.id} at ${width}: nothing cut, overlapping or alone on its row, and the design rules hold`, T, () => measured(CASES[n]!, width));

for (const [name, id] of [["POSITION-TWICE", "panel-button-lists"], ["PRE-PICKED-CUT", "panel-text"]] as const) for (const width of WIDTHS)
  it(`OPEN-ROW ${name} at ${width}`, T, () => measured(CASES.find(c => c.id.endsWith(id))!, width, true));
