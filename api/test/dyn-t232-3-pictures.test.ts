// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T232, extra pictures for the review only, never merged. It judges nothing: it opens a view, takes the side panel whole and prints the spaces round every fold.
import { afterAll, beforeAll, describe, it } from "vitest";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { API, editSection } from "./helpers/t39-stage";
import { editor, openStage } from "./helpers/t41-stage";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";

const PANEL = ".studio-cell-inspector";
const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt"));
const say = (t: string) => process.stdout.write("T232-P " + t + "\n");
let s: any, ids: any;

const EYES = String.raw`window.P3 ||= (() => {
  const clean = t => (t || "").replace(/\s+/g, " ").trim(), seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1; };
  const root = () => [...document.querySelectorAll("${PANEL}")].find(seen), name = e => clean(clean(e.innerText).replace(/[▸▾►▼▶▹▿⌄›˅]/g, ""));
  const heads = () => [...root().querySelectorAll("summary, [aria-expanded]")].filter(e => seen(e) && !e.matches("input, select") && !e.closest("[role=menu], dialog") && !/menu|listbox|dialog/.test(e.getAttribute("aria-haspopup") || "") && /[a-z]/i.test(name(e)));
  const isOpen = e => e.tagName === "SUMMARY" ? e.parentElement.open : e.getAttribute("aria-expanded") === "true";
  const body = e => e.tagName === "SUMMARY" ? [...e.parentElement.children].filter(c => c !== e) : [document.getElementById(e.getAttribute("aria-controls")) || e.nextElementSibling].filter(Boolean);
  const list = () => heads().map(e => ({ name: name(e), open: isOpen(e) }));
  const mark = i => { for (const e of document.querySelectorAll("[data-p3]")) e.removeAttribute("data-p3"); heads()[i].setAttribute("data-p3", ""); return true; };
  const words = e => { const w = document.createTreeWalker(e, 4); for (let n; n = w.nextNode();) if (/[a-z]/i.test(n.data) && seen(n.parentElement)) { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); } return e.getBoundingClientRect(); };
  /** Everything seen in the panel: a text, a control, a picture, a box with an edge or a ground of its own (not one that holds a fold). */
  const things = () => { const R = root(), out = [], hs = heads(), clear = c => /^rgba\(.*, 0\)$|transparent/.test(c), ground = getComputedStyle(R).backgroundColor, add = (el, b, says) => b.width > 1 && b.height > 1 && out.push({ el, top: b.top, bottom: b.bottom, says: clean(says).slice(0, 30) });
    const w = document.createTreeWalker(R, 4); for (let n; n = w.nextNode();) { const p = n.parentElement; if (!clean(n.data) || p.closest("select, textarea, script, style") || !seen(p)) continue; const r = document.createRange(); r.selectNodeContents(n); add(p, r.getBoundingClientRect(), n.data); }
    for (const e of R.querySelectorAll("*")) { if (!seen(e) || e.closest("svg") && e.tagName !== "svg" || e.matches("option, summary") || hs.some(h => e.contains(h))) continue; const c = getComputedStyle(e), edge = ["Top", "Right", "Bottom", "Left"].every(k => parseFloat(c["border" + k + "Width"]) > 0 && !clear(c["border" + k + "Color"]));
      if (e.matches("input:not([type=hidden]), select, textarea, img, svg, canvas, [role=switch]") || edge || !clear(c.backgroundColor) && c.backgroundColor !== ground) add(e, e.getBoundingClientRect(), e.getAttribute("aria-label") || e.innerText || e.tagName); }
    return out; };
  /** The nearest straight line over a name, read from the picture. */
  const reader = async (png, o) => { const im = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: "image/png" })), c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, im.width, im.height).data, W = im.width, H = im.height, k = W / o.width;
    const at = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; }, far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    return e => { const w = words(e), h = e.getBoundingClientRect(), mid = Math.round(((w.top + w.bottom) / 2 - o.y) * k), M = Math.min(W - 1, Math.max(0, Math.round(((h.left + h.right) / 2 - o.x) * k))), need = h.width * k * 0.6, n = new Map();
      for (let y = Math.max(0, mid - 6); y < Math.min(H, mid + 6); y++) for (let x = Math.max(0, Math.round((h.left - o.x) * k)); x < Math.min(W, (h.right - o.x) * k); x++) { const q = at(x, y).join(); n.set(q, (n.get(q) || 0) + 1); }
      if (!n.size) return null; const ground = [...n].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
      for (let y = Math.min(H - 1, Math.round((w.top - o.y) * k)); y >= 0; y--) { const m = at(M, y); if (far(m, ground) < 6) continue; let a = M, b = M; while (a > 0 && far(at(a - 1, y), m) < 4) a--; while (b < W - 1 && far(at(b + 1, y), m) < 4) b++; if (b - a < need) continue; let t = 1; while (y - t >= 0 && far(at(M, y - t), m) < 4) t++; return { top: o.y + (y - t + 1) / k, bottom: o.y + (y + 1) / k, colour: m.join(", ") }; }
      return null; }; };
  const px = x => x == null ? "?" : (Math.round(x * 10) / 10) + "px";
  const measure = async (png, o) => { const read = await reader(png, o), hs = heads(), all = things(), lines = hs.map(read), out = [];
    hs.forEach((e, i) => { const w = words(e), line = lines[i], depth = hs.filter(h => h !== e && body(h).some(b => b.contains(e))).length, before = line && all.filter(t => !e.contains(t.el) && t.bottom <= line.top + 1).sort((a, b) => b.bottom - a.bottom)[0];
      let t = "  ".repeat(depth) + '"' + name(e).slice(0, 60) + '" ' + (isOpen(e) ? "OPEN" : "closed") + ": above its line " + (before ? px(line.top - before.bottom) + ' (after "' + before.says + '")' : line ? "nothing above" : "NO LINE FOUND") + (line ? ", line to name " + px(w.top - line.bottom) + ", line " + px(line.bottom - line.top) + " rgb(" + line.colour + ")" : "");
      if (isOpen(e)) { const B = body(e), In = all.filter(t => B.some(b => b.contains(t.el))); if (!In.length) t += "; NOTHING SEEN INSIDE"; else { const first = In.reduce((a, b) => b.top < a.top ? b : a), last = In.reduce((a, b) => b.bottom > a.bottom ? b : a), j = hs.findIndex((h, x) => x > i && !B.some(b => b.contains(h))), next = j < 0 ? null : lines[j];
        const after = all.filter(t => !B.some(b => b.contains(t.el)) && t.top >= last.bottom - 1 && (!next || t.bottom <= next.top + 1)).sort((a, b) => a.top - b.top)[0];
        t += '; name\'s foot to first inside "' + first.says + '" ' + px(first.top - w.bottom) + '; last inside "' + last.says + '" to the next line ' + (next ? px(next.top - last.bottom) + ' (of "' + name(hs[j]).slice(0, 40) + '")' : j < 0 ? "none, it is the last fold; to the panel's end " + px(root().getBoundingClientRect().bottom - last.bottom) : "NO LINE FOUND") + (after ? '; but something stands between: "' + after.says + '" after ' + px(after.top - last.bottom) : ""); } }
      out.push(t); }); return out; };
  /** How much of the panel is out of sight: below the window, or in a box that scrolls. */
  const hidden = () => { const R = root(), up = []; for (let p = R.parentElement; p; p = p.parentElement) up.push(p); const roll = [R, ...R.querySelectorAll("*"), ...up].filter(e => !e.matches("textarea, select, input") && /auto|scroll/.test(getComputedStyle(e).overflowY) && (e.contains(R) || e.clientHeight > R.clientHeight * 0.45) && (e.contains(R) ? R.getBoundingClientRect().bottom > e.getBoundingClientRect().bottom + 1 : true)).map(e => e.scrollHeight - e.clientHeight); return Math.ceil(Math.max(0, R.getBoundingClientRect().bottom - innerHeight, ...roll)); };
  const box = () => { const b = root().getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; };
  return { heads, list, mark, measure, hidden, box };
})()`;

beforeAll(async () => {
  s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  ids = await loadFixture(async (method, path, body) => {
    const res = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  }, sample, id => markOlderEngine(s.db, id));
}, 180_000);
afterAll(async () => { await s?.close(); }, 60_000);

for (const width of [390, 1280]) describe(width + "px", () => {
  let p: any;
  const high = width === 390 ? 844 : 900, eyes = (code: string) => p.evaluate(`${EYES}; ${code}`), seenIn = (sel: string) => p.locator(PANEL).locator(sel).filter({ visible: true });
  const exact = (t: string) => new RegExp("^\\s*" + t + "\\s*$", "i"), still = () => p.waitForTimeout(350);
  afterAll(async () => { await p?.context().close(); });

  async function load(entry: string) {
    p ??= await editor(s, width); p.setDefaultTimeout(8000); await p.setViewportSize({ width, height: high });
    await p.goto(new URL(editSection(ids.sections[entry], ids.quote)).href, { waitUntil: "load", timeout: 20_000 });
    await p.locator("[data-outline-current-section]").filter({ visible: true }).first().waitFor(); await p.evaluate("document.fonts.ready.then(() => true)"); await still();
  }
  async function tab(name: string) { const b = seenIn("[data-insp-tab-btn]").filter({ hasText: exact(name) }).first(); await b.click(); if (await b.getAttribute("aria-selected") !== "true") throw new Error("the tab " + name + " doesn't open"); await still(); }
  async function part(entry: string, view: string) {
    await load(entry); const qid = sample.screens.find((x: any) => x.entry === entry).section.content_json.components[1].question_id;
    await p.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().click(); await seenIn(`[data-insp-entry="${entry}"]`).first().waitFor(); await tab(view);
  }
  const list = (): Promise<{ name: string; open: boolean }[]> => eyes("P3.list()");
  async function press(i: number, open: boolean) {
    const now = (await list())[i]; if (now.open === open) return; await eyes(`P3.mark(${i})`); const at = p.locator("[data-p3]"), is = () => at.evaluate((e: any) => e.tagName === "SUMMARY" ? e.parentElement.open : e.getAttribute("aria-expanded") === "true");
    await at.click(); await still(); if (await at.count() && await is() !== open) { await at.evaluate((e: any) => e.click()); await still(); if (await is() !== open) throw new Error(`"${now.name}" doesn't ${open ? "open" : "close"}`); }
  }
  /** Opens the first fold of this name; when it isn't in sight, looks for it in the closed ones, and shuts those that don't hold it. */
  async function open(want: RegExp, deep = 2): Promise<boolean> {
    const l = await list(), i = l.findIndex(f => want.test(f.name)); if (i >= 0) { await press(i, true); return true; } if (!deep) return false;
    for (let k = 0; k < l.length; k++) { if (l[k].open) continue; await press(k, true); const more = await list(); if (more.length > l.length && await open(want, deep - 1)) { say(`${width} | "${want.source}" stood inside "${l[k].name}"`); return true; } await press(k, false); }
    return false;
  }
  async function shot(name: string) {
    await p.mouse.move(2, 2); await p.evaluate("document.activeElement?.blur()"); let tall = high, was = Infinity;
    for (let k = 0; k < 6; k++) { const more = await eyes("P3.hidden()"); if (more < 1 || more >= was || tall >= 7000) break; was = more; tall = Math.min(7000, tall + more + 8); await p.setViewportSize({ width, height: tall }); await still(); }
    await p.evaluate("window.scrollTo(0, 0); for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
    const left = await eyes("P3.hidden()"), box = await eyes("P3.box()"); for (const k of ["x", "y"]) box[k] = Math.max(0, Math.floor(box[k])); box.width = Math.min(width - box.x, Math.ceil(box.width)); box.height = Math.min(tall - box.y, Math.ceil(box.height));
    const png = await p.screenshot({ clip: box }), dir = process.env.DESIGN_PICS;
    if (dir) { mkdirSync(dir, { recursive: true }); const save = (n: string, clip: any) => p.screenshot({ path: join(dir, `x-${n}-${width}.png`), clip });
      if (width === 1280 && box.height > 1300) { const half = Math.ceil(box.height / 2); await save(name + "-1", { ...box, height: half + 20 }); await save(name + "-2", { ...box, y: box.y + half - 20, height: box.height - half + 20 }); } else await save(name, box); }
    say(`${width} | ${name} | panel ${box.width} x ${box.height}, window ${tall} high, still out of sight ${left}px`);
    for (const line of await eyes(`P3.measure(${JSON.stringify(png.toString("base64"))}, ${JSON.stringify(box)})`)) say(`${width} | ${name} | ${line}`);
  }
  /** The picture is taken also when a fold wasn't found; the test then says so in red. */
  const view = (name: string, work: () => Promise<string | void>) => it(name, async () => {
    let no: any = ""; try { no = await work() || ""; } catch (e) { no = String((e as Error).message).slice(0, 500); }
    if (no) say(`${width} | ${name} | NOT AS ASKED: ${no}`); await shot(name); if (no) throw new Error(no);
  });
  const need = async (want: RegExp) => await open(want) ? "" : `no fold ${want.source}; in sight: ${JSON.stringify((await list()).map(f => f.name))}`;

  view("heading-content", async () => { await part("part-headline", "Content"); const i = (await list()).findIndex(f => /^Advanced$/i.test(f.name)); if (i < 0) return "no Advanced"; await press(i, false); });
  view("iconlist-item-settings", async () => { await part("part-iconlist", "Content"); return need(/^Item settings/i); });
  view("plancards-plan-text", async () => { await part("part-plan-cards", "Content"); return need(/^Plan text/i); });
  view("planstages-picture-link", async () => { await part("part-plan-stages", "Content"); return need(/^Picture link/i); });
  view("checkout-messages", async () => {
    await part("part-checkout", "Content"); const group = /problems$|^buttons and labels|^busy/i, no = await need(group); if (no) return no;
    const l = await list(), on = l.findIndex(f => group.test(f.name)), next = l.findIndex((f, i) => i > on && group.test(f.name)); if (next < 0) return "only one message group"; await press(next, false);
  });
  for (const [name, entry] of [["dropdown-all-open", "part-dropdown"], ["multiselect-all-open", "part-multi-select"]]) view(name, async () => {
    await part(entry, "Content"); for (let k = 0; k < 30; k++) { const i = (await list()).findIndex(f => !f.open); if (i < 0) return; await press(i, true); } return "a fold always stays closed: they close one another";
  });
  view("heading-animation-more", async () => { await part("part-headline", "Animation"); return need(/^More$/i); });
  view("variable-more-formats", async () => {
    await part("part-headline", "Content"); await seenIn("[data-l1-value-button]").first().click(); const picker = p.locator("#lg-dyn-var-picker"); await picker.waitFor({ state: "visible" }); await still();
    const names = (await picker.getByRole("button").allInnerTexts()).map((t: string) => t.replace(/\s+/g, " ").trim()); say(`${width} | the picker offers ${JSON.stringify(names).slice(0, 600)}`);
    const i = names.findIndex((t: string) => /[a-z]{3}/i.test(t) && !/close|cancel|new|add|make|search|back/i.test(t)); if (i < 0) return "the picker offers no variable"; await picker.getByRole("button").nth(i).click(); await still();
    await seenIn("[data-l1-format-button]").first().click(); await still(); return need(/^More formats/i);
  });
  view("section-popup-all-colours", async () => {
    s.db.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(ids.sections["part-headline"]); await load("part-headline");
    await p.locator("[data-outline-current-section]").filter({ visible: true }).first().click(); await seenIn("[data-insp-entry=section-settings]").first().waitFor(); await tab("Content");
    return await need(/^Colours$/i) || await need(/^All 14 colours$/i);
  });
});
