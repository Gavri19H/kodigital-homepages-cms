import {describe} from "vitest";
import {isDeepStrictEqual as same} from "node:util";
import type {Request} from "playwright";
import type {World,Obj} from "./helpers/dyn-t121-world";
import {fold,j,quiet,reload,save} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {box,check,drawing,mixed,row,saved,sizeCase,sizes,themes,widths,type Size} from "./helpers/dyn-t364-c";

const [height,corners,card]=sizes;
function value(data:Obj,s:Size){
  const group=data[s.scope];
  return {step:group?.[s.key]??null,px:group?.[s.key+"_px"]??null};
}
function request(r:Request){
  const u=new URL(r.url()),sizes:Obj={};
  const walk=(o:Obj,path:string)=>{
    for(const [key,v] of Object.entries(o)){
      if(v&&typeof v==="object")walk(v,path+key+".");
      else if(/^(radius|min_height)$|_px$/.test(key))sizes[path+key]=v;
    }
  };
  if(r.postData()?.trim().startsWith("{"))walk(r.postDataJSON(),"");
  return {method:r.method(),path:u.pathname+u.search,sizes};
}
function kept(w:World,expected:Obj,s:Size){
  const actual=JSON.parse(w.raw(w.a));
  return {actual,ok:value(actual,s).px===s.px&&same(actual,expected)};
}
async function immediate(w:World,s:Size){
  const p=w.page,b=await box(p,s),step=s.steps[2];
  const save=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
  const path="/funnels/"+w.a.public_id+"/theme";
  const later:ReturnType<typeof request>[]=[];
  const n=w.writes.length;
  await b.list.evaluate((e:any)=>e.addEventListener("change",()=>{
    const win=e.ownerDocument.defaultView;
    win.pickedAt=win.performance.now();
    win.addEventListener("click",()=>win.delay=win.performance.now()-win.pickedAt,{once:true,capture:true});
  },{once:true}));
  const answered=p.waitForResponse(r=>r.request().method()==="PUT"&&new URL(r.url()).pathname.endsWith(path))
    .then(async r=>{
      p.on("request",r=>later.push(request(r)));
      const first=w.theme(w.a);
      check(r.ok()&&value(first,s).step===step&&value(first,s).px===null,"first save",{first,writes:w.writes.slice(n)});
      const other={version:1,...mixed,[s.scope]:{...mixed[s.scope],[s.key]:step,[s.key+"_px"]:s.px}};
      await w.kit.send("PUT",path,{theme_json:other});
      const expected=JSON.parse(w.raw(w.a));
      check(sizes.every(t=>same(value(expected,t),value(other,t))),"other window stored its sizes",expected);
      check(kept(w,expected,s).ok,"number present before waiting",expected);
      return {first,expected};
    });
  await b.list.selectOption(step);
  const [{first,expected}]=await Promise.all([answered,save.click()]);
  const ms=await p.evaluate<number>("window.delay");
  await p.waitForTimeout(2000);
  const after=kept(w,expected,s);
  await picture(p,"list-8-"+s.where);
  console.log("list 8",s.label,j({first,expected,...after,later}));
  const put=w.kit.database.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?");
  const raw=w.raw(w.a);
  put.run(j({...expected,[s.scope]:{...expected[s.scope],[s.key+"_px"]:s.px-1}}),w.a.public_id);
  check(!kept(w,expected,s).ok,"lost number went unnoticed",s.label);
  put.run(raw,w.a.public_id);
  return {name:s.label,ms,expected:value(expected,s),actual:value(after.actual,s),
    puts:later.filter(r=>r.method==="PUT"),ok:ms>=0&&ms<300&&after.ok};
}

async function read(w:World,s:Size){
  const b=await box(w.page,s),d=await b.describe(),phone=await drawing(w);
  await b.list.evaluateAll((es:any[])=>es[0]?.scrollIntoView({block:"center"}));
  const drawn=s===height?phone.height:s===corners?phone.corner:phone.card;
  return {name:s.label,picked:d.picked,number:d.number,exact:b.exact?.label,drawn};
}
function exact(d:Awaited<ReturnType<typeof read>>,s:Size){
  return !!d.exact&&same(d.picked,[d.exact])&&same(d.number,[String(s.px)])&&d.drawn===s.px;
}
async function reference(w:World){
  const get=async()=> (await w.kit.send("GET","/themes")).items.find((t:Obj)=>t.name==="Pebble");
  await w.kit.send("POST","/themes",{name:"Pebble",...mixed,
    roles:{brand_primary:"#1B3A5C",accent:"#E85D26",page_bg:"#F5F7FA",card:"#FFFFFF",text:"#1A1F36",success:"#0E7C3A",error:"#D32F2F"},
    typography:{headline_font:"Newsreader",body_font:"Inter",base_px:16},
    controls:{field_height:"medium",button_size:"m",corners:"rounded"}},{"X-Look-Version":"1"});
  const theme=await get();
  check(theme?.id&&sizes.every(s=>same(value(theme,s),value(mixed,s))),"preset stored steps and numbers",theme);
  const path="/funnels/"+w.a.public_id+"/theme",p=w.page;
  await w.kit.send("PUT",path,{theme_json:{}});
  await reload(w);
  await fold(p,"presets");
  const presets=p.locator("[data-t121-fold=presets]");
  const start=w.writes.length;
  await presets.locator("select:visible").selectOption({label:"Pebble"});
  await presets.getByRole("button",{name:"Apply",exact:true}).click();
  await quiet(w);
  if(w.writes.length===start)await save(w);
  await saved(w,start);
  const before=w.raw(w.a),n=w.writes.length,funnel=w.theme(w.a);
  const applied={writes:w.writes.slice(start),funnel};
  console.log("preset selection",j(applied));
  check(funnel.theme_id===theme.id,"Pebble applied",applied);
  if(sizes.some(s=>!same(value(funnel,s),{step:null,px:null})))
    return "NOT HERE: list 9 Apply copied sizes "+j(applied);
  await reload(w);
  const seen=[];
  for(const s of sizes){
    const d=await read(w,s);
    seen.push({...d,theme:value(theme,s),funnel:value(funnel,s),ok:exact(d,s)});
    if(s!==height)await picture(w.page,"list-9-"+s.where);
  }
  const writes=w.writes.slice(n),stored=await get();
  check(!writes.length&&before===w.raw(w.a)&&same(stored,theme)&&seen.every(x=>x.ok),
    "list 9",{seen,writes,stored,after:w.theme(w.a)});
  return "list 9 "+j(seen)+" no writes";
}
for(const width of widths)describe(width+"px",()=>{
  row(sizeCase,"list 8",width,async()=>{
    const seen:Awaited<ReturnType<typeof immediate>>[]=[];
    for(const s of [height,card])await themes(width,async w=>{
      seen.push(await immediate(w,s));
    },mixed,false,true);
    check(seen.every(x=>x.ok),"list 8",seen);
    return "list 8 "+j(seen);
  });
  row(sizeCase,"list 9",width,async()=>{
    let result="";
    await themes(width,async w=>{
      check(exact(await read(w,height),height),"inline control",await read(w,height));
      await (await box(w.page,height)).inputs.evaluate((e:any)=>e.value="52");
      check(!exact(await read(w,height),height),"wrong number went unnoticed",height.label);
      result=await reference(w);
    },mixed,false,true);
    return result;
  });
});
