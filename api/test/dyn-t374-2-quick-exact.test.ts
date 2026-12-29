import {describe,it} from "vitest";
import type {Page,Request} from "playwright";
import {API,type World,type Obj} from "./helpers/dyn-t121-world";
import {j,reload,until} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {box,check,mixed,sizes,themes,widths,type Size} from "./helpers/dyn-t364-c";

const [height,corners,card]=sizes;
type Way="quick"|"hand"|"corners"|"card"|"back"|"alone";
const pair=(d:Obj,s:Size)=>({step:d[s.scope]?.[s.key]??null,px:d[s.scope]?.[s.key+"_px"]??null});
type Pair=ReturnType<typeof pair>;

// T374-25's Save trace, without a timer gate. Time the actual DOM events
// in the same clock, excluding Playwright's wait before the first pick.
async function observe(p:Page,path:string,large:string,back:boolean){
  await p.evaluate(`(()=>{
    window.trace374=[];
    document.addEventListener("input",e=>{
      if(${back}?e.target.matches("input")&&e.target.value==="7":
        e.target.matches("select")&&e.target.value===${j(large)})window.start374=performance.now();
    },true);
    const real=window.fetch;
    let inSaveClick=false;
    document.addEventListener("click",e=>{
      if(e.target.closest("button")?.innerText.trim()!=="Save")return;
      window.ms374=performance.now()-window.start374;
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

async function press(p:Page,size:Size,way:Way,px:number){
  const b=await box(p,size),save=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  check(b.exact&&await b.inputs.inputValue()===String(size.px),"Exact "+size.px+" before editing",await b.describe());
  await b.list.scrollIntoViewIfNeeded();
  if(way!=="quick"){
    if(way!=="back"){
      await b.list.selectOption(size.steps[2]);
      await b.list.selectOption(b.exact.value);
    }
    await b.inputs.click();
    await b.inputs.selectText();
    await b.inputs.pressSequentially(String(px));
    if(way==="back"){
      check(await b.inputs.inputValue()==="72","typed Exact 72 before Large",await b.describe());
      await b.list.selectOption("l");
    }
    await save.click();
    return;
  }
  // One browser turn, including blur. Resolve the visible controls anew
  // after each choice as the Exact box is removed and drawn again.
  await save.evaluate((button:any,exact)=>{
    const doc=button.ownerDocument;
    for(const value of ["l",exact,"72"]){
      const label=[...doc.querySelectorAll("[data-t121-fold=buttons] :is(.form-label,label)")]
        .find(e=>e.checkVisibility()&&e.innerText.trim()==="Button height");
      const field=[...label.parentElement.querySelectorAll(value==="72"?"input":"select")].find(e=>e.checkVisibility());
      field.focus();
      field.value=value;
      field.dispatchEvent(new doc.defaultView.Event("input",{bubbles:true}));
      field.dispatchEvent(new doc.defaultView.Event("change",{bubbles:true}));
    }
    button.focus();
    button.click();
  },b.exact.value);
}

async function race(w:World,id:string,way:Way){
  const p=w.page,url="/funnels/"+w.a.public_id+"/theme",path=API+url;
  const size=way==="corners"?corners:way==="card"?card:height;
  const [,mid,big]=size.steps,back=way==="back",alone=way==="alone";
  // T374's in-range corner value. The server refuses 72 for either radius.
  const px=size===height?72:19;
  const read=()=>pair(w.theme(w.a),size),before=read();
  check(before.step===pair(mixed,size).step&&before.px===size.px,"starting "+size.label,before);
  const wanted=back?71:alone?72:null;
  const matches=(v:Pair)=>v.px===wanted&&(wanted!==null||v.step===mid);
  const kept=(rest:Pair,reopened:Pair,later:Pair[])=>matches(rest)&&matches(reopened)&&
    later.every(v=>v.step!==big&&(!back||v.px!==72));
  const pending=new Set<Request>();
  let last=Date.now();
  p.on("request",r=>{pending.add(r);last=Date.now();});
  function finished(r:Request){if(pending.delete(r))last=Date.now();}
  p.on("requestfinished",finished);p.on("requestfailed",finished);
  const settle=async()=>{
    last=Date.now();
    const done=await until(p,async()=>!pending.size&&Date.now()-last>=2000,Boolean,15000);
    check(done,"two quiet seconds",{id,pending:[...pending].map(r=>r.url()),writes:w.writes});
  };
  await observe(p,path,big,back);
  const start=w.writes.length;
  const writes=()=>w.writes.slice(start).map(r=>({method:r.method,path:r.path,status:r.status,...pair(r.body?.theme_json??{},size)}));
  // The T121 world queues the answer only after the actual handler ran.
  if(!alone)w.hold.write=target=>target.split("?")[0]===path&&!w.held.length;
  try{
    await press(p,size,way,px);
    const isThemePut=(r:{path:string;method:string})=>r.path.split("?")[0]===path&&r.method==="PUT";
    await until(p,async()=>alone?writes().find(isThemePut)?.status:w.held.length,Boolean);
    const held=w.held[0],first=read(),initial=writes(),index=initial.findIndex(isThemePut),sent=initial[index];
    const timing:{ms:number;trace:{method:string;caller:string;inSaveClick:boolean}[]}=
      await p.evaluate("({ms:window.ms374,trace:trace374})");
    const saved=(v:Pair)=>back?v.step===big&&v.px===null:v.px===px;
    check(sent?.status===200&&saved(sent)&&saved(first),"Save stored "+(back?"Large without a number":px),
      {id,before,first,...timing,writes:writes()});
    let other:Pair|undefined,boundary=index+1;
    if(!alone){
      check(held&&held.path===sent.path,"theme answer held",{id,first,...timing,writes:writes()});
      const theme=w.theme(w.a),group={...theme[size.scope]};
      if(back)group.min_height_px=71;
      else{
        group[size.key]=mid;
        delete group[size.key+"_px"];
      }
      await w.kit.send("PUT",url,{theme_json:{...theme,[size.scope]:group}});
      other=read();
      boundary=w.writes.length-start;
      check(matches(other),"other window stored "+(back?"71":"Medium without a number"),{id,other});
      const answer=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="PUT");
      held.go();
      await (await answer).finished();
    }
    await settle();
    const rest=read();
    const atRest=await box(p,size);
    await atRest.list.scrollIntoViewIfNeeded();
    const shown=await atRest.describe();
    await picture(p,id.replaceAll(" ","-"));
    await reload(w);
    const b=await box(p,size);
    await settle();
    const reopened=read(),visible=await b.describe(),all=writes(),later=all.slice(boundary);
    const seen={id,...timing,before,first,other,rest,shown,reopened,visible,
      writes:other?[...all.slice(0,boundary),{method:"PUT",window:"other",...other},...later]:all};
    console.log(id,j(seen));
    const large={step:big,px:null},good=other??first;
    check(kept(good,good,[])&&!kept(large,large,[large])&&!kept(good,good,[large])&&
      !kept(large,good,[])&&!kept(good,large,[]),"missed planted Large",seen);
    if(back)check(!kept(good,good,[{step:null,px:72}]),"missed planted 72 over 71",seen);
    if(alone)check(!kept(good,good,[{step:big,px:72}]),"missed planted Large alongside 72",seen);
    const writer=timing.trace.find(c=>c.method==="GET"&&c.caller.split(" ").includes("write"));
    check(timing.ms>=0&&timing.ms<350&&writer?.inSaveClick,"page Save before automatic save",seen);
    const exact=(d:typeof visible)=>d.picked.length===1&&d.picked[0]===d.options.find(o=>o.value==="exact")?.label&&
      d.number.length===1&&d.number[0]===String(wanted);
    if(wanted!==null)check(!exact({...visible,number:["63"]}),"missed planted old number",seen);
    check(kept(rest,reopened,later),(wanted??"Medium")+" must survive through reload without a later Large"+(back?" or 72":"")+" write",seen);
    if(wanted===null)check(await b.list.inputValue()===mid&&!visible.number.length,"Medium shown without a number on reload",seen);
    else check(exact(visible)&&(!alone||exact(shown)),"Exact "+wanted+" shown"+(alone?" before and":"")+" after reload",seen);
  }finally{w.held[0]?.go();}
}

for(const width of widths)describe(width+"px",()=>{
  for(const way of ["hand","quick","corners","card","back","alone"] as const){
    const id="T374-31 "+width+" "+way;
    it(id,()=>themes(width,w=>race(w,id,way),mixed,false,true),60000);
  }
});
