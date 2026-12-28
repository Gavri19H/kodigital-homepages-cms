import type { Locator, Page } from "playwright";
type At = Page | Locator;
const N = JSON.stringify;
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// TEST-PIECES.md 1-3, unchanged
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export async function byName(area: At, name: string, css = "button, a, summary, [role=button], [role=tab], [role=menuitem]") {
  const all = area.locator(css), names = await all.evaluateAll((es: any[]) => es.map(e => {
    const out: string[] = [], walker = e.ownerDocument.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, [aria-hidden=true]") &&
      n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(n.data);
    return out.join(" ").replace(/\s+/g, " ").trim(); })); const hit = names.flatMap((n, i) => n === name ? [i] : []);
  check(hit.length === 1, `one "${name}" in sight`, names.filter(Boolean)); return all.nth(hit[0]!); }
export async function toTop(inner: Locator) {
  await inner.evaluate((e: any) => { for (let up = e; up; up = up.parentElement) up.scrollTop = 0; e.ownerDocument.defaultView.scrollTo(0, 0); });
  await settle(inner.page()); }
export async function notWhole(item: Locator): Promise<string> { check(await item.count() === 1, "one element to measure", await item.count());
  return item.evaluate((e: any) => { const w = globalThis as any, d = w.document, r = e.getBoundingClientRect(), by: string[] = [];
    let left = Math.max(r.left, 0), top = Math.max(r.top, 0), right = Math.min(r.right, w.innerWidth), bottom = Math.min(r.bottom, w.innerHeight);
    for (let p = w.getComputedStyle(e).position === "fixed" ? null : e.parentElement; p && p !== d.body && p !== d.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; }
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) by.push("not drawn");
    if (left > r.left + 1 || top > r.top + 1 || right < r.right - 1 || bottom < r.bottom - 1) by.push("cut by the window or a scrolling area");
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches("input, textarea")) by.push("its own words are cut");
    if (!by.length) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = d.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) by.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing")); }
    return by.length ? JSON.stringify({ by, left: r.left, top: r.top, right: r.right, bottom: r.bottom, window: [w.innerWidth, w.innerHeight] }) : "";
  }); }
