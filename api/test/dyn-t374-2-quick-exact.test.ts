import {describe,it} from "vitest";
import type {Page,Request} from "playwright";
import {API,type World,type Obj} from "./helpers/dyn-t121-world";
import {j,reload,until} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {box,check,mixed,sizes,themes,widths} from "./helpers/dyn-t364-c";

const [height]=sizes;
const pair=(d:Obj)=>({step:d.button_defaults?.min_height??null,px:d.button_defaults?.min_height_px??null});
type Pair=ReturnType<typeof pair>;
const medium=(v:Pair)=>v.step==="m"&&v.px===null;
const kept=(rest:Pair,reopened:Pair,later:Pair[])=>medium(rest)&&medium(reopened)&&later.every(v=>v.step!=="l");

// T374-25's Save trace, without a timer gate. Time the actual DOM events
// in the same clock, excluding Playwright's wait before the first pick.
async function observe(p:Page,path:string){
  await p.evaluate(`(()=>{
    window.trace374=[];
    document.addEventListener("input",e=>{
      if(e.target.matches("select")&&e.target.value==="l")window.large374=performance.now();
    },true);
    const real=window.fetch;
    let inSaveClick=false;
    document.addEventListener("click",e=>{
      if(e.target.closest("button")?.innerText.trim()!=="Save")return;
      window.ms374=performance.now()-window.large374;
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

async function press(p:Page,hand:boolean){
  const b=await box(p,height),save=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  check(b.exact&&await b.inputs.inputValue()==="63","Exact 63 before Large",await b.describe());
  await b.list.scrollIntoViewIfNeeded();
  if(hand){
    await b.list.selectOption("l");
    await b.list.selectOption(b.exact.value);
    await b.inputs.click();
    await b.inputs.selectText();
    await b.inputs.pressSequentially("72");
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

async function race(w:World,id:string,hand:boolean){
  const p=w.page,url="/funnels/"+w.a.public_id+"/theme",path=API+url;
  const read=()=>pair(w.theme(w.a)),before=read();
  check(before.step==="s"&&before.px===63,"starting height",before);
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
  await observe(p,path);
  const start=w.writes.length;
  const writes=()=>w.writes.slice(start).map(r=>({method:r.method,path:r.path,status:r.status,...pair(r.body?.theme_json??{})}));
  // The T121 world queues the answer only after the actual handler ran.
  w.hold.write=target=>target.split("?")[0]===path&&!w.held.length;
  try{
    await press(p,hand);
    await until(p,async()=>w.held.length,Boolean);
    const held=w.held[0],first=read();
    const timing:{ms:number;trace:{method:string;caller:string;inSaveClick:boolean}[]}=
      await p.evaluate("({ms:window.ms374,trace:trace374})");
    check(held&&first.px===72&&writes().some(r=>r.path===held.path&&r.status===200&&r.px===72),
      "theme answer held after storing 72",{id,before,first,...timing,writes:writes()});
    const theme=w.theme(w.a),group={...theme.button_defaults,min_height:"m"};
    delete group.min_height_px;
    await w.kit.send("PUT",url,{theme_json:{...theme,button_defaults:group}});
    const other=read(),boundary=w.writes.length-start;
    check(medium(other),"other window stored Medium without a number",{id,other});
    const answer=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="PUT");
    held.go();
    await (await answer).finished();
    await settle();
    const rest=read();
    await (await box(p,height)).list.scrollIntoViewIfNeeded();
    await picture(p,id.replaceAll(" ","-"));
    await reload(w);
    const b=await box(p,height);
    await settle();
    const reopened=read(),visible=await b.describe(),all=writes(),later=all.slice(boundary);
    const seen={id,...timing,before,first,other,rest,reopened,visible,
      writes:[...all.slice(0,boundary),{method:"PUT",window:"other",...other},...later]};
    console.log(id,j(seen));
    const large={step:"l",px:null};
    check(kept(other,other,[])&&!kept(large,large,[large])&&!kept(other,other,[large])&&
      !kept(large,other,[])&&!kept(other,large,[]),"missed planted Large over Medium",seen);
    const writer=timing.trace.find(c=>c.method==="GET"&&c.caller.split(" ").includes("write"));
    check(timing.ms>=0&&timing.ms<350&&writer?.inSaveClick,"page Save before automatic save",seen);
    check(kept(rest,reopened,later),"Medium must survive release and reload without a later Large write",seen);
    check(await b.list.inputValue()==="m"&&!visible.number.length,"Medium shown without a number on reload",seen);
  }finally{w.held[0]?.go();}
}

for(const width of widths)describe(width+"px",()=>{
  for(const way of ["hand","quick"]){
    const id="T374-31 "+width+" "+way;
    it(id,()=>themes(width,w=>race(w,id,way==="hand"),mixed,false,true),60000);
  }
});
