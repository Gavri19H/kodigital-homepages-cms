import type { Locator, Page } from "playwright";
import { noteBreak, type Finding } from "./cms-design";
import { print, saveButton, settle, typeIn } from "./dyn-t244-offer";
import { lineCount, middle, notWhole, shot, still } from "./dyn-t258-new-offer";
import { cardBox, press, reload, stopFaults, tell, type Lead } from "./dyn-t270";

// T270, own: the design of a refused Fixed price (bid) on the page of a stored lead offer, tab Card.
// Red is only what is new after the refusal; what was wrong before it is printed as OLD.
export const BOX = "Fixed price (bid)";
export interface Card { page: Page; box: Locator; save: Locator; /** The offer's own name. */ name: string }
export interface Size { width: number; height: number }
const q = (value: unknown) => JSON.stringify(value);
const mark = (page: Page, which: string) => page.locator(`[data-t270d=${which}]`).first();
const phone = (page: Page) => page.viewportSize()!.width < 900;
const key = (f: Finding) => f.rule + ": " + f.says;
export const fresher = (before: Finding[], after: Finding[]) => after.filter(f => !before.some(old => key(old) === key(f))).map(key);
export function tellOld(what: string, before: Finding[]) { for (const f of before) print(`OLD ${f.rule} | ${what} | ${f.says}`); }

const TOOLS = `const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim(), rect = e => e.getBoundingClientRect(), by = n => document.querySelector('[data-t270d='+n+']');
  const words = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const own = e => [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim());
  const plain = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && own(e) && drawn(e));
  const isRed = e => { const [r,g,b,a] = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return r>=150 && g<=90 && b<=90 && a!==0; };
  const captions = n => plain.filter(e => !e.closest('[role=alert],.form-error,button,select') && [...e.childNodes].some(c => c.nodeType===3 && c.data.trim().replace(/\\s*\\*$/,'').toLowerCase()===n.toLowerCase()));`;
/** Marks the box, its caption, SAVE, the offer's name and the two lines. */
export async function find(c: Card, said: string): Promise<{ under: boolean; atSave: boolean; copies: number; focus: boolean; value: string }> {
  const { page } = c;
  await page.evaluate("document.querySelectorAll('[data-t270d]').forEach(e=>e.removeAttribute('data-t270d'))");
  await c.box.evaluate((e: any) => e.setAttribute("data-t270d", "box"));
  await c.save.evaluate((e: any) => e.setAttribute("data-t270d", "save"));
  return page.evaluate(`(() => { ${TOOLS}
    const box=by('box'), save=by('save'), b=rect(box), s=rect(save), said=${q(said)}, name=${q(c.name)};
    // The caption is a text of its own above the box, no label: the nearest one that stands over it.
    const over=plain.filter(e=>e!==box && !e.contains(box) && !e.closest('[role=alert],.form-error,button,select') && text(e)!=='*').filter(e=>{const r=rect(e); return r.bottom<=b.top+2 && b.top-r.bottom<=24 && r.left<b.right && r.right>b.left;}).sort((x,y)=>rect(y).bottom-rect(x).bottom)[0];
    if (over) over.setAttribute('data-t270d','caption');
    const title=plain.filter(e=>text(e).length>3 && (text(e)===name || text(e).endsWith('…') && name.startsWith(text(e).slice(0,-1)))).sort((x,y)=>rect(x).top-rect(y).top)[0];
    if (title && !title.dataset.t270d) title.setAttribute('data-t270d','title');
    const copies = said ? [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(k=>text(k)===said)) : [];
    const under = copies.find(e => { const r=rect(e); return r.top>=b.bottom-1 && r.top-b.bottom<=16 && r.left<b.right && r.right>b.left; });
    const far = e => Math.abs(rect(e).top-s.top), atSave = copies.filter(e=>e!==under).sort((x,y)=>far(x)-far(y))[0];
    if (under) under.setAttribute('data-t270d','under');
    if (atSave) atSave.setAttribute('data-t270d','atsave');
    return { under:!!under, atSave:!!atSave, copies:copies.length, focus:document.activeElement===box, value:box.value }; })()`) as any;
}
/** The size SAVE has. */
export async function sizeOf(c: Card): Promise<Size> { await settle(c.page); const r = (await c.save.boundingBox())!; return { width: r.width, height: r.height }; }
const inside = (c: Card, all: string[]) => c.page.evaluate(`${q(all)}.filter(n => { const e=document.querySelector('[data-t270d='+n+']'); if (!e) return true; const r=e.getBoundingClientRect(); return r.top<0 || r.left<0 || r.bottom>innerHeight || r.right>innerWidth; })`) as Promise<string[]>;
const why = async (it: Locator) => { const cut = await it.count() ? await notWhole(it) : ""; return cut ? [...new Set(JSON.parse(cut).by as string[])].join("; ") : ""; };
/** As the page stands right after the press, nothing scrolled by the test. */
export async function landed(c: Card, typed: string, seen: Awaited<ReturnType<typeof find>>): Promise<string[]> {
  const bad: string[] = [];
  if (!seen.focus) bad.push("landing: the box has no focus");
  if (seen.value !== typed) bad.push(`landing: the box holds ${q(seen.value)}`);
  for (const which of ["box", "under"]) { const cut = await why(mark(c.page, which)); if (cut) bad.push(`landing, before any scrolling: ${which === "box" ? "the box" : "the line under it"}: ${cut}`); }
  return bad;
}
/** One picture with the box, SAVE and both lines; two when the window can't hold them together. */
export async function picture(c: Card, screen: string): Promise<string[]> {
  const all = ["box", "save", "under", "atsave"], ways: [string, "start" | "center" | "end"][] = [["", "center"], ["save", "start"], ["under", "end"], ["box", "center"]];
  let out: string[] = all;
  for (const [which, block] of ways) {
    if (which) { await mark(c.page, which).evaluate((e: any, at) => e.scrollIntoView({ block: at, behavior: "instant" }), block).catch(() => {}); await still(c.box); }
    out = await inside(c, all);
    if (!out.length) { await shot(c.page, screen); print(`T270 | picture ${screen} | ${c.page.viewportSize()!.width} | the box, SAVE and both lines are in it`); return []; }
  }
  await middle(mark(c.page, "box"));
  const box = await inside(c, ["box", "under"]);
  await shot(c.page, screen);
  await middle(mark(c.page, "save"));
  const save = await inside(c, ["save", "atsave"]);
  await shot(c.page, screen + "-save");
  print(`T270 | picture ${screen} | ${c.page.viewportSize()!.width} | two pictures, together outside: ${out.join(", ")}`);
  return [...box, ...save].map(which => `picture ${screen}: ${which} is not in it`);
}
/** The eight rules on Card. Without a sentence: what is wrong before the refusal. */
export async function measureCard(c: Card, said: string, size: Size): Promise<Finding[]> {
  const { page } = c, seen = await find(c, said), small = phone(page);
  const found = await page.evaluate(`(() => { ${TOOLS}
    const out=[], say=(rule,says)=>out.push({rule,says}), said=${q(said)}, small=${small}, box=by('box'), save=by('save'), S=rect(save);
    const n=captions(${q(BOX)}).length; if (n!==1) say('One place',${q(BOX)}+' stands there '+n+' times');
    const s=getComputedStyle(box), h=rect(box).height;
    if (!box.matches('input[type=text],input[type=number],input:not([type])') || s.backgroundColor!=='rgb(255, 255, 255)' || h>44) say('Controls',${q(BOX)}+' is '+box.tagName+' '+box.type+' '+s.backgroundColor+' '+h+' px high instead of one white text box on one line');
    if (box.scrollWidth>box.clientWidth+1) say('Controls','the amount is cut in its box');
    for (const one of [${q(BOX)},'Price currency','Click link']) if (!captions(one).length) say('Minimal','the common setting '+one+' does not stand open');
    const called=(by('caption')?.textContent||'').trim();
    if (!called.toLowerCase().startsWith(${q(BOX.toLowerCase())})) say('Clear','the line speaks of '+${q(BOX)}+', the box is called '+(called||'nothing'));
    const heard=(box.labels?.[0]?.textContent||box.getAttribute('aria-label')||'').trim(); if (!heard.toLowerCase().startsWith(${q(BOX.toLowerCase())})) say('Clear','a screen reader calls the box '+(heard||'nothing'));
    for (const e of plain.filter(e=>!e.closest('button,select') && text(e) && text(e)!=='*' && (e.closest('[role=alert],.form-error') || isRed(e)))) if (text(e)!==said) say('Words','other words of refusal stand there: '+text(e).slice(0,160));
    const body=text(document.body), odd=body.match(/could not save[^.]*\\.?|validation failed|static_bid_value.{0,40}|must be a positive number/i);
    if (odd) say('Words','the page says '+odd[0]);
    if (text(save)!=='Save') say('Words','SAVE is called '+text(save));
    const wide=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth); if (wide>innerWidth+1) say('Phone and computer','the page is '+wide+' px wide in a window of '+innerWidth);
    if (Math.abs(S.width-${size.width})>1 || Math.abs(S.height-${size.height})>1) say('Phone and computer','SAVE is '+S.width+' x '+S.height+' instead of ${size.width} x ${size.height} without the line');
    if (!said) return out;
    for (const [which,where] of [['under','under the box'],['atsave','at SAVE']]) { const e=by(which);
      if (!e) { say('Layout','no line '+where+': '+said); continue; }
      const s=getComputedStyle(e), r=words(e);
      if (s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the line '+where+' in '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      for (let p=e; p && text(p)===said; p=p.parentElement) { const g=getComputedStyle(p); if (g.backgroundColor!=='rgba(0, 0, 0, 0)' || g.backgroundImage!=='none') say('Look','the line '+where+' has a ground: '+g.backgroundColor); }
      if (r.left<-1 || r.right>innerWidth+1) say('Phone and computer','the line '+where+' ends outside the window: '+r.left+' to '+r.right); }
    const e=by('atsave'); if (e) { const r=words(e), over=Math.min(r.bottom,S.bottom)-Math.max(r.top,S.top);
      if (small) {
        if (r.top<S.bottom-1) say('Layout','the line at SAVE stands beside it: line '+r.top+' to '+r.bottom+', SAVE '+S.top+' to '+S.bottom);
        else if (r.top-S.bottom>40) say('Layout','the line at SAVE stands '+(r.top-S.bottom)+' px under it');
        let head=save; while (head && !head.contains(e)) head=head.parentElement;
        const mates=[...(head||document.body).querySelectorAll('button,a,input,select,summary')].filter(o=>drawn(o) && !o.contains(e) && !e.contains(o) && o!==save).filter(o=>Math.min(r.bottom,rect(o).bottom)-Math.max(r.top,rect(o).top)>2);
        if (mates.length) say('Layout','the line at SAVE has no row of its own: beside it '+mates.map(o=>text(o)||o.tagName).join(', '));
      } else if (over<2 || r.right>S.left+1) say('Layout','the line at SAVE is not left of it on its row: line '+r.left+' to '+r.right+' at '+r.top+' to '+r.bottom+', SAVE from '+S.left+' at '+S.top+' to '+S.bottom); }
    return out; })()`) as Finding[];
  if (seen.copies > 2) found.push({ rule: "Layout", says: `the line stands there ${seen.copies} times instead of twice` });
  const rows = await lineCount(mark(page, "save"));
  if (rows !== 1) found.push({ rule: "Phone and computer", says: `SAVE stands on ${rows} lines` });
  const most = small ? 2 : 1, lines = [["under", "under the box"], ["atsave", "at SAVE"]] as const;
  if (said) for (const [which, where] of lines) if (await mark(page, which).count()) {
    const n = await lineCount(mark(page, which));
    if (n > most) found.push({ rule: "Phone and computer", says: `the line ${where} stands on ${n} lines instead of ${most}` });
  }
  // Only now anything is scrolled.
  for (const [which, what] of [["box", "the box"], ["caption", "the box's name"], ["save", "SAVE"], ["title", "the offer's name"], ...lines.map(([w, where]) => [w, "the line " + where] as const)] as const) {
    const it = mark(page, which);
    if (!await it.count()) { if (which === "caption" || which === "title" && c.name) found.push({ rule: "Look", says: `${what} is not there` }); continue; }
    await middle(it);
    const cut = await why(it);
    if (cut) found.push({ rule: "Look", says: `${what} is not whole: ${cut}` });
  }
  return found;
}

// ---- planted faults: everything put in is taken out again by OUT
const IN = `const by=n=>document.querySelector('[data-t270d='+n+']'), box=by('box'), save=by('save'), undo=window.__t270dUndo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  const all=(e,o)=>{for (const k in o) hard(e,k,o[k]);}, reword=(e,t)=>{const old=[...e.childNodes]; undo.push(()=>e.replaceChildren(...old)); e.replaceChildren(t);};
  const after=(e,n)=>{e.after(n); undo.push(()=>n.remove());}, top=e=>{const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().top;};
  const named=n=>[...document.querySelectorAll('body *')].find(e=>!e.matches('script,style,option') && e.checkVisibility() && [...e.childNodes].some(c=>c.nodeType===3 && c.data.trim().toLowerCase()===n));`;
const OUT = "for (const back of (window.__t270dUndo||[]).reverse()) back(); window.__t270dUndo = [];";
const FAULTS: [rule: string, what: string, says: RegExp, put: string][] = [
  ["Layout", "the line at SAVE hidden", /no line at SAVE/, "hard(by('atsave'),'display','none')"],
  ["One place", "a second Fixed price (bid)", /stands there 2 times/, "let g=by('caption'); while (!g.contains(box)) g=g.parentElement; const n=g.cloneNode(true); n.querySelectorAll('[data-t270d]').forEach(e=>e.removeAttribute('data-t270d')); n.querySelectorAll('[data-t270d-own]').forEach(e=>e.removeAttribute('data-t270d-own')); n.removeAttribute('data-t270d'); after(g,n)"],
  ["Words", "Could not save at SAVE", /could not save/i, "const e=by('atsave'); reword(e,'Could not save: '+e.textContent)"],
  ["Controls", "the box as a slider", /is INPUT range/, "const t=box.type, v=box.value; undo.push(()=>{box.type=t; box.value=v}); box.type='range'"],
  ["Look", "the line under the box in magenta", /under the box in rgb\(255, 0, 255\)/, "hard(by('under'),'color','#ff00ff')"],
  ["Minimal", "Price currency in a closed fold", /Price currency does not stand open/, "let l=named('price currency'); while (!l.querySelector('select')) l=l.parentElement; if (l.contains(box)) throw new Error('its group holds the price box too'); const d=document.createElement('details'); l.before(d); d.append(l); undo.push(()=>d.replaceWith(l))"],
  ["Clear", "the box under another name", /the box is called Amount/, "const w=document.createTreeWalker(by('caption'),4); let n; while ((n=w.nextNode()) && !n.data.trim()); const old=n.data; undo.push(()=>{n.data=old}); n.data='Amount'"],
  ["Phone and computer", "the line under the box in a narrow column", /under the box stands on/, "all(by('under'),{display:'block',width:'60px','white-space':'normal'})"],
  ["Phone and computer", "SAVE on two lines", /SAVE stands on [2-9] lines/, "all(save,{width:'26px','min-width':'0','max-width':'26px',padding:'0','white-space':'normal','word-break':'break-all'})"],
  ["Layout", "the line at SAVE beside it (at 1280: under it)", /beside it: line|not left of it/, "const e=by('atsave'), s=save.getBoundingClientRect(); all(e,{display:'block',position:'relative',top:(innerWidth<900?s.top-top(e):s.bottom+4-top(e))+'px'})"],
  ["Look", "the line at SAVE cut", /the line at SAVE is not whole/, "all(by('atsave'),{display:'block',width:'60px','max-width':'60px','min-width':'0',flex:'none',overflow:'hidden','white-space':'nowrap'})"],
  ["Look", "the line at SAVE in pink", /at SAVE in rgb\(255, 105, 180\)/, "hard(by('atsave'),'color','#ff69b4')"],
  ["Look", "the line at SAVE at 17 px", /at SAVE in .* 17px/, "hard(by('atsave'),'font-size','17px')"],
];
/** Every fault, one after the other: the same measurement has to see it with its own message, and the page has to read as before after the undo. */
export async function plantedCard(c: Card, said: string, size: Size, screen: string): Promise<string[]> {
  const { page } = c, width = page.viewportSize()!.width, bad: string[] = [];
  const now = await find(c, said);
  if (!now.under || !now.atSave) return ["SET-UP: planted faults not proven, the two lines do not stand there"];
  await c.box.evaluate((e: any) => e.setAttribute("data-t270d-own", ""));
  const held: Card = { ...c, box: page.locator("[data-t270d-own]").first() };
  const all = async () => (await measureCard(held, said, size)).map(key), old = await all();
  for (const [rule, what, says, code] of FAULTS) {
    await find(held, said);
    const hurt = await page.evaluate(`(() => { ${IN} try { ${code}; return ''; } catch (error) { return String(error); } })()`);
    if (hurt) print(`T270 | planted | ${width} | ${rule}: ${what} | could not be put in: ${hurt}`);
    await settle(page);
    const news = (await all()).filter(one => !old.includes(one)), red = news.find(one => one.startsWith(rule + ": ") && says.test(one))?.slice(rule.length + 2);
    if (red) noteBreak(rule, `${screen} ${width} ${what}`, red); else bad.push(`not noticed: ${rule}, ${what}; new were ${q(news)}`);
    print(`T270 | planted | ${width} | ${rule}: ${what} | ${red ? "red: " + red : "NOT NOTICED: " + q(news)}`);
    await page.evaluate(OUT);
    await settle(page);
    const back = await all(), odd = [...back.filter(one => !old.includes(one)), ...old.filter(one => !back.includes(one)).map(one => "gone: " + one)];
    if (odd.length) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(odd)}`];
  }
  return bad;
}

// ---- the window Create an Offer
/** Which of these is not whole; each scrolled to first. */
export async function cuts(parts: [string, Locator][]): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const [what, it] of parts) {
    if (!await it.count()) { out.push({ rule: "Look", says: `${what}: not there` }); continue; }
    await middle(it.first());
    const cut = await why(it.first());
    if (cut) out.push({ rule: "Look", says: `${what} is not whole: ${cut}` });
  }
  return out;
}
/** A picture that shows what it is for. */
export async function pictureOf(it: Locator, screen: string): Promise<string[]> {
  const page = it.page();
  await middle(it);
  const r = (await it.boundingBox())!, v = page.viewportSize()!;
  await shot(page, screen);
  return r.y >= 0 && r.x >= 0 && r.y + r.height <= v.height + 1 && r.x + r.width <= v.width + 1 ? [] : [`picture ${screen}: what it is for is not in it`];
}

// ---- the page of a stored lead offer: the set-up is the rows' own (dyn-t270.ts)
export const cardOf = (l: Lead, name = ""): Card => ({ page: l.page, box: cardBox(l.page), save: saveButton(l.page).first(), name });
/** The stored offer under another name, written past the page; the page is opened anew on Card. */
export async function rename(l: Lead, name: string) {
  const said = await l.page.evaluate(`(async () => { const at=${q("/api/admin/leadgen/offers/")}+${q(l.id)}, r=await fetch(at,{cache:'no-store'}), all=await r.json(), it='static_bid_value' in all ? all : all.offer;
    const key=Object.keys(it).find(k=>/name/.test(k) && /^Lead \\d+$/.test(it[k])); if (!key) return 'no name in '+Object.keys(it).join(', ');
    const a=await fetch(at,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({[key]:${q(name)}})}); return a.ok ? '' : a.status+' '+(await a.text()).slice(0,300); })()`) as string;
  if (said) throw new Error("SET-UP: the offer gets no long name: " + said);
  await reload(l);
}
/** One refused amount on Card: old faults told, the landing, one picture, the measures; then, if asked, the planted faults. */
export async function refusedCard(l: Lead, c: Card, typed: string, said: string, screen: string, plant: boolean): Promise<string[]> {
  const { page } = l, what = `${screen} ${l.width}`;
  await typeIn(page, c.box, typed);
  const size = await sizeOf(c), before = await measureCard(c, "", size);
  tellOld(what, before);
  await c.box.focus();
  const t = await press(l, typed, said), findings = [tell(l, "design " + screen, t, said, stopFaults(t, said))];
  const seen = await find(c, said);
  findings.push(...await landed(c, typed, seen), ...await picture(c, screen));
  const after = await measureCard(c, said, size), told = await lineCounts(page);
  print(`T270 | ${what} | SAVE without the line ${q(size)}, with it ${q(await sizeOf(c))} | lines ${told}`);
  findings.push(...fresher(before, after));
  if (plant) findings.push(...await plantedCard(c, said, size, screen));
  return findings;
}
const lineCounts = async (page: Page) => { const out: string[] = []; for (const which of ["under", "atsave"]) if (await mark(page, which).count()) out.push(`${which} ${await lineCount(mark(page, which))}`); return out.join(", "); };
/** Another refusal at SAVE than the price's: an emptied price. Only told, never red. */
export async function otherRefusal(l: Lead): Promise<void> {
  const { page } = l, c = cardOf(l), said = "Could not save: This offer needs a price.";
  await typeIn(page, c.box, "7");
  await page.keyboard.press("Backspace");
  const size = await sizeOf(c), value = await c.box.inputValue();
  await c.save.click();
  const read = () => page.evaluate(`(() => { ${TOOLS} const e=[...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style')&&drawn(e)&&text(e).startsWith(${q(said)})&&![...e.children].some(k=>text(k).startsWith(${q(said)})))[0];
    if (!e) return null; e.setAttribute('data-t270d','other'); const s=getComputedStyle(e), r=words(e); return {words:text(e),color:s.color,ground:s.backgroundColor,size:s.fontSize,weight:s.fontWeight,left:r.left,right:r.right,top:r.top,bottom:r.bottom}; })()`);
  let line = await read();
  for (const end = Date.now() + 5000; !line && Date.now() < end; line = await read()) await page.waitForTimeout(50);
  await settle(page);
  line = await read();
  const save = await c.save.boundingBox(), rows = await lineCount(c.save), own = await mark(page, "other").count() ? await lineCount(mark(page, "other")) : 0;
  print(`T270 | other refusal | ${l.width} | the box ${q(value)} | line ${q(line)} on ${own} rows | SAVE ${q(save)} on ${rows} rows, without a line ${q(size)} | page ${await page.evaluate("document.documentElement.scrollWidth")} px wide`);
  if (!line) print(`T270 | other refusal | ${l.width} | no such line; red words: ${q(await page.evaluate(`(() => { ${TOOLS} return plain.filter(isRed).map(text); })()`))}`);
  await c.save.scrollIntoViewIfNeeded();
  await shot(page, "price-empty");
}
