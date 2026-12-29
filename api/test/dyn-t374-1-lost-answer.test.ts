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

type Review="overlap"|"focus"|"retype"|"preset"|"confirmed"|"failed";
const large={step:"l",px:null};
const asksAgain=(words:string[])=>words.some(x=>/try again|retry|save again|not confirmed|try saving|try once more/i.test(x));
const saveWords=(words:string[])=>words.filter(x=>asksAgain([x])||/sav(ed|ing)|another window/i.test(x));

// Give Save a frame write ahead of its theme step.
async function changeFrame(p:Page){
  await p.getByText("Templates",{exact:true}).filter({visible:true}).first().click();
  const frame=p.locator("select:visible").filter({hasText:"Thin bar"}).first();
  await frame.waitFor();
  const next=await frame.evaluate((el:any)=>[...el.options].find(o=>!o.disabled&&!o.selected&&o.value)?.value);
  check(next,"another frame choice",await frame.innerText());
  await frame.selectOption(next);
  await p.getByText("Themes",{exact:true}).filter({visible:true}).first().click();
}

async function review(w:World,id:string,kind:Review,way:Way){
  const p=w.page,url="/funnels/"+w.a.public_id+"/theme",path=API+url;
  const store=()=>w.theme(w.a),read=()=>pair(store(),height);
  const preset=kind==="preset",overlap=kind==="overlap",focus=kind==="focus"||kind==="retype";
  const failed=kind==="failed",manualFirst=way==="automatic"||overlap;
  if(preset){
    const navy=(await w.kit.send("GET","/themes")).items.find((t:Obj)=>t.name==="Navy");
    check(navy?.id,"Navy preset",navy);
    await w.kit.send("PUT",url,{theme_json:{theme_id:navy.id,button_defaults:{min_height_px:63}}});
    await reload(w);
    check(store().theme_id===navy.id,"theme by reference",store());
  }
  if(overlap)await changeFrame(p);
  const original=store(),before=read(),b=await box(p,height);
  check(before.px===63&&displays(await shown(b),before),"starting override",{before,control:await b.describe()});
  const button=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  const proceed=p.getByRole("button",{name:"Continue",exact:true}).filter({visible:true});
  const writes:ReturnType<typeof request>[]=[],pending=new Set<Request>();
  let last=Date.now(),cut=false,held=false,first:Pair|undefined,other:Pair|undefined;
  let status=0,after70:Pair|undefined,committed=0;
  let waiting:Obj|undefined;
  const trace=():Promise<Call[]>=>p.evaluate("trace374");
  const words=async()=>saveWords(await says(p));
  const state=async()=>({id,before,after70,afterLostSave:first,afterOtherWindow:other,atEnd:read(),
    writes,words:await words(),trace:await trace(),asked:w.asked,held,status,committed,waiting,
    ...(preset?{reference:original.theme_id,atEndReference:store().theme_id??null}:{})});
  await observe(p,path,manualFirst);
  p.on("request",r=>{
    pending.add(r);last=Date.now();
    if(["PUT","PATCH"].includes(r.method()))writes.push(request(r));
  });
  function finished(r:Request){if(pending.delete(r))last=Date.now();}
  p.on("requestfinished",finished);p.on("requestfailed",finished);
  const settle=async()=>{
    last=Date.now();
    const done=await until(p,async()=>quiet(Date.now()-last,pending.size),Boolean,15000);
    check(done,"two quiet seconds",await state());
  };
  let release!:()=>void;
  const gate=new Promise<void>(done=>release=done);
  if(overlap){
    await settle();
    await p.route(u=>u.pathname===API+"/funnels/"+w.a.public_id+"/frame",async route=>{
      if(!held&&["PUT","PATCH"].includes(route.request().method())){
        held=true;
        await gate;
      }
      await route.fallback();
    });
  }
  await p.route(u=>u.pathname===path,async route=>{
    const r=route.request(),method=r.method();
    if(focus&&cut&&method==="GET"&&!held){
      held=true;
      await gate;
    }
    if(method!=="PUT"||cut||overlap&&!after70)return route.fallback();
    const res=failed?Response.json({error:"unavailable"},{status:503}):
      await w.kit.ask(request(r).path,{method,headers:r.headers(),body:r.postData()});
    const bytes=Buffer.from(await res.arrayBuffer());
    first=read();
    if(overlap||focus||preset){
      // The second window still has the preset and its own override.
      // Using the first writer's inline copy here would lose that reference.
      const theme=preset?original:store(),group={...theme.button_defaults};
      if(preset)group.min_height_px=71;
      else {group.min_height="l";delete group.min_height_px;}
      await w.kit.send("PUT",url,{theme_json:{...theme,button_defaults:group}});
    }
    other=read();
    await route.fulfill({status:res.status,headers:{...Object.fromEntries(res.headers),"x-test-cut":"1",
      "content-length":String(bytes.length)},body:bytes.subarray(0,1)});
  });
  p.on("response",r=>{
    if(cut&&r.ok()&&["PUT","PATCH"].includes(r.request().method()))committed++;
    if(new URL(r.url()).pathname===path&&r.headers()["x-test-cut"]){cut=true;status=r.status();}
  });
  const waitFor=async(what:string,done:()=>boolean)=>{
    await until(p,async()=>{
      if(preset&&await proceed.count())await proceed.click();
      return done();
    },Boolean,6000);
    if(!done()){
      await picture(p,id.replaceAll(" ","-"));
      check(false,what,{...await state(),all:w.all.slice(-20)});
    }
  };
  try{
    if(preset||kind==="confirmed"||failed)await b.list.selectOption("l");
    else {await b.inputs.fill("70");await b.inputs.press("Tab");}
    if(manualFirst)await button.click();
    if(overlap){
      await waitFor("frame write held before theme",()=>held);
      after70=read();
      check(same(after70,before)&&await b.inputs.inputValue()==="70"&&
        !(await trace()).some(c=>c.method==="PUT"),"70 pending over stored 63",await state());
      // Observe the second edit's actual debounce, including the release of
      // observe()'s timer gate. The frame must still be the only write.
      await p.evaluate(`(() => {
        const timer=window.setTimeout;
        window.setTimeout=function(fn,ms,...args){
          if(ms!==350||window.event?.target?.value!=="72")return timer(fn,ms,...args);
          return timer(function(...a){fn.apply(this,a);window.flushed72=true;},ms,...args);
        };
      })()`);
      await b.inputs.fill("72");await b.inputs.press("Tab");
      await p.evaluate("release374()");
      await p.waitForFunction("window.flushed72 === true");
      last=Date.now();
      await waitFor("quiet except for held frame",()=>quiet(Date.now()-last,pending.size-1));
      const queued={stored:read(),visible:await shown(b),writes:writes.slice(),trace:await trace()};
      waiting=queued;
      check(same(queued.stored,before)&&displays(queued.visible,{step:null,px:72})&&
        queued.writes.length===1&&queued.writes[0]!.path.endsWith("/frame")&&!queued.trace.some(c=>c.method==="PUT"),
        "72 waiting behind frame with 63 still stored",await state());
      release();
    }
    await waitFor("cut reply",()=>cut);
    check(first&&other&&status===(failed?503:200)&&
      (failed?same(first,before):overlap?first.px===72:focus?first.px===70:same(first,large))&&
      (preset?other.px===71&&store().theme_id===original.theme_id:overlap||focus?same(other,large):same(other,first)),"lost save and other window",await state());
    await until(p,words,x=>asksAgain(x),2500);
    const afterCut=await words();
    if(overlap)await settle();
    // The original Save can read the theme after the frame is released.
    // Only traffic after this point belongs to the second press.
    const secondPress=overlap?(await trace()).length:0;
    if(focus)await b.inputs.click();
    if(way==="Save")await button.click();
    else await p.evaluate("release374()");
    if(focus){
      await waitFor("retry read while focused",()=>held);
      if(kind==="retype")await b.inputs.fill("74");
      check(await b.inputs.evaluate((e:any)=>e.ownerDocument.activeElement===e),"cursor in exact height",await state());
      release();
    }
    if(preset)await until(p,async()=>{
      if(await proceed.count()){await proceed.click();return true;}
      return (await trace()).filter(c=>c.method==="GET"&&c.caller.split(" ").includes("write")).length>=2;
    },Boolean,3000);
    await settle();
    const during=focus?await shown(b):undefined;
    if(focus){
      await p.keyboard.press("Tab");
      await settle();
      check(!await b.inputs.evaluateAll((es:any[])=>es.some(e=>e.ownerDocument.activeElement===e)),"left the box",await state());
    }
    const visible=await shown(await box(p,height)),end=read(),lines=await words();
    const seen={...await state(),afterCut,during,visible};
    console.log(id,j(seen));
    await b.list.scrollIntoViewIfNeeded();
    await picture(p,id.replaceAll(" ","-"));
    const calls=seen.trace,puts=calls.flatMap((c,i)=>c.method==="PUT"?[i]:[]);
    const index=puts[0]??-1;
    const expected=kind==="retype"?{step:null,px:74}:preset?other:large;
    const kept=(value:Pair)=>kind==="retype"?value.px===74:same(value,expected);
    const right=(d:typeof visible)=>displays(d,expected);
    const label=visible.options.find(o=>o.value===(expected.px===null?expected.step:"exact"))?.label;
    const good={...visible,picked:[label??""],number:expected.px===null?[]:[String(expected.px)]};
    check(kept(expected)&&!kept(before)&&right(good)&&!right({...good,number:["63"]})&&
      !right({...good,picked:["Inherit from base"]}),"missed stale height",seen);
    check(!asksAgain([])&&asksAgain([unconfirmed])&&asksAgain(["Not saved. Try again."]),"missed retry line",seen);
    check(index>=0&&retry(calls.slice(0,index),manualFirst&&!overlap?"Save":"automatic"),
      "wrong first writer",seen);
    if(overlap){
      check(!kept({...large,px:72})&&!kept({step:null,px:72})&&!kept({step:null,px:70}),
        "missed planted 72 over Large",seen);
      await reload(w);
      const afterReload=read(),reopened=await shown(await box(p,height));
      check(kept(end)&&kept(afterReload),"retry overwrote the other window's step",{afterReload,reopened,seen});
      check(!writes.some(w=>w.sizes["theme_json.button_defaults.min_height_px"]===70),
        "older height 70 sent after 72",seen);
    }else check(kept(end),"stored height",seen);
    if(overlap&&lines.includes(conflict)){
      check(refused(lines)&&!seen.committed,"conflict must refuse once without storing",seen);
    }else{
      const retryCalls=calls.slice(overlap?secondPress:index+1);
      if(!overlap||retryCalls.some(c=>c.method==="PUT"))check(retry(retryCalls,way),"retry did not read first",seen);
      if(!preset)check(right(visible),"visible height",seen);
      if(overlap)check(!asksAgain(lines),"unexpected refusal",seen);
    }
    if(failed||kind==="confirmed"){
      check(afterCut.includes(unconfirmed),"missing unconfirmed line after lost answer",seen);
      check(!asksAgain(lines)&&!w.asked.length,"still asks for a retry",seen);
      check(puts.length===(failed?2:1),"unexpected write count",seen);
      await p.evaluate(`(() => { const line=document.createElement("div");line.id="plant374";
        line.textContent="Not saved. Try again.";document.body.prepend(line); })()`);
      check(asksAgain(await words()),"missed planted retry line",seen);
      await p.locator("#plant374").evaluate((e:any)=>e.remove());
    }
    if(!overlap)await reload(w);
    const again=await box(p,height);
    check(right(await shown(again)),"height after reload",{seen,again:await again.describe()});
    await again.list.evaluate((e:any)=>e.value="");
    check(!right(await shown(again)),"missed planted Inherit",seen);
  }finally{release();}
}

async function failedOverlap(w:World,id:string,size:Size,back:boolean){
  const p=w.page,base=API+"/funnels/"+w.a.public_id,path=base+"/theme";
  const read=()=>pair(w.theme(w.a),size),before=read();
  const [small,medium,big]=size.steps;
  const first={step:big,px:null},wanted=back?before:{step:medium,px:null};
  await changeFrame(p);
  const b=await box(p,size);
  check(before.step===small&&before.px===63&&displays(await shown(b),before),"starting override",{before,control:await b.describe()});
  const save=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  const trace=():Promise<Call[]>=>p.evaluate("trace374");
  const order:Obj[]=[],pending=new Set<Request>();
  let storedWrites=0;
  const mark=(event:string,details:Obj={})=>order.push({event,stored:read(),...details});
  let release!:()=>void,held=false,released=false,failed=false,retrying=false,last=Date.now();
  const gate=new Promise<void>(done=>release=done);
  await observe(p,path,true);
  p.on("request",r=>{pending.add(r);last=Date.now();});
  function finished(r:Request){if(pending.delete(r))last=Date.now();}
  p.on("requestfinished",finished);p.on("requestfailed",finished);
  p.on("response",r=>{
    if(new URL(r.url()).pathname!==path)return;
    if(r.ok()&&["PUT","PATCH"].includes(r.request().method()))storedWrites++;
    mark(r.request().method()+" "+r.status(),request(r.request()));
  });
  const settle=async()=>{
    last=Date.now();
    const done=await until(p,async()=>quiet(Date.now()-last,pending.size-Number(held&&!released)),Boolean,15000);
    check(done,"quiet except for held frame",{id,order,trace:await trace()});
  };
  await settle();
  await p.route(u=>u.pathname===base+"/frame",async route=>{
    if(!held&&["PUT","PATCH"].includes(route.request().method())){
      held=true;
      await gate;
    }
    await route.fallback();
  });
  await p.route(u=>u.pathname===path,async route=>{
    const r=route.request();
    if(retrying||failed||!["PUT","PATCH"].includes(r.method()))return route.fallback();
    const sent=request(r),key="theme_json."+size.scope+"."+size.key;
    if(back?sent.sizes[key+"_px"]!==63:sent.sizes[key]!==medium)return route.fallback();
    failed=true;
    mark(released?"newer write after release":"newer write while held",sent);
    await route.fulfill({status:500,json:{error:"unavailable"}});
  });
  try{
    mark("start");
    await b.list.selectOption(big);
    await save.click();
    await until(p,async()=>held,Boolean);
    mark("frame held",{visible:await shown(b)});
    check(held&&same(read(),before)&&displays(await shown(b),first)&&
      !(await trace()).some(c=>c.method==="PUT"||c.caller.split(" ").includes("write")),
      "Large pending before theme read",{id,order,trace:await trace()});
    if(back){
      await b.list.selectOption("exact");
      await b.inputs.fill("63");
      await b.inputs.press("Tab");
    }else await b.list.selectOption(medium);
    mark("new pick",{visible:await shown(b)});
    check(displays(await shown(b),wanted),"new choice while held",{id,order});
    await p.evaluate("release374()");
    await settle();
    mark("release frame",{failed,visible:await shown(b)});
    released=true;
    release();
    await settle();
    const failedBeforeRetry=failed&&order.some(e=>e.event==="PUT 500"&&same(e.stored,before));
    mark("first Save ended",{visible:await shown(b),words:saveWords(await says(p)),storedWrites});
    retrying=true;
    await save.click();
    await settle();
    const end=read(),visible=await shown(await box(p,size)),words=saveWords(await says(p));
    mark("second Save ended",{visible,words,storedWrites});
    const calls=await trace();
    await b.list.scrollIntoViewIfNeeded();
    await picture(p,id.replaceAll(" ","-"));
    await reload(w);
    const reopened=await shown(await box(p,size)),afterReload=read();
    const afterWords=saveWords(await says(p));
    mark("reload",{visible:reopened,words:afterWords,storedWrites});
    const seen={id,order,calls,asked:w.asked};
    console.log(id,j(seen));
    const kept=(stored:Pair)=>same(stored,wanted);
    const right=(d:typeof visible)=>displays(d,wanted);
    const label=(step:string)=>visible.options.find(o=>o.value===step)?.label??"";
    const good={...visible,picked:[label(back?"exact":medium)],number:back?["63"]:[]};
    check(kept(wanted)&&!kept(first)&&!kept({step:medium,px:63})&&right(good)&&
      !right({...visible,picked:[label(big)],number:[]})&&!right({...visible,picked:[label(medium)],number:["63"]}),
      "missed planted Large or 63 beside Medium",seen);
    check(failedBeforeRetry,"newer write failed without storing before retry",seen);
    check(kept(end)&&kept(afterReload)&&right(visible)&&right(reopened),"last choice stored and shown through reload",seen);
    if(!back)check(storedWrites===1,"Medium stored once",seen);
    check(words.some(x=>/^Saved\.?$/.test(x))&&!asksAgain([...words,...afterWords])&&!w.asked.length,"ordinary Saved state",seen);
  }finally{release();}
}

const reviews:[number,Review,Way][]=[
  [25,"overlap","Save"],[26,"focus","automatic"],[26,"retype","automatic"],
  [27,"preset","Save"],[27,"preset","automatic"],[28,"confirmed","Save"],[28,"failed","Save"],
  [28,"confirmed","automatic"],[28,"failed","automatic"],
];
for(const width of widths)describe(width+"px",()=>{
  for(const [n,kind,way] of reviews){
    const id="T374-"+n+" "+width+" "+kind+" "+way;
    it(id,()=>themes(width,w=>review(w,id,kind,way),mixed,false,true),60000);
  }
  for(const [n,size] of [[29,height],[29,corners],[30,height]] as const){
    const id="T374-"+n+" "+width+(size===corners?" corners":" height");
    const seed=size===corners?{...mixed,button_defaults:{...mixed.button_defaults,radius_px:63}}:mixed;
    it(id,()=>themes(width,w=>failedOverlap(w,id,size,n===30),seed,false,true),60000);
  }
});
