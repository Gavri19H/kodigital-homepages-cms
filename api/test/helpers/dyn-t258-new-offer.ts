import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { openShop } from "./dyn-t29-shop";
import { print, settle, typeIn, type Width } from "./dyn-t244-offer";

// T258: a price typed with a comma, on the page New product offer.
const N = JSON.stringify;
// ---- TEST-PIECES.md, unchanged: check, notWhole, lineCount
function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
export async function notWhole(item: Locator): Promise<string> { check(await item.count() === 1, "one element to measure", await item.count());
  return item.evaluate((e: any) => { const w = globalThis as any, d = w.document, r = e.getBoundingClientRect(), by: string[] = [];
    let left = Math.max(r.left, 0), top = Math.max(r.top, 0), right = Math.min(r.right, w.innerWidth), bottom = Math.min(r.bottom, w.innerHeight);
    for (let p = w.getComputedStyle(e).position === "fixed" ? null : e.parentElement; p && p !== d.body && p !== d.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; }
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) by.push("not drawn");
    if (left > r.left + 1 || top > r.top + 1 || right < r.right - 1 || bottom < r.bottom - 1) by.push("cut by the window or a scrolling area");
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches("input, textarea")) by.push("its own words are cut");
    if (!by.length) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = d.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) by.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing")); }
    return by.length ? JSON.stringify({ by, left: r.left, top: r.top, right: r.right, bottom: r.bottom, window: [w.innerWidth, w.innerHeight] }) : "";
  }); }
export const lineCount = (item: Locator): Promise<number> => item.evaluate((e: any) => {
  const d = e.ownerDocument, walker = d.createTreeWalker(e, 4), lines: { top: number; bottom: number }[] = []; for (let n; (n = walker.nextNode());) {
    if (!n.data.trim() || n.parentElement.closest("svg") || !n.parentElement.checkVisibility()) continue;
    const range = d.createRange(); range.selectNodeContents(n);
    for (const b of range.getClientRects()) if (b.width > 0 && !lines.some(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) >= 1)) lines.push(b);
  } return lines.length; });
// ---- own: the shop, the new form, one press of Save offer, what the server then holds
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const API = "/api/admin/leadgen/dyn/l8/offers", LIST = "/admin/leadgen/dyn/l8/offers", STOP = 5_000, ANSWER = 12_000;
export const NAMES = ["Regular price", "First price"] as const;
export type Name = typeof NAMES[number];
const KEYS = { "Regular price": "regular_cents", "First price": "first_cents" } as const;
type Stored = { name: string; products: Record<string, number | string | null | undefined>[] };
export interface World { page: Page; width: Width; /** POSTs of a new offer, as the browser sends them. */ sent: string[]; /** Refusals of the server to them. */ refused: number; others: string[]; before: string[]; close(): Promise<string[]> }

/** A box by how its caption begins: the line may stand inside the label, without a space ("Regular priceRegular price: …"). */
export const box = (page: Page, name: string, nth = 0) => page.getByLabel(new RegExp("^\\s*" + name, "i")).filter({ visible: true }).nth(nth);
export const save = (page: Page) => page.locator("button:visible").filter({ hasText: /^\s*Save offer\s*$/ });
const ids = (page: Page) => page.evaluate(`fetch(${JSON.stringify(LIST)}).then(r => r.text()).then(t => [...new Set([...t.matchAll(/l8\\/offers\\/(lgpo_\\w+)/g)].map(m => m[1]))])`) as Promise<string[]>;
const left = (page: Page) => !new URL(page.url()).pathname.endsWith("/new");

export async function openWorld(width: Width): Promise<World> {
  const shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, run) => run() } });
  try {
    const { page } = await shop.offerEditor("stripe"), sent: string[] = [], others: string[] = [];
    page.on("dialog", dialog => void dialog.accept());
    page.on("request", request => {
      if (request.method() === "GET") return;
      const path = new URL(request.url()).pathname;
      (request.method() === "POST" && path === API ? sent : others).push(request.method() + " " + path);
    });
    // The browser's bubble: an invalid event nobody prevented.
    await page.addInitScript({ content: `window.__t258 = []; document.addEventListener("invalid", e => setTimeout(() => {
      if (!e.defaultPrevented) window.__t258.push([e.target.name, e.target.validationMessage]); }), true);` });
    const w: World = { page, width, sent, refused: 0, others, before: [], async close() { const unknown = [...shop.unknown]; await shop.close(); return unknown; } };
    page.on("response", answer => { if (answer.request().method() === "POST" && new URL(answer.url()).pathname === API && answer.status() >= 400) w.refused++; });
    await fresh(w);
    return w;
  } catch (error) { await shop.close(); throw error; }
}
/** The page New product offer with Shop, Plan A, 24.99. */
export async function fresh(w: World) {
  const { page } = w;
  await page.goto(new URL(LIST + "/new", page.url()).href);
  await save(page).waitFor();
  w.before = await ids(page);
  await box(page, "Offer name").fill("Shop");
  await addProduct(page, 0, "Plan A", "24.99");
}
export async function addProduct(page: Page, nth: number, name: string, regular: string) {
  await page.locator("button:visible").filter({ hasText: /^\s*Add product\s*$/ }).click();
  await box(page, "Product name", nth).fill(name);
  await typeIn(page, box(page, "Regular price", nth), regular);
}

export type Seen = { focus: boolean; value: string | null; under: boolean; save: string; bubble: string; red: string[]; copies: number };
const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect();
  const words = e => { const r=document.createRange(); r.selectNodeContents(e); return r; };
  const saver = [...document.querySelectorAll('button')].find(e => drawn(e) && text(e)==='Save offer');
  const form = saver?.closest('form') || document.body;
  const redWords = () => [...form.querySelectorAll('*')].filter(e => drawn(e) && text(e) && !e.matches('button,option,input') &&
    [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()) && (e.closest('[role=alert],[role=status],.form-error') || getComputedStyle(e).color==='rgb(192, 57, 43)'));`;
/** What stands on the page about one box and one sentence; marks the box and the two lines. */
export async function look(at: Locator, sentence: string): Promise<Seen> {
  const page = at.page();
  await page.evaluate("document.querySelectorAll('[data-t258]').forEach(e=>e.removeAttribute('data-t258'))");
  // The page may open again between the two lines (run 52470162085): only a box that is gone is no box.
  if (await at.count()) await at.evaluate((e: any) => e.setAttribute("data-t258", "box"), undefined, { timeout: 2000 }).catch(async error => { if (await at.count()) throw error; });
  return page.evaluate(`(() => { ${TOOLS}
    const box = document.querySelector('[data-t258=box]'), b = box && rect(box), said = ${JSON.stringify(sentence)};
    const rowBottom = b && Math.max(...[...form.querySelectorAll('input,select,button')].filter(e => drawn(e) &&
      Math.abs((rect(e).top+rect(e).bottom)/2-(b.top+b.bottom)/2) < b.height/2).map(e=>rect(e).bottom), b.bottom);
    const copies = said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said)) : [];
    const under = b && copies.find(e => { const r=rect(e); return r.top>=b.bottom-1 && r.top-rowBottom<=16 && r.left<b.right && (innerWidth>=900 || r.right>b.left); });
    if (under) under.setAttribute('data-t258','under');
    let place = '';
    if (saver) { const s = rect(saver), row = saver.parentElement, end = rect(row).right-parseFloat(getComputedStyle(row).paddingRight);
      for (const e of copies) { if (e===under) continue;
        const r = words(e).getBoundingClientRect(), long = [...words(e).getClientRects()].reduce((n,c)=>n+c.width,0), room = end-s.right-16;
        const beside = Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>=8 && (r.left>=s.right-1 || r.right<=s.left+1), below = r.top>=s.bottom-1 && r.top-s.bottom<=24;
        if (!beside && !below) continue;
        e.setAttribute('data-t258','save');
        place = beside ? 'beside' : long>room ? 'under' : 'under it although '+Math.round(long)+' px have room in '+Math.round(room)+' px beside it'; break; } }
    return { focus: !!box && document.activeElement===box, value: box ? box.value : null, under: !!under, save: place, copies: copies.length,
      bubble: (window.__t258||[]).filter(([n])=>/regular|first/.test(n)).map(b=>b.join(': ')).join(' | '), red: redWords().map(text) };
  })()`) as Promise<Seen>;
}
const atSave = (seen: Seen) => /^(beside|under)$/.test(seen.save);

export interface Trial { typed: string; seen: Seen | null; hidden: string; requests: number; made: string[]; stored: Stored | null; opened: boolean }
/** One press. It ends when the refusal stands whole, the browser's bubble came, or the new offer's page is open. */
export async function press(w: World, at: Locator, typed: string, said: string, how: () => Promise<unknown> = () => save(w.page).click()): Promise<Trial> {
  const { page } = w, count = w.sent.length, no = w.refused;
  await page.evaluate("window.__t258.length = 0");
  await how();
  const glance = async (): Promise<Seen | null> => {
    if (left(page)) return null;
    // Only a page that is just being left may end a look; everything else is an error.
    try { return await look(at, said); } catch (error) { if (/context was destroyed|navigat/i.test(String(error))) return null; throw error; }
  };
  let seen = await glance();
  const over = () => left(page) || w.refused > no || !!seen && w.sent.length === count && (!!seen.bubble || seen.focus && seen.under && atSave(seen)) || !!seen && !said && seen.red.some(t => /price:/.test(t));
  for (const start = Date.now(); !over() && Date.now() - start < (w.sent.length > count || !said ? ANSWER : STOP);) { await nap(40); seen = await glance(); }
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(400); }
  if (left(page)) await page.waitForLoadState("domcontentloaded");
  const opened = left(page), made = (await ids(page)).filter(id => !w.before.includes(id));
  let hidden = "";
  if (!opened) { await still(at); seen = await look(at, said); hidden = await notWhole(at); } else seen = null;
  const stored = made.length ? await page.evaluate(`fetch(${JSON.stringify(API + "/" + made[0])}).then(r => r.json())`) as Stored : null;
  return { typed, seen, hidden, requests: w.sent.length - count, made, stored, opened: opened && made.length === 1 && new URL(page.url()).pathname === LIST + "/" + made[0] };
}
/** Waits until the page has stopped scrolling. */
export async function still(at: Locator) {
  let was = "", same = 0;
  for (const end = Date.now() + STOP; same < 5 && Date.now() < end;) { const now = JSON.stringify(await at.boundingBox()); same = now === was ? same + 1 : 0; was = now; await settle(at.page()); }
}

const cents = (offer: Stored | null, name: Name, nth = 0) => (offer?.products[nth]?.[KEYS[name]] ?? null) as number | null;
const q = (value: unknown) => JSON.stringify(value);
/** Everything wrong with a press that had to stop, in words; [] = STOPPED. */
export function stopFaults(t: Trial, said: string): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); }, s = t.seen;
  say(!t.requests, `${t.requests} requests instead of none`);
  say(!t.made.length, `a new offer, stored Regular ${cents(t.stored, "Regular price")} First ${cents(t.stored, "First price")} cents`);
  if (!s) return [...bad, "the form was left"];
  say(!s.bubble, `the browser's bubble (${s.bubble})`);
  say(!t.hidden, `the box is not in sight: ${t.hidden}`);
  say(s.focus, "the box has no focus");
  say(s.value === t.typed, `the box holds ${q(s.value)}`);
  say(s.under, `no line under the box: ${q(said)}`);
  say(atSave(s), `no line at Save offer: ${q(said)}${s.save && ", it stands " + s.save}`);
  if (bad.length) bad.push(`the page says ${q(s.red)}`);
  return bad;
}
/** Everything wrong with a press that had to make one offer. */
export function madeFaults(t: Trial, name: Name, want: number): string[] {
  const bad: string[] = [], say = (ok: unknown, words: string) => { if (!ok) bad.push(words); };
  const other: Name = name === "Regular price" ? "First price" : "Regular price", rest = other === "Regular price" ? 2499 : null;
  say(t.requests === 1, `${t.requests} requests instead of one`);
  say(t.made.length === 1, `${t.made.length} new offers instead of one`);
  say(cents(t.stored, name) === want, `stored ${cents(t.stored, name)} cents instead of ${want}`);
  say(cents(t.stored, other) === rest, `${other} stored ${cents(t.stored, other)} instead of ${rest}`);
  say(t.opened, "the new offer's page did not open");
  if (bad.length && t.seen) bad.push(`the form still stands: bubble ${q(t.seen.bubble)}, words ${q(t.seen.red)}`);
  return bad;
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function tell(w: World, row: string, name: string, typed: string, bad: string[]): string {
  print(["T258", row, w.width, name, q(typed), bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${name}, typed ${q(typed)}: ${bad.join("; ")}` : "";
}
/** Holds the POST of the new offer in the browser until the way back is called. */
export async function holdPost(page: Page): Promise<() => void> {
  let go = () => {};
  const free = new Promise<void>(done => { go = done; });
  await page.route(url => url.pathname === API, async route => { if (route.request().method() === "POST") await free; await route.fallback(); });
  return go;
}

// ---- own: the design of the red lines and of the two price boxes, and the planted faults
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
const mark = (page: Page, which: string) => page.locator(`[data-t258=${which}]`);
export const middle = async (at: Locator) => { await at.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" })); await still(at); };
export async function measure(at: Locator, sentence: string, products = 1): Promise<Finding[]> {
  const page = at.page(), seen = await look(at, sentence);
  const found = await page.evaluate(`(() => { ${TOOLS}
    const out = [], say = (rule,says) => out.push({rule,says}), said = ${q(sentence)};
    const controls = [...form.querySelectorAll('input:not([type=hidden]),select,textarea,summary')].filter(drawn);
    const named = name => controls.filter(e => new RegExp('^\\\\s*'+name,'i').test(e.labels?.[0]?.innerText || ''));
    const regular = named('Regular price'), first = named('First price'), n = ${products};
    for (const [name,all] of [['Regular price',regular],['First price',first]]) {
      if (all.length!==n) say('One place', name+' stands there '+all.length+' times for '+n+' products');
      for (const e of all) { const r=rect(e), s=getComputedStyle(e);
        if (!e.matches('input[type=text],input[type=number],input:not([type])') || s.backgroundColor!=='rgb(255, 255, 255)' || r.height>44)
          say('Controls', name+' is '+e.tagName+' '+e.type+' '+s.backgroundColor+' '+r.height+' px high instead of one white text box on one line'); } }
    regular.forEach((e,i) => { const f=first[i], a=rect(e), b=f && rect(f), at=controls.indexOf(e);
      const more = controls.slice(at).find(c => c.matches('summary') && text(c)==='More');
      if (!f || controls[at+1]!==f || !(b.left>=a.right-1 || b.top>=a.bottom-1)) say('Minimal','First price does not come right after Regular price: '+controls.slice(at,at+3).map(c=>c.name||text(c)).join(', '));
      if (!more || rect(more).top<Math.max(a.bottom,b?.bottom??0)-1) say('Minimal','the price boxes do not both stand above More'); });
    const lines = ['under','save'].map(k => document.querySelector('[data-t258='+k+']'));
    for (const [i,where] of ['under the box','at Save offer'].entries()) { const e=lines[i];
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
    const lines = await lineCount(it), most = page.viewportSize()!.width < 900 ? 2 : 1;
    if (lines > most) found.push({ rule: "Phone and computer", says: `the line (${which}) stands on ${lines} lines instead of ${most}` });
    await middle(it);
    const cut = await notWhole(it);
    if (cut) found.push({ rule: "Look", says: `the line (${which}) is not whole: ${cut}` });
  }
  return found;
}
/** On a version without the lines the measurement is proven on lines as DESIGN.md wants them. */
async function model(at: Locator, sentence: string) {
  await at.page().evaluate(`(() => { ${TOOLS}
    const add = (put) => { const e=document.createElement('span'); e.setAttribute('role','alert'); e.textContent=${q(sentence)};
      e.style.cssText='display:block;color:#C0392B;font-size:11.5px;font-weight:600;background:none;text-transform:none;letter-spacing:0;'+(innerWidth>=900?'white-space:nowrap':''); put(e); };
    if (!document.querySelector('[data-t258=under]')) add(e => document.querySelector('[data-t258=box]').after(e));
    if (!document.querySelector('[data-t258=save]')) add(e => { const row=saver.parentElement; e.style.cssText+=';display:inline-block;vertical-align:middle;margin-left:8px;max-width:'+(rect(row).right-parseFloat(getComputedStyle(row).paddingRight)-rect(saver).right-14)+'px'; saver.after(e); }); })()`);
}
const ONE = "const by=n=>document.querySelector('[data-t258='+n+']'), box=by('box'), first=[...document.querySelectorAll('input[name=first]')].find(e=>e.checkVisibility()); const hard=(e,k,v)=>e.style.setProperty(k,v,'important');";
const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["the line at Save offer hidden", "hard(by('save'),'display','none')"],
  "One place": ["a second Regular price", "box.closest('label').after(box.closest('label').cloneNode(true))"],
  "Words": ["other words at Save offer", "by('save').textContent='Please check the '+by('save').textContent"],
  "Controls": ["First price as a slider", "first.type='range'"],
  "Look": ["the line under the box in magenta", "hard(by('under'),'color','#ff00ff')"],
  "Minimal": ["First price below More", "[...document.querySelectorAll('summary')].find(e=>e.checkVisibility() && e.textContent.trim()==='More').parentElement.after(first.closest('label'))"],
  "Phone and computer": ["the line under the box in a narrow column", "for (const [k,v] of [['display','block'],['width','60px'],['white-space','normal']]) hard(by('under'),k,v)"],
};
/** Puts the rule's fault into the loaded page; "" = the same measurement saw it. */
export async function planted(at: Locator, sentence: string, rule: Rule): Promise<string> {
  const page = at.page(), [what, put] = FAULTS[rule], says = (all: Finding[]) => all.filter(f => f.rule === rule).map(f => f.says);
  const own = await look(at, sentence), modelled = !own.under || !own.save;
  if (modelled) await model(at, sentence);
  const old = says(await measure(at, sentence));
  if (modelled && old.length) return `${rule} is red on right lines too: ${q(old)}`;
  await page.evaluate(`(() => { ${ONE} ${put}; })()`);
  await settle(page);
  const red = says(await measure(at, sentence)).filter(one => !old.includes(one)).pop();
  if (!red) return `${rule} did not notice: ${what}; before it ${q(old)}`;
  noteBreak(rule, `offer-new ${page.viewportSize()!.width} ${what}`, red);
  print(`T258 | planted | ${page.viewportSize()!.width} | ${rule}: ${what} | red: ${red}`);
  return "";
}
/** The box, its name and its line, then Save offer and its line: whole and uncovered, each scrolled to once. */
export async function whole(at: Locator, sentence: string, screen: string): Promise<string[]> {
  const page = at.page(), bad: string[] = [];
  const see = async (what: string, it: Locator) => { const cut = await it.count() ? await notWhole(it) : "not there"; if (cut) bad.push(`${what}: ${cut}`); };
  await look(at, sentence);
  await middle(at);
  await see("the box", at);
  if (await at.evaluate((e: any) => e.scrollWidth > e.clientWidth + 1)) bad.push("the amount is cut in its box");
  await see("its name", at.locator("xpath=ancestor::label[1]/*[1]"));
  await see("the line under the box", mark(page, "under"));
  await shot(page, screen);
  await middle(save(page));
  await see("Save offer", save(page));
  await see("the line at Save offer", mark(page, "save"));
  await shot(page, screen + "-save");
  return bad;
}
/** cms-design's picture() refuses this page: its Inter files are missing (S0:EDITORS-OLD-LOOK). Same place, same name. */
export async function shot(page: Page, screen: string) {
  const dir = process.env.DESIGN_PICS;
  if (!dir) return;
  await page.mouse.move(1, 1);
  await settle(page);
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${screen}-${page.viewportSize()!.width}.png`) });
}
