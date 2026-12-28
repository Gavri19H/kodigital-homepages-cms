// T290: what stands above the list on an auction's Offer rules. Own pieces only: the names, what stands under them, the steps between them, and
// the design rules on these three screens. The world and the page come from ./dyn-t249, an unread list from ./dyn-t268.
import { judge, twice, type Finding } from "./cms-design";
import { check, here, notWhole, settle, until, type Here, type Page, type World } from "./dyn-t249";
import { note, rest, tell } from "./dyn-t257";
import { LINE, lists, pick } from "./dyn-t268";
import { EDITOR } from "./t39-stage";

const N = JSON.stringify;
export type State = "offer-rules" | "offer-rules-not-loaded" | "offer-rules-none";
export const NAMES = ["Quote", "Funnel", "Variant", "Split", "In the funnel"];
export const SETTINGS = "Open Funnel settings ›", TOOLS = "Funnel tools › Who sees which funnel › Funnel rules";
const PICKERS: Record<string, string> = { Quote: "#lg-frr-quote", Funnel: "#lg-frr-funnel", Variant: "#lg-frr-variant" };

/** The page in one of its three states, scrolled to its top, the pointer on nothing. */
export async function open(w: World, width: number, state: State): Promise<Here> {
  const h = await here(w, width, state === "offer-rules-not-loaded" ? p => lists(w, p, "unread") : undefined), { p } = h;
  if (state === "offer-rules") await h.load();
  else if (state === "offer-rules-not-loaded") { await pick(h); await until(p, () => p.getByText(LINE, { exact: true }).filter({ visible: true }).count(), n => n > 0, 6000); }
  else { await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`); await p.locator("#lg-frr-quote").filter({ visible: true }).waitFor();
    await until(p, () => p.locator("#lg-frr-quote").inputValue(), v => v === w.quote, 6000); }
  await rest(h, 4000); await top(p);
  const picked = await p.evaluate(`["#lg-frr-quote","#lg-frr-funnel","#lg-frr-variant"].map(c => { const e = document.querySelector(c); return e.selectedOptions[0] ? (e.value ? e.selectedOptions[0].text.trim() : "") : ""; })`) as string[];
  check(picked[0] === "Fresh start" && (state === "offer-rules-none" ? !picked[1] && !picked[2] : picked[1] === "Fresh start" && picked[2] === "A"), `SET-UP: ${state}: the three lists`, picked);
  check(await p.locator("[data-frr-row]").filter({ visible: true }).count() === (state === "offer-rules" ? 3 : 0), `SET-UP: ${state}: the rules in the list`, picked);
  return h;
}
export async function top(p: Page) {
  await p.mouse.move(2, 2); await p.evaluate("(() => { if (document.activeElement) document.activeElement.blur(); for (const e of document.querySelectorAll('*')) if (e.scrollTop) e.scrollTop = 0; scrollTo(0, 0); })()"); await settle(p);
}

/* ---------- names and what stands under them ---------- */
/** In the page: root (from the three lists down to + New rule), names, links; marks root with data-t290. */
const SEE = `const clean = t => (t || "").replace(/\\s+/g, " ").trim(), rect = e => e.getBoundingClientRect(), css = e => getComputedStyle(e);
  const drawn = e => { const r = rect(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), quote = document.querySelector("#lg-frr-quote"), table = document.querySelector("#lg-frr-table");
  let root = quote.parentElement; while (!root.contains(table || document.querySelector("#lg-frr-variant")) || !root.contains(document.querySelector("#lg-frr-variant"))) root = root.parentElement;
  for (const e of document.querySelectorAll("[data-t290]")) if (e !== root) e.removeAttribute("data-t290"); root.setAttribute("data-t290", "");
  const PICK = ${N(PICKERS)}, all = [...root.querySelectorAll("*")].filter(e => drawn(e) && !e.closest("option, script, style, svg, #lg-frr-modal")), before = (a, b) => !!(a.compareDocumentPosition(b) & 4);
  const words = all.filter(e => own(e) && !e.matches("a, button, select, input, th, td") && !e.closest("[data-frr-row], a, button, table"));
  const links = all.filter(e => e.matches("a[href]") && !e.closest("[data-frr-row]")), settings = links.find(a => /\\/quotes\\/[^/]+\\/edit/.test(a.getAttribute("href"))), tools = links.find(a => /scr-funnel-offer-rules/.test(a.getAttribute("href")));
  const at = n => PICK[n] ? document.querySelector(PICK[n]) : n === "Split" ? settings : n === "In the funnel" ? tools : table;
  const exact = n => words.filter(e => own(e) === n);
  // its words, or on a page without them the last small name in front of what the name belongs to
  const nameOf = n => exact(n)[0] || (at(n) ? words.filter(e => e.matches("label, .form-label") && before(e, at(n))).pop() : undefined);
  const block = e => { let b = e; while (/^inline|^contents/.test(css(b).display)) b = b.parentElement; return b; };
  // the line box: a letter without width takes the line's place, its middle and the line height give the box
  const strut = (b, put) => { const s = document.createElement("span"); s.textContent = "\\u200b"; put(s); const r = rect(s), h = parseFloat(css(b).lineHeight) || r.height, m = (r.top + r.bottom) / 2; s.remove(); return { top: m - h / 2, bottom: m + h / 2 }; };
  const lineOf = (a, name) => { const b = block(a.parentElement); if (/flex|grid/.test(css(b).display)) return { top: rect(b).top, bottom: rect(b).bottom, text: clean(b.innerText) };
    let last = a; while (last.parentElement !== b) last = last.parentElement; const inside = name && b.contains(name); let first = name; if (inside) while (first.parentElement !== b) first = first.parentElement;
    const up = strut(b, s => inside ? first.after(s) : b.prepend(s)), low = strut(b, s => last.after(s)); return { top: up.top, bottom: low.bottom, text: clean(inside ? b.innerText.replace(name.innerText, "") : b.innerText) }; };
  // the list itself: at 390 the first white card, else the box with a line round the table
  const listBox = () => { const r = all.find(e => e.matches("[data-frr-row]")); if (!r) return null; if (innerWidth < 900) return { top: rect(r).top, bottom: rect(r).bottom, text: "the first card" };
    let e = table; const n = nameOf("Rules"); while (e.parentElement !== root && !(n && e.parentElement.contains(n)) && !(parseFloat(css(e).borderTopWidth) > 0 && css(e).borderTopStyle !== "none")) e = e.parentElement; return { top: rect(e).top, bottom: rect(e).bottom, text: "the list" }; };
  const under = n => { if (n === "Rules") return listBox(); const e = at(n); if (!e || !drawn(e)) return null; return PICK[n] ? { top: rect(e).top, bottom: rect(e).bottom, text: "its list" } : lineOf(e, nameOf(n)); };`;
export interface Row { name: string; shown: string; copies: number; lines: number; left: number; top: number; bottom: number; under: { top: number; bottom: number; text: string } | null }
export interface Top { rows: Row[]; links: { words: string; href: string; lines: number }[] }
export const read = (p: Page, names: string[]) => p.evaluate(`(() => { ${SEE}
  const lines = e => { const g = document.createRange(); g.selectNodeContents(e); const t = []; for (const r of g.getClientRects()) if (r.width > 0 && !t.some(y => Math.abs(y - r.top) < 4)) t.push(r.top); return t.length; };
  const rows = ${N(names)}.map(name => { const e = nameOf(name), r = e ? rect(e) : { left: 0, top: 0, bottom: 0 }; return { name, shown: e ? own(e) : "", copies: exact(name).length, lines: e ? lines(e) : 0, left: r.left, top: r.top, bottom: r.bottom, under: under(name) }; });
  return { rows, links: [settings, tools].map(a => a ? { words: clean(a.innerText), href: a.getAttribute("href"), lines: lines(a) } : { words: "", href: "", lines: 0 }) }; })()`) as Promise<Top>;
const r1 = (n: number) => Math.round(n * 10) / 10;
export const steps = (t: Top) => t.rows.map((r, i) => `${r.shown.slice(0, 24) || "no " + r.name} at ${r1(r.top)}, ${r.under ? r1(r.under.top - r.bottom) + " above " + r.under.text.slice(0, 30) : "nothing under it"}${i ? `, ${r.under && t.rows[i - 1]!.under ? r1(r.top - t.rows[i - 1]!.under!.bottom) : "?"} lower, step ${r1(r.top - t.rows[i - 1]!.top)}` : ""}`).join(" / ");
/** Every name: its words once, one line, 3 above its box or line box, 9 under what stands before it. */
export function nameFaults(t: Top): string[] {
  const out: string[] = [];
  t.rows.forEach((r, i) => {
    if (r.copies !== 1) out.push(`the name ${r.name} stands there ${r.copies} times${r.shown && !r.copies ? `, in its place: ${N(r.shown)}` : ""}`);
    if (!r.shown) return; if (r.lines !== 1) out.push(`${r.name} stands on ${r.lines} lines`);
    if (!r.under) { out.push(`nothing stands under ${r.name}`); return; }
    const gap = r1(r.under.top - r.bottom), last = t.rows[i - 1]?.under; if (Math.abs(gap - 3) > 1) out.push(`${r.name} stands ${gap} above ${r.under.text.slice(0, 40)} instead of 3`);
    if (last) { const low = r1(r.top - last.bottom); if (Math.abs(low - 9) > 1) out.push(`${r.name} stands ${low} under what is before it instead of 9`); }
  });
  return out;
}
/** The two links: the words and the pages of today. */
export function linkFaults(t: Top, quote: string): string[] {
  const out: string[] = [], [a, b] = [t.links[0]!, t.links[1]!], line = (n: string) => t.rows.find(r => r.name === n)?.under?.text ?? "";
  if (a.words !== SETTINGS || !a.href.startsWith(`/admin/leadgen/quotes/${quote}/edit?`) || !a.href.includes("p16-settings=")) out.push(`the link under Split: ${N(a)}`);
  if (b.words !== TOOLS || !b.href.startsWith("/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?") || !b.href.includes("quote_id=" + quote)) out.push(`the link under In the funnel: ${N(b)}`);
  if (line("Split") !== "No split selected " + SETTINGS) out.push(`the line under Split: ${N(line("Split"))}`); if (line("In the funnel") !== TOOLS) out.push(`the line under In the funnel: ${N(line("In the funnel"))}`);
  return out;
}

/* ---------- the design ---------- */
const ROOT = "[data-t290]", OPERATOR = "[data-frr-row] td:nth-child(2)";
/** The columns of the list are no part of this order (T285), so `tables` stays off.
 *  One measurement for the three screens and for every planted fault: what is wrong on the page's own part. */
export async function measure(p: Page, state: State): Promise<Finding[]> {
  const names = state === "offer-rules" ? [...NAMES, "Rules"] : NAMES, t = await read(p, names), out = await judge(p, { root: ROOT, content: OPERATOR });
  out.push(...nameFaults(t).map(says => ({ rule: says.startsWith("the name") && !/ 0 times/.test(says) ? "One place" : says.startsWith("the name") ? "Words" : / lines$/.test(says) ? "Phone and computer" : "Layout", says })));
  out.push(...await p.evaluate(`(() => { ${SEE} const out = [], say = (rule, says) => out.push({ rule, says }), names = ${N(names)}, state = ${N(state)}, els = names.map(n => [n, nameOf(n)]);
    const order = els.filter(([, e]) => e).map(([n, e]) => [n, rect(e).top]).sort((a, b) => a[1] - b[1]).map(x => x[0]); if (order.join() !== names.join()) say("Layout", "from top to bottom " + JSON.stringify(order) + " instead of " + JSON.stringify(names));
    for (const [n, e] of els) if (e) { const s = css(e); if (own(e).split(" ").length > 3) say("Words", "a name of more than three words: " + own(e));
      if (s.color !== "rgb(107, 116, 134)" || s.fontSize !== "10.5px" || s.fontWeight !== "600" || !/^"?Inter/.test(s.fontFamily)) say("Look", "the name " + n + " in " + s.color + " " + s.fontSize + "/" + s.fontWeight + " instead of #6B7486 10.5px/600"); }
    for (const n of Object.keys(PICK)) { const e = at(n), s = css(e), r = rect(e), l = nameOf(n);
      if (!e.matches("select") || e.multiple || e.size > 1 || r.height > 44) say("Controls", n + " is " + e.tagName + " size " + (e.size || 1) + ", " + Math.round(r.height) + " high, instead of a list on one line");
      if (s.backgroundColor !== "rgb(255, 255, 255)" || s.borderTopColor !== "rgb(225, 230, 238)" || s.borderTopLeftRadius !== "7px" || s.fontSize !== "11.5px") say("Look", "the list " + n + ": " + [s.backgroundColor, s.borderTopColor, s.borderTopLeftRadius, s.fontSize].join(" "));
      if (!exact(n).length || !l || rect(l).bottom > r.top + 1 || r.top - rect(l).bottom > 16) say("Clear", "no name " + n + " is drawn right above its list");
      if (r.left < -1 || r.right > innerWidth + 1) say("Phone and computer", "the list " + n + " stands from " + Math.round(r.left) + " to " + Math.round(r.right) + " in a window of " + innerWidth); }
    for (const a of [settings, tools]) if (!a) say("Clear", "a link is missing"); else if (css(a).color !== "rgb(42, 93, 147)") say("Look", "OLDER the link " + clean(a.innerText).slice(0, 24) + " in " + css(a).color + " instead of #2A5D93");
    const add = all.find(e => e.matches("button, a") && /^\\+ New rule$/i.test(clean(e.innerText))), line = all.find(e => own(e) === ${N(LINE)}), hint = words.filter(e => /^Pick a /.test(own(e)));
    const last = state === "offer-rules" ? add : state === "offer-rules-not-loaded" ? line : hint[0]; let y = 0; for (let e = root; e; e = e.parentElement) y += e.scrollTop;
    if (!last) say("Clear", state === "offer-rules" ? "+ New rule is missing" : "no words say what to do"); else { const end = rect(last).bottom + y, over = end - innerHeight;
      if (over > 0) say("Minimal", (own(last) || "+ New rule").slice(0, 30) + " ends " + (over > innerHeight ? "more than a whole window" : "a part of a window") + " below the edge: at " + Math.round(end) + " in " + innerHeight); }
    if (line) { const s = css(line); if (s.color !== "rgb(192, 57, 43)" || s.fontSize !== "11.5px" || s.fontWeight !== "600") say("Look", "the red line in " + s.color + " " + s.fontSize + "/" + s.fontWeight); if (state !== "offer-rules-not-loaded") say("Clear", "the red line stands on a page that was read well"); }
    if (hint.length > 1) say("Words", hint.length + " hints: " + hint.map(own).join(" / "));
    for (const e of words) if (own(e).split(" ").length > 12) say("Words", "a paragraph: " + own(e).slice(0, 90));
    const wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth); if (wide > innerWidth + 1) say("Phone and computer", "the page is " + wide + " px wide in " + innerWidth);
    return out; })()`) as Finding[]);
  out.push(...twice(await p.evaluate(`(() => { ${SEE} return all.filter(e => e.matches("select, input, textarea")).map(e => e.getAttribute("aria-label") || (e.labels && e.labels[0] ? own(e.labels[0]) : "") || e.id); })()`) as string[]));
  for (const [i, words] of [SETTINGS, TOOLS].entries()) { if (t.links[i]!.lines > 1) out.push({ rule: "Phone and computer", says: `the link ${words} stands on ${t.links[i]!.lines} lines` });
    const it = p.locator(ROOT).getByRole("link", { name: words, exact: true }).filter({ visible: true }); if (await it.count() === 1) { const cut = await notWhole(it); if (cut) out.push({ rule: "Phone and computer", says: `the link ${words} is not whole: ${cut}` }); } }
  return out;
}
/** What the rulings call older: the colour of the two links. */
export const older = (f: Finding) => f.says.startsWith("OLDER ") || (f.rule === "Look" && /1B3A5C|27, 58, 92/i.test(f.says) && /Open Funnel settings|Funnel tools/.test(f.says));
/** Head, tabs and the bar on top: seen by the shared measurement outside the page's own part; written down only. */
export async function outside(p: Page, mine: Finding[]): Promise<Finding[]> {
  const known = new Set(mine.map(f => f.rule + f.says)); return (await judge(p, { root: ".lg-insp-host", content: OPERATOR + `, .builder-head b` })).filter(f => !known.has(f.rule + f.says));
}

// RULES, Rule and fresh: copied unchanged from dyn-t275-design.ts of 3d3675068; the rest of that file needs a page of offers.
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer", "Clear"] as const;
export type Rule = typeof RULES[number];
/** What is new: places and numbers may have moved, so only the kind counts, and how often. */
export function fresh(now: Finding[], old: Finding[]): Finding[] {
  const key = (f: Finding) => f.rule + (f.rule === "One place" ? f.says : f.says.replace(/-?[\d.]+/g, "#")), left = new Map<string, number>();
  for (const f of old) left.set(key(f), (left.get(key(f)) ?? 0) + 1);
  return now.filter(f => { const n = left.get(key(f)) ?? 0; left.set(key(f), n - 1); return n <= 0; });
}
const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["the name and list Quote under everything else", "const g=at('Quote').parentElement;hard(g,'position','relative');hard(g,'top','120vh')"],
  "One place": ["the list Quote a second time", "const g=at('Quote').parentElement,c=g.cloneNode(true);c.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id'));c.querySelector('select').setAttribute('aria-label','Quote');g.after(c);undo.push(()=>c.remove())"],
  "Words": ["the name Quote far too long", "const n=[...nameOf('Quote').childNodes].find(n=>n.nodeType===3&&n.data.trim()),was=n.data;n.data='Quote whose rules are shown here';undo.push(()=>{n.data=was})"],
  "Controls": ["the list Quote as an open one, four lines high", "const e=at('Quote');e.setAttribute('size','4');hard(e,'height','90px');undo.push(()=>e.removeAttribute('size'))"],
  "Look": ["the name Variant in magenta", "hard(nameOf('Variant'),'color','#ff00ff')"],
  "Minimal": ["+ New rule two windows further down", "const e=all.find(e=>e.matches('button, a')&&/^\\+ New rule$/i.test(clean(e.innerText)));hard(e,'position','relative');hard(e,'top','200vh')"],
  "Phone and computer": ["the list Quote twice as wide as the window", "for (const [k,v] of [['width','200vw'],['max-width','none'],['min-width','200vw']]) hard(at('Quote'),k,v)"],
  "Clear": ["the name Funnel taken away", "hard(nameOf('Funnel'),'visibility','hidden')"],
};
const SET = "const hard=(e,k,v)=>{const was=e.getAttribute('style');e.style.setProperty('transition','none','important');e.style.setProperty(k,v,'important');undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was));};";
/** Each fault put into the loaded page, seen by measure(), taken out. */
export async function plantAll(p: Page, width: number): Promise<string[]> {
  const missed: string[] = [], old = await measure(p, "offer-rules");
  for (const rule of RULES) {
    const [what, put] = FAULTS[rule]; await p.evaluate(`(() => { ${SEE} const undo = window.__t290 = []; ${SET} ${put}; })()`); await settle(p);
    const red = fresh(await measure(p, "offer-rules"), old).filter(f => f.rule === rule && !older(f)).pop();
    await p.evaluate("(() => { for (const f of window.__t290.reverse()) f(); })()"); await settle(p);
    tell(`T290 | planted | offer-rules ${width} | ${rule}: ${what} | ${red ? "red: " + red.says : "NOT NOTICED"}`);
    if (red) note(rule, `offer-rules ${width}: ${what}`, red.says); else missed.push(`${rule} did not notice: ${what}`);
  }
  const left = fresh(await measure(p, "offer-rules"), old); if (left.length) missed.push("not taken out: " + N(left)); return missed;
}
