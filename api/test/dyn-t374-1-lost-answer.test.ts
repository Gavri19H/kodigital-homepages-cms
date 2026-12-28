import {describe,it} from "vitest";
import {isDeepStrictEqual as same} from "node:util";
import type {Page,Request} from "playwright";
import {API,type World,type Obj} from "./helpers/dyn-t121-world";
import {j,reload,says,until} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {box,check,line,mixed,sizes,themes,widths,type Size} from "./helpers/dyn-t364-c";

const [height,corners,card]=sizes;
type Way="Save"|"automatic";
type Direction="step"|"number"|"different"|"alone"|"failed"|"again";
const conflict="Changed in another window. Copy your change, reload, then save again.";
const pair=(d:Obj,s:Size)=>({step:d[s.scope]?.[s.key]??null,px:d[s.scope]?.[s.key+"_px"]??null});
const snapshot=(d:Obj)=>({height:pair(d,height),corners:pair(d,corners),card:pair(d,card)});
function request(r:Request){
  const u=new URL(r.url()),sizes:Obj={};
  const walk=(o:Obj,path:string)=>{
    for(const [key,v] of Object.entries(o)){
      if(v&&typeof v==="object")walk(v,path+key+".");
      else if(/^(radius|min_height|button_size)$|_px$/.test(key))sizes[path+key]=v;
    }
  };
  if(r.postData()?.trim().startsWith("{"))walk(r.postDataJSON(),"");
  return {method:r.method(),path:u.pathname+u.search,sizes};
}

const unconfirmed="Save not confirmed. Try again.";
type Pair=ReturnType<typeof pair>;
async function shown(b:Awaited<ReturnType<typeof box>>){
  const {picked,number}=await b.describe();
  return {picked,number,options:b.options};
}
function displays(d:Awaited<ReturnType<typeof shown>>,value:Pair){
  const label=d.options.find(o=>o.value===(value.px===null?value.step:"exact"))?.label;
  return !!label&&same(d.picked,[label])&&same(d.number,value.px===null?[]:[String(value.px)]);
}

// A preview or background refresh can also GET the theme. Record the
// caller of the read and whether it ran in the Save click's event turn.
type Call={method:string; inSaveClick:boolean; caller:string};
async function observe(p:Page,path:string,holdAutomatic:boolean){
  await p.evaluate(`(()=>{
    window.trace374=[];
    // Keep the edit's debounce behind the cut replies. Otherwise, on a
    // slow runner the automatic write can overtake the second button press.
    if(${holdAutomatic}){
      const timer=window.setTimeout;
      const gate=new Promise(done=>window.release374=()=>{
        window.setTimeout=timer;
        done();
      });
      window.setTimeout=function(fn,ms,...args){
        if(ms>0&&typeof fn==="function"&&["input","change"].includes(window.event?.type))
          return timer(()=>gate.then(()=>fn.apply(window,args)),ms);
        return timer(fn,ms,...args);
      };
    }
    const real=window.fetch;
    let inSaveClick=false;
    document.addEventListener("click",e=>{
      if(e.target.closest("button")?.innerText.trim()!=="Save")return;
      inSaveClick=true;
      setTimeout(()=>inSaveClick=false,0);
    },true);
    window.fetch=function(...args){
      if(new URL(args[0]?.url??args[0],location.href).pathname===${j(path)}){
        const method=args[1]?.method??args[0]?.method??"GET";
        const caller=new Error().stack.split("\\n").slice(2).map(x=>x.trim().split(" ")[1]).filter(x=>!x.includes(":")).join(" ");
        trace374.push({method,inSaveClick,caller});
      }
      return real.apply(this,args);
    };
  })()`);
}
function retry(calls:Call[],way:Way){
  const read=calls.find(c=>c.method==="GET"&&c.caller.split(" ").includes("write"));
  return !!read&&read.inSaveClick===(way==="Save")&&calls.slice(0,calls.indexOf(read)).every(c=>c.method==="GET");
}
const refused=(words:string[])=>words.filter(x=>x===conflict).length===1;
const quiet=(elapsed:number,pending:number)=>elapsed>=2000&&!pending;

async function lost(w:World,id:string,size:Size,direction:Direction,way:Way,twice:boolean){
  const p=w.page,url="/funnels/"+w.a.public_id+"/theme",store=()=>w.theme(w.a);
  const before=store(),button=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  const b=await box(p,size),step=size===height?"l":"lg",mine=size===height?67:19;
  const target=direction==="different"?corners:size;
  const concurrent=["step","number","different"].includes(direction);
  const otherPx=target===height?71:23,otherStep=size===height?"m":"xl";
  const writes:ReturnType<typeof request>[]=[],pending=new Set<Request>(),reads:string[]=[];
  const committed:ReturnType<typeof request>[]=[];
  let last=Date.now(),cut=false,attempt=0;
  p.on("response",r=>{
    const req=r.request();
    if(cut&&r.ok()&&!r.headers()["x-test-cut"]&&["PUT","PATCH"].includes(req.method()))committed.push(request(req));
  });
  p.on("request",r=>{
    pending.add(r); last=Date.now();
    if(!cut)return;
    if(r.method()==="PUT"||r.method()==="PATCH")writes.push(request(r));
    if(r.method()==="GET"&&new URL(r.url()).pathname===API+url)reads.push(request(r).path);
  });
  function finished(r:Request){if(pending.delete(r))last=Date.now();}
  p.on("requestfinished",finished);p.on("requestfailed",finished);
  await observe(p,API+url,way==="automatic"||twice);
  let first:Obj={},other:Obj={};
  await p.route(u=>u.pathname===API+url,async route=>{
    const r=route.request(),method=r.method();
    if(method!=="PUT"||cut)return route.fallback();
    attempt++;
    // Lose the first answer before commit, the second after commit. Two
    // successful writes of the same value would themselves be a violation.
    const preliminary=twice&&attempt===1;
    const res=preliminary||direction==="failed"?Response.json({error:"unavailable"},{status:503}):
      await w.kit.ask(request(r).path,{method,headers:r.headers(),body:r.postData()});
    const bytes=Buffer.from(await res.arrayBuffer());
    if(!preliminary){
      first=store();
      if(concurrent){
        const group={...first[target.scope]};
        if(direction==="number"){
          group[target.key]=otherStep;
          delete group[target.key+"_px"];
        }else group[target.key+"_px"]=otherPx;
        await w.kit.send("PUT",url,{theme_json:{...first,[target.scope]:group}});
      }
      other=store();
      cut=true;
    }
    await route.fulfill({status:res.status,headers:{...Object.fromEntries(res.headers),"x-test-cut":"1",
      "content-length":String(bytes.length)},body:bytes.subarray(0,1)});
  });
  const answer=()=>p.waitForResponse(r=>new URL(r.url()).pathname===API+url&&r.request().method()==="PUT");
  let heard=answer();
  const losses:{status:number;sent:ReturnType<typeof request>;stored:ReturnType<typeof snapshot>}[]=[];
  if(direction==="number"){
    await b.inputs.fill(String(mine));
    await b.inputs.press("Tab");
  }else await b.list.selectOption(step);
  // Leave the pending automatic save to retry a button press. For a
  // manual retry, let the automatic save go first and then press Save.
  if(way==="automatic"||twice)await button.click();
  if(twice){
    const initial=await heard;
    losses.push({status:initial.status(),sent:request(initial.request()),stored:snapshot(store())});
    check(initial.status()===503&&await initial.headerValue("x-test-cut")==="1","first cut",request(initial.request()));
    heard=answer();
    if(way==="automatic"){
      await line(p,unconfirmed).first().waitFor();
      await button.click();
    }else await p.evaluate("release374()");
  }
  const res=await heard;
  losses.push({status:res.status(),sent:request(res.request()),stored:snapshot(first)});
  check(cut&&(direction==="failed"?res.status()===503:res.ok())&&await res.headerValue("x-test-cut")==="1","answer cut",request(res.request()));
  if(way==="Save"||direction==="again")await line(p,unconfirmed).first().waitFor();
  if(direction==="again")await b.list.selectOption("m");
  if(way==="Save")await button.click();
  else await p.evaluate("release374()");
  await until(p,async()=>reads.length+writes.length,n=>n>0,4000);
  await until(p,async()=>quiet(Date.now()-last,pending.size),Boolean,20000);
  const idleMs=Date.now()-last,inFlight=pending.size;
  const end=store(),words=await says(p),trace:Call[]=await p.evaluate("trace374");
  const index=trace.flatMap((c,i)=>c.method==="PUT"?[i]:[])[losses.length-1]??-1;
  const calls=trace.slice(index+1);
  const initialWriters=trace.slice(0,index).filter(c=>c.method==="GET"&&c.caller.split(" ").includes("write"))
    .map(c=>c.inSaveClick?"Save":"automatic");
  const visible=await shown(await box(p,size)),second=target===size?visible:await shown(await box(p,target));
  const seen={id,way,direction,before:snapshot(before),losses,afterLostSave:snapshot(first),afterOtherWindow:snapshot(other),
    atEnd:snapshot(end),visible,second,words,writes:[...writes],reads:[...reads],idleMs,inFlight,trace,
    retryEvidence:"theme GET from write during Save click = page Save, outside click = automatic",
    initialWriters,retrySeen:index>=0&&!!reads.length&&retry(calls,way),asked:[...w.asked],committed:[...committed]};
  console.log(id,j(seen));
  await (await box(p,size)).list.scrollIntoViewIfNeeded();
  await picture(p,id.split(" ")[0]!);
  const large={step,px:null},original=pair(before,size),saved=pair(first,size),remote=pair(other,target);
  const expected=direction==="again"?{step:"m",px:null}:direction==="failed"?large:pair(other,size);
  const kept=(d:Obj)=>same(pair(d,size),expected)&&(target===size||same(pair(d,target),remote));
  const expectedTarget=target===size?expected:remote;
  const repeated=(sent:typeof writes)=>sent.some(x=>x.path.split("?")[0]===API+url||
    Object.keys(x.sizes).some(k=>k.endsWith("."+size.scope+"."+size.key)));
  // Positive controls and single-fault counterparts also run on a red build.
  const good={...other,[size.scope]:{...other[size.scope],[size.key]:expected.step,[size.key+"_px"]:expected.px}};
  for(const s of new Set([size,target])){
    const value=pair(good,s),d=s===size?visible:second;
    const wrong=(key:string,v:unknown)=>({...good,[s.scope]:{...good[s.scope],[key]:v}});
    check(kept(good)&&!kept(wrong(s.key,pair(before,s).step===value.step?null:pair(before,s).step))&&
      !kept(wrong(s.key+"_px",s.px)),"reader missed a stale step or number",seen);
    const label=d.options.find(o=>o.value===(value.px===null?value.step:"exact"))?.label;
    const right={...d,picked:[label??""],number:value.px===null?[]:[String(value.px)]};
    check(displays(right,value)&&!displays({...right,picked:["Inherit from base"]},value)&&
      !displays({...right,number:[String(s.px)]},value),"reader missed a stale visible size",seen);
  }
  const read={method:"GET",inSaveClick:way==="Save",caller:"saveFetch write"};
  check(retry([read],way)&&!retry([],way)&&!retry([{...read,inSaveClick:!read.inSaveClick}],way)&&
    !retry([{...read,caller:"request openRequest"}],way),"reader accepted no retry, wrong writer or background read",seen);
  check(quiet(2000,0)&&!quiet(1999,0)&&!quiet(2000,1)&&!repeated([])&&repeated([request(res.request())]),
    "reader missed activity or a duplicate PUT",seen);
  check(refused([conflict])&&!refused([unconfirmed])&&!refused([conflict,conflict]),"reader missed a wrong refusal",seen);
  check(direction==="failed"?same(saved,original):direction==="number"?saved.px===mine:same(saved,large),
    "first save scenario not reached",seen);
  if(concurrent)check(!same(remote,pair(before,target))&&!same(remote,pair(first,target))&&
    (direction==="number"?same(remote,{step:otherStep,px:null}):remote.px===otherPx),"other window did not set a fresh value",seen);
  check(same(initialWriters,[...(twice?["Save"]:[]),way==="Save"?"automatic":"Save"])&&seen.retrySeen,
    "no retry seen for "+way,seen);
  check(quiet(idleMs,inFlight),"did not reach two quiet seconds",seen);
  check(kept(end),"retry overwrote or failed to store "+target.label,seen);
  if(direction==="alone")check(!repeated(seen.writes),"resent a stored value",seen);
  if(words.includes(conflict))check(refused(words)&&concurrent&&target===size&&!seen.committed.length,
    "unexpected conflict or wrote during conflict",seen);
  else {
    check(displays(visible,expected)&&displays(second,expectedTarget),"retry did not show the stored values",seen);
    if(concurrent||direction==="alone")check(!words.includes(unconfirmed)&&!words.includes("Not saved. Try again.")&&!seen.asked.length,
      "asked to try again after storing both changes",seen);
  }
  await reload(w);
  for(const s of new Set([size,target])){
    const control=await box(p,s),value=pair(good,s),again=await shown(control);
    check(displays(again,value),"not shown after reload",{again,seen});
    await control.list.evaluate((e:any)=>e.value="");
    check(!displays(await shown(control),value),"reader missed planted Inherit",seen);
  }
  await w.kit.send("PUT",url,{theme_json:before});
  check(!kept(store()),"reader missed restored original sizes",seen);
}

const cases:[Size,Direction,boolean?][]=[
  [height,"step"],[height,"number"],[corners,"step"],[corners,"number"],[card,"step"],[card,"number"],
  [height,"different"],[height,"alone"],[height,"step",true],[height,"alone",true],[height,"failed"],[height,"again"],
];
for(const width of widths)describe(width+"px",()=>{
  for(const [i,[size,direction,twice=false]] of cases.entries())for(const way of ["Save","automatic"] as const){
    const id="T374-"+(2*i+(way==="Save"?1:2))+" "+width;
    it(id,()=>themes(width,w=>lost(w,id,size,direction,way,twice),mixed,false,true),60000);
  }
});
