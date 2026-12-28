import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import {
  ANSWER, STOP, WAIT, check, doubled, field, form, groups, judge, more, picture, plans, saveButton, showPayment, showPlans, toTop, until, type Finding,
} from "./helpers/dyn-t242-offer";
import { LINE, PLACES, openPrices, openTwo, planA, standing, type Two } from "./helpers/dyn-t278";

// T278, CMS DESIGN: a product offer refused because another window changed it. T242's design file for the same page, adapted.
// Red is only what the refusal brought: every rule reads the same screen before the press and after it.
/** Into the run's pictures: the run's log drops what a green case prints. */
function keep(file: "BROKEN.md" | "old.txt", line: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, file), line + "\n"); } else console.log(line);
}
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number];
type Tab = "plans" | "prices";
type Key = "a" | "c" | "d";
const PLANT = "__t278d-plant";
/** Typed by this test: no words of the page. */
const TYPED = ["Here", "There", "Plan Here", "Sale", "Shop", "Plan A"];

/** Shared by the readings below; runs inside the page. */
const LIB = `
  const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
  const rect = e => e.getBoundingClientRect();
  const painted = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const named = e => e.id==='${PLANT}' ? '${PLANT}' : e.tagName.toLowerCase()+(e.className && typeof e.className==='string' ? '.'+e.className.split(' ')[0] : '');
  const copiesOf = said => [...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said));
  // Whole: inside the window and nothing over its corners and its middle.
  const cut = (what,at) => {
    if (!at) return what+' does not stand there';
    const {e,r} = at, place = what+' '+Math.round(r.top)+'-'+Math.round(r.bottom);
    if (r.top<0 || r.bottom>innerHeight || r.left<0 || r.right>innerWidth) return place+' is outside the window of '+innerHeight;
    for (const x of [r.left+3,(r.left+r.right)/2,r.right-3]) for (const y of [r.top+2,r.bottom-2]) {
      const over=document.elementFromPoint(x,y);
      if (!over || !(over===e || e.contains(over) || over.contains(e))) return place+' is covered by '+(over ? named(over) : 'nothing');
    }
    return '';
  };
  const lines = r => new Set([...r.getClientRects()].filter(q=>q.width>0).map(q=>Math.round(q.top))).size;
  const saveBar = () => [...document.querySelectorAll('button[data-insp-host-save]')].find(drawn);
  const tabRow = () => [...document.querySelectorAll('[data-insp-tab-btn]')].filter(drawn);
`;
const inside = <T>(page: Page, body: string) => page.evaluate(`(() => { ${LIB} ${body} })()`) as Promise<T>;
const asRule = (rule: Rule, says: string[]): Finding[] => says.map(one => ({ rule, says: one }));

/** LINE itself: once, an alert, its look, its row between bar and tabs, whole, one line at 1280 and two at 390. */
const lineItself = (page: Page, left: number) => inside<Finding[]>(page, `
  const out=[], bad=(rule,says)=>out.push({rule,says}), all=copiesOf(${JSON.stringify(LINE)}), save=saveBar(), tabs=tabRow();
  if (all.length!==1) bad('One place','LINE stands '+all.length+' times instead of once');
  if (!save || !tabs.length) bad('Layout','no Save or no tabs');
  if (!all.length || !save || !tabs.length) return out;
  const e=all[0], r=painted(e), css=getComputedStyle(e), s=rect(save), t=Math.min(...tabs.map(x=>rect(x).top));
  const range=document.createRange(); range.selectNodeContents(e);
  const alerts=[...document.querySelectorAll('[role=alert]')].filter(a=>drawn(a) && text(a)===${JSON.stringify(LINE)});
  if (alerts.length!==1) bad('Clear','LINE stands in '+alerts.length+' alerts instead of one');
  if (!/^["']?Inter\\b/.test(css.fontFamily) || Math.abs(parseFloat(css.fontSize)-11.5)>.05 || css.fontWeight!=='600' || css.color!=='rgb(192, 57, 43)')
    bad('Look','LINE in '+css.fontFamily.split(',')[0]+' '+css.fontSize+'/'+css.fontWeight+' '+css.color+' instead of Inter 11.5px/600 #C0392B');
  for (let a=e; a && !a.contains(save) && !a.contains(tabs[0]); a=a.parentElement) {
    const c=getComputedStyle(a);
    if (!/^(transparent|rgba\\(.*, 0\\))$/.test(c.backgroundColor) || c.backgroundImage!=='none' || c.boxShadow!=='none' || ['Top','Right','Bottom','Left'].some(q=>parseFloat(c['border'+q+'Width'])>0 && c['border'+q+'Style']!=='none'))
      bad('Look','LINE has a ground or a frame of its own: '+named(a)+' '+c.backgroundColor+' '+c.border+' '+c.boxShadow);
  }
  if (r.top<s.bottom-1 || r.bottom>t+1) bad('Look','LINE has no row between bar ('+Math.round(s.bottom)+') and tabs ('+Math.round(t)+'), it stands at '+Math.round(r.top)+'-'+Math.round(r.bottom));
  const off=Math.round((r.left-${left})*10)/10;
  if (Math.abs(off)>1) bad('Look','LINE starts '+off+' px from the left edge of the box Offer name');
  const beside=[...document.querySelectorAll('[data-builder] *')].filter(x=>drawn(x) && !x.contains(e) && !e.contains(x) &&
    (x.matches('input,select,button,a') || [...x.childNodes].some(n=>n.nodeType===3 && n.data.trim())) && Math.min(rect(x).bottom,r.bottom)-Math.max(rect(x).top,r.top)>1);
  if (beside.length) bad('Look','beside LINE: '+beside.map(x=>text(x)||named(x)).join(', '));
  const rows=lines(range), want=innerWidth<900 ? 2 : 1;
  if (rows!==want) bad('Phone and computer','LINE on '+rows+' lines instead of '+want);
  const c=cut('LINE',{e,r}); if (c) bad('Clear',c);
  return out;`);

/** LINE where Save left the page, before anything scrolls. */
const lineInSight = (page: Page) => inside<string[]>(page, `
  const e=copiesOf(${JSON.stringify(LINE)})[0], c=cut('LINE as Save left the page',e && {e,r:painted(e)}); return c ? [c] : [];`);

type Spot = { key: string; left: number; top: number; width: number; form: boolean };
/** Every painted text, box, button and icon with its place; LINE is left out. The tabs' own top comes first. */
const spots = (page: Page) => inside<{ tabs: number; all: Spot[] }>(page, `
  const tabs=Math.min(...tabRow().map(e=>rect(e).top)), all=[], count={};
  for (const e of document.querySelectorAll('body *')) {
    if (e.matches('script,style,option') || e.id==='${PLANT}' || !drawn(e) || e.closest('svg') && !e.matches('svg')) continue;
    const own=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').replace(/\\s+/g,' ').trim();
    if (text(e)===${JSON.stringify(LINE)} || !own && !e.matches('input,select,textarea,button,summary,svg,img')) continue;
    const name=[e.tagName.toLowerCase(),e.getAttribute('name')||e.getAttribute('aria-label')||'',e.matches('select,textarea') ? '' : own.slice(0,60)].filter(Boolean).join(' ');
    count[name]=(count[name]||0)+1;
    const r=rect(e); all.push({key:name+' #'+count[name],left:r.left,top:r.top,width:r.width,form:!!e.closest('[data-builder]')});
  }
  return {tabs,all};`);
function moved(before: Awaited<ReturnType<typeof spots>>, after: Awaited<ReturnType<typeof spots>>, height: number): string[] {
  const row = after.tabs - before.tabs, out: string[] = [], now = new Map(after.all.map(s => [s.key, s] as const));
  if (row < -1 || row > height + 16) out.push(`the tabs moved ${Math.round(row)} px for a LINE of ${Math.round(height)} px`);
  for (const old of before.all) {
    const s = now.get(old.key);
    now.delete(old.key);
    if (!s) { out.push(`gone after the press: ${old.key}`); continue; }
    const down = s.top - old.top, want = old.top >= before.tabs - 1 ? [row] : [0];
    if (!old.form) want.push(0, row);
    if (!want.some(w => Math.abs(down - w) <= 1) || Math.abs(s.left - old.left) > 1 || Math.abs(s.width - old.width) > 1)
      out.push(`moved: ${old.key} by ${Math.round(s.left - old.left)}/${Math.round(down)} px, width ${Math.round(old.width)} to ${Math.round(s.width)}, LINE's row is ${Math.round(row)} px`);
  }
  for (const key of now.keys()) out.push(`new after the press: ${key}`);
  return out;
}

/** Boxes and buttons in the window that something else lies on, and what reaches past the window's side. */
const covered = (page: Page) => inside<Finding[]>(page, `
  const out=[];
  for (const e of document.querySelectorAll('[data-builder] :is(input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select,textarea,button,summary,a)')) {
    if (!drawn(e)) continue;
    const r=rect(e), x=(r.left+r.right)/2, y=(r.top+r.bottom)/2, name=e.getAttribute('aria-label')||e.name||text(e).slice(0,40)||named(e);
    if (r.right>innerWidth+1 || r.left<-1) out.push({rule:'Phone and computer',says:name+' reaches past the window, '+Math.round(r.left)+'-'+Math.round(r.right)+' of '+innerWidth});
    if (y<0 || y>innerHeight || x<0 || x>innerWidth) continue;
    const over=document.elementFromPoint(x,y);
    if (over && over!==e && !e.contains(over) && !over.contains(e) && !e.labels?.[0]?.contains(over)) out.push({rule:'Clear',says:name+' is covered by '+named(over)});
  }
  const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth,...[...document.querySelectorAll('*')].filter(e=>e.contains(document.querySelector('[data-builder]')) && /auto|scroll/.test(getComputedStyle(e).overflowX)).map(e=>e.scrollWidth-e.clientWidth+innerWidth));
  if (wide>innerWidth+1) out.push({rule:'Phone and computer',says:'the page is '+Math.round(wide)+' px wide in a window of '+innerWidth});
  return out;`);

/** Prices: from the top of the page to the box Badge text on Sale's card, message lines taken away. */
const pricesInReach = (page: Page) => inside<Finding[]>(page, `
  const box=document.querySelector('[data-__t278d-box]'), e=copiesOf(${JSON.stringify(LINE)})[0];
  if (!box || !drawn(box)) return [{rule:'Minimal',says:'the box Badge text is not there'}];
  const end=rect(box).bottom-(e ? rect(e).height : 0);
  return end>innerHeight+1 ? [{rule:'Minimal',says:'the box Badge text ends at '+Math.round(end)+' px, outside the window of '+innerHeight}] : [];`);
async function mark(box: Locator) {
  await box.evaluate(el => {
    const all = (el as unknown as { ownerDocument: { querySelectorAll(q: string): Iterable<{ removeAttribute(n: string): void }> } }).ownerDocument.querySelectorAll("[data-__t278d-box]");
    for (const old of all) old.removeAttribute("data-__t278d-box");
    (el as unknown as { setAttribute(n: string, v: string): void }).setAttribute("data-__t278d-box", "");
  });
}
async function toEnd(page: Page) {
  let still = 0;
  await until(page, async () => {
    const more = await page.evaluate(`[document.scrollingElement,...document.querySelectorAll('*')].filter(e=>e.contains(document.querySelector('[data-builder]')) && e.scrollHeight>e.clientHeight+1)
      .map(e=>{const at=e.scrollTop; e.scrollTo({top:e.scrollHeight,behavior:'instant'}); return Math.abs(e.scrollTop-at)>1;}).some(Boolean)`);
    return still = more ? 0 : still + 1;
  }, n => n >= 5, STOP);
}

/** The same words with other numbers are the same fault. */
const kind = (f: Finding) => f.rule + "|" + f.says.replace(/-?\d+(\.\d+)?/g, "#");
/** What stands in "after" more often than before. */
function fresh(before: Finding[], after: Finding[]): Finding[] {
  const left = new Map<string, number>();
  for (const f of before) left.set(kind(f), (left.get(kind(f)) ?? 0) + 1);
  return after.filter(f => { const n = left.get(kind(f)) ?? 0; left.set(kind(f), n - 1); return n < 1; });
}
const short = (says: string) => says.replace(/\s+/g, " ").slice(0, 420);

/** One planted fault: what is put in, how it is taken out, and the words its message must hold. */
type Fault = { rule: Rule; what: string; put: string; undo?: string; says: RegExp };
const plant = (style: string, inner = "") => `(() => { const e=document.createElement('div'); e.id='${PLANT}'; e.style.cssText=${JSON.stringify(style)}; e.innerHTML=${JSON.stringify(inner)}; return e; })()`;
const inBuilder = (style: string, inner: string) => `document.querySelector('[data-builder]').append(${plant(style, inner)})`;
const REMOVE = `document.querySelectorAll('[id="${PLANT}"]').forEach(e=>e.remove())`;
const PUT_IN = `document.getElementById('${PLANT}')`;
const faults = (tab: Tab): Fault[] => [
  { rule: "Layout", what: "Back taken away", says: /Back.* missing/,
    put: `document.querySelectorAll('[data-builder] :is(a,button)').forEach(e=>{ if (/Back to Product offers/.test([e.innerText,e.title,e.getAttribute('aria-label')].join(' '))) { e.id ||= '${PLANT}'; e.setAttribute('data-__t278d-back',''); e.style.setProperty('display','none','important'); } })`,
    undo: `document.querySelectorAll('[data-__t278d-back]').forEach(e=>{ e.style.removeProperty('display'); if (e.id==='${PLANT}') e.removeAttribute('id'); e.removeAttribute('data-__t278d-back'); })` },
  { rule: "One place", what: "a setting a second time", says: /stands there \d+ times/,
    put: `(() => { const e=document.querySelector('[data-__t278d-box]'), c=e.cloneNode(); c.removeAttribute('data-__t278d-box'); c.id='${PLANT}'; e.after(c); })()` },
  { rule: "Words", what: "a name of six words", says: /label of 6 words/, put: inBuilder("display:block!important", "<label style='display:block'>One name with far too many</label>") },
  { rule: "Controls", what: "the browser's file box", says: /not an approved control: file/, put: inBuilder("display:block!important", "<input type='file' style='display:block!important'>") },
  { rule: "Look", what: "words in a colour of their own", says: /#ff00ff/, put: inBuilder("display:block!important;color:#ff00ff!important", "<span style='color:#ff00ff!important'>Pink words</span>") },
  { rule: "Look", what: "LINE moved 7 px", says: /^LINE starts/,
    put: `(() => { ${LIB} const e=copiesOf(${JSON.stringify(LINE)})[0]; e.setAttribute('data-__t278d-line',''); e.style.setProperty('position','relative','important'); e.style.setProperty('left','7px','important'); })()`,
    undo: "document.querySelectorAll('[data-__t278d-line]').forEach(e=>{ e.style.removeProperty('position'); e.style.removeProperty('left'); e.removeAttribute('data-__t278d-line'); })" },
  { rule: "Minimal", what: "a hole of 900 px above the changed box", says: /outside/,
    put: tab === "plans"
      ? `[...document.querySelectorAll('[name=product_name]')].find(e=>e.checkVisibility()).after(${plant("display:block!important;flex:none!important;width:100%!important;height:900px!important")})`
      : `document.querySelector('[data-__t278d-box]').before(${plant("display:block!important;flex:none!important;width:100%!important;height:900px!important")})` },
  { rule: "Phone and computer", what: "a row wider than the window", says: /wide|outside|past|px/, put: inBuilder("display:block!important;width:2000px!important;white-space:nowrap!important", "A row far wider than the window") },
  { rule: "Clear", what: "LINE covered", says: new RegExp(PLANT),
    put: `(() => { ${LIB} const r=painted(copiesOf(${JSON.stringify(LINE)})[0]), e=${plant("position:fixed!important;z-index:2147483647!important;background:#fff!important")};
      e.style.left=r.left-2+'px'; e.style.top=r.top-2+'px'; e.style.width=r.width+4+'px'; e.style.height=r.height+4+'px'; document.body.append(e); })()` },
];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let two: Two | undefined, page: Page;
  afterEach(async () => {
    const unknown = [...two?.shop.unknown ?? []];
    await two?.close();
    two = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);
  type Screen = { box: Locator; other: string[][]; left: number };

  async function untouched(tab: Tab): Promise<Screen> {
    two = await openTwo(width);
    page = two.page;
    const left = (await field(page, "Offer name").boundingBox())!.x;
    await showPayment(page);
    const other = await groups(page);
    if (tab === "plans") await showPlans(page); else await openPrices(page);
    return { box: tab === "plans" ? field(planA(page), "Regular price") : field(page, "Badge text"), other, left };
  }
  /** Here has typed and not saved: everything the refusal's screen holds but LINE. */
  async function typed(tab: Tab, key: Key, full: boolean): Promise<Screen> {
    const screen = await untouched(tab);
    await PLACES.find(p => p.key === key)!.type(page);
    if (key === "c") screen.box = field(plans(page).last(), "Regular price");
    if (full && tab === "prices") {
      const fold = more(page.locator("[data-builder]")).first();
      const open = () => fold.evaluate(e => (e as unknown as { parentElement: { open?: boolean } }).parentElement.open === true);
      if (!await open()) await fold.click();
      check(await open(), true, "Sale's More is open");
    }
    return screen;
  }
  /** There stores, Here presses Save at the top: refused, LINE stands and the page has come to rest. */
  async function conflict(key: Key) {
    const place = PLACES.find(p => p.key === key)!;
    await two!.store(place.there, place.thereWhat);
    await toTop(page);
    await saveButton(page).click();
    const seen = await until(page, () => standing(page), s => s.count > 0 && !s.saving, ANSWER);
    keep("old.txt", `T278 design press ${key} | ${width} | requests ${JSON.stringify(two!.asked.map(a => a.status))} | ${JSON.stringify(seen).slice(0, 400)}`);
    if (!seen.count) throw new Error(`LINE does not stand after Save; the page says ${JSON.stringify(seen).slice(0, 500)}`);
    let last = NaN, still = 0;
    await until(page, async () => {
      const now = await inside<number>(page, `const e=copiesOf(${JSON.stringify(LINE)})[0]; return e ? rect(e).top : -1;`);
      still = now === last ? still + 1 : 0;
      last = now;
      return still;
    }, n => n >= 10, STOP);
  }

  /** The eight rules on the whole screen, from the top of the page. */
  async function read(tab: Tab, other: string[][]): Promise<Finding[]> {
    await toTop(page);
    // form() looks for T242's two copies of its sentence and for the settings of its two tabs: LINE and Prices have readings of their own.
    const seen = (await form(page, "offer-plans", LINE)).filter(f => !/^the refusal /.test(f.says) && (f.rule !== "Minimal" || tab === "plans"));
    if (tab === "prices") seen.push(...await pricesInReach(page));
    seen.push(...doubled(await groups(page), other), ...await covered(page));
    seen.push(...await judge(page, { root: "[data-builder]", tables: true, panelSpacing: true }));
    return seen.filter(f => f.rule !== "Words" || !TYPED.some(t => new RegExp(`["'“‘]${t}["'”’]`).test(f.says)));
  }
  const old = (found: Finding[]) => { for (const f of found) keep("old.txt", `T278 OLD ${f.rule} | ${width} | ${short(f.says)}`); };
  const shoot = async (name: string, found: Finding[]) => { await picture(page, name).catch(error => found.push({ rule: "Look", says: String(error) })); };

  /** Puts the fault in, up to three times, hears the same reading name it, and sees the page as before afterwards. */
  async function notices(fault: Fault, before: string[], look: () => Promise<Finding[]>, where: string) {
    let after: Finding[] = [], red: Finding | undefined, stood = "never put in";
    for (let go = 0; go < 3 && !red; go++) {
      const problem = await page.evaluate(`{ ${fault.put} }`).then(() => "", error => String(error).slice(0, 200));
      const there = await page.evaluate(`!!(${PUT_IN} || document.querySelector('[data-__t278d-line],[data-__t278d-back]'))`);
      stood = problem || (there ? "" : "nothing stands in the page");
      if (!stood) after = (await look()).filter(f => f.rule === fault.rule);
      await page.evaluate(`{ ${fault.undo ?? REMOVE} }`);
      if (!stood) red = after.find(f => !before.includes(f.rule + "|" + f.says) && fault.says.test(f.says));
    }
    expect.soft(stood, `${where}: the fault "${fault.what}" could be put in`).toBe("");
    expect.soft(!!red, `${where}: ${fault.rule} notices "${fault.what}"; it says ${JSON.stringify(after).slice(0, 900)}`).toBe(true);
    keep("BROKEN.md", `${fault.rule} | PLANTED on ${where} | ${red ? `red: ${short(red.says)}` : `NOT NOTICED: ${fault.what}${stood ? `, not put in: ${short(stood)}` : ""}`}`);
    check((await look()).map(f => f.rule + "|" + f.says), before, `${where}: the page reads as before after "${fault.what}"`);
  }

  async function refused(name: string, tab: Tab, key: Key, full: boolean) {
    const where = `${name} ${width}`, { box, other, left } = await typed(tab, key, full);
    await mark(box);
    const value = await box.inputValue();
    let endBefore: Finding[] = [];
    if (full) { await toEnd(page); endBefore = await covered(page); }
    const before = await read(tab, other), stood = await spots(page);
    old(before);
    await conflict(key);
    await mark(box);
    const found = asRule("Clear", await lineInSight(page));
    await toTop(page);
    const now = await spots(page), height = await inside<number>(page, `const e=copiesOf(${JSON.stringify(LINE)})[0]; return e ? painted(e).height : 0;`);
    await shoot(name, found);
    const after = await read(tab, other);
    found.push(...fresh(before, after), ...await lineItself(page, left), ...asRule("Layout", moved(stood, now, height)));
    if (await box.inputValue() !== value) found.push({ rule: "Clear", says: `what was typed, ${value}, reads ${await box.inputValue()} after the press` });
    if (full) {
      await toEnd(page);
      const end = await covered(page);
      if (tab === "plans") await shoot(`${name}-end`, found);
      found.push(...fresh(endBefore, end).map(f => ({ ...f, says: "at the page's end: " + f.says })));
    }
    for (const rule of new Set<string>([...RULES, ...found.map(f => f.rule)]))
      expect.soft(found.filter(f => f.rule === rule).map(f => f.says), `${where}: ${rule}, new through the refusal`).toEqual([]);
    if (full) return;
    const look = async () => [...await read(tab, other), ...await lineItself(page, left)], clean = (await look()).map(f => f.rule + "|" + f.says);
    for (const fault of faults(tab)) await notices(fault, clean, look, where);
  }

  const design = (name: string, run: () => Promise<void>) => it(`T278 design ${name} ${width}`, run, WAIT * 4);
  design("offer-plans-refused", () => refused("offer-plans-refused", "plans", "a", false));
  design("offer-prices-refused", () => refused("offer-prices-refused", "prices", "d", false));
  design("offer-plans-fullest", () => refused("offer-plans-fullest", "plans", "c", true));
  design("offer-prices-fullest", () => refused("offer-prices-fullest", "prices", "d", true));
  for (const tab of ["plans", "prices"] as const) design(`offer-${tab}-untouched`, async () => {
    const { box, other } = await untouched(tab), found: Finding[] = [];
    await mark(box);
    await toTop(page);
    await shoot(`offer-${tab}-untouched`, found);
    old(await read(tab, other));
    check(found, [], `offer-${tab}-untouched ${width}: the picture`);
  });
});
