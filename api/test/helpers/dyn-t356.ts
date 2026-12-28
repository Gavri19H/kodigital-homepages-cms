import { mkdirSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { EDITOR, type Stage, type Tab } from "./t39-stage";
type At = Page | Locator;
type Mine = (method: string, path: string) => boolean;
const N = JSON.stringify, nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// 1 OPEN
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export async function openAt(s: Stage, url: string, width: number, ready: string, before?: (p: Tab) => Promise<unknown>): Promise<Tab> {
  const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15000);
  await before?.(p); // answers() goes here: its script must be in the page before the page loads
  await p.goto(url); await p.locator(ready).filter({ visible: true }).first().waitFor(); await settle(p); return p; }
export async function openTab(p: Page, tabs: string, name: string) { const tab = await byName(p, name, tabs);
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click(); await settle(p);
  check(await tab.getAttribute("aria-selected") === "true", "tab " + name + " is open", await tab.getAttribute("aria-selected")); }
// 2 NAMES
export async function byName(area: At, name: string, css = "button, a, summary, [role=button], [role=tab], [role=menuitem]") {
  const all = area.locator(css), names = await all.evaluateAll((es: any[]) => es.map(e => {
    const out: string[] = [], walker = e.ownerDocument.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, [aria-hidden=true]") &&
      n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(n.data);
    return out.join(" ").replace(/\s+/g, " ").trim(); })); const hit = names.flatMap((n, i) => n === name ? [i] : []);
  check(hit.length === 1, `one "${name}" in sight`, names.filter(Boolean)); return all.nth(hit[0]!); }
// 3 PLACES
export async function toTop(inner: Locator) {
  await inner.evaluate((e: any) => { for (let up = e; up; up = up.parentElement) up.scrollTop = 0; e.ownerDocument.defaultView.scrollTo(0, 0); });
  await settle(inner.page()); }
export async function notWhole(item: Locator): Promise<string> { check(await item.count() === 1, "one element to measure", await item.count());
  return item.evaluate((e: any) => { const w = globalThis as any, d = w.document, r = e.getBoundingClientRect(), by: string[] = [];
    let left = Math.max(r.left, 0), top = Math.max(r.top, 0), right = Math.min(r.right, w.innerWidth), bottom = Math.min(r.bottom, w.innerHeight);
    for (let p = w.getComputedStyle(e).position === "fixed" ? null : e.parentElement; p && p !== d.body && p !== d.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; }
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) by.push("not drawn");
    if (left > r.left + 1 || top > r.top + 1 || right < r.right - 1 || bottom < r.bottom - 1) by.push("cut by the window or a scrolling area");
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches("input, textarea")) by.push("its own words are cut");
    if (!by.length) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = d.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) by.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing")); }
    return by.length ? JSON.stringify({ by, left: r.left, top: r.top, right: r.right, bottom: r.bottom, window: [w.innerWidth, w.innerHeight] }) : "";
  }); }
export const lineCount = (item: Locator): Promise<number> => item.evaluate((e: any) => {
  const d = e.ownerDocument, walker = d.createTreeWalker(e, 4), lines: { top: number; bottom: number }[] = []; for (let n; (n = walker.nextNode());) {
    if (!n.data.trim() || n.parentElement.closest("svg") || !n.parentElement.checkVisibility()) continue;
    const range = d.createRange(); range.selectNodeContents(n);
    for (const b of range.getClientRects()) if (b.width > 0 && !lines.some(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) >= 1)) lines.push(b);
  } return lines.length; });
export async function withoutMessages<T>(p: Page, read: () => Promise<T>): Promise<T> { const css = "[role=alert], [role=status], .form-error";
  await p.evaluate(`window.__hid = [...document.querySelectorAll(${N(css)})].map(e => [e, e.getAttribute("style")]); for (const [e] of window.__hid) e.style.setProperty("display", "none", "important")`);
  await settle(p); try { return await read(); }
  finally { await p.evaluate(`for (const [e, s] of window.__hid) s === null ? e.removeAttribute("style") : e.setAttribute("style", s)`); await settle(p); }
}
// 4 MESSAGES AND THE DOT
export const line = (at: At, words: string) => at.getByText(words, { exact: true }).filter({ visible: true });
export async function stands(it: Locator, ms = 5000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count() !== 1;) await nap(40); const first = await it.count();
  await nap(500); await settle(it.page()); const then = await it.count();
  return first === 1 && then === 1 ? "" : `the line stood ${first} times, half a second later ${then} times. The page: ${(await it.page().locator("body").innerText()).slice(0, 600)}`;
}
export async function gone(it: Locator, ms = 1000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count();) await nap(50); const left = await it.count();
  await nap(500); await settle(it.page()); const back = await it.count();
  return left ? `after ${ms} ms the line still stands ${left} times` : back ? "the line came back" : ""; }
export async function dot(p: Page, wanted: boolean, ms = 2000): Promise<string> {
  const read = () => p.locator(".studio-unsaved").evaluateAll((es: any[]) => es.filter(e =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0)
    .map(e => (globalThis as any).getComputedStyle(e).backgroundColor + " " + e.getBoundingClientRect().width));
  const right = (d: string[]) => wanted ? d.length === 1 && d[0] === "rgb(196, 122, 0) 6" : !d.length;
  if (!wanted) await nap(400); // the page draws the dot about 300 ms after the change: none yet is no proof
  let seen = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(seen);) { await nap(40); seen = await read(); }
  return right(seen) ? "" : `${wanted ? "one orange dot" : "no dot"} expected, saw ${N(seen)}`; }
// 5 THE SAVE AND ITS ANSWER
export type Way = "right" | "refused" | "lost" | "late";
export interface Asked { way: Way; path: string; body: string; match: string; status: number }
function cutReader() { const win = globalThis as any, real = win.fetch.bind(win); win.fetch = async (...args: any[]) => {
    const reply = await real(...args); if (!reply.headers.has("x-test-cut")) return reply; const bytes = new Uint8Array(await reply.arrayBuffer());
    let sent = false; return new win.Response(new win.ReadableStream({ pull(c: any) {
      if (!sent) { sent = true; c.enqueue(bytes); } else c.error(new TypeError("network error"));
    } }, { highWaterMark: 0 }), { status: reply.status, headers: reply.headers }); }; }
export async function answers(s: Stage, p: Tab, mine: Mine, refusal = () => Response.json({ error: "x".repeat(200) }, { status: 422 })) {
  const it = { way: "right" as Way, asked: [] as Asked[], release: () => {} }; await p.addInitScript(cutReader);
  await p.route(u => u.origin === EDITOR, async route => { const r = route.request(), u = new URL(r.url());
    if (!mine(r.method(), u.pathname)) return route.fallback(); const way = it.way, headers = await r.allHeaders(), body = r.postData() ?? "";
    it.way = "right"; // one press, one answer: the next Save is an ordinary one again
    const one: Asked = { way, path: u.pathname, body, match: headers["if-match"] ?? "", status: 0 };
    const held = way === "late" ? new Promise<void>(done => { it.release = done; }) : null;
    it.asked.push(one); p.sent.push({ method: r.method(), path: u.pathname + u.search, status: 0, body });
    const reply = way === "refused" ? refusal() : await s.ask(u.pathname + u.search, { method: r.method(), headers, body });
    const words = await reply.text(); one.status = p.sent.at(-1)!.status = reply.status; // from here on it is stored
    await held; const cut: Record<string, string> = way === "lost" ? { "x-test-cut": "1", "content-length": String(Buffer.byteLength(words)) } : {};
    await route.fulfill({ status: reply.status, headers: { ...Object.fromEntries(reply.headers), ...cut }, body: way === "lost" ? words.slice(0, 1) : words }).catch(() => {});
  }); return it; }
export async function pressAndHear(p: Page, press: Locator, mine: Mine, said: Locator): Promise<string> { let heard = false;
  const answer = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname), { timeout: 10_000 }).finally(() => { heard = true; });
  const [res] = await Promise.all([answer, press.click().then(async () => { // a screen in a live funnel asks first
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    for (; !heard; await nap(50)) if (await all.count()) return all.click(); })]);
  await Promise.race([res.finished().catch(() => null), nap(3000)]); // an answer cut on the wire never "finishes"
  return stands(said); }
export const writes = (p: Tab) => p.sent.filter(w => !/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
export function countRows(s: Stage, table: string) { s.db.exec(`CREATE TEMP TABLE IF NOT EXISTS test_writes(t TEXT);
    CREATE TEMP TRIGGER IF NOT EXISTS test_u_${table} AFTER UPDATE ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;
    CREATE TEMP TRIGGER IF NOT EXISTS test_i_${table} AFTER INSERT ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;`);
  return () => Number((s.db.prepare("SELECT count(*) AS n FROM test_writes WHERE t = ?").get(table) as { n: number }).n); }
export async function otherWindow(s: Stage, url: string, width: number, ready: string, mine: Mine, change: (p: Tab) => Promise<unknown>, save: (p: Tab) => Promise<unknown>) {
  const p = await openAt(s, url, width, ready); try { const n = writes(p).length; await change(p); await save(p);
    const own = writes(p).slice(n).filter(w => mine(w.method, w.path));
    check(own.length === 1 && own[0]!.status === 200, "the other window saved once", own); } finally { await p.context().close(); } }

import { it } from "vitest";
import { openStage } from "./t39-stage";
import { picture } from "./cms-design";
import { FIVE, entry, filled, open, openMenu, pressEntry, pressTab, read, say, tabAt } from "./dyn-t303";
import type { Width } from "./dyn-t253";
import { openWorld, type World as WindowWorld } from "./dyn-t265-lead";
export const widths = [390, 1280] as const;
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export async function tab(p: Page, name: string) {
  await read(p);
  if (FIVE.includes(name) && !await tabAt(p, name).count()) { await openMenu(p); await pressEntry(p, name); }
  else await pressTab(p, name);
  await settle(p);
}
export async function saved(width: number, body: (p: Tab, s: Stage, id: string) => Promise<void>) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try { const {p,id} = await open(s,width); await body(p,s,id); } finally { await s.close(); }
}
export async function modal(width: Width, body: (p: Page, w: WindowWorld) => Promise<void>) {
  const w = await openWorld(width); try { await body(w.page,w); } finally { await w.close(); }
}
export async function duplicate(p:Page,r:Report,withCap=false){
  const menu=await openMenu(p), actions=[...menu.tabs,...menu.menu??[]].map(t=>t.text);
  if(!actions.some(t=>/A\/B|variant|experiment/i.test(t)))r.absent("no A/B action among "+N(actions));
  const previous=new URL(p.url()).pathname;
  await entry(p,"Duplicate…").click();await settle(p);
  const dialog=visible(p,'dialog,[role=dialog]').filter({hasText:"Duplicate offer"}).first();
  await dialog.getByLabel(/New offer name/i).fill("Autumn copy");
  await dialog.getByLabel(/New default placement/i).fill("pl-copy");
  if(withCap)await dialog.getByLabel(/Copy cap settings/i).check();
  const [result]=await Promise.all([p.waitForResponse(res=>new URL(res.url()).pathname.endsWith("/duplicate")),buttons(dialog,"Create draft").click()]);
  if(!result.ok())throw new Error("Duplicate "+result.status()+" "+await result.text());
  await p.waitForURL(url=>url.pathname.includes("/offers/")&&url.pathname!==previous);
  await filled(p);
  return new URL(p.url()).pathname.split("/offers/")[1]!.split("/")[0]!;
}
export async function fold(p: Page, name: string) {
  const summary = visible(panel(p),"summary,[aria-expanded]").filter({hasText:name}).first();
  if (await summary.count() && await summary.evaluate((e:any)=>e.tagName==="SUMMARY"?!e.parentElement.open:e.getAttribute("aria-expanded")==="false")) await summary.click();
  await settle(p);
}
import { judge, labels, twice, noteBreak, type Finding } from "./cms-design";
import { RULES } from "./dyn-t287";
export const panel = (p: Page) => visible(p,'[role=tabpanel], [data-insp-tab], [data-insp-tab-panel]').first();
export const visible = (root: At, css: string) => root.locator(css).filter({visible:true});
export function field(root:Locator, name:string) {
  return root.getByLabel(new RegExp("^\\s*"+name+"(?:\\s|$)","i")).and(root.locator("input,select,textarea")).filter({visible:true}).first();
}
export const buttons = (root: At, name: string) => root.getByRole("button",{name,exact:true}).filter({visible:true});
export type Report = { saw: (what:string, observation:unknown)=>void; want: (ok: unknown, what:string, saw:unknown)=>void; old: (ok:unknown, what:string, saw:unknown)=>void; absent:(why:string)=>void };
export function row(width: Width, name: string, run: (r:Report)=>Promise<void>) {
  it(name+" "+width, async()=>{
    const bad:string[]=[], facts:string[]=[]; let absent="";
    const detail = (what:string, x:unknown)=>what+" "+N(x);
    try {
      await run({saw:(what,x)=>facts.push(detail(what,x)),want:(ok,what,x)=>{if(!ok)bad.push(detail(what,x));},
        old:(ok,what,x)=>{if(!ok)say("OLD.md","OLD "+name+" "+width+" "+detail(what,x));},absent:why=>{absent=why;}});
    } catch(e) { bad.push(String(e)); }
    const why = [...bad,...facts,absent].filter(Boolean).join(" | ").replace(/\s+/g," ");
    say("CASES.md",`CASE ${name.split(" ")[0]} ${width} ${bad.length?"RED":absent?"NOT HERE":"RIGHT"}: ${name.slice(name.split(" ")[0]!.length).trim()} ${why || "all checks passed"}`);
    if(bad.length) throw new Error(name+" "+width+" "+why);
  }, 170000);
}

// Text nodes also catch the bare name beside a box and the caption above a widget.
export type Word = { name:string; size:string; weight:string; transform:string; lines:number; x:number; y:number; end:number; bottom:number; tag:string; clipped:boolean };
export const words = async (root: Locator):Promise<Word[]> => {
  await root.evaluate((e:any)=>e.dataset.t356Words="");
  const result=await root.page().evaluate(`(() => {
  const e=document.querySelector('[data-t356-words]');
  const w = document.createTreeWalker(e,4), result=[];
  for(let n;(n=w.nextNode());) {
    const p=n.parentElement, css=getComputedStyle(p);
    if(!n.data.trim()||p.closest("script,style,svg,option,textarea,[aria-hidden=true]"))continue;
    let up=p;while(up&&getComputedStyle(up).display==='contents')up=up.parentElement;
    if(!up?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
    const range=document.createRange();range.selectNodeContents(n);
    const rects=[...range.getClientRects()].filter(b=>b.width>0&&b.height>0);if(!rects.length)continue;
    const b=range.getBoundingClientRect();
    result.push({name:n.data.trim().replace(/\\s+/g," ").replace(/\\s*\\*$/,""), size:css.fontSize, weight:css.fontWeight, transform:css.textTransform,
      lines:new Set(rects.map(b=>b.top)).size,x:b.left,y:b.top,end:b.right,bottom:b.bottom,tag:p.tagName,clipped:cut(p,b)});
  } return result;
  // A range includes text hidden behind an ellipsis. Check the clipping ancestors.
  function cut(p,b) {
    if(b.left < -1 || b.right>innerWidth+1)return true;
    for(let n=p;n&&n!==document.body;n=n.parentElement){
      const c=getComputedStyle(n),r=n.getBoundingClientRect();
      if(c.display==="contents")continue;
      if(c.overflowX!=="visible"&&(b.left<r.left-1||b.right>r.right+1))return true;
      if(/hidden|clip/.test(c.overflowY)&&(b.top<r.top-1||b.bottom>r.bottom+1))return true;
    }
    return false;
  }
})()`) as Word[];
  await root.evaluate((e:any)=>e.removeAttribute('data-t356-words'));return result;
};
export async function names(root: Locator, r: Report, expected: string[], styled: string[] = []) {
  const text=await words(root), all=text.map(t=>t.name);
  const repeated=expected.filter(n=>all.filter(x=>x===n).length!==1);
  r.want(!repeated.length,"missing or repeated "+N(repeated),all);
  const wrong=text.filter(t=>styled.includes(t.name)&&(t.transform==="uppercase"||parseFloat(t.size)>11.5));
  r.want(!wrong.length,"label style",wrong);
  return text;
}
export async function boxesLikePartner(root: Locator, r: Report) {
  const boxes = await visible(root,'input:not([type=radio],[type=checkbox],[type=hidden],[type=file]), select, textarea')
    .evaluateAll((es:any[])=>es.filter(e=>e.getBoundingClientRect().width>5).map(e=>{
      const c=e.ownerDocument.defaultView.getComputedStyle(e);
      return [e.id||e.placeholder||e.name||e.tagName,c.fontSize,c.borderTopLeftRadius,c.paddingTop,c.paddingLeft,c.backgroundColor];
    }));
  const wrong=boxes.filter(([,size,corner,top,left])=>Math.abs(parseFloat(size)-11.5)>.5||Math.abs(parseFloat(corner)-7)>1||Math.abs(parseFloat(top)-6)>2||Math.abs(parseFloat(left)-8)>2);
  r.want(!wrong.length,"boxes unlike Partner",wrong);
  r.saw("visible boxes",boxes.length);
}
export async function whole(l:Locator,r:Report,what:string) {
  await l.scrollIntoViewIfNeeded(); await settle(l.page());
  const lines=await lineCount(l), cut=await notWhole(l);
  r.want(lines===1&&!cut,what,{lines,cut,text:await l.innerText()});
}
export async function waitUntil(p:Page, test:()=>Promise<boolean>, ms=4000) {
  for(const end=Date.now()+ms;Date.now()<end;){if(await test())return true;await p.waitForTimeout(50);}
  return test();
}

const ROOT="[data-t356-region]";
async function measure(p:Page) {
  const region={root:ROOT,panelSpacing:true};
  const findings:Finding[]=[...await judge(p,region),...twice(await labels(p,ROOT))];
  const bounds = await p.evaluate(`(() => { const e=document.querySelector('${ROOT}');
    const r=e.getBoundingClientRect(), rect=x=>x.getBoundingClientRect(), children=[...e.children].filter(x=>x.checkVisibility()&&rect(x).height>0);
    const all=[...e.querySelectorAll('*')].filter(x=>x.checkVisibility()&&rect(x).width>0);
    const show=x=>(x.innerText||x.id||x.tagName).trim().slice(0,45);
    const controls=all.filter(x=>x.matches('button,input,textarea,select,summary,[role=switch]'));
    const columns=controls.filter(x=>rect(x).left<r.left-1||rect(x).right>r.right+1);
    const max=Math.max(r.height,e.scrollHeight,...children.map(x=>rect(x).bottom-r.top));
    const wide=all.filter(x=>rect(x).right>innerWidth+1||rect(x).left< -1);
    return {columns:columns.map(show),width:innerWidth,wide:wide.map(show),max,room:innerHeight===844?844:innerHeight-Math.max(0,r.top),scroll:[scrollY,e.scrollTop]};
  })()`) as {columns:string[];width:number;wide:string[];max:number;room:number;scroll:number[]};
  if(bounds.columns.length)findings.push({rule:"Layout",says:"controls outside their column "+N(bounds.columns)});
  if(bounds.wide.length)findings.push({rule:"Phone and computer",says:"outside "+bounds.width+" "+N(bounds.wide)});
  if(bounds.max>bounds.room+1)findings.push({rule:"Minimal",says:"height and space "+N(bounds)});
  for(const w of await words(p.locator(ROOT))) {
    if(w.name.split(" ").length>12)findings.push({rule:"Words",says:"paragraph "+w.name});
    if(w.tag==="BUTTON"&&w.size!=="11.5px")findings.push({rule:"Look",says:w.name+" button "+w.size});
  }
  return findings;
}
const changes = {
  Layout:'<button style="position:relative!important;left:-2000px!important">Outside</button>',
  Minimal:'<div style="height:4200px!important;flex:none!important">Tall</div>',
  "One place":'<label>Planted twice</label><label>Planted twice</label>',
  Words:'<p>This sentence has far more than twelve words and has no place in the settings</p>',
  Controls:'<input type="file">',
  Look:'<button style="font-size:19px!important;background:#ff69b4!important">Pink</button>',
  "Phone and computer":'<div style="width:2500px!important;min-width:2500px!important">Wide</div>',
};
export async function design(root: Locator, screen:string, r:Report, plant=true, focus?:Locator) {
  const p=root.page(), width=p.viewportSize()!.width;
  await p.locator(ROOT).evaluateAll((es:any[])=>es.forEach(e=>e.removeAttribute("data-t356-region")));
  await root.evaluate((e:any)=>e.dataset.t356Region=""); await toTop(root);
  if(focus&&await focus.count()){
    await focus.evaluate((e:any)=>e.scrollIntoView({block:"center"}));await settle(p);
  }
  await picture(p,"lead-offer-"+screen);
  if(focus)await toTop(root);
  const before=await withoutMessages(p,()=>measure(p));
  for(const f of before)say("OLD.md",`OLD Design ${f.rule} lead-offer-${screen} ${width} | ${f.says}`);
  if(!plant)return;
  const evidence:string[]=[];
  for(const rule of RULES){
    const name=`Design ${rule} lead-offer-${screen} ${width}`;
    await root.evaluate((e:any,html:string)=>{const d=e.ownerDocument.createElement("div");d.dataset.t356Fault="";d.innerHTML=html;e.append(d);},changes[rule]);
    await settle(p);
    const red=(await withoutMessages(p,()=>measure(p))).find(f=>f.rule===rule&&!before.some(b=>b.rule===rule&&b.says===f.says));
    await p.locator("[data-t356-fault]").evaluateAll((es:any[])=>es.forEach(e=>e.remove()));await settle(p);
    r.want(red,name+" missed planted fault",changes[rule]);
    if(red){
      noteBreak(rule,name+" "+changes[rule],red.says);
      evidence.push(rule+" | "+name+" "+changes[rule]+" | red: "+red.says.replace(/\s+/g," "));
    }
    console.log(name,red?"planted fault caught":"missed",N(before.filter(b=>b.rule===rule)));
  }
  // Each suite runs in a separate worker. Keep proof with a unique path
  // even if the runner collects several workers' BROKEN.md into one folder.
  const dir=process.env.DESIGN_PICS;
  if(dir){
    const folder=dir+"/lead-offer-"+screen+"-"+width;
    mkdirSync(folder,{recursive:true});
    writeFileSync(folder+"/BROKEN.md",evidence.join("\n")+"\n");
  }
  r.saw("planted faults caught on "+screen,evidence.map(line=>line.split(" | ")[0]));
}

// Unlike Stage, the T253 and T265 openers own the routes. Intercept fetch in this
// window only. Let a real write finish before cutting its body or holding it.
export type Action = "Card"|"Who gets it"|"version"|"create";
type Fault = "field"|"unknown"|"empty"|"text"|"broken"|"offline"|"5xx"|"lost"|"late"|"right";
const refused = "Not saved. Try again.", uncertain = "Save not confirmed. Try again.";
const leak = "PrivateServerDetail".repeat(12);
type Log = {method:string; path:string; status:number; match:string; fault:Fault};
async function intercept(p:Page, action:Action) {
  await p.evaluate(`(() => {
    const real=window.fetch.bind(window), base='/api/admin/leadgen/offers', action=${N(action)}, leak=${N(leak)};
    const q=window.t356={fault:'right',log:[],down:false};
    window.fetch=async (...args)=>{
      const [url,init={}]=args, path=new URL(url.url||url,location.href).pathname,
        method=init.method||url.method||'GET', match=new Headers(init.headers||url.headers).get('if-match')||'';
      if(!path.startsWith(base))return real(...args);
      if(method==='GET'){
        q.log.push({method,path});
        if(q.down)throw new TypeError(leak);
        return real(...args);
      }
      if(!(action==='version'?method==='POST'&&path.endsWith('/payload-schemas'):action==='create'?method==='POST'&&path===base:
        method==='PATCH'&&path.split('/').length===6))return real(...args);
      const fault=q.fault; q.fault='right';
      const log={method,path,match,status:0,fault}; q.log.push(log);
      if(fault==='offline'){q.down=true;log.status=-1;throw new TypeError(leak);}
      if(fault==='5xx')q.down=true;
      if(['field','unknown','empty','text','broken','5xx'].includes(fault)){
        log.status=fault==='5xx'?503:422;
        const field=({Card:'static_headline','Who gets it':'cap_amount',version:'schema_json',create:'offer_name'})[action];
        const body=fault==='empty'?'':fault==='text'?leak:fault==='broken'?'{':JSON.stringify({error:leak,code:'unknown',...(fault==='field'?{field,fields:{[field]:leak}}:{})});
        return new Response(body,{status:log.status,headers:{'content-type':'application/json'}});
      }
      const res=await real(...args); log.status=res.status;
      if(fault==='late')await new Promise(done=>q.release=done);
      if(fault!=='lost'||!res.ok)return res;
      const bytes=new Uint8Array(await res.arrayBuffer());let sent=false;
      const headers=new Headers(res.headers);headers.set('content-length',String(bytes.length));
      return new Response(new ReadableStream({pull(c){if(sent)c.error(new TypeError(leak));else{sent=true;c.enqueue(bytes.slice(0,1));}}},{highWaterMark:0}),{status:res.status,headers});
    };
  })()`);
  return {
    arm:(f:Fault)=>p.evaluate("window.t356.fault="+N(f)),
    log:()=>p.evaluate("window.t356?.log??[]") as Promise<Log[]>,
    release:()=>p.evaluate("window.t356.release()"),
    recover:()=>p.evaluate("window.t356.down=false")
  };
}
export interface Save {
  p:Page; action: Action; press:Locator; box:Locator; value:string; next:string;
  read:()=>Promise<string>; initial:string; reload:()=>Promise<string>;
  other?:(same:boolean)=>Promise<void>;
}
export async function exercise(s:Save, n:number, r:Report) {
  const {p,action,press,box,value,next,initial}=s, a=await intercept(p,action);
  const writesOnly=async()=>(await a.log()).filter(x=>x.method!=="GET");
  const kept=async()=>await box.count()?await box.inputValue():"gone";
  const message=async()=>await visible(p,"[role=alert],[role=status],.form-error").allInnerTexts();
  const pressOnce=async(f:Fault)=>{
    const count=(await writesOnly()).length;await a.arm(f);await press.click();
    const sent=await waitUntil(p,async()=>!!(await writesOnly())[count]?.status);
    check(sent,action+" did not answer "+f,[await a.log(),await message()]);
    if(f!=="late"){await p.waitForTimeout(450); await settle(p);}
    return (await writesOnly())[count]!;
  };
  const capture=async(state:string)=>design(action==="create"?visible(p,"[role=dialog]").first():panel(p),action.toLowerCase().replaceAll(" ","-")+"-"+state,r,false);
  const old=(ok:unknown,what:string,got:unknown)=>r.old(ok,action+" "+what,got);
  const repair=async()=>{
    if(!await press.isVisible()||!await press.isEnabled()) {old(false,"cannot retry",await message());return;}
    const before=(await writesOnly()).length;await press.click();
    if(action==="create")await p.waitForURL(u=>!u.pathname.endsWith("/new"),{timeout:7000});
    await waitUntil(p,async()=>await s.read()===value);
    const after=await s.read();r.want(after===value,"ordinary Save",[before,after]);r.saw(action+" retry",after);
  };
  if(n===1){
    for(const f of ["field","unknown","empty","text","broken"] as const){
      const sent=await pressOnce(f), seen=await message(), typed=await kept();
      old((await p.locator("body").innerText()).includes(refused)&&!(await p.locator("body").innerText()).includes(leak.slice(0,16)),f+" refusal",seen);
      const store=await s.read();
      r.want(typed===value&&store===initial,f+" draft and store",[typed,store]);
      if(f==="field")await capture("refused");
      r.saw(f,[sent.status,typed]);
    }
    await repair();
  }else if(n===2){
    const sent=await pressOnce("lost");check(sent.status>=200&&sent.status<300,"store before cutting",sent);
    const stored=await s.read(), seen=await message();
    r.want(stored===value,"stored after cut",stored);
    if(await press.isVisible()){
      await capture("lost");
      if(await press.isEnabled()&&await kept()===value)await press.click();
      await p.waitForTimeout(650);
    }
    const final=await s.read();old(final===value,"one stored change after retry",final);
    r.saw("cut and retry",[stored,seen,final]);
    old(await s.reload()===value,"reload after cut",final);
  }else if(n===3&&s.other){
    await s.other(true);const sent=await pressOnce("right");
    const store=await s.read(),draft=await kept();
    if(sent.match)old(sent.status===412&&store!==value&&draft===value,"stale draft",[sent,store,draft,await message()]);
    else r.absent("Save carries no If-Match");
    r.saw("other window",[sent.status,store,draft]);await capture("conflict");
  }else if(n===4){
    const sent=await pressOnce("late");
    try {
      const rect=await press.boundingBox();check(rect,"a second press on "+action,rect);
      await p.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);await p.waitForTimeout(300);
      const sentAgain=await writesOnly(); r.want(sentAgain.length===1&&sent.status>=200&&sent.status<300,"two presses",sentAgain);
      if(await box.isEditable()){await box.fill(next);await box.blur();await capture("typing");}
      r.saw("presses",[sent.status,sentAgain.length]);
    }finally{await a.release();}
    await p.waitForTimeout(700);
    const stored=await s.read();r.want(stored===value,"first value stored",stored);
    if(await box.isVisible())old(await kept()===next,"later typing",await kept());
  }
}
export async function unavailable(s: Save, f:"offline"|"5xx", r:Report) {
  const {p,press,box}=s,a=await intercept(p,s.action);
  await a.arm(f);await press.click();
  const reason=await stands(line(p,uncertain),1200);
  const seen=await a.log();check(seen.some(x=>x.fault===f),"failed write reached",seen);
  r.old(!reason&&await box.inputValue()===s.value&&!(await p.locator("body").innerText()).includes("PrivateServerDetail"),f,[reason,seen]);
  await a.recover();
  if(await press.isEnabled()){
    await press.click();if(s.action==="create")await p.waitForURL(u=>!u.pathname.endsWith("/new"));await waitUntil(p,async()=>await s.read()===s.value);
    const retry=(await a.log()).slice(seen.length);
    r.old(retry[0]?.method==="GET"&&await s.read()===s.value,"read before retry",retry);
    const stored=await s.read();
    r.want(stored===s.value,"stored on retry",stored);
    r.saw(f,[retry.map(x=>x.method),stored]);
  }
}
