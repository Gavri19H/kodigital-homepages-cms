import { expect } from "vitest";
import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { print, settle, typeIn } from "./dyn-t244-offer";
import { addProduct, box, fresh, lineCount, look as look258, middle, notWhole, save, still, type World } from "./dyn-t258-new-offer";

// T264: a wrong box in a closed More, on the page New product offer. Set-up, shop and look are T258's.
// ---- copied by script from dyn-t258-new-offer.ts
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const API = "/api/admin/leadgen/dyn/l8/offers", LIST = "/admin/leadgen/dyn/l8/offers", STOP = 5_000, ANSWER = 12_000;
const ids = (page: Page) => page.evaluate(`fetch(${JSON.stringify(LIST)}).then(r => r.text()).then(t => [...new Set([...t.matchAll(/l8\\/offers\\/(lgpo_\\w+)/g)].map(m => m[1]))])`) as Promise<string[]>;
const left = (page: Page) => !new URL(page.url()).pathname.endsWith("/new");

const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect();
  const words = e => { const r=document.createRange(); r.selectNodeContents(e); return r; };
  const saver = [...document.querySelectorAll('button')].find(e => drawn(e) && text(e)==='Save offer');
  const form = saver?.closest('form') || document.body;
  const redWords = () => [...form.querySelectorAll('*')].filter(e => drawn(e) && text(e) && !e.matches('button,option,input') &&
    [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) && (e.closest('[role=alert],[role=status],.form-error') || getComputedStyle(e).color==='rgb(192, 57, 43)'));`;
const atSave = (seen: Seen) => /^(beside|under)$/.test(seen.save);
const q = (value: unknown) => JSON.stringify(value);
// ---- own
export type Seen = Awaited<ReturnType<typeof look258>> & { open: string[]; own: boolean };
/** T258's look; the bubble of EVERY box counts, and which More stands open. */
export async function look(at: Locator, sentence: string): Promise<Seen> {
  const seen = await look258(at, sentence);
  const more = await at.page().evaluate(`(() => { const box = document.querySelector('[data-t258=box]'), mine = box?.closest('details');
    const all = [...document.querySelectorAll('details')].filter(d => /^\\s*More\\b/.test(d.querySelector(':scope > summary')?.textContent || ''));
    const title = d => { const near = d.parentElement?.querySelector('input:not([type=hidden])'); return (near?.value || near?.name || '?') + (d===mine ? ' (the box stands in it)' : ''); };
    return { bubble: (window.__t258||[]).map(b=>b.join(': ')).join(' | '), open: all.filter(d=>d.open).map(title), own: !!mine && mine.open }; })()`) as { bubble: string; open: string[]; own: boolean };
  return { ...seen, ...more };
}
/** A box by how its caption begins, also in a closed More. */
export const any = (page: Page, name: string, nth = 0) => page.getByLabel(new RegExp("^\\s*" + name, "i")).nth(nth);
const summaryOf = (at: Locator) => at.locator("xpath=ancestor::details[1]/summary");
const isOpen = (at: Locator) => at.evaluate((e: any) => !!e.closest("details")?.open) as Promise<boolean>;
/** Opens the More of a box by its summary. */
export async function show(at: Locator) {
  await at.waitFor({ state: "attached" });
  if (!await isOpen(at)) await summaryOf(at).click();
  await at.waitFor();
}
/** Closes each More by its summary. */
export async function closeMores(page: Page) {
  const open = page.locator("details[open] > summary:visible").filter({ hasText: /^\s*More\b/ });
  for (let n = await open.count(); n > 0; n--) await open.first().click();
  await expect.poll(() => open.count()).toBe(0);
}
export async function addList(page: Page) {
  await page.locator("button:visible").filter({ hasText: /^\s*\+ Add price list\s*$/ }).click();
  await typeIn(page, box(page, "List name"), "Sale");
}
export async function coupon(page: Page, plan: string, id = "SALE1") {
  const at = any(page, "Coupon or price ID for " + plan);
  await show(at);
  await typeIn(page, at, id);
}
/** LIST: Shop, Plan A 24.99, the list Sale with SALE1. */
export async function freshList(w: World) { await fresh(w); await addList(w.page); await coupon(w.page, "Plan A"); }
/** Row 4: the list first, then the product, its coupon, its new name. */
export async function freshRenamed(w: World) {
  const { page } = w;
  await page.goto(new URL(LIST + "/new", page.url()).href);
  await save(page).waitFor();
  w.before = await ids(page);
  await typeIn(page, box(page, "Offer name"), "Shop");
  await addList(page);
  await addProduct(page, 0, "Plan A", "24.99");
  await coupon(page, "Plan A");
  await typeIn(page, box(page, "Product name"), "Gold");
  await page.keyboard.press("Tab");
}

export type Offer = { products: Record<string, any>[]; price_lists?: { name: string; items: Record<string, any>[] }[] };
export interface Trial { typed: string; seen: Seen | null; closed: boolean; hidden: string; requests: number; made: string[]; stored: Offer | null; opened: boolean }
export interface Press { how?: () => Promise<unknown>; /** The Mores stay as they are. */ leave?: boolean }
/** T258's press, for a box in a More: each More is closed first; one that stays closed after it is noted and opened by hand. */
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
  const over = () => left(page) || w.refused > no || !!seen && w.sent.length === count && (!!seen.bubble || seen.focus && seen.under && atSave(seen)) || !!seen && !said && seen.red.some(t => /: (enter|use) /.test(t));
  for (const start = Date.now(); !over() && Date.now() - start < (w.sent.length > count || !said ? ANSWER : STOP);) { await nap(40); seen = await glance(); }
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(400); }
  if (left(page)) await page.waitForLoadState("domcontentloaded");
  const opened = left(page), made = (await ids(page)).filter(id => !w.before.includes(id));
  let hidden = "", closed = false;
  if (!opened) {
    await still(at); seen = await look(at, said); hidden = await notWhole(at);
    if (!seen.own) { const { focus, open, own } = seen; closed = true; await show(at); await still(at); seen = { ...await look(at, said), focus, open, own }; }
  } else seen = null;
  const stored = made.length ? await page.evaluate(`fetch(${q(API + "/" + made[0])}).then(r => r.json())`) as Offer : null;
  return { typed, seen, closed, hidden, requests: w.sent.length - count, made, stored, opened: opened && made.length === 1 && new URL(page.url()).pathname === LIST + "/" + made[0] };
}
/** What the server holds in the list Sale for a product: its cents and its coupon. */
export function inList(offer: Offer | null, nth = 0): { cents: unknown; coupon: unknown } {
  const key = offer?.products[nth]?.key, item = offer?.price_lists?.find(l => l.name === "Sale")?.items.find(i => i.product === key);
  return { cents: item?.price_cents ?? null, coupon: item?.provider_ref ?? null };
}
/** Everything wrong with a press that had to stop, in words; [] = STOPPED. */
export function stopFaults(t: Trial, said: string): string[] {
  const bad: string[] = [], s = t.seen, say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(!t.requests, `${t.requests} requests instead of none`);
  say(!t.made.length, `a new offer, the list holds ${q(inList(t.stored))}`);
  if (!s) return [...bad, "the form was left"];
  say(!s.bubble, `the browser's bubble or silent stop (${s.bubble})`);
  say(!t.closed, "its More stays closed");
  say(t.closed || !t.hidden, `the box is not in sight: ${t.hidden}`);
  say(!s.open.some(one => !one.endsWith("stands in it)")), `another More opened: ${q(s.open)}`);
  say(s.focus, "the box has no focus");
  say(s.value === t.typed, `the box holds ${q(s.value)}`);
  say(s.under, `no line under the box: ${q(said)}`);
  say(atSave(s), `no line at Save offer: ${q(said)}${s.save && ", it stands " + s.save}`);
  const other = s.red.filter(words => words !== said);
  say(!other.length, `other red words: ${q(other)}`);
  return bad;
}
/** Everything wrong with a press that had to make one offer; `more` reads what else has to be stored. */
export function madeFaults(t: Trial, more: (offer: Offer) => [what: string, saw: unknown, want: unknown][]): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(t.made.length === 1, `${t.made.length} new offers instead of one`);
  if (t.stored) for (const [what, saw, want] of more(t.stored)) say(q(saw) === q(want), `${what} stored ${q(saw)} instead of ${q(want)}`);
  say(t.opened, "the new offer's page did not open");
  if (bad.length && t.seen) bad.push(`the form still stands: bubble ${q(t.seen.bubble)}, words ${q(t.seen.red)}, open ${q(t.seen.open)}`);
  return bad;
}
export const listStored = (offer: Offer, nth = 0): [string, unknown, unknown][] => [["the list's price in cents", inList(offer, nth).cents, 2999],
  ["the list's coupon", inList(offer, nth).coupon, "SALE1"], ["Regular price in cents", offer.products[0]?.regular_cents, 2499]];
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(w: World, row: string, name: string, typed: string, bad: string[]): string {
  print(["T264", row, w.width, name, q(typed), bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${name}, typed ${q(typed)}: ${bad.join("; ")}` : "";
}

// ---- own: the design of the red lines and of the refused box, and the planted faults
const mark = (page: Page, which: string) => page.locator(`[data-t258=${which}]`);
export interface Want { /** What stands there how many times. */ boxes: Record<string, number>; /** More than one More may stand open. */ manyOpen?: boolean }
/** The red words, the refused box and its More; the rest of the form is old look and isn't judged. */
export async function measure(at: Locator, sentence: string, want: Want): Promise<Finding[]> {
  const page = at.page(), seen = await look(at, sentence), name = sentence.split(":")[0]!;
  const found = await page.evaluate(`(() => { ${TOOLS}
    const out = [], say = (rule,says) => out.push({rule,says}), said = ${q(sentence)}, name = ${q(name)}, it = document.querySelector('[data-t258=box]');
    const caption = e => (e.labels?.[0]?.textContent || '').replace(/\\s+/g,' ').trim().toLowerCase();
    const controls = [...form.querySelectorAll('input:not([type=hidden]),select,textarea')];
    for (const [one,n] of Object.entries(${q(want.boxes)})) { const all = controls.filter(e => caption(e).startsWith(one.toLowerCase()));
      if (all.length!==n) say('One place', one+' stands there '+all.length+' times instead of '+n); }
    const r = rect(it), s = getComputedStyle(it);
    if (!it.matches('input[type=text],input[type=number],input:not([type])') || s.backgroundColor!=='rgb(255, 255, 255)' || r.height>44)
      say('Controls', name+' is '+it.tagName+' '+it.type+' '+s.backgroundColor+' '+r.height+' px high instead of one white text box on one line');
    const mine = it.closest('details');
    if (!mine?.open || !drawn(it)) say('Clear', name+' cannot be found: its More is closed');
    if (!caption(it).startsWith(name.toLowerCase())) say('Clear', 'the line names '+name+', over the box stands '+caption(it));
    const others = [...document.querySelectorAll('details[open]')].filter(d => d!==mine && !d.contains(it) && drawn(d));
    if (!${!!want.manyOpen} && others.length) say('Minimal', others.length+' more folded part(s) stand open beside the More of the refused box');
    for (const [k,where] of [['under','under the box'],['save','at Save offer']]) { const e = document.querySelector('[data-t258='+k+']');
      if (!e) { for (const rule of ['Layout','Words','Look','Phone and computer']) say(rule,'no line '+where+': '+said); continue; }
      const s=getComputedStyle(e), r=words(e).getBoundingClientRect();
      if (s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the line '+where+' in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      for (let p=e; p && text(p)===said; p=p.parentElement) { const c=getComputedStyle(p); if (c.backgroundColor!=='rgba(0, 0, 0, 0)' || c.backgroundImage!=='none') say('Look','the line '+where+' has a ground: '+c.backgroundColor); }
      if (r.left<-1 || r.right>innerWidth+1) say('Phone and computer','the line '+where+' ends outside the window: '+r.left+' to '+r.right); }
    const strange = redWords().map(text).filter(t=>t!==said);
    if (strange.length) say('Words','other words of refusal stand there: '+JSON.stringify(strange));
    return out; })()`) as Finding[];
  if (seen.save && !atSave(seen)) found.push({ rule: "Layout", says: "the line at Save offer stands " + seen.save });
  if (seen.copies > 2) found.push({ rule: "Layout", says: `the line stands there ${seen.copies} times` });
  for (const which of ["under", "save"]) {
    const it = mark(page, which);
    if (!await it.count()) continue;
    const lines = await lineCount(it);
    if (lines > 2) found.push({ rule: "Phone and computer", says: `the line (${which}) stands on ${lines} lines instead of at most two` });
    await middle(it);
    const cut = await notWhole(it);
    if (cut) found.push({ rule: "Look", says: `the line (${which}) is not whole: ${cut}` });
  }
  return found;
}
/** On a version without the lines the measurement is proven on lines as DESIGN.md wants them. */
async function model(at: Locator, sentence: string) {
  await at.page().evaluate(`(() => { ${TOOLS}
    const add = put => { const e=document.createElement('span'); e.setAttribute('role','alert'); e.textContent=${q(sentence)};
      e.style.cssText='display:block;color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0;white-space:normal'; put(e); };
    if (!document.querySelector('[data-t258=under]')) add(e => document.querySelector('[data-t258=box]').after(e));
    if (!document.querySelector('[data-t258=save]')) add(e => { const row=saver.parentElement; e.style.cssText+=';display:inline-block;vertical-align:middle;margin-left:8px;max-width:'+(rect(row).right-parseFloat(getComputedStyle(row).paddingRight)-rect(saver).right-14)+'px'; saver.after(e); }); })()`);
}
const FAULTS: [rule: string, what: string, put: string][] = [
  ["Layout", "the line at Save offer hidden", "hard(by('save'),'display','none')"],
  ["One place", "the refused box a second time", "const l=box.closest('label'), c=l.cloneNode(true); c.querySelectorAll('[data-t258]').forEach(e=>e.removeAttribute('data-t258')); l.after(c); undo.push(()=>c.remove())"],
  ["Words", "other words at Save offer", "const e=by('save'), was=e.textContent; e.textContent='Please check the '+was; undo.push(()=>{e.textContent=was})"],
  ["Controls", "the refused box as a slider", "const t=box.type, v=box.value; box.type='range'; undo.push(()=>{box.type=t; box.value=v})"],
  ["Look", "the line under the box in magenta", "hard(by('under'),'color','#ff00ff')"],
  ["Minimal", "the More of another product opened too", "const d=[...document.querySelectorAll('details')].find(d=>d!==box.closest('details') && !d.open && d.checkVisibility() && /^\\s*More\\b/.test(d.querySelector('summary').textContent)); d.open=true; undo.push(()=>{d.open=false})"],
  ["Phone and computer", "the line under the box in a narrow column", "for (const [k,v] of [['display','block'],['width','60px'],['white-space','normal']]) hard(by('under'),k,v)"],
  ["Clear", "the More of the refused box closed", "const d=box.closest('details'); d.open=false; undo.push(()=>{d.open=true})"],
];
/** Puts each rule's fault into the loaded page and takes it out again; [] = the same measurement saw every one. */
export async function planted(at: Locator, sentence: string, want: Want, screen: string): Promise<string[]> {
  const page = at.page(), missed: string[] = [], where = `${screen} ${page.viewportSize()!.width}`;
  const own = await look(at, sentence);
  if (!own.under || !own.save) await model(at, sentence);
  const old = await measure(at, sentence, want);
  if (old.length) print(`T264 | planted | ${where} | before the faults ${q(old)}`);
  for (const [rule, what, put] of FAULTS) {
    await look(at, sentence);
    await page.evaluate(`(() => { const undo=window.__t264=[], by=n=>document.querySelector('[data-t258='+n+']'), box=by('box');
      const hard=(e,k,v)=>{ const was=e.getAttribute('style'); undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was)); e.style.setProperty(k,v,'important'); }; ${put}; })()`);
    await settle(page);
    const red = (await measure(at, sentence, want)).filter(f => f.rule === rule && !old.some(o => o.says === f.says)).pop();
    await page.evaluate("(() => { for (const back of window.__t264.reverse()) back(); })()");
    await settle(page);
    if (!red) { missed.push(`${rule} did not notice: ${what}`); continue; }
    noteBreak(rule, `${where} ${what}`, red.says);
    print(`T264 | planted | ${where} | ${rule}: ${what} | red: ${red.says}`);
  }
  return missed;
}
/** How many lines the two red lines stand on, for the last message. */
export const lineCounts = async (page: Page) => { const out: string[] = []; for (const k of ["under", "save"]) out.push(`${k} ${await mark(page, k).count() ? await lineCount(mark(page, k)) : "-"}`); return out.join(", "); };
