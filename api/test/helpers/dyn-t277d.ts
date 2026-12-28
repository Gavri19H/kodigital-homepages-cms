import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { print, saveButton, settle } from "./dyn-t244-offer";
import { lineCount, middle, notWhole, shot, still } from "./dyn-t258-new-offer";
import { fresher, rename, tellOld } from "./dyn-t270d";
import { BOX as PRICE_BOX } from "./dyn-t265-lead";
import { cardBox, CLICK, PRICE, showCard, state, stored, write, type Trial, type Lead } from "./dyn-t270";
import { boxFaults, reload, savedFaults, widthFaults, widthOf, BOX, clickInput, press, q, showClick, standRight, stopFaults, tell, typeIn } from "./dyn-t277";

// T277, the design of a refused Fixed value per click (DESIGN.md) on the page of a stored lead offer, tab Partner.
// Red is only what is new after the refusal; what was wrong before it is printed as OLD.
interface Part { page: Page; box: Locator; save: Locator; name: string }
/** What a refusal must not change. */
interface Shape { save: [number, number]; box: [number, number]; unit: { words: string; lines: number; left: number; top: number } | null; settings: number }
const mark = (page: Page, which: string) => page.locator(`[data-t277=${which}]`).first();
const key = (f: Finding) => f.rule + ": " + f.says;
const LINES = [["under", "under the box"], ["atsave", "at SAVE"]] as const;

const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect(), by = n => document.querySelector('[data-t277='+n+']');
  const words = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const first = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getClientRects()[0] || rect(e); }; // the unit goes on under the box at 390: its first line stands beside it
  const own = e => [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim());
  const plain = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && own(e) && drawn(e));
  const isRed = e => { const c=getComputedStyle(e).color, n=c.match(/[\\d.]+/g).map(Number), [r,g,b]=c.startsWith('rgb')?n:n.map(v=>v*255); return r>=150 && g<=90 && b<=90 && n[3]!==0; };
  const free = e => !e.closest('[role=alert],.form-error,button,select') && text(e)!=='*';
  const captions = n => plain.filter(e => free(e) && [...e.childNodes].some(c => c.nodeType===3 && c.data.trim().replace(/\\s*\\*$/,'').toLowerCase()===n.toLowerCase()));`;
/** Marks the box, its caption, its unit, SAVE, the offer's name and the two lines. */
async function find(c: Part, said: string): Promise<{ under: boolean; atSave: boolean; copies: number }> {
  const { page } = c;
  await page.evaluate("document.querySelectorAll('[data-t277]').forEach(e=>e.removeAttribute('data-t277'))");
  await c.box.evaluate((e: any) => e.setAttribute("data-t277", "box"));
  await c.save.evaluate((e: any) => e.setAttribute("data-t277", "save"));
  return page.evaluate(`(() => { ${TOOLS}
    const box=by('box'), save=by('save'), b=rect(box), s=rect(save), said=${q(said)}, name=${q(c.name)}, put=(e,n)=>{ if (e && !e.dataset.t277) e.setAttribute('data-t277',n); };
    const near=plain.filter(e=>e!==box && !e.contains(box) && free(e) && text(e)!==said);
    put(near.filter(e=>{const r=rect(e); return r.bottom<=b.top+2 && b.top-r.bottom<=24 && r.left<b.right && r.right>b.left;}).sort((x,y)=>rect(y).bottom-rect(x).bottom)[0],'caption');
    put(near.filter(e=>{const r=first(e); return r.left>=b.right-1 && r.left-b.right<=40 && Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>0;}).sort((x,y)=>rect(x).left-rect(y).left)[0],'unit');
    put(plain.filter(e=>text(e).length>3 && (text(e)===name || text(e).endsWith('…') && name.startsWith(text(e).slice(0,-1)))).sort((x,y)=>rect(x).top-rect(y).top)[0],'title');
    const copies = said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(k=>text(k)===said)) : [];
    const under = copies.filter(e => { const r=words(e); return r.top>=b.bottom-1 && r.top-b.bottom<=90 && r.left<b.right && r.right>b.left; }).sort((x,y)=>rect(x).top-rect(y).top)[0];
    const far = e => Math.abs(rect(e).top-s.top), atSave = copies.filter(e=>e!==under).sort((x,y)=>far(x)-far(y))[0];
    put(under,'under'); put(atSave,'atsave');
    return { under:!!under, atSave:!!atSave, copies:copies.length }; })()`) as any;
}
async function shapeOf(c: Part): Promise<Shape> {
  await settle(c.page);
  await find(c, "");
  const got = await c.page.evaluate(`(() => { ${TOOLS} const b=rect(by('box')), s=rect(by('save')), u=by('unit'), r=u && first(u);
    return { save:[s.width,s.height], box:[b.width,b.height], unit:u && {words:text(u),lines:0,left:r.left-b.right,top:r.top-b.top}, settings:[...document.querySelectorAll('input,select,textarea')].filter(drawn).length }; })()`) as Shape;
  if (got.unit) got.unit.lines = await lineCount(mark(c.page, "unit"));
  return got;
}
/** "" = whole. Words that go on on a second line are held line by line: the frame around both lines also holds the box beside them. */
const why = async (it: Locator) => {
  const cut = await it.count() ? await notWhole(it) : "";
  let by = cut ? JSON.parse(cut).by as string[] : [];
  if (by.length && by.every(one => one.startsWith("covered by "))) by = await it.evaluate((e: any, old) => {
    const all = [...e.getClientRects()], now: string[] = [];
    if (all.length < 2) return old;
    for (const r of all) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = e.ownerDocument.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) now.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing"));
    }
    return now;
  }, by);
  return [...new Set(by)].join("; ");
};
const outside = (page: Page, all: string[]) => page.evaluate(`${q(all)}.filter(n => { const e=document.querySelector('[data-t277='+n+']'); if (!e) return true; const r=e.getBoundingClientRect(); return r.top<0 || r.left<0 || r.bottom>innerHeight || r.right>innerWidth; })`) as Promise<string[]>;

/** The eight rules on Partner. Without a sentence: what is wrong before the refusal. */
async function measure(c: Part, said: string, was: Shape): Promise<Finding[]> {
  const { page } = c, now = await shapeOf(c), seen = await find(c, said), small = page.viewportSize()!.width < 900;
  const found = await page.evaluate(`(() => { ${TOOLS}
    const out=[], say=(rule,says)=>out.push({rule,says}), said=${q(said)}, small=${small}, name=${q(BOX)}, box=by('box'), save=by('save'), b=rect(box), S=rect(save), unit=by('unit');
    const n=captions(name).length; if (n!==1) say('One place',name+' stands there '+n+' times');
    if (!n) say('Minimal','the common setting '+name+' does not stand open');
    const s=getComputedStyle(box);
    if (!box.matches('input[type=text],input[type=number],input:not([type])') || s.backgroundColor!=='rgb(255, 255, 255)' || b.height>44) say('Controls',name+' is '+box.tagName+' '+box.type+' '+s.backgroundColor+' '+b.height+' px high instead of one white text box on one line');
    if (box.scrollWidth>box.clientWidth+1) say('Controls','the amount is cut in its box');
    const called=text(by('caption')||box).replace(/\\s*\\*$/,'');
    if (called.toLowerCase()!==name.toLowerCase()) say('Clear','the line speaks of '+name+', the box is called '+(called||'nothing'));
    if (called.split(' ').length>3) say('Words','the label '+called+' has more than three words');
    const heard=(box.getAttribute('aria-label')||box.labels?.[0]?.textContent||'').trim(); if (!heard.toLowerCase().startsWith(name.toLowerCase())) say('Clear','a screen reader calls the box '+(heard||'nothing'));
    for (const e of plain.filter(e=>!e.closest('button,select') && text(e) && text(e)!=='*' && (e.closest('[role=alert],.form-error') || isRed(e)))) if (text(e)!==said) say('Words','other words of refusal stand there: '+text(e).slice(0,160));
    const odd=text(document.body).match(/could not save[^.]*\\.?|validation failed|clickout_meta_value.{0,40}|must be a positive number/i);
    if (odd) say('Words','the page says '+odd[0]);
    if (text(save)!=='Save') say('Words','SAVE is called '+text(save));
    const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth); if (wide>innerWidth+1) say('Phone and computer','the page is '+wide+' px wide in a window of '+innerWidth);
    if (!unit) say('Layout','no unit stands beside the box');
    if (!said) return out;
    if (said.split(' ').length>12) say('Words','the line has more than twelve words');
    for (const [which,where] of ${q(LINES)}) { const e=by(which);
      if (!e) { say('Layout','no line '+where+': '+said); continue; }
      const s=getComputedStyle(e), r=words(e);
      if (s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the line '+where+' in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      for (let p=e; p && text(p)===said; p=p.parentElement) { const g=getComputedStyle(p); if (g.backgroundColor!=='rgba(0, 0, 0, 0)' || g.backgroundImage!=='none') say('Look','the line '+where+' has a ground: '+g.backgroundColor); }
      if (r.left<-1 || r.right>innerWidth+1) say('Phone and computer','the line '+where+' ends outside the window: '+r.left+' to '+r.right); }
    const u=by('under'); if (u) { const gap=words(u).top-Math.max(b.bottom, unit ? words(unit).bottom : 0);
      if (gap<0) say('Layout','the line under the box lies '+(-gap)+' px over the unit beside it'); else if (gap>16) say('Layout','the line under the box stands '+gap+' px under the box and its unit'); }
    const e=by('atsave'); if (e) { const r=words(e), over=Math.min(r.bottom,S.bottom)-Math.max(r.top,S.top);
      if (small || over<2 || r.right>S.left+1) {
        if (r.top<S.bottom-1) say('Layout','the line at SAVE has no row of its own: line '+r.left+' to '+r.right+' at '+r.top+' to '+r.bottom+', SAVE from '+S.left+' at '+S.top+' to '+S.bottom);
        else if (r.top-S.bottom>40) say('Layout','the line at SAVE stands '+(r.top-S.bottom)+' px under it');
        let head=save; while (head && !head.contains(e)) head=head.parentElement;
        const mates=[...(head||document.body).querySelectorAll('button,a,input,select,summary')].filter(o=>drawn(o) && !o.contains(e) && !e.contains(o) && o!==save && Math.min(r.bottom,rect(o).bottom)-Math.max(r.top,rect(o).top)>2);
        if (mates.length) say('Layout','the line at SAVE has other things on its row: '+mates.map(o=>text(o)||o.tagName).join(', ')); } }
    return out; })()`) as Finding[];
  const say = (rule: string, says: string) => { found.push({ rule, says }); }, off = (x: number, y: number) => Math.abs(x - y) > 1;
  if (seen.copies > 2) say("Layout", `the line stands there ${seen.copies} times instead of twice`);
  if (off(now.save[0], was.save[0]) || off(now.save[1], was.save[1])) say("Phone and computer", `SAVE is ${now.save.join(" x ")} instead of ${was.save.join(" x ")} without the line`);
  if (off(now.box[0], was.box[0]) || off(now.box[1], was.box[1])) say("Phone and computer", `the box is ${now.box.join(" x ")} instead of ${was.box.join(" x ")} without the line`);
  if (now.unit && was.unit && (now.unit.lines !== was.unit.lines || off(now.unit.left, was.unit.left) || off(now.unit.top, was.unit.top))) say("Layout", `the unit beside the box moved: ${q(now.unit)} instead of ${q(was.unit)}`);
  if (now.settings < was.settings) say("Minimal", `${now.settings} settings in sight instead of ${was.settings}`);
  const rows = await lineCount(mark(page, "save"));
  if (rows !== 1) say("Phone and computer", `SAVE stands on ${rows} lines`);
  const most = small ? 2 : 1;
  if (said) for (const [which, where] of LINES) if (await mark(page, which).count()) {
    const n = await lineCount(mark(page, which));
    if (n > most) say("Phone and computer", `the line ${where} stands on ${n} lines instead of ${most}`);
  }
  // Only now anything is scrolled.
  for (const [which, what] of [["box", "the box"], ["caption", "the box's name"], ["unit", "the unit"], ["save", "SAVE"], ["title", "the offer's name"], ...LINES.map(([one, where]) => [one, "the line " + where] as const)] as const) {
    const it = mark(page, which);
    if (!await it.count()) { if (which === "caption" || which === "title") say("Look", `${what} is not there`); continue; }
    await middle(it);
    const cut = await why(it);
    // T303 lets the name yield space to the refusal, retaining its full title.
    if (which === "title") {
      if (await it.getAttribute("title") !== c.name) say("Look", "the offer's title does not give its full name");
      if (cut === "its own words are cut" && await it.evaluate((e: any) =>
        e.ownerDocument.defaultView.getComputedStyle(e).textOverflow === "ellipsis" &&
        e.scrollWidth > e.clientWidth && e.scrollHeight <= e.clientHeight)) continue;
    }
    if (cut) say("Look", `${what} is not whole: ${cut}`);
  }
  return found;
}

// ---- planted faults: everything put in is taken out again by OUT
// T312 restores the live status on mutation. Substitute an identical
// element with the bad prefix, then put the untouched live node back.
const PREFIX = `const prefixRefusal=e=>{
  const copy=e.cloneNode(true);
  copy.textContent='Could not save: '+e.textContent;
  e.replaceWith(copy);
  undo.push(()=>copy.replaceWith(e));
};`;
const IN = `${PREFIX}
const by=n=>document.querySelector('[data-t277='+n+']'), box=by('box'), save=by('save'), undo=window.__t277dUndo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  const all=(e,o)=>{for (const k in o) hard(e,k,o[k]);}, reword=(e,t)=>{const old=[...e.childNodes]; undo.push(()=>e.replaceChildren(...old)); e.replaceChildren(t);};
  const down=(e,px)=>all(e,{display:'block',transform:'translateY('+px+'px)'}), top=e=>{const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().top;};`;
const OUT = "(async () => { for (const back of (window.__t277dUndo||[]).reverse()) { back(); await new Promise(done => setTimeout(done, 30)); } window.__t277dUndo = []; })()";
const FAULTS: [rule: string, what: string, says: RegExp, put: string][] = [
  ["Layout", "the line at SAVE hidden", /no line at SAVE/, "hard(by('atsave'),'display','none')"],
  ["Layout", "the line under the box 50 px lower", /px under the box and its unit/, "down(by('under'),50)"],
  ["Layout", "the unit 60 px lower", /no unit stands beside the box|the unit beside the box moved/, "down(by('unit'),60)"],
  ["Layout", "the line at SAVE over SAVE's row (at 1280: 60 px under it)", /no row of its own|px under it/, "const e=by('atsave'), s=save.getBoundingClientRect(); down(e, innerWidth<900 ? s.top-top(e) : s.bottom+60-top(e))"],
  ["One place", "a second Fixed value per click", /stands there 2 times/, "const e=document.createElement('div'); e.textContent='Fixed value'; let g=by('caption'); while (!g.contains(box)) g=g.parentElement; g.after(e); undo.push(()=>e.remove())"],
  ["Words", "Could not save at SAVE", /could not save/i, "const e=by('atsave'); prefixRefusal(e)"],
  ["Controls", "the box as a slider", /is INPUT range/, "const t=box.type, v=box.value; undo.push(()=>{box.type=t; box.value=v}); box.type='range'"],
  ["Look", "the line under the box in magenta", /under the box in rgb\(255, 0, 255\)/, "hard(by('under'),'color','#ff00ff')"],
  ["Look", "the line under the box on a pink ground", /under the box has a ground/, "hard(by('under'),'background','#ffe0e0')"],
  ["Look", "the line at SAVE at 17 px", /at SAVE in .* 17px/, "hard(by('atsave'),'font-size','17px')"],
  ["Look", "the line at SAVE cut", /the line at SAVE is not whole/, "all(by('atsave'),{display:'block',width:'60px','max-width':'60px','min-width':'0',flex:'none',overflow:'hidden','white-space':'nowrap'})"],
  ["Look", "the line under the box over the unit's last line", /the unit is not whole: covered by/, "const e=by('under'), u=[...by('unit').getClientRects()].pop(), r=document.createRange(); r.selectNodeContents(e); const w=r.getBoundingClientRect(); all(e,{display:'block',transform:'translate('+(u.left-w.left)+'px,'+(u.top-w.top)+'px)'})"],
  ["Minimal", "the fold closed", /does not stand open/, "const d=box.closest('details'); if (d) { undo.push(()=>{d.open=true}); d.open=false; } else { let g=by('caption'); while (!g.contains(box)) g=g.parentElement; hard(g,'display','none'); }"],
  ["Clear", "the box under another name", /the box is called Amount/i, "const w=document.createTreeWalker(by('caption'),4); let n; while ((n=w.nextNode()) && !n.data.trim()); const old=n.data; undo.push(()=>{n.data=old}); n.data='Amount'"],
  ["Phone and computer", "the line under the box in a narrow column", /under the box stands on/, "all(by('under'),{display:'block',width:'60px','white-space':'normal'})"],
  ["Phone and computer", "SAVE on two lines", /SAVE stands on [2-9] lines/, "all(save,{width:'26px','min-width':'0','max-width':'26px',padding:'0','white-space':'normal','word-break':'break-all'})"],
  ["Phone and computer", "the box 40 px wide", /the box is 40/, "all(box,{width:'40px','min-width':'0','max-width':'40px',flex:'none'})"],
  ["Phone and computer", "a row wider than the window", /px wide in a window/, "const e=document.createElement('div'); e.style.cssText='position:absolute;top:0;left:0;height:4px;width:'+(innerWidth+200)+'px'; document.body.append(e); undo.push(()=>e.remove())"],
];
/** Every fault, one after the other: the same measurement has to see it with its own message, and everything has to measure as before after the undo. */
async function planted(c: Part, said: string, was: Shape, screen: string): Promise<string[]> {
  const { page } = c, width = page.viewportSize()!.width, bad: string[] = [];
  const now = await find(c, said);
  if (!now.under || !now.atSave) return ["SET-UP: planted faults not proven, the two lines do not stand there"];
  await c.box.evaluate((e: any) => e.setAttribute("data-t277-held", ""));
  const held: Part = { ...c, box: page.locator("[data-t277-held]").first() };
  const all = async () => (await measure(held, said, was)).map(key), old = await all();
  print(`T277 | planted | ${width} | before the first one: ${old.length ? q(old) : "clean"}`);
  for (const [rule, what, says, code] of FAULTS) {
    await find(held, said);
    const hurt = await page.evaluate(`(() => { ${IN} try { ${code}; return ''; } catch (error) { return String(error); } })()`);
    if (hurt) print(`T277 | planted | ${width} | ${rule}: ${what} | could not be put in: ${hurt}`);
    await settle(page);
    const news = (await all()).filter(one => !old.includes(one)), red = news.find(one => one.startsWith(rule + ": ") && says.test(one))?.slice(rule.length + 2);
    if (red) noteBreak(rule, `${screen} ${width} ${what}`, red); else bad.push(`not noticed: ${rule}, ${what}; ${hurt ? "not put in: " + hurt : "new were " + q(news)}, before it ${q(old)}`);
    print(`T277 | planted | ${width} | ${rule}: ${what} | ${red ? "red: " + red : "NOT NOTICED: " + q(news)}`);
    await page.evaluate(OUT);
    await settle(page);
    const back = await all(), odd = [...back.filter(one => !old.includes(one)), ...old.filter(one => !back.includes(one)).map(one => "gone: " + one)];
    if (odd.length) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(odd)}`];
  }
  return bad;
}

/** One refused value on Partner of an offer with a long name: old faults told, the landing, two pictures (the box; the top of the page), the measures, the planted faults. */
export async function refusedClick(l: Lead, name: string, typed: string, said: string, screen: string): Promise<string[]> {
  const { page } = l, c: Part = { page, box: clickInput(page), save: saveButton(page).first(), name };
  await rename(l, name);
  await showClick(l);
  await typeIn(page, c.box, typed);
  const was = await shapeOf(c), before = await measure(c, "", was);
  tellOld(`${screen} ${l.width}`, before);
  print(`T277 | ${screen} | ${l.width} | before the refusal ${q(was)}`);
  await middle(c.box);
  await c.box.focus();
  const t = await press(l, c.box, typed, said), findings = [tell(l, "design " + screen, t, said, stopFaults(t, said))];
  // As the page stands right after the press, nothing scrolled by the test.
  await still(c.box);
  const seen = await find(c, said);
  for (const [which, what] of [["box", "the box"], ["caption", "its name"], ["unit", "its unit"], ["under", "the line under it"]]) { const cut = await why(mark(page, which!)); if (cut) findings.push(`landing, before any scrolling: ${what}: ${cut}`); }
  await shot(page, screen);
  findings.push(...(await outside(page, ["box", "caption", "unit", "under"])).map(which => `picture ${screen}: ${which} is not in it`));
  await mark(page, "save").evaluate((e: any) => { for (let up = e; up; up = up.parentElement) up.scrollTop = 0; e.ownerDocument.defaultView.scrollTo(0, 0); });
  await still(c.save);
  await shot(page, screen + "-top");
  findings.push(...(await outside(page, ["save", "atsave", "title"])).map(which => `picture ${screen}-top: ${which} is not in it`));
  const after = await measure(c, said, was);
  const places = await page.evaluate(`(() => { ${TOOLS} return ['caption','box','unit','under','save','atsave','title'].map(n=>{ const e=by(n); if (!e) return n+' MISSING'; const r=n==='box'||n==='save'?rect(e):words(e), y=scrollY; return n+' '+[r.left,r.right,r.top+y,r.bottom+y].map(v=>Math.round(v*10)/10).join(' ')+(n==='box'?'':' '+text(e).slice(0,70)); }); })()`);
  print(`T277 | ${screen} | ${l.width} | places (left right top bottom) ${q(places)}`);
  findings.push(...fresher(before, after));
  // A version that doesn't stop is red by the findings above; the measures are still proven, on right lines of the test's own.
  if (!seen.under || !seen.atSave) { print(`T277 | planted | ${l.width} | on lines of the test's own`); await standRight(l, typed, said); }
  findings.push(...await planted(c, said, was, screen));
  return findings;
}

const ROW_IN = `const by=n=>document.querySelector('[data-t270='+n+']'), box=by('box'), undo=window.__t277undo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  ${PREFIX}
  const quiet=()=>{const hush=e=>e.stopImmediatePropagation(), kinds=['blur','focusout','focus','focusin','change','toggle']; for (const k of kinds) window.addEventListener(k,hush,true);
    undo.push(()=>{for (const k of kinds) window.removeEventListener(k,hush,true)}); undo.push(()=>box.focus({preventScroll:true}));};
  const button=()=>[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility());`;
const ROW_OUT = "(async () => { for (const back of window.__t277undo.reverse()) { back(); await new Promise(done => setTimeout(done, 30)); } window.__t277undo = []; })()";
const STOPS = (said: string): [what: string, words: RegExp, put: string][] => [
  ["the line under the box gone", /no line under the box/, "hard(by('under'),'display','none')"],
  ["the line at SAVE gone", /no line at SAVE/, "hard(by('save'),'display','none')"],
  ["“Could not save: ” before the line at SAVE", /Could not save/, `prefixRefusal(by('save'))`],
  ["the focus elsewhere", /no focus/, "quiet(); box.blur()"],
  ["SAVE closed though the value is refused", /SAVE is closed/, "const b=button(); undo.push(()=>{b.disabled=false}); b.disabled=true"],
  ["the fold closed", /not in sight/, "quiet(); const d=box.closest('details'); if (d) { undo.push(()=>{d.open=true}); d.open=false; } else hard(box.parentElement,'display','none')"],
  ["the refusal of Fixed price (bid) under the box too", /another refusal stands there too/, `const e=by('under').cloneNode(true); e.removeAttribute('data-t270'); e.textContent='${PRICE_BOX}: enter a price like 1299.00.'; by('under').after(e); undo.push(()=>e.remove())`],
];
/** Each fault must be seen by the very judges of the rows; what they did not see comes back. t = a press of `typed` that should have stopped. */
export async function plantedFaults(l: Lead, t: Trial, said: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], own = stopFaults(t, said).length > 0;
  if (own) await standRight(l, t.typed, said);
  await clickInput(page).evaluate((e: any) => e.setAttribute("data-t277-mine", ""));
  const at = page.locator("[data-t277-mine]"), before = await stored(l), text = () => page.locator("body").innerText();
  const now = async (count = l.sent.length) => stopFaults(await state(l, t.typed, said, count, before, at), said);
  const seen = (what: string, words: RegExp, all: string[]) => {
    const hit = all.find(one => words.test(one));
    print(`T277 | planted | ${l.width} | ${what} | ${hit ? "red: " + hit.slice(0, 200) : "NOT NOTICED: " + q(all)}`);
    if (!hit) bad.push(`not noticed: ${what}; the judge said ${q(all)}`);
  };
  const clean = await now(), words = await text();
  print(`T277 | planted | ${l.width} | on ${own ? "lines of the test's own" : "the page's own lines"} | ${clean.length ? q(clean) : "clean"}`);
  if (clean.length) return ["SET-UP: nothing clean to plant in: " + q(clean)];
  for (const [what, hit, code] of STOPS(said)) {
    await page.evaluate(`(() => { ${ROW_IN} ${code}; })()`);
    seen(what, hit, await now());
    await page.evaluate(ROW_OUT);
    await middle(at);
    const back = await now();
    if (back.length || await text() !== words) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  const count = l.sent.length;
  await write(l, { clickout_meta_value: CLICK + 1 });
  const wrote = await now(count);
  seen("a request although it stopped", /1 requests instead of none/, wrote);
  seen("another value stored although it stopped", /Fixed value per click 8.5 instead of/, wrote);
  // The judge of a right SAVE; a dot is taken by every version.
  await reload(l, CLICK + 1);
  await typeIn(page, clickInput(page), "29.99");
  const first = l.sent.length, good = await press(l, clickInput(page), "29.99", ""), wrong = savedFaults(good, PRICE, 29.99);
  if (wrong.length) return [...bad, "SET-UP: 29.99 is not stored: " + q(wrong)];
  seen("an emptied value still stored", /29.99 instead of none/, savedFaults(good, PRICE, null));
  await write(l, { clickout_meta_value: 2999 });
  seen("a wrong amount stored, 100 times too much", /per click 2999 instead of 29.99/, savedFaults(await state(l, "29.99", "", first, good.before, clickInput(page)), PRICE, 29.99));
  await reload(l, 2999);
  seen("another amount in the box", /shows "2999" instead of 29.99/, await boxFaults(l, 29.99));
  await typeIn(page, clickInput(page), "19.99");
  // T327 retries stale writes. Plant the extra request after the real
  // Save so the fixture cannot change the revision under that Save.
  const start = l.sent.length;
  const one = await press(l, clickInput(page), "19.99", "");
  if (one.requests !== 1) return [...bad, "SET-UP: expected one Save before planting, saw " + one.requests];
  await write(l, { static_bid_value: PRICE });
  const two = await state(l, "19.99", "", start, one.before, clickInput(page));
  seen("a second request", /2 requests instead of one/, savedFaults(two, PRICE, 19.99));
  await showCard(l);
  const wide = await widthOf(cardBox(page));
  await cardBox(page).evaluate((e: any) => { e.style.setProperty("min-width", "0", "important"); e.style.setProperty("width", "60px", "important"); e.style.setProperty("flex", "none", "important"); });
  await still(cardBox(page));
  seen("Fixed price (bid) narrower", /px wide beside its red line/, widthFaults(wide, await widthOf(cardBox(page))));
  return bad;
}
