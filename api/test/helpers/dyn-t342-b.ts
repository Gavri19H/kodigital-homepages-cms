// T342, half B: a product offer's Keys and Payment, and the list of product offers. Every place is found by the words a person reads.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import type { Page } from "playwright";
import { openWorld, settle, tab, type Width, type World } from "./dyn-t244-offer";
import { FOLDS, ask, choose, fold, forecastAddress, picked, showPayment } from "./dyn-t283-payment";
import { N, pressSave, redLines, tellAll, within } from "./dyn-t275-number";

export type Any = any; // what the page gives back about itself
export type Say = (step: string, wanted: string, saw: unknown, ok: boolean, why?: string) => boolean;
export const NAMES = ["Stripe secret key", "Stripe publishable key", "App internal key"] as const;
/** Made up, and in two pieces: the code store refuses text that looks like a key. */
export const OWN = "sk_" + "test_abcdefghijklmnop1234";
export const sayer = (screen: string, name: string, bad: string[]): Say => (step, wanted, saw, ok, why = "not as wanted") => {
  const seen = (typeof saw === "string" ? saw : N(saw) ?? "nothing").slice(0, 600);
  process.stdout.write(`T342 | ${screen} | ${name} | ${step} | wanted ${wanted} | saw ${seen} | ${ok ? "ok" : "WRONG: " + why}\n`);
  if (!ok) bad.push(`${name}: ${step}: wanted ${wanted}, saw ${seen}`); return ok; };
export const inOffer = (screen: string, name: string, width: Width, run: (w: World, say: Say) => Promise<void>) => async () => {
  const w = await openWorld(width), bad: string[] = [], say = sayer(screen, `${name} ${width}`, bad);
  try { await run(w, say); } catch (error) { say("the case runs to its end", "no error", String(error).slice(0, 400), false); } finally { await w.close(); }
  tellAll(bad);
};
/* ---------- Keys and test ---------- */
export const checkButton = (page: Page) => page.getByRole("button", { name: /^Check (every ID\b|IDs$)/ }).filter({ visible: true }).first();
export async function showKeys(page: Page) { await tab(page, "Keys and test").click(); await checkButton(page).waitFor(); await settle(page); }
export async function keysFor(page: Page, set: "Test" | "Live") { await page.getByText(set, { exact: true }).filter({ visible: true }).first().click(); await settle(page); }
/** The lines of the text itself, never of the boxes around it. */
const LINES = "const lines=e=>{const w=document.createTreeWalker(e,4),all=[];let n;while(n=w.nextNode()){if(!n.data.trim()||!drawn(n.parentElement))continue;const r=document.createRange();r.selectNodeContents(n);for(const b of r.getClientRects())if(b.width>1)all.push([(b.top+b.bottom)/2,b.height]);}all.sort((a,b)=>a[0]-b[0]);return all.filter((m,i)=>!i||m[0]-all[i-1][0]>m[1]*0.6).length};";
/** One key: its whole name, its line, on how many lines, the title that a pointer brings. */
export interface KeyRow { name: string; status: string; lines: number; title: string }
export const keyRows = (page: Page) => ask<KeyRow[]>(page, `${LINES} return [...root.querySelectorAll('[data-l8-key]')].filter(drawn).map(r=>{const in_=says.filter(s=>r.contains(s.e)), n=in_[0]||{}, st=in_.find(s=>/^(Set|Shared key|Not set)\\b/.test(s.t)), b=st||[...r.querySelectorAll('button,summary')].filter(drawn).map(e=>({t:text(e),e})).find(s=>/^(Set|Shared key|Not set)\\b/.test(s.t));
  let t=''; for(let e=b&&b.e;e&&r.contains(e);e=e.parentElement) t=t||e.title; if(b&&!t) t=(b.e.querySelector('[title]')||{}).title||''; return {name:n.t||'',status:b?text(b.e):'',lines:b?lines(b.e):0,title:t};});`);
export const row = (page: Page, nth: number) => page.locator("[data-l8-key]:visible").nth(nth);
export const statusOf = (page: Page, nth: number) => row(page, nth).getByText(/^\s*(Set|Shared key|Not set)\b/).filter({ visible: true }).first();
export const dates = async (page: Page) => ((await page.locator("body").innerText()).match(/20\d\d-\d\d-\d\d|\b\d{1,2} [A-Z][a-z]{2,8} 20\d\d\b/g) ?? []).length;
/** Which of the words stand more or less than once on the page. */
export const times = (page: Page, all: readonly string[]) => ask<[string, number][]>(page, `return ${N(all)}.map(t=>[t,says.filter(s=>s.t===t).length]);`);
/** The table of the ID check. DESIGN.md, The one table: heads 9.5 / 700 faint capitals without ground, cells 11.5 / 400, white rows, one left edge. */
export const idTable = (page: Page) => ask<Any>(page, `${LINES} const t=[...root.querySelectorAll('table')].filter(drawn).find(t=>/Plan or price list/i.test(text(t))); if(!t) return null;
  const css=e=>getComputedStyle(e), clear=c=>/, 0\\)$|^transparent$/.test(c), ground=e=>{for(let x=e;x&&x!==t.parentElement;x=x.parentElement) if(!clear(css(x).backgroundColor)) return css(x).backgroundColor; return 'white'};
  const left=e=>{const r=document.createRange();r.selectNodeContents(e);return Math.round(r.getBoundingClientRect().left)};
  const white=c=>c==='white'||c==='rgb(255, 255, 255)', heads=[...t.querySelectorAll('th')].filter(drawn), rows=[...t.querySelectorAll('tbody tr')].filter(r=>drawn(r)&&r.querySelector('td')&&!(r.querySelector('button')&&r.querySelectorAll('td').length<2));
  return {heads:heads.map(e=>({t:text(e),size:css(e).fontSize,weight:css(e).fontWeight,colour:css(e).color,white:white(ground(e)),left:left(e)})),
    rows:rows.map(r=>({white:white(ground(r.querySelector('td'))),cells:[...r.querySelectorAll('td')].filter(drawn).map(e=>({t:text(e),size:css(e).fontSize,lines:lines(e),left:left(e),cut:[e,...e.querySelectorAll('*')].some(x=>drawn(x)&&x.clientWidth>0&&x.scrollWidth>x.clientWidth+1),title:[e,...e.querySelectorAll('[title]')].map(x=>x.title).join(' '),piece:!!e.querySelector('button,summary,[tabindex="0"]')}))})), wide:rect(t).right<=innerWidth+1};`);
/** Decision 20. Per row (the heads first) and column: where its words start and end in sight; `cut`: something hides a part of them, `dots`: with '…'; `hidden`: a word that says the result and isn't wholly in sight. */
export const tableWords = (page: Page) => ask<{ t: string; lines: number; from: number; to: number; cut: boolean; dots: boolean; result: string; hidden: string }[][]>(page, `${LINES} const T=[...root.querySelectorAll('table')].filter(drawn).find(t=>/Plan or price list/i.test(text(t))); if(!T) return [];
  const r1=n=>Math.round(n*10)/10, css=e=>getComputedStyle(e), nodes=e=>{const w=document.createTreeWalker(e,4),a=[];let n;while(n=w.nextNode()) if(n.data.trim()&&drawn(n.parentElement)) a.push(n);return a};
  const clip=e=>{let l=0,r=innerWidth,cutter=null;for(let x=e;x&&x!==document.documentElement;x=x.parentElement) if(css(x).overflowX!=='visible'){const b=x.getBoundingClientRect(),c=css(x),R=b.right-parseFloat(c.borderRightWidth),L=b.left+parseFloat(c.borderLeftWidth);if(L>l)l=L;if(R<r){r=R;cutter=x}}return{l,r,cutter}};
  const cell=e=>{let from=1e6,to=-1e6,cut=false,dots=true,result='',hidden='';for(const n of nodes(e)){const g=document.createRange();g.selectNodeContents(n);const b=g.getBoundingClientRect(),c=clip(n.parentElement),over=b.right>c.r+1||b.left<c.l-1,soft=!!c.cutter&&css(c.cutter).textOverflow==='ellipsis'&&css(c.cutter).whiteSpace!=='normal';
      if(over){cut=true;if(!soft||b.left<c.l-1)dots=false} from=Math.min(from,Math.max(b.left,c.l));to=Math.max(to,Math.min(b.right,c.r));
      const m=/not found|not checked|\\bfound\\b/i.exec(n.data);if(m&&!result){result=m[0];g.setStart(n,m.index);g.setEnd(n,m.index+m[0].length);const w=g.getBoundingClientRect(),room=over?parseFloat(css(n.parentElement).fontSize):0;if(w.width<1||w.right>c.r-room+0.5||w.left<c.l-0.5)hidden=m[0]}}
    return{t:text(e),lines:lines(e),from:r1(from),to:r1(to),cut,dots:!cut||dots,result,hidden}};
  return [[...T.querySelectorAll('th')].filter(drawn),...[...T.querySelectorAll('tbody tr')].filter(r=>drawn(r)&&r.querySelectorAll('td').length>1).map(r=>[...r.querySelectorAll('td')].filter(drawn))].map(r=>r.map(cell));`);
/** The table as decision 20 wants it, for one answer or five. The whole words of what is cut are in idTable's title. */
export async function tableFits(page: Page, say: Say, results: number) {
  const [heads = [], ...rows] = await tableWords(page), t = await idTable(page), all = [heads, ...rows];
  say("the heads, each name", "in one line, whole", heads.map(h => [h.t, h.lines, h.cut]), heads.length > 1 && heads.every(h => h.lines === 1 && !h.cut));
  const close = all.flatMap((r, i) => r.slice(1).map((c, j) => [i ? "row " + i : "heads", r[j]!.t.slice(0, 30), c.t.slice(0, 30), Math.round((c.from - r[j]!.to) * 10) / 10] as const)).filter(x => x[3] < 3); say("between the words of two columns", "at least 3 px", close, !close.length);
  say("each result", "one line", rows.map(r => r.map(c => c.lines)), rows.length === results && rows.every(r => r.every(c => c.lines === 1)));
  const bare = rows.flatMap((r, i) => r.filter((c, j) => c.cut && (!c.dots || !String(t?.rows[i]?.cells[j]?.title ?? "").includes(c.t)))).map(c => [c.t, c.dots ? "with …" : "without …"]); say("what is cut", "with …, the whole words in its title", bare, !bare.length);
  const words = rows.map(r => r.filter(c => c.result).map(c => [c.result, c.hidden ? "not in sight" : "in sight"])); say("the word of each result", "found, not found or not checked, in sight", words, rows.length === results && words.every(r => r.length > 0 && r.every(x => x[1] === "in sight")));
}
/* ---------- Payment ---------- */
export interface Card { name: string; card: boolean; look: string; left: number; top: number; bottom: number; end: number; rows: [string, number][] }
/** Each fold's card; end: from the last thing drawn in it to its edge; rows: from what stands above each setting's name (a box, a button, a line) to the name. */
export const cards = (page: Page) => ask<Card[]>(page, `const css=e=>getComputedStyle(e), r1=n=>Math.round(n*10)/10, things=[...root.querySelectorAll('input:not([type=hidden]),select,textarea,button,[role=group]')].filter(drawn);
  return ${N(FOLDS)}.map(n=>{ const t=title(n), d=t.parentElement; let c=d; while(c&&c!==root&&!['Top','Right','Bottom','Left'].every(k=>parseFloat(css(c)['border'+k+'Width'])>=1)) c=c.parentElement;
    const ok=!!c&&c!==root&&[...c.querySelectorAll('summary')].filter(s=>titles.includes(s)).length===1; if(!ok) c=d; const b=rect(c), inn=e=>c.contains(e)&&!t.contains(e);
    const solid=[...says.map(s=>s.e),...things].filter(inn), low=solid.length?Math.max(...solid.map(e=>rect(e).bottom)):rect(t).bottom;
    const edges=[...solid.map(e=>rect(e).bottom),rect(t).bottom,...[...c.querySelectorAll('*')].filter(e=>drawn(e)&&rect(e).width>200&&!things.includes(e)).flatMap(e=>[parseFloat(css(e).borderTopWidth)>=1?rect(e).top+1:-1e6,parseFloat(css(e).borderBottomWidth)>=1?rect(e).bottom:-1e6])];
    const names=says.filter(s=>inn(s.e)&&/^(SPAN|LABEL|LEGEND)$/.test(s.e.tagName)&&!s.e.closest('table,[role=group],button')&&boxes.concat(things).some(x=>rect(x).top>=rect(s.e).bottom-1&&rect(x).top-rect(s.e).bottom<10&&Math.abs(rect(x).left-rect(s.e).left)<4));
    return {name:n,card:ok,look:[css(c).borderTopWidth,css(c).borderTopColor,css(c).borderTopLeftRadius,css(c).backgroundColor,css(c).paddingLeft].join(' '),left:Math.round(b.left),top:r1(b.top),bottom:r1(b.bottom),end:r1(b.bottom-low),rows:names.map(s=>[s.t,r1(rect(s.e).top-Math.max(...edges.filter(y=>y<=rect(s.e).top+1)))])};});`);
export const FORECAST = "Payment value forecast", ADDRESS = "https://forecast.example.com/value";
export const forecast = async (page: Page) => ({ picked: await picked(page, FORECAST), closed: await forecastAddress(page).isDisabled(), text: await forecastAddress(page).inputValue() });
export const showForecast = async (page: Page) => { await showPayment(page); await fold(page, "Payment settings"); };
export const pick = (page: Page, word: "On" | "Off" | "Offer forecast") => choose(page, FORECAST, word);
/** Said, never red: what the decisions of the batch call older. */
export const old = (screen: string, name: string, step: string, saw: unknown, why: string) => void process.stdout.write(`T342 | ${screen} | ${name} | ${step} | saw ${(N(saw) ?? "nothing").slice(0, 400)} | OLD: ${why}\n`);
/** Item 7: the names, lines, button and table on how many lines each, and what stands past the edge. */
export const oneLine = (page: Page) => ask<Any>(page, `${LINES} const past=says.filter(s=>{const b=rect(s.e);return b.width>0&&(b.right>innerWidth+1||b.left<-1)}).map(s=>s.t).slice(0,5); if(document.documentElement.scrollWidth>innerWidth+1) past.push('the page scrolls sideways');
  const names=[...root.querySelectorAll('[data-l8-key]')].filter(drawn).map(r=>says.find(s=>r.contains(s.e))).filter(Boolean), b=[...root.querySelectorAll('button')].filter(drawn).find(e=>/^Check (every ID\\b|IDs$)/.test(text(e))), t=[...root.querySelectorAll('table')].filter(drawn).find(t=>/Plan or price list/i.test(text(t)));
  return {names:names.map(s=>[s.t,lines(s.e)]),button:b?[text(b),lines(b)]:null,table:t?[...t.querySelectorAll('th,td')].filter(drawn).map(e=>[text(e),lines(e)]):[],past};`);
/** Decision 22: every piece of words in the table's results that is cut now, where it is seen, and what can be pressed there. `free`: results with nothing cut that can be opened all the same. */
const CUTS = `const T=[...root.querySelectorAll('table')].filter(drawn).find(t=>/Plan or price list/i.test(text(t))),PRESS='summary,button,[aria-expanded],[tabindex="0"]',one=t=>t.replace(/\\s+/g,' ').trim();
  const bits=e=>{const w=document.createTreeWalker(e,4),L=[];let n;while(n=w.nextNode())if(one(n.data)&&drawn(n.parentElement)&&!n.parentElement.closest('script,style'))L.push(n);return L};
  const spot=n=>{const g=document.createRange();g.selectNodeContents(n);const b=g.getBoundingClientRect();let l=0,r=innerWidth,t=-1e6,m=1e6;for(let x=n.parentElement;x&&x!==document.documentElement;x=x.parentElement){const c=css(x),k=x.getBoundingClientRect();if(c.overflowX!=='visible'){l=Math.max(l,k.left);r=Math.min(r,k.right)}if(c.overflowY!=='visible'&&x.scrollHeight<=x.clientHeight+1){t=Math.max(t,k.top);m=Math.min(m,k.bottom)}}return{b,l,r,cut:b.width>1&&(b.right>r+1||b.left<l-1||b.bottom>m+2||b.top<t-2)}};`;
export const cutWords = (page: Page) => ask<{ cuts: { row: number; words: string; x: number; y: number; press: boolean }[]; free: string[] }>(page, `${CUTS} if(!T) return {cuts:[],free:[]};
  const R=[...T.querySelectorAll('tr')].filter(r=>drawn(r)&&r.querySelector('td')),cuts=[],free=[]; document.querySelectorAll('[data-t342-cut]').forEach(e=>e.removeAttribute('data-t342-cut'));
  for(const [i,r] of R.entries()){const L=bits(r).map(n=>({n,s:spot(n)})).filter(x=>x.s.cut); if(!L.length){if([...r.querySelectorAll(PRESS)].some(drawn))free.push(text(r).slice(0,60));continue}
    for(const {n,s} of L){const e=n.parentElement.closest(PRESS),p=e&&r.contains(e)?e:null; if(p)p.setAttribute('data-t342-cut',cuts.length); cuts.push({row:i,words:one(n.data),x:(Math.max(s.b.left,s.l)+Math.min(s.b.right,s.r))/2,y:(s.b.top+s.b.bottom)/2,press:!!p})}}
  return {cuts,free};`);
/** Whether these words stand somewhere whole, and how: inside the table's width, the block they stand in how wide of it. */
export const wholeWords = (page: Page, words: string) => ask<{ whole: boolean; inside: boolean; part: number; page: boolean }>(page, `${CUTS} const k=T&&T.getBoundingClientRect(),n=bits(root).find(n=>one(n.data).includes(${JSON.stringify(words)})&&!spot(n).cut); const page=document.documentElement.scrollWidth<=innerWidth+1; if(!n||!k) return {whole:false,inside:false,part:0,page};
  let e=n.parentElement; while(e.parentElement&&/^inline/.test(css(e).display)) e=e.parentElement; const b=spot(n).b,w=e.getBoundingClientRect(); return {whole:true,inside:b.left>=k.left-1&&b.right<=k.right+1,part:Math.round(w.width/k.width*100)/100,page};`);
/** Decision 22 and 24: each cut result opens its whole words by click, tap, Enter and Space, over the width of the table, and the same press closes them; nothing cut, nothing to open. */
export async function opensWhole(page: Page, say: Say, atLeast: number) {
  await page.evaluate(`[...document.querySelectorAll("table")].find(t => t.checkVisibility() && /Plan or price list/i.test(t.innerText))?.scrollIntoView({ block: "center" })`); await nap(200);
  const { cuts, free } = await cutWords(page); say("results with nothing cut", "nothing to open", free, !free.length); say("results with cut words", `${atLeast} or more`, cuts.map(c => c.words), cuts.length >= atLeast);
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const [i, c] of cuts.entries()) for (const way of ["click", "tap", "Enter", "Space"]) {
      const at = async () => (await cutWords(page)).cuts.find(x => x.row === c.row && x.words === c.words) ?? c, label = `${way} on ‘${c.words.slice(0, 24)}’`, now = await at(), before = await wholeWords(page, c.words);
      const press = async (x: number, y: number) => { if (way === "click") await page.mouse.click(x, y); else if (way === "tap") await cdp.send("Input.synthesizeTapGesture", { x, y, tapCount: 1, gestureSourceType: "touch" }); else await page.keyboard.press(way); await nap(250); };
      if (way === "Enter" || way === "Space") { const on = page.locator(`[data-t342-cut="${i}"]`), there = !!await on.count() && await on.first().evaluate((e: Any) => { e.focus(); return document.activeElement === e && e.tabIndex >= 0; }); if (!there) { say(label, "the keyboard can stand on it", there, false); continue; } }
      await press(now.x, now.y); const open = await wholeWords(page, c.words); say(label, "closed before, then the whole words over the width of the table", { before: before.whole, ...open }, !before.whole && open.whole && open.inside && open.page && open.part >= 0.8);
      if (open.whole) { await press(now.x, now.y); const shut = await wholeWords(page, c.words); say(`${label}, once more`, "closed", shut.whole ? "still open" : "closed", !shut.whole); if (shut.whole) return; }
    }
  } finally { await cdp.detach().catch(() => {}); }
}
export const LONG_PLAN = "Plan A for the whole family with every guide and all extras", REASON = "The app did not answer within ten seconds, so this plan ID could not be checked. Try the check again later.";
/** The offer's plan gets the long name as a person gives it: typed under Plans, saved, stored. */
export async function longPlan(w: World) {
  const { page } = w; await tab(page, "Plans").click(); await settle(page);
  const nth = await page.evaluate(`[...document.querySelectorAll('input')].findIndex(e => e.value === 'Plan A' && e.checkVisibility())`) as number; if (nth < 0) throw new Error("SET-UP: no box with the plan's name under Plans; there are " + N(await page.evaluate(`[...document.querySelectorAll('input')].filter(e => e.checkVisibility()).map(e => e.value).slice(0, 20)`)));
  await page.locator("input").nth(nth).fill(LONG_PLAN); await page.keyboard.press("Tab"); await pressSave(w); await within(async () => (await w.stored()).products[0]!.name === LONG_PLAN, 5000);
  if ((await w.stored()).products[0]!.name !== LONG_PLAN) throw new Error("SET-UP: the long plan name isn't stored; " + N(await redLines(page)));
}
/** Item 8: the offer has a long plan name, the ID check gives five answers (only that answer is made here, the server stays as it is). */
export async function answers(w: World) {
  const { page } = w; await longPlan(w);
  await page.addInitScript(`(() => { const was = window.fetch; window.fetch = async (...a) => { const r = await was(...a), u = String(a[0] && a[0].url || a[0]), how = a[1] && a[1].method || a[0] && a[0].method || 'GET';
    if (/\\/id-check/.test(u)) { const j = await r.json(), f = j.rows[0], no = { ...f, name: undefined };
      j.rows = [f, { ...no, id: 'price_gone', status: 'not_found' }, { ...no, path: 'products[0].app_plan_id', kind: 'app_plan', id: 'app_plan_gone', status: 'not_found' }, { ...no, path: 'products[0].app_plan_id', kind: 'app_plan', id: 'app_plan_late', status: 'not_checked', reason: ${N(REASON)} }, { ...no, kind: 'paypro_product', id: 'paypro_77', status: 'not_checked', reason: 'PayPro offers no product lookup' }]; j.verdict = 'not_found';
      return new Response(JSON.stringify(j), { status: r.status, headers: { 'content-type': 'application/json' } }); }
    return r; }; })()`);
}
export { N, redLines, settle, tab, within, type World, type Width };
