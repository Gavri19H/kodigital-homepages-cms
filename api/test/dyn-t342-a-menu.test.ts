// T342.3, leave alone: the Checks menu of a section and of its funnel (T119) looks as on the version before: the same colours, marks and arrows.
// What it looked like there belongs in helpers/dyn-t342-a-menu.json, one object of all lines 'T342-MENU {...}' that a run on that version prints. Is it missing, the case is red and prints them.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { W03, W38, WALK, js, openMenu, rows, startWorld, unfoldRow } from "./helpers/dyn-t119-menu";
vi.setConfig({ testTimeout: 100_000 });
type Item = Record<string, string | number>;
const FILE = fileURLToPath(new URL("./helpers/dyn-t342-a-menu.json", import.meta.url)), then: Record<string, Item[]> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) as Record<string, Item[]> : {};
/** Every word with its colour, every mark and arrow with its size, colours and distance from the nearer side of the menu. */
const LOOK = `(() => { const m = T119.menu(), M = m.getBoundingClientRect(), out = [], one = t => (t || "").replace(/\\s+/g, " ").trim(), side = r => r.left - M.left < M.right - r.right ? { from: "left", at: Math.round(r.left - M.left) } : { from: "right", at: Math.round(M.right - r.right) };
  for (const e of [m, ...m.querySelectorAll("*")]) { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue; const r = e.getBoundingClientRect(), c = getComputedStyle(e), own = one([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), small = r.width >= 3 && r.width <= 24 && r.height >= 3 && r.height <= 24;
    if (own) out.push({ words: own.slice(0, 80), colour: c.color, ground: c.backgroundColor, weight: c.fontWeight, size: c.fontSize });
    if (small && !e.closest("svg svg, svg > *")) out.push({ mark: e.tagName.toLowerCase(), ...side(r), wide: Math.round(r.width), high: Math.round(r.height), colour: c.color, ground: c.backgroundColor, edge: c.borderTopColor, turned: c.transform });
    if (e.matches("svg *")) out.push({ drawn: e.tagName, line: c.stroke, fill: c.fill });
    for (const k of ["::before", "::after", "::marker"]) { const s = getComputedStyle(e, k); if (k === "::marker" ? c.display === "list-item" : s.content !== "none" && s.content !== "normal") out.push({ pseudo: k, says: k === "::marker" ? c.listStyleType : s.content, colour: s.color, ground: s.backgroundColor, turned: s.transform, wide: s.width, high: s.height }); } }
  return out; })()`;
const near = (a: Item | undefined, b: Item | undefined): boolean => !!a && !!b && [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => typeof a[k] === "number" && typeof b[k] === "number" ? Math.abs(Number(a[k]) - Number(b[k])) <= 1 : a[k] === b[k]);

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  for (const [name, section] of [["W38", W38], ["W03", W03]] as const) it(`T342.3 leave alone Checks menu ${name} ${width}: the colours, marks and arrows of the version before`, async () => {
    const w = await startWorld(width), wrong: string[] = [];
    try {
      await w.open(section); await openMenu(w);
      for (const state of ["closed", "opened"]) {
        if (state === "opened") { const fold = (await rows(w)).find(r => r.kind === "fold"); if (!await unfoldRow(w, "fold", fold?.name ?? WALK)) wrong.push("SET-UP: the menu has no row that opens"); const group = (await rows(w)).find(r => r.kind === "group"); if (group) await unfoldRow(w, "group", group.name); }
        const key = `${name} ${width} ${state}`, now = await js<Item[]>(w.page, LOOK), was = then[key];
        if (!was) { wrong.push(`${key}: nothing is recorded`); process.stdout.write(`T342-MENU ${JSON.stringify({ [key]: now })}\n`); }
        const other = was ? Array.from({ length: Math.max(was.length, now.length) }, (_, i) => near(was[i], now[i]) ? "" : `${JSON.stringify(now[i])} instead of ${JSON.stringify(was[i])}`).filter(Boolean) : []; if (other.length) wrong.push(`${key}: ${other.length} differ: ${other.slice(0, 3).join("; ")}`);
        process.stdout.write(`T342 | launch-errors | leave alone Checks menu ${name} ${width} | ${state} | wanted as on the version before | saw ${now.length} words, marks and arrows | ${was && !other.length ? "ok" : "WRONG: " + (other[0] ?? "nothing recorded").slice(0, 500)}\n`);
      }
    } finally { await w.close(); }
    expect(wrong).toEqual([]);
  });
});
