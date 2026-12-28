// T227.1 row 2: a press anywhere in a row opens it; Cancel closes it and writes nothing; + Connection opens inside the card.
import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { noteBreak } from "./helpers/cms-design";
import { NINE } from "./helpers/dyn-t129-page";
import { ALL, foot, inPlace, js, look, rowPoint, until, W60, type Arrow } from "./helpers/dyn-t227-page";

const state = async (p: Page) => { const g = await look(p, "connections"), a = await js<(Arrow | null)[]>(p, `T227.arrows("connections")`); return { g, rows: g?.rows.map((r, i) => ({ kind: r.kind, says: r.cells.slice(0, 3).map(c => c.text.replace(/[▶▸▾▼]/g, "").trim()).join(" | "), arrow: a[i]?.sign ?? "" })) ?? [] }; };
interface Seen { kind: string; says: string; arrow: string }
const names = <T extends Seen>(rows: T[]) => rows.filter(r => r.kind === "name");
const cancel = async (p: Page) => { await p.locator("button", { hasText: /^\s*Cancel\s*$/ }).filter({ visible: true }).first().click({ timeout: 5000 }); await until(p, async () => (await state(p)).rows, rows => !rows.some(r => r.kind === "open"), 4000); };
const PLACES = ["its name", "Kind", "State", "▸", "the free space right of State"] as const;
/** What is wrong while Pine should stand open. */
async function openFaults(p: Page, before: Seen[], at: string): Promise<string[]> {
  const { g, rows } = await state(p), out: string[] = [], n = rows.findIndex(r => r.says.startsWith("Pine"));
  if (rows[n]?.arrow !== "▾") out.push(`pressed on ${at}: Pine shows ${rows[n]?.arrow || "no arrow"}, not ▾`);
  if (rows[n + 1]?.kind !== "open") out.push(`pressed on ${at}: its settings aren't the row right under it: ${JSON.stringify(rows)}`);
  const box = g?.rows[n + 1], card = g?.card; if (box && card && (box.left < card.left || box.right > card.right || box.bottom > card.bottom)) out.push(`pressed on ${at}: the settings leave the card`);
  if (names(rows).map(r => r.says).join() !== before.map(r => r.says).join() || names(rows).some((r, i) => i && r.arrow !== "▸")) out.push(`pressed on ${at}: the other rows changed: ${JSON.stringify(rows)}`);
  return out;
}
for (const width of [390, 1280]) describe(width + "px", () => {
  it("T227.1 row 2 five presses on Pine's row, each opens it, Cancel closes it", () => inPlace(width, "connections", {}, async (w, p) => {
    const out: string[] = [], before = names((await state(p)).rows);
    for (const at of PLACES) {
      const { row, arrow } = await rowPoint(p, "Pine"), [, kind, st] = row.cells, mid = (row.top + row.bottom) / 2, word = (c?: { word: { left: number; right: number } | null }) => c?.word ? (c.word.left + c.word.right) / 2 : NaN;
      const right = arrow ? (st!.word!.right + arrow.left) / 2 : NaN, x = at === "its name" ? word(row.cells[0]) : at === "Kind" ? word(kind) : at === "State" ? word(st) : at === "▸" ? arrow ? (arrow.left + arrow.right) / 2 : NaN : right;
      if (Number.isNaN(x)) { out.push(`nothing to press on: ${at} in ${row.text}`); continue; }
      await p.mouse.click(x, mid); await until(p, async () => (await state(p)).rows, rows => rows.some(r => r.kind === "open"), 3000);
      const bad = await openFaults(p, before, at); out.push(...bad);
      if (at === "its name" && !bad.length) { // the fault put in on purpose: the settings somewhere else
        await js(p, `(() => { const t = T227.table("connections"), r = T227.rowsAt(t); r[r.length - 1].after(r[1]); })()`); const red = await openFaults(p, before, at); if (red.length) noteBreak("OPEN", `${width}: the settings of Pine under the last row`, red[0]!.slice(0, 200)); else out.push("blind for settings under another row");
        await js(p, `(() => { const r = T227.rowsAt(T227.table("connections")); r[0].after(r[r.length - 1]); })()`);
      }
      if ((await state(p)).rows.some(r => r.kind === "open")) await cancel(p); const after = (await state(p)).rows;
      if (after.some(r => r.kind === "open" || r.arrow !== "▸")) out.push(`after Cancel (${at}) a row isn't ▸: ${JSON.stringify(after)}`);
    }
    if (w.writes.length) out.push("something was written: " + JSON.stringify(w.writes.map(x => x.method + " " + x.path)));
    expect(out, JSON.stringify(out)).toEqual([]);
  }), 90_000);

  it("T227.1 row 2 + Connection opens the nine kinds inside the card, Loops becomes the last row", () => inPlace(width, "connections", {}, async (w, p) => {
    const out: string[] = [], plus = p.locator("[data-l11-add]").filter({ visible: true }).first(); await plus.click();
    if (!await until(p, () => js<boolean>(p, "!!T129.picker()"), Boolean, 5000)) throw new Error("the nine kinds don't show: " + await js<string>(p, "T227.reads()"));
    const inCard = () => js<string>(p, `(() => { const b = T129.picker(), c = T227.card(b); if (!c) return "the kinds stand in no card"; const a = b.getBoundingClientRect(), r = c.getBoundingClientRect(), t = T227.table("connections"); if (!t || !c.contains(t)) return "the card of the kinds doesn't hold the table"; return a.left < r.left || a.right > r.right || a.top < r.top || a.bottom > r.bottom ? "the kinds leave the card" : ""; })()`);
    const seen = await inCard(); if (seen) out.push(seen);
    const kinds = await js<string[]>(p, "T227.q('button', T129.picker()).map(b => T227.flat(b.innerText))"); for (const k of NINE) if (kinds.filter(x => x === k).length !== 1) out.push(`${k} is offered ${kinds.filter(x => x === k).length} times: ${JSON.stringify(kinds)}`);
    if (!seen) { await js(p, `T129.picker().style.setProperty("margin-left", "-60px", "important")`); const red = await inCard(); if (red) noteBreak("OPEN", `${width}: the nine kinds beside the card`, red); else out.push("blind for kinds that leave the card"); await js(p, `T129.picker().style.removeProperty("margin-left")`); }
    await p.locator("button", { hasText: /^\s*Loops\s*$/ }).filter({ visible: true }).last().click(); await p.locator("[data-l11-editor], [data-t129=box]").filter({ visible: true }).first().waitFor({ timeout: 5000 }).catch(() => out.push("Loops opens no settings")); await p.waitForTimeout(200);
    const { g, rows } = await state(p), last = names(rows).at(-1), n = last ? rows.lastIndexOf(last) : -1;
    if (names(rows).length !== ALL.length + 1 || last?.says !== "Loops |  | No key") out.push(`the last row isn't Loops with an empty Kind and No key: ${JSON.stringify(rows.slice(-3))} of ${names(rows).length}`);
    if (rows[n]?.arrow !== "▾" || rows[n + 1]?.kind !== "open") out.push(`Loops' settings don't stand open right under it: ${JSON.stringify(rows.slice(-3))}`);
    if (!g?.card) out.push("no card around the table");
    if (names(rows).slice(0, ALL.length).some((r, i) => !r.says.startsWith(ALL[i] === "Lime" ? W60 : ALL[i]!))) out.push("the other rows changed");
    if (w.writes.length) out.push("something was written: " + JSON.stringify(w.writes.map(x => x.method + " " + x.path)));
    expect(out, JSON.stringify(out) + JSON.stringify((await foot(p)).plus)).toEqual([]);
  }), 60_000);

  it("T227.1 row 2 a new App account has its state in the same moment, before any answer", () => inPlace(width, "connections", { have: ["Pine"] }, async (w, p) => {
    let hold = true; const held: (() => void)[] = [];
    await p.route(u => /scr-connections$/.test(u.pathname) && u.searchParams.get("tab") === "App account", async r => { if (hold) await new Promise<void>(go => held.push(go)); await r.fallback(); });
    await p.locator("[data-l11-add]").filter({ visible: true }).first().click(); await until(p, () => js<boolean>(p, "!!T129.picker()"), Boolean, 5000);
    await p.locator("button", { hasText: /^\s*App account\s*$/ }).filter({ visible: true }).last().click(); await p.waitForTimeout(400);
    const says = async () => names((await state(p)).rows).at(-1)?.says ?? "no row", first = await says(), out: string[] = [];
    const judge = (t: string) => /^App account \|  \| (Not checked|No key)$/.test(t) ? "" : `the new row says “${t}” while the answer is still under way`;
    if (judge(first)) out.push(judge(first)); else { // the fault put in on purpose: the state taken out
      await js(p, `(() => { const e = [...document.querySelectorAll("[data-l11-state]")].filter(e => e.closest("tr")).at(-1); window.f227 = e.textContent; e.textContent = ""; })()`); const red = judge(await says());
      if (red) noteBreak("STATE", `${width}: the state of a new App account taken out`, red); else out.push("blind for a new row without a state");
      await js(p, `[...document.querySelectorAll("[data-l11-state]")].filter(e => e.closest("tr")).at(-1).textContent = window.f227`); }
    hold = false; held.forEach(go => go()); await until(p, says, s => /(No key|On)$/.test(s), 5000); const last = await says();
    if (!/(No key|On)$/.test(last)) out.push(`after the answer the new row says “${last}”`); if (w.writes.length) out.push("something was written");
    expect(out, JSON.stringify(out)).toEqual([]);
  }), 60_000);
});
