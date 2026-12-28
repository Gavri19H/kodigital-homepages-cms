// T315.3 / T315.4. One T226 stage per piece. A visitor is always a fresh context.
// Use -t 'piece 1\b' etc. The boundary distinguishes 1 from 10.
import { afterAll, beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { N, type Tab, type One, type Obj } from "./helpers/dyn-t226-page";
import { settle } from "./helpers/dyn-t308-pieces";
import { funnelRow, saveSettings, WIDTHS } from "./helpers/t41-stage";
import { settings, type Setting } from "./helpers/dyn-t315-settings";
import { stage, windowFor, target, choices, show, control, panel, label, clean, press, put, get, type Desk } from "./helpers/dyn-t315-page";
import { canvas, visit, demand, failed, miss, type Reading } from "./helpers/dyn-t315-drawing";

const brief=(s:unknown)=>String(s).replace(/\s+/g," ").slice(0,155);
const first=(e:unknown)=>brief(String(e).split("\n")[0]);
const pathOf=(o:One)=>"/funnels/"+o.funnel+"/theme";
const read=async(w:Desk,o:One):Promise<Obj>=>(await w.s.send("GET",pathOf(o))).own??{};
const dbRow=(w:Desk,o:One)=>funnelRow(w.s,o.funnel).theme as Obj;
function install(w:Desk,o:One,body:Obj){
  // Like T226's old section: start with an earlier record, never fake the result of a press.
  w.s.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(N(body),o.funnel);
}
function samePick(r:Setting,v:string,s:string){
  if(v==="upload") return /\.woff/i.test(s);
  if(v==="unset"&&s==="") return true;
  return [v,label(r,v),v+"px"].some(x=>clean(x)===clean(s));
}
function stored(r:Setting,v:string,data:Obj){
  const raw=get(data,r.path);
  if(v==="unset") return raw===undefined;
  if(v==="upload") return typeof raw==="string"&&/\.woff$/i.test(raw);
  if(v==="same_as_headings") return data.typography?.body_follows_heading===true &&
    data.typography?.body_font===data.typography?.headline_font;
  if(r.measure==="bodyFont"&&data.typography?.body_follows_heading===true) return false;
  if(r.measure==="selected"&& (v==="tick"?data.button_style?.selected!=="mark":data.button_style?.selected==="mark")) return false;
  if(r.path==="dyn.shape.corners"&&get(data,"dyn.shape.radius_px")!==undefined) return false;
  if(r.measure==="headingFont") return clean(raw)===clean(v)&&
    (data.typography?.body_follows_heading!==true||data.typography?.body_font===raw);
  if(v.startsWith("#")) return String(raw).toLowerCase()===v;
  if(/^\d+$/.test(v)) return raw===Number(v);
  if(v==="true"||v==="false") return raw===(v==="true");
  return raw===v;
}
function copies(o:Obj,path:string):number{
  const suffix=path.split(".").slice(-2).join(".");
  function count(obj:Obj,root:string):number {
    return Object.entries(obj).reduce((n,[k,v])=>n+((root+k).endsWith(suffix)?1:0)+
      (v&&typeof v==="object"?count(v,root+k+"."):0),0);
  }
  return count(o,"");
}
function evidence(r:Setting,v:string,pick:string,data:Obj,a:Reading,b:Reading,errors:string[]){
  const value=(x:Reading)=>brief(x.error||x.value);
  return r.control+" pressed="+v+" panel="+brief(pick)+" stored="+N(get(data,r.path)??null)+
    " canvas="+value(a)+" visitor="+value(b)+" "+errors.join(", ");
}
function validate(r:Setting,v:string,pick:string,data:Obj,raw:Obj,a:Reading,b:Reading,width:number){
  const errors:string[]=[];
  if(!samePick(r,v,pick)) errors.push("panel");
  if(!stored(r,v,data)||copies(raw,r.path)!==(v==="unset"?0:1)) errors.push("storage "+r.path+" x"+copies(raw,r.path));
  for(const [side,x] of [["canvas",a],["visitor",b]] as const){
    const wrong=demand(r,v,x,width,data.typography?.headline_font??"Inter");
    if(wrong) errors.push(side+" expected "+wrong);
  }
  if(a.value!==b.value) errors.push("canvas/visitor disagree");
  return errors;
}
function distinct(r:Setting,v:string,width:number) {
  if(r.choices[0]==="role"||r.measure==="width"&&width===390||v==="unset"||v==="same_as_headings") return false;
  if(r.measure==="shape"&&v==="sheet_card") return false;
  return true;
}
async function recover(w:Desk,p:Tab,o:One,r:Setting,errors:string[]){
  // The three answers of the same Save. The lost reply goes through the real router first.
  for(const [mode,v] of [["refused","17"],["offline","20"],["lost","18"]] as const){
    const calls:string[]=[];
    let again=false;
    const match=(u:URL)=>u.pathname.endsWith(pathOf(o));
    await press(p,r,v);
    await p.route(match,async route=>{
      const req=route.request(), method=req.method(),url=new URL(req.url());
      calls.push(method);
      if(again) return route.fallback();
      if(method==="GET"&&mode!=="offline") return route.fallback();
      if(mode==="lost") {
        const res=await w.s.ask(url.pathname+url.search,{method,headers:await req.allHeaders(),body:req.postData()});
        if(!res.ok) errors.push("lost answer fixture HTTP "+res.status);
        return route.abort();
      }
      return route.fulfill({status:mode==="refused"?400:503,json:{error:"T315 private detail"}});
    });
    try{
      await saveSettings(p).catch(()=>{});
      const sentence=mode==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.";
      const words=await p.locator("body").innerText();
      if(!words.includes(sentence)||words.includes("T315 private detail")||await panel(p,r)!==v) errors.push(mode+" message or draft");
      if(stored(r,v,await read(w,o))!==(mode==="lost")) errors.push(mode+" first write");
      const cut=calls.length; again=true;
      await saveSettings(p).catch(()=>{});
      const retry=calls.slice(cut);
      if(mode!=="refused"&&retry[0]!=="GET"||retry.filter(x=>x!=="GET").length!==(mode==="lost"?0:1)||
        !stored(r,v,await read(w,o))||(await p.locator("body").innerText()).includes(sentence))
        errors.push(mode+" second Save "+calls.join("/"));
    }finally{ await p.unroute(match); }
  }
}
async function walk(w:Desk,p:Tab,r:Setting,width:number) {
  const o=target(w,r), wrong:string[]=[], original=dbRow(w,o);
  const initial:Obj={theme_id:w.theme};
  if(r.control.startsWith("theme-popups/")) initial.dyn={popups:{shape:"sheet",close_button:"top_right"}};
  if(r.measure==="shape"||r.measure==="close") delete initial.dyn.popups[r.measure==="shape"?"shape":"close_button"];
  if(r.measure==="crossColour") put(initial,"dyn.checkout.crossed","strike_colour");
  if(r.measure==="radius"&&r.path.endsWith("_px")) put(initial,"dyn.shape.corners","soft");
  
  install(w,o,initial);
  let a=miss("not read"),b=miss("not read"),data:Obj={},pick="?",v="open";
  const report=(...why:string[])=>wrong.push(evidence(r,v,pick,data,a,b,why));
  try{
    await show(p,o,r,width);
    const box=control(p,r);
    const overflow=await box.evaluate((e:any)=>{
      const rect=e.getBoundingClientRect(), win=e.ownerDocument.defaultView;
      return rect.width<1||rect.left< -1||rect.right>win.innerWidth+1||e.scrollWidth>e.clientWidth+2;
    });
    if(overflow) report("setting clipped at "+width);
    const values=await choices(r,box);
    const before=await read(w,o);
    const start=await panel(p,r);
    [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
    const originalA=a,originalB=b;
    const seen=new Map<string,string>();
    let last="",lastPanel="",uploaded:unknown;
    // Leave the initial choice until last so even that choice is a real change.
    values.sort((x,y)=>Number(samePick(r,x,start))-Number(samePick(r,y,start)));
    for(v of values){
      const faults:string[]=[];
      a=miss("not drawn"); b=miss("not drawn"); pick="?";
      try{
        await press(p,r,v);
        pick=await panel(p,r);
        if(!samePick(r,v,pick)) faults.push("press read "+pick);
        if(!await box.evaluate((e:any)=>{const d=e.ownerDocument;return d.activeElement!==d.body&&!!d.activeElement?.isConnected;}))
          faults.push("lost focus");
        await p.waitForTimeout(700);
        a=await canvas(p,o,r);
        try{await saveSettings(p);}catch(e){faults.push(first(e));}
        data=await read(w,o);
        const raw=dbRow(w,o);
        if(v==="upload") uploaded=get(data,r.path);
        b=await visit(w,o,r,width);
        faults.push(...validate(r,v,pick,data,raw,a,b,width));
        if(r.choices[0]==="role"||r.measure==="width"&&width===390&&(a.value!==originalA.value||b.value!==originalB.value)) faults.push("desktop width changed phone");
        if(a.own!==originalA.own||b.own!==originalB.own) faults.push("part override changed");
        if(distinct(r,v,width)&&!failed(b)){
          const other=seen.get(b.value);
          if(other!==undefined) faults.push("same drawing as "+other);
          seen.set(b.value,v);
        }
        if(!equal(await w.read(),w.baseline)||!equal(funnelRow(w.s,w.peer.funnel),w.sibling)) faults.push("changed shared theme or sibling");
        const [after,again]=await Promise.all([
          show(p,o,r,width,true).then(async()=>({pick:await panel(p,r),a:await canvas(p,o,r)})),
          visit(w,o,r,width)
        ]);
        if(after.pick!==pick||!samePick(r,v,after.pick)) faults.push("reload panel="+after.pick);
        if(!equal(after.a,a)||failed(after.a)) faults.push("reload canvas="+brief(after.a.error||after.a.value));
        if(!equal(again,b)||failed(again)) faults.push("reload visitor="+brief(again.error||again.value));
        if(!equal(await read(w,o),data)) faults.push("reload storage changed");
        last=v;lastPanel=after.pick;
      }catch(e){faults.push(first(e));}
      if(faults.length) report(...faults);
    }
    v="Reset";
    const reset=box.locator("[data-insp-reset],[data-look-reset]").or(box.getByRole("button",{name:/^Reset\b/})).filter({visible:true}).first();
    if(!await reset.count()) report("NOT OFFERED Reset");
    else{
      await reset.click(); await settle(p);
      if(await panel(p,r)!==start) report("wrong original choice");
      for(const [action,want] of [["Undo",lastPanel],["Redo",start]] as const){
        v=action;
        const button=p.getByRole("button",{name:new RegExp("^"+action+"\\b","i")}).filter({visible:true}).first();
        if(!await button.count()){report("NOT OFFERED "+action);continue;}
        await button.click(); await settle(p);
        if(await panel(p,r)!==want) report("wanted "+want+" after "+last);
      }
      v="Reset Save";
      await saveSettings(p);
      await show(p,o,r,width,true);
      pick=await panel(p,r); data=await read(w,o);
      [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
      if(!equal(before,data)||pick!==start||failed(a)||failed(b)||!equal(originalA,a)||!equal(originalB,b)) report("Reset lost original or neighbour");
    }
    if(r.measure==="bodySize"&&r.path.endsWith("_px")){
      const messages:string[]=[]; v="failed Save";
      await recover(w,p,o,r,messages);
      if(messages.length) report(...messages);
    }
    // Read an old representation before replacing it. These are separate from the reset baseline.
    const old:Obj=structuredClone(initial);
    const oldValue=values.find(x=>!["unset","upload","same_as_headings"].includes(x));
    if(r.measure==="upload"&&uploaded){
      put(old,r.path,uploaded); install(w,o,old); v="older file";
      await show(p,o,r,width,true);
      pick=await panel(p,r); data=await read(w,o);
      [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
      if(!pick.includes(String(uploaded))||a.value!==b.value||demand(r,"upload",b,width,"Inter")) report("older file");
      await press(p,r,"upload"); await saveSettings(p); await show(p,o,r,width,true);
      data=await read(w,o); pick=await panel(p,r);
      [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
      const issues=validate(r,"upload",pick,data,dbRow(w,o),a,b,width);
      if(issues.length) report(...issues);
    }
    if(oldValue){
      let expected=oldValue;
      put(old,r.path,/^\d+$/.test(oldValue)?Number(oldValue):r.measure==="headingFont"?label(r,oldValue):
        r.measure==="outside"?oldValue==="true":oldValue);
      if(r.measure==="selected"){delete old.dyn.motion.selected;put(old,"button_style.selected","mark");expected="tick";}
      if(r.path==="dyn.shape.corners"){put(old,"dyn.shape.radius_px",13);}
      if(r.measure==="headingFont"){put(old,"typography.body_font",label(r,oldValue));put(old,"typography.body_follows_heading",true);}
      install(w,o,old); v="older "+expected;
      await show(p,o,r,width,true);
      pick=await panel(p,r); data=await read(w,o);
      [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
      if(r.path==="dyn.shape.corners"){
        if(a.value!=="13px"||b.value!=="13px") report("older exact corner lost");
      }else if(!samePick(r,expected,pick)||failed(a)||failed(b)||a.value!==b.value||
        demand(r,expected,b,width,"Inter")||distinct(r,expected,width)&&seen.get(b.value)!==expected) report("older panel/drawing");
      v=values.find(x=>x!==expected&&x!=="unset")!;
      await press(p,r,v); await saveSettings(p); await show(p,o,r,width,true);
      pick=await panel(p,r); data=await read(w,o);
      [a,b]=await Promise.all([canvas(p,o,r),visit(w,o,r,width)]);
      const issues=validate(r,v,pick,data,dbRow(w,o),a,b,width);
      if(issues.length) report("replace older",...issues);
    }
  } catch(e){report(first(e));}
  finally{ install(w,o,original); }
  return wrong;
}
for(const piece of new Set(settings.map(r=>r.piece))) describe("piece "+piece,()=>{
  const rows=settings.filter(r=>r.piece===piece);
  let w:Desk,setup="";
  beforeAll(async()=>{try{w=await stage(piece);}catch(e){setup=first(e);}},240_000);
  afterAll(async()=>{await w?.close();},60_000);
  for(const id of new Set(rows.map(r=>r.id))) for(const width of WIDTHS) it(id+" "+width,async()=>{
    if(setup) throw Error("fixture "+setup);
    const errors:string[]=[];
    for(const r of rows.filter(x=>x.id===id)){
      try{errors.push(...await walk(w,await windowFor(w,width),r,width));}
      catch(e){errors.push(r.control+" "+first(e));}
    }
    if(errors.length) {
      const summary=errors.map(x=>x.replace(/\s+/g," ").slice(0,630));
      throw Error(summary.join(" | ").slice(0,2650)+" ("+errors.length+" observations)");
    }
  },480_000);
});
