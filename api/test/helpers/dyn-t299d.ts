import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { print, saveButton, settle } from "./dyn-t244-offer";
import { lineCount, still } from "./dyn-t258-new-offer";
import { reload, write, type Lead } from "./dyn-t270";
import { cardOf, cuts, measureCard, pictureOf, sizeOf, type Size } from "./dyn-t270d";

// T299, own: the design of a value picked into the Click link, on the page of a stored lead offer, tab Card.
// Written from the order's page alone; the finished measures of the tab come from dyn-t270d.ts.
export const LINK = "https://partner.example.com/c?cid={click_id}", BACKUP = "https://partner.example.com/backup";
export const TEN = ["UTM source", "UTM campaign", "UTM content", "UTM medium", "Facebook click ID", "Sub ID 1", "Sub ID 2", "Sub ID 3", "Sub ID 4", "Sub ID 5"];
const COMMON = ["Click ID", "UTM source", "Sub ID 1"];
const q = (value: unknown) => JSON.stringify(value);
export const key = (f: Finding) => f.rule + ": " + f.says;
const mark = (page: Page, which: string) => page.locator(`[data-t299d=${which}]`).first();
export const boxOf = (l: Lead) => mark(l.page, "box");

const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect(), by = n => document.querySelector('[data-t299d='+n+']');
  const mine = e => [...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').replace(/\\s+/g,' ').trim();
  const plain = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option,textarea') && mine(e) && drawn(e));
  const captions = n => plain.filter(e => !e.closest('button,select') && mine(e).replace(/\\s*\\*$/,'').toLowerCase()===n.toLowerCase());
  const fields = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea,select')].filter(drawn);
  const under = n => { const c=captions(n)[0]; if (!c) return; const r=rect(c); return fields.filter(f=>{const b=rect(f); return b.top>=r.top-2 && b.top-r.bottom<=40 && b.left<r.right && b.right>r.left;}).sort((x,y)=>rect(x).top-rect(y).top)[0]; };
  // The tab Card: the highest element round the Click link that does not hold SAVE.
  const root = () => { let e=by('box'); while (e.parentElement && !e.parentElement.contains(by('save'))) e=e.parentElement; return e; };`;

/** The visible Click link is the one visible box that holds LINK; its caption, '+ Value', Backup click link and SAVE get a mark. */
async function marks(l: Lead) {
  const { page } = l;
  await saveButton(page).first().evaluate((e: any) => e.setAttribute("data-t299d", "save"));
  const read = () => page.evaluate(`(() => { ${TOOLS}
    const all=fields.filter(f=>f.value===${q(LINK)}); if (all.length!==1) return all.length+' visible boxes hold LINK; the boxes: '+fields.map(f=>f.value).join(' | ').slice(0,500);
    const box=all[0], b=rect(box); box.setAttribute('data-t299d','box');
    const cap=captions('Click link').sort((x,y)=>Math.abs(rect(x).bottom-b.top)-Math.abs(rect(y).bottom-b.top))[0]; if (!cap) return 'no caption Click link'; cap.setAttribute('data-t299d','caption');
    const plus=[...document.querySelectorAll('button,summary,[role=button]')].filter(e=>drawn(e) && /^\\+\\s*Value(?!s)/i.test(text(e))); if (plus.length!==1) return plus.length+' visible + Value'; plus[0].setAttribute('data-t299d','plus');
    const back=under('Backup click link'); if (!back || back===box) return 'no box under Backup click link'; back.setAttribute('data-t299d','backup');
    return ''; })()`) as Promise<string>;
  let said = await read();
  for (const end = Date.now() + 10_000; said && Date.now() < end; said = await read()) await page.waitForTimeout(100);
  if (said) throw new Error("SET-UP: " + said);
}
/** The set-up of the order: LINK past the page, the backup typed and saved on the page; then the page anew on Card. */
export async function ready(l: Lead) {
  const { page } = l;
  await write(l, { banner_url_template: LINK });
  await reload(l);
  await marks(l);
  await mark(page, "backup").fill(BACKUP);
  const from = l.answered;
  await saveButton(page).first().click();
  for (const end = Date.now() + 10_000; l.answered === from && Date.now() < end;) await page.waitForTimeout(50);
  if (l.answered === from) throw new Error("SET-UP: the Save of Backup click link has no answer");
  await reload(l);
  await marks(l);
  const have = await mark(page, "backup").inputValue();
  if (have !== BACKUP) throw new Error("SET-UP: Backup click link holds " + q(have));
  await calm(page);
}
/** The mouse away, so that nothing is painted as pointed at. */
async function calm(page: Page) { await page.mouse.move(0, 0); await settle(page); await still(mark(page, "box")); }

const entry = (page: Page, name: string) => page.locator("button:visible, [role=menuitem]:visible, [role=option]:visible, li:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${name}(?!\\d)`, "i") }).first();
export async function openValues(l: Lead) {
  const { page } = l;
  if (!await entry(page, "UTM source").count()) await mark(page, "plus").click();
  await entry(page, "UTM source").waitFor({ timeout: 5000 }).catch(async () => { throw new Error("SET-UP: no UTM source after + Value. The buttons: " + (await page.locator("button:visible").allInnerTexts()).join(" | ").slice(0, 900)); });
  await calm(page);
}
export const cursor = (l: Lead, at: number) => boxOf(l).evaluate((e: any, n) => { e.focus(); e.setSelectionRange(n, n); }, at);
export async function pick(l: Lead, name: string) {
  await openValues(l);
  await entry(l.page, name).click({ timeout: 5000 });
  await calm(l.page);
}
/** What has to stand there after a pick: said, then the test goes on. */
export async function afterPick(l: Lead, right: (value: string) => boolean, want: string): Promise<string[]> {
  const { page } = l, value = await boxOf(l).inputValue(), bad: string[] = [];
  const at = await boxOf(l).evaluate((e: any) => ({ focus: e.ownerDocument.activeElement === e, start: e.selectionStart, end: e.selectionEnd }));
  if (!right(value)) bad.push(`the picked value is not in the Click link: ${q(value)} instead of ${want}`);
  if (!at.focus) bad.push("the Click link has no focus after the pick");
  if (await entry(page, "UTM source").count()) bad.push("the list is still open after the pick");
  print(`T299 | after the pick | ${l.width} | ${q(value)}, cursor ${at.start} to ${at.end}, focus ${at.focus}, SAVE ${await saveButton(page).first().isEnabled() ? "on" : "off"}`);
  return bad;
}

// ---- pictures
export async function valuesPicture(l: Lead, screen: string): Promise<string[]> {
  const bad = await pictureOf(entry(l.page, "UTM source"), screen), v = l.page.viewportSize()!;
  const b = (await boxOf(l).boundingBox())!;
  if (b.y < 0 || b.y + b.height > v.height) bad.push(...await pictureOf(boxOf(l), screen + "-box"));
  return bad;
}

// ---- what this batch must not move: every drawn element of the tab, before and after
type Look = Record<string, { name: string; ring: boolean; is: Record<string, string> }>;
/** Read until it stands still: the same twice in a row. */
export async function elements(l: Lead): Promise<Look> {
  const read = () => l.page.evaluate(`(() => { ${TOOLS}
    const top=root(), out={}, box=by('box'), B=rect(box), R=rect(top), n=v=>String(Math.round(v*2)/2);
    // Places are counted from the tab's own corner, whatever has been scrolled inside it.
    const place=e=>{ let x=rect(e).left-R.left, y=rect(e).top-R.top; for (let p=e.parentElement; p && top.contains(p); p=p.parentElement) { x+=p.scrollLeft; y+=p.scrollTop; } if (e!==top) return [x,y]; let sy=0, sx=0; for (let p=top.parentElement; p; p=p.parentElement) { sx+=p.scrollLeft; sy+=p.scrollTop; } return [R.left+sx,R.top+sy]; };
    const path=e=>{ const p=[]; for (; e!==top; e=e.parentElement) p.unshift(e.tagName+[...e.parentElement.children].indexOf(e)); return p.join('>')||'the tab'; };
    for (const e of [top,...top.querySelectorAll('*')]) { if (e.matches('script,style,option') || !drawn(e)) continue;
      const s=getComputedStyle(e), r=rect(e), [x,y]=place(e), ring=e===box || e===box.parentElement && Math.abs(r.top-B.top)<=6 && Math.abs(r.bottom-B.bottom)<=6;
      const is={place:n(x)+','+n(y), size:n(r.width)+' x '+n(r.height), words:mine(e), colour:s.color, ground:s.backgroundColor, letters:s.fontSize+'/'+s.fontWeight+' '+s.fontFamily+' '+s.textTransform+' '+s.letterSpacing+' '+s.lineHeight};
      if (!ring) is.line=s.borderTopWidth+' '+s.borderTopColor+' '+s.boxShadow;
      if (e!==box && e.matches('input,select,textarea')) is.value=e.type==='checkbox'||e.type==='radio' ? String(e.checked) : e.value;
      out[path(e)]={name:e===box ? 'BOX' : e===top ? 'the tab' : e.tagName.toLowerCase()+' '+(mine(e)||e.getAttribute('aria-label')||text(e)).slice(0,40), ring, is}; }
    return out; })()`) as Promise<Look>;
  await calm(l.page);
  let last = await read();
  for (const end = Date.now() + 8000; Date.now() < end;) { await l.page.waitForTimeout(400); const now = await read(); if (q(now) === q(last)) return now; last = now; }
  return last;
}
export function moved(before: Look, after: Look): string[] {
  const out: string[] = [];
  for (const [path, a] of Object.entries(before)) {
    const b = after[path];
    if (!b) { out.push(`${a.name} is gone`); continue; }
    for (const k of Object.keys(a.is)) if (a.is[k] !== b.is[k]) out.push(`${a.name}: ${k} ${a.is[k]} became ${b.is[k]}`);
  }
  for (const [path, b] of Object.entries(after)) if (!before[path]) out.push(`${b.name} is new`);
  return out;
}
export function tellMoved(l: Lead, screen: string, before: Look, after: Look): string[] {
  const all = moved(before, after);
  print(`T299 | beside the pick | ${screen} ${l.width} | ${Object.keys(before).length} elements before, ${Object.keys(after).length} after, ${all.length} differences`);
  return all.length ? [`${all.length} things on the tab changed with the pick: ${all.slice(0, 12).join("; ")}`] : [];
}
export async function sideways(l: Lead): Promise<string[]> {
  const wide = await l.page.evaluate("Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)") as number;
  return wide > l.width + 1 ? [`the page is ${wide} px wide in a window of ${l.width}`] : [];
}
/** FULLEST: the text wraps, and what has no room scrolls inside BOX. */
export async function wraps(l: Lead): Promise<string[]> {
  const s = await boxOf(l).evaluate((e: any) => { const g = e.ownerDocument.defaultView.getComputedStyle(e); return { tag: e.tagName, white: g.whiteSpace, wrap: e.wrap, over: g.overflowY, inner: e.scrollHeight, high: e.clientHeight, long: e.scrollWidth, wide: e.clientWidth, line: parseFloat(g.lineHeight) || parseFloat(g.fontSize) * 1.2, pad: parseFloat(g.paddingTop) + parseFloat(g.paddingBottom) }; });
  const rows = Math.round((s.inner - s.pad) / s.line), bad: string[] = [];
  print(`T299 | FULLEST in BOX | ${l.width} | ${q(s)}, about ${rows} rows`);
  if (s.tag !== "TEXTAREA" || /^(nowrap|pre)$/.test(s.white) || s.wrap === "off" || rows < 2) bad.push(`the text does not wrap in BOX: ${q(s)}`);
  if (s.long > s.wide + 1) bad.push(`the text runs out sideways in BOX: ${s.long} in ${s.wide}`);
  if (s.inner > s.high + 1 && !/auto|scroll/.test(s.over)) bad.push(`the text can't be scrolled in BOX: ${s.inner} in ${s.high}, overflow ${s.over}`);
  return bad;
}

// ---- the eight rules that speak
export type Screen = "values" | "link";
/** The finished measures of the tab (dyn-t270d) and those of the Click link, '+ Value', the list and the top. */
export async function measure(l: Lead, size: Size, open: boolean, picked: boolean): Promise<Finding[]> {
  const { page } = l;
  await page.evaluate("document.querySelectorAll('[data-t299d-value]').forEach(e=>e.removeAttribute('data-t299d-value'))");
  const missing: string[] = [];
  if (open) for (const name of COMMON) { const it = entry(page, name); if (await it.count()) await it.evaluate((e: any, n) => e.setAttribute("data-t299d-value", n), name); else missing.push(name); }
  const own = await page.evaluate(`(() => { ${TOOLS}
    const out=[], say=(rule,says)=>{ if (!out.some(o=>o.rule===rule && o.says===says)) out.push({rule,says}); }, open=${open}, picked=${picked};
    const box=by('box'), cap=by('caption'), plus=by('plus'), back=by('backup'), save=by('save'), tab=root(), css=e=>getComputedStyle(e), px=v=>Math.round(parseFloat(v)*10)/10;
    box.scrollIntoView({block:'center',behavior:'instant'});
    const B=rect(box), ownBox=cap.contains(box), T=(()=>{const g=document.createRange(); const t=[...cap.childNodes].find(n=>n.nodeType===3&&n.data.trim()); g.selectNodeContents(t||cap); return g.getBoundingClientRect();})();
    if (T.bottom>B.top+2 || B.top-T.bottom>40) say('Layout','the name of the Click link does not stand right above its box');
    const P=rect(plus); if (Math.max(P.top-B.bottom,B.top-P.bottom)>40) say('Layout','+ Value does not stand at the Click link');
    if (rect(back).top<B.bottom) say('Layout','Backup click link does not stand under the Click link');
    const twice=captions('Click link').length; if (twice!==1) say('One place','Click link stands there '+twice+' times');
    const insert=[...tab.querySelectorAll('*')].filter(drawn).reduce((n,e)=>n+[mine(e),e.getAttribute('aria-label'),e.getAttribute('title')].filter(t=>(t||'').trim()==='Insert a value into the link').length,0); if (insert>1) say('One place','Insert a value into the link stands there '+insert+' times');
    for (const e of plain.filter(e=>tab.contains(e) && e.closest('label,summary,legend,button') || e===cap)) { const b=e.closest('button,summary'), t=(b?text(b):mine(e)).replace(/\\{[^}]*\\}/g,' '), n=t.split(' ').filter(w=>/[\\p{L}\\p{N}]/u.test(w)).length; if (n>3) say('Words','the name '+t.slice(0,80)+' has '+n+' words'); }
    const alert=plain.find(e=>e.closest('[role=alert],.form-error') && text(e)!=='*'); if (alert) say('Words','a refusal stands there: '+text(alert).slice(0,120));
    if (box.tagName!=='TEXTAREA') say('Controls','the Click link is '+box.tagName+' '+box.type+' instead of a box for long text');
    if (B.height<40) say('Controls','the Click link is '+px(B.height)+' px high, long text needs 40');
    if (plus.tagName!=='BUTTON') say('Controls','+ Value is '+plus.tagName);
    const c=css(box); if (c.backgroundColor!=='rgb(255, 255, 255)') say('Look','the Click link has the ground '+c.backgroundColor);
    if (c.color!=='rgb(26, 31, 54)') say('Look','the words in the Click link are '+c.color+' instead of #1A1F36');
    if (!/^"?Inter/i.test(c.fontFamily)) say('Look','the Click link is written in '+c.fontFamily.slice(0,40));
    if (px(c.fontSize)!==11.5) say('Look','boxes in '+c.fontSize+' instead of 11.5');
    if (px(c.borderTopLeftRadius)!==7) say('Look','boxes with corners of '+c.borderTopLeftRadius+' instead of 7');
    const high=[...new Set(fields.filter(f=>tab.contains(f) && !f.matches('textarea')).map(f=>px(rect(f).height)).filter(h=>h>32))]; if (high.length) say('Look','boxes '+high.join(', ')+' px high');
    const k=css(cap), name=k.fontSize+'/'+k.fontWeight+(k.textTransform==='uppercase'?' capitals':''); if (name!=='10.5px/600') say('Look','names in '+name+' instead of 10.5/600');
    const cur=under('Price currency'); if (innerWidth>900 && cur && Math.abs(rect(cur).width-B.width)>2) say('Look','the Click link is '+px(B.width)+' wide, Price currency '+px(rect(cur).width));
    const v=css(plus); if (px(v.fontSize)!==11.5 || v.fontWeight!=='600') say('Look','+ Value in '+v.fontSize+'/'+v.fontWeight+' instead of 11.5/600');
    if (picked && document.activeElement===box) { const navy=[c.borderTopColor,c.outlineStyle==='none'?'':c.outlineColor,c.boxShadow].join(' ').match(/rgba?\\([^)]*\\)/g)||[]; if (!navy.some(t=>{const [r,g,b,a]=t.match(/[\\d.]+/g).map(Number); return r<90 && g<120 && b>r && a!==0;})) say('Look','the Click link has the focus without a navy ring: '+navy.join(' ')); }
    const fold=captions('Card the visitor sees')[0]||plain.find(e=>text(e.closest('summary')||e).startsWith('Card the visitor sees')), brand=captions('Brand name')[0];
    if (fold && brand) { const gap=rect(brand).top-rect(fold.closest('summary')||fold).bottom; if (gap<3) say('Look','the fold Card the visitor sees touches Brand name'); }
    for (const one of ['Fixed price (bid)','Price currency','Click link','Backup click link']) if (!captions(one).length) say('Minimal','the common setting '+one+' does not stand open');
    if (!/^click link/i.test(mine(cap))) say('Clear','the Click link is called '+mine(cap));
    const heard=(box.getAttribute('aria-label')||(box.labels&&box.labels[0]&&box.labels[0].textContent)||(box.getAttribute('aria-labelledby')||'').split(' ').map(i=>document.getElementById(i)?.textContent||'').join(' ')).trim(); if (!/^click link/i.test(heard)) say('Clear','a screen reader calls the Click link '+(heard.slice(0,60)||'nothing'));
    if (B.left<-1 || B.right>innerWidth+1) say('Phone and computer','the Click link ends outside the window');
    for (const [x,y] of [[.5,.5],[.1,.2],[.9,.2],[.1,.8],[.9,.8]]) { const e=document.elementFromPoint(B.left+B.width*x,B.top+B.height*y); if (e && e!==box && !box.contains(e)) say('Phone and computer',(text(e)||e.tagName).slice(0,40)+' lies over the Click link'); }
    // The top of the page
    const outside=plain.filter(e=>!tab.contains(e)), s=css(save);
    if (px(s.fontSize)!==11.5) say('Look','SAVE in '+s.fontSize+' instead of 11.5'); if (px(s.borderTopLeftRadius)!==7) say('Look','SAVE with corners of '+s.borderTopLeftRadius+' instead of 7');
    const names=['Card','Partner','Request','Test','Who can get it'], tabs=outside.filter(e=>e.closest('button,a,[role=tab]') && names.some(n=>text(e)===n)).map(e=>e.closest('button,a,[role=tab]'));
    const rows=new Set(tabs.map(e=>Math.round(rect(e).top/6))).size; if (rows>1) say('Phone and computer','the tabs stand on '+rows+' rows');
    if (tabs.some(e=>px(css(e).borderTopLeftRadius)>8)) say('Look','the tabs are round');
    if (tabs.some(e=>text(e)==='Who can get it')) say('Words','the tab Who can get it has 4 words');
    const press=[...document.querySelectorAll('button,a')].filter(e=>drawn(e) && !tab.contains(e)).map(e=>text(e)+' '+(e.getAttribute('aria-label')||''));
    for (const [what,like] of [['‹',/‹|\\bback\\b/i],['Checks',/checks/i],['Preview',/preview|▶/i]]) if (!press.some(t=>like.test(t))) say('Layout','the top has no '+what);
    for (const e of outside) for (let p=e; /leadgen/i.test(mine(e)) && p && p!==document.body; p=p.parentElement) if (parseFloat(css(p).borderBottomWidth)>0 && css(p).borderBottomColor==='rgb(229, 231, 235)') say('Look','the bar LeadGen has the line #E5E7EB');
    // The list
    if (open) { const all=[...document.querySelectorAll('[data-t299d-value]')], near=Math.min(...all.map(e=>Math.max(rect(e).top-P.bottom,P.top-rect(e).bottom,0)));
      if (all.length && near>200) say('Layout','the list stands '+Math.round(near)+' px away from + Value');
      for (const e of all) { const s=css(e), r=rect(e), beside=[...e.parentElement.children].filter(o=>o!==e && drawn(o) && Math.abs(rect(o).top-r.top)<3).length;
        if (beside || parseFloat(s.borderTopLeftRadius)>8) say('Controls','the values of the list are chips'+(beside?', side by side':'')+', corners '+s.borderTopLeftRadius);
        if (px(s.fontSize)!==11.5) say('Look','the chips of the list in '+s.fontSize+' instead of 11.5');
        if (r.left<-1 || r.right>innerWidth+1) say('Phone and computer','the value '+text(e)+' ends outside the window'); } }
    return out; })()`) as Finding[];
  for (const name of missing) own.push({ rule: "Minimal", says: `the common value ${name} is not in the open list` });
  for (const [which, what] of [["save", "SAVE"], ["plus", "+ Value"]] as const) { const n = await lineCount(mark(page, which)); if (n !== 1) own.push({ rule: "Phone and computer", says: `${what} stands on ${n} lines` }); }
  const parts: [string, Locator][] = [["the name of the Click link", mark(page, "caption")], ["+ Value", mark(page, "plus")], ["SAVE", mark(page, "save")]];
  if (open) for (const name of COMMON) if (!missing.includes(name)) parts.push([`the value ${name}`, page.locator(`[data-t299d-value="${name}"]`).first()]);
  own.push(...await cuts(parts), ...await measureCard(cardOf(l), "", size));
  return own.filter((f, i) => own.findIndex(o => key(o) === key(f)) === i);
}

// ---- old or red
const OLD: [string, RegExp][] = [
  ["S0:FRAME-BAR-ABOVE", /^Look: the bar LeadGen has the line/],
  ["S0:LEAD-PAGE-HEAD", /^(Look: SAVE in 13px|Look: SAVE with corners of 8px|Look: the tabs are round|Words: the tab Who can get it|Phone and computer: the tabs stand on 2 rows|Layout: the top has no )/],
  ["S0:LEAD-CARD-TAB", /^(Look: names in 11px.* capitals|Look: boxes in 13px|Look: boxes 36 px high|Look: the Click link is 540 wide, Price currency 958|One place: Insert a value into the link stands there 2 times|Words: the name (Order among fixed-price offers|Values from the last test reply|Insert a value into the link|Card the visitor sees)|Controls: the values of the list are chips|Look: the chips of the list in|Look: the fold Card the visitor sees touches)/],
];
const dir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
/** What the rulings call old is told and turns nothing red. A fault they don't name, but that stood letter for letter on the untouched tab, is old by their sentence "Everything a reviewer sees on this tab is older" and is told as unnamed. The rest is red. */
export function judged(screen: string, before: Finding[], after: Finding[]): string[] {
  const red: string[] = [];
  for (const f of after) {
    const named = OLD.find(([, like]) => like.test(key(f)))?.[0], stood = before.some(o => key(o) === key(f));
    if (!named && !stood) { red.push(key(f)); continue; }
    const line = `T299 OLD ${f.rule} | ${screen} | ${f.says}, ${named ?? "S0:LEAD-CARD-TAB (not named in the rulings, stood there before the pick)"}`, d = dir();
    print(line);
    if (d) appendFileSync(join(d, "old.txt"), line + "\n");
  }
  return red;
}

// ---- planted faults, each taken out again
const IN = `${TOOLS} const undo=window.__t299Undo=[], box=by('box'), cap=by('caption'), plus=by('plus'), save=by('save');
  const hard=(e,o)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); for (const k in o) e.style.setProperty(k,o[k],'important');};
  const node=(e,like)=>{const w=document.createTreeWalker(e,4); let n; while ((n=w.nextNode()) && !like.test(n.data)); if (!n) throw new Error('no such words'); return n;};
  const reword=(n,t)=>{const old=n.data; undo.push(()=>{n.data=old}); n.data=t;};`;
const OUT = "for (const back of (window.__t299Undo||[]).reverse()) back(); window.__t299Undo = [];";
const FAULTS: [rule: string, what: string, says: RegExp, put: string][] = [
  ["Layout", "Backup click link above the Click link", /Backup click link does not stand under/, "const b=by('backup'); hard(b,{position:'relative',top:(rect(box).top-rect(b).bottom-20)+'px'})"],
  ["One place", "a second Click link", /Click link stands there 2 times/, "const n=document.createElement('span'); n.textContent='Click link'; by('backup').after(n); undo.push(()=>n.remove())"],
  ["Words", "+ Value with a long name", /^the name .* has 8 words/, "reword(node(plus,/value/i),'+ Value to put into the click link here')"],
  ["Controls", "the Click link 20 px high", /the Click link is 20 px high/, "hard(box,{height:'20px','min-height':'0','max-height':'20px',padding:'0','box-sizing':'border-box',transition:'none'})"],
  ["Look", "the words in the Click link in magenta", /are rgb\(255, 0, 255\)/, "hard(box,{color:'#ff00ff',transition:'none'})"],
  ["Minimal", "Price currency in a closed fold", /Price currency does not stand open/, "let g=captions('Price currency')[0]; while (!g.querySelector('select')) g=g.parentElement; if (g.contains(box)) throw new Error('its group holds the Click link too'); const d=document.createElement('details'); g.before(d); d.append(g); undo.push(()=>d.replaceWith(g))"],
  ["Clear", "the Click link under another name", /the Click link is called Address/, "reword([...cap.childNodes].find(n=>n.nodeType===3 && n.data.trim()),'Address')"],
  ["Phone and computer", "SAVE on two lines", /SAVE stands on [2-9] lines/, "hard(save,{width:'26px','min-width':'0','max-width':'26px',padding:'0','white-space':'normal','word-break':'break-all'})"],
];
function broken(rule: string, screen: string, heard: string) {
  const what = `PLANTED on ${screen}`, line = `${rule} | ${what} | red: ${heard}`, d = dir();
  noteBreak(rule, what, heard);
  const file = d ? join(d, "BROKEN.md") : "";
  if (file && !(existsSync(file) && readFileSync(file, "utf8").includes(line))) appendFileSync(file, line + "\n");
}
/** Each of the eight rules broken once; the same measurement hears it with its own message; after the undo everything reads as before. */
export async function planted(l: Lead, size: Size, screen: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], all = async () => (await measure(l, size, false, true)).map(key), old = await all(), stood = await elements(l);
  const put = (code: string) => page.evaluate(`(() => { ${IN} try { ${code}; return ''; } catch (error) { return String(error); } })()`) as Promise<string>;
  const out = async (what: string) => {
    await page.evaluate(OUT);
    await calm(page);
    const back = await all(), odd = [...back.filter(o => !old.includes(o)), ...old.filter(o => !back.includes(o)).map(o => "gone: " + o), ...moved(stood, await elements(l)).slice(0, 5)];
    return odd.length ? `the planted fault "${what}" was not taken out: ${q(odd)}` : "";
  };
  for (const [rule, what, says, code] of FAULTS) {
    const no = await put(code);
    await calm(page);
    const news = no ? [] : (await all()).filter(o => !old.includes(o)), heard = news.find(o => o.startsWith(rule + ": ") && says.test(o.slice(rule.length + 2)))?.slice(rule.length + 2);
    if (heard) broken(rule, screen, heard); else bad.push(no ? `could not be put in: ${rule}, ${what}: ${no}` : `not noticed: ${rule}, ${what}; new were ${q(news)}`);
    print(`T299 | planted | ${screen} | ${rule}: ${what} | ${heard ? "red: " + heard : no || "NOT NOTICED: " + q(news)}`);
    const stuck = await out(what);
    if (stuck) return [...bad, stuck];
  }
  // The comparison before and after the pick is proven too: one box 3 px lower.
  const no = await put("hard(by('backup'),{position:'relative',top:'3px'})"), seen = moved(stood, await elements(l));
  print(`T299 | planted | ${screen} | the comparison: Backup click link 3 px lower | ${no || q(seen)}`);
  if (no || !seen.some(s => /: place /.test(s))) bad.push(`the comparison does not notice a box 3 px lower: ${no || q(seen)}`);
  const stuck = await out("3 px lower");
  if (stuck) return [...bad, stuck];
  // Scrolling is no difference; the whole tab 6 px lower is one.
  const scroll = (to: number) => page.evaluate(`(() => { ${TOOLS} const all=[]; for (let p=root().parentElement; p; p=p.parentElement) all.push(p);
    for (const e of all) e.scrollTo({top:0,behavior:'instant'}); if (!${to}) return 'top';
    for (const e of all) { e.scrollTo({top:${to},behavior:'instant'}); if (Math.abs(e.scrollTop-${to})<1) return e.tagName; e.scrollTo({top:0,behavior:'instant'}); } return ''; })()`) as Promise<string>;
  await scroll(0);
  const still0 = await elements(l), by = await scroll(40), slid = moved(still0, await elements(l));
  print(`T299 | planted | ${screen} | the comparison: scrolled by 40 px in ${by || "NOTHING"} | ${q(slid.slice(0, 5))}`);
  if (!by) bad.push("SET-UP: the page can't be scrolled by 40 px");
  if (slid.length) bad.push(`the comparison takes scrolling for a move: ${slid.slice(0, 5).join("; ")}`);
  await scroll(0);
  // The margin grows until the tab stands 6 px lower: a neighbour's margin can swallow the first pixels.
  const not = await put("const t=root(), y=rect(t).top, m=parseFloat(getComputedStyle(t).marginTop)||0; for (let i=6; i<=80 && rect(t).top-y<5.5; i++) hard(t,{'margin-top':(m+i)+'px',transition:'none'}); if (rect(t).top-y<5.5) throw new Error('the tab does not move')");
  const low = moved(still0, await elements(l));
  print(`T299 | planted | ${screen} | the comparison: the whole tab 6 px lower | ${not || q(low.slice(0, 5))}`);
  if (not || !low.some(s => s.startsWith("the tab: place "))) bad.push(`the comparison does not notice the whole tab 6 px lower: ${not || q(low.slice(0, 5))}`);
  const left = await out("the whole tab 6 px lower");
  return left ? [...bad, left] : bad;
}
export const sizeNow = (l: Lead) => sizeOf(cardOf(l));
