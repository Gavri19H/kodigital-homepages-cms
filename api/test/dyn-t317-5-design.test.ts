// @ts-nocheck -- the measures run inside the page, and this build has no DOM types.
// T317.1: the side panel of a Grid and a Group. Every setting's line, the design rules, the pictures, and one planted fault per rule.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { plant } from "./helpers/dyn-t304-design";
import { canvas, inWorld, js, openText, pick, reload, row, save, text, UNITS, WIDTHS, type World } from "./helpers/dyn-t304-rows";
import { settle } from "./helpers/dyn-t304-pieces";
import { find, says as told } from "./helpers/dyn-t317-table";
import type { Page } from "./helpers/t39-stage";

const N = JSON.stringify, SIDE = ".studio-cell-inspector", T = { timeout: 280_000 }, say = (s: string) => process.stdout.write(s + "\n");
const TILES = ["one", "two", "three", "four", "five", "six"].map(n => `Tile ${n} of this grid`);
const GRID = { type: "GridContainer", question_id: "p_grid", props: {}, children: TILES.map((t, i) => text("p_tile" + i, t)) };
const GROUP = { type: "Stack", question_id: "p_group", props: {}, children: ["First line of the group", "Second line of the group"].map((t, i) => text("p_line" + i, t)) };
const PHONES = "Columns on phones", APPEAR = "Tiles appear";
/** Names the order itself gives, longer than three words: printed, not held against the panel. */
const LONG = ["Sit on a corner of the part above", "Text colour on the card"];
interface Line { name: string; left: number; right: number; top: number; cut: string; dot: string; reset: string }

/** Every setting's name in sight, with what stands in its line. */
const LINES = `(() => { const T = T304, side = T.side(), panel = T.box(side), out = [], clear = c => /^transparent$|^rgba\\(.*, 0\\)$|\\/ 0\\)$/.test(c);
  const all = [...side.querySelectorAll("*")].filter(x => x.checkVisibility({ visibilityProperty: true, opacityProperty: true })), own = x => [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("").trim();
  const dots = []; for (const x of all) { const b = x.getBoundingClientRect(), s = getComputedStyle(x);
    if (b.width >= 3 && b.width <= 12 && Math.abs(b.width - b.height) <= 1.5 && !clear(s.backgroundColor) && (parseFloat(s.borderTopLeftRadius) >= b.width / 2 - 1 || /%/.test(s.borderTopLeftRadius))) dots.push([b.left, b.right, (b.top + b.bottom) / 2]);
    if (/^[\\u2022\\u25CF\\u00B7]$/.test(own(x))) dots.push([b.left, b.right, (b.top + b.bottom) / 2]);
    const q = getComputedStyle(x, "::before"), w = parseFloat(q.width); if (q.content !== "none" && q.content !== "normal" && w >= 3 && w <= 12 && !clear(q.backgroundColor)) dots.push([b.left, b.left + w, (b.top + b.bottom) / 2]); }
  const resets = all.filter(x => own(x) === "Reset" || x.matches("button, [role=button]") && /^Reset\\b/.test(x.getAttribute("aria-label") || x.title || "")).map(x => x.getBoundingClientRect());
  for (const e of T.names()) { const name = T.own(e), n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()); if (!name || !n || !T.seen(e)) continue;
    const r = document.createRange(); r.selectNodeContents(n); const t = r.getBoundingClientRect(), mid = (t.top + t.bottom) / 2, rows = new Set([...r.getClientRects()].map(x => Math.round(x.top))).size;
    let cut = ""; for (let x = e, i = 0; x && x !== side && i < 3; x = x.parentElement, i++) if (x.scrollWidth > x.clientWidth + 1 && x.clientWidth && getComputedStyle(x).overflowX !== "visible") cut = "cut";
    if (t.left < panel.left - 1 || t.right > Math.min(panel.right, innerWidth) + 1) cut = "cut"; if (!cut) cut = rows > 1 ? rows + " lines" : "whole";
    const near = dots.filter(d => Math.abs(d[2] - mid) <= 8), before = near.some(d => d[1] <= t.left + 1 && t.left - d[1] <= 16), after = near.some(d => d[0] >= t.right - 1 && d[0] - t.right <= 16);
    const z = resets.find(b => Math.abs((b.top + b.bottom) / 2 - mid) <= 10), under = resets.find(b => b.top > t.bottom - 2 && b.bottom < T.area(e).bottom + 1);
    out.push({ name, left: Math.round(t.left - panel.left), right: Math.round(t.right - panel.left), top: Math.round(t.top), cut, dot: before ? "dot before" : after ? "dot after" : "no dot", reset: z ? (z.left >= t.right ? "Reset at " + Math.round(z.right - panel.left) + " of " + Math.round(panel.width) : "Reset before the name") : under ? "Reset below" : "no Reset" }); }
  return out; })()`;
const eyes = (p: Page) => row(p, "No such setting"); // puts the reader into the page
async function lines(p: Page): Promise<Line[]> { await eyes(p); return js(p, LINES); }
/** A stored value: the dot before the name and Reset at the right of the same line. Nothing stored: neither. */
function lineFaults(rows: Line[], stored: string[], screen: string): string[] {
  const out = stored.filter(s => !rows.some(r => r.name === s)).map(s => `${screen}: ‘${s}’ has a stored value and isn't in sight`);
  for (const r of rows) { const set = stored.includes(r.name), right = set ? r.dot === "dot before" && r.reset.startsWith("Reset at") : r.dot === "no dot" && r.reset === "no Reset";
    if (!right) out.push(`${screen}: ‘${r.name}’ ${set ? "has a stored value" : "has nothing stored"} and shows ${r.dot}, ${r.reset}`); }
  return out; }

/** What breaks a design rule on these rows: "<Rule>: <what is seen>". */
async function faults(p: Page, names: string[], stored: string[] = []): Promise<string[]> {
  const out: string[] = [], rows = []; for (const name of names) rows.push(await row(p, name));
  rows.forEach((r, i) => { const name = names[i]!; if (r.times !== 1 || r.controls !== 1) out.push(`One place: ‘${name}’ stands ${r.times} times and has ${r.controls} controls`);
    for (const c of r.all) if ((c.kind === "bar" || c.kind === "list") && c.picked.length !== 1) out.push(`Controls: ‘${name}’ shows ${c.picked.length} choices as picked (${c.picked.join(", ")})`);
    if (r.boxes && r.choices.length && ![...UNITS, "Custom", "Own value"].includes(r.picked)) out.push(`Minimal: ‘${name}’ has ${r.boxes} boxes in sight while ‘${r.picked}’ is picked`);
    for (const c of r.choices) if (c.split(/\s+/).length > 3) out.push(`Words: ‘${c}’ under ‘${name}’ has more than three words`); });
  for (const set of [true, false]) { const some = rows.map((r, i) => ({ name: names[i]!, left: r.left })).filter(r => stored.includes(r.name) === set), lefts = some.map(r => r.left).sort((a, b) => a - b), usual = lefts[Math.floor(lefts.length / 2)]!;
    if (some.length > 1) for (const r of some) if (Math.abs(r.left - usual) > 1) out.push(`Layout: ‘${r.name}’ stands ${Math.round(r.left - usual)} px off the left edge of the others`); }
  out.push(...await js<string[]>(p, `(() => { const out = [], T = T304, long = ${N(LONG)}, panel = T.box(T.side());
    for (const e of T.names()) if (T.own(e).split(/\\s+/).length > 3 && !long.includes(T.own(e))) out.push("Words: the name ‘" + T.own(e) + "’ has more than three words");
    for (const name of ${N(names)}) { const at = T.named(name)[0]; if (!at) continue; const s = getComputedStyle(at); if (Math.abs(parseFloat(s.fontSize) - 10.5) > .5 || s.fontWeight !== "600") out.push("Look: the name ‘" + name + "’ is " + s.fontSize + " / " + s.fontWeight);
      for (const c of T.row(name).all) { if (c.kind === "other") continue; const e = document.querySelector('[data-t304-at="' + c.id + '"]'), items = c.kind === "bar" ? [...e.children].filter(x => T.seen(x) && T.text(x)) : [e], want = c.kind === "bar" ? 10.5 : 11.5;
        for (const x of items) { const st = getComputedStyle(x), r = T.box(x), says = c.kind === "bar" ? T.text(x) : c.kind;
          if (Math.abs(parseFloat(st.fontSize) - want) > .5 || !/Inter/.test(st.fontFamily)) out.push("Look: ‘" + says + "’ under ‘" + name + "’ is " + st.fontSize + " in " + st.fontFamily.split(",")[0]);
          if (!x.matches("input, select") && x.scrollWidth > x.clientWidth + 1) out.push("Phone and computer: ‘" + says + "’ under ‘" + name + "’ is cut");
          if (r.left < panel.left || r.right > Math.min(panel.right, innerWidth) + 1) out.push("Phone and computer: ‘" + says + "’ under ‘" + name + "’ leaves the panel"); }
        if (new Set(items.map(x => Math.round(T.box(x).top))).size > 1) out.push("Phone and computer: the choices under ‘" + name + "’ break into a second row"); } }
    return out; })()`)); return out; }

/** The design check of the CMS on each row; what it says about the rest of the panel is printed only. */
async function judged(p: Page, names: string[], screen: string): Promise<string[]> {
  const mine: string[] = []; await eyes(p); for (const name of names) { if (!await js(p, `T304.mark(${N(name)})`)) { mine.push(`${name} isn't there`); continue; }
    for (const f of await judge(p, { root: `[data-t304-row="${name}"]`, panelSpacing: true })) mine.push(`${name} | ${f.rule}: ${f.says}`); }
  for (const f of (await judge(p, { root: SIDE, panelSpacing: true })).filter(f => !mine.some(m => m.endsWith(`${f.rule}: ${f.says}`))).slice(0, 15)) say(`T317 PANEL | ${screen} | ${f.rule}: ${f.says}`);
  return mine; }

/** Tiles beside each other in the canvas, against the picked word of ‘Columns on phones’. */
async function columnsAreTrue(p: Page, rule: string): Promise<string[]> { await settle(p); const r = await row(p, PHONES);
  const drawn = await js<number>(p, `(() => { const at = ${N(TILES)}.map(t => T304.leaf(t)[0]).filter(Boolean).map(e => Math.round(T304.box(e).top)); return at.filter(y => Math.abs(y - at[0]) <= 2).length; })()`);
  return String(drawn) === r.picked ? [] : [`${rule}: ‘${PHONES}’ says ‘${r.picked}’, the canvas draws ${drawn}`]; }

/** Presses a word in a setting's own line or block: a bar and a list as T304 does, a colour by its spoken name or its box. */
async function choose(p: Page, name: string, word: string) { await eyes(p); const r = await row(p, name); if (r.all.some(c => c.kind === "bar" || c.kind === "list") && r.choices.includes(word)) return pick(p, name, word);
  const at = await js<{ id: string; how: string; html: string }>(p, `(() => { const T = T304, n = T.named(${N(name)})[0], a = T.area(n), all = [...T.side().querySelectorAll("button, [role=radio], [role=option], input, select, label")].filter(e => { if (!T.seen(e)) return false; const b = T.box(e), y = (b.top + b.bottom) / 2; return y > a.top && y < a.bottom; });
    const said = e => [T.text(e), e.getAttribute("aria-label"), e.title, e.value], hit = all.find(e => said(e).some(s => s && (s === ${N(word)} || s.endsWith(${N(" " + word)}) || s.endsWith(${N(": " + word)})))), hex = all.find(e => e.matches("input") && (e.type === "color" || /^#/.test(e.value || e.placeholder)));
    return { id: hit ? T.tag(hit) : hex ? T.tag(hex) : "", how: hit ? "click" : "hex", html: all.map(e => e.tagName + "." + (e.type || "") + " " + said(e).join("~")).join(" ; ") }; })()`);
  if (!at.id) throw new Error(`‘${name}’ has nothing to press for ‘${word}’: ${at.html.slice(0, 900)}`); const it = p.locator(`[data-t304-at="${at.id}"]`); if (at.how === "click") await it.click(); else { await it.fill("#1b6e5a"); await it.dispatchEvent("change"); } }
async function set(p: Page, name: string, want: (offered: string[], now: string) => string) { await find(p, name); const s = await told(p, name), word = want(s.offered, s.word); say(`T317 SET | ${name} | ${s.word} -> ${word} | ${s.offered.join(" / ")}`); await choose(p, name, word); await p.waitForTimeout(500); await settle(p); }
const namesOf = async (p: Page) => [...new Set((await lines(p)).map(l => l.name))];
const another = (offered: string[], now: string) => offered.filter(o => o !== now && !/^(none|no|not set|no card|theme|default|auto|inherit|automatic|own.*|custom.*)$/i.test(o)).pop() ?? offered.filter(o => o !== now).pop()!;
/** Sets the Grid's and the Group's values by hand and saves them; gives back the stored settings of the Group. */
async function store(w: World, p: Page, wrong: string[]): Promise<string[]> {
  await openText(w, "p_grid"); await set(p, PHONES, () => "2"); await openText(w, "p_grid", "Animation"); await set(p, APPEAR, () => "One by one");
  const kept: string[] = [], ground = "Background"; await openText(w, "p_group");
  try { await find(p, ground); const was = await told(p, ground), words = was.offered.filter(o => o !== was.word && !/^(none|not set)$/i.test(o)).sort((a, b) => Number(/card/i.test(b)) - Number(/card/i.test(a))); let names: string[] = [];
    for (const word of words) { await set(p, ground, () => word); names = await namesOf(p); say(`T317 NAMES | group, ‘${ground}’ ${word} | ${names.join(" / ")}`); if (names.includes("Strength")) break; }
    kept.push(ground); const ink = names.find(n => /^text colou?r/i.test(n)); for (const name of ["Strength", ink ?? "Text colour on the card"]) { await set(p, name, another); kept.push(name); } } catch (e) { wrong.push(`store: ${String(e).slice(0, 900)}`); }
  expect(await save(w)).toBe(200); say(`T317 STORED | ${N(w.part("p_grid"))} | ${N(w.part("p_group"))}`); await reload(w, "p_grid"); return kept; }
async function rest(p: Page) { await js(p, `document.activeElement?.blur()`); await p.mouse.move(2, 2); await eyes(p); await js(p, `(() => { const n = T304.names()[0]; if (innerWidth < 900) { n?.scrollIntoView({ block: "start" }); scrollBy(0, -110); } else T304.side().scrollTop = 0; })()`); await settle(p); await p.waitForTimeout(250); }

interface Seen { design: string[]; line: string[] }
const cache: Record<number, Promise<Seen>> = {};
const collect = (width: number): Promise<Seen> => cache[width] ??= (async () => { const design: string[] = [], line: string[] = [];
  await inWorld(width, {}, [GRID, GROUP], async (w, p) => { const group = await store(w, p, design); let longest = { name: "", id: "", tab: "" };
    for (const [id, tab, screen, stored] of [["p_grid", "Style", "panel-style", [PHONES]], ["p_grid", "Animation", "panel-animation", [APPEAR]], ["p_group", "Style", "panel-style-group", group], ["p_group", "Animation", "panel-animation-group", []]] as [string, string, string, string[]][]) {
      const at = `${screen} ${width}`; await openText(w, id, tab); for (const s of stored) await find(p, s).catch(e => design.push(`${at}: ${String(e).slice(0, 160)}`)); await rest(p); await picture(p, screen);
      const all = await lines(p); for (const l of all) { say(`T317 ROW | ${at} | ${l.name} | left ${l.left} | right ${l.right} | ${l.cut} | ${l.dot} | ${l.reset} | ${stored.includes(l.name) ? "stored" : "not stored"}`); if (l.cut !== "whole") design.push(`${at}: the name ‘${l.name}’ is ${l.cut}`); if (l.name.length > longest.name.length) longest = { name: l.name, id, tab }; }
      line.push(...lineFaults(all, stored, at)); const names = [...new Set(all.map(l => l.name))]; design.push(...(await faults(p, names, stored)).map(f => `${at}: ${f}`), ...(await judged(p, names, at)).map(f => `${at}: ${f}`)); }
    await openText(w, "p_grid"); await rest(p); const other = `[data-t304-at="${await js<string>(p, `T304.segmentOf(${N(PHONES)}, "3")`)}"]`; await p.locator(other).hover(); await p.waitForTimeout(250); await picture(p, "states/pointed"); design.push(...(await faults(p, [PHONES])).map(f => `pointed at ${width}: ${f}`)); await rest(p);
    await js(p, `[...T304.side().querySelectorAll("button, [role=tab]")].find(e => T304.seen(e) && T304.text(e) === "Style").focus()`); let ring = "";
    for (let i = 0; i < 80 && !ring; i++) { await p.keyboard.press("Tab"); ring = await js<string>(p, `(() => { const e = document.activeElement, at = T304.named(${N(PHONES)})[0]; if (!e || !T304.side().contains(e) || !at || !e.matches("button, input, select, [role=radio]") || T304.text(e) === "Reset") return ""; const a = T304.area(at), b = T304.box(e), y = (b.top + b.bottom) / 2; if (y <= a.top || y >= a.bottom) return ""; const s = getComputedStyle(e); return (T304.text(e) || e.tagName) + " | outline " + s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor + " | shadow " + s.boxShadow; })()`); }
    say(`T317 RING | ${width} | ${ring || "never reached"}`); if (!ring) design.push(`by Tab at ${width}: ‘${PHONES}’ is never reached`); else if (/outline none/.test(ring) && /shadow none/.test(ring)) design.push(`by Tab at ${width}: no ring on ${ring}`); await picture(p, "states/by-tab");
    await openText(w, longest.id, longest.tab); await rest(p); await js(p, `T304.named(${N(longest.name)})[0]?.scrollIntoView({ block: "center" })`); await settle(p); say(`T317 LONGEST | ${width} | ${longest.name}`); await picture(p, "states/longest-name"); });
  return { design, line }; })();

for (const width of WIDTHS) {
  it(`T317.1 design at ${width}: the four screens hold to every design rule`, T, async () => { expect([...new Set((await collect(width)).design)]).toEqual([]); });
  it(`T317.1 design at ${width}: a stored value has the dot before its name and Reset at the right of the line, one without has neither`, T, async () => { expect((await collect(width)).line).toEqual([]); });
}

it("T317.1 planted at 1280 and 390: every rule's fault is seen by the row's own reader", T, async () => {
  const saw: string[] = [], out = (s: string) => { if (s) saw.push(s); }, off = `document.querySelectorAll("[data-t304-plant]").forEach(e => e.remove())`;
  const put = (e: string, css: string) => `(e => { e.dataset.t304Old = e.getAttribute("style") ?? ""; e.style.cssText += ${N(css)}; })(${e})`, back = `[...document.querySelectorAll("[data-t304-old]"), ...T304.leaf(${N(TILES[1])}).filter(e => e.dataset.t304Old !== undefined)].forEach(e => { e.dataset.t304Old ? e.setAttribute("style", e.dataset.t304Old) : e.removeAttribute("style"); delete e.dataset.t304Old; })`;
  const choice = (word: string) => `document.querySelector('[data-t304-at="' + T304.segmentOf(${N(PHONES)}, ${N(word)}) + '"]')`, NAVY = "color:rgb(255,255,255)!important;background:rgb(27,58,92)!important;", PALE = "color:rgb(107,116,134)!important;background:rgb(255,255,255)!important;";
  await inWorld(1280, {}, [GRID], async (w, p) => { await openText(w, "p_grid"); await canvas(p, "Phone"); await set(p, PHONES, () => "2"); await rest(p); const plain = "Columns on desktop", names = [PHONES, "Columns on tablets", plain, "Space between tiles"], all = () => faults(p, names, [PHONES]), bar = `${choice("2")}.parentElement`;
    out(await plant(p, "One place", "a second control in the row ‘Columns on phones’", all, `(e => { const c = document.createElement("div"); c.setAttribute("data-t304-plant", ""); for (const word of ["1", "3"]) { const b = document.createElement("button"); b.type = "button"; b.textContent = word; c.append(b); } e.after(c); })(${bar})`, off));
    out(await plant(p, "Controls", "two choices marked in one bar", all, put(choice("3"), NAVY), back));
    out(await plant(p, "Minimal", "a number box in sight while a word is picked", all, `(e => { const c = document.createElement("input"); c.type = "number"; c.value = "20"; c.style.cssText = "display:block;width:55px;height:22px"; c.setAttribute("data-t304-plant", ""); e.after(c); })(${bar})`, off));
    out(await plant(p, "Layout", `the row ‘${plain}’ 40 px off`, all, `T304.mark(${N(plain)}); ${put(`document.querySelector('[data-t304-row="${plain}"]')`, "position:relative;left:40px;")}`, back));
    out(await plant(p, "Look", "13 px words in a bar", all, put(choice("3"), "font-size:13px!important;"), back));
    out(await plant(p, "Words", "a name of six words", all, `(e => { e.setAttribute("data-t304-name", ""); const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()); n.data = n.data.replace("on phones", "on all of the phones"); })(T304.named(${N(PHONES)})[0])`, `(e => { const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()); n.data = n.data.replace("on all of the phones", "on phones"); e.removeAttribute("data-t304-name"); })(document.querySelector("[data-t304-name]"))`));
    out(await plant(p, "Canvas", "the drawn tiles don't follow ‘2’", () => columnsAreTrue(p, "Canvas"), put(`T304.leaf(${N(TILES[1])})[0]`, "position:relative!important;top:60px!important;"), back));
    out(await plant(p, "Clear", "the control says 3 while 2 are drawn", () => columnsAreTrue(p, "Clear"), `${put(choice("3"), NAVY)}; ${put(choice("2"), PALE)}`, back));
    // The start version has no dot and no Reset: these two show that the reader sees them, on the right row and on the wrong one.
    const mark = (name: string) => `(e => { const d = document.createElement("span"), b = document.createElement("button"); for (const x of [d, b]) x.setAttribute("data-t304-plant", ""); d.style.cssText = "display:inline-block;width:6px;height:6px;margin-right:4px;border-radius:50%;background:rgb(200,90,0)"; b.type = "button"; b.textContent = "Reset"; b.style.cssText = "float:right;font-size:10px;line-height:12px;padding:0;border:0"; e.prepend(d); e.append(b); })(T304.named(${N(name)})[0])`;
    const line = async () => lineFaults(await lines(p), [PHONES], "planted"), about = (l: string[], name: string) => l.filter(s => s.includes(`‘${name}’`)), clean = await line();
    await js(p, mark(plain)); const wrong = about(await line(), plain); await js(p, off); await js(p, mark(PHONES)); const good = about(await line(), PHONES); await js(p, off); say(`T317 MARKS | wrong row: ${wrong.join("; ")} | right row: ${good.join("; ") || "nothing to say"}`);
    if (!about(clean, plain).length && !/shows dot before, Reset at/.test(wrong.join())) saw.push(`Marks: a dot and Reset on ‘${plain}’ weren't seen`); if (good.length) saw.push("Marks: a right line is held for wrong: " + good.join("; ")); expect(await line(), "the marks are out again").toEqual(clean);
    await js(p, `window.__row = (T304.mark(${N(PHONES)}), document.querySelector('[data-t304-row="${PHONES}"]').cloneNode(true)); window.__row.setAttribute("data-t304-plant", "")`);
    const stands = (tab: string) => async () => (await row(p, PHONES)).times ? [`Side panel: ‘${PHONES}’ stands in the tab ${tab}`] : []; for (const tab of ["Content", "Show when", "Animation"]) { await openText(w, "p_grid", tab); saw.push(...await stands(tab)()); }
    out(await plant(p, "Side panel", "the row ‘Columns on phones’ stands in the tab Animation", stands("Animation"), `T304.names()[0].parentElement.before(window.__row)`, off)); });
  await inWorld(390, {}, [GRID], async (w, p) => { await openText(w, "p_grid"); await rest(p); out(await plant(p, "Phone and computer", "the choice ‘3’ breaks into a second row", () => faults(p, [PHONES]), put(choice("3"), "position:relative!important;top:30px!important;"), back)); });
  expect(saw).toEqual([]);
});
