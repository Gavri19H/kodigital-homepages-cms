// T280: Launch, Activation, Live funnel. ASK (the question after a Save) and FAINT (the empty tab) as a person sees them,
// their measures and the planted faults. The rig, the library and the pieces of T234, T246, T252 and T260 are imported.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { open, see, startRig, words, type Rig } from "./dyn-t234-rig";
import { check, settle, toTop } from "./dyn-t252-pieces";
import { browserWords, run } from "./dyn-t260";
for (const [name, x] of Object.entries({ open, see, startRig, words, check, settle, toTop, browserWords, run })) if (typeof x === "undefined") throw new Error(`dyn-t280: ${name} is undefined`);

const N = JSON.stringify;
export const FAINT = "Save a site to publish.", TITLE = "Publish Member cover on East?";
export const at = (slug: string) => `Address: https://east.example/lg/${slug}`;
export const NEWID = "Analytics ID: G-NEW12345", NOID = "Analytics ID removed";
export const LINE9 = "Version B: No visitors. Check screens before launch.", LINE10 = "This switches the page to the new page engine";
/** 6, 9 and 10 of the page FINDINGS, word for word. */
const THREE = [
  { severity: "warning", path: "activation.check.lander_closed.v1", message: "“Funnel A” (variant A): “Enable opening lander” is on, but visitors never see the lander. Also turn on “Show lander as a pop-up on dynamic pages” in Funnel settings." },
  { severity: "warning", path: "activation.check.live_change.version.v2", message: "Version B of Funnel A has no visitors now. When an A/B test starts or version A is deleted, they get it as it stands then, so look through its screens first." },
  { severity: "warning", path: "activation.check.live_change.engine", message: "Old finding on a live funnel: This switches the page to the new page engine" },
];

type Edge = { left: number; right: number; top: number; bottom: number };
export interface Text { words: string; rows: number; high: number; lineHeight: number; size: string; weight: string; colours: string[]; upper: boolean; link: boolean; r: Edge; lost: string }
export interface Button extends Edge { words: string; pad: string; size: string; weight: string; ground: string; line: string; letters: string[]; corners: string; upper: boolean; lost: string }
export interface View {
  tab: string; title: Text | null; lines: Text[]; buttons: Button[]; rest: string[]; faint: (Text & { box: string }) | null;
  card: (Edge & { border: string; widths: string; corners: string; inner: Edge; marks: string[]; orange: string[]; cards: number }) | null;
  five: string[]; missing: string[]; sideways: string; high: number; old: string; focus: string; rowOpen: boolean;
}
/** Marks what it found with data-t280, so that a press and a planted fault use the reader's own elements. */
const VIEW = String.raw`
  document.querySelectorAll("[data-t280]").forEach(e => e.removeAttribute("data-t280"));
  const S = strip(), low = S ? at(S.box).bottom : 0, BTN = "button, [role=button], input[type=button], input[type=submit]";
  const mark = (e, n) => { if (e) e.setAttribute("data-t280", n); }, num = (e, k) => parseFloat(css(e, k)) || 0;
  const edge = r => ({ left: px(r.left), right: px(r.right), top: px(r.top), bottom: px(r.bottom) });
  const plain = e => (e.textContent || e.value || "").replace(/\s+/g, " ").trim();
  const under = r => r.bottom > low + 1 && r.top >= low - 2;
  // One line of a person: the letters of one block, cut at every <br>. A box with display: contents or inline is no block.
  const read = (area, skip) => { const L = []; let br = 0; const w = document.createTreeWalker(area, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n; (n = w.nextNode());) { if (n.nodeType === 1) { if (n.tagName === "BR") br++; continue; }
      const own1 = n.parentElement; if (!n.data.trim() || own1.closest(BTN + ", script, style, option, svg") || skip && skip(n)) continue;
      let h = own1; while (h !== area && /^(inline.*|contents)$/.test(css(h, "display"))) h = h.parentElement;
      const g = document.createRange(); g.selectNodeContents(n); const R = [...g.getClientRects()].filter(r => r.width > 1); if (!R.length || !seen(h) || css(own1, "visibility") !== "visible") continue;
      const last = L[L.length - 1]; if (last && last.h === h && last.br === br) { last.n.push(n); last.R.push(...R); } else L.push({ h, br, n: [n], R }); }
    return L; };
  const text = x => { const e = x.n[0].parentElement, r = { left: Math.min(...x.R.map(r => r.left)), right: Math.max(...x.R.map(r => r.right)), top: Math.min(...x.R.map(r => r.top)), bottom: Math.max(...x.R.map(r => r.bottom)) };
    const tops = []; for (const y of x.R.map(q => (q.top + q.bottom) / 2)) if (!tops.some(t => Math.abs(t - y) < 6)) tops.push(y);
    const upper = x.n.some(n => css(n.parentElement, "textTransform") === "uppercase"), said = x.n.map(n => n.data).join("").replace(/\s+/g, " ").trim();
    return { words: upper ? said.toUpperCase() : said, rows: tops.length, high: px(at(x.h).height), lineHeight: px(num(x.h, "lineHeight")), size: css(e, "fontSize"), weight: css(e, "fontWeight"),
      colours: [...new Set(x.n.map(n => hex(css(n.parentElement, "color"))))], upper, link: !!e.closest("a, [role=link], button"), r: edge(r), lost: lost(r, x.h) }; };
  const all = [...root.querySelectorAll(BTN)].filter(e => seen(e) && under(at(e)) && !(S && S.box.contains(e)));
  const pubs = all.filter(e => /^publish anyway$/i.test(plain(e))), pub = pubs[0];
  let C = null, plainBox = null;
  for (let p = pub && pub.parentElement; p && p !== root && !(S && p.contains(S.box)); p = p.parentElement) {
    if (!read(p).length) continue; plainBox = plainBox || p;
    if (!all.some(b => b !== pub && p.contains(b) && /^cancel$/i.test(plain(b)))) continue;
    C = C || p; if (num(p, "borderTopWidth") > 0) { C = p; break; } }
  C = C || plainBox; mark(C, "card");
  const L = C ? read(C) : [], mine = C ? all.filter(b => C.contains(b)).sort((a, b) => at(a).left - at(b).left) : [];
  if (L[0]) mark(L[0].h, "title"); L.slice(1).forEach((x, i) => { if (x.h !== C && x.h !== L[0].h) mark(x.h, "line" + i); });
  for (const b of mine) mark(b, /^publish/i.test(plain(b)) ? "publish" : /^cancel/i.test(plain(b)) ? "cancel" : "more");
  const button = e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), upper = css(e, "textTransform") === "uppercase";
    const sides = ["Top", "Right", "Bottom", "Left"].map(k => num(e, "border" + k + "Width") > 0 && hex(css(e, "border" + k + "Color")) || "missing"), inked = [e, ...e.querySelectorAll("*")].filter(x => [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
    return { ...edge(at(e)), words: upper ? plain(e).toUpperCase() : plain(e), pad: ["Top", "Right", "Bottom", "Left"].map(k => px(num(e, "padding" + k))).join(" "), size: css(e, "fontSize"), weight: css(e, "fontWeight"), ground: hex(css(e, "backgroundColor")),
      line: [...new Set(sides)].length === 1 ? sides[0] : sides.join(" "), letters: [...new Set(inked.map(x => hex(css(x, "color"))))], corners: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(k => px(num(e, "border" + k + "Radius"))).join(" "), upper, lost: lost(at(e), e) || (r.width ? lost(r, e) : "") }; };
  const others = read(root, n => { if (C && C.contains(n) || S && S.box.contains(n)) return true; const g = document.createRange(); g.selectNodeContents(n); return !under(g.getBoundingClientRect()); });
  const F = others.find(x => /^save a site/i.test(x.n.map(n => n.data).join("").trim())); if (F) mark(F.h, "faint");
  const things = [...root.querySelectorAll("svg, img, input, select, textarea, hr, canvas, video")].filter(e => seen(e) && under(at(e)) && !(C && C.contains(e)) && !(S && S.box.contains(e)) && !e.closest(BTN)).map(e => "<" + e.tagName.toLowerCase() + ">");
  const rest = [...others.map(x => text(x).words), ...all.filter(b => !(C && C.contains(b))).map(b => "[" + plain(b) + "]"), ...things];
  // A box round FAINT: a line, or a ground of its own, between it and the box that holds the tabs too.
  const boxed = h => { const U = []; for (let p = h; p && p !== root && !(S && p.contains(S.box)); p = p.parentElement) U.push(p); let g = U.length ? U[U.length - 1].parentElement : h.parentElement; while (g && !hex(css(g, "backgroundColor"))) g = g.parentElement; const ground = g ? hex(css(g, "backgroundColor")) : "#ffffff";
    for (const p of U) { if (["Top", "Right", "Bottom", "Left"].some(k => num(p, "border" + k + "Width") > 0 && hex(css(p, "border" + k + "Color")))) return "a line " + hex(css(p, "borderTopColor")); const b = hex(css(p, "backgroundColor")); if (b && b !== ground && b !== "#ffffff") return "a ground " + b; if (css(p, "boxShadow") !== "none") return "a shadow"; } return ""; };
  let card = null;
  if (C) { const r = at(C), b = k => num(C, "border" + k + "Width"), first = L[0], T1 = first && at(first.h), low1 = mine.length ? Math.max(...mine.map(e => at(e).bottom)) : r.bottom, E = [C, ...C.querySelectorAll("*")].filter(seen);
    const marks = []; for (const e of E) { const q = at(e), round = num(e, "borderTopLeftRadius") >= Math.min(q.width, q.height) * 0.4 || css(e, "borderTopLeftRadius").endsWith("%");
      if (/^(svg|img)$/i.test(e.tagName)) marks.push(e.tagName.toLowerCase()); else if (!e.closest(BTN) && !plain(e) && q.width <= 20 && q.height <= 20 && round && (hex(css(e, "backgroundColor")) || num(e, "borderTopWidth"))) marks.push("a round mark");
      if (css(e, "display") === "list-item" && (css(e, "listStyleType") !== "none" || css(e, "listStyleImage") !== "none")) marks.push("a list dot");
      for (const s of ["::before", "::after"]) { const c = getComputedStyle(e, s); if (!/^(none|normal)$/.test(c.content) && c.display !== "none" && (c.content !== '""' || hex(c.backgroundColor) && parseFloat(c.width) <= 20)) marks.push("a painted mark " + c.content); } }
    const warm = c => { const m = c.match(/../g).map(v => parseInt(v, 16)); return m[0] > 180 && m[1] > 80 && m[1] < m[0] - 30 && m[2] < m[1] - 40 || m[0] > 245 && m[1] >= m[2] && m[2] < m[0] - 15; };
    const orange = [...new Set(E.flatMap(e => [hex(css(e, "color")), hex(css(e, "backgroundColor")), ...["Top", "Right", "Bottom", "Left"].map(k => num(e, "border" + k + "Width") > 0 ? hex(css(e, "border" + k + "Color")) : "")]).filter(c => c && warm(c.slice(1))))];
    card = { ...edge(r), border: [...new Set(["Top", "Right", "Bottom", "Left"].map(k => b(k) > 0 ? hex(css(C, "border" + k + "Color")) : "none"))].join(" "), widths: ["Top", "Right", "Bottom", "Left"].map(k => px(b(k))).join(" "), corners: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(k => px(num(C, "border" + k + "Radius"))).join(" "),
      inner: { left: first ? px(Math.min(...L.map(x => Math.min(...x.R.map(q => q.left)))) - r.left - b("Left")) : NaN, top: first ? px((first.h === C ? Math.min(...first.R.map(q => q.top)) : T1.top + num(first.h, "paddingTop")) - r.top - b("Top")) : NaN, right: mine.length ? px(r.right - b("Right") - at(mine[mine.length - 1]).right) : NaN, bottom: px(r.bottom - b("Bottom") - low1) }, marks, orange, cards: pubs.length }; }
  const v5 = five(), wide = document.documentElement.scrollWidth - innerWidth, roll = [C || (F && F.h)].filter(Boolean).flatMap(e => upTo(e, root)).find(p => /auto|scroll/.test(css(p, "overflowX")) && p.scrollWidth > p.clientWidth + 1);
  const name = [...document.querySelectorAll("body *")].find(e => seen(e) && !root.contains(e) && own(e) === "Member cover"), a = document.activeElement;
  return { tab: S ? S.tabs.filter(e => ["aria-selected", "aria-pressed", "aria-current"].some(k => /^(true|page)$/.test(e.getAttribute(k) || ""))).map(flat).join() : "no tabs",
    title: L[0] ? text(L[0]) : null, lines: L.slice(1).map(text), buttons: mine.map(button), rest, faint: F ? { ...text(F), box: boxed(F.h) } : null, card, five: v5 ? v5.tabs.map(flat) : [],
    missing: ["Back", "Preview", "Publish", "Save"].filter(n => !topButton(new RegExp("^" + n + "\\b"))), sideways: wide > 1 ? "the page is " + wide + " px wider than the window" : roll ? "a box in the tab scrolls sideways" : "", high: innerHeight,
    old: name && name.scrollWidth > name.clientWidth + 1 && css(name, "display") !== "inline" ? "the funnel name on top is cut (S0:CUT-NAMES-NO-TITLE)" : "", focus: a && a !== document.body ? (T.siteOf(a) || "-") + " " + called(a) : "nothing", rowOpen: !!T.field("East", "Address") };`;

export interface Trial { r: Rig; place: string; width: number; heard: number; faults: string[] }
export const view = (t: Trial) => run<View>(t.r.page, VIEW);
export async function startTrial(place: string, width: number): Promise<Trial> { return { r: await startRig(width), place, width, heard: 0, faults: [] }; }
export const east = (t: Trial) => { const s = t.r.stored("East"); return `${s.on ? "On" : "Off"} ${s.address || "-"} ${s.id || "no ID"}`; };
export const print = (t: Trial, name: string, says: string) => { process.stdout.write(`T280 | ${t.place} | ${t.width} | ${name} | ${says}\n`); };
/** Looks, judges, prints the one line, keeps the faults for the end of the case. */
export async function step(t: Trial, name: string, judge: (v: View, sent: Rig["sent"]) => string[] | Promise<string[]>): Promise<View> {
  await settle(t.r.page); const v = await view(t), sent = t.r.sent.slice(t.heard); t.heard = t.r.sent.length; const bad = await judge(v, sent);
  print(t, name, [v.title?.words ?? "no question", v.lines.map(l => `${l.words} (${l.rows} x ${l.lineHeight}, ${l.high} high)`).join(" / ") || "no lines", v.buttons.map(b => b.words).join(", ") || "no buttons", N(v.rest).slice(0, 400),
    sent.map(s => `${s.method} …${s.path.slice(-16)} -> ${s.status || "waiting"}`).join("; ") || "nothing sent", "East " + east(t), bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  t.faults.push(...bad.map(x => `${name}: ${x}`)); return v;
}
const nap = (t: Trial, ms: number) => t.r.page.waitForTimeout(ms);
/** The row's own Save, pressed by the test; then ASK is waited for until it is seen. */
export async function pressSave(t: Trial): Promise<void> {
  const p = t.r.page; await open(p, "East"); check(await see(p, 'T234.mark(T234.button("East", "Save"), "save")'), "SET-UP: Save in East's row", await words(p));
  await p.locator("[data-t234-save]").click(); for (const end = Date.now() + 8000; Date.now() < end;) { if ((await view(t)).card) { await nap(t, 300); await settle(p); return; } await nap(t, 100); }
  check(false, "ASK after East's Save", await words(p));
}
/** Presses a button of ASK; twice: two clicks in one task of the page. Waits until ASK is gone and every write answered, then 1.2 s of quiet. */
export async function pressAsk(t: Trial, which: "cancel" | "publish", twice = false): Promise<void> {
  const p = t.r.page; await view(t); const it = p.locator(`[data-t280=${which}]`); check(await it.count() === 1, `one ${which} in ASK`, await words(p));
  if (twice) await it.evaluate((e: any) => { e.click(); e.click(); }); else await it.click();
  let was = "", still = Date.now();
  for (const end = Date.now() + 12_000; Date.now() < end; await nap(t, 100)) { const L = t.r.sent.map(s => s.status), now = N([L, !!(await view(t)).card]); if (now !== was) { was = now; still = Date.now(); }
    if (L.every(Boolean) && now.endsWith("false]") && Date.now() - still > 1200) break; }
  await settle(p);
}
/** The answer to East's first Save brings 6, 9 and 10. The page's own PUT must say the same; used() tells whether it was handed over. */
export async function findings(t: Trial): Promise<{ used(): string }> {
  const w = t.r.w, path = `/api/admin/leadgen/quotes/${w.id}/activation/east`, mine = { enabled: true, slug: "next", settings_overrides: { ga4_measurement_id: "G-OLD" } };
  const a = await w.kit.ask(path, { method: "PUT", headers: { "content-type": "application/json" }, body: N(mine) }), raw = await a.text(); check(a.status === 200, "SET-UP: East's first PUT", `${a.status} ${raw.slice(0, 300)}`);
  const all = JSON.parse(raw), list = all.activation_preflight?.problems ?? all.data?.activation_preflight?.problems; check(Array.isArray(list), "SET-UP: activation_preflight.problems in the answer", raw.slice(0, 400)); list.push(...THREE);
  const headers: Record<string, string> = { "content-type": "application/json" }, tag = a.headers.get("etag"); if (tag) headers.etag = tag;
  let used = "no PUT of the page came";
  w.kit.rule.refuse = (q: { method: string; path: string; body: string | null }) => {
    if (q.method !== "PUT" || !/\/activation\/east(\?|$)/.test(q.path)) return null;
    let b: any = null; try { b = JSON.parse(q.body ?? ""); } catch { /* used says it */ }
    if ((b?.enabled !== true && b?.enabled !== 1) || b?.slug !== "next" || b?.settings_overrides?.ga4_measurement_id !== "G-OLD") { used = "the page's PUT says something else: " + String(q.body).slice(0, 300); return null; }
    w.kit.rule.refuse = null; used = ""; return new Response(N(all), { status: 200, headers });
  };
  return { used: () => used };
}

// ---- THE MEASURES. Every one says its rule.
export const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Clear", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
export const NOT_HERE = { Layout: "Launch arranges sites. No part of a section is opened here.", "Side panel": "No part or section settings are opened.", Canvas: "No drawing of a section stands on this screen." };
export interface Finding { rule: Rule; says: string }
const near = (a: number, b: number, by = 0.6) => Math.abs(a - b) <= by;
const count = (L: string[], x: string) => L.filter(y => y === x).length;
/** Words of ASK: wanted lines in this order (findings among themselves in any), each once, nothing else. */
export function askWords(v: View, want: string[]): Finding[] {
  const out: Finding[] = [], f = (rule: Rule, says: string) => { out.push({ rule, says }); }, L = v.lines.map(l => l.words);
  if (!v.card) return RULES.filter(r => r !== "Funnel editor").map(rule => ({ rule, says: "no question stands there" }));
  if (v.title?.words !== TITLE) f("Words", `the title is ${N(v.title?.words)} instead of ${N(TITLE)}`);
  for (const x of want) { const n = count(L, x); if (!n) f("Words", `the line ${N(x)} is missing among ${N(L)}`); if (n > 1) f("One place", `the line ${N(x)} stands ${n} times`); }
  for (const x of L) if (!want.includes(x)) f("Words", `a line that doesn't belong there: ${N(x)}`);
  const fixed = want.filter(x => x !== LINE9 && x !== LINE10), have = L.filter(x => want.includes(x)); if (fixed.every(x => L.includes(x)) && N(have.slice(0, fixed.length)) !== N(fixed)) f("Words", `the lines stand in the order ${N(have)}`);
  if (/old finding|opening lander/i.test([v.title?.words, ...L].join(" "))) f("Words", "‘Old finding’ or the finding that isn't about this change is in the question");
  if (v.card.cards !== 1) f("One place", `Publish anyway stands ${v.card.cards} times`);
  for (const x of new Set(v.rest)) f(x === FAINT ? "One place" : "Words", `beside the question stands ${N(x)}, ${count(v.rest, x)} times`);
  const B = v.buttons.map(b => b.words); if (N(B) !== N(["Cancel", "Publish anyway"])) f("Controls", `the buttons from left to right are ${N(B)} instead of Cancel, Publish anyway`);
  if (v.tab && v.tab !== "Live funnel") f("Clear", `the question stands under the tab ${v.tab}`);
  return out;
}
function frame(v: View): Finding[] {
  const out: Finding[] = [], f = (rule: Rule, says: string) => { out.push({ rule, says }); };
  if (v.five.join() !== "Screens,Look,Logic,Data,Launch") f("Funnel editor", "the tabs are " + v.five.join(", ")); if (v.missing.length) f("Funnel editor", "not there on top: " + v.missing.join(", "));
  if (v.sideways) f("Phone and computer", v.sideways); return out;
}
export function askDesign(v: View, want: string[], foreign: string[]): Finding[] {
  const out = [...frame(v), ...askWords(v, want)], f = (rule: Rule, says: string) => { out.push({ rule, says }); }, c = v.card; if (!c) return out;
  for (const x of foreign) f("Words", "a word of browser or server: " + x);
  if ([v.title, ...v.lines, ...v.buttons].some(x => x?.upper)) f("Words", "capitals: " + N([v.title, ...v.lines, ...v.buttons].filter(x => x?.upper).map(x => x!.words)));
  const T = v.title?.words ?? ""; if (!/Member cover/.test(T) || !/\bEast\b/.test(T) || !/\?$/.test(T)) f("Clear", `the title doesn't ask what goes live where: ${N(T)}`);
  // the card
  const wide = c.right - c.left; if (wide > 660.6) f("Look", `the card is ${wide} wide, at most 660`);
  if (c.border !== "#e1e6ee" || /\b0\b/.test(c.widths)) f("Look", `the card's line is ${c.border} (${c.widths}) instead of #e1e6ee`); if (c.corners !== "9 9 9 9") f("Look", `the card's corners are ${c.corners} instead of 9`);
  for (const [k, n] of Object.entries(c.inner)) if (!near(n, 12, 1)) f("Look", `inside the card ${k} there are ${n} px instead of 12`);
  if (c.marks.length) f("Look", "marks in the card: " + N(c.marks)); if (c.orange.length) f("Look", "orange in the card: " + c.orange.join(", "));
  if (v.title && (v.title.size !== "13px" || v.title.weight !== "700")) f("Look", `the title is ${v.title.size} ${v.title.weight} instead of 13px 700`);
  for (const l of [v.title, ...v.lines]) if (l && l.colours.join() !== "#1a1f36") f("Look", `${N(l.words)} is ${l.colours.join(", ")} instead of #1a1f36`);
  for (const l of v.lines) if (l.size !== "11.5px" || !near(l.lineHeight, 17, 0.3)) f("Look", `${N(l.words)} is ${l.size}/${l.lineHeight} instead of 11.5/17`);
  const all = [v.title, ...v.lines].filter(Boolean) as Text[];
  all.forEach((l, i) => { if (l.lost) f("Phone and computer", `${N(l.words)} isn't whole: ${l.lost}`); if (l.r.left < c.left - 0.5 || l.r.right > c.right + 0.5 || l.r.bottom > c.bottom + 0.5) f("Phone and computer", `${N(l.words)} runs out of the card (${l.r.left} to ${l.r.right} of ${c.left} to ${c.right})`);
    const next = all[i + 1]; if (next && next.r.top < l.r.bottom - 3) f("Phone and computer", `${N(next.words)} doesn't stand on a line of its own under ${N(l.words)}`); });
  // the buttons
  const B = v.buttons, ink = { Cancel: "#ffffff", "Publish anyway": "#1b3a5c" } as Record<string, string>;
  for (const b of B) { if (b.pad !== "5 12 5 12") f("Controls", `${b.words} has ${b.pad} inside instead of 5 x 12`); if (b.size !== "11.5px" || b.weight !== "600") f("Look", `${b.words} is ${b.weight} ${b.size} instead of 600 11.5px`);
    if (b.corners !== "7 7 7 7") f("Look", `${b.words} has the corners ${b.corners} instead of 7`); if (ink[b.words] && b.ground !== ink[b.words]) f("Look", `${b.words} is ${b.ground || "without a ground"} instead of ${ink[b.words]}`);
    if (b.words === "Cancel" && b.line !== "#e4e8ef") f("Look", `the line of Cancel is ${b.line} instead of #e4e8ef`);
    // Navy to its edge: the same navy on all four sides, or no line at all.
    if (b.words === "Publish anyway" && b.line !== "#1b3a5c" && b.line !== "missing") f("Look", `the line of Publish anyway is ${b.line} instead of #1b3a5c or none`);
    if (b.words === "Publish anyway" && b.letters.join() !== "#ffffff") f("Look", `the letters of Publish anyway are ${b.letters.join(", ") || "without a colour"} instead of #ffffff`); if (b.lost) f("Phone and computer", `${b.words} isn't whole: ${b.lost}`); }
  if (B.length > 1) { const [a, b] = B.slice(-2) as [Button, Button]; if (!near(b.left - a.right, 6)) f("Controls", `the buttons stand ${Math.round((b.left - a.right) * 10) / 10} px apart instead of 6`); if (!near(a.top, b.top, 1) || !near(a.bottom, b.bottom, 1)) f("Phone and computer", `the buttons aren't in one row: ${a.top}-${a.bottom}, ${b.top}-${b.bottom}`); }
  if (B.length && all.length && Math.min(...B.map(b => b.top)) < Math.max(...all.map(l => l.r.bottom)) - 1) f("Controls", "the buttons don't stand under the lines");
  if (c.bottom > v.high) f("Minimal", `the question ends at ${c.bottom}, the window at ${v.high}`);
  return out;
}
/** The empty tab: FAINT and nothing else. */
export function emptyWords(v: View): Finding[] {
  const out: Finding[] = [], n = count(v.rest, FAINT);
  if (v.card) out.push({ rule: "Words", says: "a question stands there" }); if (!n) out.push({ rule: "Words", says: `${N(FAINT)} is missing, there stands ${N(v.rest)}` }); if (n > 1) out.push({ rule: "One place", says: `${N(FAINT)} stands ${n} times` });
  for (const x of v.rest) if (x !== FAINT) out.push({ rule: /^[[<]/.test(x) ? "Controls" : "Words", says: `under the tabs stands ${N(x)}` }); return out;
}
export function emptyDesign(v: View): Finding[] {
  const out = [...frame(v), ...emptyWords(v)], f = (rule: Rule, says: string) => { out.push({ rule, says }); }, e = v.faint; if (!e) return [...out, { rule: "Look", says: "no line there to measure" }];
  const is = `${e.weight} ${e.size}/${e.lineHeight} ${e.colours.join(", ")}`; if (e.weight !== "400" || e.size !== "11.5px" || !near(e.lineHeight, 17, 0.3) || e.colours.join() !== "#6b7486") f("Look", `the line is ${is} instead of 400 11.5/17 #6b7486`);
  if (e.box) f("Look", "a box round the line: " + e.box); if (e.link) f("Controls", "the line is a link or a button"); if (e.upper) f("Words", "capitals: " + e.words);
  if (!/save a site/i.test(e.words) || !/publish/i.test(e.words)) f("Clear", `the line doesn't say what to do: ${N(e.words)}`); if (e.r.bottom > v.high) f("Minimal", `the line ends at ${e.r.bottom}, the window at ${v.high}`);
  if (e.lost) f("Phone and computer", "the line isn't whole: " + e.lost); return out;
}

// ---- THE PLANTED FAULTS, through what the reader found: C the card, H its title, L its lines, CA and PU the buttons, F FAINT.
export const HANDS = `const Q = n => document.querySelector('[data-t280="' + n + '"]'), C = Q("card"), H = Q("title"), L = [...document.querySelectorAll('[data-t280^="line"]')], CA = Q("cancel"), PU = Q("publish"), F = Q("faint");
  const nodes = e => { const N = [], w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentElement.closest("button, [role=button]")) N.push(n); return N; };
  const say = (n, to) => { if (!n) throw new Error("no words to change"); const was = n.data; n.data = to(was); UNDO.push(() => { n.data = was; }); };
  const add = (where, how, tag, text) => { if (!where) throw new Error("nothing to stand beside"); const e = make(tag, "", text); where[how](e); UNDO.push(() => e.remove()); };
  const last = L[L.length - 1], address = C && (nodes(C).find(n => /https:/.test(n.data)) || nodes(C)[1]);`;
export type Fault = [rule: Rule, what: string, code: string];
const LIGHT = "a light line round Publish anyway";
export const ASK_FAULTS: Fault[] = [
  ["Funnel editor", "the tab Logic hidden", `put(five().tabs[2], { display: "none" })`],
  ["Words", "a line missing", `put(last, { display: "none" })`],
  ["One place", "FAINT beside the card", `add(C, "after", "div", ${N(FAINT)})`],
  ["Words", "a full stop behind the address", `say(address, s => s.trimEnd() + ".")`],
  ["Words", "‘Old finding’ in front of a line", `say(nodes(last)[0], s => "Old finding on a live funnel: " + s)`],
  ["Words", "‘Then’ above the card", `add(C, "before", "div", "Then")`],
  ["Words", "the title in capitals", `put(H, { "text-transform": "uppercase" })`],
  ["Controls", "the buttons changed over", `const a = at(CA), b = at(PU), l = Math.min(a.left, b.left), r = Math.max(a.right, b.right); if (a.left < b.left) { by(CA, r - a.right, 0); by(PU, l - b.left, 0); } else { by(CA, l - a.left, 0); by(PU, r - b.right, 0); }`],
  ["Controls", "Cancel 4 px too far away", `by(CA, -4, 0)`],
  ["Controls", "Publish anyway 9 x 20 inside", `put(PU, { padding: "9px 20px" })`],
  ["Look", "the card 700 wide", `put(C, { width: "700px", "max-width": "none", "box-sizing": "border-box" })`],
  ["Look", "an orange line", `put(C, { border: "2px solid #f59e0c" })`],
  ["Look", "corners 3", `put(C, { "border-radius": "3px" })`],
  ["Look", "20 inside", `put(C, { padding: "20px" })`],
  ["Look", "a round mark in front of a line", `const e = make("i", "display:inline-block;width:6px;height:6px;border-radius:50%;background:#1b3a5c"); last.prepend(e); UNDO.push(() => e.remove())`],
  ["Look", "a line 14/22 in grey", `paint(last, { "font-size": "14px", "line-height": "22px", color: "#888888" })`],
  ["Look", "Publish anyway green, corners 2", `put(PU, { "background-color": "#1a7f37", "border-radius": "2px" })`],
  ["Look", LIGHT, `put(PU, { border: "1px solid #e4e8ef" })`],
  ["Minimal", "the card 3000 px further down", `by(C, 0, 3000)`],
  ["Clear", "a title that doesn't say what goes live", `say(nodes(H)[0], () => "Sure?")`],
  ["Phone and computer", "a line that runs out of the card", `put(last, { "white-space": "nowrap", width: "max-content", "max-width": "none", "padding-left": "1300px" })`],
  ["Phone and computer", "Publish anyway in a second row", `by(PU, 0, 40)`],
  ["Phone and computer", "a box over the title", `const r = at(H), e = make("div", "position:fixed;z-index:99999;background:#cccccc;left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px"); document.body.append(e); UNDO.push(() => e.remove())`],
];
/** A line twice: seen under One place on the finished page; before the build no line is a wanted one, so there it is a line more. */
export const TWICE = `twin(last)`;
export const EMPTY_FAULTS: Fault[] = [
  ["Funnel editor", "the tab Logic hidden", `put(five().tabs[2], { display: "none" })`],
  ["One place", "FAINT twice", `twin(F)`],
  ["Words", "‘Then’ above it", `add(F, "before", "div", "Then")`],
  ["Controls", "a button beside it", `add(F, "after", "button", "Publish")`],
  ["Look", "FAINT bold and black", `paint(F, { color: "#000000", "font-weight": "700" })`],
  ["Look", "a box round it", `put(F, { border: "1px solid #e1e6ee" })`],
  ["Minimal", "FAINT 3000 px further down", `by(F, 0, 3000)`],
  ["Clear", "a line that doesn't say what to do", `say(nodes(F)[0], () => "Save a site.")`],
  ["Phone and computer", "FAINT pushed out of the window", `by(F, innerWidth - 40, 0)`],
];
/** The form the order asks for; noteFault of dyn-t260 writes another one, noteBreak of cms-design overwrites the file of a second process. */
export function noteRed(rule: string, screen: string, width: number, what: string, says: string): void {
  const dir = process.env.DESIGN_PICS; if (!dir) return; mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `${rule} | ${screen} ${width}: ${what} | red: ${says.replace(/\s+/g, " ")}\n`);
}
/** Plants each fault in what stands there, looks with the same measure, takes it out. Never throws. */
export async function plantAll(t: Trial, screen: string, faults: Fault[], look: (v: View) => Finding[]): Promise<void> {
  const p = t.r.page, clean = look(await view(t)); if (clean.length) print(t, screen, `the page isn't right by itself (${clean.length} findings), the faults are planted all the same`);
  for (const [rule, what, code] of faults) {
    let red: Finding | undefined, broke = ""; const ORDER = /^the buttons from left to right/;
    try { await view(t); await run(p, `{ ${HANDS} ${code}; } return true;`); await settle(p); const now = look(await view(t)); red = now.find(f => f.rule === rule && !clean.some(c => c.rule === rule && c.says === f.says));
      // Where they stand the wrong way round already (the version before), changing them over makes them right: the measure must see that.
      const wrong = clean.find(c => ORDER.test(c.says)); if (what === "the buttons changed over" && wrong) red = now.some(f => ORDER.test(f.says)) ? undefined : { rule, says: `${wrong.says} (so the page had it; changed over, the finding was gone)` };
      // The light line: only its own finding counts. Where the version before has that very line already, planting it changes nothing: that is said.
      if (what === LIGHT) { const L = now.find(f => /^the line of Publish anyway is #e4e8ef /.test(f.says)); red = L && { rule: L.rule, says: L.says + (clean.some(c => c.says === L.says) ? " (so the page had it already)" : "") }; } } catch (e) { broke = String(e).split("\n")[0]!.slice(0, 200); }
    await run(p, "return undo()").catch(e => { broke += " undo: " + String(e).slice(0, 120); }); await settle(p);
    if (red) { noteRed(rule, screen, t.width, what, red.says); print(t, `${screen}, planted: ${what}`, `${rule} | red: ${red.says}`.slice(0, 300)); }
    else { t.faults.push(`${rule} ${screen} ${t.width} doesn't see: ${what}${broke && "; " + broke}`); print(t, `${screen}, planted: ${what}`, `${rule} | NOT SEEN ${broke}`); }
  }
  const after = look(await view(t)); if (N(after) !== N(clean)) t.faults.push(`${screen}: the planted faults weren't taken out: ${N(after.slice(0, 3))}`);
}
