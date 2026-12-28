// T285: an auction's Offer rules, the list of rules: what a person reads and finds in it. Own pieces only; the world, the page and the
// measures `notWhole` and `lineCount` come from ./dyn-t249. Rules are found by their shown name, buttons by their shown words.
import type { Locator } from "playwright";
import { LONG, check, lineCount, notWhole, row, settle, type Page, type World } from "./dyn-t249";
import { newButton } from "./dyn-t257";
import { kept } from "./dyn-t262";

const N = JSON.stringify;
export interface Rule { name: string; priority: number; type: string; label: "Active" | "Disabled" }
export const LIST: Rule[] = [{ name: "Winter", priority: 1, type: "Eligibility", label: "Active" }, { name: "No renters", priority: 3, type: "Disqualification", label: "Active" }, { name: LONG, priority: 7, type: "Auction entry", label: "Disabled" }];
const TYPES: Record<string, string> = { eligibility: "Eligibility", disqualification: "Disqualification", auction_entry: "Auction entry", redirect_direct_offer: "Redirect to offer" };
export const buttonsOf = (r: Rule) => ["Edit", "Duplicate", r.label === "Active" ? "Disable" : "Enable", "Delete"];

interface Box { left: number; right: number; top: number; bottom: number }
export interface Seen { name: string; title: string; dots: boolean; priority: string; type: string; label: string; spots: Box[]; card: Box; ground: string; lines: number; out: string[]; rows: number; whole: boolean; room: number }
/** Every rule in the list. `spots`: the painted words of its five cells, cut where they are cut. `priority`: with a word painted by style.
 *  `rows`, `whole`, `room`: the name's own words alone, without a note under them: lines, nothing cut off, painted width. */
export const seen = (p: Page) => p.evaluate(`(() => {
  const clean = t => (t || "").replace(/\\s+/g, " ").trim(), css = (e, side) => getComputedStyle(e, side), plain = r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  const rgb = c => { const m = c.match(/[\\d.]+/g).map(Number); return m[3] === 0 ? "none" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  const cut = (box, from, end) => { const o = plain(box); for (let x = from; x && x !== end; x = x.parentElement) if (css(x).overflowX !== "visible") { const v = x.getBoundingClientRect(); o.left = Math.max(o.left, v.left); o.right = Math.min(o.right, v.right); } return o; };
  const texts = e => { const w = document.createTreeWalker(e, 4), all = []; for (let n; (n = w.nextNode());) if (clean(n.data) && n.parentElement.checkVisibility()) all.push(n); return all; };
  const painted = (e, side) => { const s = css(e, side), said = /^"((?:[^"\\\\]|\\\\.)*)"/.exec(s.content); return said && s.display !== "none" && s.visibility === "visible" && s.opacity !== "0" && e.checkVisibility() ? said[1] : ""; };
  const word = e => clean([e, ...e.querySelectorAll("*")].map(x => painted(x, "::before")).join(" ") + " " + e.innerText + " " + [e, ...e.querySelectorAll("*")].map(x => painted(x, "::after")).join(" "));
  return [...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility()).map(r => {
    const cells = [...r.children], first = texts(cells[1])[0], own = first.parentElement, card = r.getBoundingClientRect(), s = css(r); let dots = false;
    for (let x = own; x && x !== r; x = x.parentElement) if (css(x).textOverflow === "ellipsis" && css(x).overflowX !== "visible" && x.scrollWidth > x.clientWidth + 1) dots = true;
    const mine = document.createRange(); mine.selectNodeContents(first); const full = mine.getBoundingClientRect(), kept = cut(full, own, r), tops = []; for (const b of mine.getClientRects()) if (b.width > 0 && !tops.some(t => Math.abs(t - b.top) < 2)) tops.push(b.top);
    const titled = own.closest("[title]"), spots = cells.map(c => { const all = texts(c).map(n => { const g = document.createRange(); g.selectNodeContents(n); return cut(g.getBoundingClientRect(), n.parentElement, r); });
      return { left: Math.min(...all.map(b => b.left)), right: Math.max(...all.map(b => b.right)), top: Math.min(...all.map(b => b.top)), bottom: Math.max(...all.map(b => b.bottom)) }; });
    const out = [...r.querySelectorAll("*")].filter(e => e.checkVisibility()).filter(e => { const b = cut(e.getBoundingClientRect(), e.parentElement, r); return b.right - b.left > 0 && (b.left < card.left - 1 || b.right > card.right + 1 || b.top < card.top - 1 || b.bottom > card.bottom + 1); }).map(e => clean(e.innerText).slice(0, 40) || e.tagName);
    return { name: clean(first.data), title: titled && r.contains(titled) ? titled.getAttribute("title") : "", dots, priority: word(cells[0]), type: clean(cells[2].innerText), label: clean(cells[3].innerText), spots, card: plain(card),
      ground: rgb(s.backgroundColor), lines: ["Top", "Right", "Bottom", "Left"].filter(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" && rgb(s["border" + k + "Color"]) !== "none").length, out,
      rows: tops.length, whole: !dots && kept.left <= full.left + 1 && kept.right >= full.right - 1 && full.left >= -1 && full.right <= innerWidth + 1, room: Math.round(kept.right - kept.left) };
  }); })()`) as Promise<Seen[]>;

export async function middle(it: Locator) { await it.evaluate((e: any) => { e.scrollIntoView({ block: "center", inline: "nearest" }); }); await settle(it.page()); }
const whole = async (it: Locator, dotsAllowed = false): Promise<string> => { await middle(it); const says = await notWhole(it); if (!says || !dotsAllowed) return says;
  return (JSON.parse(says) as { by: string[] }).by.every(b => b === "its own words are cut") ? "" : says; };
const sameLine = (a: Box, b: Box) => Math.abs((a.top + a.bottom) - (b.top + b.bottom)) / 2 <= 4;
export const short = (s: Seen) => `${s.name.slice(0, 20)}${s.dots ? "…" : ""} [title ${s.title.slice(0, 12) || "none"}] ${s.label} / ${s.priority} ${s.type}, ${Math.round(s.card.left)}-${Math.round(s.card.right)} at ${Math.round(s.card.top)}, ${Math.round(s.card.bottom - s.card.top)} high`;

/** Nothing scrolls sideways: not the page, not a box round the list. */
export const sideways = (p: Page) => p.evaluate(`(() => { const out = [], d = document.documentElement; if (d.scrollWidth > d.clientWidth + 1) out.push("sideways: the page is " + d.scrollWidth + " wide, the window " + d.clientWidth);
  for (let e = document.querySelector("[data-frr-row]").parentElement; e && e !== d; e = e.parentElement) if (e.clientWidth && getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1) out.push("sideways: " + e.tagName + " " + (e.id || e.className) + " holds " + e.scrollWidth + " in " + e.clientWidth);
  return out; })()`) as Promise<string[]>;

/** The four buttons of one rule: each once and whole, in one line of words, side by side in one row. */
export async function buttonFaults(at: Locator, r: Rule): Promise<string[]> {
  const out: string[] = [], boxes: Box[] = [], say = (what: string) => { out.push(`${r.name.slice(0, 20)}: ${what}`); }, button = (b: string) => at.locator("button, a").filter({ hasText: new RegExp(`^\\s*${b}\\s*$`), visible: true });
  for (const b of buttonsOf(r)) { const it = button(b), n = await it.count(); if (n !== 1) { say(`button ${b} stands there ${n} times`); continue; }
    const cut = await whole(it), l = await lineCount(it); if (cut || l !== 1) say(`button ${b} not whole: ${l} lines ${cut}`); }
  for (const b of buttonsOf(r)) if (await button(b).count() === 1) boxes.push(await button(b).evaluate((e: any) => { const q = e.getBoundingClientRect(); return { left: q.left, right: q.right, top: q.top, bottom: q.bottom }; }));
  if (boxes.some(b => Math.abs(b.top - boxes[0]!.top) > 2)) say(`buttons not in one row: tops ${boxes.map(b => Math.round(b.top)).join(", ")}`);
  if (boxes.some((b, i) => i > 0 && b.left < boxes[i - 1]!.right - 1)) say(`buttons not side by side in their order: ${boxes.map(b => `${Math.round(b.left)}-${Math.round(b.right)}`).join(", ")}`);
  return out;
}

/** THEN of row 1 (390) and row 2 (1280): every fault, with the rule's name in front. Empty = right. */
export async function listFaults(p: Page, width: number, rules = LIST): Promise<string[]> {
  const out = width === 390 ? await sideways(p) : [], all = await seen(p);
  if (all.length !== rules.length) out.push(`rules: ${all.length} stand there, not ${rules.length}`);
  for (const r of rules) {
    const s = all.find(x => x.name === r.name), say = (what: string) => { out.push(`${r.name.slice(0, 20)}: ${what}`); }, long = r.name === LONG;
    if (!s || await row(p, r.name).count() !== 1) { say(`stands there ${all.filter(x => x.name === r.name).length} times`); continue; }
    const cells = row(p, r.name).locator(":scope > *"), name = row(p, r.name).getByText(r.name, { exact: true }), label = cells.nth(3).getByText(r.label, { exact: true });
    // the name
    const lines = await lineCount(name); if (lines !== 1) say(`name in ${lines} lines`);
    // a name that ends in … is measured by its cell: its own words run on behind the …
    const dotted = long && s.dots && width === 390, cutName = await whole(dotted ? cells.nth(1) : name, dotted); if (cutName) say(`name not whole: ${cutName}`);
    if (long && width === 390 && !s.dots) say("name doesn't end in …"); if (long && s.title !== r.name) say(`title "${s.title}", not the whole name`);
    // label, type, priority
    if (s.label !== r.label || await label.count() !== 1) say(`label "${s.label}", not ${r.label}`);
    else { const n = await lineCount(label), cut = await whole(label); if (n !== 1 || cut) say(`label ${r.label} broken: ${n} lines ${cut}`); }
    if (s.type !== r.type) say(`type "${s.type}", not ${r.type}`); else { const n = await lineCount(cells.nth(2)), cut = await whole(cells.nth(2)); if (n !== 1 || cut) say(`type broken: ${n} lines ${cut}`); }
    if (!(width === 390 ? new RegExp(`^Priority ?${r.priority}$`, "i") : new RegExp(`^(Priority ?)?${r.priority}$`, "i")).test(s.priority)) say(`priority "${s.priority}", not ${width === 390 ? "Priority " : ""}${r.priority}`);
    else { const cut = await whole(cells.nth(0)); if (cut) say(`priority not whole: ${cut}`); }
    // the four buttons
    out.push(...await buttonFaults(row(p, r.name), r));
    const [prio, title, type, state, act] = s.spots as [Box, Box, Box, Box, Box]; if (s.out.length) say(`out of its card or row: ${N(s.out)}`);
    if (width === 1280) { if (![prio, type, state, act].every(b => sameLine(b, title))) say(`not one line: middles ${s.spots.map(b => Math.round((b.top + b.bottom) / 2)).join(", ")}`); continue; }
    // the card at 390
    if (s.ground !== "#ffffff" || s.lines !== 4) say(`no white card of its own: ground ${s.ground}, ${s.lines} lines`);
    if (s.card.left < 0 || s.card.right > width) say(`card at ${s.card.left}-${s.card.right}, outside the window`);
    if (!sameLine(title, state) || state.left < title.right - 1 || state.right < s.card.right - 30) say(`${r.label} not at the right of the name: name ${N(title)}, label ${N(state)}, card to ${s.card.right}`);
    if (!sameLine(prio, type) || prio.top < title.bottom - 1) say(`Priority and the type aren't the second row: ${N(prio)}, ${N(type)}, name to ${title.bottom}`);
    if (act.top < Math.max(prio.bottom, type.bottom) - 1) say(`the buttons don't stand under Priority and the type: ${act.top}`);
  }
  if (width === 390) all.forEach((s, i) => { if (i && s.card.top < all[i - 1]!.card.bottom + 1) out.push(`${s.name.slice(0, 20)}: no gap to the card above`); });
  return out;
}

/** THEN of row 3, at rest: navy words without a frame, right under the last rule, at the left. */
export async function addFaults(p: Page): Promise<string[]> {
  const it = newButton(p), n = await it.count(); if (n !== 1) return [`+ New rule stands there ${n} times`];
  await middle(it); await p.mouse.move(1, 1); await p.evaluate("document.activeElement?.blur?.()"); await settle(p); const out: string[] = [], cut = await notWhole(it); if (cut) out.push(`+ New rule not whole: ${cut}`);
  const a = await it.evaluate((e: any) => { const w = globalThis as any, d = w.document, s = w.getComputedStyle(e), num = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number), g = d.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect();
    const rows = [...d.querySelectorAll("[data-frr-row]")].filter((r: any) => r.checkVisibility()).map((r: any) => r.getBoundingClientRect());
    return { rgb: num(s.color), ground: num(s.backgroundColor), image: s.backgroundImage, shadow: s.boxShadow, outline: s.outlineStyle, lines: ["Top", "Right", "Bottom", "Left"].filter(k => parseFloat(s["border" + k + "Width"]) > 0 && s["border" + k + "Style"] !== "none" && num(s["border" + k + "Color"])[3] !== 0).length,
      bar: (() => { const out: string[] = []; for (let x = e.parentElement; x && x !== d.body && !x.querySelector("[data-frr-row]"); x = x.parentElement) { const c = w.getComputedStyle(x), who = x.tagName + "." + x.className;
        if (["Top", "Right", "Bottom", "Left"].some(k => parseFloat(c["border" + k + "Width"]) > 0 && c["border" + k + "Style"] !== "none" && num(c["border" + k + "Color"])[3] !== 0) || c.boxShadow !== "none") out.push(who + " draws a line");
        if (num(c.backgroundColor)[3] !== 0 || c.backgroundImage !== "none") out.push(who + " has a ground " + c.backgroundColor); } return out; })(),
      left: e.getBoundingClientRect().left, top: t.top, rowsLeft: Math.min(...rows.map(r => r.left)), low: Math.max(...rows.map(r => r.bottom)) }; });
  const [r = 0, g = 0, b = 0] = a.rgb; if (!(r <= 60 && g <= 90 && b >= 70 && b <= 130 && b > r + 30)) out.push(`+ New rule isn't navy: rgb ${a.rgb.join(" ")}`);
  if (a.lines || a.shadow !== "none" || a.outline !== "none") out.push(`+ New rule has a frame: ${a.lines} lines, shadow ${a.shadow}, outline ${a.outline}`);
  if (a.image !== "none" || a.ground[3] !== 0 && a.ground.slice(0, 3).some(v => v !== 255)) out.push(`+ New rule has a ground: ${a.ground.join(" ")} ${a.image}`);
  if (a.top < a.low - 1 || a.top > a.low + 24) out.push(`+ New rule isn't right under the last rule: ${Math.round(a.top - a.low)} px`);
  if (Math.abs(a.left - a.rowsLeft) > 2) out.push(`+ New rule isn't at the left: its box starts at ${Math.round(a.left)}, the rules at ${Math.round(a.rowsLeft)}`);
  if (a.bar.length) out.push(`the bar round + New rule: ${a.bar.join(", ")}`);
  return out;
}

/** The rules on the page against the rules that are stored, and those against the wanted ones. */
export async function storeFaults(p: Page, w: World, when: string): Promise<string[]> {
  const page = (await seen(p)).map(s => [s.name, /\d+$/.exec(s.priority)?.[0], s.type, s.label].join(", ")).sort();
  const store = kept(w).map(r => [r.rule_name, r.priority, TYPES[r.rule_type], r.status === "disabled" ? "Disabled" : "Active"].join(", ")).sort();
  return N(page) === N(store) ? [] : [`${when}: the list shows ${N(page)}, stored are ${N(store)}`];
}

/** The fourth rule of FULLEST: a redirect to an offer that lost its address in the database. Call it before the page opens, with the path of the rules. */
export const FOURTH = "Straight to the loan", NEVER = "Never redirects: its offer has no URL of its own. Pick an offer that has one, or disable the rule.";
export async function redirect(w: World) {
  const at = w.s.db.prepare("SELECT v.public_id AS id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.public_id = ?");
  const base = `/variants/${(at.get(w.winter) as { id: string }).id}/rules`, address = (url: string | null) => w.s.db.prepare("UPDATE leadgen_offers SET banner_url_template = ? WHERE offer_name = 'Winter loan'").run(url);
  const offer = await w.s.send("POST", "/offers", { offer_name: "Winter loan", activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
    bid_source: "static", static_bid_value: 5, cap_enabled: false, banner_url_template: "https://loan.example/go", status: "active" });
  const url = "https://loan.example/go"; address(url);
  const rule = String((await w.s.send("POST", base, { rule_name: FOURTH, rule_type: "redirect_direct_offer", priority: 9, status: "active", match_mode: "all", conditions_json: { groups: [] }, target_offer_id: offer.id, redirect_pct: 100 })).public_id);
  address(null); check(w.one(rule), "SET-UP: the redirect is stored", w.rules().length);
  return { elsewhere: async () => { address(url); await w.s.send("PATCH", `${base}/${rule}`, { priority: 10 }); address(null); } };
}
