import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { noteBreak, picture } from "./cms-design";
import { print } from "./dyn-t244-offer";
import { startWorld, enter, until, type World } from "./dyn-t133-page";

// T325, own: the design of the lines, the question and the two Saves this task draws. Written from the order's page and the manager's decisions alone.
// Things are found by the words one sees; a class or mark only where an older test already names it. What stood on the screens before is told, never red.
export const ELSEWHERE = "Changed in another window. Copy your change, reload, then save again.";
export const TITLE = "Leave without saving?", BODY = "Your changes here are not saved.";
const q = (v: unknown) => JSON.stringify(v), RED = "rgb(192, 57, 43)";

const EYES = `const flat=t=>(t||'').replace(/\\s+/g,' ').trim(), rect=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e), px=v=>Math.round(parseFloat(v)*10)/10;
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>1 && rect(e).height>1 && css(e).clipPath!=='inset(50%)';
  const own=e=>flat([...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ')), text=e=>flat(e.innerText);
  const every=[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option,template') && drawn(e)), plain=every.filter(own);
  const press=every.filter(e=>e.matches('button,a,summary,[role=tab],[role=menuitem]')), named=n=>press.filter(e=>text(e)===n);
  const lines=w=>{ const all=every.filter(e=>text(e)===w); return all.filter(e=>!all.some(o=>o!==e && e.contains(o))); };
  const rows=e=>{ const g=document.createRange(), out=[]; g.selectNodeContents(e); for (const b of g.getClientRects()) if (b.width>0 && !out.some(o=>Math.min(o.bottom,b.bottom)-Math.max(o.top,b.top)>=1)) out.push(b); return out; };
  const ink=e=>{ const g=document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
  const saves=()=>named('Save').sort((a,b)=>rect(a).top-rect(b).top);
  const menu=e=>{ for (let m=e; m && m!==document.body; m=m.parentElement) { const r=rect(m); if (r.left<=0 && r.width>=40 && r.width<=320 && r.width<innerWidth/2 && r.height>=innerHeight*.8) return true; } return false; };
  const whole=e=>{ const r=rect(e), by=[]; if (r.left<-1 || r.right>innerWidth+1) by.push('runs out of the window at the side'); if (r.top<-1 || r.bottom>innerHeight+1) by.push('is not whole in the window ('+px(r.top)+' to '+px(r.bottom)+' of '+innerHeight+')');
    if (e.clientWidth && e.scrollWidth>e.clientWidth+1) by.push('is cut');
    if (!by.length) for (const x of [r.left+4,(r.left+r.right)/2,r.right-4]) for (const y of [r.top+3,(r.top+r.bottom)/2,r.bottom-3]) { const hit=document.elementFromPoint(x,y); if (!hit || !e.contains(hit) && !hit.contains(e)) by.push('is covered by '+(hit ? (menu(hit) ? 'the side menu, ' : '')+(text(hit)||hit.tagName).slice(0,30) : 'nothing')); }
    return [...new Set(by)]; };`;
const inPage = <T>(p: Page, code: string) => p.evaluate(`(() => { ${EYES} ${code} })()`) as Promise<T>;

export interface Box { x: number; y: number; w: number; h: number }
/** What a screen is held against. */
export interface Want {
  /** The line this task draws, word for word. */ line?: string; /** The press the line stands with. */ at?: string;
  /** The line has to be whole in the window as it stands. */ inWindow?: boolean;
  /** Save on top and the lower Save before the press. */ saves?: { top: Box; lower: Box };
  /** The word the line has to hold, and one it may not. */ names?: string; never?: string[];
  question?: boolean; funnel?: boolean;
  /** The line has the look of an older task: only its words, whole, once and in sight are asked; the rest is told in old.txt, under this name. */ older?: string;
  /** The line has to be red and 4 px over what stands under it, also where its look is older. */ over?: boolean;
  /** Decision 23: at 900 and 1024 the CMS's side menu over the line is told, not red. */ menuKnown?: boolean;
}

/** All rules on what this task draws. Each finding: "Rule: what was seen". */
const rules = (p: Page, want: Want) => inPage<string[]>(p, `const W=${q(want)}, out=[], say=(r,t)=>out.push(r+': '+t);
  for (const [n,e] of [['html',document.documentElement],['body',document.body]]) if (e.scrollWidth>innerWidth+1) say('Phone and computer','the page scrolls sideways ('+n+' '+e.scrollWidth+' of '+innerWidth+')');
  const L=W.line ? lines(W.line) : [], l=L[0], seen=b=>W.inWindow || !/not whole in the window/.test(b);
  if (W.line && !l) say('Words','the line is not there: '+W.line);
  if (L.length>1) say('One place','the line stands '+L.length+' times');
  if (l) {
    const s=css(l), r=rect(l), k=ink(l), n=rows(l).length, most=innerWidth<=390 ? 2 : 1, lefts=rows(l).map(b=>px(b.left));
    /* Not refused, only waiting for a Save: brown like every warning (DESIGN.md); red says a refusal. */ const wanted=/^Unsaved/.test(text(l))?'rgb(138, 90, 0)':'${RED}'; if (s.color!==wanted) say('Look','the line is '+s.color+' instead of '+wanted);
    if (s.fontSize!=='11.5px' || s.fontWeight!=='600') say('Look','the line in '+s.fontSize+'/'+s.fontWeight+' instead of 11.5px/600');
    if (!/^"?Inter/.test(s.fontFamily)) say('Look','the line in '+s.fontFamily.slice(0,30));
    if (!/, 0\\)$/.test(s.backgroundColor) && s.backgroundColor!=='rgb(255, 255, 255)') say('Look','the line has a ground of its own '+s.backgroundColor);
    if (n>most) say('Minimal','the line takes '+n+' rows, at most '+most);
    for (const b of whole(l).filter(seen)) say('Phone and computer','the line '+b);
    if (Math.max(...lefts)-Math.min(...lefts)>1) say('Layout','the rows of the line start at '+lefts.join(' and '));
    const more=plain.filter(e=>!l.contains(e) && !e.contains(l) && css(e).color==='${RED}' && own(e).split(' ').length>3).map(own); if (more.length) say('Words','more red sentences: '+more.slice(0,3).join(' / '));
    if (W.names && !W.line.includes(W.names)) say('Words','the line does not name '+W.names);
    for (const n of W.never||[]) if (W.line.includes(n)) say('Words','the line speaks of '+n);
    if (W.at) {
      const b=named(W.at).sort((a,c)=>Math.abs(rect(a).top-r.top)-Math.abs(rect(c).top-r.top))[0];
      if (!b) say('Layout','no press '+W.at); else {
        // Decision 17: 4 px under the button itself at 390, under the row of buttons at 1280, one of the two between.
        const o=rect(b), room=b.closest('.lg-qpanel')||document.body, others=press.filter(e=>e!==b && !e.contains(b) && !b.contains(e) && room.contains(e)), row=others.map(rect).filter(c=>Math.min(c.bottom,o.bottom)-Math.max(c.top,o.top)>4 && c.height<=o.height*1.5);
        const under=Math.max(o.bottom,...row.map(c=>c.bottom)), floors=innerWidth<=390 ? [o.bottom] : innerWidth>=1280 ? [under] : [o.bottom,under], right=f=>Math.abs(r.top-f-4)<=1 || Math.abs(k.top-f-4)<=1;
        if (!floors.some(right)) say('Layout','the line stands '+px(r.top-floors[0])+' px under '+(innerWidth>=1280 ? 'the row of ' : '')+W.at+', right is 4');
        const next=others.filter(e=>rect(e).top>=o.bottom-1).sort((a,c)=>rect(a).top-rect(c).top)[0];
        if (next && rect(next).top<r.bottom-1) say('Layout','the line is not before the next button '+text(next).slice(0,30));
        const near=plain.filter(e=>!l.contains(e) && !e.contains(l) && Math.abs(rect(e).top-r.top)<260).map(e=>ink(e).left).concat([o.left]);
        if (!near.some(x=>Math.abs(x-k.left)<=1.5)) say('Layout','the line starts at '+px(k.left)+', nothing near it does');
        for (const t of whole(b).filter(seen)) say('Phone and computer',W.at+' '+t);
      }
    }
  }
  if (l && W.over) {
    const r=rect(l), k=ink(l), n=every.filter(e=>!l.contains(e) && !e.contains(l) && !menu(e) && (own(e) || e.matches('input,select,textarea,button'))).map(e=>[e,rect(e)]).filter(([,b])=>b.top>r.top+2 && b.bottom>r.bottom && b.left<r.right && b.right>r.left).sort((a,b)=>a[1].top-b[1].top)[0];
    if (!n) say('Layout','nothing stands under the line'); else if (![r,k].some(o=>Math.abs(n[1].top-o.bottom-4)<=1)) say('Layout','the line stands '+px(n[1].top-r.bottom)+' px over '+(text(n[0])||n[0].name||n[0].tagName).slice(0,30)+', right is 4');
  }
  if (W.saves) {
    const S=saves(), low=S.length>1 ? S[S.length-1] : undefined;
    for (const [n,e,was] of [['Save on top',S[0],W.saves.top],['the lower Save',low,W.saves.lower]]) { if (!e) { say('Controls',n+' is not there'); continue; } const r=rect(e); if (Math.abs(r.width-was.w)>1 || Math.abs(r.height-was.h)>1) say('Controls',n+' is '+px(r.width)+' by '+px(r.height)+', before the press '+px(was.w)+' by '+px(was.h)); }
    if (S[0]) { const r=rect(S[0]); if (Math.abs(r.left-W.saves.top.x)>1 || Math.abs(r.top-W.saves.top.y)>1) say('Layout','Save on top moved to '+px(r.left)+','+px(r.top)+' from '+px(W.saves.top.x)+','+px(W.saves.top.y)); }
    if (low) for (const x of whole(low)) say('Minimal','the lower Save '+x);
    if (plain.some(e=>/Connectors/.test(own(e)))) say('Words','the word Connectors stands on the page');
    if (lines('Saved.').length) say('Clear','the page says Saved. while connections are open');
  }
  if (W.funnel) {
    const got=['Screens','Look','Logic','Data','Launch'].map(n=>named(n)[0]).filter(Boolean);
    if (got.length!==5) say('Funnel editor','the tabs are '+got.map(text).join(', ')); else if (got.some((e,i)=>i && rect(e).left<=rect(got[i-1]).left || Math.abs(rect(e).top-rect(got[0]).top)>2)) say('Funnel editor','the five tabs are not in one row, in their order');
    for (const n of ['Publish','Save']) if (!named(n).length) say('Funnel editor','no '+n+' on top');
  }
  if (W.question) {
    const T=lines(${q(TITLE)}), B=lines(${q(BODY)}), go=named('Leave'), stay=named('Stay');
    if (T.length!==1) say('Words','the title stands '+T.length+' times: '+${q(TITLE)}); if (B.length!==1) say('Words','the sentence stands '+B.length+' times: '+${q(BODY)});
    if (go.length!==1 || stay.length!==1) say('Controls','Leave stands '+go.length+' times, Stay '+stay.length+' times');
    if (go[0] && stay[0]) {
      const a=rect(go[0]), b=rect(stay[0]), gap=Math.max(a.left-b.right,b.left-a.right); let box=go[0].parentElement; while (box && !(box.contains(stay[0]) && (!T[0]||box.contains(T[0])) && parseFloat(css(box).borderTopLeftRadius)>=6)) box=box.parentElement;
      if (Math.abs(a.top-b.top)>1 || Math.abs(a.height-b.height)>1) say('Controls','Leave and Stay are not one row of one height'); else if (gap<4 || gap>8.5) say('Layout','Leave and Stay stand '+px(gap)+' px apart, right is 4 to 8');
      for (const [n,e] of [['Leave',go[0]],['Stay',stay[0]]]) { const s=css(e); if (s.fontSize!=='11.5px'||s.fontWeight!=='600'||px(s.borderTopLeftRadius)!==7) say('Look',n+' in '+s.fontSize+'/'+s.fontWeight+', corners '+s.borderTopLeftRadius+' instead of 11.5px/600, 7px'); for (const x of whole(e)) say('Phone and computer',n+' '+x); }
      if (document.activeElement!==stay[0]) say('Clear','the focus is on '+(text(document.activeElement).slice(0,30)||document.activeElement.tagName)+' instead of Stay');
      if (!box) say('Look','no window round the question'); else { const r=rect(box); if (r.left<9 || r.right>innerWidth-9 || r.top<0 || r.bottom>innerHeight) say('Phone and computer','the window stands from '+px(r.left)+' to '+px(r.right)+' of '+innerWidth);
        const extra=press.filter(e=>box.contains(e) && !['Leave','Stay',''].includes(text(e))); if (extra.length) say('Controls','more to press in the window: '+extra.map(text).join(', ')); }
      if (T[0]&&B[0]) { if (Math.abs(ink(T[0]).left-ink(B[0]).left)>1.5) say('Layout','title and sentence start at '+px(ink(T[0]).left)+' and '+px(ink(B[0]).left)); for (const x of whole(B[0])) say('Phone and computer','the sentence '+x); }
    }
  }
  return [...new Set(out)];`);
const ASKED = /^(Words: the line|One place: |Phone and computer: |SET-UP)/;
export async function measure(p: Page, want: Want): Promise<string[]> {
  const all = await rules(p, want); if (!want.older) return all;
  const asked = (f: string) => ASKED.test(f) || !!want.over && /^(Look: the line is |Layout: (the line stands .* px over |nothing stands under the line))/.test(f);
  for (const f of all.filter(f => !asked(f))) old(want.older, wide(p), f);
  return all.filter(asked);
}

export const boxes = (p: Page) => inPage<Box[]>(p, "return saves().map(rect).map(r=>({x:r.left,y:r.top,w:r.width,h:r.height}));");
/** Every red or status sentence on the page. */
export const said = (p: Page) => inPage<string[]>(p, `return [...new Set(every.filter(e=>(e.matches('[role=alert],[role=status]') || own(e) && css(e).color==='${RED}') && text(e)).map(e=>text(e).slice(0,160)))].slice(0,8);`);

const dir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
const wide = (p: Page) => p.viewportSize()!.width;
export async function calm(p: Page) { await p.evaluate("document.fonts.ready.then(() => 1)"); await p.waitForTimeout(450); }
const kept: string[] = [];
/** What the picture's own check found since the last asking: told after every other rule, never before the picture is there. */
export const late = () => kept.splice(0);
export async function shoot(p: Page, screen: string) {
  await calm(p);
  try { await picture(p, screen); } catch (e) { const d = dir(); if (d) await p.screenshot({ path: join(d, `${screen}-${wide(p)}.png`) }); kept.push(`Look: ${screen}, the picture's own check: ${String((e as Error).message ?? e).slice(0, 300)}`); }
  print(`T325 | picture | ${screen}-${wide(p)} | the page says ${q(await said(p))}`);
}
/** The numbers of the line and of the presses round it, for the one who reads the last run. */
export async function places(p: Page, screen: string, line: string) {
  print(`T325 | places | ${screen} ${wide(p)} | ` + await inPage<string>(p, `const l=lines(${q(line)})[0]; if (!l) return 'no line'; const r=rect(l), w=b=>[b.left,b.top,b.right,b.bottom].map(px).join(','), s=css(l);
    return 'line '+w(r)+' words '+w(ink(l))+' '+s.color+' '+s.fontSize+'/'+s.fontWeight+' | '+press.concat(every.filter(e=>e.matches('input,select'))).filter(e=>!menu(e) && Math.abs(rect(e).top-r.top)<70).map(e=>(text(e)||e.name||e.tagName).slice(0,24)+' '+w(rect(e))).slice(0,10).join(' | ');`));
}
const told = new Set<string>();
export function old(screen: string, width: number, what: string) { const line = `T325 OLD ${what} | ${screen} ${width}`, d = dir(); if (told.has(line)) return; told.add(line); print(line); if (d) appendFileSync(join(d, "old.txt"), line + "\n"); }

/** Where words stand on the approved pictures (left edge, middle; read by eye, 3 px); what differs is told with its numbers. */
type Spot = [words: string, x: number, y: number];
const APPROVED: Record<string, Spot[]> = {
  "screens-actions-1280": [["Shared first page", 21, 146], ["East", 221, 148], ["West", 476, 148], ["2 versions", 616, 149], ["Settings", 688, 182], ["Rename", 688, 207], ["Make default", 688, 257], ["Move right", 688, 307], ["Theme", 688, 339], ["A/B", 688, 389], ["Delete", 688, 446], ["+ Funnel", 748, 143], ["Routing rules", 841, 146], ["+ Rule", 847, 172]],
  "screens-actions-390": [["Shared first page", 21, 146], ["East", 21, 282], ["West", 21, 421], ["2 versions", 282, 421], ["Settings", 244, 454], ["Make default", 244, 529], ["Move right", 244, 579], ["Theme", 244, 611], ["Delete", 244, 718], ["+ Funnel", 171, 554], ["Routing rules", 21, 596], ["+ Rule", 27, 622]],
  "screens-ab-1280": [["A/B this slot", 372, 342], ["Section", 372, 378], ["Share", 752, 378], ["Remove", 849, 404], ["+ Add arm", 385, 480], ["Total 100%", 372, 510], ["Use one section", 675, 552], ["Cancel", 796, 552]],
  "screens-ab-390": [["A/B this slot", 22, 314], ["Section", 22, 350], ["Share", 212, 350], ["Remove", 309, 376], ["+ Add arm", 35, 452], ["Total 100%", 22, 482], ["Use one section", 135, 524], ["Cancel", 256, 524]],
  "auction-1280": [["Leads split", 367, 85], ["Offer rules", 514, 85], ["Offers", 294, 128], ["Who goes where", 347, 128], ["Settings", 540, 128], ["List", 802, 128], ["Find offers to add", 286, 168], ["Vertical", 286, 229], ["Search", 299, 298], ["Offers in this split", 286, 331], ["Shares and caps at a glance", 286, 381], ["No offers in this split yet", 286, 401], ["← Traffic splits", 480, 437]],
  "auction-390": [["Leads split", 57, 79], ["Offer rules", 235, 79], ["Offers", 36, 122], ["Who goes where", 89, 122], ["Settings", 282, 122], ["List", 233, 148], ["Find offers to add", 28, 188], ["Vertical", 28, 249], ["Search", 41, 318], ["Offers in this split", 28, 351], ["Shares and caps at a glance", 28, 416], ["No offers in this split yet", 28, 437], ["← Traffic splits", 222, 473]],
};
export async function beside(p: Page, screen: string) {
  const width = wide(p), spots = APPROVED[`${screen}-${width}`] ?? [];
  const off = await inPage<string[]>(p, `const at=e=>{ const r=ink(e); return [px(r.left),px((r.top+r.bottom)/2)]; }, font=e=>css(e).fontSize+'/'+css(e).fontWeight;
    return ${q(spots)}.flatMap(([w,x,y])=>{ const far=e=>Math.hypot(at(e)[0]-x,at(e)[1]-y), same=f=>every.filter(e=>f(e).toLowerCase()===w.toLowerCase()).sort((a,b)=>far(a)-far(b))[0], n=same(text)||same(own);
      if (n) return Math.abs(at(n)[0]-x)>3 || Math.abs(at(n)[1]-y)>3 ? [w+': '+at(n).join(',')+' here in '+font(n)+', '+x+','+y+' approved'] : [];
      const by=plain.filter(e=>Math.abs(at(e)[1]-y)<8 && Math.abs(at(e)[0]-x)<60).sort((a,b)=>far(a)-far(b))[0];
      return [w+': at '+x+','+y+' approved, not here'+(by ? ', there stands '+text(by).slice(0,40)+' at '+at(by).join(',')+' in '+font(by) : '')]; });`);
  print(`T325 | beside the approved picture | ${screen} ${width} | ${spots.length} places, ${off.length} differ`);
  for (const one of off) old(screen, width, one);
}

// ---- planted faults, each heard with its own words and taken out again
const HANDS = `const undo=window.__t325=[], need=(e,n)=>{ if (!e) throw new Error('not there: '+n); return e; };
  const hard=(e,o)=>{ const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty('transition','none','important'); for (const k in o) e.style.setProperty(k,o[k],'important'); };
  const reword=(e,t)=>{ const w=document.createTreeWalker(e,4); let n; while ((n=w.nextNode()) && !n.data.trim()); const s=n.data; undo.push(()=>{n.data=s}); n.data=t; };
  const L=w=>need(lines(w)[0],'the line'), twin=e=>{ const n=e.cloneNode(true); n.removeAttribute('id'); e.after(n); undo.push(()=>n.remove()); };`;
export type Fault = [rule: string, what: string, says: RegExp, put: (line: string) => string];
export const LINE_FAULTS: Fault[] = [
  ["Layout", "the line 40 px lower", /^the line (stands|is) /, l => `hard(L(${q(l)}),{position:'relative',top:'40px'})`],
  ["One place", "the line a second time", /^the line stands 2 times/, l => `twin(L(${q(l)}))`],
  ["Words", "other words in the line", /^the line is not there/, l => `reword(L(${q(l)}),'Conflict 412.')`],
  ["Look", "the line at 10.5px/400", /^the line in 10\.5px\/400/, l => `hard(L(${q(l)}),{'font-size':'10.5px','font-weight':'400'})`],
  ["Look", "the line in magenta", /^the line is rgb\(255, 0, 255\)/, l => `hard(L(${q(l)}),{color:'#ff00ff'})`],
  ["Minimal", "the line in a narrow column", /^the line takes \d+ rows/, l => `hard(L(${q(l)}),{display:'inline-block','box-sizing':'border-box',width:'90px','min-width':'0','max-width':'90px','white-space':'normal'})`],
  ["Phone and computer", "a strip wider than the window", /^the page scrolls sideways/, () => "const n=document.createElement('div'); n.style.cssText='position:absolute;left:0;top:0;height:2px;width:'+(innerWidth+60)+'px'; document.body.append(n); for (const e of [document.documentElement,document.body]) hard(e,{'overflow-x':'visible'}); undo.push(()=>n.remove())"],
];
export const OVER_FAULTS: Fault[] = [["Layout", "the line 6 px higher", /^the line stands [\d.]+ px over /, l => `hard(L(${q(l)}),{position:'relative',top:'-6px'})`]];
export const SAVE_FAULTS: Fault[] = [
  ["Funnel editor", "the tab Logic is gone", /^the tabs are Screens, Look, Data, Launch/, () => "hard(need(named('Logic')[0],'Logic'),{display:'none'})"],
  ["Minimal", "the lower Save pushed out of the window", /^the lower Save is not whole in the window/, () => "hard(need(saves()[1] && saves().pop(),'the lower Save'),{position:'relative',top:innerHeight+'px'})"],
  ["Controls", "Save on top wider", /^Save on top is \d+/, () => "const e=need(saves()[0],'Save'); hard(e,{width:(rect(e).width+20)+'px','box-sizing':'border-box'})"],
];
export const QUESTION_FAULTS: Fault[] = [
  ["Words", "another title", /^the title stands 0 times/, () => `reword(L(${q(TITLE)}),'Are you sure?')`],
  ["Controls", "a second Leave", /^Leave stands 2 times/, () => "twin(need(named('Leave')[0],'Leave'))"],
  ["Clear", "the focus on Leave", /^the focus is on Leave/, () => "const was=document.activeElement; undo.push(()=>was.focus()); need(named('Leave')[0],'Leave').focus()"],
];
function noted(rule: string, on: string, heard: string) { const line = `${rule} | ${on} | red: ${heard}`, d = dir(), file = d ? join(d, "BROKEN.md") : ""; noteBreak(rule, on, heard); if (file && !(existsSync(file) && readFileSync(file, "utf8").includes(line))) appendFileSync(file, line + "\n"); }
export async function planted(p: Page, want: Want, screen: string, faults: Fault[]): Promise<string[]> {
  const bad: string[] = [], width = wide(p), was = await measure(p, want);
  if (was.some(f => /^Words: the line is not there/.test(f))) { print(`T325 | planted | ${screen} ${width} | none: the line this task draws isn't there`); return bad; }
  for (const [rule, what, says, put] of faults) {
    const no = await p.evaluate(`(() => { ${EYES} ${HANDS} try { ${put(want.line ?? "")}; return ''; } catch (e) { return String(e); } })()`) as string;
    const news = no ? [] : (await measure(p, want)).filter(o => !was.includes(o)), heard = news.find(o => o.startsWith(rule + ": ") && says.test(o.slice(rule.length + 2)))?.slice(rule.length + 2);
    if (heard) noted(rule, `PLANTED on ${screen} ${width}`, heard);
    else bad.push(`SET-UP: ${no ? "could not be put in" : "not noticed"}: ${rule}, ${what}: ${no || q(news.slice(0, 5))}`);
    print(`T325 | planted | ${screen} ${width} | ${rule}: ${what} | ${heard ? "red: " + heard : no || "NOT NOTICED " + q(news.slice(0, 5))}`);
    await p.evaluate("for (const back of (window.__t325||[]).reverse()) back(); window.__t325=[]");
    const now = await measure(p, want), odd = [...now.filter(o => !was.includes(o)), ...was.filter(o => !now.includes(o))];
    if (odd.length) return [...bad, `SET-UP: the planted fault "${what}" was not taken out: ${q(odd.slice(0, 5))}`];
  }
  return bad;
}
/** The sentence at the widths between; two rows are right under 900. */
export async function between(p: Page, want: Want, screen: string): Promise<string[]> {
  const size = p.viewportSize()!, out: string[] = [], { saves: _saves, ...rest } = want;
  for (const width of [641, 768, 900, 1024]) {
    await p.setViewportSize({ width, height: 900 }); await calm(p);
    let found = (await measure(p, rest)).filter(f => !(width < 900 && f.startsWith("Minimal: the line takes 2 rows")));
    if (want.menuKnown && width >= 900) { const known = (f: string) => f.startsWith("Phone and computer: the line is covered by the side menu"); for (const f of found.filter(known)) old(screen, width, f); found = found.filter(f => !known(f)); }
    print(`T325 | ${screen} ${width} | ${found.join("; ") || "ok"}`); out.push(...found.map(f => `${f} (at ${width})`));
  }
  await p.setViewportSize(size); await calm(p); return out;
}

// ---- the lower edge of the event plan's table (decision 22), read from the drawn dots
interface Edge { left: number; right: number; edge: number; inner: number; tall: number; goesOn: boolean; at: number; cut: [string, number][]; last: number }
const LINE = [225, 230, 238]; // #E1E6EE
const edgeAt = (p: Page, end: boolean) => inPage<Edge | null>(p, `const m=every.find(e=>e.matches('[data-l11-moment]')); if (!m) return null;
  let box; for (let e=m.parentElement; e && e!==document.body && !box; e=e.parentElement) if (/auto|scroll/.test(css(e).overflowY) && e.scrollHeight>e.clientHeight+1) box=e;
  box=box||m.closest('.table-wrapper')||m.closest('table')||m.parentElement; box.scrollTop=${end ? "box.scrollHeight" : "0"};
  const r=rect(box), inner=r.top+box.clientTop+box.clientHeight, all=[...box.querySelectorAll('tr,[role=row]')].filter(drawn), R=all.length ? all : every.filter(e=>e.matches('[data-l11-moment]'));
  return { left:Math.max(0,r.left), right:Math.min(innerWidth,r.right), edge:r.bottom, inner, tall:innerHeight, goesOn:box.scrollHeight>box.clientHeight+1, at:box.scrollTop, cut:R.filter(e=>rect(e).top<inner-1 && rect(e).bottom>inner+1).map(e=>[text(e).slice(0,30),(inner-rect(e).top)/rect(e).height]), last:Math.max(...R.map(e=>rect(e).bottom)) };`);
async function edgeOnce(p: Page, screen: string, end: boolean): Promise<string[]> {
  await edgeAt(p, end); await p.waitForTimeout(300); const e = await edgeAt(p, end), out: string[] = [], how = end ? "scrolled to its end" : "at its start";
  if (!e) return ["SET-UP: no table of the event plan in sight"];
  if (e.edge > e.tall) return [`Layout: the table's lower edge is out of the window, ${how} (${Math.round(e.edge)} of ${e.tall})`];
  const x = Math.ceil(e.left + 12), y = Math.floor(e.edge) - 5, w = Math.floor(e.right - 12 - x), h = Math.min(10, e.tall - y);
  const png = (await p.screenshot({ clip: { x, y, width: w, height: h } })).toString("base64");
  const seen = await p.evaluate(`(async () => { const im=await createImageBitmap(new Blob([Uint8Array.from(atob(${q(png)}),c=>c.charCodeAt(0))],{type:'image/png'})), c=document.createElement('canvas'); c.width=im.width; c.height=im.height; const g=c.getContext('2d'); g.drawImage(im,0,0);
    const d=g.getImageData(0,0,im.width,im.height).data, rows=[]; for (let y=0;y<im.height;y++) { let n=0; const all={}; for (let x=0;x<im.width;x++) { const i=(y*im.width+x)*4, v=[d[i],d[i+1],d[i+2]]; if (v.every((a,j)=>Math.abs(a-${q(LINE)}[j])<=2)) n++; all[v]=(all[v]||0)+1; } rows.push([n/im.width,Object.entries(all).sort((a,b)=>b[1]-a[1])[0][0]]); } return { k:im.height/${h}, rows }; })()`) as { k: number; rows: [number, string][] };
  const hit = seen.rows.map(([part], i) => part >= 0.9 ? i : -1).filter(i => i >= 0 && Math.abs(y + (i + 0.5) / seen.k - e.edge) <= 2.5), px = hit.length / seen.k;
  print(`T325 | table edge | ${screen} ${wide(p)} ${how} | edge ${e.edge.toFixed(1)}, goes on ${e.goesOn}, scrolled ${Math.round(e.at)}, line ${px} px, cut ${q(e.cut.map(([t, f]) => `${t} ${Math.round(f * 100)}%`))}, last row ends ${e.last.toFixed(1)}, dots from ${y}: ${seen.rows.map(r => r[1]).join(" ")}`);
  if (!hit.length) out.push(`Layout: no line #E1E6EE along the table's lower edge, ${how}${e.cut.length ? `; a row is cut there: ${e.cut[0]![0]}` : ""}`);
  else if (Math.abs(px - 1) > 0.5) out.push(`Layout: the line along the table's lower edge is ${px} px thick, ${how}, right is 1`);
  if (!end && wide(p) <= 390 && e.goesOn && !e.cut.some(([, f]) => f >= 0.3 && f <= 0.7)) out.push(`Layout: no half row in sight at the table's lower edge: ${q(e.cut.map(([t, f]) => `${t} ${Math.round(f * 100)}%`))}`);
  if (end && e.last > e.inner + 1) out.push(`Layout: the last row is not whole with the table ${how}`);
  return out;
}
/** Decision 22 at the start and at the end of the table, each with its picture, and a covered edge that has to be heard. */
export async function tableEdge(p: Page, screen: string): Promise<string[]> {
  const out = await edgeOnce(p, screen, false);
  await edgeAt(p, true); await shoot(p, screen + "-end"); out.push(...await edgeOnce(p, screen, true));
  const e = await edgeAt(p, false); if (!e || out.some(f => /no line #E1E6EE|out of the window|SET-UP/.test(f))) return out;
  await p.evaluate(`(() => { const n=document.createElement('div'); n.id='t325-strip'; n.style.cssText='position:fixed;z-index:2147483647;background:#fff;left:0;width:100%;height:10px;top:${e.edge - 5}px'; document.body.append(n); })()`);
  const heard = (await edgeOnce(p, screen, false)).find(f => f.startsWith("Layout: no line #E1E6EE")); await p.evaluate("document.getElementById('t325-strip').remove()");
  print(`T325 | planted | ${screen} ${wide(p)} | Layout: the table's lower edge covered | ${heard ? "red: " + heard.slice(8) : "NOT NOTICED"}`);
  if (heard) noted("Layout", `PLANTED on ${screen} ${wide(p)}`, heard.slice(8)); else out.push("SET-UP: not noticed: the table's lower edge covered");
  return out;
}

// ---- steps
export const board = async (width: number) => { const w = await startWorld(width, { versions: true }); await enter(w); return w; };
export async function openTab(w: World, place: string) { await w.page.goto("about:blank"); await w.page.goto(`${w.url}#tab=${place}`, { waitUntil: "domcontentloaded" }); await w.page.locator(`.lg-qpanel[data-panel="${place}"]`).filter({ visible: true }).waitFor({ timeout: 10_000 }); await calm(w.page); }
export async function pressName(p: Page, name: RegExp) { const it = p.locator("button, a, summary, [role=menuitem]").filter({ hasText: name, visible: true }).first(); await it.click({ timeout: 6000 }); }
/** The place opened without loading the page anew, so that a change stays (as in the look's recipe g). */
export async function toTab(p: Page, place: string) { await p.evaluate(`document.querySelector('.lg-qtab[data-tab="${place}"]').click()`); await p.waitForTimeout(900); }
/** Waits for the sentence; else says what the page says instead. */
export async function hear(p: Page, line: string): Promise<string[]> {
  const there = await until(p, () => inPage<number>(p, `return lines(${q(line)}).length;`), Boolean, 7000); await calm(p);
  return there ? [] : [`Words: "${line}" didn't come in 7 seconds; the page says ${q(await said(p))}`];
}
