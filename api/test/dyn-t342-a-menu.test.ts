// T342.3, leave alone: the Checks menu of a section and of its funnel (T119) looks as on the version before: the same colours, marks and arrows.
// helpers/dyn-t342-a-menu.json is what it looked like there (run on the start state, 28 December): 'looks' are the kinds of marks (colours, size, distance from the nearer side), arrows, and words in the colour of a warning
// or an error; then one line per case, their numbers in the page's order, '4x4,9' for 4,9 four times. Everything else in the menu is not compared.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { W03, W38, WALK, js, openMenu, rows, startWorld, unfoldRow } from "./helpers/dyn-t119-menu";
vi.setConfig({ testTimeout: 100_000 });
type Item = Record<string, string | number>;
const then = JSON.parse(readFileSync(fileURLToPath(new URL("./helpers/dyn-t342-a-menu.json", import.meta.url)), "utf8")) as Record<string, string> & { looks: string[] };
const colour = (s: string | number | undefined): string => String(s).replace(/rgba?\(([^)]*)\)/g, (_, c: string) => c.replace(/ /g, "")), LOUD = ["rgb(138, 90, 0)", "rgb(192, 57, 43)"];
/** One mark, arrow or loud word in a line; null for what is not compared. */
const short = (x: Item): string | null => "mark" in x ? `${x.mark} ${x.from} ${x.at} ${x.wide}x${x.high} ${colour(x.colour)} on ${colour(x.ground)} edge ${colour(x.edge)} ${x.turned}` : "drawn" in x ? `${x.drawn} ${colour(x.line)} ${colour(x.fill)}`
  : "pseudo" in x ? `${x.pseudo} ${x.says} ${colour(x.colour)} ${x.turned}` : LOUD.includes(String(x.colour)) ? `words ${colour(x.colour)}` : null;
const recorded = (key: string): string[] => (then[key] ?? "").split(" ").filter(Boolean).flatMap(part => { const m = /^(?:(\d+)x)?([\d,]+)$/.exec(part)!; return Array.from({ length: Number(m[1] ?? 1) }, () => m[2]!.split(",").map(n => then.looks[Number(n)]!)).flat(); });
/** Every word with its colour, every mark and arrow with its size, colours and distance from the nearer side of the menu. */
const LOOK = `(() => { const m = T119.menu(), M = m.getBoundingClientRect(), out = [], one = t => (t || "").replace(/\\s+/g, " ").trim(), side = r => r.left - M.left < M.right - r.right ? { from: "left", at: Math.round(r.left - M.left) } : { from: "right", at: Math.round(M.right - r.right) };
  for (const e of [m, ...m.querySelectorAll("*")]) { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue; const r = e.getBoundingClientRect(), c = getComputedStyle(e), own = one([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), small = r.width >= 3 && r.width <= 24 && r.height >= 3 && r.height <= 24;
    if (own) out.push({ words: own.slice(0, 80), colour: c.color, ground: c.backgroundColor, weight: c.fontWeight, size: c.fontSize });
    if (small && !e.closest("svg svg, svg > *")) out.push({ mark: e.tagName.toLowerCase(), ...side(r), wide: Math.round(r.width), high: Math.round(r.height), colour: c.color, ground: c.backgroundColor, edge: c.borderTopColor, turned: c.transform });
    if (e.matches("svg *")) out.push({ drawn: e.tagName, line: c.stroke, fill: c.fill });
    for (const k of ["::before", "::after", "::marker"]) { const s = getComputedStyle(e, k); if (k === "::marker" ? c.display === "list-item" : s.content !== "none" && s.content !== "normal") out.push({ pseudo: k, says: k === "::marker" ? c.listStyleType : s.content, colour: s.color, ground: s.backgroundColor, turned: s.transform, wide: s.width, high: s.height }); } }
  return out; })()`;
const PLACE = /^(\S+ (?:left|right)) (\d+) (\d+)x(\d+) (.*)$/;
/** The same words and colours; a mark's place and size within 1 px. */
const near = (a: string | undefined, b: string | undefined): boolean => { if (a === undefined || b === undefined || a === b) return a === b; const x = PLACE.exec(a), y = PLACE.exec(b); return !!x && !!y && x[1] === y[1] && x[5] === y[5] && [2, 3, 4].every(i => Math.abs(Number(x[i]) - Number(y[i])) <= 1); };

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  for (const [name, section] of [["W38", W38], ["W03", W03]] as const) it(`T342.3 leave alone Checks menu ${name} ${width}: the colours, marks and arrows of the version before`, async () => {
    const w = await startWorld(width), wrong: string[] = [];
    try {
      await w.open(section); await openMenu(w);
      for (const state of ["closed", "opened"]) {
        if (state === "opened") { const fold = (await rows(w)).find(r => r.kind === "fold"); if (!await unfoldRow(w, "fold", fold?.name ?? WALK)) wrong.push("SET-UP: the menu has no row that opens"); const group = (await rows(w)).find(r => r.kind === "group"); if (group) await unfoldRow(w, "group", group.name); }
        const key = `${name} ${width} ${state}`, now = (await js<Item[]>(w.page, LOOK)).map(short).filter((x): x is string => x !== null), was = recorded(key);
        const other = Array.from({ length: Math.max(was.length, now.length) }, (_, i) => near(was[i], now[i]) ? "" : `${i + 1}: ${now[i] ?? "nothing"} instead of ${was[i] ?? "nothing"}`).filter(Boolean); if (!was.length) other.unshift("nothing is recorded"); if (other.length) wrong.push(`${key}: ${other.length} differ: ${other.slice(0, 3).join("; ")}`);
        process.stdout.write(`T342 | launch-errors | leave alone Checks menu ${name} ${width} | ${state} | wanted as on the version before | saw ${now.length} marks, arrows and loud words | ${!other.length ? "ok" : "WRONG: " + other[0]!.slice(0, 500)}\n`);
      }
    } finally { await w.close(); }
    expect(wrong).toEqual([]);
  });
});
