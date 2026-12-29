// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T284, from the order page alone: the name on top (BAR, MENU, RENAME) and Deactivate beside a site's Save. Measures of an open row: dyn-t246-eyes; rig: dyn-t234-rig.
import { exactWait } from "./page-ready";
import type { Page } from "playwright";
import { noteRed } from "./dyn-t280";
import { LINE, UNSURE, see, startRig, until, words, type Rig, type Site } from "./dyn-t234-rig";
import { settle } from "./dyn-t117-editor";
import { LIB } from "./dyn-t246-eyes";

export const LONG = "Walk challenge for women over sixty", FIRST = "Member cover";
export interface Finding { rule: string; says: string }
const N = JSON.stringify;

/** In the page, behind LIB. */
const MINE = String.raw`
const quote = t => '"' + String(t).slice(0, 80) + '"', still = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
const FE84 = "Funnel editor", PC84 = "Phone and computer", RED2 = o84.red;
const panel84 = document.querySelector('[data-panel="activation"]');
// The five tabs are searched ONCE per look: once per run84 call, in a loop once per frame (look84). Every reader asks the cheap things first and what goes through the page last.
let G84; const look84 = () => { G84 = undefined; };
const tabs84 = () => { if (G84 === undefined) { const g = group(FIVE, 4); G84 = g ? { ...g, line: Math.min(...g.tabs.map(x => at(x).top)) + 60 } : null; } return G84; };
// What stands over the five tabs; a little lower too, so that a part that slipped down is found and called a second row.
const high84 = e => { const g = tabs84(); return !!g && at(e).top < g.line && !g.box.contains(e) && !(panel84 && panel84.contains(e)); }, over84 = e => high84(e) && seen(e);
const barButton = re => [...document.querySelectorAll("button, [role=button], summary, a")].filter(e => over84(e) && re.test(called(e))).sort((a, b) => a.matches("a") - b.matches("a"))[0];
const mid = e => (at(e).top + at(e).bottom) / 2;
// Words as a person reads them: innerText (hidden words are out, small letters drawn as capitals are capitals), without the signs beside them. The smallest element that says t.
const bare = t => String(t).replace(/\s+/g, "").toLowerCase(), read84 = e => flat(e).replace(/[▸▾›●•]/g, " ").replace(/\s+/g, " ").trim();
const holds84 = t => { const g = tabs84(), k = bare(t); return g ? [...document.querySelectorAll("body *")].filter(e => high84(e) && !e.contains(g.box) && bare(e.textContent).includes(k) && !e.closest("script, style, option, svg")) : []; };
const lowest = L => L.filter(e => !L.some(x => x !== e && e.contains(x)));
const barText = t => { const L = lowest(holds84(t).filter(e => seen(e) && (own(e) === t || read84(e) === t))); if (L.length < 2) return L[0]; const s = barButton(/^Saved?\b/), y = s ? mid(s) : 0; return L.sort((a, b) => Math.abs(mid(a) - y) - Math.abs(mid(b) - y))[0]; };
const stands84 = t => lowest(holds84(t)).slice(0, 4).map(e => "<" + e.tagName.toLowerCase() + "> own " + quote(own(e)) + ", read " + quote(flat(e)) + ", " + px(at(e).width) + " x " + px(at(e).height) + " at " + px(at(e).left) + "," + px(at(e).top) + (seen(e) ? "" : ", not seen")).join("; ") || "nothing";
const nameEl = name => barText(name);
const attr = (e, k, v) => { if (!e) throw new Error("nothing there to break"); const was = e.getAttribute(k); v === null ? e.removeAttribute(k) : e.setAttribute(k, v); UNDO.push(() => was === null ? e.removeAttribute(k) : e.setAttribute(k, was)); };
const titled = e => { for (let p = e, i = 0; p && i < 3; p = p.parentElement, i++) if (p.title) return p; return null; };
const BAR84 = [["‹", /^Back to Funnels/], ["▶", /^Preview\b/], ["Publish", /^Publish\b/], ["Save", /^Saved?\b/], ["⋯", /^Settings$/], ...(innerWidth > 900 ? [["Checks", /^Checks?\b/]] : [])];
const cut84 = e => { const c = upTo(e).slice(0, 5).find(p => clips(p, "X") && p.scrollWidth > p.clientWidth + 1); return c || null; };
function bar84(name) {
  const t0 = performance.now(), F = [], f = (rule, says) => F.push({ rule, says }), g = tabs84(); if (!g) { f(FE84, "the five tabs aren't there"); return { F, seen: "no tabs" }; }
  const L = BAR84.map(([n, re]) => [n, barButton(re)]); for (const [n, e] of L) if (!e) f(FE84, n + " isn't there in the bar on top");
  const act = barText("Active"), nm = nameEl(name); if (!act) f(FE84, "Active isn't there in the bar on top; there stands " + stands84("Active")); else L.push(["Active", act]);
  const s = barButton(/^Saved?\b/), all = [...L, ["the name", nm]].filter(x => x[1]), off = s ? all.filter(x => Math.abs(mid(x[1]) - mid(s)) > 8) : [];
  if (off.length) f(PC84, "the bar on top stands in more than one row: " + all.map(x => x[0] + " at " + px(mid(x[1]))).join(", "));
  for (const [n, e] of L) { if (!e) continue; const why = lost(at(e), e) || (clips(e, "X") && e.scrollWidth > e.clientWidth + 1 ? "its words are cut" : ""); if (why) f(PC84, n + " in the bar on top: " + why); }
  if (!nm) { f("Clear", "the name " + quote(name) + " isn't drawn over the five tabs"); return { F, seen: "no name " + quote(name) }; }
  const c = cut84(nm), t = titled(nm), title = t ? t.title : "", w = c || nm, says = quote(own(nm)) + ", title " + (title ? quote(title) : "none") + ", " + px(at(w).width) + " px, letters " + w.scrollWidth + " in " + w.clientWidth + (c ? ", cut" : ", whole");
  if (title !== name) f(PC84, (c ? "the name is cut and " : "the name stands whole and ") + (title ? "its title is " + quote(title) : "it has no title") + " instead of " + quote(name));
  if (c && innerWidth > 900) f(PC84, "the name is cut at " + innerWidth + ": " + w.scrollWidth + " px of letters in " + w.clientWidth);
  if (c && css(c, "textOverflow") !== "ellipsis") f(PC84, "the name is cut without …");
  const why = lost(at(w), w); if (why) f(PC84, "the name on top: " + why);
  return { F, seen: says + "; " + all.map(x => x[0]).join(" ") + (act && own(act) !== "Active" ? "; Active is <" + act.tagName.toLowerCase() + "> " + quote(own(act)) : "") + "; " + Math.round(performance.now() - t0) + " ms", title, text: own(nm) };
}
function menu84(name) {
  const F = [], f = (rule, says) => F.push({ rule, says }), want = "Settings of " + name, same = e => flat(e).toLowerCase() === want.toLowerCase();
  const all = [...document.querySelectorAll("body *")].filter(x => /settings/i.test(x.textContent) && !x.closest("script, style")).reverse(), e = all.find(x => bare(x.textContent).includes(bare(want)) && seen(x) && same(x)); // the last one first: the smallest
  if (!e) { const near = all.find(x => seen(x) && /^Settings of/i.test(flat(x))); f("Clear", quote(want) + " isn't in the menu" + (near ? ", it says " + quote(flat(near)) : "")); return { F, seen: "not there" }; }
  const R = rects(e); for (const r of R) { const why = lost(r, e); if (why) f(PC84, quote(want) + " in the menu: " + why); }
  if (cut84(e)) f(PC84, quote(want) + " in the menu is cut");
  let box = e; while (box && !/Rename funnel/.test(box.innerText)) box = box.parentElement;
  const rows = box ? [...box.querySelectorAll("button, a, [role=menuitem]")].filter(x => seen(x) && !over84(x) || box.contains(x) && seen(x) && at(x).top > at(e).top) : [], last = rows.sort((a, b) => at(b).bottom - at(a).bottom)[0];
  if (o84.last) { if (!last) f(PC84, "no rows in the menu"); else { const r = at(last), why = r.bottom > innerHeight + 0.5 ? "below the window" : lost(r, last); if (why) f(PC84, "the menu's last row " + quote(called(last)) + ": " + why); } }
  return { F, seen: quote(flat(e)) + " on " + new Set(R.map(r => Math.round(r.top / 4))).size + " line(s)" + (last ? ", last row " + quote(called(last)) : "") };
}
const saveOf = site => T.button(site, "Save") || [...root.querySelectorAll("button")].find(e => seen(e) && T.inside(e, site) && /^Sav/.test(flat(e)));
const offWords = site => [...root.querySelectorAll("*")].filter(e => /Deactivate/i.test(own(e)) && seen(e) && !e.closest("script, style, option") && T.inside(e, site));
async function row84(site) {
  const s = saveOf(site); if (!s) return { none: true }; s.scrollIntoView({ block: "center", behavior: "instant" }); await still();
  const S = saveOf(site), a = at(S), D = T.button(site, "Deactivate"), d = D && at(D);
  const keys = [...root.querySelectorAll("button, a, [role=button]")].filter(e => /Deactivate/i.test(e.textContent) && T.inside(e, site) && e.checkVisibility({ checkVisibilityCSS: true }) && !e.disabled && e.tabIndex >= 0 && !e.closest("[inert]")).length;
  const beside = [...root.querySelectorAll("*")].filter(e => RED2.includes(own(e)) && seen(e) && Math.abs(at(e).top - a.top) < 60 && T.inside(e, site)).map(own);
  return { save: { left: a.left, width: a.width, height: a.height, words: flat(S), lost: lost(a, S) }, count: offWords(site).length, keys, beside, on: T.is(T.toggle(site)), d: d && { gap: d.left - a.right, line: sameLine(a, d), lost: lost(d, D) } };
}
/** Both rows open; o84.off = the site that is stored Off, o84.line = the red sentence in West's row. */
async function site84() {
  const F = [], f = (rule, says) => { if (!F.some(x => x.says === says)) F.push({ rule, says }); }, box = {};
  for (const site of SITES) {
    const S = saveOf(site), D = T.button(site, "Deactivate"), n = offWords(site).length; if (!S) { f("Minimal", "no Save in " + site + "'s row"); continue; }
    S.scrollIntoView({ block: "center", behavior: "instant" }); await still(); const a = at(S); box[site] = { left: a.left, width: a.width, height: a.height };
    if (hex(css(S, "backgroundColor")) !== "#1b3a5c") f("Look", site + "'s Save on " + hex(css(S, "backgroundColor")) + " instead of #1b3a5c");
    for (const k of ["Top", "Right", "Bottom", "Left"]) { const w = parseFloat(css(S, "border" + k + "Width")), c = hex(css(S, "border" + k + "Color")); if (w > 0 && css(S, "border" + k + "Style") !== "none" && c && c !== "#1b3a5c") f("Look", "round " + site + "'s Save a line in " + c + " (" + k.toLowerCase() + ") instead of #1b3a5c to its edge"); }
    for (const t of texts(S)) { const c = hex(css(t.parentElement, "color")); if (c !== "#ffffff") f("Look", "the letters of " + site + "'s Save in " + c + " instead of white"); }
    const why = lost(a, S); if (why) f(PC84, site + "'s Save: " + why);
    if (site === o84.off) {
      if (n) f("Clear", "Deactivate stands beside the Save of " + site + ", which is Off, " + n + " time(s)");
      for (const e of root.querySelectorAll("*")) { const r = at(e); if (r.width < 2 || r.height < 2 || r.left < a.right - 1 || !sameLine(r, a) || e.contains(S) || e.closest("svg, script, style, option") || !T.inside(e, site)) continue;
        if (seen(e) && (own(e) || e.matches("button, input, a, img")) && !/Deactivate/.test(own(e))) f("Clear", quote(own(e) || called(e)) + " stands beside the Save of " + site);
        if (!seen(e) && (own(e) || e.matches("button"))) f("Minimal", "a hole of " + px(r.width) + " px beside the Save of " + site); }
    } else if (!D) f("Clear", "no Deactivate beside the Save of " + site + ", which is On");
    else { const d = at(D), g = d.left - a.right, bg = hex(css(D, "backgroundColor")), line = hex(css(D, "borderTopColor")), w2 = lost(d, D);
      if (n > 1) f("One place", "Deactivate stands " + n + " times in " + site + "'s row"); if (!sameLine(a, d)) f(PC84, "Save and Deactivate of " + site + " not in one row");
      if (Math.abs(g - 6) > 0.5) f("Look", "between Save and Deactivate of " + site + " stand " + px(g) + " px instead of 6");
      if (bg && bg !== "#ffffff") f("Look", site + "'s Deactivate on " + bg + " instead of white"); if (!(parseFloat(css(D, "borderTopWidth")) > 0) || !line || line === "#ffffff") f("Look", site + "'s Deactivate has no line round it");
      if (w2) f(PC84, site + "'s Deactivate: " + w2); }
    const u = unit(site); for (const t of u ? texts(u) : []) { const p = t.parentElement; if (!seen(p) || p.closest("option, script, style, svg")) continue; const c = cutter(p, u); if (c && css(c, "textOverflow") === "ellipsis") continue;
      const g = document.createRange(); g.selectNodeContents(t); for (const r of g.getClientRects()) if (r.width > 1 && (r.right > innerWidth + 0.5 || r.left < -0.5 || upTo(p, u).some(q => clips(q, "X") && r.right > at(q).right + 1))) f(PC84, quote(t.data.trim()) + " runs out of " + site + "'s row: to " + px(r.right) + " of " + innerWidth); }
  }
  const e = box.East, w = box.West; if (e && w) { if (Math.abs(e.left - w.left) > 0.5) f("Look", "West's Save starts at " + px(w.left) + ", East's at " + px(e.left)); if (Math.abs(e.width - w.width) > 0.5 || Math.abs(e.height - w.height) > 0.5) f("Look", "West's Save is " + px(w.width) + " x " + px(w.height) + ", East's " + px(e.width) + " x " + px(e.height)); }
  if (o84.line) { const l = [...root.querySelectorAll("*")].find(x => own(x) === o84.line && seen(x) && T.inside(x, "West")); if (!l) f("Clear", quote(o84.line) + " isn't in West's row"); else for (const r of rects(l)) { const why = lost(r, l); if (why) f(PC84, quote(o84.line) + ": " + why); } }
  if (document.documentElement.scrollWidth > innerWidth + 0.5) f(PC84, "the page scrolls sideways: " + document.documentElement.scrollWidth + " of " + innerWidth);
  return F;
}
`;
export const run84 = <T = any>(p: Page, code: string, o: Record<string, unknown> = {}): Promise<T> => p.evaluate(`(async () => { const o84 = ${N({ ...o, red: [UNSURE, LINE] })};\n${LIB}\n${MINE}\n${code} })()`);
export const rest = (p: Page) => run84(p, "return still()");

// ---- A trial: every step prints one line, the faults are judged at its end.
export interface Trial { r: Rig; place: string; width: number; heard: number; faults: string[]; base: Record<string, any> }
export async function trial(place: string, width: number, go: (t: Trial) => Promise<void>, start?: (width: number) => Promise<{ r: Rig }>): Promise<void> {
  const r = start ? (await start(width)).r : await startRig(width), t: Trial = { r, place, width, heard: 0, faults: [], base: {} };
  try { await go(t).catch(e => { const says = "ended: " + String(e?.message ?? e).slice(0, 900); t.faults.push(says); line84(t, "ended", "-", [says]); }); } finally { await r.close().catch(() => {}); }
  if (t.faults.length) throw new Error(`${place} at ${width}: ${t.faults.length} WRONG // ${[...new Set(t.faults)].join(" // ")}`.slice(0, 6000));
}
export function line84(t: Trial, step: string, seen: string, bad: string[]): void {
  const now = t.r.sent.slice(t.heard); t.heard = t.r.sent.length; const st = (s: Site) => { const x = t.r.stored(s); return `${s} ${x.on ? "On" : "Off"} ${x.address || "-"}`; };
  process.stdout.write(`T284 | ${t.place} | ${t.width} | ${step} | ${seen} | sent ${now.map(s => `${s.method} …${s.path.slice(-16)} ${s.status || "running"}`).join("; ") || "nothing"} | ${st("East")}, ${st("West")} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}\n`.slice(0, 1500));
}
const book = (t: Trial, step: string, seen: string, bad: string[]) => { line84(t, step, seen, bad); t.faults.push(...bad.map(x => `${step}: ${x}`)); };

export async function readBar(t: Trial, step: string, name: string): Promise<void> { const b = await run84(t.r.page, `return bar84(${N(name)})`); book(t, step + ", BAR", b.seen, b.F.map((f: Finding) => f.says)); }
async function pressTop(p: Page, code: string, what: string): Promise<void> {
  if (!await run84(p, `return T.mark(barButton(${code}), "top")`)) throw new Error(`no ${what} in the bar on top; ${await words(p)}`); await p.locator("[data-t234-top]").click({ timeout: 5000 });
}
const menuOpen = (p: Page) => see(p, `[...document.querySelectorAll("body *")].some(e => /^Rename funnel/.test(T234.own(e)) && T234.seen(e))`);
export async function openMenu(p: Page): Promise<void> { if (await menuOpen(p)) return; await pressTop(p, "/^Settings$/", "⋯"); await until(p, `[...document.querySelectorAll("body *")].some(e => /^Rename funnel/.test(T234.own(e)) && T234.seen(e))`, "⋯ opens with Rename funnel"); await rest(p); }
export async function closeMenu(p: Page): Promise<void> { if (!await menuOpen(p)) return; await p.keyboard.press("Escape"); await p.waitForTimeout(200); if (await menuOpen(p)) await pressTop(p, "/^Settings$/", "⋯"); await p.waitForTimeout(200); if (await menuOpen(p)) throw new Error("⋯ doesn't close"); }
export async function readMenu(t: Trial, step: string, name: string, last = false): Promise<void> { await openMenu(t.r.page); const m = await run84(t.r.page, `return menu84(${N(name)})`, { last }); book(t, step + ", MENU", m.seen, m.F.map((f: Finding) => f.says)); }
/** MENU, Rename funnel, the box Name that opens. Not saved: the orange dot. */
export async function typeName(p: Page, name: string): Promise<void> {
  await openMenu(p); await p.locator("button, a, [role=menuitem]").filter({ visible: true, hasText: /^\s*Rename funnel/ }).first().click(); await settle(p);
  const box = p.getByLabel("Name", { exact: true }).filter({ visible: true }).first(); await box.waitFor({ timeout: 8000 }); await box.fill(name);
}
export async function rename(t: Trial, name: string): Promise<void> {
  const p = t.r.page; await typeName(p, name); await rest(p); await pressTop(p, "/^Saved?\\b/", "Save");
  // The very frame in which the name on top is the new one: its title is read in it.
  const first = await run84(p, `const end = performance.now() + 9000; for (;;) { look84(); const e = nameEl(${N(name)}); if (e) { const x = titled(e); return { title: x ? x.title : "" }; } if (performance.now() > end) return null; await new Promise(r => requestAnimationFrame(r)); }`);
  await settle(p); book(t, "RENAME, the moment the name changes", first ? `title ${first.title ? N(first.title) : "none"}` : "the name never changed", !first ? [`the name on top isn't ${name} 9 s after Save`] : first.title === name ? [] : [`in that moment the title is ${first.title ? N(first.title) : "missing"}`]);
}

// ---- Deactivate
/** The row open without waiting for the page to be quiet: a Save may be held. */
export async function openNow(p: Page, site: Site): Promise<void> {
  const there = () => see(p, `!!T234.field("${site}", "Address")`); if (await there()) return;
  const at = p.locator("button, [role=tab]").filter({ visible: true, hasText: /^\s*Sites\s*$/ }).first(); if (await at.count()) { await at.click({ timeout: 1500 }); await p.waitForTimeout(150); } if (await there()) return;
  if (!await see(p, `T234.mark(T234.head("${site}"), "head")`)) throw new Error(`no row ${site}; ${await words(p)}`); await p.locator("[data-t234-head]").click({ timeout: 1500 }); await until(p, `!!T234.field("${site}", "Address")`, `${site}'s row opens`, 2000);
}
export interface Want { there: boolean; /** The sentence beside Save; null: only printed. */ says?: string | null; stored?: boolean; running?: boolean }
export async function look(t: Trial, step: string, site: Site, want: Want): Promise<void> {
  const p = t.r.page; await openNow(p, site); const v = await run84(p, `return row84("${site}")`), bad: string[] = []; if (v.none) return book(t, step, "no Save", [`no Save in ${site}'s row`]);
  const b = t.base[site] ??= v.save, r = (x: number) => Math.round(x * 10) / 10;
  for (const k of ["left", "width", "height"]) if (Math.abs(b[k] - v.save[k]) > 0.5) bad.push(`Save's ${k} is ${r(v.save[k])}, at first ${r(b[k])}`);
  if (v.save.lost) bad.push("Save: " + v.save.lost);
  if (want.there) { if (!v.d) bad.push("Deactivate is missing"); else { if (!v.d.line) bad.push("Deactivate isn't in one row with Save"); if (Math.abs(v.d.gap - 6) > 0.5) bad.push(`Deactivate ${r(v.d.gap)} px from Save instead of 6`); if (v.d.lost) bad.push("Deactivate: " + v.d.lost); if (v.count > 1) bad.push(`Deactivate stands ${v.count} times`); } }
  else { if (v.count) bad.push("Deactivate stands there"); else if (v.keys) bad.push("Deactivate isn't seen, but the tab key reaches it");
    if (!want.running && !v.count) { await run84(p, `saveOf("${site}").focus()`); await p.keyboard.press("Tab"); if (await see(p, `/Deactivate/i.test(document.activeElement?.textContent ?? "") && document.activeElement.matches("button, a, [role=button]")`)) bad.push("the tab key goes from Save to Deactivate"); } }
  const says = v.beside.join(" + "); if (want.says !== null && says !== (want.says ?? "")) bad.push(`beside Save stands ${N(says)} instead of ${N(want.says ?? "")}`);
  const on = t.r.stored(site).on; if (want.stored !== undefined && on !== want.stored) bad.push(`stored is ${on ? "On" : "Off"} instead of ${want.stored ? "On" : "Off"}`);
  book(t, step, `${site}: switch ${v.on ? "On" : "Off"}, ${v.count ? `Deactivate, ${v.d ? r(v.d.gap) + " px" : "no button"}` : "no Deactivate"}, Save at ${r(v.save.left)} ${r(v.save.width)}x${r(v.save.height)}, beside ${says || "nothing"}`, bad);
}
export async function pressSave(p: Page, site: Site): Promise<void> { await openNow(p, site); if (!await see(p, `T234.mark(T234.button("${site}", "Save"), "save")`)) throw new Error(`no Save in ${site}'s row; ${await words(p)}`); await p.locator("[data-t234-save]").click({ timeout: 5000 }); }
export async function cancelled(p: Page, site: Site): Promise<void> {
  await pressSave(p, site); await p.getByRole("button", { name: "Publish anyway", exact: true }).filter({ visible: true }).first().waitFor({ timeout: 8000 });
  await p.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true }).first().click(); await settle(p);
}
/** Save with a yes to its question; the PUT is held while `during` looks, at most 3 s, then goes its way and is answered. */
export async function heldSave(t: Trial, site: Site, during: () => Promise<void>): Promise<void> {
  const { r } = t, p = r.page, from = r.sent.length, to = (u: URL) => new RegExp(`/activation/${site.toLowerCase()}$`).test(u.pathname); let state = "none", go: (why: string) => void = () => {};
  const free = new Promise<string>(f => { go = f; });
  const hold = async (route: any) => { if (route.request().method() !== "PUT" || state !== "none") return route.fallback(); state = "held"; const end = setTimeout(() => go("3 s are over"), 3000); state = "let go, " + await free; clearTimeout(end); await route.fallback(); };
  await p.route(to, hold);
  try {
    await pressSave(p, site);
    for (const end = Date.now() + 10_000; state === "none" && Date.now() < end; await exactWait(p, 50)) { const yes = p.getByRole("button", { name: /^(Publish anyway|Turn off)$/ }).filter({ visible: true }).first(); if (await yes.count() && await yes.isEnabled().catch(() => false)) await yes.click({ timeout: 1500 }).catch(() => {}); }
    if (state === "none") throw new Error(`set-up: ${site}'s Save sent no PUT to hold; ${await words(p)}`);
    await during(); const mine = r.sent.slice(from).filter(s => s.method === "PUT"); if (state !== "held" || mine.some(s => s.status)) t.faults.push(`SET-UP: the Save wasn't held to the end of the look: ${state}, ${N(mine.map(s => s.status))}`);
  } finally { go("looked at"); }
  for (const end = Date.now() + 10_000; Date.now() < end && !r.sent.slice(from).every(s => s.status); ) await p.waitForTimeout(100);
  await p.waitForTimeout(1200); await settle(p); await p.unroute(to, hold); const L = r.sent.slice(from).map(s => s.status); if (!L.length || L.some(s => s !== 200)) t.faults.push("SET-UP: the held Save was answered " + N(L));
}

// ---- The design
export type Fault = [rule: string, what: string, code: string];
export const barFindings = async (t: Trial, name = FIRST): Promise<Finding[]> => (await run84(t.r.page, `return bar84(${N(name)})`)).F;
export function design(t: Trial, screen: string, L: Finding[]): void { book(t, "Design " + screen, `${L.length} finding(s)`, L.map(f => `Design ${f.rule} ${screen} ${t.width}: ${f.says}`)); }
/** Each fault in the page's own elements, seen by the same measure under its own rule, then taken out. */
export async function plantMine(t: Trial, screen: string, faults: Fault[], measure: () => Promise<Finding[]>): Promise<void> {
  const p = t.r.page, clean = (await measure()).map(f => f.says);
  for (const [rule, what, code] of faults) {
    let red: Finding | undefined, broke = ""; try { await run84(p, `${code}; await still(); return true;`); red = (await measure()).find(f => f.rule === rule && !clean.includes(f.says)); } catch (e) { broke = String(e?.message ?? e).split("\n")[0].slice(0, 200); }
    await run84(p, "undo(); return still()").catch(e => { broke += " undo: " + String(e).slice(0, 100); });
    if (red) noteRed(rule, screen, t.width, what, red.says); book(t, `${screen}, planted: ${what}`, red ? `${rule} | red: ${red.says}`.slice(0, 260) : "-", red ? [] : [`${rule} ${screen} ${t.width} doesn't see: ${what} ${broke}`]);
  }
  const after = (await measure()).map(f => f.says); if (N(after) !== N(clean)) t.faults.push(`${screen}: the planted faults weren't taken out: ${N(after.filter(x => !clean.includes(x)).slice(0, 3))}`);
}
export const BAR_FAULT: Fault[] = [["Funnel editor", "Publish hidden in the bar on top", `put(barButton(/^Publish\\b/), { visibility: "hidden" })`]];
