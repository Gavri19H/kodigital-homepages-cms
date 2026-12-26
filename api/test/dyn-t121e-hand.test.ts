// By hand, Look Themes: the last repair, walked. Throwaway.
import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { F12, startWorld, type World } from "./helpers/dyn-t121-world";
import { openThemes, quiet, js, reload } from "./helpers/dyn-t121-themes";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(DIR, { recursive: true });
const STATE = `(() => { const v = e => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
 const error = document.getElementById('lg-quote-error'), ok = document.getElementById('lg-quote-ok');
 return { error: v(error) ? error.textContent : '', ok: v(ok) ? ok.textContent : '', dot: v(document.querySelector('.studio-unsaved')), asks: window.__lgUnsaved(), tab: document.querySelector('.lg-qtab.active').dataset.tab, wide: document.documentElement.scrollWidth - innerWidth }; })()`;
type State = { error: string; ok: string; dot: boolean; asks: boolean; tab: string; wide: number };
for (const width of [1280, 390]) it("walk " + width, { timeout: 900_000 }, async () => {
  const log: Record<string, unknown> = {}, wrong: string[] = []; let n = 0;
  const p = (w: World) => w.page;
  const see = async (w: World, name: string, right: (s: State) => boolean, extra?: unknown) => {
    await p(w).waitForTimeout(700); const s = await js<State>(p(w), STATE), k = String(++n).padStart(2, "0") + "-" + name, fine = right(s) && s.wide <= 0;
    log[k] = { fine, ...s, extra }; if (!fine) wrong.push(k + " " + JSON.stringify(s)); await p(w).screenshot({ path: `${DIR}/${k}-${width}.png` }); };
  const claim = (name: string, fine: boolean, what: unknown) => { log["claim " + name] = { fine, what }; if (!fine) wrong.push(name + " " + JSON.stringify(what)); };
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { wrong.push("ERROR " + name + " " + String(e).slice(0, 500)); } writeFileSync(`${DIR}/walk-${width}.json`, JSON.stringify({ wrong, log }, null, 1)); };
  const sel = (w: World, k: string) => p(w).locator(`[data-theme-key="${k}"]`);
  const box = (w: World, role: string) => p(w).locator(`[data-theme-role="${role}"] > details > summary`);
  const pick = async (w: World, role: string, name: string) => { await box(w, role).click(); await p(w).locator(".lg-pick[open] .lg-pick-row").filter({ hasText: new RegExp(`^${name}$`) }).click(); };
  const save = async (w: World) => { await p(w).locator("#lg-variant-save").click(); await quiet(w); };
  const tab = (w: World, t: string) => js(p(w), `document.querySelector('.lg-qtab[data-tab="${t}"]').click()`);
  const stop = (w: World) => p(w).route("**/funnels/*/theme", r => r.request().method() === "PUT" ? r.abort() : r.fallback());
  const free = (w: World) => p(w).unroute("**/funnels/*/theme");
  const row = (w: World, role: string) => js<string>(p(w), `(() => { const e = document.querySelector('[data-theme-role="${role}"]'); return e.querySelector('[data-role-source]').textContent + ' ' + getComputedStyle(e.querySelector('[data-role-swatch]')).backgroundColor; })()`);
  const phone = (w: World) => js<string>(p(w), "document.getElementById('lg-theme-canvas-frame').getAttribute('srcdoc')");
  const px = "card_defaults.padding_px";
  const fold = (w: World, inside: string) => js(p(w), `document.querySelector('${inside}').closest('details.lg-fold').open = true`);
  const openCards = (w: World) => fold(w, `[data-theme-key="${px}"]`);
  const type = async (w: World, v: string) => { await sel(w, px).fill(v); await p(w).keyboard.press("Tab"); await quiet(w); };
  const clean = (s: State) => !s.error && !s.dot && !s.asks;
  const sample = async (w: World) => { await tab(w, "dyn-variables"); await p(w).waitForTimeout(1500); const c = p(w).locator('[data-panel="dyn-variables"] input[data-l1-sample]:visible').first(); await c.fill("7"); await c.press("Tab"); };

  const w = await startWorld(width, { theme: F12, second: true }); await openThemes(w);
  const HEAD = `(() => { const head = document.querySelector('.lg-editor-head, .studio-topbar'), dot = head.querySelector('.studio-unsaved'), R = e => e.getBoundingClientRect(), name = dot.previousElementSibling, pill = dot.nextElementSibling, d = R(dot);
    return { name: R(name).right, dot: d.width ? [d.left, d.right] : null, pill: R(pill).left, room: d.width ? [d.left - R(name).right, d.width, R(pill).left - d.right] : [R(pill).left - R(name).right], high: R(head).height, wide: document.documentElement.scrollWidth - innerWidth, cut: getComputedStyle(name).textOverflow, clipped: name.scrollWidth > name.clientWidth,
      row: [...head.children].filter(e => R(e).width && R(e).height).map(e => Math.round((R(e).top + R(e).bottom) / 2)) }; })()`;
  type Head = { room: number[]; pill: number; high: number; wide: number; dot: unknown; row: number[] };
  const dot = async (w: World, name: string, off: Head) => { const on = await js<Head>(p(w), HEAD); claim("dot " + name, !off.dot && !!on.dot && on.room.map(x => Math.round(x * 10) / 10).join() === "4,6,4" && Math.abs(on.pill - off.pill) < .1 && on.high === off.high && on.wide <= 0, [off, on]); };
  const MENU = `(() => { const m = document.querySelector('.lg-pick[open] .lg-pick-menu'), M = m.getBoundingClientRect(), rows = [...m.querySelectorAll('.lg-pick-row, [data-frame-kept]')].filter(e => e.getBoundingClientRect().height);
    return { menu: [M.left, M.top, M.right, M.bottom], window: [innerWidth, innerHeight], scroll: [m.scrollHeight, m.clientHeight], pads: [...new Set(rows.map(e => getComputedStyle(e).padding))], cut: rows.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim()), outside: rows.filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).length, rows: rows.length }; })()`;
  type Menu = { scroll: number[]; pads: string[]; cut: string[]; outside: number };
  const ASK = (q: string) => `(() => { const b = document.querySelector('${q}'), c = getComputedStyle(b), R = b.getBoundingClientRect(); return { box: [R.left, R.right, c.borderRadius], text: [...b.querySelectorAll('p, .lg-board-guard-body')].map(e => getComputedStyle(e).fontSize), buttons: [...b.querySelectorAll('button')].map(e => { const k = getComputedStyle(e); return [k.fontWeight, k.fontSize, k.padding, k.borderRadius].join(' '); }) }; })()`;
  type Ask = { box: [number, number, string]; text: string[]; buttons: string[] };
  const asked = (name: string, a: Ask) => claim("sizes " + name, a.box[2] === "9px" && a.text.every(t => t === "12.5px") && a.buttons.every(b => b === "600 11.5px 5px 12px 7px") && a.box[0] >= 0 && a.box[1] <= width, a);
  await step("section studio", async () => { const o = await w.window(); await o.goto(w.edit.replace(/quotes\/.*/, "sections/" + w.sections.details!.public_id + "/edit"), { waitUntil: "domcontentloaded" }); await o.waitForTimeout(5000); const off = await js<Head>(o, HEAD);
    await o.locator("#lg-section-name").press("End"); await o.locator("#lg-section-name").press("Backspace"); await o.waitForTimeout(900); await o.locator("#lg-section-name").pressSequentially("xy"); await o.waitForTimeout(500); const on = await js<Head>(o, HEAD); await o.screenshot({ path: `${DIR}/studio-${width}.png` }); claim("dot studio", on.room.map(x => Math.round(x)).join() === "4,6,4" && on.high === off.high && on.wide <= 0, [off, on]); });
  await w.close();

  if (wrong.length) throw new Error(wrong.join("\n"));
});
