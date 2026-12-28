import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { form } from "./dyn-t242-offer";
import { look, print, saveButton, settle, showPayment, type World } from "./dyn-t244-offer";
import { N, redLines, within } from "./dyn-t275-number";
import { fresh, measure, type Place } from "./dyn-t275-design";

// T283: the tab Payment of a saved product offer. Every place is taken from getBoundingClientRect of an element, never from letters.
export const COMMON = ["Plan source", "Buyer identity", "App address", "Wallets"] as const;
export const FOLDS = ["Currency display", "Purchase labels", "Value forecast", "Apple Pay domains", "Payment settings", "Static labels"] as const;
export type Fold = typeof FOLDS[number];
export const IDS_HINT = "PayPro Test only allows listed IDs. No real charges.", QUOTE_HINT = "Adds a quote’s answers to the variable pickers.";
export const REFUSED = "Payment forecast address: enter a full address with https://.";
const TOOLS = `const rect=e=>e.getBoundingClientRect(), text=e=>(e.innerText||'').replace(/\\s+/g,' ').trim(), root=document.querySelector('[data-builder]');
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).height>1&&rect(e).width>1&&!/^inset\\((?:50|100)%\\)$/.test(getComputedStyle(e).clipPath)&&getComputedStyle(e).clip!=='rect(0px, 0px, 0px, 0px)';
  const own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').replace(/\\s+/g,' ').trim();
  const says=[...root.querySelectorAll('*')].filter(e=>!e.matches('option,script,style,select,button,input,textarea')&&drawn(e)&&own(e)).map(e=>({t:own(e),e}));
  const named=t=>(says.find(s=>s.t===t)||{}).e, titles=[...root.querySelectorAll('summary')].filter(drawn), title=t=>titles.find(e=>text(e).replace(/^[▸▾]\\s*/,'').startsWith(t));
  const boxes=[...root.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select,textarea,[role=group][aria-label]')].filter(drawn);`;
export const ask = <R>(page: Page, body: string) => page.evaluate(`(() => { ${TOOLS} ${body} })()`) as Promise<R>;

export const ids = (page: Page) => page.locator('input[name="test_user_ids"]:visible').first();
export const template = (page: Page) => page.locator('input[name="paypro_page_template"]:visible').first();
export const forecastAddress = (page: Page) => page.locator('input[name="payment_forecast_url"]:visible').first();
export const title = (page: Page, name: Fold) => page.locator("summary:visible").filter({ hasText: new RegExp("^\\s*" + name) }).first();
export const isOpen = (page: Page, name: Fold) => title(page, name).evaluate((e: any) => !!e.parentElement.open);
export async function fold(page: Page, name: Fold, open = true) {
  if (await isOpen(page, name) !== open) await title(page, name).click();
  if (!await within(async () => await isOpen(page, name) === open, 4000)) throw new Error(`the fold ${name} does not ${open ? "open" : "close"}`);
  await settle(page);
}
const bar = (page: Page, name: string) => page.getByRole("group", { name, exact: true }).filter({ visible: true });
const list = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true }).filter({ visible: true });
/** A choice, whether it stands there as a bar or as a list. */
export async function choose(page: Page, name: string, option: string) {
  if (await bar(page, name).count()) await bar(page, name).getByText(option, { exact: true }).click();
  else await list(page, name).selectOption({ label: option });
  await settle(page);
}
export async function picked(page: Page, name: string): Promise<string[]> {
  if (await bar(page, name).count()) return bar(page, name).locator("[aria-pressed=true],[aria-checked=true]").allInnerTexts();
  return list(page, name).evaluateAll((all: any[]) => all.map(e => e.selectedOptions[0]?.text ?? ""));
}
export const dots = async (page: Page) => (await look(page, ids(page), "Unsaved?")).dot;
/** Every value kept under this name anywhere in the stored offer. */
export function kept(from: unknown, key: string): unknown[] {
  if (!from || typeof from !== "object") return [];
  return Object.entries(from).flatMap(([k, v]) => k === key ? [v] : kept(v, key));
}

/** What stands on the tab, from top to bottom. */
export interface Tab { order: string[]; folds: string[]; open: string[]; ids: boolean; hint: string[] }
export const tabNow = (page: Page) => ask<Tab>(page, `const wanted=${N([...COMMON, ...FOLDS])};
  return { order: wanted.map(t=>({t,e:title(t)||named(t)})).filter(x=>x.e).sort((a,b)=>rect(a.e).top-rect(b.e).top).map(x=>x.t),
    folds: titles.map(text), open: titles.filter(e=>e.parentElement.open).map(text), ids: boxes.some(e=>e.name==='test_user_ids')||!!named('Test user IDs'),
    hint: says.map(s=>s.t).filter(t=>/PayPro Test|listed IDs|real charge/i.test(t)) };`);

/** Row 2: words, kinds and gaps, box to box. The words of a bar are no names. The select a bar keeps behind it is 14 px high, a list is 30. */
export interface Settings { names: string[]; first: [string, number] | null; bar: { words: string[]; rows: number } | null; list: string[] | null; under: number | null; hints: string[]; quote: [string, number][] }
export const settingsNow = (page: Page) => ask<Settings>(page, `const head=title('Payment settings'), f=head.parentElement, r1=n=>Math.round(n*10)/10;
  const inside=says.filter(s=>f.contains(s.e)&&!head.contains(s.e)&&!s.e.closest('[role=group]')).sort((a,b)=>rect(a.e).top-rect(b.e).top), top=inside[0];
  const t=says.find(s=>head.contains(s.e)&&/Payment settings/.test(s.t)), g=boxes.find(e=>e.matches('[role=group]')&&e.getAttribute('aria-label')==='PayPro delivery'), l=boxes.find(e=>e.name==='paypro_delivery'&&e.matches('select')&&rect(e).height>=20);
  const b=g&&[...g.querySelectorAll('button,label')].filter(drawn), box=boxes.find(e=>e.name==='test_user_ids'), q=boxes.find(e=>e.name==='variable_quote'), hint=named(${N(IDS_HINT)});
  return { names: inside.map(s=>s.t), first: top&&t ? [top.t, r1(rect(top.e).top-rect(t.e).bottom)] : null, bar: b ? {words:b.map(text),rows:new Set(b.map(e=>Math.round(rect(e).top))).size} : null,
    list: l ? [...l.options].map(o=>o.text.trim()) : null, under: box&&hint ? r1(rect(hint).top-rect(box).bottom) : null, hints: says.map(s=>s.t).filter(t=>/PayPro Test|listed IDs|real charge/i.test(t)),
    quote: q ? inside.filter(s=>rect(s.e).top>=rect(q).bottom-1&&rect(s.e).top<=rect(q).bottom+16).map(s=>[s.t,r1(rect(s.e).top-rect(q).bottom)]) : [] };`);
export const foldNames = (page: Page, name: Fold) => ask<string[]>(page, `const head=title(${N(name)}), f=head.parentElement; return says.filter(s=>f.contains(s.e)&&!head.contains(s.e)).sort((a,b)=>rect(a.e).top-rect(b.e).top).map(s=>s.t);`);

/** Row 4's state: forecast On, its address refused; says how many requests left. */
export async function refuse(w: World, close: boolean): Promise<number> {
  const { page } = w; await fold(page, "Payment settings");
  await choose(page, "Payment value forecast", "On"); await forecastAddress(page).fill("nonsense");
  if (close) await fold(page, "Payment settings", false);
  const before = w.sent.length; await saveButton(page).click();
  await within(async () => (await redLines(page)).length || w.sent.length > before, 6000); await new Promise(done => setTimeout(done, 600));
  return w.sent.length - before;
}
/** Scrolls an element to the upper or lower edge of the window, with a little room and clear of the bar LeadGen, and lets it stand still. */
export async function edge(at: Locator, block: "start" | "end") {
  await at.evaluate((e: any, block) => { e.style.scrollMargin = "76px 0 44px"; e.scrollIntoView({ block, behavior: "instant" }); e.style.scrollMargin = ""; }, block); await settle(at.page());
}
export { N, redLines, showPayment, within };

// ---- the design of the four screens
export type Screen = "offer-payment" | "offer-payment-settings" | "offer-payment-forecast" | "offer-payment-rates";
const OPENS: Record<Screen, Fold | null> = { "offer-payment": null, "offer-payment-settings": "Payment settings", "offer-payment-forecast": "Value forecast", "offer-payment-rates": "Currency display" };
/** The setting a fault is put on: one the screen is about. */
const ABOUT: Record<Screen, string> = { "offer-payment": "App address", "offer-payment-settings": "Fallback offer", "offer-payment-forecast": "Forecast address", "offer-payment-rates": "Rate" };
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer", "Clear"] as const;
export type Rule = typeof RULES[number];
/** One measurement for the page and for every planted fault. */
export async function all(page: Page, screen: Screen, said = "no line of refusal is expected here"): Promise<Finding[]> {
  const found = (await form(page, "offer-payment-rates", said)).filter(f => !f.says.startsWith("the refusal "));
  const place: Place = { screen: "offer-payment-rates", name: "", said, typed: "", common: [], saver: saveButton(page), root: "[data-builder]" };
  found.push(...await measure(page, place, false));
  const now = await tabNow(page), want = [...COMMON, ...FOLDS], opened = OPENS[screen];
  if (now.order.join() !== want.join()) found.push({ rule: "Layout", says: `from top to bottom ${N(now.order)} instead of ${N(want)}` });
  if (now.open.length !== (opened ? 1 : 0) || opened && !now.open[0]!.includes(opened)) found.push({ rule: "Minimal", says: `open folds ${N(now.open)} instead of ${N(opened)}` });
  found.push(...await ask<Finding[]>(page, `const out=[];
    const loose=boxes.find(e=>e.name==='test_user_ids'&&!e.closest('details')); if (loose) out.push({rule:'Minimal',says:'the rare setting Test user IDs stands open among the common ones at '+Math.round(rect(loose).top)+' px'});
    for (const e of boxes) { const b=rect(e), words=[e.getAttribute('aria-label'),...[...(e.labels||[])].flatMap(l=>[own(l),...[...l.querySelectorAll('*')].map(own)])].filter(Boolean);
      if (!says.some(s=>words.includes(s.t)&&rect(s.e).top<=b.bottom&&b.top-rect(s.e).top<=60)) out.push({rule:'Clear',says:'no name is drawn at '+(e.name||e.getAttribute('aria-label')||e.tagName)}); }
    // A card that scrolls sideways by itself hides from judge() what stands past its edge.
    for (const e of root.querySelectorAll('*')) if (!e.matches('input,textarea,select')&&drawn(e)&&/auto|scroll/.test(getComputedStyle(e).overflowX)&&e.scrollWidth>e.clientWidth+1) { const f=e.closest('details');
      out.push({rule:'Phone and computer',says:'scrolls sideways inside '+(f?text(f.querySelector('summary')):e.className||e.tagName)+': '+e.scrollWidth+' px in '+e.clientWidth}); }
    return out;`));
  return found;
}
const SET = "const hard=(e,k,v)=>{const was=e.getAttribute('style');e.style.setProperty('transition','none','important');e.style.setProperty(k,v,'important');undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was));};";
const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["the fold Static labels far above the others", "const s=title('Static labels');hard(s,'position','relative');hard(s,'top','-200vh')"],
  "One place": ["the setting a second time", "const c=document.createElement('input');c.setAttribute('aria-label',NAME);(box.closest('label')||box).after(c);undo.push(()=>c.remove())"],
  "Words": ["its name far too long", "const n=[...word.childNodes].find(n=>n.nodeType===3&&n.data.trim()),was=n.data;n.data=NAME+' that is used for this offer';undo.push(()=>{n.data=was})"],
  "Controls": ["its box as an open list or a slider", "if(box.matches('select')){box.setAttribute('size','4');undo.push(()=>box.removeAttribute('size'))}else{const v=box.value,t=box.getAttribute('type');box.type='range';undo.push(()=>{t===null?box.removeAttribute('type'):box.setAttribute('type',t);box.value=v})}"],
  "Look": ["its box in magenta", "hard(box,'background-color','#ff00ff')"],
  "Minimal": ["the common setting App address two windows further down", "const a=named('App address'),l=boxes.find(e=>[...(e.labels||[])].some(l=>l.contains(a))||e.getAttribute('aria-label')==='App address');for (const e of [a,l]) {hard(e,'position','relative');hard(e,'top','200vh')}"],
  "Phone and computer": ["its box twice as wide as the window", "for (const [k,v] of [['width','200vw'],['max-width','none'],['min-width','200vw']]) hard(box,k,v)"],
  "Clear": ["its name taken away", "hard(word,'visibility','hidden')"],
};
/** Each fault put in, seen by all(), taken out. */
export async function plantAll(page: Page, screen: Screen): Promise<string[]> {
  const missed: string[] = [], width = page.viewportSize()!.width, name = ABOUT[screen];
  for (const rule of RULES) {
    const [what, put] = FAULTS[rule], old = await all(page, screen);
    await ask<void>(page, `const undo=window.__t283=[], NAME=${N(name)}, word=named(NAME), box=boxes.find(e=>[...(e.labels||[])].some(l=>l.contains(word))||e.getAttribute('aria-label')===NAME); ${SET} ${put};`);
    await settle(page);
    const red = fresh(await all(page, screen), old).filter(f => f.rule === rule).pop();
    await page.evaluate("(() => { for (const f of window.__t283.reverse()) f(); })()"); await settle(page);
    print(`T283 | planted | ${screen} ${width} | ${rule}: ${name}, ${what} | ${red ? "red: " + red.says : "NOT NOTICED"}`);
    if (red) noteBreak(rule, `${screen} ${width} ${rule === "Layout" || rule === "Minimal" ? "" : name + ": "}${what}`, red.says); else missed.push(`${rule} did not notice: ${what}`);
  }
  return missed;
}
/** What the rulings call older: written down, never red. */
export async function older(page: Page, screen: string) {
  const lines = await ask<string[]>(page, `const out=[], b=[...document.querySelectorAll('body *')].find(e=>!root.contains(e)&&own(e)==='LeadGen'&&drawn(e)&&parseFloat(getComputedStyle(e).fontSize)>=17);
    if (b) { const s=getComputedStyle(b); let h=b; while (h.parentElement&&rect(h.parentElement).height<120) h=h.parentElement; out.push('Layout, Look | bar LeadGen above the head: '+Math.round(rect(h).height)+' px high, '+s.fontSize+' '+s.fontFamily.split(',')[0]+' (S0:FRAME-BAR-ABOVE)'); }
    const v=[...root.querySelectorAll('button[data-dyn-var-target="l8-predicted_value_var"]')].find(drawn); if (v) out.push('Look | under + Variable, inside the card: '+Math.round(rect(v.closest('.card')).bottom-rect(v).bottom)+' px empty (S0:OFFER-PAYMENT-FOLD-ENDS)');
    return out;`);
  for (const one of lines) print(`T283 | OLDER | ${screen} ${page.viewportSize()!.width} | ${one}`);
}
