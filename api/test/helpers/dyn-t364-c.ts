import type { Locator, Page } from "playwright";
const N = JSON.stringify;
type At = Page | Locator;
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// 1 OPEN
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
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
import { startWorld, type World } from "./dyn-t121-world";
import { openThemes, js, fold, quiet, until, SIZES, fill } from "./dyn-t121-themes";
import { inlet, openSection, newStage, type Open, type Width } from "./dyn-t156-title";
export const widths = [390,1280] as const;
export const mixed = { button_defaults: { min_height: "s", min_height_px: 63, radius: "sm", radius_px: 17 },
  card_defaults: { radius: "md", radius_px: 21 } };
export async function themes(width: Width, run: (w:World)=>Promise<void>, theme = {}, many = false, centered = false) {
  const w = await startWorld(width, { theme, second:true, long: many, many });
  try {
    const db = w.kit.database;
    // The minimal template has a bare slot. Use the centered template
    // from the T121 fixtures for the cases that measure a painted card.
    if(centered)db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?")
      .run(N({template:"centered",version:1}),w.a.public_id);
    db.prepare("UPDATE leadgen_sections SET activity = 'quote_funnel' WHERE public_id = ?").run(w.sections.car!.public_id);
    const id = w.sections.start!.public_id;
    const data = JSON.parse((db.prepare("SELECT content_json as c FROM leadgen_sections WHERE public_id = ?").get(id) as {c:string}).c);
    data.components.splice(1,0,{type:"EmailInputQuestion", question_id:"q_email",question_key:"email",internal_field:"email",answer_type:"string",required:true,props:{label:"Email"}});
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(data),id);
    await w.page.addInitScript(cutReader);
    w.page.setDefaultTimeout(20000);
    await openThemes(w);
    await run(w);
  } finally { await w.close(); }
}
export async function section(width:Width, run:(s:Open)=>Promise<void>) {
  const stage = await newStage();
  try {
    const stored = await inlet(stage);
    stage.db.prepare("UPDATE leadgen_sections SET activity = 'quote_funnel' WHERE public_id = ?").run(stored.id);
    const s = await openSection(stage,width,"stored",stored);
    s.page.setDefaultTimeout(20000);
    await run(s);
  } finally { await stage.close(); }
}
export async function group(p: Page, key: "buttons"|"cards") {
  await fold(p,key);
  await settle(p);
  return p.locator('[data-t121-fold="'+key+'"]');
}

import { it } from "vitest";
import { judge, picture, type Region } from "./cms-design";
export const sizeCase="T364.3-9", activityCase="T364.3-10";
export function row(id:string, title:string, width:Width, work:()=>Promise<string>) {
  it([id,title,width].join(" "),async()=>{
    const prefix = "CASE "+id+" "+width;
    try {
      const saw = await work();
      console.log(prefix+(saw.startsWith("NOT HERE:")?" ":" RIGHT: ")+saw);
    } catch(e) {
      console.log(prefix+" RED: "+String(e));
      throw e;
    }
  },240000);
}
export const old = (what:string, saw:unknown) => console.log("OLD "+what+" "+N(saw));
export const col="[data-t121=col]", lib="[data-t121=lib]", phone="[data-t121=frame]";
export const column:Region = { root:col, content:"[data-t121-content]",panelSpacing:true };
export async function state(p:Page,name:string,region=column) {
  if(region.root===col) await js(p,"T121.content()");
  await settle(p);
  await picture(p,name);
  for(const f of await judge(p,region)) old(name+" "+p.viewportSize()!.width,f);
}
export const sizes = [
  {key:"min_height",scope:"button_defaults",label:"Button height",old:"Height",where:"buttons",px:63,steps:["s","m","l"]},
  {key:"radius",scope:"button_defaults",label:"Button corners",old:"Corner radius",where:"buttons",px:17,steps:["sm","md","lg","xl","full"]},
  {key:"radius",scope:"card_defaults",label:"Card corners",old:"Corner radius",where:"cards",px:21,steps:["sm","md","lg","xl","full"]}
] as const;
export type Size=typeof sizes[number];
export async function box(p:Page,s:Size){
  const f=await group(p,s.where);
  const setting=(name:string)=>f.locator(".form-label:visible,label:visible").filter({hasText:new RegExp("^"+name+"$")}).locator("..");
  const own=setting(s.label), previous=f.locator(".form-label:visible,label:visible").filter({hasText:new RegExp("^"+s.old+"$")});
  const list=own.locator("select:visible");
  const options=await list.evaluateAll((es:any[])=>es.flatMap(e=>[...e.options].map(o=>({label:String(o.text).trim(),value:String(o.value)}))));
  const exact=options.find(o=>/^Exact(?:…|\.\.\.)$/i.test(o.label));
  const inputs=own.locator("input:visible");
  const describe=async()=>({name:s.label,count:await own.count(),old:await previous.count(),options,
    picked:await list.evaluateAll((es:any[])=>es.map(e=>e.selectedOptions[0]?.text)),
    number:await inputs.evaluateAll((es:any[])=>es.map(e=>e.value))});
  return {own,list,previous,options,exact,inputs,describe};
}
export async function change(p:Page,s:Size,value:string|number){
  let b=await box(p,s);
  if(typeof value==="string"){
    const step=b.options.find(o=>o.value===value);
    check(step,"step "+value,await b.describe());
    await b.list.selectOption({label:step.label});
  }else{
    if(!b.exact&&await b.previous.count()){
      await fill(p,SIZES.find(x=>x.key===s.scope+"."+s.key+"_px")!,String(value));
    }else{
      check(b.exact,"Exact… in "+s.label,await b.describe());
      await b.list.selectOption({label:b.exact.label});
      b=await box(p,s);
      await b.inputs.fill(String(value));await b.inputs.press("Tab");
    }
  }
  await settle(p);
}
export async function drawing(w:World){
  const p=w.page;
  await quiet(w);
  await p.waitForFunction(`(()=>{const d=T121.at("frame")?.contentDocument;return d?.readyState==="complete"&&d.fonts.status==="loaded"&&d.querySelector(".lg-input")?.checkVisibility()&&T121.drawn()?.go})()`);
  await settle(p);
  // The slot wraps the card. Measure the painted surface behind both controls.
  return js<{height:number;corner:number;field:number;fieldCorner:number;card:number;surface:string}>(p,`(()=>{
    const d=T121.at("frame").contentDocument, read=s=>[...d.querySelectorAll(s)].find(e=>e.checkVisibility()),
      button=read(".lg-continue"), input=read(".lg-input"), css=(e,pseudo)=>d.defaultView.getComputedStyle(e,pseudo);
    let card=-1,surface="";
    outer: for(let e=input.parentElement;e&&e!==d.body;e=e.parentElement){
      if(!e.contains(button)||!e.checkVisibility())continue;
      for(const pseudo of ["","::before","::after"]){
        const c=css(e,pseudo||null);
        if(pseudo&&["none","normal"].includes(c.content))continue;
        if(c.backgroundColor==="rgb(255, 255, 255)"||c.boxShadow!=="none"){
          card=parseFloat(c.borderTopLeftRadius);surface=e.className+pseudo;break outer;
        }
      }
    }
    return {height:Math.round(button.getBoundingClientRect().height),corner:parseFloat(css(button).borderTopLeftRadius),
      field:Math.round(input.getBoundingClientRect().height),fieldCorner:parseFloat(css(input).borderTopLeftRadius),card,surface};})()`);
}
export async function saved(w:World,n:number){
  const found=await until(w.page,async()=>w.writes.slice(n).filter(x=>x.path.includes("/theme")),r=>r.some(x=>x.status>0),5000);
  check(found.length&&found.every(x=>x.status>=200&&x.status<300),"theme saved",w.writes.slice(n));
  await quiet(w);
}
