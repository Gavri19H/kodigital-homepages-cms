import { describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { phone } from "./helpers/dyn-t226-page";
import { check, dot, settle } from "./helpers/dyn-t247-pieces";
import type { Obj } from "./helpers/t41-stage";
import type { Row, View } from "./helpers/dyn-t309-table";
import { findRow, positions, saveRow } from "./helpers/dyn-t331-pieces";
import { alone, beside, content, pictureOf, rename, same, sections, show } from "./helpers/dyn-t352-pieces";

async function toggle(r:Row,sub:boolean,on:boolean) {
  await content(r);
  const button=show(r,sub);
  const checked=()=>button.evaluate((e:any)=>e.matches("input")?e.checked:e.getAttribute("aria-checked")==="true");
  check(await checked()!==on,"Show before switching",{sub,on});
  await button.click();
  await r.p.waitForFunction(({sub,on})=>{
    const d=(globalThis as any).document;
    const e=[...d.querySelectorAll("[data-bound-toggle=section_"+(sub?"subheadline":"headline")+"]")].find(e=>e.checkVisibility());
    return e && (e.matches("input")?e.checked:e.getAttribute("aria-checked")==="true")===on;
  },{sub,on});
  await settle(r.p);
}

// T331 skips the heading. Here it is itself the first box to compare.
function places(view:View,lines:string) {
  return view.inside.length===lines.length+1 && positions({...view,inside:[view.above,...view.inside],slots:[]},lines);
}
async function drawn(r:Row, lines:string, saved=true) {
  const width=r.size;
  const canvas=await r.canvas(width);
  check(places(canvas,lines),"canvas "+width+" "+lines,canvas);
  if(saved) {
    const visitor=await r.visit(width);
    check(places(visitor,lines),"visitor "+width+" "+lines,visitor);
    return visitor;
  }
  return canvas;
}
const outline=(r:Row,id:string)=>r.p.locator('[data-outline-qid="'+id+'"]:visible').first();
const part=(id:string)=>'[data-question-id="'+id+'"]:visible,[data-lg-dyn-id="'+id+'"]:visible';
async function erase(r:Row,id:string) {
  const row=outline(r,id);
  await row.locator("[data-outline-row]:visible").first().click();
  await settle(r.p);
  await row.hover();
  const menu=row.locator(".studio-outline-tools > details > summary:visible");
  if(await menu.count()) {
    await menu.click();
    await row.locator('[data-outline-act="delete"]:visible').click();
  } else await r.p.keyboard.press("Delete");
  await row.waitFor({state:"hidden"});
  const mark=await dot(r.p,true,20000);
  check(!mark,"edited by delete",mark);
}

const cases=[
  [1,"Yes","HETT","1123"],[2,"Keep on phones","HETT","1123"],
  [3,"Subtitle","HSETT","12234"],[3,"three","HETT","1112"],
  [4,"hidden","HETT","1123"],[5,"delete and Undo","HETT","1123"],
  [6,"no row","THET","1234"]
] as const;
for(const width of [390,1280]) describe(width+"px",()=>{
  const section=sections(width);
  for(const name of ["Title first","Subtitle first","Email leaves","Email keeps","Undo Redo"]) {
    const three=name.endsWith("first"), keep=name==="Email keeps", leaves=name==="Email leaves";
    const order=three?"HSETT":"HETT";
    const lines=three?(width===390?"12345":"11123"):(width===390&&!keep?"1234":"1123");
    it("T352.1 more "+name,()=>section("more-"+name,order,async(r,parts)=>{
      const cs:Obj[]=r.body.content_json.components;
      const title=parts[0]!, id=title.question_id;
      const visible=(member:Obj,on:boolean)=>r.p.frameLocator(phone).locator(part(member.question_id))
        .first().waitFor({state:on?"visible":"hidden",timeout:20000});
      if(keep) {
        cs[0]!.layout={row:"row_pair"};
        cs[1]!.layout={row:"row_pair",mobile:"keep"};
        await r.seed(r.body);
      } else {
        await beside(r,title,"Yes");
        if(three) await beside(r,parts[1]!,"Yes");
        await saveRow(r,"joined");
      }
      await r.reload();
      await findRow(r);
      const before=await r.f.read(), original=await drawn(r,lines);
      if(keep) check(isDeepStrictEqual(before.content_json.components.slice(0,2).map((c:Obj)=>c.layout),
        cs.slice(0,2).map(c=>c.layout)),"only Email keeps on phones",before);
      await toggle(r,false,false);
      await visible(title,false);
      if(three) {
        await toggle(r,true,false);
        await visible(parts[1]!,false);
        for(const sub of name==="Title first"?[false,true]:[true,false]) {
          await toggle(r,sub,true);
          await visible(parts[sub?1:0]!,true);
        }
      } else {
        if(leaves) {
          const heading=cs.shift()!;
          await beside(r,parts[1]!,"Yes");
          await r.open();
          await drawn(r,width===390?"123":"112",false);
          await (await findRow(r)).click();
          await settle(r.p);
          await findRow(r,true);
          await drawn(r,"123",false);
          cs.unshift(heading);
        } else if(name==="Undo Redo") {
          await r.p.keyboard.press("Control+z");
          await outline(r,id).waitFor();
          await visible(title,true);
          check(!await dot(r.p,false,20000),"Undo restores saved row",id);
          await drawn(r,lines,false);
          await r.p.keyboard.press("Control+Shift+z");
          await visible(title,false);
          await outline(r,id).waitFor({state:"hidden"});
        }
        await toggle(r,false,true);
        await visible(title,true);
      }
      await drawn(r,leaves?"1234":lines,false);
      await r.open();
      await findRow(r,leaves);
      if(leaves) {
        const saved:Obj[]=(await saveRow(r,"after Email leaves")).content_json.components;
        check(isDeepStrictEqual(saved.map(c=>c.question_id),cs.map(c=>c.question_id)) &&
          saved.slice(0,3).every(alone),"Title, Email and Text each alone",saved);
        await r.reload();
        await drawn(r,"1234");
        return;
      }
      const after=await rename(r);
      check(isDeepStrictEqual(before.content_json.components,after.content_json.components),
        "same ids, order and row after Show",{before,after});
      await findRow(r);
      same(original,await drawn(r,lines),width);
    }),90000);
  }
  for(const [n,name,order,desktop] of cases) {
    const sub=name==="Subtitle", keep=n===2, lines=width===390&&!keep?"12345".slice(0,order.length):desktop;
    it("T352.1 line "+n+" "+name,()=>section("title-"+name,order,async(r,parts)=>{
      const {p}=r, target=parts[order.indexOf(sub?"S":"H")]!, id=target.question_id;
      const cs:Obj[]=r.body.content_json.components;
      if(n!==6) {
        await beside(r,target,keep?name:"Yes");
        if(name==="three") await beside(r,parts[1]!,"Yes");
        await saveRow(r,"joined");
      }
      await r.reload();
      await findRow(r,n===6);
      const before=await r.f.read(), original=await drawn(r,lines);
      const index=order.indexOf(sub?"S":"H");
      if(n===5) await erase(r,id);
      else await toggle(r,sub,false);
      await p.frameLocator(phone).locator(part(id)).first().waitFor({state:"hidden"});
      const [removed]=cs.splice(index,1);
      const off=name==="three"&&width===1280?"112":"1234".slice(0,order.length-1);
      await drawn(r,off,false);
      if(n===5) {
        await p.keyboard.press("Control+z");
        await outline(r,id).waitFor();
        const mark=await dot(p,false,20000);
        const selected=await p.locator("[data-insp-entry]:visible").evaluateAll(es=>es.map(e=>e.getAttribute("data-insp-entry")));
        check(!mark,"one Undo restores the saved pair",{mark,selected});
        await pictureOf(r,"after-undo");
        cs.splice(index,0,removed!);
        await r.open();
        await findRow(r);
        await drawn(r,lines,false);
        await erase(r,id);
        cs.splice(index,1);
      }
      if(n===4 || n===5) {
        const stored:Obj[]=(await saveRow(r,"without Title")).content_json.components;
        check(isDeepStrictEqual(stored.map(c=>c.question_id),cs.map(c=>c.question_id)) && alone(stored[0]!),
          "Title gone and Email alone",stored);
        await r.reload();
        await findRow(r,true);
        await drawn(r,off);
        await r.visitors.get(width)!.locator(part(id)).first().waitFor({state:"hidden"});
        if(n===5) return;
        await toggle(r,false,true);
        const fresh:Obj[]=(await saveRow(r,"new Title")).content_json.components;
        check(fresh[0]?.type===target.type && alone(fresh[0]!) && alone(fresh[1]!) &&
          isDeepStrictEqual(fresh.slice(1).map(c=>c.question_id),cs.map(c=>c.question_id)),"new Title first and alone",fresh);
        cs.unshift(fresh[0]!);
        await r.reload();
        await findRow(r,true);
        await drawn(r,"1234");
        return;
      }
      await toggle(r,sub,true);
      cs.splice(index,0,removed!);
      await p.frameLocator(phone).locator(part(id)).first().waitFor();
      const shown=await r.canvas(width);
      // Keep going to check the actual save even if the live canvas lost its pair.
      const after=await rename(r);
      const canvas=await r.canvas(width), visitor=await r.visit(width);
      if(n===1) await pictureOf(r,"T352.1");
      const rows=(data:Obj)=>data.content_json.components.map((c:Obj)=>[c.type,c.layout,c.look?.slot?.["place.row"]]);
      check(places(shown,lines) && places(canvas,lines) && places(visitor,lines) &&
        isDeepStrictEqual(before.content_json.components,after.content_json.components),
        "Show and rename preserve "+lines,{was:rows(before),now:rows(after),shown,canvas,visitor,before,after});
      await findRow(r,n===6);
      same(original,visitor,width);
    }),90000);
  }
});
