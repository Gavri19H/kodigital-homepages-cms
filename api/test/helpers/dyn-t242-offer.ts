// T242: the finders and the design reader of dyn-t220-offer-limits and dyn-t148-price, copied by script.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./cms-design";
import { openShop, type OfferEditor, type Shop } from "./dyn-t29-shop";
export { breakIt, judge, noteBreak, picture, twice, openShop, type Finding, type Region, type OfferEditor, type Shop };

export const DECIMALS = "Decimals: enter a whole number from 0 to 4.";
export const REGULAR = "Regular price: use up to two decimals.";
export const EMPTY = "Enter a regular price.";
export const FIRST = "First price: use up to two decimals.";
export const LOST = "Save not confirmed. Try again.";
// Name, price and a new plan changed together: the page before T220 sends them in one request.
// Measured there, and measured again by "row 2 as today" below.
export const TODAY = 1;
export const TOO_LARGE = /^Regular price: enter a price up to \d(?:[\d,. ]*\d)?\.$/;
// Requests from the first Save until a held answer has settled, with two more presses meanwhile.
export const BETWEEN = 1;
export const ROW = "[data-l8-product]", EXTRA_ID = "price_t29extra";
export const WAIT = 60_000, STOP = 5_000, ANSWER = 12_000;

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
export const addRate = (page: Page) => page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add rate\s*$/ }).first();
export const decimals = (page: Page) => field(page, "Decimals");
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

/** The first drawn sentence of its own that fits the pattern. */
export async function sentenceLike(page: Page, like: RegExp): Promise<string> {
  return page.evaluate(`(() => {
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), like = new RegExp(${JSON.stringify(like.source)});
    const e = [...document.querySelectorAll('body *')].find(e => !e.matches('script,style,option') &&
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && like.test(text(e)) && ![...e.children].some(c=>like.test(text(c))));
    return e ? text(e) : '';
  })()`) as Promise<string>;
}
export type Gap = { from: string; to: string; px: number };
/** In the open fold: from the lowest box, bar or button above a setting to the painted text of its label. */
export async function gaps(page: Page): Promise<{ gaps: Gap[]; settings: string[] }> {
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

export type Screen = "offer-plans" | "offer-payment-rates";
export const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
export type Rule = typeof rules[number];
// Folds and settings with orders of their own.
export const ELSEWHERE = /Value forecast|Payment settings|Test user/i;

/** The controls of the open tab, the offer's own first, then plan by plan. */
export async function groups(page: Page): Promise<string[][]> {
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
export const doubled = (open: string[][], other: string[][]) =>
  [...twice([...(open[0] ?? []), ...(other[0] ?? [])]), ...open.slice(1).flatMap(group => twice(group))];

/** Top line, common settings and the refusal's two lines, with everything scrolled to its top. */
export async function form(page: Page, screen: Screen, sentence: string, draft?: string): Promise<Finding[]> {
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
      const draft = ${JSON.stringify(draft ?? null)};
      if (draft ? !row.some(e=>text(e)===draft || e.title===draft) : !names.some(n=>/\\bShop\\b/.test(n))) missing.push('name');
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
export type Answer = (run: () => Promise<Response>) => Promise<Response | null>;


// ---- from dyn-t148-price
export const NEEDS = "With App account pricing, every plan needs its App plan ID.";
export const APP = "https://app-account.example.com", SECOND = "https://second.example.com";
export const A = "app_plan_a", B = "app_plan_b", ID = "price_t29plana", OTHER = "price_t29extra";
export const address = (page: Page) => visible(page.locator("input[name=app_api_base]").or(page.getByLabel(/app (api|address|url)/i)));
export const providerId = (row: Locator) => row.locator("input[name=provider_ref]:visible");
export const appId = (row: Locator) => row.locator("input[name=app_plan_id]:visible");
export async function fold(row: Locator, open: boolean) {
  if ((await appId(row).count() > 0) !== open) await more(row).click();
  await appId(row).waitFor({ state: open ? "visible" : "hidden" });
}
export async function showPayment(page: Page) {
  if (!await address(page).count()) await tab(page,"Payment").click();
  await address(page).waitFor();
}
export async function showPlans(page: Page) {
  if (!await plans(page).count()) await tab(page,"Plans").click();
  await plans(page).first().waitFor();
}
export async function choice(at: Page | Locator, name: string, value: string, why: string) {
  const group = at.getByRole("group",{name,exact:true});
  const chosen = group.locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible,.selected:visible");
  const list = visible(at.getByRole("combobox",{name,exact:true}));
  const found = await list.count()
    ? await list.evaluateAll(els => els.map(e => (e as unknown as {selectedOptions:{text:string}[]}).selectedOptions[0]?.text ?? ""))
    : await chosen.allInnerTexts();
  check(found.map(clean), [value], why + " " + name);
}
export async function unsaved(page: Page, expected: boolean, why: string) {
  const dots = await page.evaluate(`[...document.querySelectorAll('[title="Unsaved changes"]')]
    .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0)
    .map(e=>[getComputedStyle(e).backgroundColor,e.getBoundingClientRect().width,e.getBoundingClientRect().height])`) as [string,number,number][];
  check(dots.length, expected ? 1 : 0, why + " unsaved marks " + JSON.stringify(dots));
  if (expected) check(dots.some(([ink,width,height])=>{
    const [r=0,g=0,b=0] = (ink.match(/\d+/g) ?? []).map(Number);
    return r>g && g>b && width<=8 && height>0 && height<=8;
  }), true, why + " unsaved dot " + JSON.stringify(dots));
}
export async function add(editor: OfferEditor, name = "Extra B", addon = true) {
  const page = editor.page;
  await showPlans(page);
  await page.locator("button:visible").filter({hasText:/^\s*\+?\s*Add product\s*$/i}).click();
  const row = plans(page).last();
  await row.locator("[name=product_name]:visible").fill(name);
  await field(row,"Regular price").fill("9.99");
  if (addon) await row.locator("label:visible").filter({hasText:/^\s*Add-on\s*$/}).click();
  await fold(row,true);
  await providerId(row).fill(OTHER);
  await fold(row,false);
}

