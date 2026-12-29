import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { openShop, type Shop } from "./helpers/dyn-t29-shop";

// T220: a value outside its box's limits stops the Save at that box, on the page of a saved product offer.
const DECIMALS = "Decimals: enter a whole number from 0 to 4.";
const REGULAR = "Regular price: use up to two decimals.";
const EMPTY = "Enter a regular price.";
const FIRST = "First price: use up to two decimals.";
const LOST = "Save not confirmed. Try again.";
// Name, price and a new plan changed together: the page before T220 sends them in one request.
// Measured there, and measured again by "row 2 as today" below.
const TODAY = 1;
const TOO_LARGE = /^Regular price: enter a price up to \d(?:[\d,. ]*\d)?\.$/;
// Requests from the first Save until a held answer has settled, with two more presses meanwhile.
const BETWEEN = 1;
const ROW = "[data-l8-product]", EXTRA_ID = "price_t29extra";
const WAIT = 60_000, STOP = 5_000, ANSWER = 12_000;

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const visible = (at: Locator) => at.filter({ visible: true });
// The line may stand inside the label: then the box's name is its label and the line together.
const field = (at: Locator | Page, label: string) => visible(at.getByLabel(label, { exact: true })
  .or(at.getByLabel(new RegExp("^\\s*" + label + "\\s+(" + label + ":|Enter a )")))).first();
const tab = (page: Page, name: string) => page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
const saveButton = (page: Page) => page.locator("button[data-insp-host-save]:visible");
const plans = (page: Page) => page.locator(ROW + ":visible");
const more = (row: Locator) => row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ });
const display = (page: Page) => page.locator("summary:visible, button:visible").filter({ hasText: /^\s*Currency display\b/ }).first();
const addRate = (page: Page) => page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add rate\s*$/ }).first();
const decimals = (page: Page) => field(page, "Decimals");
const words = async (page: Page) => clean(await page.locator("body").innerText());
const paint = async (page: Page) => { await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"); };
function check(actual: unknown, expected: unknown, why: string) {
  expect.soft(actual, why + " saw " + JSON.stringify(actual)).toEqual(expected);
}
/** Look at each painted frame until the state stands; the caller judges the last look. */
async function until<T>(page: Page, look: () => Promise<T>, good: (seen: T) => boolean, limit: number): Promise<T> {
  const end = Date.now() + limit;
  for (;;) {
    const seen = await look();
    if (good(seen) || Date.now() > end) return seen;
    const all = tab(page, "Save for all");
    if (await all.isVisible()) await all.click();
    await paint(page);
  }
}

type Seen = {
  focus: boolean; value: string | null; under: boolean; atSave: boolean; dot: number;
  status: string; copies: { text: string; top: number; left: number; bottom: number; right: number; rowBottom: number | null }[];
};
/** What stands on the page about one box and one sentence. */
async function look(page: Page, box: Locator, sentence: string): Promise<Seen> {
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

/** The first drawn sentence of its own that fits the pattern. */
async function sentenceLike(page: Page, like: RegExp): Promise<string> {
  return page.evaluate(`(() => {
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), like = new RegExp(${JSON.stringify(like.source)});
    const e = [...document.querySelectorAll('body *')].find(e => !e.matches('script,style,option') &&
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && like.test(text(e)) && ![...e.children].some(c=>like.test(text(c))));
    return e ? text(e) : '';
  })()`) as Promise<string>;
}
type Gap = { from: string; to: string; px: number };
/** In the open fold: from the lowest box, bar or button above a setting to the painted text of its label. */
async function gaps(page: Page): Promise<{ gaps: Gap[]; settings: string[] }> {
  await display(page).evaluate(el => el.setAttribute("data-t220-fold", ""));
  return page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
    const rect = e => { const r=e.getBoundingClientRect(); return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}; };
    const head = document.querySelector('[data-t220-fold]'), headBottom = rect(head).bottom;
    let fold = head.closest('details') || head.parentElement;
    const inputs = root => [...root.querySelectorAll('input,select,textarea,button')].filter(e => e!==head && !head.contains(e));
    while (!inputs(fold).length && fold.parentElement) fold = fold.parentElement;
    // A choice is one bar: the smallest element round all its options, without its label.
    const items = new Map();
    for (const e of inputs(fold)) {
      let at = e;
      if (e.matches('[type=radio]')) {
        const same = [...fold.querySelectorAll('input[type=radio]')].filter(r=>r.name===e.name);
        while (!same.every(r=>at.contains(r))) at = at.parentElement;
      } else if (e.matches('[type=checkbox]')) at = e.closest('label') || e;
      if (!drawn(at)) continue;
      items.set(at, {name: text(at).slice(0,40) || e.getAttribute('aria-label') || e.name || e.tagName, r: rect(at)});
    }
    const all = [...items.values()], range = document.createRange(), painted = [];
    const walker = document.createTreeWalker(fold,NodeFilter.SHOW_TEXT);
    for (let n; n=walker.nextNode();) {
      const p = n.parentElement;
      if (!n.data.trim() || head.contains(p) || p.closest('select,option,script,style,textarea') || !p.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      if ([...items.keys()].some(k=>k.contains(p))) continue;
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width>1 && r.height>1) painted.push({t:n.data.trim().replace(/\\s+/g,' '), r:{top:r.top,bottom:r.bottom,left:r.left,right:r.right}});
    }
    const across = (a,b) => a.left<b.right-1 && a.right>b.left+1;
    const found = [], settings = [];
    for (const item of all) {
      // Its label is the nearest text right above it.
      const label = painted.filter(l => across(l.r,item.r) && l.r.bottom<=item.r.top+3 && item.r.top-l.r.bottom<=24).sort((a,b)=>b.r.bottom-a.r.bottom)[0];
      const top = label ? label.r.top : item.r.top, name = label ? label.t : item.name;
      settings.push(name+' '+Math.round(top)+'-'+Math.round(item.r.bottom));
      const over = all.filter(o => o!==item && o.r.bottom<=top+1 && across(o.r,item.r)).sort((a,b)=>b.r.bottom-a.r.bottom)[0];
      if (over) found.push({from:over.name, to:name, px:Math.round((top-over.r.bottom)*10)/10});
    }
    head.removeAttribute('data-t220-fold');
    return {gaps: found.sort((a,b)=>b.px-a.px), settings: ['head '+Math.round(headBottom), ...settings]};
  })()`) as Promise<{ gaps: Gap[]; settings: string[] }>;
}

type Screen = "offer-plans" | "offer-payment-rates";
const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = typeof rules[number];
// Folds and settings with orders of their own.
const ELSEWHERE = /Value forecast|Payment settings|Test user/i;

/** The controls of the open tab, the offer's own first, then plan by plan. */
async function groups(page: Page): Promise<string[][]> {
  return page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const roots = [...document.querySelectorAll('[data-l8-product]')].filter(drawn);
    const out = [[], ...roots.map(()=>[])];
    for (const e of (document.querySelector('[data-builder]')||document.body).querySelectorAll('input:not([type=hidden]):not([type=radio]),textarea,select,[role=group],[role=radiogroup],[role=switch]')) {
      if (!drawn(e)) continue;
      const label = e.labels?.[0];
      const caption = label && [...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').trim();
      const key = e.name || e.getAttribute('aria-label') || caption;
      if (key) out[roots.indexOf(e.closest('[data-l8-product]'))+1].push(key);
    }
    return out;
  })()`) as Promise<string[][]>;
}
const doubled = (open: string[][], other: string[][]) =>
  [...twice([...(open[0] ?? []), ...(other[0] ?? [])]), ...open.slice(1).flatMap(group => twice(group))];

/** Top line, common settings and the refusal's two lines, with everything scrolled to its top. */
async function form(page: Page, screen: Screen, sentence: string): Promise<Finding[]> {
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
      : ["Plan source", "Buyer identity", "App (API|address|URL)", "Wallets", "Currency display"])};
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
async function toTop(page: Page): Promise<string[]> {
  let still = 0, left: string[] = [];
  await page.evaluate("document.fonts.ready.then(() => true)");
  await until(page, async () => {
    left = await page.evaluate(`[...document.querySelectorAll('*')].filter(e=>e.scrollTop>0 && !e.matches('input,textarea,select'))
      .map(e=>{const at=e.tagName+' '+e.scrollTop; e.scrollTo({top:0,behavior:'instant'}); return at;})`) as string[];
    return still = left.length ? 0 : still + 1;
  }, n => n >= 5, STOP);
  return left;
}

type Offer = { name: string; products: { name: string; regular_cents: number; first_cents?: number | null }[]; payment_settings?: unknown };
type Answer = (run: () => Promise<Response>) => Promise<Response | null>;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, page: Page, next: Answer | undefined;
  let bodies: string[] = [], sent: string[] = [];
  const stored = async (): Promise<Offer> => JSON.parse(await shop!.storedOffer("stripe"));
  const price = () => field(plans(page).first(), "Regular price");
  const rename = (name: string) => field(page, "Offer name").fill(name);

  async function open() {
    bodies = []; sent = []; next = undefined;
    shop = await openShop({ priceRepair: { width, withAppId: false, async save(body, _match, handle) {
      bodies.push(body);
      const once = next;
      next = undefined;
      return once ? once(handle) : handle(); // null: status 200, one byte, then the line breaks off
    } } });
    const first = await stored();
    check([first.name, first.products.map(p => [p.name, p.regular_cents, p.first_cents ?? null])], ["Shop", [["Plan A", 2499, null]]], "starting offer");
    page = (await shop.offerEditor("stripe")).page;
    page.on("request", request => {
      if (request.method() !== "GET" && /\/dyn\/l8\/offers(\/|$)/.test(new URL(request.url()).pathname)) sent.push(request.method());
    });
    await saveButton(page).waitFor();
  }
  afterEach(async () => {
    if (!shop) return;
    const unknown = [...shop.unknown];
    await shop.close();
    shop = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);

  async function showPayment() {
    if (!await display(page).count()) await tab(page, "Payment").click();
    await display(page).waitFor();
  }
  async function showPlans() {
    if (!await plans(page).count()) await tab(page, "Plans").click();
    await plans(page).first().waitFor();
  }
  async function showDecimals() {
    await showPayment();
    if (!await decimals(page).count()) await display(page).click();
    await decimals(page).waitFor();
  }
  async function rate(digits: string) {
    await showPayment();
    const visitors = page.locator('label:visible:has(input[name="show_prices"][value="visitor"])');
    if (!await addRate(page).count() && !await visitors.count()) await display(page).click();
    await addRate(page).or(visitors).first().waitFor();
    if (!await addRate(page).count()) await visitors.click();
    await addRate(page).click();
    await field(page, "Country").fill("GB");
    await field(page, "Currency").fill("GBP");
    await field(page, "Rate").fill("0.8");
    await decimals(page).fill(digits);
  }
  async function addExtra() {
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

  /** STOPPED: nothing sent; box focused and as typed; its line under it and at Save; the dot. */
  async function stopped(box: Locator, typed: string, said: string | RegExp, why: string, act = () => saveButton(page).click()) {
    const before = sent.length;
    await act();
    const sentence = typeof said === "string" ? said
      : await until(page, () => sentenceLike(page, said), Boolean, STOP) || `(no words like ${said})`;
    const seen = await until(page, () => look(page, box, sentence), s => s.focus && s.under && s.atSave && s.dot === 1, STOP);
    check(sent.length - before, 0, why + ": requests until the line stands");
    const { copies, status, ...state } = seen;
    expect.soft(state, `${why}: STOPPED with "${sentence}", page said ${JSON.stringify(status)}, saw ${JSON.stringify(seen)}`)
      .toEqual({ focus: true, value: typed, under: true, atSave: true, dot: 1 });
    // Settled: Save can be pressed again and a later question to the same server is answered.
    const idle = await until(page, async () => {
      const text = await words(page);
      return !/Saving/.test(text) && (await saveButton(page).isEnabled() || /(^|\s)Saved\./.test(text));
    }, Boolean, STOP);
    check(idle, true, why + ": the Save has come to rest");
    const offer = await stored();
    check(sent.length - before, 0, why + ": requests once settled");
    return offer;
  }
  async function saved(requests: number, why: string, gone: string[], act = () => saveButton(page).click()) {
    const before = sent.length;
    await act();
    const end = await until(page, async () => ({ text: await words(page), dot: (await look(page, saveButton(page), LOST)).dot }),
      s => /(^|\s)Saved\./.test(s.text) && !/Saving/.test(s.text) && s.dot === 0, ANSWER);
    check([/(^|\s)Saved\./.test(end.text), end.dot], [true, 0], `${why}: "Saved." and no dot, page said ${JSON.stringify((await look(page, saveButton(page), LOST)).status)}`);
    check(sent.length - before, requests, why + ": requests");
    check(gone.filter(line => end.text.includes(line)), [], why + ": refusals still there");
  }
  const rates = (offer: unknown): Record<string, unknown>[] => !offer || typeof offer !== "object" ? [] :
    Object.values(offer).includes("GBP") ? [offer as Record<string, unknown>] : Object.values(offer).flatMap(rates);
  function rateStored(offer: Offer, why: string) {
    const all = rates(offer);
    check(all.map(r => [Object.values(r).flat().includes("GB"), Object.values(r).map(Number).includes(0.8),
      Object.entries(r).filter(([key]) => /decimal|digit/i.test(key)).map(([, value]) => value)]), [[true, true, [2]]],
    why + ": stored rate " + JSON.stringify(all));
  }

  it("T220.1 row 1: Decimals 1.5, -1 and 5 stop the Save at the box, 2 is saved (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    await rate("1.5");
    const box = decimals(page);
    let offer = await stopped(box, "1.5", DECIMALS, "1.5 and Enter", () => box.press("Enter"));
    check(rates(offer), [], "1.5 stored rates");
    for (const bad of ["-1", "5"]) {
      await showDecimals();
      await box.fill(bad);
      offer = await stopped(box, bad, DECIMALS, bad + " and Save");
      check(rates(offer), [], bad + " stored rates");
    }
    await showDecimals();
    await box.fill("2");
    await saved(1, "2 and Enter", [DECIMALS], () => box.press("Enter"));
    rateStored(await stored(), "2 and Enter");
  }, WAIT);

  it("T220.1 row 2: a price with three decimals or none stops the Save, Plans opens by itself (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    await rename("Spring");
    await price().fill("29.999");
    await showPayment();
    const cents = (offer: Offer) => [offer.name, offer.products.map(p => p.regular_cents)];
    check(cents(await stopped(price(), "29.999", REGULAR, "29.999 from Payment")), ["Shop", [2499]], "29.999 stored");
    check(await plans(page).count(), 1, "29.999: Plans opened by itself, plans seen");
    await showPlans();
    await price().fill("");
    check(cents(await stopped(price(), "", EMPTY, "empty price")), ["Shop", [2499]], "empty price stored");
    await showPlans();
    await price().fill("29.99");
    await addExtra();
    const first = field(plans(page).last(), "First price");
    await first.fill("9.999");
    check(cents(await stopped(first, "9.999", FIRST, "First price 9.999")), ["Shop", [2499]], "9.999 stored");
    await showPlans();
    await first.fill("");
    await saved(TODAY, "First price empty again", [REGULAR, EMPTY, FIRST]);
    const end = await stored();
    check([end.name, end.products.map(p => [p.name, p.regular_cents, p.first_cents ?? null])],
      ["Spring", [["Plan A", 2999, null], ["Extra B", 999, null]]], "stored at the end");
  }, WAIT);

  it("T220.1 row 4: a price that is too large stops at its box (S0:OFFER-REFUSAL-WORDS)", async () => {
    await open();
    await price().fill("99999999999999.99");
    const offer = await stopped(price(), "99999999999999.99", TOO_LARGE, "99999999999999.99");
    check(offer.products.map(p => p.regular_cents), [2499], "too large: stored");
    await showPlans();
    await price().fill("29.99");
    await saved(1, "29.99 after the large price", ["Regular price: enter a price up to"]);
    check((await stored()).products.map(p => p.regular_cents), [2999], "29.99 stored");
  }, WAIT);

  it("T220.1 row 5: two wrong boxes are named one after the other (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    await addExtra();
    const first = field(plans(page).last(), "First price");
    await first.fill("9.999");
    await price().fill("");
    await stopped(price(), "", EMPTY, "both wrong, Save twice", async () => {
      // The first press scrolls the page to the box: the second one looks for the button again.
      await saveButton(page).click();
      await saveButton(page).click();
    });
    check((await words(page)).includes(FIRST), false, "both wrong: Extra B's line stands too");
    await price().fill("29.99");
    const offer = await stopped(first, "9.999", FIRST, "Extra B alone wrong");
    check((await words(page)).includes(EMPTY), false, "Extra B alone wrong: Plan A's line still stands");
    check(offer.products.map(p => [p.name, p.regular_cents]), [["Plan A", 2499]], "two wrong boxes: stored");
  }, WAIT);

  it("T220.1 row 6: App address is spoken as it is written (DESIGN.md, Words)", async () => {
    await open();
    await showPayment();
    const box = visible(page.getByLabel(/^\s*app (api|address|url)/i)).first();
    const label = visible(page.getByText(/^\s*App address/)).first();
    const [over, at] = [await label.boundingBox(), await box.boundingBox()];
    check(!!over && !!at && over.y < at.y + at.height && at.y - over.y - over.height <= 24 && over.x < at.x + at.width && over.x + over.width > at.x,
      true, `the box stands under the label App address, ${JSON.stringify([over, at])}`);
    const spoken = (await box.ariaSnapshot()).match(/^- textbox(?: "([^"]*)")?/)?.[1] ?? null;
    check(spoken, "App address", "accessible name of the box under App address");
    const before = (await stored()).payment_settings;
    await box.fill("app.example.com");
    const offer = await stopped(box, "app.example.com", /^App address: \S.*$/, "address without https");
    check(offer.payment_settings, before, "address without https: stored");
  }, WAIT);

  it("T220.1 row 7: no hole in Currency display (DESIGN.md, Look)", async () => {
    await open();
    await showPayment();
    const inside = page.locator('label:visible:has(input[name="show_prices"])');
    if (!await inside.count() && !await addRate(page).count()) await display(page).click();
    await addRate(page).or(inside.first()).first().waitFor();
    await paint(page);
    const seen = await gaps(page);
    expect.soft(seen.gaps.length, "distances found in the fold " + JSON.stringify(seen)).toBeGreaterThan(0);
    expect.soft(seen.gaps.filter(g => g.px > 16), "over 16 px in Currency display; all distances, largest first: " + JSON.stringify(seen)).toEqual([]);
  }, WAIT);

  it("T220.1 row 8: typing while the answer is out (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    let release!: () => void, arrived!: () => void;
    const held = new Promise<void>(done => { release = done; }), there = new Promise<void>(done => { arrived = done; });
    next = async run => { const answer = await run(); arrived(); await held; return answer; };
    await price().fill("29.99");
    await saveButton(page).click();
    try {
      await there;
      await price().fill("29.999");
      // The button may be off while it saves: press the place, as a hand does.
      for (let i = 0; i < 2; i++) {
        const at = (await saveButton(page).boundingBox())!;
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      }
      check(sent.length, 1, "requests while the answer is out");
    } finally { release(); }
    const rest = () => until(page, async () => ({ text: await words(page), on: await saveButton(page).isEnabled() }), s => s.on && !/Saving/.test(s.text), ANSWER);
    await rest();
    const offer = await stored(); // a later question to the same server is answered: the page has had its answer
    await paint(page);
    const end = await rest(), seen = await look(page, price(), REGULAR);
    check(offer.products.map(p => p.regular_cents), [2999], "after the held answer: stored");
    check([await price().inputValue(), seen.dot, /(^|\s)Saved\./.test(end.text)], ["29.999", 1, false],
      `after the held answer: box, dot, "Saved." (page said ${JSON.stringify(seen.status)})`);
    // How many go out between is the page's own affair; measured before repair 1: see BETWEEN.
    check(sent.length, BETWEEN, "requests until the held answer has settled");
    const kept = await stopped(price(), "29.999", REGULAR, "29.999 after the held answer");
    check(kept.products.map(p => p.regular_cents), [2999], "29.999 stopped: stored");
    await price().fill("29.98");
    await saved(1, "29.98 at the end", [REGULAR]);
    check((await stored()).products.map(p => p.regular_cents), [2998], "29.98 stored");
  }, WAIT);

  it("T220.1 row 2 as today: name, price and a new plan go in one request (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    await rename("Spring");
    await price().fill("29.99");
    await addExtra();
    await saved(TODAY, "name and plans together", []);
    const end = await stored();
    check([end.name, end.products.map(p => [p.name, p.regular_cents, p.first_cents ?? null])],
      ["Spring", [["Plan A", 2999, null], ["Extra B", 999, null]]], "name and plans stored");
  }, WAIT);

  it("T220.1 row 3: Decimals 5 after a lost answer stops the Save, then the lost request goes again and one with the rate (S0:OFFER-BOX-LIMITS)", async () => {
    await open();
    await rename("Spring");
    next = async run => { await run(); return null; };
    await saveButton(page).click();
    const lost = await until(page, async () => ({ said: (await words(page)).includes(LOST), dot: (await look(page, saveButton(page), LOST)).dot }),
      s => s.said && s.dot === 1, ANSWER);
    check(lost, { said: true, dot: 1 }, "lost answer: line and dot");
    check([sent.length, (await stored()).name], [1, "Spring"], "lost answer: requests and stored name");
    await rate("5");
    await display(page).click();
    await decimals(page).waitFor({ state: "hidden" });
    await showPlans();
    const offer = await stopped(decimals(page), "5", DECIMALS, "5 from Plans");
    check(rates(offer), [], "5 stored rates");
    check([await display(page).count(), await decimals(page).count()], [1, 1], "5: Payment and Currency display opened by themselves");
    await showDecimals();
    await decimals(page).fill("2");
    await saved(2, "2 after the lost answer", [DECIMALS, LOST]);
    check(bodies.length, 3, "requests that reached the server");
    check(bodies[1], bodies[0], "the lost request again, letter for letter");
    check([bodies[1], bodies[2]].map(body => !!body?.includes("GBP")), [false, true], "the rate goes in the last request only");
    const end = await stored();
    check(end.name, "Spring", "stored name");
    rateStored(end, "after the lost answer");
  }, WAIT);

  const screens: { screen: Screen; sentence: string; arrive(): Promise<Locator> }[] = [
    { screen: "offer-plans", sentence: REGULAR, arrive: async () => { await price().fill("29.999"); return price(); } },
    { screen: "offer-payment-rates", sentence: DECIMALS, arrive: async () => { await rate("5"); return decimals(page); } },
  ];
  const plant = (html: string, style = "") => `(() => { const el=(document.querySelector('[data-builder]')||document.body).appendChild(document.createElement('div'));
    el.id='t220-plant'; el.innerHTML='${html}'; el.style.cssText='position:fixed!important;top:7px!important;transition:none!important;display:block!important;z-index:99999!important;${style}';
    return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); })()`;
  const judged = {
    Words: ["four word label", plant("<label>Choose this price again</label>")],
    Controls: ["native slider", plant("<input type=range>")],
    Look: ["magenta text", plant("Bad ink", "color:#ff00ff!important")],
    "Phone and computer": ["box beyond the right edge", plant("Outside", "left:calc(100vw + 10px)!important")],
  } as const;
  const own = {
    Layout: ["Save hidden", "document.querySelector('button[data-insp-host-save]').style.setProperty('display','none','important')"],
    "One place": ["two boxes for one price", "root.insertAdjacentHTML('beforeend','<input name=RepeatedPrice><input name=RepeatedPrice>')"],
    Minimal: ["common settings below the window", "for (const [k,v] of [['transition','none'],['position','relative'],['top','200vh']]) root.style.setProperty(k,v,'important')"],
  } as const;

  for (const { screen, sentence, arrive } of screens) for (const rule of rules) {
    it(`Design ${rule} ${screen} ${width} (DESIGN.md, ${rule})`, async () => {
      await open();
      let other: string[][] = [];
      if (rule === "One place") {
        await (screen === "offer-plans" ? showPayment() : showPlans());
        other = await groups(page);
        await (screen === "offer-plans" ? showPlans() : showPayment());
      }
      const box = await arrive();
      await saveButton(page).click();
      // Any word at Save or at a box ends the wait; the rule Look alone says whether it is the right one.
      const seen = await until(page, () => look(page, box, sentence), s => !!s.status, STOP);
      const findings: Finding[] = [];
      if (!seen.status) findings.push({ rule, says: "no word after Save: " + JSON.stringify(seen) });
      if (rule === "Look") {
        await until(page, () => look(page, box, sentence), s => s.copies.length > 1 && s.focus, STOP);
        await picture(page, screen).catch(error => findings.push({ rule, says: String(error) }));
      }
      const scrolled = await toTop(page);
      if (scrolled.length) findings.push({ rule, says: "still scrolled: " + scrolled.join(", ") });
      const root = await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body";
      const tabs = (await page.locator(root + " [role=tab]:visible").allTextContents()).map(clean);
      const region: Region = { root, tables: true, panelSpacing: true, tabs };
      const measure = async () => rule === "One place" ? doubled(await groups(page), other) : form(page, screen, sentence);
      findings.push(...await measure());
      if (rule in judged) findings.push(...await judge(page, region));
      const mine = findings.filter(f => f.rule === rule && !ELSEWHERE.test(f.says));
      check(mine, [], `Design ${rule} ${screen} ${width}`);
      const where = `${screen} ${width} `;
      if (rule in judged) {
        const [fault, put] = judged[rule as keyof typeof judged];
        check(await breakIt(page, region, rule, where + fault, put, "document.getElementById('t220-plant').remove()"), true, `${rule} noticed ${fault}`);
      } else {
        const [fault, put] = own[rule as keyof typeof own];
        await page.evaluate(`(() => { const root=document.querySelector('${root}'); ${put}; })()`);
        await paint(page);
        const red = (await measure()).find(f => f.rule === rule && !findings.some(old => old.says === f.says));
        if (red) noteBreak(rule, where + fault, red.says);
        check(!!red, true, `${rule} noticed ${fault}`);
      }
    }, WAIT);
  }
});
