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
import { it, expect } from "vitest";
import { API, editSection, openStage, type Obj, seen, words, next } from "./t39-stage";
import { picture } from "./cms-design";
export const ready = "[data-outline-current-section]", top = "[data-studio-topbar]", panel = ".studio-cell-inspector";
export const visible = (at: At, css: string) => at.locator(css).filter({visible:true});
export const save = (p:Page) => visible(p, "#lg-section-save"), name = (p:Page) => visible(p,"#lg-section-name");
export const textBox = (p:Page) => visible(p,'[data-insp-control="part-text/content/text"] :is(textarea,input,[contenteditable=true])');
export async function part(p:Page, card = false) {
  const id = card ? "card" : "t_words1", tab = card ? "Style" : "Content";
  const box = visible(p, panel+' [data-insp-entry="part-'+(card?"card":"text")+'"]');
  const item=visible(p,'[data-outline-qid="'+id+'"] > [data-outline-row]');
  if(await item.getAttribute("aria-pressed")!=="true")await item.click();await box.waitFor();
  await openTab(p, panel+" [data-insp-tab-btn]",tab);
  return box;
}
export const stage = () => openStage({ runtimeAssets:true, seedOffers:false, usVisitor:true, ordinaryBrowser:true });
export const host = "https://lake.test/lg";
export async function fixture(s:Stage,width:number,live:boolean) {
  const card = { type:"CardPanel", question_id:"card", children:[words("Safe",2)] };
  const q = await s.quote("Lake",[{headline:"Lake", parts:[words("Water"),card,next()]}]);
  if (live) s.link("lake",q.id,null);
  const id=q.sections[0]!, url=editSection(id,q.id)+(live?"&funnel="+q.funnel:"");
  const mine: Mine = (m,path) => m==="PATCH" && path===API+"/sections/"+id;
  let a!:Awaited<ReturnType<typeof answers>>;
  const mock={reply:()=>Response.json({code:"unknown",error:"zebra".repeat(40)},{status:422})};
  const p=await openAt(s,url,width,ready,async p=>{a=await answers(s,p,mine,()=>mock.reply())});
  p.setDefaultTimeout(20000);
  return {s,p,width,live,q,id,url,mine,a,mock};
}
export type Scene = Awaited<ReturnType<typeof fixture>>;
export const SAVED="Saved.", LOST="Save not confirmed. Try again.", NO="Not saved. Try again.";
export const CLASH="Changed in another window. Copy your change, reload, then save again.";
export const question=(p:Page)=>line(p,"Save for all").locator("..");
export function same(got:unknown,want:unknown,label:string) {check(N(got)===N(want),label+" expected "+N(want),got)}
export async function edit(p:Tab,value:string,title=false) {
  if(!title||!await visible(p,"[data-insp-entry=part-card]").count()) await part(p);
  await (title?name(p):textBox(p)).fill(value); if(title)await name(p).press("Tab");
  same(await dot(p,true,10000),"","after typing");
}
export function stored({s,id}:Scene) {
  const row=s.db.prepare("SELECT section_name,content_json FROM leadgen_sections WHERE public_id=?").get(id);
  return [row.section_name, JSON.parse(row.content_json).components.find((v:Obj)=>v.question_id==="t_words1").props.text];
}
export async function values(p:Tab,title:string,text:string) {
  await part(p);
  same([await name(p).inputValue(),await textBox(p).inputValue()],[title,text],"visible name and text");
}
export async function reload(t:Scene,title:string,text:string) {
  same(stored(t),[title,text],"store before reload");
  await t.p.reload(); await visible(t.p,ready).first().waitFor(); await settle(t.p);
  await values(t.p,title,text); same(await dot(t.p,false),"","reloaded");
  same(stored(t),[title,text],"store after reload");
}
export async function answer(p:Tab,mine:Mine,msg=SAVED) {
  const result=await pressAndHear(p,save(p),mine,line(p,msg));
  same(result,"",msg); await feedback(p,msg);
}
export async function feedback(p:Tab,msg:string) {
  if(msg===SAVED) {await p.waitForLoadState("load");await visible(p,ready).first().waitFor()}
  same(await dot(p,msg!==SAVED,6000),"","after "+msg);
  const body=await seen(p);
  check(!/zebra|unexpected token|failed to fetch|networkerror|bad_request/i.test(body)
    && ![SAVED,CLASH,NO,LOST].some(x=>x!==msg && body.includes(x)),msg,body);
}
type Run=(t:Scene)=>Promise<string>;
export function rows(live:boolean,width:number) {
  function row(n:number,what:string,run:Run) {
    const key="T359-save-"+(live?"panel":"save")+"-"+n;
    it(key+" "+what+" "+width,async()=>{
      const s=await stage(); let t:Scene|undefined;
      try {t=await fixture(s,width,live);const result=await run(t);
        console.log("CASE "+key+" "+width+" RIGHT: "+result);
      } catch(e) {
        const why=String(e)+(t?" "+N({words:await seen(t.p),patches:t.a.asked.map(a=>[a.way,a.status]),store:stored(t),errors:t.p.said}):"");
        console.log("CASE "+key+" "+width+" RED: "+why);
        if(t) await picture(t.p,n===2?key+"-"+what.replaceAll(" ","-"):key); throw Error(why);
      } finally {await s.close()}
    },240000);
  }
  row(1,"refused",async t=>{
    const {p,a,mock,mine}=t; const error="zebra".repeat(40);
    for(const body of [N({code:"bad_request",field:"section_name",error}),N({code:"unknown",error}),error,""]) {
      await edit(p,"River"); mock.reply=()=>new Response(body,{status:422,headers:{"content-type":"application/json"}});
      a.way="refused"; await answer(p,mine,NO); await values(p,"Lake 1","River");
      same(stored(t),["Lake 1","Water"],"refusal");
    }
    await answer(p,mine); await reload(t,"Lake 1","River");
    return "Four refusals kept River private to editor, retry stored it";
  });
  for(const kind of ["stored","not stored","503"]) row(2,"lost reply "+kind,async t=>{
    const {p,a,mine,mock}=t, count=countRows(t.s,"leadgen_sections"), kept=kind==="stored";
    await edit(p,"River");a.way=kept?"lost":"refused";
    mock.reply=()=>kind==="503"?new Response("zebra".repeat(40),{status:503}):
      new Response("{",{headers:{"x-test-cut":"1","content-length":"200","content-type":"application/json"}});
    await answer(p,mine,LOST);same(a.asked.length,1,"first press");
    same([count(),stored(t)],[kept?1:0,["Lake 1",kept?"River":"Water"]],"before retry");
    await values(p,"Lake 1","River");same(await stands(line(p,LOST)),"","until retry");
    const requests:string[]=[];
    p.on("request",r=>{if(new URL(r.url()).pathname===API+"/sections/"+t.id)requests.push(r.method())});
    await save(p).click();
    const all=line(p,"Save for all"),saved=line(p,SAVED);
    if(live){await all.or(saved).first().waitFor();if(await all.count())await all.click()}
    same(await stands(saved,15000),"","retry "+N(requests));await feedback(p,SAVED);
    const order=requests.slice(),report=kind+" retry "+N(order)+" Saved. River reloaded";
    await reload(t,"Lake 1","River");
    same([order[0],order.filter(m=>m==="PATCH").length,count()],["GET",kept?0:1,1],report);
    return report;
  });
  row(3,"another window",async t=>{
    const {s,p,url,mine}=t;
    const rename=async (b:Tab,v:string)=>{await name(b).fill(v);same(await dot(b,true),"","renamed "+v)};
    await rename(p,"Pond");
    await otherWindow(s,url,width,ready,mine,b=>edit(b,"River"),b=>answer(b,mine));
    same(stored(t),["Lake 1","River"],"other text");await answer(p,mine);await reload(t,"Pond","River");
    await rename(p,"Cloud");
    await otherWindow(s,url,width,ready,mine,b=>rename(b,"Rain"),b=>answer(b,mine));
    same(stored(t),["Rain","River"],"other name");
    await answer(p,mine,CLASH);await values(p,"Cloud","River");await reload(t,"Rain","River");
    check(t.a.asked.at(-1)?.match,"If-Match on competing Save",t.a.asked);
    return "Pond merged with River, competing Rain preserved, Cloud warned";
  });
  row(4,"pressed twice",async t=>{
    const {p,a}=t;await edit(p,"River");a.way="late";
    if(live) await save(p).click();
    const hit=live?line(p,"Save for all"):save(p);
    try {await hit.dblclick();await expect.poll(()=>a.asked[0]?.status,{timeout:20000}).toBe(200);
      await settle(p);same(a.asked.length,1,"while held");
    } finally {a.release()}
    same(await stands(line(p,SAVED),15000),"","after release");await feedback(p,SAVED);
    same(a.asked.length,1,"after double press");await reload(t,"Lake 1","River");return "Two presses sent one PATCH, River survived reload";
  });
  row(5,"stay",async t=>{
    const {p}=t; await edit(p,"River"); await textBox(p).click();
    if(live){await save(p).click();await (await byName(question(p),"Cancel")).click()}
    p.removeAllListeners("dialog");const ask=p.waitForEvent("dialog");
    const close=p.close({runBeforeUnload:true}); const dialog=await ask;
    same(dialog.type(),"beforeunload","browser asks");await dialog.dismiss();await close;
    await values(p,"Lake 1","River");same([await dot(p,true),stored(t),t.a.asked.length],["",["Lake 1","Water"],0],"stay");
    await answer(p,t.mine);await reload(t,"Lake 1","River");return "Browser asked, staying kept unsaved River through next Save";
  });
  return row;
}
export async function press({p,live}:Scene) {await save(p).click();if(live)await line(p,"Save for all").click()}
