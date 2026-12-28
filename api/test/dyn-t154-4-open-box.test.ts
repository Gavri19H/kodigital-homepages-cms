// T154, repair 2: whose menu is open. All fourteen colours at 390 and 1280: while a colour's menu is open the line of its own box is navy on all four sides and nothing else of the box changes;
// no other box or list of the settings has a navy line; closed again, the line is grey again. Border colours are read, never outlines (the keyboard's focus). Every kind of check has its planted breaks.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "vitest";
import type { Page } from "playwright";
import { COLOURS, fold, j, js, pickIn } from "./helpers/dyn-t121-themes";
import { clickReset, closeBox, openMenu, startVersion, undoStyle, verdict, type World } from "./helpers/dyn-t154-version";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 300_000 }, NAVY = "#1b3a5c", GREY = "#e1e6ee", WHITE = "#ffffff", CORNER = "7px";
const COMMON = COLOURS.filter(c => c[2]).map(c => c[1]), REST = COLOURS.filter(c => !c[2]).map(c => c[1]);
const PICTURES: Record<string, string> = { Page: "open-page", "Soft fill": "open-colour" };
/** Closed a second time by a press elsewhere: one common colour, one under More colours. */
const ELSEWHERE = ["Accent", "Soft fill"];
const seenRows: string[] = [], breaks: string[] = [];
const save = (file: string, text: string) => { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, file), text); } };

const MENU = `(() => { const M = T121.at("menu"), C = T121.at("col"); for (let e = M, i = 0; e && i < 5 && !e.contains(C); e = e.parentElement, i++) if (getComputedStyle(e).boxShadow !== "none" && T121.hex(getComputedStyle(e).backgroundColor)) return e; return M; })()`;
/** The colour's box in the settings: the control of that name, or what is drawn around or in it, with a line on all four sides. */
const BOX = (name: string) => `(() => { T121.folds(); const f = T121.find(${j(`^${name}$`)}, ${j(REST.includes(name) ? "more" : "top")}, "colour")[0]; if (!f) return null; const R = T121.rowBox(f[0], f[1]), L = [f[0]]; for (let p = f[0].parentElement; p && R.contains(p); p = p.parentElement) L.push(p);
  return [...L, ...f[0].querySelectorAll("*")].find(e => { const s = getComputedStyle(e); return T121.seen(e) && e.getBoundingClientRect().height >= 24 && ["Top", "Right", "Bottom", "Left"].every(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none"); }) || null; })()`;
interface Seen { line: string[]; left: number; top: number; wide: number; high: number; corner: string[]; words: string; ground: string; others: string[]; focus: boolean; outline: string }
/** The place is measured inside the settings, so a scroll of the page or the column is no move. */
const LOOK = (name: string) => `(() => { const B = ${BOX(name)}, C = T121.at("col"), M = ${MENU}, S = ["Top", "Right", "Bottom", "Left"], col = c => /^rgb\\(/.test(c) ? T121.hex(c) : c, n = v => Math.round(v * 10) / 10; if (!B) return null;
  const line = e => { const s = getComputedStyle(e); return S.map(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" ? col(s["border" + k + "Color"]) : "none"); };
  const r = B.getBoundingClientRect(), c = C.getBoundingClientRect(), s = getComputedStyle(B); let x = r.left - c.left, y = r.top - c.top; for (let p = B.parentElement; p && C.contains(p); p = p.parentElement) { x += p.scrollLeft; y += p.scrollTop; }
  const others = T121.q("*", C).filter(e => e !== B && !(M && M.contains(e)) && !e.closest("svg, option")).filter(e => { const b = e.getBoundingClientRect(); return b.width >= 40 && b.height >= 20 && line(e).includes("${NAVY}") && col(getComputedStyle(e).backgroundColor) !== "${NAVY}"; }).map(e => e.tagName.toLowerCase() + " " + JSON.stringify((T121.names(e)[0] || T121.text(e) || T121.spoken(e)).slice(0, 40)) + " " + line(e).join(" "));
  return { line: line(B), left: n(x), top: n(y), wide: n(r.width), high: n(r.height), corner: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius], words: T121.text(B), ground: col(s.backgroundColor), others, focus: B.contains(document.activeElement), outline: s.outlineStyle === "none" ? "none" : s.outlineWidth + " " + col(s.outlineColor) }; })()`;
/** Reads after two frames and the end of every transition. */
async function look(page: Page, name: string): Promise<Seen> {
  await js(page, `(async () => { const f = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); await f(); await Promise.race([Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => 0))), new Promise(r => setTimeout(r, 2000))]); await f(); })()`);
  const s = await js<Seen | null>(page, LOOK(name)); if (!s) throw new Error(`no box with a line for ${name} in the settings`); return s;
}
const all = (L: string[]) => new Set(L).size === 1 ? `${L[0]} on all four sides` : `${L.join(", ")} (top, right, bottom, left)`;
type Kind = "line" | "same" | "others";
/** The box while its menu is open, against the box before. */
const opened = (was: Seen, s: Seen): Record<Kind, string[]> => ({
  line: s.line.every(c => c === NAVY) ? [] : [`its line is ${all(s.line)}, not ${NAVY}`],
  same: [
    ...Math.abs(s.left - was.left) > 0.5 || Math.abs(s.top - was.top) > 0.5 ? [`its place in the settings went from ${was.left},${was.top} to ${s.left},${s.top}`] : [], ...Math.abs(s.wide - was.wide) > 0.5 || Math.abs(s.high - was.high) > 0.5 ? [`its size went from ${was.wide} x ${was.high} to ${s.wide} x ${s.high}`] : [],
    ...s.corner.some(c => c !== CORNER) ? [`its corner is ${all(s.corner)}, not ${CORNER}`] : [], ...s.words !== was.words ? [`its words went from ${j(was.words)} to ${j(s.words)}`] : [], ...s.ground !== WHITE ? [`its ground is ${s.ground || "none"}, not ${WHITE}`] : [],
  ],
  others: s.others.map(o => `another box has a navy line: ${o}`),
});
/** The box while no menu is open. */
const closed = (s: Seen): string[] => [...s.line.every(c => c === GREY) ? [] : [`its line is ${all(s.line)}, not ${GREY}${s.focus ? " (it holds the focus)" : ""}`], ...s.others.map(o => `a box has a navy line: ${o}`)];
const isOpen = (page: Page) => js<boolean>(page, `!!T121.at("menu") && T121.seen(T121.at("menu"))`);
/** A press on a spot where nothing can be pressed, outside the menu. */
async function pressElsewhere(page: Page): Promise<void> {
  const at = await js<{ x: number; y: number } | null>(page, `(() => { const M = ${MENU}; for (let y = innerHeight - 6; y > 60; y -= 14) for (let x = 6; x < innerWidth; x += 22) { const h = document.elementFromPoint(x, y); if (h && !M.contains(h) && !h.closest("iframe, [tabindex], " + T121.CLICK + ", " + T121.FIELD + ", label")) return { x, y }; } return null; })()`);
  if (!at) throw new Error("no free spot outside the menu"); await page.mouse.click(at.x, at.y);
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  async function walk(names: string[]): Promise<string[]> {
    w = await startVersion(width); const page = w.page, F: string[] = []; if (names === REST) await fold(page, "more");
    /** Opened, read, closed one way, read again. */
    const once = async (name: string, way: string, close: () => Promise<unknown>) => {
      const say = (when: string, L: string[]) => { for (const x of L) F.push(`${name} ${width}, ${when}: ${x}`); };
      try {
        await page.mouse.move(2, 2); await js(page, "document.activeElement && document.activeElement.blur()"); const was = await look(page, name); say("closed, before", closed(was)); say("closed, before", opened(was, was).same);
        await openMenu(page, name); await page.mouse.move(2, 2); const s = await look(page, name), r = opened(was, s); if (!await isOpen(page)) say("menu open", ["the menu went away before it was read"]); say("menu open", [...r.line, ...r.same, ...r.others]);
        if (way === "Escape" && PICTURES[name] && process.env.DESIGN_PICS) { mkdirSync(process.env.DESIGN_PICS, { recursive: true }); await page.screenshot({ path: join(process.env.DESIGN_PICS, `${PICTURES[name]}-${width}.png`) }); }
        await close(); await page.waitForTimeout(250); const still = await isOpen(page); if (still) say(`closed by ${way}`, ["the menu is still open"]);
        await page.mouse.move(2, 2); const a = await look(page, name); if (!still) say(`closed by ${way}`, closed(a));
        await js(page, "document.activeElement && document.activeElement.blur()"); const b = await look(page, name); if (!still) say(`closed by ${way}, the focus gone`, closed(b));
        const put = (x: Seen) => `line ${x.line.join(" ")}, at ${x.left},${x.top}, ${x.wide} x ${x.high}, corner ${x.corner[0]}, ground ${x.ground}, ${j(x.words)}, others navy ${x.others.length}, focus ${x.focus}, outline ${x.outline}`;
        seenRows.push(`${name} ${width}, ${way} | before: ${put(was)} | open: ${put(s)} | after: ${put(a)}`);
      } catch (e) { F.push(`SET-UP ${name} ${width}, ${way}: ${(e as Error).message.slice(0, 500)}`); }
      if (await isOpen(page)) await closeBox(page); else await js(page, "T121.mark('menu', null); T121.forget()");
    };
    for (const name of names) { await once(name, "Escape", () => page.keyboard.press("Escape")); if (ELSEWHERE.includes(name)) await once(name, "a press elsewhere", () => pressElsewhere(page)); }
    if (names === COMMON) { await once("Page", "Reset", async () => { if (!await clickReset(page)) throw new Error("no Reset to inherited in Page's menu"); }); await once("Card", "a colour chosen", () => pickIn(page, "Success")); }
    save(`OPEN-${width}-${names === REST ? "more" : "common"}.md`, seenRows.join("\n") + "\n"); return F;
  }
  it(`the box of each common colour ${width}`, T, async () => { verdict(await walk(COMMON)); });
  it(`the box of each colour under More colours ${width}`, T, async () => { verdict(await walk(REST)); });

  it(`the planted breaks ${width}`, T, async () => {
    w = await startVersion(width); const page = w.page, F: string[] = [], NAME = "Accent", box = BOX(NAME);
    /** Inline and important; what stood there first is kept, so undoStyle takes back several in a row. */
    const css = (found: string, props: Record<string, string>) => js(page, `(() => { const e = ${found}; if (!e) throw new Error("nothing to break"); if (!e.hasAttribute("data-t154-was")) e.setAttribute("data-t154-was", e.getAttribute("style") ?? ""); for (const [k, v] of Object.entries(${j({ transition: "none", ...props })})) e.style.setProperty(k, v, "important"); })()`);
    const note = (what: string, red: string | undefined) => { breaks.push(`Clear | ${width}: ${what} | ${red ? "red: " + red : "UNNOTICED"}`); if (!red) F.push(`BREAK UNNOTICED ${width}: ${what}`); };
    const right = () => css(box, { "border-color": NAVY });
    await page.mouse.move(2, 2); const was = await look(page, NAME); await openMenu(page, NAME); await page.mouse.move(2, 2);
    const faults: [Kind, string, () => Promise<unknown>][] = [
      ["line", "the open box's line grey again", () => css(box, { "border-color": GREY })],
      ["line", "the open box's line grey at the bottom alone", () => css(box, { "border-bottom-color": GREY })],
      ["others", "a second colour's box (Text) with a navy line", () => css(BOX("Text"), { "border-color": NAVY })],
      ["others", "a list of the settings with a navy line", () => css(`T121.q("select", T121.at("col"))[0]`, { border: `1px solid ${NAVY}` })],
      ["same", "the open box 4 px taller", () => css(box, { "box-sizing": "border-box", height: `${was.high + 4}px`, "min-height": "0px", "max-height": "none" })],
      ["same", "the open box moved down by 3 px", () => css(box, { translate: "0px 3px" })],
      ["same", "the open box with a corner of 12", () => css(box, { "border-radius": "12px" })],
      ["same", "the open box on a light blue ground", () => css(box, { "background-color": "#eaf0f6" })],
      ["same", "one more word in the open box", () => js(page, `(() => { const s = document.createElement("span"); s.id = "t154-word"; s.textContent = " open"; ${box}.append(s); })()`)],
    ];
    for (const [kind, what, put] of faults) {
      await right(); const first = opened(was, await look(page, NAME))[kind]; if (first.length) F.push(`${what} ${width}: before the break, with the line made navy by the test, the check already says ${first.join("; ")}`);
      await put(); const red = opened(was, await look(page, NAME))[kind].find(x => !first.includes(x)); await js(page, `document.getElementById("t154-word")?.remove()`); await undoStyle(page); note(what, red);
    }
    if (!await isOpen(page)) F.push(`SET-UP ${width}: the menu went away while the breaks were planted`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(250); await js(page, "document.activeElement && document.activeElement.blur()"); const first = closed(await look(page, NAME)); if (first.length) F.push(`after closing ${width}: before the break the check already says ${first.join("; ")}`);
    await right(); const red = closed(await look(page, NAME)).find(x => !first.includes(x)); await undoStyle(page); note("the line still navy after closing", red);
    // The other way round: the ring of the keyboard's focus is no line.
    await css(box, { outline: `2px solid ${NAVY}`, "outline-offset": "2px" }); const ring = closed(await look(page, NAME)).filter(x => !first.includes(x)); await undoStyle(page); if (ring.length) F.push(`a navy outline ${width} is taken for a line: ${ring.join("; ")}`);
    save("BROKEN-open.md", breaks.join("\n") + "\n"); verdict(F);
  });
});
