import type { Locator, Page } from "playwright";
import { noteBreak } from "./cms-design";
import { print, settle, typeIn } from "./dyn-t244-offer";
import { box, lineCount, middle, notWhole, save, shot, still, type World } from "./dyn-t258-new-offer";
import { setFold } from "./dyn-t282";
import { any, closeMores, look, show, type Offer, type Press, type Seen, type Trial } from "./dyn-t264-more-offer";

// T273: what the server refuses, on the page New product offer. Set-up, shop and look are T258's and T264's.
// ---- copied from dyn-t264-more-offer.ts
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const API = "/api/admin/leadgen/dyn/l8/offers", LIST = "/admin/leadgen/dyn/l8/offers", ANSWER = 12_000;
const ids = (page: Page) => page.evaluate(`fetch(${JSON.stringify(LIST)}).then(r => r.text()).then(t => [...new Set([...t.matchAll(/l8\\/offers\\/(lgpo_\\w+)/g)].map(m => m[1]))])`) as Promise<string[]>;
const left = (page: Page) => !new URL(page.url()).pathname.endsWith("/new");
const atSave = (seen: Seen) => /^(beside|under)$/.test(seen.save);
const q = (value: unknown) => JSON.stringify(value);
const mark = (page: Page, which: string) => page.locator(`[data-t258=${which}]`);
/** T264's press for an answer of the server: it waits for the refusal and then for its line; a box that stands in no More is never "shown". */
export async function press(w: World, at: Locator, typed: string, said: string, o: Press = {}): Promise<Trial> {
  const { page } = w, count = w.sent.length, no = w.refused;
  if (!o.leave) await closeMores(page);
  await page.evaluate("window.__t258.length = 0");
  await (o.how ?? (() => save(page).click()))();
  const glance = async (): Promise<Seen | null> => {
    if (left(page)) return null;
    // Only a page that is just being left may end a look; everything else is an error.
    try { return await look(at, said); } catch (error) { if (/context was destroyed|navigat/i.test(String(error))) return null; throw error; }
  };
  let seen = await glance();
  for (const start = Date.now(); !left(page) && w.refused === no && !(seen && seen.bubble && w.sent.length === count) && Date.now() - start < ANSWER;) { await nap(40); seen = await glance(); }
  // The answer is there; the page gets time to open, scroll and write.
  for (const end = Date.now() + 1500; said && !left(page) && !(seen && seen.focus && seen.under && atSave(seen)) && Date.now() < end;) { await nap(40); seen = await glance(); }
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(400); }
  if (left(page)) await page.waitForLoadState("domcontentloaded");
  const opened = left(page), made = (await ids(page)).filter(id => !w.before.includes(id));
  let hidden = "", closed = false;
  if (!opened) {
    await still(at); seen = await look(at, said); hidden = await notWhole(at);
    if (!seen.own && await at.evaluate((e: any) => !!e.closest("details"))) { const { focus, open, own } = seen; closed = true; await show(at); await still(at); seen = { ...await look(at, said), focus, open, own }; }
  } else seen = null;
  const stored = made.length ? await page.evaluate(`fetch(${q(API + "/" + made[0])}).then(r => r.json())`) as Offer : null;
  return { typed, seen, closed, hidden, requests: w.sent.length - count, made, stored, opened: opened && made.length === 1 && new URL(page.url()).pathname === LIST + "/" + made[0] };
}
// ---- own
export const TWO = "2 issues to fix.";
const mine = (one: string) => one.endsWith("stands in it)");
/** Everything wrong with a press the server had to refuse, in words; [] = ANSWERED. */
export function answeredFaults(t: Trial, said: string): string[] {
  const bad: string[] = [], s = t.seen, say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(!t.made.length, "a new offer was made");
  if (!s) return [...bad, "the form was left"];
  say(!s.bubble, `the browser's bubble or silent stop (${s.bubble})`);
  say(!t.closed, "its More stays closed");
  say(t.closed || !t.hidden, `the box is not in sight: ${t.hidden}`);
  say(s.open.every(mine), `another More opened: ${q(s.open)}`);
  say(s.focus, "the box has no focus");
  say(s.value === t.typed, `the box holds ${q(s.value)}`);
  say(s.under, "its line does not stand under the box");
  say(atSave(s), `its line does not stand at Save offer${s.save && ", it stands " + s.save}`);
  say(s.copies <= 2, `the line stands there ${s.copies} times`);
  const other = [...new Set(s.red)].filter(words => words !== said);
  say(!other.length, `other red words: ${q(other)}`);
  return bad;
}
/** One press that refuses two boxes of the same name: both Mores, both lines, the count at Save offer, the focus in the upper one; three pictures. */
export async function twoAnswered(w: World, name: string, said: string, screen: string): Promise<string[]> {
  const { page } = w, bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  const boxes = [["Sale's", any(page, name, 0)], ["Extra's", any(page, name, 1)]] as const, t = await press(w, boxes[0][1], "", said);
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(!t.made.length, "a new offer was made");
  if (!t.seen) return [...bad, "the form was left"];
  say(!t.seen.bubble, `the browser's bubble or silent stop (${t.seen.bubble})`);
  say(!t.closed, "Sale's More stays closed");
  say(t.closed || !t.hidden, `Sale's box is not in sight: ${t.hidden}`);
  say(t.seen.focus, "Sale's box has no focus");
  const second = await boxes[1][1].evaluate((e: any) => !!e.closest("details")?.open);
  say(second, "Extra's More stays closed");
  const others = t.seen.open.filter(one => !mine(one)).length - (second ? 1 : 0);
  say(!others, `${others} more Mores opened: ${q(t.seen.open)}`);
  await show(boxes[1][1]);
  return [...bad, ...await twoLines(w, name, said, screen)];
}
/** The page's part of it: both boxes and the three lines, whole and in the right look; with a screen's name also the pictures. */
async function twoLines(w: World, name: string, said: string, screen = ""): Promise<string[]> {
  const { page } = w, bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  const boxes = [["Sale's", any(page, name, 0)], ["Extra's", any(page, name, 1)]] as const;
  const lineWrong = async (which: string, where: string) => {
    const it = mark(page, which), cut = await notWhole(it), lines = await lineCount(it);
    say(!cut, `the line ${where} is not whole: ${cut}`);
    say(lines <= 2, `the line ${where} stands on ${lines} lines`);
    const paint = await it.evaluate((e: any) => { const s = (globalThis as any).getComputedStyle(e); return [s.color, s.fontSize, s.fontWeight, s.backgroundColor].join(" "); });
    say(paint === "rgb(192, 57, 43) 11.5px 600 rgba(0, 0, 0, 0)", `the line ${where} is ${paint}`);
    if (screen) print(`T273 | ${screen} | ${w.width} | the line ${where}: ${lines}`);
  };
  for (const [n, [whose, at]] of boxes.entries()) {
    await middle(at);
    const seen = await look(at, said), where = `under ${whose} box`, cut = await notWhole(at), title = await notWhole(at.locator("xpath=ancestor::label[1]/*[1]"));
    say(!cut, `${whose} box is not whole: ${cut}`);
    say(!title, `the name of ${whose} box is not whole: ${title}`);
    say(seen.value === "", `${whose} box holds ${q(seen.value)}`);
    if (seen.under) await lineWrong("under", where); else say(false, `no line ${where}`);
    if (screen) await shot(page, `${screen}-${n + 1}`);
  }
  await middle(save(page));
  const end = await look(boxes[0][1], TWO), other = [...new Set(end.red)].filter(words => words !== said && words !== TWO);
  if (atSave(end)) await lineWrong("save", "at Save offer"); else say(false, `no line at Save offer: ${q(TWO)}${end.save && ", it stands " + end.save}`);
  say(!other.length, `other red words: ${q(other)}`);
  if (screen) await shot(page, `${screen}-save`);
  return bad;
}
const TWO_FAULTS: [rule: string, what: string, sees: RegExp, put: string][] = [
  ["Layout", "Extra's line hidden", /no line under Extra's box/, "hard(at(1,'under'),'display','none')"],
  ["Words", "another count at Save offer", /no line at Save offer/, "const e=at(0,'save'), was=e.textContent; e.textContent='3 issues to fix.'; undo.push(()=>{e.textContent=was})"],
  ["Look", "Sale's line in magenta", /line under Sale's box is rgb\(255, 0, 255\)/, "hard(at(0,'under'),'color','#ff00ff')"],
  ["Phone and computer", "Extra's line in a narrow column", /line under Extra's box stands on/, "for (const [k,v] of [['display','block'],['width','60px'],['white-space','normal']]) hard(at(1,'under'),k,v)"],
];
/** Proves twoLines: lines as DESIGN.md wants them where the page has none, then one fault after the other; [] = every one was seen. */
export async function plantedTwo(w: World, name: string, said: string, screen: string): Promise<string[]> {
  const { page } = w, missed: string[] = [];
  /** Marks a line for good: look() moves its own marks with every box. */
  const keep = async (nth: number, which: "under" | "save", words: string) => {
    const at = any(page, name, nth), seen = await look(at, words);
    if (which === "under" ? !seen.under : !atSave(seen)) await page.evaluate(`(() => { const e=document.createElement('span'); e.setAttribute('role','alert'); e.setAttribute('data-t258',${q(which)}); e.textContent=${q(words)};
      e.style.cssText='display:${which === "under" ? "block" : "inline-block;vertical-align:middle;margin-left:8px"};color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0;white-space:normal';
      (${which === "under"} ? document.querySelector('[data-t258=box]') : [...document.querySelectorAll('button')].find(b => b.checkVisibility() && b.innerText.trim()==='Save offer')).after(e); })()`);
    await mark(page, which).evaluate((e: any, id) => e.setAttribute("data-t273", id), nth + which);
  };
  await keep(0, "under", said); await keep(1, "under", said); await keep(0, "save", TWO);
  const old = (await twoLines(w, name, said)).filter(one => !one.startsWith("other red words"));
  if (old.length) missed.push(`right lines are called wrong: ${old.join("; ")}`);
  for (const [rule, what, sees, put] of TWO_FAULTS) {
    await page.evaluate(`(() => { const undo=window.__t273=[], at=(n,k)=>document.querySelector('[data-t273="'+n+k+'"]');
      const hard=(e,k,v)=>{ const was=e.getAttribute('style'); undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was)); e.style.setProperty(k,v,'important'); }; ${put}; })()`);
    await settle(page);
    const red = (await twoLines(w, name, said)).find(one => sees.test(one));
    await page.evaluate("(() => { for (const back of window.__t273.reverse()) back(); })()");
    await settle(page);
    if (red) noteBreak(rule, `${screen} ${w.width} ${what}`, red); else missed.push(`${rule} did not notice: ${what}`);
  }
  return missed;
}
/** A second list, named Extra, below Sale. */
export async function addExtra(page: Page) {
  await page.locator("button:visible").filter({ hasText: /^\s*\+ Add price list\s*$/ }).click();
  await typeIn(page, box(page, "List name", 1), "Extra");
}
/** Opens the More of a box and types into it. */
export async function fill(page: Page, name: string, value: string, nth = 0) {
  const at = any(page, name, nth);
  await show(at);
  await typeIn(page, at, value);
}
export async function appAccount(page: Page) {
  const at = any(page, "Buyer identity");
  await setFold(page, "Payment settings", true); // T282: it stands in a closed fold
  await at.selectOption({ label: "App account" });
  await setFold(page, "Payment settings", false);
}
/** What the server holds in a list for the first product. */
export function held(offer: Offer, list: string) {
  const item = offer.price_lists?.find(l => l.name === list)?.items.find(i => i.product === offer.products[0]?.key);
  return { cents: item?.price_cents ?? null, coupon: item?.provider_ref ?? null };
}
/** The red lines on the page that stands there now: the colour #C0392B or an alert; a red button is none. */
export async function redLines(page: Page): Promise<string[]> {
  await settle(page);
  return page.evaluate(`[...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && !e.closest('button') &&
    e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) &&
    (e.closest('[role=alert]') || getComputedStyle(e).color==='rgb(192, 57, 43)')).map(e => e.innerText.trim())`) as Promise<string[]>;
}
/** Like T244's judgeAll, in one line: the manager's browser prints only the first line of a reason. */
export function judgeAll(findings: string[]) {
  const wrong = findings.filter(Boolean).sort((a, b) => a.length - b.length);
  if (wrong.length) throw new Error(wrong.join(" || "));
}
/** Prints the press's own line and gives its finding, "" = right. */
export function tell(w: World, row: string, name: string, bad: string[]): string {
  print(["T273", row, w.width, name, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${row}, ${name}: ${bad.join("; ")}` : "";
}
