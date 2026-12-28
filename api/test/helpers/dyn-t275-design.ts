import type { Locator, Page } from "playwright";
import { N, RED, TOOLS, box, judge, lineCount, middle, noteBreak, notWhole, print, settle, twice, under, type Finding } from "./dyn-t275-number";

// The refused state of the three screens. One measurement for the page, for right lines put in by hand, and for each planted fault.
export type Screen = "offer-payment-rates" | "offer-new-rate" | "screens-rule-multiplier" | "offer-rule-new" | "offer-rule-redirect" | "offer-rule-edit";
export const RULES = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer", "Clear"] as const;
export type Rule = typeof RULES[number];
export interface Place { screen: Screen; name: string; said: string; typed: string; /** the common settings, in their order */ common: Locator[]; saver: Locator; root: string }
const windowed = (p: Place) => p.screen === "screens-rule-multiplier" || p.screen.startsWith("offer-rule-");
/** Marks box, Save, root and the common settings: asked again after every redraw. */
export async function marks(page: Page, p: Place, at: Locator) {
  await page.evaluate("document.querySelectorAll('[data-t275]').forEach(e=>e.removeAttribute('data-t275'));document.querySelectorAll('[data-t275c]').forEach(e=>e.removeAttribute('data-t275c'))");
  await at.evaluate((e: any) => e.setAttribute("data-t275", "box")); await p.saver.evaluate((e: any) => e.setAttribute("data-t275", "saver"));
  for (const [i, one] of p.common.entries()) await one.evaluate((e: any, i) => e.setAttribute("data-t275c", String(i)), i);
  return under(page, p.said);
}
/** Everything the screen shows wrong now; the marks stay where they are, so a changed line is still the line. */
export async function measure(page: Page, p: Place, lines = true): Promise<Finding[]> {
  // The sentence is checked word for word below; inside a label it is no part of the name.
  const found = (await judge(page, { root: p.root })).filter(f => !(f.rule === "Words" && f.says.includes(p.said))), names = await page.evaluate(`(() => { ${TOOLS}
    return [...document.querySelector(${N(p.root)}).querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([role=switch]),select,textarea')].filter(drawn).map(e => e.getAttribute('aria-label') ||
      (e.labels&&e.labels[0] ? [...e.labels[0].querySelectorAll('*'),e.labels[0]].flatMap(x=>[...x.childNodes]).filter(n=>n.nodeType===3&&n.data.trim()&&!n.parentElement.closest('option,[role=alert],.form-error')).map(n=>n.data.trim())[0] : '') || e.name || '').filter(Boolean); })()`) as string[];
  found.push(...twice(names));
  if (!lines) return found;
  found.push(...await page.evaluate(`(() => { ${TOOLS}
    const out=[], say=(rule,says)=>out.push({rule,says}), said=${N(p.said)}, name=${N(p.name)}, win=${windowed(p)};
    const box=by('box'), b=rect(box), saver=by('saver'), root=document.querySelector(${N(p.root)}), want=win?1:2;
    const list=[['under the box',by('under')],...(win?[]:[['at Save',by('save')]])];
    for (const [where,e] of list) {
      if (!e||!drawn(e)) { say('Layout','no line '+where+': '+said); continue; }
      const s=getComputedStyle(e);
      if (s.color!=='${RED}'||s.fontWeight!=='600'||Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the line '+where+' in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      for (let x=e; x&&text(x)===text(e); x=x.parentElement) { const c=getComputedStyle(x); if (c.backgroundColor!=='rgba(0, 0, 0, 0)'||c.backgroundImage!=='none') say('Look','the line '+where+' has a ground '+c.backgroundColor); }
      if (!text(e).startsWith(name+': ')) say('Clear','the line '+where+' does not name its box '+name+': '+text(e));
    }
    const u=[by('under')].find(e=>e&&drawn(e)), gap=u&&gapOf(u,b);
    if (u && (win ? gap<2.5||gap>6 : gap<-1||gap>40)) say('Layout','the line stands '+gap+' px under the box'+(win?' instead of 4':''));
    const n=copies(said).length; if (n>want) say('One place','the sentence stands '+n+' times instead of '+want);
    const other=[...root.querySelectorAll('[role=alert],.form-error')].filter(e=>drawn(e)&&text(e)&&![...e.querySelectorAll('*')].some(c=>c.matches('[role=alert],.form-error'))).map(text).filter(t=>t!==said&&!t.startsWith(name+': '));
    if (other.length) say('Words','other words of refusal: '+JSON.stringify(other)); if (said.split(' ').length>12) say('Words','more than twelve words');
    const s=getComputedStyle(box); if (!box.matches('input[type=text],input[type=number],input:not([type])')||s.backgroundColor!=='rgb(255, 255, 255)'||b.height>44) say('Controls',name+' is '+box.tagName+' '+box.type+' '+s.backgroundColor+' '+Math.round(b.height)+' px high instead of a white text box on one line');
    if (box.value!==${N(p.typed)}) say('Clear',name+' holds '+box.value+' instead of what was typed');
    const all=[...document.querySelectorAll('[data-t275c]')].filter(drawn).map(rect), top=Math.min(...all.map(r=>r.top)), bottom=Math.max(...all.map(r=>r.bottom),u?rect(u).bottom:0);
    if (all.length!==${p.common.length}) say('Minimal',all.length+' of ${p.common.length} common settings are shown');
    if (bottom-top>innerHeight-120) say('Minimal','the common settings and the line take '+Math.round(bottom-top)+' px of a window of '+innerHeight);
    const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth); if (wide>innerWidth+1) say('Phone and computer','the page is '+wide+' px wide in '+innerWidth);
    return out; })()`) as Finding[]);
  for (const [which, where] of windowed(p) ? [["under", "under the box"]] as const : [["under", "under the box"], ["save", "at Save"]] as const) {
    const it = box(page, which); if (!await it.filter({ visible: true }).count()) continue;
    const n = await lineCount(it), most = page.viewportSize()!.width < 900 ? 2 : 1;
    if (n > most) found.push({ rule: "Phone and computer", says: `the line ${where} stands on ${n} lines instead of ${most}` });
    await middle(it); const cut = await notWhole(it); if (cut) found.push({ rule: "Phone and computer", says: `the line ${where} is not whole: ${cut}` });
  }
  return found;
}
/** What is new: places and numbers may have moved, so only the kind counts, and how often. */
export function fresh(now: Finding[], old: Finding[]): Finding[] {
  const key = (f: Finding) => f.rule + (f.rule === "One place" ? f.says : f.says.replace(/-?[\d.]+/g, "#")), left = new Map<string, number>();
  for (const f of old) left.set(key(f), (left.get(key(f)) ?? 0) + 1);
  return now.filter(f => { const n = left.get(key(f)) ?? 0; left.set(key(f), n - 1); return n <= 0; });
}
/** This version has no lines: right ones by hand, as DESIGN.md wants them, prove the measurement in both directions. */
export async function model(page: Page, p: Place) {
  await page.evaluate(`(() => { ${TOOLS} const make=css=>{const e=document.createElement('div');e.setAttribute('role','alert');e.textContent=${N(p.said)};
    e.style.cssText='display:block;margin:0;padding:0;color:#C0392B;font:600 11.5px/1.35 Inter,sans-serif;background:none;letter-spacing:0;text-transform:none;'+css;return e;};
    const box=by('box'), saver=by('saver'), host=box.closest('label')||box;
    if (${!windowed(p)}) { const s=make('margin:6px 12px'); (saver.closest('.builder-head')||saver.parentElement).after(s); }
    const u=make('position:absolute;z-index:9;width:max-content;max-width:'+(innerWidth-24)+'px');
    host.after(u); host.style.marginBottom='36px'; u.style.left='0'; u.style.top='0'; const o=rect(u), b=rect(box); u.style.left=Math.min(b.left,innerWidth-rect(u).width-12)-o.left+'px'; u.style.top=b.bottom+4-o.top+'px';
  })()`);
  await settle(page); return under(page, p.said);
}
const SET = "const hard=(e,k,v)=>{const was=e.getAttribute('style');e.style.setProperty('transition','none','important');e.style.setProperty(k,v,'important');undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was));};";
const FAULTS: Record<Rule, [string, string]> = {
  "Layout": ["the line under the box hidden", "hard(by('under'),'display','none')"],
  "One place": ["a second box of the same name", "const c=document.createElement('input');c.setAttribute('aria-label',NAME);root.append(c);const d=c.cloneNode();root.append(d);undo.push(()=>{c.remove();d.remove()})"],
  "Words": ["a second refusal in other words", "const c=document.createElement('div');c.setAttribute('role','alert');c.textContent='Please check the number again';root.append(c);undo.push(()=>c.remove())"],
  "Controls": ["the box as a slider", "const v=box.value,t=box.getAttribute('type');box.type='range';undo.push(()=>{t===null?box.removeAttribute('type'):box.setAttribute('type',t);box.value=v})"],
  "Look": ["the line under the box in magenta", "hard(by('under'),'color','#ff00ff')"],
  "Minimal": ["the last common setting two windows further down", "const l=[...document.querySelectorAll('[data-t275c]')].pop();hard(l,'position','relative');hard(l,'top','200vh')"],
  "Phone and computer": ["the line under the box in a column of 60 px", "for (const [k,v] of [['display','block'],['width','60px'],['min-width','0'],['white-space','normal']]) hard(by('under'),k,v)"],
  "Clear": ["the line names no box", "const e=by('under'),t=e.textContent;e.textContent='Number'+t.slice(t.indexOf(':'));undo.push(()=>{e.textContent=t})"],
};
/** Each fault put in, seen by measure(), taken out. */
export async function plantAll(page: Page, p: Place): Promise<string[]> {
  const missed: string[] = [], width = page.viewportSize()!.width;
  for (const rule of RULES) {
    const [what, put] = FAULTS[rule], old = await measure(page, p);
    await page.evaluate(`(() => { ${TOOLS} const undo=window.__t275=[], box=by('box'), root=document.querySelector(${N(p.root)}), NAME=${N(p.name)}; ${SET} ${put}; })()`); await settle(page);
    const red = fresh(await measure(page, p), old).filter(f => f.rule === rule).pop();
    await page.evaluate("(() => { for (const f of window.__t275.reverse()) f(); })()"); await settle(page);
    print(`T275 | planted | ${p.screen} ${width} | ${rule}: ${what} | ${red ? "red: " + red.says : "NOT NOTICED"}`);
    if (red) noteBreak(rule, `${p.screen} ${width} ${what}`, red.says); else missed.push(`${rule} did not notice: ${what}`);
  }
  return missed;
}
