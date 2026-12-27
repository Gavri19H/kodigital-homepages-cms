import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  LOST, STOP, WAIT, check, doubled, fold, form, groups, judge, noteBreak, picture, plans, showPayment, showPlans, toTop, until,
  type Finding,
} from "./helpers/dyn-t242-offer";
import { NEW, QUESTION, Trial, type Stand } from "./helpers/dyn-t254";

// T254, CMS DESIGN: Plans after STAY, 19.99 typed, its Save not confirmed. The readings and planted faults are T242's.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number];
const PLANT = "t254-plant";

/** Shared by the readings below; runs inside the page. */
const LIB = `
  const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
  const rect = e => e.getBoundingClientRect();
  const painted = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const named = e => e.id==='${PLANT}' ? '${PLANT}' : e.tagName.toLowerCase()+(e.className && typeof e.className==='string' ? '.'+e.className.split(' ')[0] : '');
  // The nearest painted text with exactly this name above the box.
  const labelOf = (box,name) => {
    const b=rect(box), found=[], walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT), range=document.createRange();
    for (let n; n=walker.nextNode();) {
      if (n.data.replace(/\\s+/g,' ').trim()!==name || !n.parentElement || n.parentElement.closest('select,option,script,style')) continue;
      range.selectNodeContents(n);
      const r=range.getBoundingClientRect();
      if (r.width>1 && r.bottom<=b.top+3 && b.top-r.bottom<=30 && r.left<b.right && r.right>b.left) found.push({e:n.parentElement,r});
    }
    return found.sort((a,c)=>c.r.bottom-a.r.bottom)[0];
  };
  const copiesOf = said => [...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said));
  const lineOf = (box,said) => copiesOf(said).map(e=>({e,r:painted(e)})).filter(l=>l.r.top>=rect(box).bottom-1).sort((a,c)=>a.r.top-c.r.top)[0];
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
  // The lower edge of the CMS's own bar.
  let top=document.elementFromPoint(innerWidth*.6,3);
  while (top?.parentElement && rect(top.parentElement).height<120) top=top.parentElement;
  const bar = top && rect(top).height<120 ? Math.max(0,rect(top).bottom) : 0;
`;
const inside = <T>(page: Page, body: string) => page.evaluate(`(() => { ${LIB} ${body} })()`) as Promise<T>;

/** The line at Save: a row of its own between bar and tabs, its first letter at the left edge of the box Offer name. */
async function atSave(page: Page, left: number): Promise<Finding[]> {
  return inside(page, `
    const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(drawn), tabs=[...document.querySelectorAll('[data-insp-tab-btn]')].filter(drawn);
    if (!save || !tabs.length) return [{rule:'Look',says:'no Save or no tabs'}];
    const s=rect(save), t=Math.min(...tabs.map(e=>rect(e).top));
    const all=copiesOf(${JSON.stringify(LOST)}).map(e=>({e,r:painted(e)})), line=all.find(l=>l.r.top>=s.bottom-1 && l.r.bottom<=t+1);
    if (!line) return [{rule:'Look',says:'the line at Save has no row between bar ('+Math.round(s.bottom)+') and tabs ('+Math.round(t)+'), copies at '+all.map(l=>Math.round(l.r.top)+'-'+Math.round(l.r.bottom)).join(', ')}];
    const out=[], off=Math.round((line.r.left-${left})*10)/10;
    if (Math.abs(off)>1) out.push({rule:'Look',says:'the line at Save starts '+off+' px from the left edge of the box Offer name'});
    const beside=[...document.querySelectorAll('[data-builder] *')].filter(e=>drawn(e) && !e.contains(line.e) && !line.e.contains(e) &&
      (e.matches('input,select,button,a') || [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) && Math.min(rect(e).bottom,line.r.bottom)-Math.max(rect(e).top,line.r.top)>1);
    if (beside.length) out.push({rule:'Look',says:'beside the line at Save: '+beside.map(e=>text(e)||named(e)).join(', ')});
    return out;`);
}

/** At the top the line, the dot and Save, at the page's end the last control: each whole and with nothing over it. The bar scrolls away with the page, as before T254. */
async function whole(page: Page, end = false): Promise<Finding[]> {
  return inside<Finding[]>(page, `
    const line=copiesOf(${JSON.stringify(LOST)})[0], dot=[...document.querySelectorAll('[title="Unsaved changes"]')].find(drawn);
    const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(drawn);
    const last=[...document.querySelectorAll('[data-builder] :is(input,select,button,summary)')].filter(drawn).sort((a,b)=>rect(b).bottom-rect(a).bottom)[0];
    return (${end} ? [cut('the last control',last && {e:last,r:rect(last)})] : [cut('the line at Save',line && {e:line,r:painted(line)}), cut('the dot',dot && {e:dot,r:rect(dot)}), cut('Save',save && {e:save,r:rect(save)})]).filter(Boolean).map(says=>({rule:'Clear',says}));`);
}
async function toEnd(page: Page) {
  let last = "", still = 0;
  await until(page, async () => {
    const now = JSON.stringify(await page.evaluate(`(() => { const out=[];
      for (let e=[...document.querySelectorAll('[data-l8-product]')].pop(); e; e=e.parentElement) if (e.scrollHeight>e.clientHeight+1 && (e===document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY))) { e.scrollTo({top:e.scrollHeight,behavior:'instant'}); out.push(e.scrollTop); }
      return out; })()`));
    still = now === last ? still + 1 : 0;
    last = now;
    return still;
  }, n => n >= 5, STOP);
}

/** One planted fault: what is put in, and the words its message must hold. */
type Fault = { rule: Rule; what: string; put: string; undo?: string; says: RegExp };
const plant = (style: string, inner = "") => `(() => { const e=document.createElement('div'); e.id='${PLANT}'; e.style.cssText=${JSON.stringify(style)}; e.innerHTML=${JSON.stringify(inner)}; return e; })()`;
const inBuilder = (style: string, inner: string) => `document.querySelector('[data-builder]').append(${plant(style, inner)})`;
const REMOVE = `document.querySelectorAll('#${PLANT}').forEach(e=>e.remove())`;
const seenFirst = (css: string) => `[...document.querySelectorAll(${JSON.stringify(css)})].find(e=>e.checkVisibility() && e.getBoundingClientRect().height>1)`;
const FAULTS: Fault[] = [
  { rule: "Layout", what: "Back taken away", says: /Back.* missing/,
    put: `document.querySelectorAll('[data-builder] :is(a,button)').forEach(e=>{ if (/Back to Product offers/.test([e.innerText,e.title,e.getAttribute('aria-label')].join(' '))) { e.dataset.t254Back=''; e.style.setProperty('display','none','important'); } })`,
    undo: "document.querySelectorAll('[data-t254-back]').forEach(e=>{ e.style.removeProperty('display'); delete e.dataset.t254Back; })" },
  { rule: "One place", what: "a setting a second time", says: /stands there 2 times/,
    put: `(() => { const e=${seenFirst("[aria-label='Offer name'],[aria-label='App address']")}, c=e.cloneNode(); c.id='${PLANT}'; e.after(c); })()` },
  { rule: "Words", what: "a name of six words", says: /label of 6 words/, put: inBuilder("display:block!important", "<label style='display:block'>One name with far too many</label>") },
  { rule: "Controls", what: "the browser's file box", says: /not an approved control: file/, put: inBuilder("display:block!important", "<input type='file' style='display:block!important'>") },
  { rule: "Look", what: "words in a colour of their own", says: /#ff00ff/, put: inBuilder("display:block!important;color:#ff00ff!important", "<span style='color:#ff00ff!important'>Pink words</span>") },
  { rule: "Look", what: "the line at Save moved 7 px", says: /line at Save starts/,
    put: `(() => { ${LIB} const e=copiesOf(${JSON.stringify(LOST)}).sort((a,b)=>rect(a).top-rect(b).top)[0]; e.dataset.t254Line=''; e.style.setProperty('position','relative','important'); e.style.setProperty('left','7px','important'); })()`,
    undo: "document.querySelectorAll('[data-t254-line]').forEach(e=>{ e.style.removeProperty('position'); e.style.removeProperty('left'); delete e.dataset.t254Line; })" },
  { rule: "Minimal", what: "a hole of 900 px between the settings", says: /./,
    put: `(${seenFirst("[name=product_name]")}).after(${plant("display:block!important;flex:none!important;width:100%!important;height:900px!important")})` },
  { rule: "Phone and computer", what: "a row wider than the window", says: /./, put: inBuilder("display:block!important;width:2000px!important;white-space:nowrap!important", "A row far wider than the window") },
];
/** Two for the reading `whole`. */
const COVERED: Fault[] = [["the line at Save covered", "l=copiesOf(" + JSON.stringify(LOST) + ")[0], r=painted(l)", /^the line at Save .*covered by t254-plant/],
  ["the last control covered", "r=rect([...document.querySelectorAll('[data-builder] :is(input,select,button,summary)')].filter(drawn).sort((a,b)=>rect(b).bottom-rect(a).bottom)[0])", /^the last control .*covered by t254-plant/],
  ["the dot covered", "r=rect([...document.querySelectorAll('[title=\"Unsaved changes\"]')].find(drawn))", /^the dot .*covered by t254-plant/]].map(([what, at, says]) => ({ rule: "Clear", what: what as string, says: says as RegExp,
  put: `(() => { ${LIB} const ${at as string}, e=${plant("position:fixed!important;z-index:2147483647!important;background:#fff!important")};
    e.style.left=r.left-2+'px'; e.style.top=r.top-2+'px'; e.style.width=r.width+4+'px'; e.style.height=r.height+4+'px'; document.body.append(e); })()` }));

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let t: Trial | undefined, page: Page;
  afterEach(async () => {
    const unknown = await t?.close() ?? [];
    t = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);

  /** A fresh shop, the names of the settings on Payment read, then 19.99, Save, its answer lost. */
  async function lost(): Promise<{ left: number; other: string[][]; before: Stand }> {
    t = await new Trial(width).open();
    page = t.page;
    await showPayment(page);
    const other = await groups(page);
    await showPlans(page);
    await t.touch();
    const left = (await t.name().boundingBox())!.x;
    return { left, other, before: await t.into("d") };
  }
  /** Puts the fault in, up to three times, and hears the same reading name it. */
  async function notices(fault: Fault, read: () => Promise<Finding[]>, where: string) {
    const before = (await read()).map(f => f.says);
    let after: Finding[] = [], red: Finding | undefined;
    for (let go = 0; go < 3 && !red; go++) {
      await page.evaluate(`{ ${fault.put} }`);
      after = (await read()).filter(f => f.rule === fault.rule);
      await page.evaluate(`{ ${fault.undo ?? REMOVE} }`);
      red = after.find(f => !before.includes(f.says) && fault.says.test(f.says));
    }
    expect.soft(!!red, `${where}: ${fault.rule} notices "${fault.what}"; it says ${JSON.stringify(after)}`).toBe(true);
    if (red) noteBreak(fault.rule, `${where}: ${fault.what}`, red.says);
  }
  it(`design offer-plans, state-lost and state-lost-more at ${width}`, async () => {
    let at = await lost();
    const where = `offer-plans ${width}`, tried = await t!.leave("reload", "stay");
    expect.soft(tried, where + ": one QUESTION, and STAY keeps the page").toEqual({ asked: [QUESTION], gone: false });
    if (tried.gone) { // the version before leaves: the same state without the question, so that it is judged and pictured all the same
      await t!.close();
      at = await lost();
    } else expect.soft(await t!.stand(), where + ": after STAY as before").toEqual(at.before);
    expect.soft(at.before.price, where + ": typed").toBe(NEW);
    const { left, other } = at, found: Finding[] = [];
    const shoot = (name: string) => picture(page, name).catch(error => { found.push({ rule: "Look", says: String(error) }); });

    const fromTop = async (): Promise<Finding[]> => {
      await toTop(page);
      // The helper reads a refusal, which stands twice; this line stands once, at Save.
      const seen = (await form(page, "offer-plans", LOST)).filter(f => !/instead of at the box and at Save/.test(f.says));
      const copies = await inside<number>(page, `return copiesOf(${JSON.stringify(LOST)}).length;`);
      if (copies !== 1) seen.push({ rule: "Look", says: `"${LOST}" stands ${copies} times` });
      seen.push(...await atSave(page, left), ...doubled(await groups(page), other));
      seen.push(...await judge(page, { root: "[data-builder]", tables: true, panelSpacing: true }));
      return seen.filter(f => !/\bLeadGen\b/.test(f.says));
    };
    await toTop(page);
    await shoot("offer-plans");
    await shoot("state-lost");
    found.push(...await fromTop());
    for (const fault of FAULTS) await notices(fault, fromTop, where);
    // Proven at the top, where the bar surely stands; the same reading then looks at the page's end.
    await toTop(page);
    for (const fault of COVERED.filter(f => !/last/.test(f.what))) await notices(fault, () => whole(page), where);

    await fold(plans(page).first(), true);
    await toTop(page);
    await shoot("state-lost-more-top");
    found.push(...(await whole(page)).map(f => ({ ...f, says: "More open, at the top: " + f.says })));
    const atEnd = async (): Promise<Finding[]> => {
      await toEnd(page);
      return [...await whole(page, true), ...await judge(page, { root: "[data-builder]", tables: true, panelSpacing: true })].filter(f => !/\bLeadGen\b/.test(f.says));
    };
    await toEnd(page);
    await shoot("state-lost-more");
    for (const fault of COVERED.filter(f => /last/.test(f.what))) await notices(fault, () => whole(page, true), `state-lost-more ${width}`);
    found.push(...(await atEnd()).map(f => ({ ...f, says: "More open: " + f.says })));
    for (const rule of new Set<string>([...RULES, ...found.map(f => f.rule)]))
      expect.soft(found.filter(f => f.rule === rule).map(f => f.says), `${where}: ${rule}`).toEqual([]);
  }, WAIT * 2);
});
