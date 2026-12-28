// @ts-nocheck -- LOOK runs inside the page, and this build has no DOM types
// T229 THE QUESTION: the one measuring helper of the batch. Everything is found by what is drawn, never by a name from inside the program.
//   noteWindows(page)      once, right after the world stands: notes and dismisses every window of the BROWSER (they become findings)
//   question(page, {...})  "" or everything wrong with the open question, all measures of the order's part THE QUESTION
//   answer(page, how)      "" or what went wrong while answering; it waits until the window has gone
//   focusBack(page, who)   "" or what has the focus instead; who = a Locator, or page code that gives the element, or a list of either
import type { Locator, Page } from "playwright";
import { lineCount, settle } from "./dyn-t229-pieces";

export interface Ask { title: string; line?: string; action: string; red?: boolean; lineColour?: string }
export type How = "Cancel" | "Escape" | "Enter" | "action" | "twice";
const nap = (ms: number) => new Promise(r => setTimeout(r, ms)), N = JSON.stringify;
const noted = new WeakMap<Page, string[]>();

/** The world's own listeners go: two of them on one window end the case. A leave-the-page window is let through and not noted. */
export function noteWindows(page: Page): string[] {
  const list: string[] = []; noted.set(page, list); page.removeAllListeners("dialog");
  page.on("dialog", d => { if (d.type() === "beforeunload") return void d.accept().catch(() => {}); list.push(d.type() + ": " + d.message()); d.dismiss().catch(() => {}); });
  return list;
}
export const browserWindows = (page: Page): string[] => { const l = noted.get(page); if (!l) throw new Error("call noteWindows(page) right after the world stands"); return l; };

const LOOK = String.raw`(() => {
  const css = (e, p) => getComputedStyle(e, p), box = e => e.getBoundingClientRect(), round = v => Math.round(v * 100) / 100;
  const seen = e => { const r = box(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const words = e => (e.innerText || "").replace(/\s+/g, " ").trim();
  const alpha = c => { const m = c.match(/[\d.]+/g); return !m ? 0 : /^rgba|\//.test(c) && m.length > 3 ? Number(m[3]) : 1; };
  const hex = c => { const m = c.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)/); return !m ? c : alpha(c) === 0 ? "none" : "#" + m.slice(1, 4).map(v => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase() + (alpha(c) < 1 ? " at " + alpha(c) : ""); };
  const press = root => [...root.querySelectorAll("button, [role=button], a[href], input[type=submit], input[type=button]")].filter(seen);
  const floats = e => e.matches("dialog, [role=dialog], [role=alertdialog]") || css(e).position === "fixed";
  /** The windows that ask: around each Cancel in sight the thing that floats. One with a box to fill in is a panel, not a question. */
  const asking = () => { const out = []; for (const c of press(document).filter(b => words(b) === "Cancel")) { let p = c.parentElement; while (p && p !== document.body && !floats(p)) p = p.parentElement;
    if (p && p !== document.body && p.matches("dialog, [role=dialog], [role=alertdialog], *") && ![...p.querySelectorAll("input:not([type=hidden]), select, textarea")].some(seen) && !out.includes(p)) out.push(p); } return out; };
  const top = () => { const all = asking(); return all.filter(e => e.matches(":modal")).at(-1) || all.at(-1) || null; };
  /** The texts that are no button, one per block, in their order. */
  const texts = root => { const out = [], w = document.createTreeWalker(root, 4); for (let n; (n = w.nextNode());) { let e = n.parentElement; if (!n.data.trim() || !seen(e) || e.closest("button, [role=button], a[href], svg, style, script")) continue;
    while (e !== root && css(e).display.startsWith("inline") && e.parentElement !== root) e = e.parentElement; if (!out.includes(e)) out.push(e); } return out; };
  /** The box of a text without its own padding and line: where its rows stand. */
  const rows = e => { const r = box(e), s = css(e), n = k => parseFloat(s[k]) || 0; return { left: r.left + n("paddingLeft") + n("borderLeftWidth"), right: r.right - n("paddingRight") - n("borderRightWidth"), top: r.top + n("paddingTop") + n("borderTopWidth"), bottom: r.bottom - n("paddingBottom") - n("borderBottomWidth") }; };
  const mark = (k, e) => { for (const x of document.querySelectorAll("[data-t229-" + k + "]")) x.removeAttribute("data-t229-" + k); if (e) e.setAttribute("data-t229-" + k, ""); };
  const parts = () => { const q = top(); if (!q) return null; const all = press(q), cancel = all.find(b => words(b) === "Cancel"), others = all.filter(b => b !== cancel), T = texts(q);
    let card = cancel; do card = card.parentElement; while (card !== q && !(alpha(css(card).backgroundColor) > 0 && T.every(t => card.contains(t))));
    const p = { q, card, cancel, action: others[0] || null, others, title: T[0] || null, line: T[1] || null, texts: T }; for (const k of ["card", "cancel", "action", "title", "line"]) mark(k, p[k]); return p; };
  const inter = e => /^"?Inter"?(,|$)/.test(css(e).fontFamily);
  const measure = o => { const bad = [], p = parts(); if (!p) return null; const is = (what, saw, want) => { if (saw !== want) bad.push(what + " is " + saw + ", not " + want); }, near = (what, saw, want, by = 0.6) => { if (!(Math.abs(saw - want) <= by)) bad.push(what + " is " + round(saw) + " px, not " + want); };
    const { q, card, cancel, action, title, line } = p, r = box(card), s = css(card), W = document.documentElement.clientWidth, H = innerHeight, d = q.closest("dialog") || q;
    // the words, all of them and no others
    const read = [...p.texts.map(words), ...[cancel, ...p.others].map(words)], want = [o.title, ...(o.line ? [o.line] : []), "Cancel", o.action];
    if (JSON.stringify(read) !== JSON.stringify(want)) bad.push("it reads " + JSON.stringify(read) + ", not " + JSON.stringify(want));
    // the window
    near("the window's width", r.width, Math.min(360, W - 32)); near("the middle of the window from the left", r.left + r.width / 2, W / 2, 1); near("the middle of the window from the top", r.top + r.height / 2, H / 2, 1);
    is("the window's ground", hex(s.backgroundColor), "#FFFFFF");
    for (const k of ["Top", "Right", "Bottom", "Left"]) { is("the window's line " + k.toLowerCase(), s["border" + k + "Width"] + " " + s["border" + k + "Style"] + " " + hex(s["border" + k + "Color"]), "1px solid #E4E8EF"); }
    for (const k of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]) is("the window's corner " + k, s["border" + k + "Radius"], "9px");
    if (card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1) bad.push("the window scrolls or cuts: holds " + card.scrollWidth + " x " + card.scrollHeight + ", shows " + card.clientWidth + " x " + card.clientHeight);
    // the page behind: dimmed, and not to be pressed
    const cover = [...document.querySelectorAll("body *")].filter(e => !card.contains(e) && css(e).position === "fixed" && seen(e) && box(e).width >= W - 1 && box(e).height >= H - 1).map(e => alpha(css(e).backgroundColor)), dim = d.matches(":modal") ? alpha(css(d, "::backdrop").backgroundColor) : 0;
    if (![dim, ...cover].some(a => a > 0.05 && a < 1)) bad.push("the page behind isn't dimmed (" + JSON.stringify([dim, ...cover]) + ")");
    const behind = document.elementFromPoint(3, 3); if (!d.matches(":modal") && behind && !cover.length) bad.push("the page behind can still be pressed: " + behind.outerHTML.slice(0, 80));
    // inside 16, the gaps
    const t = title && rows(title), l = line && rows(line), c = box(cancel), a = action && box(action), last = l || t, inner = { left: r.left + 1, right: r.right - 1, top: r.top + 1, bottom: r.bottom - 1 };
    if (t) { near("title from the window's line above", t.top - inner.top, 16); near("title from the window's line at the left", t.left - inner.left, 16); }
    if (l) { near("line from the window's line at the left", l.left - inner.left, 16); near("gap between title and line", l.top - t.bottom, 4); }
    if (last) near((l ? "gap between line and buttons" : "gap between title and buttons, with no line"), c.top - last.bottom, 12);
    near("buttons from the window's line below", inner.bottom - Math.max(c.bottom, a ? a.bottom : 0), 16);
    if (a) { near("gap between Cancel and the action", a.left - c.right, 6); near("Cancel's top against the action's", c.top, a.top, 0.5); near("Cancel's height against the action's", c.height, a.height, 0.5);
      const left = c.left - inner.left, right = inner.right - a.right; if (Math.abs(left - 16) > 0.6 && Math.abs(right - 16) > 0.6) bad.push("the buttons stand " + round(left) + " px from the left line and " + round(right) + " from the right one, neither is 16"); }
    // letters and colours
    const font = (what, e, size, weight, colour) => { const f = css(e); if (!inter(e)) bad.push(what + " is in " + f.fontFamily.slice(0, 40) + ", not in Inter"); is(what + "'s letters", f.fontSize + " " + f.fontWeight, size + "px " + weight); is(what + "'s colour", hex(f.color), colour); for (const k of e.querySelectorAll("*")) if (words(k)) { const g = css(k); if (g.fontSize !== f.fontSize || g.fontWeight !== f.fontWeight || g.color !== f.color || g.fontFamily !== f.fontFamily) bad.push("a word in the " + what + " looks different: " + words(k).slice(0, 40) + " " + g.fontSize + " " + g.fontWeight + " " + hex(g.color)); } };
    const ground = e => { let g = e; while (g && alpha(css(g).backgroundColor) === 0) g = g.parentElement; return g ? hex(css(g).backgroundColor) : "none"; };
    if (title) { font("title", title, 13, 700, "#1A1F36"); is("the title's ground", ground(title), "#FFFFFF"); } if (line) { font("line", line, 11.5, 400, (o.lineColour || "#1A1F36").toUpperCase()); is("the line's ground", ground(line), "#FFFFFF"); }
    const key = (what, e, on, colour) => { const b = css(e); font(what, e, 11.5, 600, colour); is(what + "'s ground", ground(e), on); if (b.backgroundImage !== "none") bad.push(what + " has a picture as its ground"); is(what + " inside", [b.paddingTop, b.paddingRight, b.paddingBottom, b.paddingLeft].join(" "), "5px 12px 5px 12px");
      is(what + "'s corners", [b.borderTopLeftRadius, b.borderTopRightRadius, b.borderBottomRightRadius, b.borderBottomLeftRadius].join(" "), "7px 7px 7px 7px"); for (const k of ["Top", "Right", "Bottom", "Left"]) is(what + "'s line " + k.toLowerCase(), b["border" + k + "Width"] + " " + b["border" + k + "Style"] + " " + hex(b["border" + k + "Color"]), "1px solid #E4E8EF"); if (e.disabled || e.getAttribute("aria-disabled") === "true") bad.push(what + " can't be pressed"); if (Number(b.opacity) < 1) bad.push(what + " is faded to " + b.opacity); };
    key("Cancel", cancel, "#FFFFFF", "#1B3A5C"); if (action) o.red ? key("the action", action, "#FFFFFF", "#C0392B") : key("the action", action, "#1B3A5C", "#FFFFFF");
    // nothing cut, nothing covered, nothing outside the window
    for (const [what, e] of [["title", title], ["line", line], ["Cancel", cancel], ["the action", action]]) if (e) { const b = box(e); if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2) bad.push(what + " is cut: holds " + e.scrollWidth + " x " + e.scrollHeight + ", shows " + e.clientWidth + " x " + e.clientHeight); if (b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > r.bottom) bad.push(what + " stands outside the window");
      const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (!h || !card.contains(h) || !e.contains(h) && !h.contains(e)) bad.push(what + " is covered by " + (h ? h.outerHTML.slice(0, 60) : "nothing")); }
    // the focus and its ring
    const f = document.activeElement; if (f !== cancel) bad.push("the focus is on " + (f && f !== document.body ? JSON.stringify(words(f) || f.outerHTML.slice(0, 60)) : "nothing") + ", not on Cancel");
    const k = css(cancel), away = parseFloat(k.outlineOffset) || 0, drawn = k.outlineStyle === "solid" ? k.outlineWidth + " " + hex(k.outlineColor) : "none", shade = (k.boxShadow.match(/^(rgba?\([^)]+\)) 0px 0px 0px ([\d.]+px)$/) || []);
    if (drawn !== "2px #1B3A5C" && !(shade[2] === "2px" && hex(shade[1]) === "#1B3A5C")) bad.push("the ring of Cancel is " + (drawn === "none" && k.boxShadow !== "none" ? k.boxShadow : drawn) + ", not 2px #1B3A5C"); else if (drawn !== "none" && away + 2 > 6) bad.push("the ring of Cancel reaches the action: " + away + " px away");
    // one window only
    const more = asking().filter(e => e !== q && !e.contains(q) && !q.contains(e)); if (more.length) bad.push("a second window asks: " + JSON.stringify(more.map(words)));
    return bad; };
  return { parts, measure, there: () => !!top(), reads: () => { const q = top(); return q ? words(q) : ""; } };
})()`;
/** The page may load itself anew under a question that was just answered: asked again then, for ten seconds at most. */
async function look<T>(page: Page, code: string): Promise<T> {
  for (const end = Date.now() + 10_000; ;) try { return await page.evaluate(`((L) => (${code}))(${LOOK})`) as T; }
  catch (e) { if (Date.now() > end || !/context was destroyed|navigat|Cannot find context/i.test(String(e))) throw e; await nap(100); }
}
/** Is a question open? Its words, or "". */
export const openQuestion = (page: Page): Promise<string> => look<string>(page, "L.reads()");

export async function question(page: Page, o: Ask): Promise<string> {
  const mine = browserWindows(page), want = { ...o, red: o.red ?? /^(Delete|Remove)\b/.test(o.title) };
  for (const end = Date.now() + 6000; Date.now() < end && !mine.length && !await look<boolean>(page, "L.there()");) await nap(60);
  await nap(200); await settle(page); // a window that fades in has ended its way
  const bad = await look<string[] | null>(page, `L.measure(${N(want)})`), out = bad ?? [`no question in the page, wanted ${N(o.title)}`];
  if (mine.length) out.unshift("the browser's own window opened: " + N(mine));
  if (bad) for (const [k, what] of [["line", "the line"], ["cancel", "Cancel"], ["action", "the action"]]) { const at = page.locator(`[data-t229-${k}]`); if (await at.count()) { const n = await lineCount(at); if (n !== 1) out.push(`${what} stands on ${n} rows`); } }
  return out.join("; ");
}

/** "twice" presses the same button two times in one breath, before the page can take it away. */
export async function answer(page: Page, how: How): Promise<string> {
  if (!await look<boolean>(page, "!!L.parts()")) return `no question to answer with ${how}`;
  const cancel = page.locator("[data-t229-cancel]"), action = page.locator("[data-t229-action]");
  if ((how === "action" || how === "twice") && !await action.count()) return "the question has no action to press";
  if (how === "Escape" || how === "Enter") await page.keyboard.press(how);
  else if (how === "twice") await action.evaluate((b: any) => { b.click(); b.click(); });
  else await (how === "Cancel" ? cancel : action).click({ timeout: 4000 });
  let left = "?"; for (const end = Date.now() + 5000; left && Date.now() < end;) { left = await openQuestion(page); if (left) await nap(50); }
  if (left) return `after ${how} a question still stands: ${N(left)}`;
  await nap(300); left = await openQuestion(page); return left ? `after ${how} a question came back: ${N(left)}` : "";
}

export async function focusBack(page: Page, who: Locator | string | (Locator | string)[]): Promise<string> {
  const all = Array.isArray(who) ? who : [who], is = async (w: Locator | string) => typeof w === "string" ? await page.evaluate(`(() => { const e = (${w}); return !!e && document.activeElement === e; })()`) as boolean
    : await w.count() === 1 && await w.evaluate((e: any) => e.ownerDocument.activeElement === e);
  for (const end = Date.now() + 1500; ;) { for (const w of all) if (await is(w)) return ""; if (Date.now() > end) break; await nap(60); }
  return "the focus is on " + await page.evaluate(`(() => { const e = document.activeElement; return !e || e === document.body ? "nothing" : JSON.stringify((e.getAttribute("aria-label") || e.innerText || "").trim().slice(0, 60)) + " " + e.outerHTML.slice(0, 120); })()`) + ", not back on the button that asked";
}
