import { vi } from "vitest";
import { existsSync } from "node:fs";
import { LISTS, LONG, PLANT, TABS, world, type Any } from "./dyn-t233-page";
import { read, openMenu, openList, url, broken, noteBroken, type Key, type World } from "./dyn-t233-pick";
import { settle, toTop, notWhole, check } from "./dyn-t308-pieces";
import { breakIt, judge, labels, picture, twice, type Region } from "./cms-design";
import * as ui from "../../src/admin/leadgen/ui";
import type { Page, Locator } from "playwright";

// The local trial runner sometimes passes the literal string "undefined".
if((!process.env.DESIGN_PICS || process.env.DESIGN_PICS==="undefined") && existsSync("../.try/a1/out"))
  process.env.DESIGN_PICS="../.try/a1/out";
export const visible = (p: Page | Locator, css: string) => p.locator(css).filter({visible:true});
export const cards = "[data-t233-card]";
const caption=(l:Locator)=>l.evaluate((e:Any)=>String(e.innerText).trim().replace(/\s+/g," "));
export async function press(l: Locator) {
  await l.click();
  await settle(l.page());
}
export async function list(width: number, key: Key, longest: boolean, run: (w: World, db: Awaited<ReturnType<typeof world>>["stage"]["db"]) => Promise<void>) {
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
    const w = {p,names,long:all(`SELECT section_name x FROM leadgen_sections WHERE activity = '${LONG}'`)};
    await toTop(p.locator("main").first());
    await read(w,key,true);
    await run(w,db);
  } finally { await close(); }
}

export const longName = LONG+" with a second activity and an extended description";
const firstName = (p:Page) => visible(p,"[data-builder-rows] tr[data-entity-name]").first().getAttribute("data-entity-name");
const N = JSON.stringify;
export type Trial = { w:World; p:Page; db:Parameters<Parameters<typeof list>[3]>[1]; width:number; longest:boolean; bad:string[] };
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
async function verdicts(t:Trial, page:"offers"|"board") {
  const {p}=t;
  const api=ui.apiJson;
  const mock=vi.spyOn(ui,"apiJson").mockImplementation(async (env,path)=>{
    const result=await api<Any>(env,path);
    if(page==="offers" && result.ok && path.startsWith("/api/admin/leadgen/offers?") && result.body.items.length){
      const item=result.body.items[0];
      result.body.items=reasons.map((code,i)=>({...item,public_id:"test-check-"+i,offer_name:(t.longest?longName:"Example")+" "+i,
        calls_provider_api:true, eligibility:{eligible:false,reasons:[code]}}));
      result.body.paging.has_next=false;
    }
    if(result.ok && /\/activation\b/.test(path))result.body.activation_preflight={...result.body.activation_preflight,
      ok:false,problems:[],blocks:[{code:"offer_ineligible",offer_name:t.longest?longName:"Example",fields:reasons,fix_links:{}}]};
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
    await shot(t,"board");
    const line=visible(panel,block+" [data-check-said]");
    check(await line.count(),"board shows the blocked offer",await panel.innerText());
    return (await caption(line.first())).split(": ").at(-1)!.split(/,\s*/);
  } finally {mock.mockRestore();}
}

async function warnings(t:Trial) {
  const {p}=t;
  await openList(t.w,"auction");
  const entry=visible(p,'[data-builder-rows] tr').filter({has:p.locator('[data-column="Offers"]',{hasText:/[1-9]/})}).first();
  const href=await visible(entry,'a[href$="/edit"]').first().getAttribute("href");
  await go(t,new URL(href!,p.url()).href);
  const row=p.locator("#lg-a-participating-list [data-offer-public-id]").first();
  const tab=await row.evaluate((e:Any)=>e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"));
  if(tab && !await row.isVisible())await press(visible(p,'[data-insp-tab-btn="'+tab+'"]').first());
  const offer=await row.getAttribute("data-offer-public-id");
  await p.route(/\/auctions\/[^/]+\/offers(\?|$)/,route=>route.request().method()==="PUT"?
    route.fulfill({json:{warnings:[{offer_id:offer,reasons}]}}):route.fallback());
  await press(visible(row,"[data-part-enabled]").first());
  await press(visible(p,"[data-insp-host-save]").first());
  const chip=await shown(p,warning);
  return clean(await chip.innerText()).replace(/^[^:]+:\s*/,"").split(/\s*·\s*/);
}
// The compact Checks button only reports a count. Open the full Build checklist
// in Templates, in addition to the board's Publish > Status check.
const detail='[data-insp-entry="scr-build-path"]';
const step=detail+' [data-checklist-step="5"]';
async function checklist(t:Trial) {
  const {p}=t;
  await openList(t.w,"funnels");
  const href=await visible(p,'[data-builder-rows] a[href$="/edit"]').first().getAttribute("href");
  const edit=new URL(href!,p.url()), id=edit.pathname.split("/").at(-2)!;
  const route=/\/quotes\/[^/]+\/activation$/;
  await p.route(route,r=>r.fulfill({json:{quote_id:id,activation_preflight:{ok:false,problems:[],
    blocks:[{code:"offer_ineligible",fields:reasons,fix_links:{}}]}}}));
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

export async function checklists(t:Trial) {
  const sets:Record<string,string[]>={};
  for (const screen of ["offers","board","checklist","warnings"] as const) {
    const values=await (screen==="warnings"?warnings(t):screen==="checklist"?checklist(t):verdicts(t,screen));
    await shot(t,screen);
    if(values.length!==reasons.length)t.bad.push(screen+" "+N(values));
    reasons.forEach((reason,i)=>(sets[reason]??=[]).push(values[i]??""));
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
async function filtersOpen(t:Trial,query:string){
  await go(t,url("offers")+"?"+query);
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

export const screens=["auction","offers","board","checklist","warnings","sections","library","funnels","empty","dates","actions","refused","create","filters"] as const;
export type Screen=typeof screens[number];
export function visit(s:Screen):Key {
  if(s==="board" || s==="checklist" || s==="empty" || s==="dates" || s==="actions" || s==="refused")return "funnels";
  if(s==="warnings")return "auction";
  if(s==="library")return "sections";
  if(s==="create" || s==="filters")return "offers";
  return s;
}
const listRoot="[data-t233-root]";
const listRegion:Region={root:listRoot,content:"[data-t233-own]",tabs:TABS,tabsAt:"[data-t233-tab]"};
async function region(t:Trial,s:Screen):Promise<Region>{
  const {p,w}=t;
  switch(s){
    case "auction":
      if(t.width===390)await openMenu(w,"auction",0);
      break;
    case "offers":
      await verdicts(t,"offers");
      await p.evaluate('document.querySelectorAll("[data-offer-heading] .builder-name").forEach(e=>e.setAttribute("data-t233-own",""))');
      break;
    case "checklist":
      await checklist(t);
      return {root:detail+" .lg-build-checklist"};
    case "board":
      await verdicts(t,"board");
      return {root:"#lg-preflight-panel"};
    case "warnings":
      await warnings(t);
      return {root:"#lg-a-participating-list",content:"[data-offer-name]"};
    case "sections":
      await openMenu(w,"sections",3);
      break;
    case "library":
      await libraryOpen(t);
      return {root:'[data-insp-entry="fn-library"]',content:"[data-fo-library]"};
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
    const places=s==="warnings"
      ? await visible(p,"#lg-a-participating-list [data-offer-public-id]").evaluateAll((es:Any[])=>es.map((e,i)=>{
        e.setAttribute("data-t456-place",String(i));return '[data-t456-place="'+i+'"]';
      })) : [region.root];
    for(const root of places)one.push(...twice(await labels(p,root)).map(f=>root+" "+f.says));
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
export async function design(t:Trial,s:Screen) {
  const {p,bad}=t;
  const where=await region(t,s);
  await toTop(p.locator(where.root).first());
  await p.mouse.move(1,1);
  await settle(p);
  if(s==="library")await visible(p,used).first().scrollIntoViewIfNeeded();
  if(s==="board")await visible(p,block).first().scrollIntoViewIfNeeded();
  if(s==="checklist")await visible(p,step).first().scrollIntoViewIfNeeded();
  await shot(t,"design-"+s);
  const findings=await judge(p,where);
  for(const f of findings)bad.push(f.rule+" "+f.says);
  for(const [rule,issues] of Object.entries(await arrangement(t,s,where)))bad.push(...issues.map(x=>rule+" "+x));
  if(s==="funnels")await faults(t,s,where);
}
