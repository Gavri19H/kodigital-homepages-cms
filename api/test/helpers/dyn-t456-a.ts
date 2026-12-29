import { vi } from "vitest";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { LISTS, LONG, PLANT, TABS, world, type Any } from "./dyn-t233-page";
import { read, openMenu, openList, url, broken, noteBroken, type Key, type World } from "./dyn-t233-pick";
import { answers, gone, line, lineCount, settle, toTop, notWhole, check, stands, byName } from "./dyn-t308-pieces";
import type { Stage, Tab } from "./t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./cms-design";
import * as ui from "../../src/admin/leadgen/ui";
import type { Page, Locator, Route } from "playwright";

// The local trial runner sometimes passes the literal string "undefined".
if(!process.env.DESIGN_PICS || process.env.DESIGN_PICS==="undefined"){
  const dir=["../.try/t6/out","../.try/a1/out"].find(d=>existsSync(d));
  if(dir)process.env.DESIGN_PICS=dir;
}
export const visible = (p: Page | Locator, css: string) => p.locator(css).filter({visible:true});
export const cards = "[data-t233-card]";
const caption=(l:Locator)=>l.evaluate((e:Any)=>String(e.innerText).trim().replace(/\s+/g," "));
export async function press(l: Locator) {
  await l.click();
  await settle(l.page());
}
type ListWorld = World & {stage:Stage; p:Tab};
export async function list(width: number, key: Key, longest: boolean, run: (w: ListWorld, db: Stage["db"]) => Promise<void>) {
  const {p,stage,close} = await world(width,LISTS.find(l => l.key === key)!);
  try {
    const db = stage.db;
    if (longest) {
      for (const t of ["leadgen_quotes","leadgen_sections"]) db.prepare(`UPDATE ${t} SET activity = ? WHERE activity = 'Walk challenge'`).run(LONG);
      const [table,field] = key==="auction"?["leadgen_auctions","auction_name"]:key==="offers"?["leadgen_offers","offer_name"]:
        key==="sections"?["leadgen_sections","section_name"]:["leadgen_quotes","quote_name"];
      const name = key==="offers" ? await visible(p,'[data-offer-kind="lead"]').first().getAttribute("data-entity-name") : await firstName(p);
      check(name, "the first card has a name", key);
      db.prepare(`UPDATE ${table} SET ${field}=? WHERE ${field}=?`).run(longName,name);
      await p.reload();
    }
    const all = (sql:string) => (db.prepare(sql).all() as Any[]).map(r=>String(r.x).replace(/\s+/g," ").trim());
    const names = [...new Set([...all("SELECT quote_name x FROM leadgen_quotes"), ...all("SELECT offer_name x FROM leadgen_offers"), ...all("SELECT section_name x FROM leadgen_sections"), ...all("SELECT auction_name x FROM leadgen_auctions"), ...all("SELECT name x FROM leadgen_dyn_product_offers")])];
    const w = {p:p as Tab,stage,names,long:all(`SELECT section_name x FROM leadgen_sections WHERE activity = '${LONG}'`)};
    await toTop(p.locator("main").first());
    await read(w,key,true);
    await run(w,db);
  } finally { await close(); }
}

export const longName = LONG+" with a second activity and an extended description";
const firstName = (p:Page) => visible(p,"[data-builder-rows] tr[data-entity-name]").first().getAttribute("data-entity-name");
const N = JSON.stringify;
export type Trial = { w:ListWorld; p:Page; db:Stage["db"]; width:number; longest:boolean; bad:string[] };
const clean = (x:string)=>x.trim().replace(/\s+/g," ");
const words = async (l:Locator)=>(await l.allInnerTexts()).map(clean);
const shown = async (p:Page, selector:string) => {
  const l=visible(p,selector).first();
  await l.waitFor();
  await settle(p);
  return l;
};
async function go(t:Trial, address:string) {
  await t.p.goto(address);
  await settle(t.p);
}
export async function shot(t:Trial,name:string) {
  const shared=name.replace(/^design-/,"");
  // picture() also inspects unrelated canvas hints, refusals and fonts across the page.
  if(wordsOnly(shared)){
    const dir=process.env.DESIGN_PICS;
    if(dir){
      mkdirSync(dir,{recursive:true});
      await settle(t.p);
      await t.p.screenshot({path:join(dir,`t456-${shared}-${t.width}.png`)});
    }
    return;
  }
  await picture(t.p,"t456-"+shared);
}
export function compare(t:Trial, id:string, good:string[], bad:string[], fault:string) {
  t.bad.push(...good);
  if(good.length)return;
  if(!bad.length)t.bad.push("missed "+fault);
  else noteBroken("T456.1-"+id+" | "+fault+" | red: "+N(bad));
}
export async function plant(t:Trial,id:string,what:string,errors:()=>string[],values:string[],item:Locator) {
  if(errors().length)return;
  const node=(await item.elementHandle())!;
  const original=values[0]!;
  await node.evaluate((e:Any)=>{e.oldChildren=[...e.childNodes];e.textContent="A new five word label";});
  await settle(t.p);
  values[0]=await node.evaluate((e:Any)=>e.innerText);
  const bad=errors();
  await node.evaluate((e:Any)=>{e.replaceChildren(...e.oldChildren);delete e.oldChildren;});
  values[0]=original;
  compare(t,id,[],bad,what);
}
export async function auctionWords(t:Trial){
  const {w,p}=t;
  const s=await read(w,"auction",true);
  const bar=s.filters[0].bar;
  const rows=bar.length?bar:(await openMenu(w,"auction",0)).filters[0].menu.rows;
  const options=rows.slice(1).map((r:Any)=>String(r.text)) as string[];
  const cells=visible(p,cards+" td:nth-child(3)");
  const labels=await words(cells);
  await shot(t,"auction");
  return {options,labels,cell:cells.first()};
}

// Supply the same reason codes to the three renderers. Never supply captions.
const reasons=["no_active_schema","schema_validation_errors","test_untested","test_failed",
  "endpoint_missing","invalid_headers","carrier_parse_missing","carrier_parse_invalid"];
const checks="[data-offer-eligibility=blocked]", block='[data-preflight-code="offer_ineligible"]';
const warning="[data-offer-warning]", used='[data-insp-control="fn-library/find/used"]';
async function verdicts(t:Trial, page:"offers"|"board", codes=reasons) {
  const {p}=t;
  const api=ui.apiJson;
  const mock=vi.spyOn(ui,"apiJson").mockImplementation(async (env,path)=>{
    const result=await api<Any>(env,path);
    if(page==="offers" && result.ok && path.startsWith("/api/admin/leadgen/offers?") && result.body.items.length){
      const item=result.body.items[0];
      result.body.items=codes.map((code,i)=>({...item,public_id:"test-check-"+i,offer_name:(t.longest?longName:"Example")+" "+i,
        calls_provider_api:true, eligibility:{eligible:false,reasons:[code]}}));
      result.body.paging.has_next=false;
    }
    if(result.ok && /\/activation\b/.test(path))result.body.activation_preflight={...result.body.activation_preflight,
      ok:false,problems:[],blocks:[{code:"offer_ineligible",offer_name:t.longest?longName:"Example",fields:codes,fix_links:{}}]};
    return result;
  });
  try {
    if(page==="offers"){
      await go(t,url("offers")+"?show=lead");
      await shown(p,checks);
      t.w.names.push(...await words(visible(p,"[data-offer-heading] .builder-name")));
      await read(t.w,"offers",true);
      return words(visible(p,checks));
    }
    await openList(t.w,"funnels");
    const href=await visible(p,'[data-builder-rows] a[href$="/edit"]').first().getAttribute("href");
    await go(t,new URL(href!,p.url()).href+"?tab=activation");
    const status='[data-insp-entry="fn-publish"] [data-insp-tab-btn="Status"]';
    if(!await visible(p,status).count())await press(visible(p,"#lg-publish-goto").first());
    if(!await visible(p,"[data-check-toggle]").count())await press(await shown(p,status));
    const toggle=await shown(p,"[data-check-toggle]");
    if(await toggle.getAttribute("aria-expanded")!=="true")await press(toggle);
    const panel=await shown(p,"#lg-preflight-panel");
    await panel.scrollIntoViewIfNeeded();
    if(codes===reasons)await shot(t,"board");
    const line=visible(panel,block+" [data-check-said]");
    check(await line.count(),"board shows the blocked offer",await panel.innerText());
    return (await caption(line.first())).split(": ").at(-1)!.split(/,\s*/);
  } finally {mock.mockRestore();}
}

async function warnings(t:Trial, codes=reasons) {
  const {p}=t;
  await openList(t.w,"auction");
  const entry=visible(p,'[data-builder-rows] tr').filter({has:p.locator('[data-column="Offers"]',{hasText:/[1-9]/})}).first();
  const href=await visible(entry,'a[href$="/edit"]').first().getAttribute("href");
  await go(t,new URL(href!,p.url()).href);
  const row=p.locator("#lg-a-participating-list [data-offer-public-id]").first();
  const tab=await row.evaluate((e:Any)=>e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"));
  if(tab && !await row.isVisible())await press(visible(p,'[data-insp-tab-btn="'+tab+'"]').first());
  const offer=await row.getAttribute("data-offer-public-id");
  const offersRoute=/\/auctions\/[^/]+\/offers(\?|$)/;
  await p.route(offersRoute,route=>route.request().method()==="PUT"?
    route.fulfill({json:{warnings:[{offer_id:offer,reasons:codes}]}}):route.fallback());
  await press(visible(row,"[data-part-enabled]").first());
  await press(visible(p,"[data-insp-host-save]").first());
  const chip=await shown(p,warning);
  await p.unroute(offersRoute);
  return clean(await chip.innerText()).replace(/^[^:]+:\s*/,"").split(/\s*·\s*/);
}
// The compact Checks button only reports a count. Open the full Build checklist
// in Templates, in addition to the board's Publish > Status check.
const detail='[data-insp-entry="scr-build-path"]';
const step=detail+' [data-checklist-step="5"]';
async function checklist(t:Trial, codes=reasons) {
  const {p}=t;
  await openList(t.w,"funnels");
  const href=await visible(p,'[data-builder-rows] a[href$="/edit"]').first().getAttribute("href");
  const edit=new URL(href!,p.url()), id=edit.pathname.split("/").at(-2)!;
  const route=/\/quotes\/[^/]+\/activation$/;
  await p.route(route,r=>r.fulfill({json:{quote_id:id,activation_preflight:{ok:false,problems:[],
    blocks:[{code:"offer_ineligible",fields:codes,fix_links:{}}]}}}));
  try {
    await go(t,edit.href+"?screen=scr-build-path#tab=templates");
    const tab=detail+' [data-insp-tab-btn="Checklist"]';
    if(!await visible(p,tab).count() && !await visible(p,step).count()){
      if(!await visible(p,'[data-tab="templates"]').count())await press(visible(p,'[data-qgroup="Look"]').first());
      await press(visible(p,'[data-tab="templates"]').first());
      if(!await visible(p,'[data-insp-screen="scr-build-path"]').count())await press(visible(p,'[data-template-view="settings"]').first());
      await press(visible(p,'[data-insp-screen="scr-build-path"]').first());
    }
    if(!await visible(p,step).count())await press(await shown(p,tab));
    const line=await shown(p,step+':not([data-status="loading"]) [data-checklist-state]');
    await line.scrollIntoViewIfNeeded();
    return (await caption(line)).split(": ").at(-1)!.split(/,\s*/);
  } finally {await p.unroute(route);}
}

export async function checklists(t:Trial,codes=reasons) {
  const sets:Record<string,string[]>={};
  for (const screen of ["offers","board","checklist","warnings"] as const) {
    const values=await (screen==="warnings"?warnings(t,codes):screen==="checklist"?checklist(t,codes):verdicts(t,screen,codes));
    await shot(t,codes===reasons?screen:screen+"-"+codes[0]);
    if(values.length!==codes.length)t.bad.push(screen+" "+N(values));
    codes.forEach((reason,i)=>(sets[reason]??=[]).push(values[i]??""));
  }
  return sets;
}
async function libraryOpen(t:Trial) {
  const {p}=t;
  const link=visible(p,'[data-builder-rows] a[href*="/edit"]').first();
  await go(t,new URL((await link.getAttribute("href"))!,p.url()).href);
  const button='[data-insp-screen="fn-library"]';
  if(!await visible(p,button).count())await press(visible(p,'details:has('+button+') > summary').first());
  await press(await shown(p,button));
  const field=await shown(p,used);
  await field.scrollIntoViewIfNeeded();
  await settle(p);
  return field;
}
export async function usage(t:Trial){
  await openList(t.w,"sections");
  const menu=(await openMenu(t.w,"sections",3)).filters[3].menu;
  const sections=menu.rows.map((r:Any)=>r.text) as string[];
  await shot(t,"sections");
  const field=await libraryOpen(t);
  const library=await words(visible(field,"[data-insp-option]"));
  const reset=(await words(visible(field,'[aria-pressed="true"]'))).join(" | ");
  await shot(t,"library");
  return {sections,library,reset,choice:visible(field,"[data-insp-option]").first()};
}
export async function empty(t:Trial){
  const {p,db}=t;
  const activity=(db.prepare("SELECT activity FROM leadgen_quotes WHERE activity<>'' GROUP BY activity ORDER BY length(activity) DESC LIMIT 1").get() as Any).activity;
  const status=(db.prepare("SELECT status FROM leadgen_quotes GROUP BY status LIMIT 1").get() as Any).status;
  const states:[string,string,string][]=[];
  for(const [key,value] of [["search",t.longest?longName+" never found":"unmatched-456"],["activity",activity],["status",status]] as const) {
    // A legitimate choice with no matching entries. Keep other funnels in the list.
    if(key!=="search")db.prepare("UPDATE leadgen_quotes SET "+key+"=? WHERE "+key+"=?").run(key==="activity"?"Example activity":status==="draft"?"archived":"draft",value);
    await go(t,url("funnels")+"?"+new URLSearchParams({[key]:value}));
    const message=await shown(p,".empty-state");
    const state=await read(t.w,"funnels");
    if(state.names.length || state.count?.text!=="0 results")t.bad.push("not empty "+N([key,state.count?.text,state.names]));
    const original=await caption(message);
    await shot(t,key==="search"?"empty":"empty-"+key);
    const node=(await message.elementHandle())!;
    await node.evaluate((e:Any)=>{e.oldChildren=[...e.childNodes];e.textContent="No funnels yet. Create a funnel to get started.";});
    await settle(p);
    states.push([key,original,await node.evaluate((e:Any)=>String(e.innerText))]);
    await node.evaluate((e:Any)=>{e.replaceChildren(...e.oldChildren);delete e.oldChildren;});
  }
  return states;
}
export async function calendar(t:Trial):Promise<Region>{
  const {p}=t;
  await press(visible(p,"[data-lg-dw-toggle]").first());
  const root="[data-lg-dw-panel]";
  await shown(p,root);
  const presets=await visible(p,root+" [data-lg-dw-preset]").evaluateAll((es:Any[])=>es.map(e=>{
    const css=e.ownerDocument.defaultView.getComputedStyle(e);
    return {label:e.innerText,round:parseFloat(css.borderTopLeftRadius)>=e.getBoundingClientRect().height/2};
  }));
  if(presets.some(x=>x.round))t.bad.push("round date presets "+N(presets.filter(x=>x.round)));
  return {root,fits:true};
}
const actionKeys={Duplicate:"duplicate",Independent:"duplicate-screens",Archive:"archive",Reactivate:"reactivate"};
type Action=keyof typeof actionKeys;
export async function actions(t:Trial,op:Action) {
  const {p}=t;
  if(op==="Reactivate" && !(t.db.prepare("SELECT id FROM leadgen_quotes WHERE status='archived'").get()))
    t.db.exec("UPDATE leadgen_quotes SET status='archived' WHERE id=(SELECT min(id) FROM leadgen_quotes)");
  await go(t,url("funnels")+(op==="Reactivate"?"?status=archived":""));
  await read(t.w,"funnels",true);
  const key="[data-quote-"+actionKeys[op]+"]";
  const card=visible(p,cards).filter({has:p.locator(key)}).first();
  const trigger=visible(card,"[data-kebab-toggle]").first();
  await press(trigger);
  const target=await shown(p,key);
  const entries=await words(visible(p,'[role=menuitem]'));
  await shot(t,op==="Reactivate"?"menu-archived":"actions");
  return {entries,target,trigger};
}
export async function refuse(t:Trial,op:Action,target:Locator){
  const {p}=t, secret="ServerOnly456", dialogs:string[]=[];
  let requests=0;
  const onDialog=(d:{message():string})=>dialogs.push(d.message());
  p.on("dialog",onDialog);
  const id=await target.getAttribute("data-quote-"+actionKeys[op]);
  const route=/\/api\/admin\/leadgen\/quotes\/[^/]+(\/duplicate)?$/;
  await p.route(route,async r=>{
    if(!["POST","PATCH"].includes(r.request().method()))return r.fallback();
    requests++;
    await r.fulfill({status:t.longest?422:409,json:{error:secret,code:"unknown_456",message:secret}});
  });
  const prior=new Set((await p.locator("body").innerText()).split("\n").map(clean));
  if(t.longest){
    await target.focus();
    await target.press(op==="Archive" || op==="Independent"?"Space":"Enter");
    await settle(p);
  } else await press(target);
  const confirm=visible(p,'dialog button,[role=dialog] button,[role=alertdialog] button').filter({hasText:/^(Archive|Reactivate|Confirm|Duplicate|Copy|Yes)$/i}).first();
  for(const end=Date.now()+2500;Date.now()<end && !requests;){
    if(await confirm.count()){await press(confirm);break;}
    await p.waitForTimeout(40);
  }
  const lines=async()=> (await p.locator("body").innerText()).split("\n").map(clean).filter(s=>s && !prior.has(s));
  let added=await lines();
  for(const end=Date.now()+3500;Date.now()<end && (!requests || !added.length && !dialogs.length);){
    await p.waitForTimeout(50);
    added=await lines();
  }
  await p.waitForTimeout(500);
  await settle(p);
  added=await lines();
  const focus=await p.evaluate((id:string|null)=>{
    const doc=(globalThis as Any).document,e=doc.activeElement;
    return !!(e && e.checkVisibility() && e.matches("[data-kebab-toggle],[role=menuitem]") &&
      e.closest("tr")?.getAttribute("data-entity-id")===id);
  },id);
  await shot(t,op==="Duplicate"?"refused":"refused-"+op);
  p.off("dialog",onDialog);
  await p.unroute(route);
  const line=added.filter(x=>/\p{L}/u.test(x)).join(" ");
  const body=await p.locator("body").innerText();
  return {requests,dialogs,focus,line,leak:body.includes(secret)||body.includes("unknown_456")};
}

const menuWrite=(method:string,path:string)=>/^(PATCH|POST)$/.test(method) &&
  /^\/api\/admin\/leadgen\/quotes\/[^/]+(?:\/duplicate)?$/.test(path);
const secret="ServerOnly456";
const unconfirmed="Save not confirmed. Try again.";
const siteRefusal="Not archived. Turn its sites off first.";
const confirmAction=(p:Page)=>visible(p,"dialog button,[role=dialog] button,[role=alertdialog] button")
  .filter({hasText:/^(Archive|Reactivate|Confirm|Duplicate|Copy|Yes)$/i}).first();
async function submitMenu(t:Trial,op:Action){
  const {target}=await actions(t,op);
  const key="data-quote-"+actionKeys[op],id=await target.getAttribute(key);
  check(id,"menu entry belongs to a funnel",await caption(target));
  const row=visible(t.p,'tr[data-entity-id="'+id+'"]');
  const toggle=visible(row,"[data-kebab-toggle]");
  const entry=visible(t.p,'['+key+'="'+id+'"]');
  const confirm=confirmAction(t.p);
  const copy=op==="Duplicate" || op==="Independent";
  const [sent]=await Promise.all([
    t.p.waitForRequest(r=>menuWrite(r.method(),new URL(r.url()).pathname)),
    target.click().then(async()=>{if(!copy)await confirm.click();})
  ]);
  const path="/api/admin/leadgen/quotes/"+id;
  check(new URL(sent.url()).pathname===path+(copy?"/duplicate":"") && sent.method()===(copy?"POST":"PATCH"),
    op+" sent for the selected funnel",[sent.method(),sent.url()]);
  return {id,row,toggle,entry,confirm,sent};
}

// A disabled entry must not queue a Playwright click that runs after release.
async function hit(item:Locator){
  await item.scrollIntoViewIfNeeded();
  const r=await item.boundingBox();
  check(r,"menu press has a box",await item.page().locator("body").innerText());
  await item.page().mouse.click(r.x+r.width/2,r.y+r.height/2);
  await settle(item.page());
}
const focused=(toggle:Locator)=>toggle.evaluateAll((es:Any[])=>es.length===1 && es[0]===es[0].ownerDocument.activeElement);
export async function pendingMenu(t:Trial,op:Action){
  const {p,w}=t;
  const a=await answers({...w.stage,ask:async()=>Response.json({code:"unknown_456",error:secret},{status:409})},w.p,menuWrite);
  a.way="late";
  try{
    const {row,toggle,entry,confirm,sent}=await submitMenu(t,op);
    for(const end=Date.now()+5000;!a.asked.length && Date.now()<end;)await p.waitForTimeout(40);
    await settle(p);
    check(a.asked.length,"the first request is held",a.asked);
    if(!await confirm.count()){
      if(!await entry.count())await hit(toggle);
      if(await entry.count())await hit(entry);
    }
    if(await confirm.count())await hit(confirm);
    a.release();
    await sent.response();
    const problem=await stands(visible(row,"[data-quote-action-error]").filter({hasText:/try again/i}));
    await shot(t,"held-"+op);
    const result={requests:a.asked,dialogs:w.p.asked,focus:await focused(toggle),problem,
      leak:/ServerOnly456|unknown_456/.test(await p.locator("body").innerText())};
    const errors=(r:typeof result)=>r.requests.length===1 && !r.dialogs.length && r.focus && !r.problem && !r.leak ? [] : [op+" "+N(r)];
    compare(t,"4",errors(result),errors({...result,requests:[...a.asked,...a.asked]}),op+" sent twice");
    compare(t,"4",[],errors({...result,focus:false}),op+" loses focus");
  }finally{a.release();}
}

export type CopyAnswer="lost"|"empty"|"broken";
type CopyScenario="unchanged"|"source renamed"|"copy renamed"|"another person copied"|"nothing stored";
export async function copyAnswers(w:ListWorld,way:CopyAnswer,storeFirst=true){
  const {stage,p}=w;
  let first=true;
  const a=await answers({...stage,ask:async(...args)=>{
    // Deliver the same cut response, but lose the first request before storage.
    if(first && !storeFirst){first=false;return Response.json({},{status:201});}
    const reply=await stage.ask(...args);
    if(!first || !reply.ok || way==="lost")return reply;
    first=false;
    return new Response(way==="empty"?"":'{"public_id":',{status:200,headers:{"content-type":"application/json"}});
  }},p,(m,path)=>m==="POST" && menuWrite(m,path) && path.endsWith("/duplicate"));
  if(way==="lost")a.way="lost";
  return a;
}
export function copiesSinceNow(db:Trial["db"]){
  const last=(db.prepare("SELECT max(id) AS id FROM leadgen_quotes").get() as {id:number}).id;
  return ()=>db.prepare("SELECT public_id,quote_name FROM leadgen_quotes WHERE id>? ORDER BY id").all(last) as {public_id:string;quote_name:string}[];
}
// A success notice may disappear when the list reloads. Watch both documents.
async function watchClaims(p:Page){
  const claims=new Set<string>();
  await p.exposeFunction("reportCopyClaim",(text:string)=>{claims.add(text);});
  const observe=`(() => {
    const read=()=>{
      for(const text of (document.body?.innerText || "").split("\\n")){
        if(/\\b(?:duplicated|copied|saved|successfully|success|done|copy (?:was |is )?(?:created|made|ready|complete)|created (?:a |your )?copy)\\b/i.test(text)
          && !/\\b(?:not|never|couldn't|wasn't|isn't)\\b/i.test(text)) window.reportCopyClaim(text);
      }
    };
    new MutationObserver(read).observe(document,{subtree:true,attributes:true,childList:true,characterData:true});
    read();
  })()`;
  await p.addInitScript(observe);
  await p.evaluate(observe);
  return claims;
}
export async function duplicateRecovery(t:Trial,way:CopyAnswer,scenario:CopyScenario="unchanged"){
  const {p,w,db}=t;
  const storeFirst=scenario!=="another person copied" && scenario!=="nothing stored";
  const a=await copyAnswers(w,way,storeFirst), copies=copiesSinceNow(db);
  const {id,row,entry,toggle,sent}=await submitMenu(t,"Duplicate");
  const reply=await sent.response();
  check(reply?.ok() && (way==="lost" || reply.status()===200),"Duplicate response head",{status:reply?.status(),asked:a.asked});
  const message=line(row,unconfirmed);
  const problem=await stands(message);
  const label=scenario==="unchanged"?way:scenario.replaceAll(" ","-");
  await shot(t,"duplicate-"+label);
  const initial=copies();
  check(initial.length===Number(storeFirst) && a.asked.length===1,"storage before retry",{initial,storeFirst,asked:a.asked});
  const first={problem,dialogs:[...w.p.asked]};
  const errors=(r:typeof first)=>!r.problem && !r.dialogs.length ? [] : [way+" "+N(r)];
  compare(t,"4",errors(first),errors({...first,problem:"missing"}),way+" answer reported as success");
  // Exercise recovery even if the error has the wrong wording. Once the list
  // already shows success without any warning, another click is a new action.
  const warning=visible(row,"[data-quote-action-error]:not(:empty)");
  if(problem && !await warning.count())return;
  if(scenario==="source renamed" || scenario==="copy renamed"){
    const changed=scenario==="source renamed"?id:initial[0]!.public_id;
    const rename=db.prepare("UPDATE leadgen_quotes SET quote_name=? WHERE public_id=?").run("New name 456",changed);
    check(Number(rename.changes)===1,"one renamed funnel",changed);
  }
  if(scenario==="another person copied"){
    const other=await w.stage.ask(new URL(sent.url()).pathname,{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
    check(other.status===201 && copies().length===1,"another person copied the same source",{status:other.status,copies:copies()});
  }
  const stored=copies();
  const claims=scenario==="another person copied"?await watchClaims(p):new Set<string>();
  if(!await entry.count())await press(toggle);
  check(a.asked.length===1 && await (problem?warning:message).count()===1,"opening ⋯ keeps the unconfirmed line until retry",await p.locator("body").innerText());
  const resend=scenario==="nothing stored";
  const reads:string[]=[];
  if(resend)p.on("response",r=>{
    const path=new URL(r.url()).pathname;
    if(r.request().method()==="GET" && r.ok() && a.asked.length===1 && /\/leadgen\/quotes\/?$/.test(path))reads.push(r.url());
  });
  await entry.click();
  if(resend){
    for(const end=Date.now()+5000;Date.now()<end && !copies().length;)await p.waitForTimeout(40);
    stored.push(...copies());
    if(!stored.length)await shot(t,"retry-"+label);
    check(stored.length===1 && Number(a.asked.length)===2 && a.asked[1]?.path===a.asked[0]?.path && a.asked[1]?.body===a.asked[0]?.body,
      "one fresh Duplicate on the next press",{stored,asked:a.asked});
    if(!reads.length)t.bad.push("no list read before the second Duplicate "+N(a.asked));
  }
  const copy=stored[0]!;
  const card=visible(p,'[data-builder-rows] tr[data-entity-id="'+copy.public_id+'"]');
  const shownCopy=await stands(card);
  const remaining=await gone(warning);
  const result={stored:copies(),shownCopy,remaining,dialogs:w.p.asked,requests:a.asked.length,claims:[...claims],
    name:await card.count()===1?await words(visible(card,"[data-row-name]")):[]};
  await shot(t,"retry-"+label);
  const retry=(r:typeof result)=>N(r.stored)===N(stored) && !r.shownCopy && !r.remaining && !r.dialogs.length &&
    r.requests===(resend?2:1) && !r.claims.length && N(r.name)===N([clean(copy.quote_name)])
    ? [] : [label+" retry "+N({result:r,asked:a.asked})];
  compare(t,"4",retry(result),retry({...result,stored:[copy,copy]}),"retry stored a second copy");
  compare(t,"4",[],retry({...result,shownCopy:"missing"}),"stored copy absent from list");
  compare(t,"4",[],retry({...result,requests:resend?1:2}),"wrong number of Duplicate requests");
  if(scenario==="another person copied")compare(t,"4",[],retry({...result,claims:["Copy created."]}),"claim someone else's copy");
}

export async function activeSite(t:Trial){
  const {p,w}=t;
  const first=visible(p,'[data-builder-rows] tr[data-entity-id]').filter({has:p.locator("[data-quote-archive]")}).first();
  const id=await first.getAttribute("data-entity-id");
  check(id,"an archivable funnel",await first.innerText());
  w.stage.link("test456",id,"sample");
  // Keep the real refusal code and status, mark server prose to expose leaks.
  let sites:string[]=[];
  const a=await answers({...w.stage,ask:async(...args)=>{
    const res=await w.stage.ask(...args);
    if(res.ok)return res;
    const body=await res.json() as {live_sites?:string[]};
    sites=body.live_sites??[];
    return Response.json({...body,error:secret,message:secret},{status:res.status});
  }},w.p,menuWrite);
  const selected=await submitMenu(t,"Archive");
  const reply=await selected.sent.response();
  check(selected.id===id && reply?.status()===409 && sites.includes("test456.test"),
    "server refused Archive of the linked funnel",{id,sites,asked:a.asked});
  const refusal=visible(selected.row,"[data-quote-action-error]");
  const problem=await stands(line(selected.row,siteRefusal));
  await shot(t,"site-on");
  const result={problem,text:await words(refusal),lines:await refusal.count()===1?await lineCount(refusal):0,
    requests:a.asked,dialogs:w.p.asked,leak:/ServerOnly456|test456\.test/.test(await p.locator("body").innerText())};
  const errors=(r:typeof result)=>!r.problem && N(r.text)===N([siteRefusal]) && r.lines===1 &&
    r.requests.length===1 && !r.dialogs.length && !r.leak ? [] : [N(r)];
  compare(t,"4",errors(result),errors({...result,leak:true}),"server text in Archive refusal");
  compare(t,"4",[],errors({...result,text:["Turn its sites off first."]}),"missing first sentence");
  compare(t,"4",[],errors({...result,lines:2}),"split site refusal");
}

// A late answer from answers() is already stored. Here the request never reaches
// storage and the browser must recover before the test releases the route.
export async function pendingArchive(t:Trial){
  const {p}=t;
  const {target}=await actions(t,"Archive");
  const id=await target.getAttribute("data-quote-archive");
  check(id,"Archive identifies its funnel",await caption(target));
  const card=visible(p,'tr[data-entity-id="'+id+'"]');
  const toggle=visible(card,"[data-kebab-toggle]");
  const archive=visible(p,'[data-quote-archive="'+id+'"]');
  const confirm=visible(p,'dialog button,[role=dialog] button,[role=alertdialog] button')
    .filter({hasText:/^(Archive|Confirm|Yes)$/i}).first();
  const route=/\/api\/admin\/leadgen\/quotes\/[^/?]+(?:\?.*)?$/;
  const held:Route[]=[], requests:string[]=[], dialogs:string[]=[];
  const onDialog=(d:{message():string})=>dialogs.push(d.message());
  const body=async()=> (await p.locator("body").innerText()).split("\n").map(clean);
  const before=new Set(await body());
  let retry=false;
  p.on("dialog",onDialog);
  await p.route(route,async r=>{
    const req=r.request();
    if(!["POST","PATCH"].includes(req.method()))return r.fallback();
    requests.push(req.method()+" "+req.url());
    if(!retry){held.push(r);return;}
    await r.fulfill({status:409,json:{error:"ServerOnly456"}});
  });
  async function submit(){
    const count=requests.length;
    await press(archive);
    let confirmed=false;
    for(const end=Date.now()+5000;requests.length===count && Date.now()<end;){
      if(!confirmed && await confirm.count()){await press(confirm);confirmed=true;}
      await p.waitForTimeout(40);
    }
    check(requests.length>count,"Archive sent for "+id,{requests,dialogs,body:await body()});
  }
  // A normal locator click on a disabled button would queue the second press
  // until after the timeout. Hit its actual position while the first is held.
  try {
    await submit();
    if(!await confirm.count()){
      if(!await archive.count())await hit(toggle);
      if(await archive.count())await hit(archive);
    }
    if(await confirm.count())await hit(confirm);
    const failure=/not (?:saved|confirmed|archived|changed)|try again|fail|couldn.t|unable|timed? out|no answer|can.t|didn.t|error/i;
    let line:string|undefined;
    for(const end=Date.now()+45_000;Date.now()<end && !line;){
      line=(await body()).find(x=>!before.has(x) && failure.test(x));
      if(!line)await p.waitForTimeout(100);
    }
    check(line,"no answer leaves a CMS error line",{requests,dialogs,body:await body()});
    const message=p.getByText(line,{exact:true}).filter({visible:true});
    const problem=await stands(message);
    check(!problem && !dialogs.length && held.length===1,"one Archive and a lasting inline error",{requests,dialogs,line,problem});
    if(await archive.count())await press(toggle);
    await press(toggle);
    await archive.waitFor();
    check(held.length===1,"opening the card did not retry",requests);
    retry=true;
    await submit();
    check(requests.length===2,"one new Archive on explicit retry",requests);
  } finally {
    p.off("dialog",onDialog);
    await Promise.all(held.map(r=>r.abort()));
    await p.unroute(route);
  }
}

export async function createOffer(t:Trial){
  const {p}=t;
  if(t.longest){
    await go(t,url("offers")+"?show=lead&search="+encodeURIComponent(longName));
    await read(t.w,"offers",true);
  }
  const trigger=visible(p,"[data-t233-create]").first();
  await toTop(trigger);
  await press(trigger);
  const menu=await shown(p,".builder-create .builder-pop");
  await shot(t,"create");
  const a=(await trigger.boundingBox())!, b=(await menu.boundingBox())!;
  return {top:b.y,bottom:a.y+a.height,cut:await notWhole(trigger)||await notWhole(menu),menu};
}

const groups = ["provider","vertical","activity","status","offer_type","dynamic"] as const;
const panel=".lg-offer-filters";
async function filtersOpen(t:Trial,query?:string){
  if(query!==undefined)await go(t,url("offers")+"?"+query);
  const holder=await shown(t.p,panel);
  if(await holder.getAttribute("open")===null)await press(holder.locator(":scope > summary"));
  await toTop(holder);
  return holder;
}
type Link={href:string;lost:string[]};
function losses(current:URL,key:string,href:string,label:string):Link {
  const next=new URL(href,current);
  const lost:string[]=[];
  if(next.pathname!==current.pathname || next.origin!==current.origin)lost.push("path");
  for(const other of new Set(current.searchParams.keys())){
    if(other===key || key==="show" && other==="status" && (label==="Archived" || current.searchParams.get("status")==="archived"))continue;
    const before=current.searchParams.getAll(other), after=next.searchParams.getAll(other);
    if(N(before)!==N(after))lost.push(other+" "+N(before)+" to "+N(after));
  }
  return {href,lost};
}
async function filterState(t:Trial,query:string,kind:boolean){
  const {p}=t;
  const holder=await filtersOpen(t,query);
  const current=new URL(p.url()), links:Link[]=[], tops:number[]=[];
  const found:{key:string;own:boolean;list:boolean;full:boolean}[]=[];
  let archived=0;
  await shot(t,"filters-"+(kind?"kind":"all"));
  for(const key of [...groups,"show"]){
    const area=key==="show"?p:holder;
    const summary=visible(area,'[data-filter="'+key+'"] > summary').first();
    const isList=!!await summary.count();
    // A group is identified by the parameter its choices change, including the old chips.
    const candidates=visible(area,'[role=group], .builder-filter-bar');
    const index=await candidates.evaluateAll((es:Any[],key:string)=>es.findIndex(e=>{
      const links=[...e.querySelectorAll("a[href]")].filter(l=>l.checkVisibility());
      return links.length && new Set(links.map(l=>new URL(l.href).searchParams.get(key))).size>1;
    }),key);
    if(!isList && index<0){t.bad.push("no "+key+" in "+N(await holder.innerText()));continue;}
    const bar=candidates.nth(index);
    const control=isList?summary:bar;
    const r=(await control.boundingBox())!;
    if(key!=="show" && !tops.some(y=>Math.abs(r.y+r.height/2-y)<3))tops.push(r.y+r.height/2);
    if(isList)await press(summary);
    const box=isList?summary.locator(".."):bar;
    const options=visible(box,"a[href]");
    const choices=await options.evaluateAll((es:Any[])=>es.map(e=>{
      const r=e.getBoundingClientRect();
      return {text:String(e.innerText).trim(),href:String(e.href),x:Number(r.left),right:Number(r.right),y:Number(r.top)};
    }));
    if(key==="status")archived=choices.filter(c=>c.text==="Archived").length;
    if(key!=="show"){
      const own=["provider","activity","vertical"].includes(key);
      const full=choices.length>=2 && (isList
        ? choices.every((c,i)=>!i || c.y>choices[i-1]!.y)
        : choices.every((c,i)=>Math.abs(c.y-choices[0]!.y)<2 && (!i || Math.abs(c.x-choices[i-1]!.right)<2)
          && c.x>=r.x-1 && c.right<=r.x+r.width+1));
      found.push({key,own,list:isList,full});
    }
    for(const c of choices)links.push(losses(current,key,c.href,c.text));
    if(key==="provider" && choices.length && !links.some(l=>l.lost.length)){
      const node=(await options.first().elementHandle())!;
      const before=await node.getAttribute("href");
      await node.evaluate((e:Any)=>{const u=new URL(e.href);u.searchParams.delete("search");e.href=u.href;});
      const href=await node.evaluate((e:Any)=>String(e.href));
      const dropped=losses(current,key,href,choices[0]!.text);
      await node.evaluate((e:Any,value)=>e.setAttribute("href",value),before);
      compare(t,"6",[],dropped.lost,"link drops the search");
    }
    if(isList) {
      if(key==="activity")await shot(t,"filter-choices");
      await p.keyboard.press("Escape");
      await settle(p);
      if(await options.count())await summary.press("Space");
      await settle(p);
    }
  }
  return {groups:found,links,rows:tops.length,archived,kind};
}
export async function filters(t:Trial){
  const params=new URLSearchParams({search:t.longest?LONG:"a",range:"7d",return_to:"list / one & two"});
  const first=await filterState(t,params.toString(),false);
  const options=first.links.map(l=>new URL(l.href).searchParams);
  for(const key of groups) {
    const values=options.map(l=>l.get(key)).filter((x):x is string=>!!x && x!=="archived");
    const value=t.longest?values.sort((a,b)=>b.length-a.length)[0]:values[0];
    if(value)params.set(key,value);
  }
  params.set("show","lead");
  const second=await filterState(t,params.toString(),true);
  if(!t.longest)return [first,second];
  const states=[first,second];
  for(const show of ["product","split",""]){
    if(show)params.set("show",show);
    else {params.delete("show");params.set("status","archived");}
    states.push(await filterState(t,params.toString(),!!show));
  }
  return states;
}

async function follow(choice:Locator){
  const p=choice.page(), before=p.url();
  await Promise.all([p.waitForURL(u=>u.href!==before,{waitUntil:"load"}),choice.click()]);
  await settle(p);
  return new URL(p.url()).searchParams;
}
export async function removeFilter(t:Trial){
  const {p}=t;
  await go(t,url("offers")+"?"+new URLSearchParams({show:"lead",search:LONG}));
  const summary=(key:string)=>visible(p,`${panel} [data-filter="${key}"] > summary`);
  async function choose(key:string,on:boolean){
    await filtersOpen(t);
    await press(summary(key));
    const options=visible(summary(key).locator(".."),"a[href]");
    const values=await options.evaluateAll((es:Any[],key:string)=>es.map(e=>new URL(e.href).searchParams.get(key)),key);
    const index=values.findIndex(x=>!!x===on);
    check(index>=0,"a choice to turn "+key+(on?" on":" off"),values);
    const link=options.nth(index), label=await caption(link);
    const params=await follow(link);
    check((params.get(key)||"")===(values[index]||""),"applied "+key,{values,label,url:p.url()});
    return {label,value:params.get(key)};
  }
  const provider=await choose("provider",true);
  const vertical=await choose("vertical",true);
  const both=new URL(p.url()).searchParams;
  check(both.get("provider")===provider.value && both.get("search")===LONG,"two filters and search before clearing",p.url());
  const cleared=await choose("provider",false);
  await filtersOpen(t);
  const params=new URL(p.url()).searchParams;
  const retained=await caption(summary("vertical")), search=(await read(t.w,"offers")).search?.value;
  check(!cleared.value && params.get("vertical")===vertical.value && retained.includes(vertical.label)
    && search===LONG && params.get("search")===LONG,"clearing Provider keeps Vertical and search",
    {vertical,retained,search,url:p.url()});
}
export async function showAll(t:Trial){
  const {p}=t;
  const holder=await filtersOpen(t,"show=lead");
  const status=visible(holder,'[data-filter="status"] > summary');
  if(await status.count())await press(status);
  const archived=await follow(await byName(holder,"Archived","a[href]"));
  check(archived.get("show")==="lead" && archived.get("status")==="archived","Archived in Status for lead offers",p.url());
  const show=visible(p,'[data-filter="show"] > summary');
  if(await show.count())await press(show);
  const all=await follow(await byName(p,"All offers","a[href]"));
  const state=await read(t.w,"offers");
  const picked=state.filters[0].picked;
  const entries=await visible(p,"[data-builder-rows] tr[data-entity-name]").count();
  // The unselected Archived link in Show is always available. It explains nothing.
  const reasons=await words(visible(p,'.empty-state, [role=status], [role=alert], summary, [aria-pressed=true], [aria-current]:not([aria-current=false])'));
  const explained=reasons.some(x=>/\barchived\b/i.test(x));
  check((!all.get("show") || all.get("show")==="all") && !picked.some((x:string)=>x!=="All offers")
    && (entries>0 || explained),"All offers has results or a visible archive explanation",
    {url:p.url(),picked,entries,reasons,body:await p.locator("body").innerText()});
}

export const screens=["auction","offers","board","checklist","warnings","sections","library","funnels","empty","dates","actions","refused","create","filters"] as const;
export type Screen=typeof screens[number];
type ShortScreen="board"|"checklist"|"warnings"|"library";
function wordsOnly(s:string):s is ShortScreen{
  return s==="board" || s==="checklist" || s==="warnings" || s==="library";
}
export const designRules=(s:Screen)=>s==="board"?"Words Layout Phone and computer":wordsOnly(s)?"Words Look Layout Phone and computer":"Layout One place Minimal Words Controls Look Phone and computer";
export function visit(s:Screen):Key {
  if(s==="board" || s==="checklist" || s==="empty" || s==="dates" || s==="actions" || s==="refused")return "funnels";
  if(s==="warnings")return "auction";
  if(s==="library")return "sections";
  if(s==="create" || s==="filters")return "offers";
  return s;
}
const listRoot="[data-t233-root]";
const listRegion:Region={root:listRoot,content:"[data-t233-own]",tabs:TABS,tabsAt:"[data-t233-tab]"};
async function region(t:Trial,s:Exclude<Screen,ShortScreen>):Promise<Region>{
  const {p,w}=t;
  switch(s){
    case "auction":
      if(t.width===390)await openMenu(w,"auction",0);
      break;
    case "offers":
      await verdicts(t,"offers");
      await p.evaluate('document.querySelectorAll("[data-offer-heading] .builder-name").forEach(e=>e.setAttribute("data-t233-own",""))');
      break;
    case "sections":
      await openMenu(w,"sections",3);
      break;
    case "empty":
      await go(t,url("funnels")+"?search="+encodeURIComponent(longName+" no results"));
      await shown(p,".empty-state");
      break;
    case "dates":return calendar(t);
    case "actions":{
      const {target}=await actions(t,"Independent");
      await target.evaluate((e:Any)=>e.parentElement.setAttribute("data-t456-menu",""));
      return {root:"[data-t456-menu]",menu:true,fits:true};
    }
    case "refused":{
      const {target}=await actions(t,"Duplicate");
      await refuse(t,"Duplicate",target);
      break;
    }
    case "create":
      await createOffer(t);
      return {root:".builder-create .builder-pop",menu:true,fits:true};
    case "filters":
      await filtersOpen(t,"show=lead&activity="+encodeURIComponent(LONG));
      return {root:panel,ownList:"[data-filter=activity],[data-filter=provider],[data-filter=vertical]"};
  }
  await read(w,visit(s),true);
  return listRegion;
}
async function arrangement(t:Trial,s:Screen,region:Region){
  const {p,w}=t;
  const one:string[]=[],layout:string[]=[],minimal:string[]=[];
  if(region===listRegion){
    const a=await read(w,visit(s));
    for(const [scope,words] of a.scopes)one.push(...twice(words).map(f=>scope+" "+f.says));
    if(!a.tabs[0] || !a.title || !a.search || a.tabs[0].b>a.title.t+1 || a.title.b>a.search.t+1 ||
      a.cards.some((c:Any)=>c.t<a.search.b-1))layout.push(N([a.tabs[0]?.b,a.title?.t,a.search?.t,a.cards[0]?.t]));
    if(!a.search || a.search.b>a.height)minimal.push("search bottom "+a.search?.b+" at "+a.height);
  } else {
    one.push(...twice(await labels(p,region.root)).map(f=>region.root+" "+f.says));
    const root=p.locator(region.root).first();
    const r=await root.boundingBox();
    if(!r || r.x< -1 || r.x+r.width>t.width+1)layout.push("outside page "+N(r));
    if(region.fits && r && r.y+r.height>p.viewportSize()!.height+1)minimal.push("below window "+N(r));
  }
  return {"One place":one,Layout:layout,Minimal:minimal};
}
async function faults(t:Trial,s:Screen,region:Region) {
  const {p,bad,w}=t;
  await p.evaluate('document.querySelector("[data-t233-root]").setAttribute("data-t222-root","")');
  for(const rule of ["Words","Look","Controls","Phone and computer"] as const){
    const [description,put,undo]=PLANT[rule];
    if(!await breakIt(p,region,rule,description,put,undo))bad.push("missed "+description);
  }
  for(const rule of ["Layout","One place","Minimal"] as const){
    const [what,put,undo]=PLANT[rule];
    const adapt=(x:string)=>x.replaceAll("data-t222-","data-t233-").replace("position:relative","transition:none !important;position:relative");
    await broken(w,bad,rule,what,adapt(put),async()=>{
      await settle(p);
      return (await arrangement(t,s,region))[rule];
    },adapt(undo));
  }
  await broken(w,bad,"Tabs","two tabs switched",
    'window.__a=document.querySelectorAll("[data-t233-tab]");__a[1].after(__a[0])',
    async()=> (await judge(p,region)).map(f=>f.rule+" "+f.says).filter(x=>/tabs/i.test(x)),
    '__a[1].before(__a[0])');
}
const shortPlaces={
  board:[block+" [data-check-said]","#lg-preflight-panel","[data-check-said]"],
  checklist:[step+':not([data-status="loading"]) [data-checklist-state]',detail,"[data-checklist-state]"],
  warnings:[warning,"#lg-a-participating-list",warning],
  library:[used+" [data-insp-option]",used,"[data-insp-option]"],
} as const;

// A check can share a line with an offer name or wrap across several lines.
// Only its painted text fragments must fit, not the enclosing editor or card.
async function lettering(item:Locator,s:ShortScreen){
  const [,scope,peer]=shortPlaces[s];
  return item.evaluate((e:Any,{scope,peer})=>{
    const d=e.ownerDocument, css=(x:Any)=>d.defaultView.getComputedStyle(x);
    const font=(x:Any)=>[css(x).fontFamily.split(",")[0],css(x).fontSize,css(x).fontWeight].join(" ");
    const box=e.getBoundingClientRect(), fonts=new Set<string>(), outside:string[]=[], covered:string[]=[];
    let container=e.parentElement;
    while(container && ["contents","inline"].includes(css(container).display))container=container.parentElement;
    const frame=container.getBoundingClientRect();
    const peers:string[]=[], nearby:string[]=[];
    let after=false, skip=e.textContent.lastIndexOf(":")+1;
    const walker=d.createTreeWalker(e.closest(scope)??e.parentElement,4);
    for(let n; (n=walker.nextNode());){
      const parent=n.parentElement;
      const own=e.contains(n);
      const start=own?Math.min(n.data.length,skip):0;
      skip-=start;
      if(!n.data.trim() || parent.closest("svg, script, style, [aria-hidden=true]"))continue;
      const range=d.createRange();
      range.selectNodeContents(n);
      range.setStart(n,start);
      const rects=[...range.getClientRects()].filter(r=>r.width>0 && r.height>0);
      if(!own){
        if(!rects.length || !parent.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
        const lines=parent.closest(peer)?peers:nearby;
        if(lines===nearby && parent.closest("button, a, h1, h2, h3, [role=tab]"))continue;
        if(!after)lines[0]=font(parent);
        else lines[1]??=font(parent);
        continue;
      }
      after=true;
      if(!n.data.slice(start).trim())continue;
      fonts.add(font(parent));
      if(!rects.length || css(parent).display!=="contents" && !parent.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))covered.push(n.data);
      for(const r of rects){
        for(const bounds of [box,frame]){
          if(r.left<bounds.left-1 || r.right>bounds.right+1 || r.top<bounds.top-1 || r.bottom>bounds.bottom+1)
            outside.push(JSON.stringify({text:n.data,r,bounds}));
        }
        for(const x of [r.left+1,r.right-1]){
          const hit=d.elementFromPoint(x,r.top+r.height/2);
          if(!hit || !e.contains(hit) && !hit.contains(e))covered.push(JSON.stringify({text:n.data,x,by:hit?.outerHTML.slice(0,80)}));
        }
      }
    }
    return {fonts:[...fonts],beside:(peers.length?peers:nearby).filter(Boolean),outside,covered};
  },{scope,peer});
}

async function shortDesign(t:Trial,s:ShortScreen){
  const {p,width,bad}=t;
  let expected:string[];
  if(s==="library"){
    expected=["Any usage","In live funnels","Not used"];
    const menu=(await openMenu(t.w,"sections",3)).filters[3].menu;
    const sections=menu.rows.map((r:Any)=>r.text);
    if(N(sections)!==N(expected))bad.push("Words sections "+N(sections));
    await libraryOpen(t);
  }else{
    expected=await verdicts(t,"offers");
    if(expected.length!==reasons.length)bad.push("Words offer checks "+N(expected));
    if(s==="board")await verdicts(t,"board");
    else if(s==="checklist")await checklist(t);
    else await warnings(t);
  }
  const items=visible(p,shortPlaces[s][0]);
  check(await items.count(),"visible labels on "+s,await p.locator("body").innerText());
  await toTop(items.first());
  await p.mouse.move(1,1);
  await (s==="library"?visible(p,used).first():items.first()).scrollIntoViewIfNeeded();
  await settle(p);
  await shot(t,"design-"+s);

  async function measure(){
    const labels=await words(items);
    const values=s==="library"?labels:labels.flatMap(x=>s==="warnings"
      ? x.replace(/^[^:]+:\s*/,"").split(/\s*·\s*/) : x.split(": ").at(-1)!.split(/,\s*/));
    const errors:string[]=[];
    if(!values.length || values.some(x=>!x || x.split(/\s+/).length>3))errors.push("Words length "+N(values));
    if(N(values)!==N(expected))errors.push("Words match "+N({values,expected}));
    if(s==="board" && labels.length!==1)errors.push("Layout expected one visible error "+N(labels));
    for(const item of await items.all()){
      // The board intentionally ellipsizes the combined error. Check the
      // complete labels above and the line's box here, never the clipped glyphs.
      if(s==="board"){
        const box=await item.evaluate((e:Any)=>{
          const r=e.getBoundingClientRect(), w=e.ownerDocument.defaultView;
          return {left:r.left,right:r.right,width:w.innerWidth,visible:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})};
        });
        const lines=await lineCount(item);
        if(lines!==1 || box.right-box.left<1)errors.push("Layout "+N({labels,lines,box}));
        if(!box.visible || box.left< -1 || box.right>box.width+1)errors.push("Phone and computer "+N(box));
        continue;
      }
      const {fonts,beside,outside,covered}=await lettering(item,s);
      if(!fonts.length || fonts.some(f=>!/^["']?Inter\b/.test(f) || !beside.includes(f)))errors.push("Look "+N({fonts,beside}));
      if(outside.length)errors.push("Layout "+N(outside));
      const cut=s==="library" || !(await caption(item)).includes(":")?await notWhole(item):"";
      if(cut || covered.length)errors.push("Phone and computer "+N({cut,covered}));
    }
    return errors;
  }
  const baseline=await measure();
  bad.push(...baseline);
  const node=(await items.first().elementHandle())!;
  for(const [rule,what] of [
    ["Words length","Four words in one"],
    ["Words match","Different"],
    ["Look","monospace letters"],
    ["Layout","words wider than their box"],
    ["Phone and computer","invisible letters"],
  ] as const){
    if(s==="board" && rule==="Look")continue;
    await node.evaluate((e:Any,{rule,what,board})=>{
      e.oldChildren=[...e.childNodes];
      e.oldStyle=e.getAttribute("style");
      const set=(k:string,v:string)=>e.style.setProperty(k,v,"important");
      set("transition","none");
      if(rule.startsWith("Words"))e.textContent=e.innerText.trim().replace(/[^,:·]+$/, " "+what);
      if(rule==="Look"){
        e.textContent=e.innerText;
        set("font-family","monospace");
      }
      if(rule==="Layout"){
        set("display","block");set("min-width","0");set("max-width","3px");set("white-space","nowrap");
        if(board){set("width","0");set("max-width","0");set("padding","0");set("border","0");}
      }
      if(rule==="Phone and computer")set("opacity","0");
    },{rule,what,board:s==="board"});
    try{
      await settle(p);
      const red=(await measure()).find(x=>x.startsWith(rule+" ") && !baseline.includes(x));
      if(red)noteBreak(`${rule} ${s} ${width}px`,what,red);
      else bad.push("missed "+rule+" "+what);
    }finally{
      await node.evaluate((e:Any)=>{
        e.replaceChildren(...e.oldChildren);
        if(e.oldStyle===null)e.removeAttribute("style");else e.setAttribute("style",e.oldStyle);
        delete e.oldChildren;delete e.oldStyle;
      });
      await settle(p);
    }
  }
}

export async function design(t:Trial,s:Screen) {
  if(wordsOnly(s))return shortDesign(t,s);
  const where=await region(t,s);
  await measureList(t,s,where);
}

// T499 uses the rendered list from the store, without verdicts()'s synthetic reason matrix.
export async function storedOffersDesign(t:Trial) {
  await read(t.w,"offers",true);
  await measureList(t,"offers",listRegion);
}

async function measureList(t:Trial,s:Screen,where:Region) {
  const {p,bad}=t;
  await toTop(p.locator(where.root).first());
  await p.mouse.move(1,1);
  await settle(p);
  await shot(t,"design-"+s);
  const findings=await judge(p,where);
  for(const f of findings)bad.push(f.rule+" "+f.says);
  for(const [rule,issues] of Object.entries(await arrangement(t,s,where)))bad.push(...issues.map(x=>rule+" "+x));
  if(s==="funnels")await faults(t,s,where);
}
