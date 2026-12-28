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
  const whole=e=>{ const r=rect(e), by=[]; if (r.left<-1 || r.right>innerWidth+1) by.push('runs out of the window at the side'); if (r.top<-1 || r.bottom>innerHeight+1) by.push('is not whole in the window ('+px(r.top)+' to '+px(r.bottom)+' of '+innerHeight+')');
    if (e.clientWidth && e.scrollWidth>e.clientWidth+1) by.push('is cut');
    if (!by.length) for (const x of [r.left+4,(r.left+r.right)/2,r.right-4]) for (const y of [r.top+3,(r.top+r.bottom)/2,r.bottom-3]) { const hit=document.elementFromPoint(x,y); if (!hit || !e.contains(hit) && !hit.contains(e)) by.push('is covered by '+(hit ? (text(hit)||hit.tagName).slice(0,30) : 'nothing')); }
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
}

/** All rules on what this task draws. Each finding: "Rule: what was seen". */
const rules = (p: Page, want: Want) => inPage<string[]>(p, `const W=${q(want)}, out=[], say=(r,t)=>out.push(r+': '+t);
  for (const [n,e] of [['html',document.documentElement],['body',document.body]]) if (e.scrollWidth>innerWidth+1) say('Phone and computer','the page scrolls sideways ('+n+' '+e.scrollWidth+' of '+innerWidth+')');
  const L=W.line ? lines(W.line) : [], l=L[0], seen=b=>W.inWindow || !/not whole in the window/.test(b);
  if (W.line && !l) say('Words','the line is not there: '+W.line);
  if (L.length>1) say('One place','the line stands '+L.length+' times');
  if (l) {
    const s=css(l), r=rect(l), k=ink(l), n=rows(l).length, most=innerWidth<=390 ? 2 : 1, lefts=rows(l).map(b=>px(b.left));
    if (s.color!=='${RED}') say('Look','the line is '+s.color+' instead of ${RED}');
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
        const o=rect(b), off=px((k.top+k.bottom-o.top-o.bottom)/2), beside=Math.min(k.bottom,o.bottom)-Math.max(k.top,o.top)>4, gap=beside ? Math.max(o.left-k.right,k.left-o.right) : Math.max(o.top-k.bottom,k.top-o.bottom);
        if (gap<3 || gap>16.5) say('Layout','the line stands '+px(gap)+' px '+(beside?'beside ':'over or under ')+W.at+', right is 3 to 16');
        if (beside && Math.abs(off)>3) say('Layout','the line is '+off+' px off the middle of '+W.at);
        const near=plain.filter(e=>!l.contains(e) && !e.contains(l) && Math.abs(rect(e).top-r.top)<260).map(e=>ink(e).left).concat([o.left]);
        if (!beside && !near.some(x=>Math.abs(x-k.left)<=1.5)) say('Layout','the line starts at '+px(k.left)+', nothing near it does');
        for (const t of whole(b).filter(seen)) say('Phone and computer',W.at+' '+t);
      }
    }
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
  for (const f of all.filter(f => !ASKED.test(f))) old(want.older, wide(p), f);
  return all.filter(f => ASKED.test(f));
}

export const boxes = (p: Page) => inPage<Box[]>(p, "return saves().map(rect).map(r=>({x:r.left,y:r.top,w:r.width,h:r.height}));");
/** Every red or status sentence on the page. */
export const said = (p: Page) => inPage<string[]>(p, `return [...new Set(every.filter(e=>(e.matches('[role=alert],[role=status]') || own(e) && css(e).color==='${RED}') && text(e)).map(e=>text(e).slice(0,160)))].slice(0,8);`);

const dir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
const wide = (p: Page) => p.viewportSize()!.width;
export async function calm(p: Page) { await p.evaluate("document.fonts.ready.then(() => 1)"); await p.waitForTimeout(450); }
export async function shoot(p: Page, screen: string) { await calm(p); await picture(p, screen); print(`T325 | picture | ${screen}-${wide(p)} | the page says ${q(await said(p))}`); }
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
  ["Look", "the line in magenta", /^the line is rgb\(255, 0, 255\)/, l => `hard(L(${q(l)}),{color:'#ff00ff'})`],
  ["Minimal", "the line in a narrow column", /^the line takes \d+ rows/, l => `hard(L(${q(l)}),{display:'inline-block','box-sizing':'border-box',width:'90px','min-width':'0','max-width':'90px','white-space':'normal'})`],
  ["Phone and computer", "a strip wider than the window", /^the page scrolls sideways/, () => "const n=document.createElement('div'); n.style.cssText='position:absolute;left:0;top:0;height:2px;width:'+(innerWidth+60)+'px'; document.body.append(n); for (const e of [document.documentElement,document.body]) hard(e,{'overflow-x':'visible'}); undo.push(()=>n.remove())"],
];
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
export async function planted(p: Page, want: Want, screen: string, faults: Fault[]): Promise<string[]> {
  const bad: string[] = [], width = wide(p), was = await measure(p, want);
  if (was.some(f => /^Words: the line is not there/.test(f))) { print(`T325 | planted | ${screen} ${width} | none: the line this task draws isn't there`); return bad; }
  for (const [rule, what, says, put] of faults) {
    const no = await p.evaluate(`(() => { ${EYES} ${HANDS} try { ${put(want.line ?? "")}; return ''; } catch (e) { return String(e); } })()`) as string;
    const news = no ? [] : (await measure(p, want)).filter(o => !was.includes(o)), heard = news.find(o => o.startsWith(rule + ": ") && says.test(o.slice(rule.length + 2)))?.slice(rule.length + 2);
    if (heard) { const on = `PLANTED on ${screen} ${width}`, line = `${rule} | ${on} | red: ${heard}`, d = dir(), file = d ? join(d, "BROKEN.md") : ""; noteBreak(rule, on, heard); if (file && !(existsSync(file) && readFileSync(file, "utf8").includes(line))) appendFileSync(file, line + "\n"); }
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
    const found = (await measure(p, rest)).filter(f => !(width < 900 && f.startsWith("Minimal: the line takes 2 rows")));
    print(`T325 | ${screen} ${width} | ${found.join("; ") || "ok"}`); out.push(...found.map(f => `${f} (at ${width})`));
  }
  await p.setViewportSize(size); await calm(p); return out;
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
