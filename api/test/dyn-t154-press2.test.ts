// THROWAWAY: the second reviewer's walk by hand. Prints what is seen, judges nothing.
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { fold, j, js, quiet, reload, shot } from "./helpers/dyn-t121-themes";
import { changed, clickReset, clickSave, closeBox, dot, openMenu, reads, startVersion, stored, type World } from "./helpers/dyn-t154-version";
let w: World; afterEach(async () => { await w?.close(); });
const T = { timeout: 240_000 }, say = (...x: unknown[]) => console.log("SAW " + x.map(v => typeof v === "string" ? v : j(v)).join(" "));
/** The open menu, its box, its name, the bar and the tabs, all measured. */
const LOOK = `(() => { const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }, p = document.querySelector(".lg-pick[open]"); if (!p) return "no menu open";
  const m = p.querySelector(".lg-pick-menu"), row = p.closest("[data-theme-role]") || p.parentNode, n = [...row.querySelectorAll("*")].find(e => !p.contains(e) && e.textContent.trim() && !e.children.length), t = document.querySelector(".lg-qtabs");
  let nr = null; if (n) { const g = document.createRange(); g.selectNodeContents(n); nr = g.getBoundingClientRect(); } const M = m.getBoundingClientRect(), hit = (a, b) => !!a && !!b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const save = [...document.querySelectorAll("button")].find(e => e.textContent.trim() === "Save" && e.getBoundingClientRect().top < 60), R = m.querySelector("[data-role-reset]"), S = document.querySelector(".lg-theme-rail");
  return JSON.stringify({ win: [innerWidth, innerHeight], pageY: Math.round(scrollY), railY: S && Math.round(S.scrollTop), rail: r(S), menu: r(m), box: r(p.firstElementChild), name: n && n.textContent.trim(), nameAt: n && r(n), coversName: hit(M, nr), tabsAt: r(t), coversTabs: hit(M, t && t.getBoundingClientRect()), coversSave: hit(M, save && save.getBoundingClientRect()), inWindow: M.top >= 0 && M.left >= 0 && M.right <= innerWidth && M.bottom <= innerHeight, scrollsInside: m.scrollHeight - m.clientHeight, sideways: document.documentElement.scrollWidth - innerWidth, reset: R && r(R.closest(".lg-pick-row") || R) }); })()`;
const look = async (page: Page, what: string) => say(what, await js(page, LOOK));
const writes = (from: number) => w.writes.slice(from).map(x => `${x.method} ${x.path} ${j(x.body)}`);

for (const width of [390, 1280]) describe(`${width}`, () => {
  it(`(a) ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page, was = stored(w), from = w.writes.length;
    await openMenu(page, "Page"); await look(page, `a${width} Page open`); await shot(page, "a1-open"); await clickReset(page); await page.waitForTimeout(1200);
    say(`a${width} after Reset: dot`, await dot(page), "Page wrong:", await reads(page, "Page", "#eef4ff", null), "writes", writes(from)); await closeBox(page); await shot(page, "a2-reset");
    // Save pressed twice, as fast as a hand does
    if (width > 900) { await js(page, `(() => { const e = [...document.querySelectorAll("button")].find(e => e.textContent.trim() === "Save" && e.getBoundingClientRect().top < 60); e.click(); e.click(); })()`); } else await clickSave(page);
    await quiet(w); say(`a${width} after Save${width > 900 ? " (twice at once)" : ""}: dot`, await dot(page), "second version is", w.second, "writes", writes(from), "store", changed(w, was));
    const n = w.writes.length; await reload(w); await page.waitForTimeout(800); say(`a${width} after reload: Page wrong:`, await reads(page, "Page", "#eef4ff", null), "Border wrong:", await reads(page, "Border", null, /success/i), "dot", await dot(page), "later writes", writes(n)); await shot(page, "a3-reload");
    await openMenu(page, "Page"); say(`a${width} Reset off after reload:`, await js(page, `document.querySelector(".lg-pick[open] [data-role-reset]").disabled`)); await closeBox(page);
  });
  it(`(b) ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page;
    for (const name of ["Accent", "Page", "Soft fill"]) { if (name === "Soft fill") await fold(page, "more"); await closeBox(page); await openMenu(page, name); await look(page, `b${width} ${name} open`);
      const at = await js<number[]>(page, `(() => { const r = document.querySelector(".lg-pick[open]").firstElementChild.getBoundingClientRect(); return [r.right - 8, Math.max(140, Math.min(r.top - 40, innerHeight - 20))]; })()`);
      for (const by of [60, 120, 200, -120, -400]) { await page.mouse.move(at[0]!, width > 900 ? 860 : 6); await page.mouse.wheel(0, by); await page.waitForTimeout(350); await look(page, `b${width} ${name} wheel ${by}`); if (by === 200 || by === -120) await shot(page, `b-${name.replace(" ", "")}-${by}`); } }
  });
  it(`(c)(d) ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page, low = width > 900 ? { width: 1280, height: 600 } : { width: 390, height: 600 }; await page.setViewportSize(low); await page.waitForTimeout(500);
    for (const name of ["Page", "Soft fill"]) { await openMenu(page, name); await look(page, `c${width} ${name}`); await shot(page, `c-${name.replace(" ", "")}`); say(`c${width} ${name} Reset off`, await js(page, `document.querySelector(".lg-pick[open] [data-role-reset]").disabled`), "pressed", await clickReset(page)); say(`c${width} ${name} dot`, await dot(page)); await shot(page, `c-${name.replace(" ", "")}-pressed`); await closeBox(page); }
    await page.setViewportSize({ width, height: width > 900 ? 900 : 844 }); await page.waitForTimeout(300);
    for (const name of ["Accent", "Soft fill"]) { await openMenu(page, name); await look(page, `d${width} ${name} before`);
      for (const [a, b] of width > 900 ? [[1280, 700], [1280, 500], [1500, 800], [1000, 700], [880, 700], [1280, 900]] : [[390, 600], [600, 700], [844, 390], [390, 844]]) { await page.setViewportSize({ width: a!, height: b! }); await page.waitForTimeout(400); await look(page, `d${width} ${name} ${a}x${b}`); }
      await closeBox(page); }
  });
  it(`(e) ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page;
    // the other colour lists of Themes
    for (const f of ["buttons", "cards"] as const) { try { await fold(page, f); const n = await js<number>(page, `(() => { const L = [...document.querySelectorAll(".lg-themes .lg-pick")].filter(p => !p.closest("[data-theme-role]") && p.getBoundingClientRect().width); L.forEach((p, i) => p.setAttribute("data-r2", i)); return L.length; })()`);
      for (let i = 0; i < n; i++) { await page.locator(`[data-r2="${i}"] > summary`).click({ timeout: 5000 }); await page.waitForTimeout(250); await look(page, `e${width} themes ${f} ${i}`); await closeBox(page); } } catch (e) { say(`e${width} ${f}`, String(e).slice(0, 200)); } }
    say(`e${width} Funnel box`, await js(page, `(() => { const e = [...document.querySelectorAll(".lg-themes select, .lg-themes summary")].find(e => /funnel/i.test(e.closest(".lg-set, label, div")?.textContent || "")); return e ? e.tagName + " " + (e.id || e.className) : "none"; })()`));
    // Templates: every colour list that can be seen
    await page.goto(`${w.edit}?variant=${w.second}#tab=templates`, { waitUntil: "domcontentloaded" }); await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500);
    await js(page, `document.querySelectorAll("#lg-quote-editor details:not(.lg-pick)").forEach(d => { if (!d.closest(".lg-themes")) d.open = true; })`); await page.waitForTimeout(400); await shot(page, "e-templates");
    const n = await js<number>(page, `(() => { const L = [...document.querySelectorAll(".lg-pick")].filter(p => !p.closest(".lg-themes") && p.getBoundingClientRect().width); document.querySelectorAll("[data-r2]").forEach(e => e.removeAttribute("data-r2")); L.forEach((p, i) => p.setAttribute("data-r2", i)); return L.length; })()`);
    say(`e${width} templates lists`, n);
    for (let i = 0; i < Math.min(n, 4); i++) try { await page.locator(`[data-r2="${i}"] > summary`).click({ timeout: 5000 }); await page.waitForTimeout(250); await look(page, `e${width} templates ${i}`); if (!i) await shot(page, "e-templates-open"); await closeBox(page); } catch (e) { say(`e${width} templates ${i}`, String(e).slice(0, 200)); }
  });
});
