import { measureVariant as under } from "./offer-rules-variant";
// T297: the head of an auction, the row with ‹, the name, the tabs Auction and Offer rules, and Save. Own pieces only: the head's boxes and what the
// design asks of them. The world comes from ./dyn-t249, the three views of Offer rules and what stands under the head from ./dyn-t290.
import { judge, twice, type Finding } from "./cms-design";
import { AUCTION, LONG, check, notWhole, settle, until, type Here, type Page, type World } from "./dyn-t249";
import { note, rest, tell } from "./dyn-t257";
import { RULES, fresh, older as olderUnder, open, outside, top, type Rule, type State } from "./dyn-t290";

const N = JSON.stringify;
export const VIEWS: State[] = ["offer-rules", "offer-rules-not-loaded", "offer-rules-none"];
/** At 1280 every box stands where it stood: the lefts of the order's page. */
export const PLACES: [string, number][] = [["back", 286], ["name", 367], ["auction", 444], ["offer", 505], ["save", 1191]];
const PARTS = ["back", "name", "auction", "offer", "save"], WORDS: Record<string, string> = { back: "‹ Auctions", auction: "Auction", offer: "Offer rules", save: "Save" };

/** A second auction of the same funnel with the long name; the copied open() opens the auction it is given. */
export async function longWorld(w: World): Promise<World> {
  const made = await w.s.send("POST", "/auctions", { auction_name: LONG, quote_id: w.s.rowId("leadgen_quotes", w.quote), status: "active" });
  check(made.public_id && String(made.public_id) !== w.auction, "SET-UP: a second auction", made); return { ...w, auction: String(made.public_id) };
}
/** The page Auction of the same auction, by the tab in the head. */
export async function toAuction(h: Here) {
  const { p } = h; await see(p, ""); await p.locator("[data-t297=auction]").click();
  check(await until(p, () => p.locator("#lg-frr-quote").filter({ visible: true }).count(), n => n === 0, 6000) === 0, "SET-UP: the tab Auction opens its page", p.url());
  await p.waitForLoadState("domcontentloaded"); await rest(h, 4000); await top(p);
}

/* ---------- the head ---------- */
/** In the page: finds the head and its five parts by their words (a part whose words were changed keeps its mark), marks them with data-t297. */
const SEE = (name: string) => `const clean = t => (t || "").replace(/\\s+/g, " ").trim(), rect = e => e.getBoundingClientRect(), css = e => getComputedStyle(e), WORDS = ${N(WORDS)}, NAME = ${N(name)};
  const drawn = e => { const r = rect(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const press = [...document.querySelectorAll("a, button, [role=tab]")], says = (root, w) => press.filter(e => root.contains(e) && drawn(e) && clean(e.textContent) === w), kept = k => document.querySelector("[data-t297=" + k + "]");
  let head = kept("head"); if (!head) for (const b of press.filter(e => drawn(e) && clean(e.textContent).startsWith("‹"))) { let e = b.parentElement;
    while (e && !["auction", "offer", "save"].every(k => says(e, WORDS[k]).length)) e = e.parentElement; if (!e || e === document.body || e === document.documentElement) continue;
    head = e; for (let u = e, i = 0; u && i < 3; u = u.parentElement, i++) if (parseFloat(css(u).borderBottomWidth) > 0 && css(u).borderBottomStyle !== "none") { head = u; break; } break; }
  const at = {}; if (head) { head.setAttribute("data-t297", "head");
    for (const k of ["back", "auction", "offer", "save"]) at[k] = says(head, WORDS[k])[0] || kept(k);
    let n = NAME && [...head.querySelectorAll("*")].find(e => clean(e.textContent) === NAME && !e.closest("option, script, style")); at.name = n || kept("name");
    for (const k in at) if (at[k]) { const was = kept(k); if (was && was !== at[k]) was.removeAttribute("data-t297"); at[k].setAttribute("data-t297", k); } }`;
export interface Box { left: number; right: number; top: number; bottom: number; drawn: boolean; text: string; painted: string; lines: number; needs: number; dots: boolean; title: string; look: string }
export interface Head { found: string; top: number; bottom: number; from: number; to: number; copies: string[]; at: Record<string, Box | null> }
/** What a person sees: a letter counts as painted when its own box has a size and no box round it cuts it away. */
const see = (p: Page, name: string) => p.evaluate(`(() => { ${SEE(name)}
  const letters = e => { const out = [], g = document.createRange(), w = document.createTreeWalker(e, 4); let t = "", tops = [], left = 1e9, right = -1e9;
    while (w.nextNode()) { const n = w.currentNode; for (let i = 0; i < n.data.length; i++) { g.setStart(n, i); g.setEnd(n, i + 1); const r = g.getBoundingClientRect(); if (r.width < 0.5 || r.height < 1.5) continue;
      if (n.data[i].trim()) { left = Math.min(left, r.left); right = Math.max(right, r.right); if (!tops.some(y => Math.abs(y - r.top) < 4)) tops.push(r.top); }
      let l = r.left, o = r.right, a = r.top, b = r.bottom, hidden = false;
      for (let q = n.parentElement; q; q = q.parentElement) { const s = css(q), v = rect(q); if (s.visibility === "hidden" || s.opacity === "0" || /inset\\((50|100)%/.test(s.clipPath) || /rect\\((0|1)px,? (0|1)px,? (0|1)px,? (0|1)px/.test(s.clip)) hidden = true;
        if (s.overflowX !== "visible") { l = Math.max(l, v.left); o = Math.min(o, v.right); } if (s.overflowY !== "visible") { a = Math.max(a, v.top); b = Math.min(b, v.bottom); } if (q === e) break; }
      if (/, 0\\)$/.test(css(n.parentElement).color) || hidden || o - l < Math.min(1.1, r.width / 2) || b - a < 1.5) continue; t += n.data[i]; } }
    return { painted: clean(t), lines: tops.length, needs: right > left ? right - left : 0 }; };
  const box = e => { if (!e) return null; const r = rect(e), s = css(e), all = [e, ...e.querySelectorAll("*")];
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, drawn: drawn(e), text: clean(e.textContent), ...letters(e), title: (all.find(x => x.title) || e).title || "",
      dots: all.some(x => { const c = css(x); return c.textOverflow === "ellipsis" && c.overflowX !== "visible" && x.scrollWidth > x.clientWidth; }) || /(…|\\.{3})$/.test(clean(e.textContent)), look: [s.fontSize, s.fontWeight, s.color, s.backgroundColor, s.borderTopLeftRadius, s.fontFamily.split(",")[0]].join(" ") }; };
  if (!head) return { found: "", top: 0, bottom: 0, from: 0, to: 0, copies: [], at: {} };
  const r = rect(head), s = css(head), found = head.tagName.toLowerCase() + "." + head.className, px = v => parseFloat(v) || 0;
  return { found, top: r.top, bottom: r.bottom, from: r.left + px(s.borderLeftWidth) + px(s.paddingLeft), to: r.right - px(s.borderRightWidth) - px(s.paddingRight),
    copies: Object.values(WORDS).flatMap(w => says(head, w).map(() => w)), at: Object.fromEntries(["back", "name", "auction", "offer", "save"].map(k => [k, box(at[k])])) }; })()`) as Promise<Head>;
const r1 = (n: number) => Math.round(n * 10) / 10;
export const line = (h: Head) => `${h.found || "no head"} ${r1(h.top)} to ${r1(h.bottom)}, ${r1(h.bottom - h.top)} high, inside ${r1(h.from)} to ${r1(h.to)}: ` + PARTS.map(k => { const b = h.at[k];
  return b ? `${k} x ${r1(b.left)} w ${r1(b.right - b.left)} middle ${r1((b.top + b.bottom) / 2)} ${N(b.painted)}${b.lines === 1 ? "" : ` on ${b.lines} lines`}${k === "name" ? ` needs ${r1(b.needs)} title ${N(b.title)}${b.dots ? " …" : ""}` : ""}` : `no ${k}`; }).join(" | ");

/** The browser here rounds every letter to whole pixels (Auction 58 wide, Save 54); the places of the order's page come from the letters' true widths
 *  (57.3 and 53.2). For the places at 1280 the letters of the head are drawn unrounded; without it the same page reads 506 and 1190. */
const TRUE_LETTERS = `(() => { const e = document.createElement("style"); e.id = "t297-letters"; e.textContent = "[data-t297=head], [data-t297=head] * { text-rendering: geometricPrecision !important }"; document.head.append(e); })()`;
/** The head against the page of the order. One measurement for the rows, the design and every planted fault. */
export async function headFaults(p: Page, width: number, name: string): Promise<{ head: Head; faults: Finding[] }> {
  if (width !== 390) { await see(p, name); await p.evaluate(TRUE_LETTERS); } // see() marks the head the style is for
  const head = await see(p, name); await p.evaluate("(() => { const e = document.getElementById('t297-letters'); if (e) e.remove(); })()");
  const faults: Finding[] = [], say = (rule: Rule, says: string) => { faults.push({ rule, says }); };
  if (!head.found) { say("Clear", "no row holds ‹ Auctions, both tabs and Save"); return { head, faults }; }
  for (const k of PARTS) if (!head.at[k]?.drawn) say("Clear", `${k} isn't seen in the head`);
  const b = head.at as Record<string, Box>; if (PARTS.some(k => !head.at[k])) return { head, faults };
  const half = (saw: number, want: number) => Math.abs(saw - want) <= 0.5, long = name === LONG;
  for (const k of ["back", "auction", "offer", "save"]) if (b[k]!.text !== WORDS[k]) say("Words", `${k} reads ${N(b[k]!.text)} instead of ${N(WORDS[k])}`);
  if (await p.locator("[data-t297=head]").getByRole("link", { name: WORDS.back!, exact: true }).count() !== 1) say("Clear", "a screen reader finds no link ‹ Auctions in the head");
  const shown = width === 390 ? "‹" : "‹ Auctions"; if (b.back!.painted !== shown) say(width === 390 ? "Layout" : "Words", `the way back shows ${N(b.back!.painted)} instead of ${N(shown)}`);
  const order = [...PARTS].sort((x, y) => b[x]!.left - b[y]!.left); if (order.join() !== PARTS.join()) say("Layout", `from left to right ${N(order)} instead of ${N(PARTS)}`);
  for (const k of ["auction", "offer", "save"]) { if (b[k]!.lines !== 1) say("Phone and computer", `${k} stands on ${b[k]!.lines} lines`);
    const cut = b[k]!.drawn ? await notWhole(p.locator(`[data-t297=${k}]`)) : ""; if (cut) say("Phone and computer", `${k} isn't whole: ${cut}`); }
  if (width !== 390) { for (const [k, x] of PLACES) if (!half(b[k]!.left, x)) say("Layout", `${k} stands at ${r1(b[k]!.left)} instead of ${x}`); }
  else {
    const mid = PARTS.map(k => (b[k]!.top + b[k]!.bottom) / 2); if (Math.max(...mid) - Math.min(...mid) > 1) say("Phone and computer", `not one row, the middles stand at ${mid.map(r1).join(", ")}`);
    for (const [x, y, want] of [["back", "name", 8], ["name", "auction", 8], ["auction", "offer", 4], ["offer", "save", 8]] as const) { const gap = b[y]!.left - b[x]!.right; if (!half(gap, want)) say("Layout", `${r1(gap)} between ${x} and ${y} instead of ${want}`); }
    if (!half(b.back!.left, head.from) || !half(b.save!.right, head.to)) say("Layout", `the row goes from ${r1(b.back!.left)} to ${r1(b.save!.right)} and leaves room free in ${r1(head.from)} to ${r1(head.to)}`);
    if (!half(head.bottom - head.top, 45)) say("Layout", `the head is ${r1(head.bottom - head.top)} high instead of 45`);
  }
  if (b.name!.text !== name) say("Clear", `the head names ${N(b.name!.text)} instead of ${N(name)}`);
  const wide = b.name!.right - b.name!.left; if (b.name!.lines !== 1) say("Phone and computer", `the name stands on ${b.name!.lines} lines`);
  if (!long && (b.name!.dots || b.name!.needs > wide + 0.5)) say("Phone and computer", `the name isn't whole: it needs ${r1(b.name!.needs)} and has ${r1(wide)}`);
  if (long && !b.name!.dots) say("Phone and computer", `the long name doesn't end in …: ${N(b.name!.painted)}`);
  if (long && wide < 94.5) say("Phone and computer", `the long name's box is ${r1(wide)} wide instead of at least 95`);
  if (long && b.name!.title !== LONG) say("Clear", `the long name's title is ${N(b.name!.title)}`);
  return { head, faults };
}
/** ‹ is pressed once: the auctions open, this auction is one of them. */
export async function back(h: Here): Promise<string[]> {
  const { p } = h, was = new URL(p.url()).pathname, answer = p.waitForResponse(r => r.request().isNavigationRequest(), { timeout: 8000 }).then(r => r.status(), () => 0);
  await p.locator("[data-t297=back]").click(); const status = await answer; await p.waitForLoadState("domcontentloaded"); await rest(h, 4000);
  const now = new URL(p.url()), there = await until(p, () => p.getByText(AUCTION, { exact: true }).filter({ visible: true }).count(), n => n > 0, 5000); tell(`T297 | back | ${status} ${now.pathname}${now.search} | ${there} x ${AUCTION}`);
  return status === 200 && now.pathname !== was && /auction/.test(now.pathname + now.search) && !/\/edit$/.test(now.pathname) && there ? [] : [`‹ opens ${status} ${now.pathname}${now.search} with ${there} x ${AUCTION} instead of the auctions`];
}

/* ---------- the design ---------- */
/** The page under the head as T290 measures it, and the head itself. */
export async function measure(p: Page, state: State, width: number): Promise<Finding[]> {
  const { head, faults } = await headFaults(p, width, AUCTION), out = [...await under(p, state), ...faults]; if (!head.found) return out;
  out.push(...await judge(p, { root: "[data-t297=head]", content: "[data-t297=name]" }), ...twice(head.copies));
  const name = head.at.name; if (name && !/^13px [67]00 rgb\(26, 31, 54\) .*Inter/.test(name.look)) out.push({ rule: "Look", says: `the name in ${name.look} instead of 13px bold #1A1F36` });
  return out;
}
/** Older by the rulings: the colour of the two links, the tabs Rules and Rule under the head. Everything else counts. */
export const older = (f: Finding) => olderUnder(f) || /(^|[^\w])Rules?["']?$/.test(f.says.trim()) && !/Offer rules/.test(f.says);
export async function around(p: Page, mine: Finding[]) { return outside(p, mine); }

const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["Save in the head between ‹ and the name", "hard(at.save,'position','relative');hard(at.save,'left','-70vw')"],
  "One place": ["the tab Auction a second time in the head", "const c=at.auction.cloneNode(true);c.removeAttribute('data-t297');c.removeAttribute('id');at.auction.after(c);undo.push(()=>c.remove())"],
  "Words": ["the tab Offer rules with a long name", "const w=document.createTreeWalker(at.offer,4);let n;while((n=w.nextNode())&&!n.data.trim());const was=n.data;n.data='Every rule of every offer here';undo.push(()=>{n.data=was})"],
  "Controls": ["a tick box of the browser in the head", "const c=document.createElement('input');c.type='checkbox';for(const [k,v] of [['appearance','auto'],['width','13px'],['height','13px']])c.style.setProperty(k,v,'important');at.save.before(c);undo.push(()=>c.remove())"],
  "Look": ["the tab Offer rules in magenta", "for(const e of [at.offer,...at.offer.querySelectorAll('*')])hard(e,'color','#ff00ff')"],
  "Minimal": ["the head two windows high, + New rule under the edge", "hard(head,'box-sizing','border-box');hard(head,'max-height','none');hard(head,'height','200vh');hard(head,'min-height','200vh');hard(head,'flex-shrink','0')"],
  "Phone and computer": ["Save in the head pushed past the window's edge", "hard(at.save,'position','relative');hard(at.save,'left','100vw')"],
  "Clear": ["the auction's name taken away", "hard(at.name,'visibility','hidden')"],
};
const SET = "const undo=window.__t297=[],hard=(e,k,v)=>{const was=e.getAttribute('style');e.style.setProperty('transition','none','important');e.style.setProperty(k,v,'important');undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was));};";
/** Each fault put into the loaded page, seen by measure(), taken out. */
export async function plantAll(p: Page, width: number): Promise<string[]> {
  const missed: string[] = [], old = await measure(p, "offer-rules", width);
  for (const rule of RULES) {
    const [what, put] = FAULTS[rule]; await p.evaluate(`(() => { ${SEE(AUCTION)} ${SET} ${put}; })()`); await settle(p);
    const red = fresh(await measure(p, "offer-rules", width), old).filter(f => f.rule === rule && !older(f)).pop();
    await p.evaluate("(() => { for (const f of window.__t297.reverse()) f(); })()"); await settle(p); await top(p);
    tell(`T297 | planted | offer-rules ${width} | ${rule}: ${what} | ${red ? "red: " + red.says : "NOT NOTICED"}`);
    if (red) note(rule, `offer-rules ${width}: ${what}`, red.says); else missed.push(`${rule} did not notice: ${what}`);
  }
  const left = fresh(await measure(p, "offer-rules", width), old); if (left.length) missed.push("not taken out: " + N(left)); return missed;
}
