// T154, repair 1: where the opened colour menu stands (builds/DESIGN.md, "Phone and computer"). All fourteen colours, opened as a person does, at 390 and 1280.
// The name of its own colour stays free, the top bar and the two rows of tabs aren't touched, the whole menu is in the window, every row in it is reached. Every kind has its planted break.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { COLOURS, FOURTEEN, STEPS, fold, j, js, toStart, until } from "./helpers/dyn-t121-themes";
import { RESETS, closeBox, openMenu, startVersion, style, undoStyle, verdict, type World } from "./helpers/dyn-t154-version";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 420_000 };
const COMMON = COLOURS.filter(c => c[2]).map(c => c[1]), REST = COLOURS.filter(c => !c[2]).map(c => c[1]);
const PICTURES: Record<string, string> = { Page: "place-page", "Soft fill": "place-colour", "Second button": "place-last" };
const where = (name: string) => REST.includes(name) ? "more" : "top";
const save = (file: string, text: string) => { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, file), text); } };
const breaks: string[] = [], places: string[] = [];

/** The menu as it is painted: the box with ground and shadow. */
const MENU = `(() => { for (let e = T121.at("menu"), i = 0; e && i < 5; e = e.parentElement, i++) if (getComputedStyle(e).boxShadow !== "none" && T121.hex(getComputedStyle(e).backgroundColor)) return e; return T121.at("menu"); })()`;
/** The painted words of the colour's own name in the settings: the text itself. */
const NAME = (name: string) => `(() => { const M = ${MENU}, f = T121.find(${j(`^${name}$`)}, ${j(where(name))}, "colour")[0]; if (!f) return null; const R = T121.rowBox(f[0], f[1]), t = document.createTreeWalker(R, 4); for (let x; (x = t.nextNode()); ) if (T121.base(x.data) === ${j(name)} && T121.seen(x.parentElement) && !M?.contains(x)) return x; return null; })()`;
/** The bar's row and the two rows of tabs, with what stands in them. */
const BARS = `(() => { const C = T121.q(T121.CLICK).filter(e => !T121.at("col")?.contains(e) && !${MENU}?.contains(e)), say = e => [T121.text(e), T121.spoken(e)], one = re => C.find(e => say(e).some(t => re.test(t)));
  const join = (a, b) => { let p = a; while (p && !p.contains(b)) p = p.parentElement; return p; }, save = one(/^save$/i), back = one(/^(back|all quotes|quotes)\\b/i), launch = one(/^launch$/i), screens = one(/^screens$/i), themes = C.find(e => T121.text(e) === "Themes"); let sub = themes; while (sub && C.filter(e => sub.contains(e)).length < 2) sub = sub.parentElement;
  const out = [["the top bar", save && back && join(save, back)], ["the row of tabs", launch && screens && join(launch, screens)], ["the second row of tabs", sub]];
  return out.map(([n, e]) => ({ n, e, parts: e ? T121.q("*", e).filter(x => x.matches(T121.CLICK) || (T121.own(x) && !x.closest(T121.CLICK))) : [] })); })()`;
type Kind = "name" | "bars" | "window" | "rows";
type Found = Record<Kind, string[]>;
const KINDS: Kind[] = ["name", "bars", "window", "rows"];

/** Points 1, 2 and 3 of the order, read from the open menu. */
const READ = (name: string) => `(() => { const M = ${MENU}, out = { name: [], bars: [], window: [], rows: [], at: "" }, n = v => Math.round(v), box = r => n(r.left) + "," + n(r.top) + " to " + n(r.right) + "," + n(r.bottom); if (!M || !T121.seen(M)) { for (const k of ${j(KINDS)}) out[k].push("the menu isn't open"); return out; }
  const m = M.getBoundingClientRect(), over = r => [Math.min(r.right, m.right, innerWidth) - Math.max(r.left, m.left, 0), Math.min(r.bottom, m.bottom, innerHeight) - Math.max(r.top, m.top, 0)], who = e => e ? (T121.text(e) || T121.spoken(e) || e.tagName.toLowerCase()).slice(0, 40) : "nothing", kin = (h, e) => !!h && (h === e || e.contains(h) || h.contains(e));
  // 1. the name
  const t = ${NAME(name)}; if (!t) out.name.push("its name isn't painted in the settings"); else { const e = t.parentElement, g = document.createRange(); g.selectNodeContents(t); const r = g.getBoundingClientRect(), [x, y] = over(r); out.at = "name " + box(r) + ", menu " + box(m);
    if (x > 1 && y > 1) out.name.push("the menu (" + box(m) + ") lies over the name (" + box(r) + ") by " + n(x) + " x " + n(y) + " px");
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.name.push("the name (" + box(r) + ") isn't whole in the window");
    if (getComputedStyle(e).display !== "inline" && getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1) out.name.push("the name is cut: " + e.scrollWidth + " px of words in " + e.clientWidth);
    const bad = []; for (const a of [0.03, 0.2, 0.4, 0.6, 0.8, 0.97]) for (const b of [0.3, 0.7]) { const h = document.elementFromPoint(r.left + r.width * a, r.top + r.height * b); if (h && M.contains(h)) bad.push("the menu"); else if (!kin(h, e)) bad.push(who(h)); } if (bad.length) out.name.push(bad.length + " of 12 points on the name hit " + [...new Set(bad)].join(", ")); }
  // 2. the bars, as far as they are in sight: their rectangle, cut by the window and by everything around them that scrolls or cuts. No hit test: a layer without paint may lie under an open menu
  const sight = e => { let { left, top, right, bottom } = e.getBoundingClientRect(); left = Math.max(left, 0); top = Math.max(top, 0); right = Math.min(right, innerWidth); bottom = Math.min(bottom, innerHeight); for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const c = getComputedStyle(p), v = p.getBoundingClientRect(); if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); } if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } } return { left, top, right, bottom }; };
  const hit = e => { const r = sight(e), [x, y] = r.right - r.left > 1 && r.bottom - r.top > 1 ? over(r) : [0, 0]; return x > 1 && y > 1 ? { r, x, y } : null; }, B = ${BARS}; out.at += ", bars " + B.map(b => { if (!b.e) return "?"; const r = sight(b.e); return r.bottom - r.top > 1 ? n(r.top) + "-" + n(r.bottom) : "out of sight"; }).join(" ");
  for (const b of B) { if (!b.e || !b.parts.length) { out.bars.push(b.n + " isn't found"); continue; } const a = hit(b.e), P = b.parts.map(e => [e, hit(e)]).filter(p => p[1]);
    if (a) out.bars.push("the menu (" + box(m) + ") lies over " + b.n + " (" + box(a.r) + ") by " + n(a.x) + " x " + n(a.y) + " px"); if (P.length) out.bars.push("in " + b.n + " the menu lies over " + [...new Set(P.map(p => who(p[0])))].join(", ")); }
  // 3. the window and the rows
  if (m.left < -1 || m.top < -1 || m.right > innerWidth + 1 || m.bottom > innerHeight + 1) out.window.push("the menu (" + box(m) + ") isn't whole in the window of " + innerWidth + " x " + innerHeight);
  const rows = [...${j([...FOURTEEN, ...STEPS, "Apply"])}.map(k => [k, T121.q(T121.CLICK, M).find(e => T121.is(e, k))]), ["the exact colour", T121.exact().find(e => M.contains(e) && e.type !== "color")], ["Reset to inherited", (e => e && (e.closest(T121.CLICK) || e))(${RESETS}[0])]];
  const scrolls = [M, ...M.querySelectorAll("*")].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1), was = scrolls.map(e => e.scrollTop);
  for (const [k, e] of rows) { if (!e || !M.contains(e)) { out.rows.push(k + " isn't in the menu"); continue; } const S = scrolls.filter(x => x.contains(e) && x !== e); let ok = false, last = "";
    for (const a of S.length ? [0.5, 0, 1] : [0]) { for (const x of S) { const r = e.getBoundingClientRect(), v = x.getBoundingClientRect(); x.scrollTop += r.top - v.top - x.clientTop - (x.clientHeight - r.height) * a; } const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); if (h && M.contains(h) && kin(h, e)) { ok = true; break; } last = "its middle " + n(x) + "," + n(y) + (x < 0 || y < 0 || x > innerWidth || y > innerHeight ? " is outside the window" : " hits " + who(h)); }
    if (!ok) out.rows.push(k + " can't be reached: " + last); }
  scrolls.forEach((e, i) => { e.scrollTop = was[i]; }); return out; })()`;
const read = (page: Page, name: string) => js<Found & { at: string }>(page, READ(name));

/** The same box pressed again after the page or the column was scrolled by hand. */
async function pressAgain(page: Page, name: string): Promise<void> {
  if (!await js<boolean>(page, `(() => { T121.forget(); T121.old(); const f = T121.find(${j(`^${name}$`)}, ${j(where(name))}, "colour")[0]; return T121.press(f && f[0]); })()`)) throw new Error(`no box ${name} to press again`);
  await page.locator("[data-t121-press]").click({ timeout: 6000 }); const m = await until(page, () => js<{ miss: string[] }>(page, `T121.menu(${j(FOURTEEN)})`), x => !x.miss.length, 3000); if (m.miss.length) throw new Error(`${name} pressed again lacks ${m.miss.join(", ")}`); await page.waitForTimeout(250);
}
/** What scrolls the settings: the column at 1280, the page or a box around it at 390. */
const SCROLLER = `(() => { let e = T121.at("col"); const can = e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1; while (e && !can(e)) e = e.parentElement; return e || [...T121.at("col").querySelectorAll("*")].find(can) || document.scrollingElement; })()`;
const scrollTo = (page: Page, y: number) => js<number>(page, `(() => { const e = ${SCROLLER}; e.scrollTop = ${y}; return Math.round(e.scrollTop); })()`);
/** The box low or high in the window, as a person may have scrolled the page; where it really stands then. */
const boxAt = (page: Page, name: string, y: number) => js<number>(page, `(() => { const e = ${SCROLLER}, b = T121.find(${j(`^${name}$`)}, ${j(where(name))}, "colour")[0][0]; e.scrollTop += b.getBoundingClientRect().top - ${y}; return Math.round(b.getBoundingClientRect().top); })()`);

for (const width of [390, 1280]) describe(`${width}px`, () => {
  /** Every colour of a group, one after the other in one opened page, in every place of the scroll. */
  async function look(names: string[]): Promise<string[]> {
    w = await startVersion(width); const page = w.page, F: string[] = []; if (names === REST) await fold(page, "more");
    for (const name of names) {
      const at: [string, () => Promise<string>][] = [["as the press leaves it", async () => { if (width > 900) await scrollTo(page, 0); await openMenu(page, name); return ""; }]];
      if (width > 900 && names === REST) at.push(["the column at its end", async () => { const y = await scrollTo(page, 1e6); await page.waitForTimeout(150); await pressAgain(page, name); return ` (scrolled ${y} px)`; }]);
      if (width < 900) for (const [say, y] of [["its box low in the window", 790], ["its box high in the window", 130]] as const) at.push([say, async () => { const y1 = await boxAt(page, name, y); await page.waitForTimeout(150); await pressAgain(page, name); return ` (box at ${y1} before the press)`; }]);
      for (const [say, open] of at) {
        try { const more = await open(), r = await read(page, name); places.push(`${name} ${width}, ${say}${more} | ${r.at} | ${KINDS.map(k => `${k} ${r[k].length ? "WRONG" : "right"}`).join(", ")}`); for (const k of KINDS) for (const x of r[k]) F.push(`${name} ${width}, ${say}: ${x}`);
          if (say === at[0]![0] && PICTURES[name] && process.env.DESIGN_PICS) { mkdirSync(process.env.DESIGN_PICS, { recursive: true }); await page.screenshot({ path: join(process.env.DESIGN_PICS, `${PICTURES[name]}-${width}.png`) }); }
        } catch (e) { F.push(`SET-UP ${name} ${width}, ${say}: ${(e as Error).message.slice(0, 500)}`); }
        await closeBox(page);
      }
    }
    save(`PLACES-${width}.md`, places.join("\n") + "\n"); return F;
  }
  it(`the menu of each common colour ${width}`, T, async () => { verdict(await look(COMMON)); });
  it(`the menu of each colour under More colours ${width}`, T, async () => { verdict(await look(REST)); });

  it(`the planted breaks ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page, F: string[] = [];
    /** The menu's upper left corner put on a point of the window. */
    const move = (x: string, y: string) => js(page, `(() => { const M = ${MENU}; if (!M.hasAttribute("data-t154-was")) M.setAttribute("data-t154-was", M.getAttribute("style") ?? ""); for (const [k, v] of [["transition", "none"], ["animation", "none"], ["translate", "0px 0px"]]) M.style.setProperty(k, v, "important"); const m = M.getBoundingClientRect(); M.style.setProperty("translate", (${x} - m.left) + "px " + (${y} - m.top) + "px", "important"); })()`);
    const nameBox = (side: string) => `(() => { const g = document.createRange(); g.selectNodeContents(${NAME("Accent")}); return g.getBoundingClientRect().${side}; })()`, bar = (i: number, side: string) => `${BARS}[${i}].e.getBoundingClientRect().${side}`;
    const saveBox = (side: string) => `${BARS}[0].parts.find(e => T121.text(e) === "Save").getBoundingClientRect().${side}`, row = (k: string) => `T121.q(T121.CLICK, ${MENU}).find(e => T121.is(e, ${j(k)}))`;
    const faults: [Kind, string, () => Promise<unknown>][] = [
      ["name", "the menu moved over the name", () => move(`${nameBox("left")} - 4`, `${nameBox("top")} - 4`)],
      ["bars", "the menu moved over Save", () => move(`${saveBox("right")} - ${MENU}.offsetWidth`, `${saveBox("top")} + 4`)],
      ["bars", "the menu moved over the second row of tabs", () => move(`${bar(2, "left")} + 2`, `${bar(2, "top")} + 6`)],
      ["window", "the menu moved out of the window", () => move("innerWidth - 40", "200")],
      ["rows", "Lighter laid over Darker", () => js(page, `(() => { const a = ${row("Darker")}, b = ${row("Lighter")}, r = a.getBoundingClientRect(), s = b.getBoundingClientRect(); b.setAttribute("data-t154-was", b.getAttribute("style") ?? ""); for (const [k, v] of [["transition", "none"], ["position", "relative"], ["z-index", "99"], ["left", (r.left - s.left) + "px"], ["top", (r.top - s.top) + "px"]]) b.style.setProperty(k, v, "important"); })()`)],
      ["rows", "the menu cut off at 200 px", () => style(page, MENU, { "max-height": "200px", height: "200px", overflow: "hidden" })],
    ];
    for (const [kind, what, put] of faults) {
      await openMenu(page, "Accent");
      if (kind === "bars") { await scrollTo(page, 0); await page.waitForTimeout(200); if (!await js<boolean>(page, `!!${MENU} && T121.seen(${MENU})`)) { F.push(`BREAK UNNOTICED ${what} ${width}: the menu closed when the page was scrolled up`); await closeBox(page); continue; } }
      let first = (await read(page, "Accent"))[kind], from = "as it opens";
      if (first.length && width > 900) { await move(`${nameBox("left")} - ${MENU}.offsetWidth - 40`, `${bar(2, "bottom")} + 12`); await page.waitForTimeout(60); first = (await read(page, "Accent"))[kind]; from = "put in a free place"; }
      if (first.length) F.push(`${what} ${width}: before the break, ${from}, the check already says ${first.join("; ")}`);
      await put(); await page.waitForTimeout(80); const red = (await read(page, "Accent"))[kind].find(x => !first.includes(x)); await undoStyle(page);
      breaks.push(`Phone and computer | ${width}: ${what} (before it the menu stood ${from}: ${first.length ? "wrong" : "right"}) | ${red ? "red: " + red : "UNNOTICED"}`); if (!red) F.push(`BREAK UNNOTICED ${width}: ${what}`);
      await closeBox(page); if (width < 900) await toStart(page);
    }
    save("BROKEN-place.md", breaks.join("\n") + "\n"); verdict(F);
  });
});
