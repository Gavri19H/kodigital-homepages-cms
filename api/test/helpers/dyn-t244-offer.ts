import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { Locator, Page } from "playwright";
import { twice, type Finding } from "./cms-design";
import { openShop, type Shop } from "./dyn-t29-shop";

// T244: a price typed with a comma, on the page of a saved product offer.
export const ROW = "[data-l8-product]", EXTRA_ID = "price_t29extra";
export const WAIT = 60_000, LONG = 150_000, STOP = 5_000, ANSWER = 12_000;
export const like = (box: string) => `${box}: enter a price like 1299.00.`;
export const twoDecimals = (box: string) => `${box}: use up to two decimals.`;
export const least = (box: string) => `${box}: enter a price, 0 or more.`;
export const most = (box: string) => `${box}: enter a price up to 90071992547409.91.`;
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));

// ---- copied by script from dyn-t220-offer-limits.test.ts
export const clean = (text: string) => text.replace(/\s+/g, " ").trim();
export const visible = (at: Locator) => at.filter({ visible: true });
// The line may stand inside the label: then the box's name is its label and the line together.
export const field = (at: Locator | Page, label: string) => visible(at.getByLabel(label, { exact: true })
  .or(at.getByLabel(new RegExp("^\\s*" + label + "\\s+(" + label + ":|Enter a )")))).first();
export const tab = (page: Page, name: string) => page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
export const saveButton = (page: Page) => page.locator("button[data-insp-host-save]:visible");
export const plans = (page: Page) => page.locator(ROW + ":visible");
export const more = (row: Locator) => row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ });
export const display = (page: Page) => page.locator("summary:visible, button:visible").filter({ hasText: /^\s*Currency display\b/ }).first();
export const words = async (page: Page) => clean(await page.locator("body").innerText());
export const paint = async (page: Page) => { await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"); };
export function check(actual: unknown, expected: unknown, why: string) {
  expect.soft(actual, why + " saw " + JSON.stringify(actual)).toEqual(expected);
}
/** Look at each painted frame until the state stands; the caller judges the last look. */
export async function until<T>(page: Page, look: () => Promise<T>, good: (seen: T) => boolean, limit: number): Promise<T> {
  const end = Date.now() + limit;
  for (;;) {
    const seen = await look();
    if (good(seen) || Date.now() > end) return seen;
    const all = tab(page, "Save for all");
    if (await all.isVisible()) await all.click();
    await paint(page);
  }
}

export type Seen = {
  focus: boolean; value: string | null; under: boolean; atSave: boolean; dot: number;
  status: string; copies: { text: string; top: number; left: number; bottom: number; right: number; rowBottom: number | null }[];
};
/** What stands on the page about one box and one sentence. */
export async function look(page: Page, box: Locator, sentence: string): Promise<Seen> {
  await page.evaluate("document.querySelectorAll('[data-t220]').forEach(e=>e.removeAttribute('data-t220'))");
  // The page may open again between the two lines (run 52470162085): only a box that is gone is no box.
  if (await box.count()) await box.evaluate(el => el.setAttribute("data-t220", ""), undefined, { timeout: 2000 }).catch(async error => { if (await box.count()) throw error; });
  return page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
    const rect = e => e.getBoundingClientRect();
    const box = document.querySelector('[data-t220]'), b = box && rect(box);
    const area = box && (box.closest('[data-l8-product],tr,details') || document.body);
    const rowBottom = box ? Math.max(...[...area.querySelectorAll('input,select,button')].filter(e => drawn(e) &&
      Math.abs((rect(e).top+rect(e).bottom)/2-(b.top+b.bottom)/2) < b.height/2).map(e=>rect(e).bottom), b.bottom) : null;
    const said = ${JSON.stringify(sentence)};
    const copies = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said
      && ![...e.children].some(c=>text(c)===said));
    const under = box && copies.find(e => { const r=rect(e);
      return r.top>=b.bottom-1 && r.top-rowBottom<=16 && r.left<b.right && (innerWidth>=900 || r.right>b.left); });
    const save = [...document.querySelectorAll('button[data-insp-host-save]')].find(drawn), s = save && rect(save);
    const atSave = copies.some(e => e!==under && (e.closest('[data-insp-host-status]') ||
      s && Math.max(rect(e).top-s.bottom, s.top-rect(e).bottom)<=80));
    return {
      focus: !!box && document.activeElement===box, value: box ? box.value : null, under: !!under, atSave,
      dot: [...document.querySelectorAll('[title="Unsaved changes"]')].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>0).length,
      status: [...document.querySelectorAll('[data-insp-host-status],[role=alert]')].filter(drawn).map(text).filter(Boolean).join(' | '),
      copies: copies.map(e=>{const r=rect(e);return {text:text(e),top:r.top,left:r.left,bottom:r.bottom,right:r.right,rowBottom};}),
    };
  })()`) as Promise<Seen>;
}
export type Screen = "offer-plans" | "offer-prices-more";
export const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof rules[number];
// Folds and settings with orders of their own.
export const ELSEWHERE = /Value forecast|Payment settings|Test user/i;

/** The controls of the open tab, the offer's own first, then plan by plan. */
export async function groups(page: Page, withCaption = false): Promise<string[][]> {
  return page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const roots = [...document.querySelectorAll('[data-l8-product]')].filter(drawn);
    const out = [[], ...roots.map(()=>[])];
    for (const e of (document.querySelector('[data-builder]')||document.body).querySelectorAll('input:not([type=hidden]):not([type=radio]),textarea,select,[role=group],[role=radiogroup],[role=switch]')) {
      if (!drawn(e)) continue;
      const label = e.labels?.[0];
      const caption = label && [...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').trim();
      const key = e.name || e.getAttribute('aria-label') || caption;
      if (key) out[roots.indexOf(e.closest('[data-l8-product]'))+1].push(${withCaption} ? [key, caption].filter(Boolean).join(' ') : key);
    }
    return out;
  })()`) as Promise<string[][]>;
}
export const doubled = (open: string[][], other: string[][]) =>
  [...twice([...(open[0] ?? []), ...(other[0] ?? [])]), ...open.slice(1).flatMap(group => twice(group))];

/** Top line, common settings and the refusal's two lines, with everything scrolled to its top. */
export async function form(page: Page, screen: Screen, sentence: string): Promise<Finding[]> {
  return page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
    const rect = e => e.getBoundingClientRect();
    const all = (root,query) => [...root.querySelectorAll(query)].filter(drawn);
    // The page may scroll back to the refused box at any time: scroll and measure in one breath.
    // The body itself may be what scrolls.
    document.querySelector('button[data-insp-host-save]')?.scrollIntoView({block:'end',behavior:'instant'});
    const scrolled = () => [...document.querySelectorAll('*')].filter(e=>e.scrollTop && !e.matches('input,textarea,select'));
    for (const e of scrolled()) e.scrollTo({top:0,behavior:'instant'});
    const stood = JSON.stringify(scrolled().map(e=>e.tagName+' '+e.scrollTop));
    const page = document.querySelector('[data-builder]') || document.body;
    const problems = [], problem = (rule,says) => problems.push({rule,says});
    const save = all(document,'button[data-insp-host-save]')[0];
    const messages = all(page,'[data-insp-host-status],[role=alert],.form-error')
      .filter(e=>text(e) && !e.querySelector('[role=alert],.form-error')).map(rect);
    const above = top => messages.reduce((h,m)=>m.bottom<=top+1 ? h+m.height : h,0);
    if (!save) problem('Layout','no visible Save');
    else {
      const line = rect(save), head = save.closest('.builder-head') || page;
      const row = all(head,'a,button,h1,h2,b,strong,small,span,div,[role=status]').filter(e => !e.contains(save) &&
        Math.min(line.bottom,rect(e).bottom)-Math.max(line.top,rect(e).top)>1 && rect(e).height<=Math.max(52,line.height+16));
      const names = row.map(e=>[text(e),e.title,e.getAttribute('aria-label')].filter(Boolean).join(' '));
      const missing = [];
      if (!names.some(n=>/Back to Product offers/.test(n))) missing.push('Back');
      if (!names.some(n=>/\\bShop\\b/.test(n))) missing.push('name');
      if (!names.some(n=>/\\b(active|draft|archived)\\b/i.test(n))) missing.push('status');
      if (!/^Save$/.test(text(save))) missing.push('Save');
      if (line.top<-1) missing.push('Save on the screen (top '+line.top+', still scrolled '+stood+')');
      if (line.bottom-above(line.top)>190) missing.push('Save within 190 px of the top (bottom '+line.bottom+')');
      if (missing.length) problem('Layout',missing.join(', ')+' missing on the top line '+JSON.stringify(names));
    }
    const needed = ${JSON.stringify(screen === "offer-plans"
      ? ["Offer name", "Provider", "Mode", "Product name", "Kind", "Add-on", "Regular price", "First price", "More"]
      : ["List name", "List kind", "Badge text", "More"])};
    const range = document.createRange(), walker = document.createTreeWalker(page,NodeFilter.SHOW_TEXT), labels = [];
    for (let n; n=walker.nextNode();) {
      const t = n.data.trim();
      if (!t || n.parentElement.closest('select,option,script,style,textarea,[role=alert],.form-error,[data-insp-host-status]')) continue;
      let p = n.parentElement;
      while (p && getComputedStyle(p).display==='contents') p=p.parentElement;
      if (!p || !drawn(p)) continue;
      range.selectNodeContents(n);
      const own = range.getBoundingClientRect();
      if (!own.width) continue;
      const control = p.closest('label')?.control;
      labels.push({t,r:control && drawn(control) ? rect(control) : own});
    }
    const deep = [];
    for (const name of needed) {
      const found = labels.filter(l=>new RegExp('^'+name+'(?:\\\\s|$)','i').test(l.t));
      if (!found.some(({r})=>r.top>=-1 && r.bottom<=innerHeight+above(r.top)+1))
        deep.push(name+' '+JSON.stringify(found.map(l=>[l.r.top,l.r.bottom])));
    }
    if (deep.length) problem('Minimal','missing or outside '+innerHeight+' px, still scrolled '+stood+': '+deep.join('; '));
    const said = ${JSON.stringify(sentence)};
    const copies = all(document,'body *').filter(e=>text(e)===said && ![...e.children].some(c=>text(c)===said));
    if (copies.length<2) problem('Look','the refusal "'+said+'" stands '+copies.length+' times instead of at the box and at Save; the page says '+
      JSON.stringify(all(page,'[data-insp-host-status],[role=alert],.form-error').map(text).filter(Boolean)));
    for (const e of copies) {
      const s = getComputedStyle(e);
      if (s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.5)
        problem('Look','refusal in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      range.selectNodeContents(e);
      const lines = new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top))).size;
      if (lines>(innerWidth<900 ? 2 : 1)) problem('Phone and computer','refusal on '+lines+' lines');
    }
    return problems;
  })()`) as Promise<Finding[]>;
}
/** Scroll everything to its top and see it stay there: a page may still be scrolling to the refused box. */
export async function toTop(page: Page): Promise<string[]> {
  let still = 0, left: string[] = [];
  await page.evaluate("document.fonts.ready.then(() => true)");
  await until(page, async () => {
    left = await page.evaluate(`[...document.querySelectorAll('*')].filter(e=>e.scrollTop>0 && !e.matches('input,textarea,select'))
      .map(e=>{const at=e.tagName+' '+e.scrollTop; e.scrollTo({top:0,behavior:'instant'}); return at;})`) as string[];
    return still = left.length ? 0 : still + 1;
  }, n => n >= 5, STOP);
  return left;
}

export type Offer = { name: string; products: { name: string; regular_cents: number; first_cents?: number | null }[]; payment_settings?: unknown };
export async function showPayment(page: Page) {
  if (!await display(page).count()) await tab(page, "Payment").click();
  await display(page).waitFor();
}
export async function showPlans(page: Page) {
  if (!await plans(page).count()) await tab(page, "Plans").click();
  await plans(page).first().waitFor();
}
export async function addExtra(page: Page) {
  await page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add product\s*$/i }).click();
  const row = plans(page).last();
  await row.locator("[name=product_name]:visible").fill("Extra B");
  await field(row, "Regular price").fill("9.99");
  await row.locator("label:visible").filter({ hasText: /^\s*Add-on\s*$/ }).click();
  const id = row.locator("input[name=provider_ref]:visible");
  if (!await id.count()) await more(row).click();
  await id.fill(EXTRA_ID);
  await more(row).click();
  await id.waitFor({ state: "hidden" });
}

// ---- TEST-PIECES.md, unchanged: settle, line, gone
type At = Page | Locator;
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export const line = (at: At, words: string) => at.getByText(words, { exact: true }).filter({ visible: true });
export async function gone(it: Locator, ms = 1000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count();) await nap(50); const left = await it.count();
  await nap(500); await settle(it.page()); const back = await it.count();
  return left ? `after ${ms} ms the line still stands ${left} times` : back ? "the line came back" : ""; }

// ---- own: the shop, the price lists, one trial of one amount
export type Width = 390 | 1280;
type Hold = (run: () => Promise<Response>) => Promise<Response | null>;
export interface World {
  page: Page; width: Width;
  /** Writes of the offer, counted on the network as the browser sends them. */
  sent: string[];
  /** Any other write, only told. */
  others: string[];
  /** What the next Save's answer waits for. */
  hold(way: Hold): void;
  stored(): Promise<Offer>;
  reload(): Promise<void>;
  close(): Promise<string[]>;
}
export async function openWorld(width: Width): Promise<World> {
  let next: Hold | undefined;
  const shop: Shop = await openShop({ priceRepair: { width, withAppId: false, async save(_body, _match, run) {
    const once = next;
    next = undefined;
    return once ? once(run) : run();
  } } });
  try {
    const stored = async (): Promise<Offer> => JSON.parse(await shop.storedOffer("stripe"));
    const first = await stored();
    check([first.name, first.products.map(p => [p.name, p.regular_cents, p.first_cents ?? null])], ["Shop", [["Plan A", 2499, null]]], "starting offer");
    const editor = await shop.offerEditor("stripe"), page = editor.page, sent: string[] = [], others: string[] = [];
    page.on("dialog", dialog => void dialog.accept());
    page.on("request", request => {
      if (request.method() === "GET") return;
      const path = new URL(request.url()).pathname;
      (/\/dyn\/l8\/offers(\/|$)/.test(path) ? sent : others).push(request.method() + " " + path);
    });
    await saveButton(page).waitFor();
    return { page, width, sent, others, stored, hold(way) { next = way; },
      async reload() { await editor.reload(); await settle(page); },
      async close() { const unknown = [...shop.unknown]; await shop.close(); return unknown; } };
  } catch (error) { await shop.close(); throw error; }
}

const SALE = "Sale";
const addList = (page: Page) => page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add price list\s*$/ }).first();
const list = (page: Page) => page.locator("[data-l8-pricelist]:visible");
export const listPrice = (page: Page, plan = 0) => list(page).locator("input[name=price]:visible").nth(plan);
const coupon = (page: Page, plan = 0) => list(page).locator("input[name=item_ref]:visible").nth(plan);
/** The tab Prices; a list that is there with its More open. */
export async function showPrices(page: Page) {
  if (!await addList(page).count()) await tab(page, "Prices").click();
  await addList(page).waitFor();
  if (!await list(page).count()) return;
  if (!await listPrice(page).count()) await more(list(page)).click();
  await listPrice(page).waitFor();
}
export async function newList(page: Page, ids = ["SALE1"]) {
  await showPrices(page);
  await addList(page).click();
  await list(page).waitFor();
  await field(list(page), "List name").fill(SALE);
  await showPrices(page);
  for (const [i, id] of ids.entries()) await coupon(page, i).fill(id);
}
/** What the stored list Sale asks for a plan. */
function listCents(offer: Offer, plan: number): number | null {
  const all = offer as unknown as { products: { key: string }[]; price_lists: { name: string; items: { product: string; price_cents?: number | null }[] }[] };
  return all.price_lists.find(one => one.name === SALE)?.items.find(item => item.product === all.products[plan]?.key)?.price_cents ?? null;
}

export interface Target { name: string; plan: number; box(page: Page): Locator; show(page: Page): Promise<void>; prepare(page: Page): Promise<void>; cents(offer: Offer): number | null }
const inPlans = (name: string, key: "regular_cents" | "first_cents", plan = 0): Target => ({ name, plan, box: page => field(plans(page).nth(plan), name),
  show: showPlans, prepare: showPlans, cents: offer => offer.products[plan]?.[key] ?? null });
export const inSale = (plan = 0): Target => ({ name: "Price", plan, box: page => listPrice(page, plan), show: showPrices, prepare: page => newList(page),
  cents: offer => listCents(offer, plan) });
export const regular = (plan = 0) => inPlans("Regular price", "regular_cents", plan), firstPrice = (plan = 0) => inPlans("First price", "first_cents", plan);

/** Real keys, one by one, over what stands in the box. */
export async function typeIn(page: Page, box: Locator, amount: string) {
  await box.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(amount);
}
/** Real copy in a page of its own, real paste over what stands in the box. */
export async function pasteIn(page: Page, box: Locator, amount: string) {
  const desk = await page.context().newPage();
  try {
    await desk.setContent("<textarea id=from></textarea><textarea id=to></textarea>");
    await desk.locator("#from").fill(amount);
    await desk.locator("#from").focus();
    await desk.keyboard.press("ControlOrMeta+A");
    await desk.keyboard.press("ControlOrMeta+C");
    await desk.locator("#to").focus();
    await desk.keyboard.press("ControlOrMeta+V");
    const copied = await desk.locator("#to").inputValue();
    if (copied !== amount) throw new Error(`SET-UP: the clipboard holds ${JSON.stringify(copied)} instead of ${JSON.stringify(amount)}`);
  } finally { await desk.close(); }
  await page.bringToFront();
  await box.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+V");
}

export type Want = { shown: string; cents: number } | { said: string };
export interface Trial {
  typed: string; want: Want;
  /** After the box was left, before Save (a wanted refusal: not left, what stands after Save). */
  shown: string | null;
  requests: number; before: number | null; stored: number | null;
  /** The box after a reload; undefined: not reloaded. */
  reloaded?: string | null;
  seen: Seen; savedLine: boolean; saveOff: boolean; stillThere: string[];
}
export interface TrialOptions { paste?: boolean; press?: () => Promise<unknown>; stay?: boolean; gone?: string[]; reload?: boolean; during?: () => Promise<unknown> }
const SAVED = /(^|\s)Saved\./;
export async function trial(w: World, target: Target, typed: string, want: Want, o: TrialOptions = {}): Promise<Trial> {
  const { page } = w, box = () => target.box(page), refused = "said" in want, sentence = refused ? want.said : "(no refusal)";
  await target.show(page);
  const before = target.cents(await w.stored());
  await (o.paste ? pasteIn : typeIn)(page, box(), typed);
  let shown: string | null = null;
  if (!refused && !o.stay) {
    await page.keyboard.press("Tab");
    shown = await until(page, () => box().inputValue(), value => value === want.shown, 1_500);
  }
  const count = w.sent.length;
  let saveOff = false;
  if (o.press) await o.press();
  else if (await until(page, () => saveButton(page).isEnabled(), Boolean, 1_500)) await saveButton(page).click();
  else saveOff = true;
  const now = async () => ({ seen: await look(page, box(), sentence), saved: SAVED.test(await words(page)), out: w.sent.length - count });
  if (!saveOff) {
    await until(page, now, ({ seen, saved, out }) => refused
      ? seen.focus && seen.under && seen.atSave && seen.dot === 1 || saved && out > 0
      : saved && out > 0 && seen.dot === 0 || seen.dot === 1 && seen.status.includes(target.name + ":"), refused ? STOP : ANSWER);
    await o.during?.();
    await until(page, () => words(page), text => !/Saving/.test(text), STOP);
  }
  // Quiet: half a second in which nothing more goes out; what stands then is judged, not the first glance.
  for (let was = -1; was !== w.sent.length;) { was = w.sent.length; await nap(600); }
  // A right Save may draw the page anew and close the fold; a refusal has to show its box by itself.
  if (!refused && !await box().count()) await target.show(page);
  await settle(page);
  const end = await now(), stillThere: string[] = [];
  for (const words of o.gone ?? []) if (await gone(line(page, words))) stillThere.push(words);
  const stored = target.cents(await w.stored()), requests = w.sent.length - count;
  const result: Trial = { typed, want, shown: shown ?? end.seen.value, requests, before, stored, seen: end.seen, savedLine: end.saved, saveOff, stillThere };
  if (o.reload) {
    await w.reload();
    await target.show(page);
    result.reloaded = await box().count() ? await box().inputValue() : null;
  }
  return result;
}
/** Everything that is wrong with one trial, in words; [] = right. */
export function faults(name: string, t: Trial): string[] {
  const bad: string[] = [], say = (ok: boolean, words: string) => { if (!ok) bad.push(words); };
  const quote = (value: unknown) => JSON.stringify(value);
  say(!t.saveOff, "Save was off and could not be pressed");
  if ("said" in t.want) {
    say(t.requests === 0, `${t.requests} requests instead of none`);
    say(t.seen.value === t.typed, `the box holds ${quote(t.seen.value)} instead of ${quote(t.typed)}`);
    say(t.seen.focus, "the box has no focus");
    say(t.seen.under, `no line under the box: ${quote(t.want.said)}`);
    say(t.seen.atSave, `no line at Save: ${quote(t.want.said)}`);
    say(t.seen.dot === 1, `${t.seen.dot} dots instead of one`);
    say(t.stored === t.before, `stored ${t.stored}, before ${t.before}`);
  } else {
    say(t.shown === t.want.shown, `the box shows ${quote(t.shown)} instead of ${quote(t.want.shown)}`);
    say(t.seen.value === t.want.shown, `after Save the box holds ${quote(t.seen.value)} instead of ${quote(t.want.shown)}`);
    say(t.requests === 1, `${t.requests} requests instead of one`);
    say(t.savedLine, "no Saved.");
    say(t.seen.dot === 0, `${t.seen.dot} dots instead of none`);
    say(!t.seen.status.includes(name + ":"), `a refusal stands: ${quote(t.seen.status)}`);
    say(!t.stillThere.length, `lines still there: ${quote(t.stillThere)}`);
    say(t.stored === t.want.cents, `stored ${t.stored} cents instead of ${t.want.cents}`);
    if (t.reloaded !== undefined) say(t.reloaded === t.want.shown, `after a reload the box shows ${quote(t.reloaded)} instead of ${quote(t.want.shown)}`);
  }
  return bad;
}
/** Prints one line past the muted console.log, and keeps it in LINES.md beside the pictures. */
export function print(line: string) {
  process.stdout.write(line + "\n");
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "LINES.md"), line + "\n"); }
}
/** Prints the amount's own line and gives its finding, "" = right. */
export function report(w: World, row: string, name: string, t: Trial): string {
  const bad = faults(name, t), said = "said" in t.want ? t.want.said : "";
  const at = (stands: boolean) => said ? stands ? said : "MISSING" : "-";
  print(["T244", row, w.width, name, JSON.stringify(t.typed), "shown " + JSON.stringify(t.shown), "requests " + t.requests,
    "stored " + t.stored + (t.reloaded === undefined ? "" : " reload " + JSON.stringify(t.reloaded)), "under: " + at(t.seen.under), "at Save: " + at(t.seen.atSave),
    "focus " + t.seen.focus, "dot " + t.seen.dot, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | "));
  return bad.length ? `${name}, typed ${JSON.stringify(t.typed)}: ${bad.join("; ")}. In the box ${JSON.stringify(t.shown)}, sent ${t.requests}, stored ${t.stored} (before ${t.before}), the page said ${JSON.stringify(t.seen.status)}${w.others.length ? ", other writes " + w.others.join(", ") : ""}` : "";
}
export function judgeAll(findings: string[]) {
  const wrong = findings.filter(Boolean);
  expect(wrong.length, "\n" + wrong.join("\n") + "\n").toBe(0);
}

/** Hides one thing in the loaded page, looks again, puts it back. */
export async function without(page: Page, what: "under" | "atSave" | "dot", box: Locator, sentence: string): Promise<Seen> {
  await look(page, box, sentence); // marks the box
  const hid = await page.evaluate(`(() => {
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), said = ${JSON.stringify(sentence)};
    const box = document.querySelector('[data-t220]').getBoundingClientRect(), away = e => Math.abs(e.getBoundingClientRect().top-box.bottom);
    const copies = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && e.checkVisibility() && text(e)===said && ![...e.children].some(c=>text(c)===said))
      .sort((a,b)=>(a.closest('[data-insp-host-status]')?1:0)-(b.closest('[data-insp-host-status]')?1:0) || away(a)-away(b));
    const hide = ${JSON.stringify(what)}==='dot' ? [...document.querySelectorAll('[title="Unsaved changes"]')] : ${JSON.stringify(what)}==='under' ? copies.slice(0,1) : copies.slice(1);
    window.__t244 = hide.map(e=>[e,e.getAttribute('style')]);
    for (const e of hide) e.style.setProperty('display','none','important');
    return hide.length; })()`);
  if (!hid) throw new Error(`nothing to hide for "${what}"`);
  try { return await look(page, box, sentence); }
  finally { await page.evaluate("for (const [e,s] of window.__t244) s===null ? e.removeAttribute('style') : e.setAttribute('style',s)"); }
}

/** noteBreak writes the file anew for each process: what stood there before is kept. */
export async function keepBreaks<T>(run: () => Promise<T>): Promise<T> {
  const file = process.env.DESIGN_PICS && join(process.env.DESIGN_PICS, "BROKEN.md");
  const lines = () => file && existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  const old = lines();
  try { return await run(); }
  finally { const all = [...new Set([...old, ...lines()])]; if (file && all.length) writeFileSync(file, all.join("\n") + "\n"); }
}
