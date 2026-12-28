// @ts-nocheck -- the measures run inside the page, and this build has no DOM types; the exports are typed for the tests.
// T304: the design rules read on the six rows, and one planted fault for each, seen by the same reader and taken out again.
import type { Page } from "playwright";
import { judge, noteBreak } from "./cms-design";
import { drawn, js, row, SIX, UNITS, type Row } from "./dyn-t304-rows";
import { settle } from "./dyn-t304-pieces";
const N = JSON.stringify, SIDE = ".studio-cell-inspector";

/** What breaks a rule on these rows, as they stand now: "<Rule>: <what is seen>". */
export async function faults(p: Page, names: readonly string[] = SIX): Promise<string[]> {
  const out: string[] = [], rows: Row[] = []; for (const name of names) rows.push(await row(p, name));
  rows.forEach((r, i) => { const name = names[i]!;
    if (r.times !== 1 || r.controls !== 1) out.push(`One place: ‘${name}’ stands ${r.times} times and has ${r.controls} controls`);
    for (const c of r.all) if (c.kind !== "box" && c.picked.length !== 1) out.push(`Controls: ‘${name}’ shows ${c.picked.length} choices as picked (${c.picked.join(", ")})`);
    if (r.boxes !== (UNITS.includes(r.picked) ? 1 : 0)) out.push(`Minimal: ‘${name}’ has ${r.boxes} boxes in sight while ‘${r.picked}’ is picked`);
    for (const c of r.choices) if (c.split(/\s+/).length > 3) out.push(`Words: ‘${c}’ under ‘${name}’ has more than three words`);
    if (i && r.top <= rows[i - 1]!.top) out.push(`Layout: ‘${name}’ stands above ‘${names[i - 1]}’`); });
  const lefts = rows.map(r => r.left).sort((a, b) => a - b), usual = lefts[Math.floor(lefts.length / 2)]!; rows.forEach((r, i) => { if (Math.abs(r.left - usual) > 1) out.push(`Layout: ‘${names[i]}’ stands ${Math.round(r.left - usual)} px off the left edge of the others`); });
  out.push(...await js<string[]>(p, `(() => { const out = [], T = T304;
    for (const e of T.names()) if (T.own(e).split(/\\s+/).length > 3) out.push("Words: the name ‘" + T.own(e) + "’ has more than three words");
    for (const name of ${N(names)}) { const at = T.named(name)[0]; if (!at) continue; const s = getComputedStyle(at); if (Math.abs(parseFloat(s.fontSize) - 10.5) > .5 || s.fontWeight !== "600") out.push("Look: the name ‘" + name + "’ is " + s.fontSize + " / " + s.fontWeight);
      const panel = T.box(T.side());
      for (const c of T.row(name).all) { const e = document.querySelector('[data-t304-at="' + c.id + '"]'), items = c.kind === "bar" ? [...e.children].filter(x => T.seen(x) && T.text(x)) : [e], want = c.kind === "bar" ? 10.5 : 11.5;
        for (const x of items) { const st = getComputedStyle(x), r = T.box(x), says = c.kind === "bar" ? T.text(x) : c.kind;
          if (Math.abs(parseFloat(st.fontSize) - want) > .5 || !/Inter/.test(st.fontFamily)) out.push("Look: ‘" + says + "’ under ‘" + name + "’ is " + st.fontSize + " in " + st.fontFamily.split(",")[0]);
          if (!x.matches("input, select") && x.scrollWidth > x.clientWidth + 1) out.push("Phone and computer: ‘" + says + "’ under ‘" + name + "’ is cut");
          if (r.left < panel.left || r.right > Math.min(panel.right, innerWidth) + 1) out.push("Phone and computer: ‘" + says + "’ under ‘" + name + "’ leaves the panel"); }
        if (new Set(items.map(x => Math.round(T.box(x).top))).size > 1) out.push("Phone and computer: the choices under ‘" + name + "’ break into a second row"); } }
    return out; })()`)); return out; }

/** ‘Size’ against what the canvas draws; `like` = unchanged texts stored with each word. */
export async function sizeIsTrue(p: Page, rule: "Clear" | "Canvas", like: Record<string, string>): Promise<string[]> {
  const r = await row(p, "Size"), now = (await drawn(p)).size, want = UNITS.includes(r.picked) ? Number(r.box) : like[r.picked] ? (await drawn(p, like[r.picked])).size : NaN;
  return now === want ? [] : [`${rule}: ‘Size’ says ‘${r.picked}${r.box === null ? "" : " " + r.box}’ (${want} px), the canvas draws ${now} px`]; }
/** The names of the six rows that stand in the tab that is open now. */
export async function standHere(p: Page, tab: string): Promise<string[]> { const out = []; for (const name of SIX) { const r = await row(p, name); if (r.times) out.push(`Side panel: ‘${name}’ stands in the tab ${tab}`); } return out; }

export async function plant(p: Page, rule: string, what: string, read: () => Promise<string[]>, put: string, back: string): Promise<string> {
  const before = await read(); await js(p, put); await settle(p); const red = (await read()).find(s => s.startsWith(rule + ":") && !before.includes(s)); await js(p, back); await settle(p); const after = await read();
  if (N(after) !== N(before)) return `${rule}: the planted fault isn't out again: ${N(after)}`; if (!red) return `${rule}: the check didn't see: ${what}`; noteBreak(rule, `${what} at ${p.viewportSize()!.width}`, red.slice(rule.length + 2)); return ""; }

/** The design check of the CMS on each of the six rows; what it says about the rest of the panel is printed, never expected. */
export async function judged(p: Page, state: string): Promise<string[]> {
  const width = p.viewportSize()!.width, mine: string[] = []; for (const name of SIX) { await row(p, name); if (!await js(p, `T304.mark(${N(name)})`)) { mine.push(name + " isn't there"); continue; }
    for (const f of await judge(p, { root: `[data-t304-row="${name}"]`, panelSpacing: true })) mine.push(`${name} | ${f.rule}: ${f.says}`); }
  const rest = (await judge(p, { root: SIDE, panelSpacing: true })).filter(f => !mine.some(m => m.endsWith(`${f.rule}: ${f.says}`))); for (const f of rest.slice(0, 20)) process.stdout.write(`T304 OLD LOOK | ${width} | ${f.rule}: ${f.says} (${state})\n`);
  return mine; }

/** Goes through the panel by Tab; the ring of each control of the six rows as it is drawn. */
export async function rings(p: Page): Promise<string[]> {
  const width = p.viewportSize()!.width, seen: string[] = []; await js(p, `[...document.querySelector(${N(SIDE)}).querySelectorAll("button, [role=tab]")].find(e => T304.seen(e) && T304.text(e) === "Style").focus()`);
  for (let i = 0; i < 140; i++) { await p.keyboard.press("Tab"); const s = await js<[string, string] | null>(p, `(() => { const e = document.activeElement, T = T304; if (!e || !T.side().contains(e)) return null; 
      for (const name of ${N(SIX)}) { const at = T.named(name)[0]; if (!at) continue; const a = T.area(at), y = (T.box(e).top + T.box(e).bottom) / 2; if (y > a.top && y < a.bottom) { const s = getComputedStyle(e); return [name, (T.text(e) || e.getAttribute("aria-label") || e.tagName).slice(0, 30) + " | outline " + s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor + " | shadow " + s.boxShadow.slice(0, 60)]; } } return null; })()`);
    if (s) { if (!seen.includes(s[0])) seen.push(s[0]); process.stdout.write(`T304 RING | ${width} | ${s[0]} | ${s[1]}\n`); } } return seen; }
