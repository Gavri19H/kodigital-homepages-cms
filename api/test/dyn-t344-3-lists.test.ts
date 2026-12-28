// T344.3: the lists of Sections and Auctions and the auction buckets: understood by older browsers, and a whole ring for the keyboard. From the page tasks/T344-order.md alone.
import { expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { notEs5 } from "./helpers/dyn-t344-es5";
import { noteFault } from "./helpers/dyn-t344-steps";
import { messagesScript } from "../src/admin/leadgen/studio/messages";
import { TABS } from "./helpers/dyn-t233-page";
import { openList, read, trial, url } from "./helpers/dyn-t233-pick";
import { EDITOR, openStage, type Tab } from "./helpers/t39-stage";

const T = { timeout: 190_000 }, WIDTHS = [1280, 390] as const, LISTS = [["sections", "Status"], ["auction", "Status"]] as const;
async function open(width: number, run: (p: Tab, s: Awaited<ReturnType<typeof openStage>>) => Promise<void>) {
  const s = await openStage({ seedOffers: true, runtimeAssets: true, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try { const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(8000); await run(p, s); } finally { await s.close(); } }
async function list(p: Tab, path: string) { await p.goto(`${EDITOR}/admin/leadgen/${path}`); await p.locator("[data-builder-rows]").first().waitFor(); await p.evaluate("document.fonts.ready.then(() => 0)"); }

/** Words of the script that the lists and the buckets share; on the page of the buckets the inspector's own code is judged by nobody here. */
const flat = (t: string) => t.replace(/\s+/g, " "), inShared = (e: string) => flat(messagesScript).includes(e.slice(e.indexOf("…") + 1, -1).trim());

// Line 1: every script, whole, those of a file too.
// The page of the buckets also carries the scripts of the inspector, newer all through and named nowhere on the page: they are counted and printed, not judged.
it("T344.3 line 1: every script of Sections and Auctions, and the shared one of the auction buckets, is understood as ES5", T, () => open(1280, async (_p, s) => {
  const auctions = (s.db.prepare("SELECT public_id AS x FROM leadgen_auctions").all() as { x: string }[]).map(r => r.x), bad = new Set<string>(); let read = 0, buckets = 0;
  const pages = ["/admin/leadgen/sections", "/admin/leadgen/sections?status=archived", "/admin/leadgen/auction", "/admin/leadgen/auction?status=archived", ...auctions.map(a => `/admin/leadgen/auction/${a}/edit`)], done = new Set<string>(), others = new Set<string>(); let shared = 0;
  for (let i = 0; i < pages.length && i < 30; i++) { const res = await s.ask(pages[i]!, { method: "GET" }), html = await res.text(); expect(res.status, pages[i]).toBe(200); if (/bucket/i.test(html)) buckets++;
    for (const m of html.matchAll(/href="([^"]*\?share=[^"&]+)/g)) { const u = new URL(m[1]!.replace(/&amp;/g, "&"), EDITOR + pages[i]); if (!pages.includes(u.pathname + u.search)) pages.push(u.pathname + u.search); }
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) { if (/type="(application\/(ld\+)?json|text\/template)"/i.test(m[1]!)) continue; const src = /\bsrc="([^"]+)"/.exec(m[1]!)?.[1]; let code = m[2]!;
      if (src) { if (!src.startsWith("/") || done.has(src)) continue; done.add(src); const r = await s.ask(src.replace(/&amp;/g, "&"), { method: "GET" }); if (r.status !== 200) { others.add(`${src} answers ${r.status} here`); continue; } code = await r.text(); }
      read++; const bucket = pages[i]!.endsWith("/edit") || pages[i]!.includes("share="), ours = !bucket || !src && /__studio\.messages\s*=/.test(code); if (bucket && ours) shared++; for (const e of notEs5(code)) (!bucket || ours && inShared(e) ? bad : others).add(`${src ?? pages[i]!.replace(/lga_\w+/, "…").replace(/share=.*/, "share=…")}: ${e}`); } }
  console.log("T344 NOTE others " + others.size + ": " + [...others].slice(0, 4).join(" ; ").slice(0, 700)); expect(shared, "the shared script on the pages with buckets").toBeGreaterThan(0); expect(read, "scripts read").toBeGreaterThan(5); expect(buckets, "pages with buckets").toBeGreaterThan(2); expect(notEs5("var a = 1; let b = 2;"), "the reader sees a newer word").toHaveLength(1); expect([...bad]).toEqual([]);
}));

// Line 2: the three things that the shared script does.
for (const width of WIDTHS) for (const [path] of LISTS) it(`T344.3 line 2 ${width} ${path}: a filter, a ‘⋯’ menu and the question before archiving work`, T, () => open(width, async (p, s) => {
  await list(p, path); const table = path === "sections" ? "leadgen_sections" : "leadgen_auctions", archived = () => Number((s.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE status = 'archived'`).get() as { n: number }).n), was = archived();
  if (path === "sections" || width === 390) { const f = p.locator("details.builder-filter, .builder-filter").filter({ visible: true }).first(); await f.locator("summary").click(); await f.locator(".builder-pop").waitFor({ state: "visible" }); await p.keyboard.press("Escape"); await f.locator(".builder-pop").waitFor({ state: "hidden" }); }
  const asked: string[] = []; p.removeAllListeners("dialog"); p.on("dialog", d => { asked.push(d.message()); void d.dismiss(); }); // the browser's own question: Cancel
  await p.getByRole("button", { name: /^More actions for/ }).filter({ visible: true }).first().click(); const item = p.getByRole("menuitem", { name: "Archive", exact: true }).filter({ visible: true }); await item.waitFor(); await item.click();
  await expect.poll(() => asked.join(), { timeout: 6000, message: "the question" }).toMatch(/archive/i); await p.waitForTimeout(500); expect(asked, "asked once").toHaveLength(1); expect(archived(), "nothing is archived after Cancel").toBe(was);
}));

// Lines 3 and 4: the ring, as it is drawn.
interface Ring { words: string; chosen: boolean; bad: string[] }
const HERE = `(() => { const e = document.activeElement, s = getComputedStyle(e), r = e.getBoundingClientRect(), w = s.outlineStyle === "none" ? 0 : parseFloat(s.outlineWidth), off = parseFloat(s.outlineOffset), bad = [];
  if (w < 1) bad.push("no ring"); else { if (off > -w + .01) bad.push("the ring lies " + (off + w) + "px outside the choice"); if (s.outlineColor !== s.color) bad.push("ring " + s.outlineColor + ", words " + s.color);
    const o = { l: r.left - off - w, t: r.top - off - w, r: r.right + off + w, b: r.bottom + off + w }; for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) { const c = getComputedStyle(p); if (c.overflowX === "visible" && c.overflowY === "visible") continue; const b = p.getBoundingClientRect(), L = b.left + p.clientLeft, U = b.top + p.clientTop;
      const cut = Math.max(L - o.l, U - o.t, o.r - L - p.clientWidth, o.b - U - p.clientHeight); if (cut > .6 && p !== document.body) { bad.push("the ring is cut by " + cut.toFixed(1) + "px"); break; } } if (o.l < 0 || o.r > innerWidth || o.t < 0 || o.b > innerHeight) bad.push("the ring is out of the window"); }
  return { words: e.textContent.trim(), chosen: e.hasAttribute("aria-current"), bad }; })()`;
const PLACES = (box: string) => `JSON.stringify([...document.querySelectorAll('${box}, ${box} a')].filter(e => e.checkVisibility()).flatMap(e => { const g = document.createRange(); g.selectNodeContents(e); return [e, g].map(x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(n => Math.round(n * 10) / 10); }); }))`;
/** Goes through all choices of the status with Tab alone, from the control before the first one. */
async function rings(p: Tab, width: number, name: string): Promise<Ring[]> {
  const root = width === 1280 ? `.builder-filter-bar[aria-label="${name}"]` : "[data-t344-pop]", mark = width === 1280 ? "" : `[...document.querySelectorAll(".builder-filter")].find(e => e.checkVisibility() && e.querySelector("summary")?.checkVisibility() && /archived/i.test(e.querySelector(".builder-pop")?.textContent || ""))`;
  if (mark) { await p.evaluate(`${mark}.querySelector(".builder-pop").setAttribute("data-t344-pop", "")`); await p.evaluate(`${mark}.querySelector("summary").focus()`); await p.keyboard.press("Enter"); await p.locator(root).waitFor({ state: "visible" }); }
  const count = await p.locator(root + " a").count(); expect(count, "choices of the status").toBeGreaterThan(2); const rest = await p.evaluate(PLACES(root)), out: Ring[] = [];
  if (!mark) await p.evaluate(`document.querySelector('${root} a').focus({ preventScroll: true })`).then(() => p.keyboard.press("Shift+Tab"));
  for (let i = 0; i < 12 && out.length < count; i++) { await p.keyboard.press("Tab"); if (!await p.evaluate(`!!document.activeElement.closest('${root}')`)) continue; await p.waitForTimeout(200);
    const r = await p.evaluate(HERE) as Ring; if (await p.evaluate(PLACES(root)) !== rest) r.bad.push("something moved"); out.push(r); }
  expect(out.length, "choices reached with Tab").toBe(count); expect(out.filter(r => r.chosen).length, "one is the chosen one").toBe(1); return out; }
const told = (rs: Ring[]) => rs.filter(r => r.bad.length).map(r => `${r.words}${r.chosen ? " (chosen)" : ""}: ${r.bad.join(", ")}`);
for (const width of WIDTHS) for (const [path, name] of LISTS) for (const pick of ["", "?status=archived"]) it(`T344.3 line ${width === 1280 ? 3 : 4} ${width} ${path}${pick}: with Tab every status shows a whole ring inside its edge, in the colour of its words, and nothing moves`, T, () => open(width, async p => {
  await list(p, path + pick); const seen = await rings(p, width, name);
  if (path === "sections" && !pick) { await picture(p, "list-sections-ring"); const plant = `document.activeElement.style.cssText = `; await p.evaluate(plant + `"outline:2px solid currentColor !important;outline-offset:-3px !important"`); expect((await p.evaluate(HERE) as Ring).bad, "a right ring").toEqual([]);
    await p.evaluate(plant + `"outline:2px solid currentColor !important;outline-offset:12px !important"`); const red = (await p.evaluate(HERE) as Ring).bad; expect(red.join(), "the planted ring").toMatch(/outside.*cut/); noteFault(`T344.3 a ring cut off ${width}`, red.join(", ")); }
  expect(told(seen)).toEqual([]);
}));
for (const width of WIDTHS) it(`T344.3 line 3 ${width}, leave alone: a link that stands alone in a text keeps its ring outside its words`, T, () => open(width, async p => {
  await list(p, "sections"); const at = await p.evaluate(`(() => { const e = [...document.querySelectorAll("[data-builder] a:not([class]), [data-builder] .builder-name")].find(e => e.checkVisibility() && !e.closest(".builder-filter-bar, .builder-pop, nav") && e.matches("a, button, summary")); if (!e) return ""; e.setAttribute("data-t344-alone", ""); return e.textContent.trim(); })()`);
  if (!at) await p.evaluate(`{ const t = document.createElement("p"); t.innerHTML = "Words with <a href='#' data-t344-alone>one link</a> in them"; t.style.margin = "12px"; document.querySelector("[data-builder]").prepend(t); }`);
  await p.keyboard.press("Tab"); await p.evaluate(`document.querySelector("[data-t344-alone]").focus()`); const s = await p.evaluate(`(s => [s.outlineStyle, parseFloat(s.outlineWidth), parseFloat(s.outlineOffset)])(getComputedStyle(document.activeElement))`) as [string, number, number];
  expect(s[0], at as string).not.toBe("none"); expect(s[2], "offset of the ring").toBeGreaterThanOrEqual(0);
}));

const MARK = { sections: "sections", auction: "auction" } as const;
for (const width of WIDTHS) for (const k of ["sections", "auction"] as const) it(`T344.3 design ${width}: list-${k === "auction" ? "auctions" : k} keeps the rules`, T, async () => { const bad = await trial(width, async (w, out) => {
  await openList(w, MARK[k]); await read(w, k, true); await picture(w.p, k === "auction" ? "list-auctions" : "list-sections");
  for (const f of await judge(w.p, { root: "[data-t233-root]", content: "[data-t233-own], [data-t233-card], [data-t233-dates]", tabs: TABS, tabsAt: "[data-t233-tab]" })) out.push(`${f.rule}: ${f.says}`); expect(w.p.url()).toBe(url(k));
}); expect(bad).toEqual([]); });
