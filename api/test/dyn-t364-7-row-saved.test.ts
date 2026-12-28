import { describe } from "vitest";
import type { Obj } from "./helpers/t41-stage";
import type { Row } from "./helpers/dyn-t309-table";
import { action, arrange, canvas, leave, parts, positions, saveRow, setting, standalone } from "./helpers/dyn-t331-pieces";
import { byName, check, dot, each, entry, field, settle, tab, trial, widths } from "./helpers/dyn-t364-b";

// Row.start PATCHes the section before opening the editor. T331's question
// pairs share layout.row. The Text join in T331.3 is owned by its slot alone.
function savedPair(part:string, body:Obj) {
  arrange(body,"pair");
  if(part==="text") {
    const [,first,next]=body.content_json.components;
    delete first.layout;
    delete next.layout;
    first.look={...first.look,slot:{...first.look?.slot,"place.row":"with_next"}};
  }
}

async function joined(r:Row) {
  const group=field(r,setting.slug);
  const labels=await group.locator(".form-label").filter({visible:true}).allInnerTexts();
  const buttons=await entry(r).locator(action).filter({visible:true}).allInnerTexts();
  check(await group.count()===1 && labels.join()==="Row layout" && buttons.join()===leave,
    "saved pair must show Row layout and Leave the row",{labels,buttons,panel:await entry(r).innerText()});
  const button=await byName(group,leave);
  check(await button.isEnabled(),"Leave the row enabled",await button.evaluate(e=>e.outerHTML));
  return button;
}

for(const width of widths) describe(width+"px",()=>{
  for(const part of [...parts,"text"]) trial("T364.2-7","saved row "+part,width,async()=>{
    await each([part],width,async r=>{
      const before=await r.f.read(), pair=before.content_json.components.slice(1,3);
      const key=pair[0].layout?.row;
      check(part==="text" ? pair[0].look?.slot?.["place.row"]==="with_next" : key && key===pair[1].layout?.row,
        "pair stored before opening",pair);
      await tab(r,"Style");
      const button=await joined(r);
      const wide=await r.visit(1280);
      check(positions(wide,"11"),"saved pair side by side",wide);
      await button.click();
      await settle(r.p);
      const mark=await dot(r.p,true);
      check(!mark,"unsaved after Leave",mark);
      await standalone(r);
      const saved=await saveRow(r,"after leaving saved pair");
      const after:Obj[]=saved.content_json.components.slice(1,3);
      check(after.length===2 && after.every((c,i)=>c.question_id===pair[i].question_id &&
        !c.layout?.row && !c.layout?.mobile && [undefined,"own"].includes(c.look?.slot?.["place.row"])),
        "same two parts stored alone",after);
      await r.reload();
      await tab(r,"Style");
      await standalone(r);
      await canvas(r,width,"12");
      for(const size of widths) {
        const view=await r.visit(size);
        check(positions(view,"12"),"visitor after Leave "+size,view);
      }
    },savedPair);
    return "Row layout and active Leave on open, both alone after Save and reload";
  });

  trial("T364.2-7","planted hidden saved row",width,async()=>{
    await each(["email"],width,async r=>{
      await tab(r,"Style");
      await joined(r);
      const group=await field(r,setting.slug).elementHandle();
      const original=await group!.evaluate((e:any)=>e.style.cssText);
      try {
        await group!.evaluate((e:any)=>e.style.setProperty("display","none","important"));
        await settle(r.p);
        const error=await joined(r).then(()=>"",e=>String(e));
        check(error.includes("saved pair must show Row layout"),"noticed hidden group",error);
      } finally {
        await group!.evaluate((e:any,css)=>{e.style.cssText=css;},original);
        await settle(r.p);
      }
      await joined(r);
    },savedPair);
    return "hiding Row layout failed the same opening check, restoring it passed";
  });
});
