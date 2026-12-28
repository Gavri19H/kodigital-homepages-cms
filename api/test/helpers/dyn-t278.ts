// T278: one product offer open in two windows. Here = the page a person types in; There = a second editor page that sends the whole stored offer.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { Locator, Page } from "playwright";
import { ANSWER, B, OTHER, STOP, WAIT, appId, clean, field, fold, openShop, plans, providerId, saveButton, showPlans, tab, toTop, until, words,
  type OfferEditor, type Shop } from "./dyn-t242-offer";
export { ANSWER, STOP, WAIT, paint, plans, saveButton, showPlans, tab, toTop, until, words } from "./dyn-t242-offer";

export const LINE = "Changed in another window. Copy your change, reload, then save again.";
export const LOST = "Save not confirmed. Try again.";
export const SAVED = "Saved.";
/** The stored offer as the server hands it out. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Whole = Record<string, any>;
export interface Asked { status: number; match: boolean; lost: boolean }
export interface Two {
  shop: Shop; page: Page; editor: OfferEditor; there: Page;
  /** Here's Saves alone, in their order. status 0 = not answered yet. */
  asked: Asked[];
  /** The browser's own questions on a reload. */
  questions: string[];
  /** Here's next Save is stored and its answer cut off. */
  loseNext(): void;
  /** The whole stored offer, without updated_at. */
  stored(): Promise<Whole>;
  /** There reads the stored offer, changes it and sends it whole, without If-Match. Throws unless `wanted` comes back. */
  store(change: (offer: Whole) => void, why: string): Promise<Whole>;
  reload(): Promise<void>;
  close(): Promise<void>;
}
export interface Place {
  key: "a" | "b" | "c" | "d"; what: string;
  type(page: Page): Promise<void>;
  /** What stands in the boxes Here typed in; null = the box is not on the page. */
  typed(page: Page): Promise<Record<string, string | null>>;
  want: Record<string, string>;
  /** Here's change on the stored offer; a new plan is looked at by `planHere` instead. */
  here(offer: Whole): void;
  planHere: boolean;
  thereWhat: string;
  there(offer: Whole): void;
  thereHolds(offer: Whole): boolean;
}

export const copy = <T>(it: T): T => JSON.parse(JSON.stringify(it)) as T;
export function plain(it: Whole): Whole {
  return JSON.parse(JSON.stringify(it, (key, value) => key === "updated_at" ? undefined : value as unknown)) as Whole;
}
/** Every step in words: into t278-steps.txt of the run's pictures (the run's log drops what a passing or failing case prints). */
export function tell(line: string) {
  const dir = process.env.HAND_PICTURES;
  if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "t278-steps.txt"), line + "\n"); } else console.log("T278 | " + line);
}
/** Soft: the case goes on, every problem is named. */
export const judged = (problems: string[], why: string) => { if (problems.length) tell(`WRONG ${why}: ${problems.join(" ; ")}`); expect.soft(problems, why).toEqual([]); };

/** Shop, Plan A 24.99 and the stored list Sale stand before Here's page opens. */
export async function openTwo(width: 390 | 1280): Promise<Two> {
  const asked: Asked[] = [], questions: string[] = [];
  let lose = false, theirs: string | null = null;
  const shop = await openShop({ priceRepair: { width, withAppId: true, async save(body, match, run) {
    if (theirs !== null && body === theirs) return run();
    const one: Asked = { status: 0, match: match !== null, lost: lose };
    lose = false;
    asked.push(one);
    const reply = await run();
    one.status = reply.status;
    return one.lost ? null : reply;
  } } });
  try {
    const there = (await shop.offerEditor("stripe")).page;
    const stored = async () => plain(JSON.parse(await shop.storedOffer("stripe")) as Whole);
    const store = async (change: (offer: Whole) => void, why: string): Promise<Whole> => {
      const got = await there.evaluate(`(async () => { const __t278url='/api/admin/leadgen/dyn/l8/offers/'+location.pathname.split('/').pop();
        const r=await fetch(__t278url,{cache:'no-store'}); return [r.status, await r.text()]; })()`) as [number, string];
      if (got[0] !== 200) throw new Error(`SET-UP ${why}: There could not read the offer: ${got[0]} ${got[1].slice(0, 300)}`);
      const offer = JSON.parse(got[1]) as Whole;
      change(offer);
      theirs = JSON.stringify(offer);
      try {
        const [status, text] = await there.evaluate(`(async () => { const __t278url='/api/admin/leadgen/dyn/l8/offers/'+location.pathname.split('/').pop();
          const r=await fetch(__t278url,{method:'PUT',headers:{'Content-Type':'application/json'},body:${JSON.stringify(theirs)}}); return [r.status, await r.text()]; })()`) as [number, string];
        tell(`There, ${why}: ${status}`);
        if (status !== 200) throw new Error(`SET-UP ${why}: There was answered ${status} ${text.slice(0, 400)}`);
      } finally { theirs = null; }
      return stored();
    };
    const first = await store(offer => {
      offer.price_lists = [{ key: "sale", name: "Sale", kind: "sale", items: [{ product: offer.products[0].key, price_cents: 1999, provider_ref: "coupon_sale" }] }];
    }, "the list Sale is stored");
    const sale = first.price_lists?.[0], planA = first.products?.[0];
    if (first.name !== "Shop" || first.products.length !== 1 || planA.name !== "Plan A" || planA.regular_cents !== 2499 || first.price_lists.length !== 1 ||
      sale.name !== "Sale" || sale.items?.[0]?.price_cents !== 1999 || sale.items[0].provider_ref !== "coupon_sale")
      throw new Error("SET-UP: the stored offer is not Shop, Plan A 24.99, Sale: " + JSON.stringify(first).slice(0, 900));
    const editor = await shop.offerEditor("stripe"), page = editor.page;
    page.on("dialog", question => { questions.push(question.type()); void question.accept().catch(() => {}); });
    await saveButton(page).waitFor();
    await showPlans(page);
    return { shop, page, editor, there, asked, questions, stored, store, loseNext() { lose = true; },
      async reload() {
        await page.reload();
        await saveButton(page).waitFor();
        await showPlans(page);
        tell(`reloaded; questions of the browser: ${questions.join(", ") || "none"}`);
      },
      close: () => shop.close() };
  } catch (error) { await shop.close(); throw error; }
}

const price = (row: Locator) => field(row, "Regular price");
export const planA = (page: Page) => plans(page).first();
export const setPriceA = async (page: Page, value: string) => { await showPlans(page); await price(planA(page)).fill(value); };
const valueOf = async (box: Locator) => await box.count() ? box.first().inputValue() : null;
/** The row of the plan with this Product name, read from the boxes. */
export async function rowNamed(page: Page, name: string): Promise<Locator | null> {
  const names = await page.locator("[data-l8-product]:visible [name=product_name]").evaluateAll(all => all.map(e => (e as unknown as { value: string }).value));
  const at = names.indexOf(name);
  return at < 0 ? null : plans(page).nth(at);
}
export async function openPrices(page: Page) {
  await tab(page, "Prices").click();
  await field(page, "Badge text").waitFor();
}
const thereRegular = { thereWhat: "Plan A's Regular price 34.99",
  there: (o: Whole) => { o.products[0].regular_cents = 3499; }, thereHolds: (o: Whole) => o.products?.[0]?.regular_cents === 3499 };
export const PLACES: Place[] = [
  { key: "a", what: "Plan A's Regular price 19.99", type: page => setPriceA(page, "19.99"),
    typed: async page => ({ "Regular price": await valueOf(price(planA(page))) }), want: { "Regular price": "19.99" },
    here: o => { o.products[0].regular_cents = 1999; }, planHere: false,
    thereWhat: "Plan A's name There", there: o => { o.products[0].name = "There"; }, thereHolds: o => o.products?.[0]?.name === "There" },
  { key: "b", what: "Offer name Here", async type(page) { await showPlans(page); await field(page, "Offer name").fill("Here"); },
    typed: async page => ({ "Offer name": await valueOf(field(page, "Offer name")) }), want: { "Offer name": "Here" },
    here: o => { o.name = "Here"; }, planHere: false, ...thereRegular },
  { key: "c", what: "a new plan Plan Here, 9.99", async type(page) {
      await showPlans(page);
      const before = await plans(page).count();
      await page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add product\s*$/i }).click();
      await plans(page).nth(before).waitFor();
      const row = plans(page).nth(before);
      await row.locator("[name=product_name]:visible").fill("Plan Here");
      await price(row).fill("9.99");
      await fold(row, true);
      // As in the proven `add`: a plan sold by Stripe has its price ID too.
      await providerId(row).fill(OTHER);
      await appId(row).fill(B);
    },
    async typed(page) {
      const row = await rowNamed(page, "Plan Here");
      return { "Product name": row && "Plan Here", "Regular price": row && await valueOf(price(row)), "App plan ID": row && await valueOf(row.locator("input[name=app_plan_id]")) };
    },
    want: { "Product name": "Plan Here", "Regular price": "9.99", "App plan ID": B }, here: () => {}, planHere: true, ...thereRegular },
  { key: "d", what: "Sale's Badge text Here", async type(page) { await openPrices(page); await field(page, "Badge text").fill("Here"); },
    typed: async page => ({ "Badge text": await valueOf(field(page, "Badge text")) }), want: { "Badge text": "Here" },
    // The box's name in the store is not on the page of the order: the one key of Sale that holds the word.
    here: o => { o.price_lists[0].BADGE = "Here"; }, planHere: false,
    thereWhat: "Sale's price for Plan A 14.99", there: o => { o.price_lists[0].items[0].price_cents = 1499; },
    thereHolds: o => o.price_lists?.[0]?.items?.[0]?.price_cents === 1499 },
];

/** Every place where two stored offers differ. */
export function differences(saw: unknown, want: unknown, at = "offer"): string[] {
  if (saw && want && typeof saw === "object" && typeof want === "object" && Array.isArray(saw) === Array.isArray(want)) {
    const s = saw as Whole, w = want as Whole;
    return [...new Set([...Object.keys(w), ...Object.keys(s)])].flatMap(key => differences(s[key], w[key], Array.isArray(want) ? `${at}[${key}]` : `${at}.${key}`));
  }
  return Object.is(saw, want) ? [] : [`${at} is ${JSON.stringify(saw)?.slice(0, 160)} instead of ${JSON.stringify(want)?.slice(0, 160)}`];
}
/** What is wrong with the whole stored offer; `there`: the change of the other window that has to be in it. */
export function storedWrong(saw: Whole, want: Whole, more: { planHere?: boolean; there?: { what: string; holds(o: Whole): boolean } } = {}): string[] {
  const out: string[] = [], s = copy(saw), w = copy(want), names = (o: Whole) => (o.products as Whole[]).map(p => p.name as string);
  if (more.there && !more.there.holds(s)) out.push(`overwritten: ${more.there.what} is no longer stored`);
  const mine = (s.products as Whole[]).filter(p => p.name === "Plan Here");
  if (more.planHere) {
    if (!mine.length) out.push("the plan Plan Here is missing");
    if (mine.length > 1) out.push(`the plan Plan Here is stored ${mine.length} times`);
    if (mine[0]) out.push(...differences({ regular: mine[0].regular_cents, app: mine[0].app_plan_id }, { regular: 999, app: B }, "Plan Here"));
    s.products = (s.products as Whole[]).filter(p => p.name !== "Plan Here");
  } else if (mine.length) out.push("the plan Plan Here is stored although it was refused");
  if (s.products.length < w.products.length) out.push(`a plan is missing: ${JSON.stringify(names(s))} instead of ${JSON.stringify(names(w))}`);
  if (w.price_lists?.[0]?.BADGE !== undefined) {
    const sale = s.price_lists?.[0] ?? {}, key = Object.keys(sale).find(k => sale[k] === w.price_lists[0].BADGE && !["name", "key", "id", "BADGE"].includes(k));
    if (!key) out.push("Sale's Badge text Here is not stored");
    else { delete sale[key]; delete w.price_lists[0][key]; }
    delete w.price_lists[0].BADGE;
  }
  return [...out, ...differences(s, w)];
}

export interface Standing { count: number; alert: boolean; place: string; dot: number; saved: boolean; lost: boolean; saving: boolean; on: boolean; says: string }
/** LINE, the dot, Save and the page's own words as they stand now. */
export async function standing(page: Page): Promise<Standing> {
  return page.evaluate(`(() => {
    const __t278said = ${JSON.stringify(LINE)};
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect();
    const all = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option'));
    const copies = all.filter(e => text(e).includes(__t278said) && drawn(e) && ![...e.children].some(c=>text(c).includes(__t278said)));
    const count = copies.reduce((n,e)=>n+text(e).split(__t278said).length-1,0);
    const save = all.find(e=>e.matches('button[data-insp-host-save]') && drawn(e));
    const tabs = all.filter(e=>e.matches('button,[role=tab],a') && /^(Plans|Prices|Payment)$/.test(text(e)) && drawn(e)).map(e=>rect(e).top);
    const line = copies[0], r = line && rect(line), n = x => Math.round(x);
    const place = !line ? 'no line' : !save ? 'no Save on the page' : !tabs.length ? 'no tabs on the page' :
      r.top>=rect(save).bottom-1 && r.bottom<=Math.min(...tabs)+1 ? 'under Save' : 'line '+n(r.top)+'-'+n(r.bottom)+', Save ends '+n(rect(save).bottom)+', tabs begin '+n(Math.min(...tabs));
    const body = text(document.body);
    return { count, alert: copies.length>0 && copies.every(e=>!!e.closest('[role=alert]')), place,
      dot: all.filter(e=>e.title==='Unsaved changes' && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>0).length,
      saved: /(^|\\s)Saved\\./.test(body), lost: body.includes(${JSON.stringify(LOST)}), saving: /Saving/.test(body), on: !!save && !save.disabled && save.getAttribute('aria-disabled')!=='true',
      says: [...new Set(all.filter(e=>e.matches('[data-insp-host-status],[role=alert],[role=status],.form-error') && drawn(e)).map(text).filter(Boolean))].join(' | ').slice(0,300) };
  })()`) as Promise<Standing>;
}
export function lineWrong(s: Standing): string[] {
  if (!s.count) return [`LINE does not stand; the page says "${s.says}"`];
  return [...(s.count > 1 ? [`LINE stands ${s.count} times`] : []), ...(s.alert ? [] : ["LINE is no alert"]), ...(s.place === "under Save" ? [] : ["LINE is not between Save and the tabs: " + s.place])];
}
export type Says = typeof LINE | typeof LOST | typeof SAVED;
export function saysWrong(s: Standing, want: Says): string[] {
  const out: string[] = [];
  if (want === LINE) { out.push(...lineWrong(s)); if (s.saved) out.push("the page says Saved. although it was refused"); if (!s.dot) out.push("the dot is gone"); }
  else if (s.count) out.push(`LINE stands ${s.count} times and should not`);
  if (want === SAVED) { if (!s.saved) out.push(`no "Saved."; the page says "${s.says}"`); if (s.dot) out.push("the dot still stands"); }
  if (want === LOST && !s.lost) out.push(`no "${LOST}"; the page says "${s.says}"`);
  else if (want !== LOST && s.lost) out.push(`"${LOST}" stands`);
  return out;
}
export const typedWrong = (saw: Record<string, string | null>, want: Record<string, string>): string[] =>
  Object.keys(want).filter(k => saw[k] !== want[k]).map(k => `what was typed is gone: ${k} is ${JSON.stringify(saw[k])} instead of "${want[k]}"`);
/** Painted frames until nothing is wrong ten frames running; returns what is wrong at the end. */
export async function settled(page: Page, look: () => Promise<string[]>, limit = STOP): Promise<string[]> {
  let good = 0, last: string[] = [];
  await until(page, async () => { last = await look(); good = last.length ? 0 : good + 1; return good; }, n => n >= 10, limit);
  return last;
}
/** Save at the top, pressed as people do; waits for Here's own answer and then for the words. Returns the requests it sent. */
export async function press(two: Two, why: string, says: Says, options: { twice?: boolean } = {}): Promise<Asked[]> {
  const { page, asked } = two, before = asked.length;
  await toTop(page);
  const on = await until(page, async () => (await standing(page)).on, Boolean, STOP);
  if (!on) {
    const s = await standing(page);
    tell(`${why}: Save is off; ${JSON.stringify(s)}`);
    judged([`Save is off, it can't be pressed; the page says "${s.says}"`], why);
    return [];
  }
  if (options.twice) await saveButton(page).first().dblclick(); else await saveButton(page).first().click();
  const answered = await until(page, async () => asked.length > before && asked.slice(before).every(a => a.status), Boolean, ANSWER);
  const problems = await settled(page, async () => { const s = await standing(page); return [...(s.saving ? ["the page still says Saving"] : []), ...saysWrong(s, says)]; });
  const sent = asked.slice(before), s = await standing(page);
  tell(`${why}: ${sent.length} request(s) ${JSON.stringify(sent.map(a => `${a.status}${a.lost ? " answer cut" : ""}, If-Match ${a.match ? "yes" : "no"}`))}; wanted "${says}"; ${JSON.stringify(s)}`);
  judged([...(answered ? [] : ["no answered request of this page"]), ...problems], why);
  return sent;
}
export const wordsOf = async (page: Page) => clean(await words(page));
