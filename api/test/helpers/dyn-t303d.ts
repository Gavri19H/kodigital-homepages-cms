import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { print, settle } from "./dyn-t244-offer";
import { showPartner, type Lead } from "./dyn-t270";
import { pictureOf } from "./dyn-t270d";

// T303, own: the design of the head, the tabs and the menu 'Offer ⋯' of a stored lead offer (DESIGN.md, the head of the saved product offer T148).
// Written from the order's page and the manager's decisions alone. Things are found by the words one sees, never by a class; marks are set anew at each look.
// Numbers of T148, measured on its picture: sections' row to head 44 px middle to middle, head 45 px with its line, 8 px between, ‹ 22 px, dot 6 px, tabs 4 px apart.
export const LONG_NAME = "Car insurance quotes for drivers with a clean record in all fifty states";
export const NINE = ["Partner", "Card", "What it sends", "Request", "Test", "Who gets it", "Used by", "Reports", "List"];
const FOUR = ["Partner", "Card", "What it sends", "Test"], ACTIONS = ["Duplicate…", "Delete…", "Archive"];
const q = (value: unknown) => JSON.stringify(value);
export const key = (f: Finding) => f.rule + ": " + f.says;

/** What the measurement holds the page against. */
export interface Want { /** The offer's name in the head. */ name: string; /** Names the open menu may show. */ names: string[]; /** The STORED state, first letter large; "" = unknown. */ state: string; dot: boolean; open: boolean; /** The tab that is open. */ tab: string }

const tools = (names: string[]) => `const NAMES=${q(names)}, NINE=${q(NINE)};
  const drawn=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1 && e.getBoundingClientRect().width>1;
  const flat=t=>(t||'').replace(/\\s+/g,' ').replace(/\\.\\.\\./g,'…').trim(), text=e=>flat(e.innerText), rect=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e), px=v=>Math.round(parseFloat(v)*10)/10;
  const mine=e=>flat([...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ')), bare=e=>text(e).replace(/[\\s\\d()]+$/,'');
  const plain=[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option,textarea') && mine(e) && drawn(e));
  const press=[...document.querySelectorAll('button,a,summary,[role=tab],[role=menuitem]')].filter(drawn);
  const clear=c=>/^transparent$|, 0\\)$|\\/ 0\\)$/.test(c), mid=r=>(r.top+r.bottom)/2;
  const opener=press.find(e=>/^Offer ?[⋯…·.]+$/.test(text(e)));
  const menu=(()=>{ const dup=opener && press.find(e=>/^Duplicate/.test(text(e))); if (!dup) return; for (let p=dup.parentElement; p && p!==document.body && !p.contains(opener); p=p.parentElement) { const s=css(p), all=text(p); if (/Delete/.test(all) && /archive/i.test(all) && (!clear(s.backgroundColor) || parseFloat(s.borderTopWidth)>0 || s.boxShadow!=='none')) return p; } })();
  const inMenu=e=>!!menu && menu.contains(e), nav=press.find(e=>text(e)==='Sections'), out1=press.filter(e=>!inMenu(e));
  const tabP=out1.find(e=>bare(e)==='Partner'), tabC=out1.find(e=>bare(e)==='Card');
  // The head: the highest element round 'Offer ⋯' that holds neither the row of sections nor the tabs.
  const zone=(()=>{ if (!opener) return; let e=opener; while (e.parentElement && e.parentElement!==document.body && !(tabP && e.parentElement.contains(tabP)) && !(nav && e.parentElement.contains(nav))) e=e.parentElement; return e; })();
  const here=e=>!!zone && zone.contains(e) && !inMenu(e);
  const saves=press.filter(e=>here(e) && /^Save$/i.test(text(e))), save=saves[0], backs=press.filter(e=>here(e) && e!==opener && (text(e).startsWith('‹') || e.title==='Offers')), back=backs[0];
  const titles=plain.filter(e=>here(e) && !e.closest('button') && mine(e)===NAMES[0]), title=titles[0];
  const states=plain.filter(e=>here(e) && !e.closest('button') && !titles.includes(e) && /^(active|paused|draft|archived|inactive)$/i.test(mine(e))), word=states[0];
  const ink=e=>{ const g=document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
  const pill=word && (()=>{ for (let p=word; p && p!==zone; p=p.parentElement) if (!clear(css(p).backgroundColor) && rect(p).width<=ink(word).width+40) return p; return word; })();
  const dots=zone ? [...zone.querySelectorAll('*')].filter(e=>here(e) && drawn(e) && (e.title==='Unsaved changes' || e.getAttribute('aria-label')==='Unsaved changes' || css(e).backgroundColor==='rgb(196, 122, 0)' && rect(e).width<=12)).filter((e,i,all)=>!all.some(o=>o!==e && e.contains(o))) : [], dot=dots[0];
  const row=(()=>{ if (!tabP || !tabC) return; let e=tabP; while (!e.contains(tabC)) e=e.parentElement; return e; })();
  const tabs=tabP ? out1.filter(e=>!here(e) && Math.abs(mid(rect(e))-mid(rect(tabP)))<=45 && !e.contains(tabP.parentElement) && (row && row.contains(e) || [...NINE,'Who can get it'].includes(bare(e))) && !(nav && nav.parentElement.contains(e))).sort((a,b)=>Math.abs(rect(a).top-rect(b).top)>8 ? rect(a).top-rect(b).top : rect(a).left-rect(b).left) : [];
  const captions=n=>plain.filter(e=>!e.closest('button,select') && !here(e) && mine(e).replace(/\\s*\\*$/,'').toLowerCase()===n.toLowerCase());
  const fields=[...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea,select')].filter(drawn);
  const under=n=>{ const c=captions(n)[0]; if (!c) return; const r=rect(c); return fields.filter(f=>{const b=rect(f); return b.top>=r.top-2 && b.top-r.bottom<=40 && b.left<r.right && b.right>r.left;}).sort((x,y)=>rect(x).top-rect(y).top)[0]; };
  // Where an element's own text is cut: itself, or an element close round it that hides what runs over.
  const cutAt=e=>{ if (e.clientWidth && e.scrollWidth>e.clientWidth+1) return e; for (let p=e.parentElement, n=0; p && n<3 && p!==zone && p!==row && !p.contains(menu||null); p=p.parentElement, n++) if (css(p).overflowX!=='visible' && p.clientWidth && p.scrollWidth>p.clientWidth+1) return p; };`;

// ---- steps
/** The pointer away from everything, the page and its own areas at the top, fades ended. */
async function calm(l: Lead) {
  const { page } = l, v = page.viewportSize()!;
  await page.mouse.move(2, v.height - 2);
  await page.evaluate("document.querySelectorAll('*').forEach(e=>{ if (e.scrollTop && !e.matches('input,textarea,select')) e.scrollTo({top:0,behavior:'instant'}); })");
  await settle(page);
  await page.waitForTimeout(350);
  await settle(page);
}
/** One thing on the page as a locator, or undefined; `code` names it with the tools' words. */
async function thing(l: Lead, code: string, names = [""]): Promise<Locator | undefined> {
  const { page } = l;
  const hit = await page.evaluate(`(() => { ${tools(names)} document.querySelectorAll('[data-t303d]').forEach(e=>e.removeAttribute('data-t303d')); const it=${code}; if (it) it.setAttribute('data-t303d','it'); return !!it; })()`) as boolean;
  return hit ? page.locator("[data-t303d=it]").first() : undefined;
}
const NO = (what: string) => { print(`T303 | NOT POSSIBLE | ${what}`); return [`SET-UP: ${what}`]; };
/** The page of the offer on Partner, at rest; what is stored is what the head has to say. */
export async function rest(l: Lead): Promise<Want> {
  await showPartner(l);
  await calm(l);
  const box = await thing(l, "under('Offer name')");
  if (!box) throw new Error("SET-UP: no box Offer name on Partner");
  const name = (await box.inputValue()).replace(/\s+/g, " ").trim();
  const state = await l.page.evaluate(`fetch(${q("/api/admin/leadgen/offers/" + l.id)},{cache:'no-store'}).then(r=>r.json()).then(all=>{ const it='static_bid_value' in all ? all : all.offer||{}; return typeof it.status==='string' ? it.status : ''; })`) as string;
  print(`T303 | set-up | ${l.width} | ${l.id} | the name ${q(name)}, the stored state ${q(state)}`);
  return { name, names: [name], state: state && state[0]!.toUpperCase() + state.slice(1), dot: false, open: false, tab: "Partner" };
}
export async function openMenu(l: Lead): Promise<string[]> {
  const it = await thing(l, "opener");
  if (!it) return NO("no button 'Offer ⋯' to press");
  await it.click();
  for (const end = Date.now() + 5000; Date.now() < end && !await thing(l, "menu");) await l.page.waitForTimeout(100);
  await calm(l);
  return await thing(l, "menu") ? [] : NO("'Offer ⋯' pressed, no menu with Duplicate…, Delete… and Archive");
}
export async function openFromMenu(l: Lead, name: string): Promise<string[]> {
  const it = await thing(l, `press.find(e=>inMenu(e) && bare(e)===${q(name)})`);
  if (!it) return NO(`the open menu has no entry '${name}'`);
  await it.click();
  await l.page.waitForTimeout(300);
  await calm(l);
  return [];
}
/** A long name typed, 'Paused' pressed, nothing saved. */
export async function change(l: Lead, name: string): Promise<string[]> {
  const bad: string[] = [], box = await thing(l, "under('Offer name')");
  if (box) await box.fill(name); else bad.push(...NO("no box Offer name to type into"));
  const paused = await thing(l, "plain.find(e=>/^paused$/i.test(mine(e)) && !here(e) && !inMenu(e))"), list = paused ? undefined : await thing(l, "fields.find(e=>e.matches('select') && [...e.options].some(o=>/^paused$/i.test(o.text.trim())))");
  if (paused) await paused.click();
  else if (list) await list.selectOption(await list.evaluate((e: any) => [...e.options].find((o: any) => /^paused$/i.test(o.text.trim())).value));
  else bad.push(...NO("no 'Paused' to press on Partner"));
  for (const end = Date.now() + 2500; Date.now() < end && !await thing(l, "dot");) await l.page.waitForTimeout(100);
  await calm(l);
  return bad;
}
export async function shoot(l: Lead, screen: string): Promise<string[]> {
  return pictureOf(await thing(l, "opener||tabP") ?? l.page.locator("body"), screen);
}

// ---- the eight rules that speak
export async function measure(l: Lead, want: Want, tell = ""): Promise<Finding[]> {
  await calm(l);
  const phone = l.width <= 900, wanted = phone ? [...FOUR, ...FOUR.includes(want.tab) ? [] : [want.tab]] : NINE, entries = phone ? [...NINE.filter(n => !FOUR.includes(n)), ...ACTIONS] : ACTIONS;
  const seen = await l.page.evaluate(`(() => { ${tools([want.name, ...want.names])}
    const W=${q(want)}, WANTED=${q(wanted)}, ENTRIES=${q(entries)}, phone=${phone}, found=[], facts=[], r1=v=>Math.round(v*10)/10;
    const say=(rule,says)=>{ if (!found.some(o=>o.rule===rule && o.says===says)) found.push({rule,says}); };
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b), off=(a,b,by)=>Math.abs(a-b)>by, letters=e=>px(css(e).fontSize)+'/'+css(e).fontWeight;
    const words=t=>t.split(' ').filter(w=>/[\\p{L}\\p{N}]/u.test(w)).length, inter=(e,what)=>{ if (!/^"?Inter/i.test(css(e).fontFamily)) say('Look',what+' is written in '+css(e).fontFamily.slice(0,40)); };
    const look=(e,what,size)=>{ if (letters(e)!==size) say('Look',what+' in '+letters(e)+' instead of '+size); inter(e,what); };
    // ---- the head
    if (!opener) { say('Layout','the page has no button Offer ⋯'); return {found,facts}; }
    if (!back) say('Layout','the head has no ‹'); if (!title) say('Layout','the head does not show the name '+W.name); if (!word) say('Layout','the head shows no state'); if (!save) say('Layout','the head has no Save');
    if (W.dot && !dot) say('Layout','the head has no orange dot although a change is not saved'); if (!W.dot && dot) say('Layout','the head has an orange dot although nothing is changed');
    const T=title && (()=>{ const c=cutAt(title), i=ink(title), b=c?rect(c):i; return {left:b.left,right:b.right,top:i.top,bottom:i.bottom}; })();
    const parts=[['‹',back&&rect(back)],['the name',T],['the dot',dot&&rect(dot)],['the state',pill&&rect(pill)],['Offer ⋯',rect(opener)],['Save',save&&rect(save)]].filter(p=>p[1]);
    const stand=[...parts].sort((a,b)=>a[1].left-b[1].left).map(p=>p[0]); if (!same(stand,parts.map(p=>p[0]))) say('Layout','the head stands in the order '+stand.join(', '));
    const line=mid(rect(opener)); for (const [n,r] of parts) if (off(mid(r),line,2)) say('Layout',n+' stands '+r1(mid(r)-line)+' px beside the middle of the row of the head');
    for (let i=1; i<parts.length; i++) { const [a,A]=parts[i-1], [b,B]=parts[i], gap=r1(B.left-A.right); facts.push(a+' > '+b+' '+gap); if (b!=='Save' ? off(gap,8,1.5) : gap<6.5) say('Layout','between '+a+' and '+b+' are '+gap+' px'+(b==='Save'?', at least 8 wanted':' instead of 8')); }
    const Z=rect(zone); if (back && save) { const a=r1(rect(back).left-Z.left), b=r1(Z.right-rect(save).right); facts.push('left '+a+', right '+b); if (off(a,b,1.5)) say('Layout','Save ends '+b+' px from the right end of the head, ‹ begins '+a+' px from the left'); }
    if (nav) { const d=r1(line-mid(rect(nav))); facts.push('sections to head '+d); if (off(d,44,4)) say('Layout','the head stands '+d+' px under the row of sections, 44 in the product offer: something empty between them'); } else say('Layout','the row of sections (Offers, Sections, Funnels) is not there');
    facts.push('head '+r1(Z.height)+' high'); if (off(Z.height,45,3)) say('Minimal','the head is '+r1(Z.height)+' px high, 45 in the product offer');
    const known=[back,opener,...titles,...states,...saves,...dots].filter(Boolean); for (const e of plain) if (here(e) && !known.some(k=>k.contains(e))) say('Minimal','the head also holds '+text(e).slice(0,60));
    for (const [n,all] of [['‹',backs],['Save',saves],['the name',titles],['the state',states],['the orange dot',dots]]) if (all.length>1) say('One place',n+' stands in the head '+all.length+' times');
    for (const e of [back,opener,save].filter(Boolean)) if (!e.matches('button,a,summary')) say('Controls',text(e)+' is '+e.tagName);
    const navy=press.filter(e=>here(e) && css(e).backgroundColor==='rgb(27, 58, 92)').map(text); if (!same(navy,['Save']) && navy.length!==0) say('Controls','the head has '+navy.length+' navy buttons: '+navy.join(', '));
    if (title) { look(title,'the name','13/700'); if (css(title).color!=='rgb(26, 31, 54)') say('Look','the name is '+css(title).color+' instead of #1A1F36');
      const c=cutAt(title); facts.push('the name '+(c?'cut at '+r1(rect(c).width)+' px':'whole')); if (c) { const holder=title.closest('[title]'); if (css(c).textOverflow!=='ellipsis') say('Phone and computer','the name is cut without …'); if (!holder || flat(holder.title)!==W.name) say('Phone and computer','the name is cut and its title is '+(holder?holder.title.slice(0,90):'missing')); } if (ink(title).height>30) say('Phone and computer','the name stands on more than one line'); }
    if (word) { const s=css(pill), size=px(css(word).fontSize), t=text(word), c=css(word).color, nums=v=>v.match(/[\\d.]+/g).slice(0,3).map(Number), spread=v=>{ const n=nums(v); return Math.max(...n)-Math.min(...n); };
      if (W.state && t!==W.state) say('Words','the state reads '+t+' instead of '+W.state); if (!/^[A-Z]/.test(t)) say('Words','the state '+t+' begins with a small letter');
      if (size<10 || size>11 || css(word).fontWeight!=='600') say('Look','the state in '+letters(word)+' instead of 10.5/600'); inter(word,'the state');
      facts.push('state '+t+' '+c+' on '+s.backgroundColor+', '+r1(rect(pill).height)+' high'); if (off(rect(pill).height,18,2)) say('Look','the state is '+r1(rect(pill).height)+' px high, 18 in the product offer'); if (parseFloat(s.borderTopLeftRadius)<rect(pill).height/2-1) say('Look','the state has corners of '+s.borderTopLeftRadius+' instead of round ends');
      if (/^active$/i.test(t)) { if (c!=='rgb(31, 138, 91)' || s.backgroundColor!=='rgb(227, 244, 236)') say('Look','the state Active is '+c+' on '+s.backgroundColor+' instead of #1F8A5B on #E3F4EC'); }
      else if (clear(s.backgroundColor) || spread(c)>40 || spread(s.backgroundColor)>40) say('Look','the state '+t+' is '+c+' on '+s.backgroundColor+' instead of grey'); }
    if (dot) { const r=rect(dot), s=css(dot); if (off(r.width,6,.5) || off(r.height,6,.5)) say('Look','the dot is '+r1(r.width)+' x '+r1(r.height)+' instead of 6 x 6'); if (s.backgroundColor!=='rgb(196, 122, 0)') say('Look','the dot is '+s.backgroundColor+' instead of #C47A00'); if (parseFloat(s.borderTopLeftRadius)<3) say('Look','the dot is not round'); if (dot.title!=='Unsaved changes') say('Clear','the dot has the title '+(dot.title||'nothing')+' instead of Unsaved changes'); }
    if (save) { const s=css(save); look(save,'Save','11.5/600'); if (px(s.borderTopLeftRadius)!==7) say('Look','Save with corners of '+s.borderTopLeftRadius+' instead of 7'); const disabled=save.matches(':disabled,[aria-disabled=true]'); if (s.backgroundColor!==(disabled?'rgb(238, 241, 246)':'rgb(27, 58, 92)')) say('Look','Save is '+s.backgroundColor+' instead of #1B3A5C'); if (s.color!==(disabled?'rgb(42, 51, 70)':'rgb(255, 255, 255)')) say('Look','the word Save is '+s.color+' instead of white'); if (W.dot && parseFloat(s.opacity)<1) say('Look','Save is pale ('+s.opacity+') although a change is not saved'); facts.push('Save '+r1(rect(save).height)+' high, opacity '+s.opacity); }
    if (back) { const s=css(back); if (s.backgroundColor!=='rgb(234, 240, 246)') say('Look','‹ stands on '+s.backgroundColor+' instead of #EAF0F6'); if (px(s.borderTopLeftRadius)!==6) say('Look','‹ with corners of '+s.borderTopLeftRadius+' instead of 6'); if (off(rect(back).height,22,2)) say('Look','‹ is '+r1(rect(back).height)+' px high, 22 in the product offer'); if (text(back)!=='‹') say('Words','‹ reads '+text(back)+' instead of only the sign'); if (back.title!=='Offers') say('Clear','‹ has the title '+(back.title||'nothing')+' instead of Offers'); }
    { const s=css(opener); look(opener,'Offer ⋯','11.5/600'); if (px(s.borderTopLeftRadius)!==7) say('Look','Offer ⋯ with corners of '+s.borderTopLeftRadius+' instead of 7'); const now=[s.backgroundColor,s.color,s.borderTopColor].join(' ');
      facts.push('Offer ⋯ '+now+', '+r1(rect(opener).height)+' high'); if (!W.open) window.__t303Rest=now; else if (window.__t303Rest===now) say('Clear','Offer ⋯ looks the same with its menu open as closed: '+now); }
    // ---- the tabs
    const names=tabs.map(bare), rows=[]; for (const e of tabs) { const m=mid(rect(e)); if (!rows.some(o=>Math.abs(o-m)<=6)) rows.push(m); }
    if (!same(names,WANTED)) say('Layout','the tabs read '+names.join(', ')+' instead of '+WANTED.join(', ')); if (rows.length>1) say('Phone and computer','the tabs stand on '+rows.length+' rows');
    if (tabs.length) { const gap=r1(rect(tabs[0]).top-Z.bottom); facts.push('head to tabs '+gap); if (gap<3 || gap>16) say('Layout','between the head and the tabs are '+gap+' px');
      const gaps=tabs.slice(1).map((e,i)=>[bare(tabs[i])+' and '+bare(e),r1(rect(e).left-rect(tabs[i]).right),rect(e).top-rect(tabs[i]).top]).filter(g=>Math.abs(g[2])<=6); facts.push('tabs apart '+gaps.map(g=>g[1]).join(' ')); for (const g of gaps) if (off(g[1],4,1.5)) say('Layout','between the tabs '+g[0]+' are '+g[1]+' px instead of 4');
      const cap=captions('Offer name')[0], edge=[['‹',back&&rect(back).left],['the first tab',rect(tabs[0]).left],['Offer name',cap&&ink(cap).left]].filter(p=>p[1]!==undefined); facts.push('left edges '+edge.map(p=>r1(p[1])).join(' ')); for (const p of edge.slice(1)) if (off(p[1],edge[0][1],1)) say('Layout',p[0]+' begins at '+r1(p[1])+', '+edge[0][0]+' at '+r1(edge[0][1])+': not one left edge'); }
    for (const e of tabs) { const n=words(text(e)), t=bare(e); if (n>3) say('Words','the tab '+t+' has '+n+' words'); if (!e.matches('button,a,[role=tab]')) say('Controls','the tab '+t+' is '+e.tagName); look(e,'the tab '+t,'11/600'); if (px(css(e).borderTopLeftRadius)!==6) say('Look','the tab '+t+' with corners of '+css(e).borderTopLeftRadius+' instead of 6'); }
    const picked=tabs.filter(e=>!clear(css(e).backgroundColor) && css(e).backgroundColor!=='rgb(255, 255, 255)'); if (!same(picked.map(bare),[W.tab])) say('Clear','the chosen tab is '+(picked.map(bare).join(', ')||'none')+' instead of '+W.tab);
    for (const e of tabs) { const s=css(e), on=picked.includes(e), c=on?'rgb(27, 58, 92)':'rgb(107, 116, 134)'; if (on && s.backgroundColor!=='rgb(234, 240, 246)') say('Look','the chosen tab stands on '+s.backgroundColor+' instead of #EAF0F6'); if (s.color!==c) say('Look',(on?'the chosen tab ':'the tab ')+bare(e)+' is '+s.color+' instead of '+(on?'#1B3A5C':'#6B7486')); }
    for (let p=tabP; p && p!==document.body; p=p.parentElement) if (p.clientWidth && p.scrollWidth>p.clientWidth+1 && css(p).overflowX!=='visible') say('Phone and computer','the row of tabs is '+p.scrollWidth+' px wide in '+p.clientWidth+' and scrolls or is cut');
    // ---- the menu
    if (W.open && !menu) say('Layout','the menu is not open'); if (!W.open && menu) say('Layout','the menu stands open');
    if (menu) { const M=rect(menu), O=rect(opener), s=css(menu), list=press.filter(inMenu).filter(e=>!press.some(o=>o!==e && e.contains(o) && inMenu(o))).sort((a,b)=>rect(a).top-rect(b).top), read=list.map(text), gap=r1(M.top-O.bottom);
      facts.push('menu '+gap+' under, '+r1(M.left)+' to '+r1(M.right)+', '+r1(M.top)+' to '+r1(M.bottom)+'; button '+r1(O.left)+' to '+r1(O.right)); if (off(gap,5,1)) say('Layout','the menu stands '+gap+' px under its button instead of 5');
      if (Math.min(M.right,O.right)-Math.max(M.left,O.left)<O.width/2) say('Layout','the menu does not stand under its button: '+r1(M.left)+' to '+r1(M.right)+', the button '+r1(O.left)+' to '+r1(O.right));
      if (!same(read,ENTRIES)) say('Layout','the menu reads '+read.join(', ')+' instead of '+ENTRIES.join(', ')); if (read.some(t=>/^‹|^Offers$/.test(t))) say('One place','the way back stands in the menu too');
      for (const t of read) if (words(t)>3 && !NAMES.includes(t)) say('Words','the entry '+t.slice(0,60)+' has '+words(t)+' words');
      const whole=plain.find(e=>inMenu(e) && NAMES.includes(mine(e))); if (phone && !whole) say('Layout','the menu does not show the name of the offer'); if (!phone && whole) say('One place','the menu shows the name too, which stands whole in the head');
      if (whole) { facts.push('the name in the menu: '+mine(whole)+', '+r1(ink(whole).height)+' high'); if (whole.closest('button,a,[role=menuitem]')) say('Controls','the name in the menu is a button'); if (cutAt(whole) || css(whole).textOverflow==='ellipsis' && css(whole).whiteSpace==='nowrap' && whole.scrollWidth>whole.clientWidth) say('Phone and computer','the name in the menu is cut'); if (list[0] && rect(whole).bottom>rect(list[0]).top+1) say('Layout','the name does not stand above the entries of the menu'); }
      const lefts=[...(whole?[whole]:[]),...list].map(e=>r1(ink(e).left)); if (Math.max(...lefts)-Math.min(...lefts)>1) say('Layout','the words of the menu begin at '+[...new Set(lefts)].join(', '));
      const need=Math.max(...[...list,...(whole?[whole]:[])].map(e=>ink(e).width)); facts.push('its widest words '+r1(need)+', the menu '+r1(M.width)); if (M.width-need>48) say('Layout','the menu is '+r1(M.width)+' px wide for words of '+r1(need));
      for (const e of list) { const t=text(e); if (ink(e).height>24) say('Phone and computer','the entry '+t+' stands on more than one line'); if (px(css(e).fontSize)!==11.5) say('Look','the entry '+t+' in '+css(e).fontSize+' instead of 11.5'); inter(e,'the entry '+t); if (cutAt(e)) say('Phone and computer','the entry '+t+' is cut'); }
      if (list[0]) facts.push('an entry '+r1(rect(list[0]).height)+' high, inside '+css(list[0]).padding+', '+letters(list[0])+'; Delete… '+list.filter(e=>/^Delete/.test(text(e))).map(e=>css(e).color));
      if (s.backgroundColor!=='rgb(255, 255, 255)') say('Look','the menu is '+s.backgroundColor+' instead of white'); if (s.borderTopColor!=='rgb(214, 221, 232)' || !parseFloat(s.borderTopWidth)) say('Look','the menu has the line '+s.borderTopWidth+' '+s.borderTopColor+' instead of #D6DDE8'); if (px(s.borderTopLeftRadius)!==8) say('Look','the menu with corners of '+s.borderTopLeftRadius+' instead of 8'); if (s.boxShadow==='none') say('Look','the menu has no shadow');
      if (M.left<-.5 || M.top<-.5 || M.right>innerWidth+.5 || M.bottom>innerHeight+.5) say('Phone and computer','the menu ends outside the window: '+[M.left,M.top,M.right,M.bottom].map(r1).join(', '));
      for (const e of list) { const r=rect(e), o=document.elementFromPoint(r.left+r.width/2,mid(r)); if (!o || !e.contains(o)) say('Phone and computer','something lies over the entry '+text(e)); } }
    // ---- inside the window, nothing covered, nothing cut
    const all=[['‹',back],['the state',pill],['Offer ⋯',opener],['Save',save],...tabs.map(e=>['the tab '+bare(e),e])].filter(p=>p[1]);
    for (const [n,e] of [...all,['the name',title]].filter(p=>p[1])) { const r=n==='the name'?T:rect(e); if (r.left<-.5 || r.right>innerWidth+.5) say('Phone and computer',n+' ends outside the window'); if (menu && e!==opener) continue; const o=document.elementFromPoint((r.left+r.right)/2,mid(r)); if (!o || !(e.contains(o) || n==='the name' && o.contains(e))) say('Phone and computer',(o?text(o).slice(0,40)||o.tagName:'nothing')+' lies over '+n); }
    for (const [n,e] of all) { if (cutAt(e)) say('Phone and computer',n+' is cut'); if (n!=='‹' && ink(e).height>24) say('Phone and computer',n+' stands on more than one line'); }
    const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth); if (wide>innerWidth+1) say('Phone and computer','the page is '+wide+' px wide in a window of '+innerWidth);
    return {found,facts}; })()`) as { found: Finding[]; facts: string[] };
  if (tell) print(`T303 | measured | ${tell} | ${seen.facts.join(" | ")}`);
  return seen.found;
}

// ---- what stands under the tabs is old
const dir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
/** The settings under the tabs have orders of their own: told, never red. */
export async function tellOld(l: Lead, screen: string) {
  const old = await l.page.evaluate(`(() => { ${tools([""])}
    const from=tabs.length ? Math.max(...tabs.map(e=>rect(e).bottom)) : Infinity, low=e=>!inMenu(e) && !here(e) && rect(e).top>=from-1 && !(nav && rect(e).left<rect(nav).left-60), out=new Set();
    for (const f of fields.filter(low)) { const s=css(f); if (px(s.fontSize)!==11.5) out.add('Look | boxes in '+s.fontSize+' instead of 11.5'); if (px(s.borderTopLeftRadius)!==7) out.add('Look | boxes with corners of '+s.borderTopLeftRadius+' instead of 7'); if (rect(f).height>32 && !f.matches('textarea')) out.add('Look | boxes '+px(rect(f).height)+' px high'); }
    for (const e of plain.filter(low).filter(e=>e.closest('label') && !e.closest('button'))) { const s=css(e), t=mine(e); if (s.textTransform==='uppercase' || !['10.5px','11.5px'].includes(s.fontSize)) out.add('Look | names in '+s.fontSize+'/'+s.fontWeight+(s.textTransform==='uppercase'?' capitals':'')); if (words(t)>3) out.add('Words | the name '+t.slice(0,60)+' has '+words(t)+' words'); }
    function words(t) { return t.split(' ').filter(w=>/[\\p{L}\\p{N}]/u.test(w)).length; }
    return [...out]; })()`) as string[], d = dir();
  for (const one of old) { const line = `T303 OLD ${one} | ${screen} ${l.width}`; print(line); if (d) appendFileSync(join(d, "old.txt"), line + "\n"); }
}

// ---- planted faults, each taken out again
const UNDO = "for (const back of (window.__t303Undo||[]).reverse()) back(); window.__t303Undo=[];";
const HANDS = `const undo=window.__t303Undo=[], need=(e,n)=>{ if (!e) throw new Error('not there: '+n); return e; };
  const hard=(e,o)=>{ const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty('transition','none','important'); for (const k in o) e.style.setProperty(k,o[k],'important'); };
  const attr=(e,k,v)=>{ const s=e.getAttribute(k); undo.push(()=>s===null?e.removeAttribute(k):e.setAttribute(k,s)); e.setAttribute(k,v); };
  const reword=(e,like,t)=>{ const w=document.createTreeWalker(e,4); let n; while ((n=w.nextNode()) && !like.test(n.data)); if (!n) throw new Error('no such words'); const s=n.data; undo.push(()=>{n.data=s}); n.data=t; };`;
type Fault = [rule: string, what: string, says: RegExp, put: string];
export const AT_REST: Fault[] = [
  ["Layout", "an empty strip of 26 px above the head", /^the head stands [67]\d(\.\d)? px under the row of sections/, "hard(need(zone,'head'),{position:'relative',top:'26px'})"],
  ["One place", "a second Save", /^Save stands in the head 2 times/, "const n=need(save,'Save').cloneNode(true); n.removeAttribute('data-insp-host-save'); save.after(n); undo.push(()=>n.remove())"],
  ["Words", "the tab 'What it sends' with a long name", /^the tab What it sends to partner has 5 words/, "reword(need(tabs.find(e=>bare(e)==='What it sends'),'the tab'),/sends/i,'What it sends to partner')"],
  ["Controls", "'Offer ⋯' navy like Save", /^the head has [12] navy buttons: .*Offer/, "hard(opener,{'background-color':'#1B3A5C'})"],
  ["Look", "the name in 17 px", /^the name in 17\/\d+ instead of 13\/700/, "hard(need(title,'the name'),{'font-size':'17px'})"],
  ["Look", "the state in magenta", /^the state \w+ is rgb\(255, 0, 255\)/, "hard(need(word,'the state'),{color:'#ff00ff'})"],
  ["Look", "‹ with corners of 12 px", /^‹ with corners of 12px instead of 6/, "hard(need(back,'‹'),{'border-radius':'12px'})"],
  ["Minimal", "the head 30 px higher", /^the head is 7\d(\.\d)? px high/, "const h=rect(need(zone,'head')).height+30; hard(zone,{'box-sizing':'border-box',height:h+'px','min-height':h+'px','max-height':'none'})"],
  ["Clear", "‹ without its title", /^‹ has the title Go instead of Offers/, "attr(need(back,'‹'),'title','Go')"],
  ["Phone and computer", "the last tab on a second row", /^the tabs stand on 2 rows/, "hard(need(tabs[tabs.length-1],'a tab'),{position:'relative',top:'28px'})"],
];
export const MENU: Fault[] = [
  ["Layout", "the menu 12 px lower", /^the menu stands 1[67](\.\d)? px under its button/, "const m=need(menu,'the menu'), t=css(m).translate; hard(m,{translate:t==='none'?'0px 12px':t.split(' ')[0]+' '+((parseFloat(t.split(' ')[1])||0)+12)+'px'})"],
  ["Phone and computer", "the menu outside the window", /^the menu ends outside the window/, "const m=need(menu,'the menu'); hard(m,{translate:(innerWidth-rect(m).right+30)+'px 0px'})"],
  ["Look", "the menu with corners of 2 px", /^the menu with corners of 2px/, "hard(need(menu,'the menu'),{'border-radius':'2px'})"],
];
export const CHANGED: Fault[] = [
  ["Look", "the dot in blue", /^the dot is rgb\(0, 0, 255\)/, "hard(need(dot,'the dot'),{'background-color':'#0000ff'})"],
];
/** Each fault put in, heard by the same measurement with its own words, taken out; then everything reads as before. */
export async function planted(l: Lead, want: Want, screen: string, faults: Fault[]): Promise<string[]> {
  const { page } = l, bad: string[] = [], all = async () => (await measure(l, want)).map(key), old = await all();
  for (const [rule, what, says, code] of faults) {
    const no = await page.evaluate(`(() => { ${tools([want.name, ...want.names])} ${HANDS} try { ${code}; return ''; } catch (error) { return String(error); } })()`) as string;
    const news = no ? [] : (await all()).filter(o => !old.includes(o)), heard = news.find(o => o.startsWith(rule + ": ") && says.test(o.slice(rule.length + 2)))?.slice(rule.length + 2);
    if (heard) {
      const on = `PLANTED on ${screen} ${l.width}`, line = `${rule} | ${on} | red: ${heard}`, d = dir(), file = d ? join(d, "BROKEN.md") : "";
      noteBreak(rule, on, heard);
      if (file && !(existsSync(file) && readFileSync(file, "utf8").includes(line))) appendFileSync(file, line + "\n");
    } else bad.push(no ? `could not be put in: ${rule}, ${what}: ${no}` : `not noticed: ${rule}, ${what}; new were ${q(news.slice(0, 6))}`);
    print(`T303 | planted | ${screen} ${l.width} | ${rule}: ${what} | ${heard ? "red: " + heard : no || "NOT NOTICED: " + q(news.slice(0, 6))}`);
    await page.evaluate(UNDO);
    const now = await all(), odd = [...now.filter(o => !old.includes(o)), ...old.filter(o => !now.includes(o)).map(o => "gone: " + o)];
    if (odd.length) return [...bad, `the planted fault "${what}" was not taken out: ${q(odd.slice(0, 6))}`];
  }
  return bad;
}
