import type { Locator, Page } from "playwright";
import { print, settle, type Width } from "./dyn-t244-offer";
import { openWorld, save as saves, type World } from "./dyn-t258-new-offer";

// T282: the page New product offer, found by what the eye reads. It works on today's page (loose cards, lists,
// checkboxes with long captions) and on the ordered one (folds, bars, switches, short captions).
// What isn't there yet is replaced by what is there, and the log says so: "T282 | not there yet | ...".
export type { World } from "./dyn-t258-new-offer";
const API = "/api/admin/leadgen/dyn/l8/offers", LIST = "/admin/leadgen/dyn/l8/offers";
const q = (value: unknown) => JSON.stringify(value);
const re = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const FOLDS = ["Codes", "Wallets", "Currency display", "Purchase labels", "Value forecast", "Payment settings", "Static labels", "Keys"] as const;
export type Fold = typeof FOLDS[number];
/** ALL leaves these two closed. */
export const CLOSED_IN_ALL: readonly Fold[] = ["Purchase labels", "Static labels"];
/** The ordered caption and what stood there before. */
export const BEFORE: Record<string, string[]> = {
  "Link codes": ["Codes from the link"], "Any promo code": ["Accept any promotion code from the link"], "As a choice": ["As a choice (first pre-selected)"],
  "App address": ["App API base URL"], "Test user IDs": ["Test user IDs (PayPro test mode)"], "Intro price ID": ["Intro price id (Stripe)"], "Price ID": ["Provider price or product ID"],
};
const told = new WeakMap<Page, Set<string>>();
/** Says once per page what the ordered page has and this one hasn't. */
function notYet(page: Page, words: string) {
  const old = told.get(page) ?? new Set<string>();
  told.set(page, old);
  if (!old.has(words)) print(`T282 | not there yet | ${page.viewportSize()?.width} | ${words}`);
  old.add(words);
}

// ---- the seen caption, also of what stands in a closed fold
export type Kind = "box" | "switch" | "bar";
/** In the page: seenText, caption(control), controls(kind), parts(bar), isPicked(part). For the design session too. */
export const SEEN = `const flat = s => (s||'').replace(/\\s+/g,' ').trim(), css = e => getComputedStyle(e);
  const unseen = e => { for (let p=e; p && p!==document.body; p=p.parentElement) { const s=css(p);
    if (s.display==='none' || s.visibility==='hidden' || s.opacity==='0' || s.position==='absolute' && (s.clip!=='auto' || s.clipPath!=='none' || parseFloat(s.width)<=1)) return true; } return false; };
  const OUT = 'input,select,textarea,button,option,script,style,[role=alert],[role=status],.form-error,.form-help,[role=group],[role=radiogroup],[role=switch]';
  const seenText = root => { const all=[], w=document.createTreeWalker(root,4); for (let n; (n=w.nextNode());) { const p=n.parentElement, out=p.closest(OUT);
    if (n.data.trim() && !(out && out!==root && root.contains(out)) && !unseen(p)) all.push(n.data); } return flat(all.join(' ')); };
  const byIds = ids => flat((ids||'').split(/\\s+/).filter(Boolean).map(id => document.getElementById(id)).filter(Boolean).map(seenText).join(' '));
  const caption = e => { for (const l of e.labels||[]) { const t=seenText(l); if (t) return t; }
    const by=byIds(e.getAttribute('aria-labelledby')); if (by) return by;
    const legend=e.matches('fieldset') && e.querySelector('legend'); if (legend) return seenText(legend);
    const around=e.closest('label'); if (around && seenText(around)) return seenText(around);
    return flat(e.getAttribute('aria-label')) || (e.previousElementSibling ? seenText(e.previousElementSibling) : ''); };
  const parts = bar => [...bar.querySelectorAll('button,[role=radio],[role=tab],label')].filter(e => !e.matches('label') || e.querySelector('input[type=radio]'));
  const isPicked = p => ['aria-pressed','aria-checked','aria-selected','aria-current'].some(a => p.getAttribute(a)==='true') || !!p.querySelector('input[type=radio]:checked');
  const controls = kind => [...document.querySelectorAll(kind==='box' ? 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),select,textarea'
    : kind==='switch' ? 'input[type=checkbox],[role=switch]' : '[role=group],[role=radiogroup],fieldset')].filter(e => (kind!=='bar' || parts(e).length>1) && !(kind==='box' && unseen(e)));
  const mine = d => flat(d.querySelector(':scope > summary')?.textContent);
  const foldsOf = e => { const all=[]; for (let d=e.closest('details'); d; d=d.parentElement?.closest('details')) all.unshift((d.open?'':'closed ')+mine(d)); return all.join(' > '); };`;
let marks = 0;
/** Asks the page about one element `e`, with the words of SEEN; Playwright calls no function that comes as a string. */
export async function ask<T>(at: Locator, body: string): Promise<T> {
  const id = `m${++marks}`;
  await at.evaluate((e: any, me) => e.setAttribute("data-t282-me", me), id);
  return at.page().evaluate(`(() => { ${SEEN} const e=document.querySelector('[data-t282-me=${id}]'); e.removeAttribute('data-t282-me'); ${body} })()`) as Promise<T>;
}
/** One control by its SEEN caption (exactly, else how it begins); null = none. The place is found afresh with every call. */
export async function find(page: Page, kind: Kind, name: string, nth = 0): Promise<Locator | null> {
  const id = `m${++marks}`;
  const by = await page.evaluate(`(() => { ${SEEN}
    const all = controls(${q(kind)}).map(e => [e, caption(e).replace(/\\s*\\*$/,'').toLowerCase()]);
    for (const begins of [false,true]) for (const one of ${q([name, ...BEFORE[name] ?? []])}) { const it = all.filter(([,c]) => begins ? c.startsWith(one.toLowerCase()) : c===one.toLowerCase())[${nth}];
      if (it) { it[0].setAttribute('data-t282-at',${q(id)}); return one; } }
    return ''; })()`) as string;
  if (by && by !== name) notYet(page, `the caption ${name}, taken: ${by}`);
  return by ? page.locator(`[data-t282-at=${id}]`) : null;
}
/** Every control of the page: kind, seen caption, what it holds, the folds around it. */
export const outline = (page: Page) => page.evaluate(`(() => { ${SEEN}
  return ['box','switch','bar'].flatMap(k => controls(k).map(e => [k, e.tagName.toLowerCase()+(e.type?':'+e.type:''), caption(e),
    k==='bar' ? parts(e).map(p => (isPicked(p)?'*':'')+flat(p.innerText||p.textContent)).join('/') : k==='switch' ? String(e.checked ?? e.getAttribute('aria-checked')) : e.matches('select') ? e.selectedOptions[0]?.text+' of '+[...e.options].map(o=>o.text).join('/').slice(0,120) : e.value, foldsOf(e)].join(' ; '))); })()`) as Promise<string[]>;
async function must(page: Page, kind: Kind, name: string, nth: number): Promise<Locator> {
  const at = await find(page, kind, name, nth);
  if (at) return at;
  const there = await page.evaluate(`(() => { ${SEEN} return controls(${q(kind)}).map(caption); })()`);
  throw new Error(`SET-UP: no ${kind} number ${nth + 1} with the caption ${q(name)}; there are ${q(there)}`);
}

// ---- folds: a fold is found by its summary
export const summary = (page: Page, name: string) => page.locator("summary").filter({ visible: true }).filter({ hasText: new RegExp("^\\s*" + re(name) + "(?![\\w-])", "i") }).first();
/** Is the fold open? null = the page has no such fold: its parts stand loose. */
export async function foldOpen(page: Page, name: string): Promise<boolean | null> {
  const at = summary(page, name);
  if (await at.count()) return at.evaluate((e: any) => !!e.parentElement.open);
  notYet(page, `the fold ${name}: its parts stand loose`);
  return null;
}
/** Opens or closes a fold by its summary; false = there is no such fold. */
export async function setFold(page: Page, name: string, open: boolean): Promise<boolean> {
  const now = await foldOpen(page, name);
  if (now === null) return false;
  if (now !== open) await summary(page, name).click();
  if (await foldOpen(page, name) !== open) throw new Error(`SET-UP: the fold ${name} does not ${open ? "open" : "close"} by its summary`);
  return true;
}
const mores = (page: Page, open: boolean) => page.locator(`details${open ? "[open]" : ":not([open])"} > summary`).filter({ visible: true }).filter({ hasText: /^\s*More\b/ });
export async function openMores(page: Page) {
  for (let n = await mores(page, false).count(); n > 0; n--) await mores(page, false).first().click();
  if (await mores(page, false).count()) throw new Error("SET-UP: a More does not open");
}
/** Closes every More and every fold, each by its own summary. */
export async function closeAll(page: Page) {
  for (let n = await mores(page, true).count(); n > 0; n--) await mores(page, true).last().click();
  if (await mores(page, true).count()) throw new Error("SET-UP: a More does not close");
  for (const name of FOLDS) await setFold(page, name, false);
}
/** Opens whatever is closed around a control, from outside in. */
export async function reveal(at: Locator) {
  const page = at.page();
  for (let n = 0; n < 6; n++) {
    const id = `m${++marks}`;
    if (!await ask<number>(at, `const shut=[]; for (let d=e.closest('details'); d; d=d.parentElement?.closest('details')) if (!d.open && !d.querySelector(':scope > summary')?.contains(e)) shut.unshift(d);
      shut[0]?.querySelector(':scope > summary').setAttribute('data-t282-shut',${q(id)}); return shut.length;`)) return;
    await page.locator(`[data-t282-shut=${id}]`).click();
  }
  throw new Error("SET-UP: what stands around the control does not open");
}

// ---- boxes, bars, switches: found by what the eye reads, opened if they stand in something closed
export async function box(page: Page, name: string, nth = 0): Promise<Locator> { return must(page, "box", name, nth); }
/** Fills a box with fill() and leaves it; in a list it takes the entry that begins with these words. */
export async function put(page: Page, name: string, value: string, nth = 0): Promise<void> {
  const at = await box(page, name, nth);
  await reveal(at);
  if (await at.evaluate((e: any) => e.tagName === "SELECT")) await choose(at, name, value);
  else await at.fill(value);
  await at.evaluate((e: any) => e.blur());
}
async function choose(at: Locator, name: string, words: string) {
  const entries = await at.evaluate((e: any) => [...e.options].map((o: any) => o.text.replace(/\s+/g, " ").trim())) as string[], low = words.toLowerCase();
  const n = [entries.findIndex(t => t.toLowerCase() === low), entries.findIndex(t => t.toLowerCase().startsWith(low))].find(i => i >= 0);
  if (n === undefined) throw new Error(`SET-UP: the list ${name} has no ${q(words)}, only ${q(entries)}`);
  await at.selectOption({ index: n });
}
/** A part of a bar by its words. */
export const part = (bar: Locator, words: string) => bar.locator("button, [role=radio], [role=tab], label").filter({ hasText: new RegExp("^\\s*" + re(words) + "\\s*$", "i") }).first();
/** Presses a bar's part; where a list stands instead, takes its entry. */
export async function pick(page: Page, name: string, words: string, nth = 0): Promise<void> {
  const bar = await find(page, "bar", name, nth);
  if (!bar) { notYet(page, `the bar ${name}: a list stands there`); return put(page, name, words, nth); }
  await reveal(bar);
  await part(bar, words).click();
}
/** What a bar (or the list in its place) shows as picked, also in a closed fold. */
export async function picked(page: Page, name: string, nth = 0): Promise<{ how: Kind; words: string; ground: string }> {
  const bar = await find(page, "bar", name, nth), at = bar ?? await box(page, name, nth);
  const [words, ground] = await ask<[string, string]>(at, `if (e.matches('select')) return [flat(e.selectedOptions[0]?.text), css(e).backgroundColor];
    const on=parts(e).filter(isPicked); return [on.map(p => flat(p.innerText||p.textContent)).join('+'), on.map(p => css(p).backgroundColor).join('+')];`);
  return { how: bar ? "bar" : "box", words, ground };
}
const isOn = (at: Locator) => at.evaluate((e: any) => e.matches("input") ? !!e.checked : e.getAttribute("aria-checked") === "true") as Promise<boolean>;
export async function switchOn(page: Page, name: string, nth = 0): Promise<boolean> { return isOn(await must(page, "switch", name, nth)); }
/** Turns a switch by its words, else by the switch itself. */
export async function flip(page: Page, name: string, on: boolean, nth = 0): Promise<void> {
  const at = await must(page, "switch", name, nth);
  await reveal(at);
  if (await isOn(at) === on) return;
  const id = `m${++marks}`;
  const label = await ask<boolean>(at, `const l=(e.labels||[])[0] || e.closest('label'); l?.setAttribute('data-t282-words',${q(id)}); return !!l;`);
  if (label) await page.locator(`[data-t282-words=${id}]`).click(); else await at.click();
  if (await switchOn(page, name, nth) !== on) await (await must(page, "switch", name, nth)).click();
  if (await switchOn(page, name, nth) !== on) throw new Error(`SET-UP: the switch ${name} does not turn ${on ? "on" : "off"}`);
}
/** Save offer: on the ordered page it stands at the head, on today's at the end. */
export async function saveAtHead(page: Page): Promise<Locator> {
  const n = await saves(page).count();
  if (n > 1) notYet(page, `one Save offer: ${n} stand there, the upper one is taken`);
  if (!await ask<boolean>(saves(page).first(), `const name=controls('box').find(b => /^offer name/i.test(caption(b))); return !name || e.getBoundingClientRect().bottom <= name.getBoundingClientRect().top;`)) notYet(page, "Save offer at the head: it stands below Offer name");
  return saves(page).first();
}
export async function add(page: Page, what: string) { await page.locator("button:visible").filter({ hasText: new RegExp("^\\s*\\+?\\s*Add " + re(what) + "\\s*$", "i") }).first().click(); }
/** One row in Static labels: opens the fold, presses its Add, fills the new row's two boxes. */
export async function staticLabel(page: Page, name: string, value: string) {
  await setFold(page, "Static labels", true);
  const free = `(() => { ${SEEN} return controls('box').filter(e => e.matches('input,textarea') && e.checkVisibility()); })()`;
  await page.evaluate(`${free}.forEach(e => e.setAttribute('data-t282-old',''))`);
  const button = page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add static label\s*$/i });
  if (await button.count()) await button.first().click();
  else await summary(page, "Static labels").locator("xpath=..").locator("button:visible").filter({ hasText: /^\s*\+?\s*Add\b/i }).first().click();
  await settle(page);
  const seen = await page.evaluate(`(() => { ${SEEN} const fresh=${free}.filter(e => !e.hasAttribute('data-t282-old')); fresh.forEach((e,i) => e.setAttribute('data-t282-label',i));
    document.querySelectorAll('[data-t282-old]').forEach(e => e.removeAttribute('data-t282-old')); return fresh.map(caption); })()`) as string[];
  if (seen.length < 2) throw new Error(`SET-UP: Add static label gave the new boxes ${q(seen)}, two are needed`);
  print(`T282 | static label | ${page.viewportSize()?.width} | boxes ${q(seen)}`);
  for (const [n, words] of [name, value].entries()) { const at = page.locator(`[data-t282-label="${n}"]`); await at.fill(words); await at.evaluate((e: any) => e.blur()); }
  await page.evaluate("document.querySelectorAll('[data-t282-label]').forEach(e => e.removeAttribute('data-t282-label'))");
}

// ---- the page and its three states
export const offerIds = (page: Page) => page.evaluate(`fetch(${q(LIST)}).then(r => r.text()).then(t => [...new Set([...t.matchAll(/l8\\/offers\\/(lgpo_\\w+)/g)].map(m => m[1]))])`) as Promise<string[]>;
/** The new offers since the form was opened (since the world began, if `w.before` was kept). */
export const newOffers = async (w: World) => (await offerIds(w.page)).filter(id => !w.before.includes(id));
/** The whole offer as the server gives it. */
export const stored = (page: Page, id: string) => page.evaluate(`fetch(${q(API + "/" + id)}).then(r => r.json())`) as Promise<Record<string, any>>;
/** EMPTY: the form as it opens, nothing typed. */
export async function empty(w: World) {
  const { page } = w;
  await page.goto(new URL(LIST + "/new", page.url()).href);
  await saves(page).first().waitFor();
  w.before = await offerIds(page);
  await settle(page);
}
/** A fresh world whose form stands there EMPTY. */
export async function start(width: Width): Promise<World> {
  const w = await openWorld(width);
  try { await empty(w); return w; } catch (error) { await w.close(); throw error; }
}
export async function product(page: Page, nth: number, name: string, regular: string) {
  await add(page, "product");
  await put(page, "Product name", name, nth);
  await put(page, "Regular price", regular, nth);
}
/** Shop, Plan A, 24.99. */
export async function shop(w: World) { await empty(w); await put(w.page, "Offer name", "Shop"); await product(w.page, 0, "Plan A", "24.99"); }
export async function priceList(page: Page, nth: number, name: string) { await add(page, "price list"); await put(page, "List name", name, nth); }
/** LIST: Shop, Plan A, 24.99, the list Sale with its More open. */
export async function list(w: World) {
  const { page } = w;
  await shop(w);
  await priceList(page, 0, "Sale");
  await openMoreOf(page, "List name");
  await settle(page);
}
/** The More that belongs to a box: the first one that follows it. */
export async function openMoreOf(page: Page, name: string, nth = 0) {
  const at = await box(page, name, nth), id = `m${++marks}`;
  const open = await ask<boolean | null>(at, `const s=[...document.querySelectorAll('summary')].find(s => /^\\s*More\\b/.test(s.textContent) && s.checkVisibility() && e.compareDocumentPosition(s)&4);
    s?.setAttribute('data-t282-shut',${q(id)}); return s ? s.parentElement.open : null;`);
  if (open === null) notYet(page, `a More below ${name}`); else if (!open) await page.locator(`[data-t282-shut=${id}]`).click();
}
/** ALL: LIST, then every fold and More open but Purchase labels and Static labels, and Add pressed once in each open card
 * (Add product and Add price list were pressed by LIST). `more`: a second product and list for FULLEST. */
export async function all(w: World, more?: () => Promise<unknown>) {
  const { page } = w;
  await list(w);
  await more?.();
  for (const name of FOLDS) await setFold(page, name, !CLOSED_IN_ALL.includes(name));
  await openMores(page);
  const adds = await page.evaluate(`(() => { ${SEEN} return [...document.querySelectorAll('button')].filter(b => b.checkVisibility() && !b.disabled && /^\\+?\\s*Add\\b/i.test(flat(b.innerText)) && !/label|product$|price list$/i.test(flat(b.innerText)))
    .map((b,i) => { b.setAttribute('data-t282-add',i); return flat(b.innerText); }); })()`) as string[];
  for (const n of adds.keys()) { const at = page.locator(`[data-t282-add="${n}"]`); if (await at.count()) await at.click(); else print(`T282 | ALL | ${w.width} | ${adds[n]} was drawn anew before its press`); }
  print(`T282 | ALL | ${w.width} | pressed ${q(adds)}`);
  await openMores(page);
  await settle(page);
}
