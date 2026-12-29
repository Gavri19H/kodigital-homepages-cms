import {describe} from "vitest";
import type {World} from "./helpers/dyn-t121-world";
import {j,openThemes,quiet,reload,save,until} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {box,change,check,drawing,mixed,row,saved,settle,sizeCase,sizes,themes,widths,type Size} from "./helpers/dyn-t364-c";

const [height,corners]=sizes;
const px=(w:World,s:Size)=>w.theme(w.a)[s.scope]?.[s.key+"_px"];
const step=(w:World,s:Size)=>w.theme(w.a)[s.scope]?.[s.key];
const large={button_defaults:{min_height:"l",radius:"lg"},card_defaults:{radius:"lg"}};

async function read(w:World,s:Size){
  const b=await box(w.page,s),d=await b.describe(),phone=await drawing(w);
  return {name:s.label,picked:d.picked,number:d.number,exact:b.exact?.label,
    target:b.options.find(o=>o.value===s.steps[2])?.label,
    drawn:s===height?phone.height:s===corners?phone.corner:phone.card};
}
type Seen=Awaited<ReturnType<typeof read>>;
function exact(d:Seen,n:number){
  return !!d.exact&&d.picked.length===1&&d.picked[0]===d.exact&&d.number.length===1&&d.number[0]===String(n)&&d.drawn===n;
}
async function preset(w:World,s:Size,expected:number){
  const d=await read(w,s),stored=step(w,s),pixels=px(w,s);
  return {...d,stored,pixels,ok:!!d.target&&d.picked.length===1&&d.picked[0]===d.target&&!d.number.length&&
    stored===s.steps[2]&&pixels==null&&d.drawn===expected};
}
async function edit(w:World,s:Size,v:string|number){
  const n=w.writes.length;
  await change(w.page,s,v);
  await quiet(w);
  if(w.writes.length===n)await save(w);
  await saved(w,n);
}
async function useReference(w:World){
  const {items}=await w.kit.send("GET","/themes");
  const theme_id=items.find((x:{name:string})=>x.name==="Navy")?.id;
  check(theme_id,"Navy preset",items);
  await w.kit.send("PUT","/funnels/"+w.a.public_id+"/theme",{theme_json:{theme_id,...mixed}});
  check(w.theme(w.a).theme_id===theme_id&&sizes.every(s=>px(w,s)===s.px&&
    step(w,s)===(s===height?mixed.button_defaults.min_height:mixed[s.scope].radius)),
    "reference with own steps and numbers",w.theme(w.a));
}

for(const width of widths)describe(width+"px",()=>{
  row(sizeCase,"list 1",width,async()=>{
    const seen:unknown[]=[];
    let ok=true;
    for(const s of sizes)await themes(width,async w=>{
      const p=w.page,otherSize=s===height?corners:height;
      // Measure the wanted step in isolation, before either edit.
      const expected=(await read(w,s)).drawn;
      check(expected>0&&expected!==s.px&&(await preset(w,s,expected)).ok,"initial large step",expected);
      const raw=w.raw(w.a),put=w.kit.database.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?");
      const broken=JSON.parse(raw);
      broken[s.scope][s.key+"_px"]=s.px;
      put.run(j(broken),w.a.public_id);
      check(!(await preset(w,s,expected)).ok,"stored pixels went unnoticed",s.label);
      put.run(raw,w.a.public_id);
      await edit(w,s,s.steps[0]);
      await reload(w);
      check(step(w,s)===s.steps[0]&&px(w,s)==null&&await (await box(p,s)).list.inputValue()===s.steps[0],"step alone",w.theme(w.a));
      const other=await w.window();
      try{
        await openThemes(w,false,other);
        await edit({...w,page:other},otherSize,otherSize.px);
        await edit({...w,page:other},s,s.px);
      }finally{await other.close();}
      check(px(w,s)===s.px&&px(w,otherSize)===otherSize.px,"other window saved both numbers",w.theme(w.a));
      const before=w.raw(w.a),n=w.writes.length;
      await change(p,s,s.steps[2]);
      await quiet(w);
      const notice=()=>p.locator("body").innerText().then(t=>t.split("\n").filter(x=>/\breload\b/i.test(x)).join(" "));
      if(w.writes.length===n&&!await notice())await save(w);
      await quiet(w);
      const message=await notice(),statuses=w.writes.slice(n).filter(x=>x.path.includes("/theme")).map(x=>x.status);
      const live=await preset(w,s,expected);
      await picture(p,"list-1-"+s.where+"-"+s.key);
      await reload(w);
      const after=await preset(w,s,expected),kept=px(w,otherSize);
      const refused=message&&before===w.raw(w.a)&&!statuses.some(x=>x>=200&&x<300);
      const accepted=statuses.some(x=>x>=200&&x<300)&&live.ok&&after.ok&&kept===otherSize.px;
      seen.push({expected,live,after,kept,statuses,message});
      if(!refused&&!accepted)ok=false;
    },large,false,true);
    check(ok,"list 1",seen);
    return "list 1 "+j(seen);
  });

  row(sizeCase,"list 2",width,async()=>{
    const seen:Seen[]=[];
    await themes(width,async w=>{
      const p=w.page;
      check(exact(await read(w,height),height.px),"inline control",await read(w,height));
      await (await box(p,height)).inputs.evaluate((e:any)=>e.value="52");
      check(!exact(await read(w,height),height.px),"wrong exact value went unnoticed",height.label);
      await useReference(w);
      const before=w.raw(w.a),n=w.writes.length;
      await reload(w);
      for(const s of sizes){
        seen.push(await read(w,s));
        if(s!==height)await picture(p,"list-2-"+s.where);
      }
      const writes=w.writes.slice(n);
      check(!writes.length&&before===w.raw(w.a)&&sizes.every((s,i)=>exact(seen[i]!,s.px)),
        "list 2",{seen,writes,stored:w.theme(w.a)});
    },mixed,false,true);
    return "list 2 "+j(seen)+" no writes";
  });

  row(sizeCase,"list 3",width,async()=>{
    const seen:unknown[]=[];
    await themes(width,async w=>{
      const p=w.page;
      w.hold.write=path=>path.endsWith("/theme");
      await change(p,corners,"lg");
      await quiet(w);
      if(!w.held.length)await p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first().click();
      const held=await until(p,async()=>w.held.length,n=>n>0,20000);
      w.hold.write=undefined;
      check(held&&step(w,corners)==="lg","earlier save held",w.writes);
      const b=await box(p,height);
      check(b.exact,"height offers Exact…",await b.describe());
      await b.list.selectOption({label:b.exact.label});
      await settle(p);
      const input=p.locator(".form-label:visible,label:visible").filter({hasText:/^Button height$/}).locator("..").locator("input:visible");
      const focus=()=>input.evaluateAll((es:any[])=>es.map(e=>({value:e.value,focused:e.ownerDocument.activeElement===e})));
      const ready=(a:Awaited<ReturnType<typeof focus>>)=>a.length===1&&a[0]!.focused&&a[0]!.value==="";
      await input.focus();
      check(ready(await focus()),"empty exact box has focus",await focus());
      const field=await input.elementHandle();
      check(field,"focused height input",await focus());
      await field.evaluate((e:any)=>e.style.setProperty("display","none","important"));
      check(!ready(await focus()),"hidden box went unnoticed",await focus());
      await field.evaluate((e:any)=>e.style.removeProperty("display"));
      await input.focus();
      await picture(p,"list-3-before");
      check(ready(await focus()),"focused before reply",await focus());
      const reply=p.waitForResponse(r=>r.request().method()==="PUT"&&new URL(r.url()).pathname.endsWith("/theme"));
      w.held[0]!.go();
      await (await reply).finished();
      await quiet(w);
      await settle(p);
      const after=await focus();
      await picture(p,"list-3-after");
      check(ready(after),"list 3 after reply",{after,box:await b.describe(),active:await p.evaluate("document.activeElement.tagName")});
      const n=w.writes.length;
      await p.keyboard.type(String(height.px));
      await p.keyboard.press("Tab");
      await quiet(w);
      if(w.writes.length===n)await save(w);
      await saved(w,n);
      const live=await read(w,height);
      await reload(w);
      const stored=px(w,height),again=await read(w,height);
      seen.push({after,live,stored,again});
      check(stored===height.px&&exact(live,height.px)&&exact(again,height.px),"list 3",seen);
    },{},false,true);
    return "list 3 "+j(seen);
  });
});
