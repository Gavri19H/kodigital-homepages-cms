import { describe } from "vitest";
import type { Obj } from "./helpers/t41-stage";
import type { Row, View } from "./helpers/dyn-t309-table";
import { action, arrange, besideControl, canvas, leave, parts, positions, saveRow, setting, standalone } from "./helpers/dyn-t331-pieces";
import { byName, check, dot, each, entry, field, picked, settle, tab, trial, widths } from "./helpers/dyn-t364-b";

// Text can store the desktop join, but not Keep on phones.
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

async function textPanel(r:Row) {
  // The absence of the question-only group says nothing about the slot's value.
  const beside=await standalone(r);
  const on=await picked(beside);
  check(on.join()==="Yes","Text shows Beside next part Yes",{on,panel:await entry(r).innerText()});
}

function fullPhonePair(v:View) {
  // Text can be centered inside its full-width slot. Check both slots and their content.
  const {above,part,below,edge,slots}=v;
  const [first,next]=slots;
  return positions(v,"12") && !!first && !!next && first.y>=-1 &&
    first.y+first.h<=next.y+1 && next.y+next.h<=part.y+part.h+edge+1 &&
    slots.every((s,i)=>{
      const b=i===0?part:below;
      return Math.abs(s.x-above.x)<=1 && Math.abs(s.x+s.w-above.x-above.w)<=1 &&
        b.x>=s.x-1 && b.x+b.w<=s.x+s.w+1 && b.y>=s.y-1 && b.y+b.h<=s.y+s.h+1;
    });
}

for(const width of widths) describe(width+"px",()=>{
  for(const part of [...parts,"text"]) trial("T364.2-7","saved row "+part,width,async()=>{
    await each([part],width,async r=>{
      const before=await r.f.read(), pair=before.content_json.components.slice(1,3);
      const key=pair[0].layout?.row;
      check(part==="text" ? pair[0].look?.slot?.["place.row"]==="with_next" : key && key===pair[1].layout?.row,
        "pair stored before opening",pair);
      const wide=await r.visit(1280);
      check(positions(wide,"11"),"saved pair side by side",wide);
      await tab(r,"Style");
      await besideControl(r).evaluateAll(es=>es[0]?.scrollIntoView({block:"center"}));
      await settle(r.p);
      if(part==="text") {
        await textPanel(r);
        // A real Save must preserve the pre-existing join.
        await r.p.locator("#lg-section-name").fill("Joined text");
        check(!await dot(r.p,true),"section name changed",await r.p.locator("#lg-section-name").inputValue());
        const saved=await saveRow(r,"with Text beside its neighbour");
        const text=saved.content_json.components[1];
        check(text.look?.slot?.["place.row"]==="with_next","Text join preserved",text);
        await r.reload();
        await tab(r,"Style");
        await textPanel(r);
        const editor=await canvas(r,width,width===390?"12":"11"), visitor=await r.visit(width);
        console.log("Text after reload",JSON.stringify({width,canvas:editor.slots,visitor:visitor.slots}));
        if(width===390) {
          check(fullPhonePair(editor),"canvas Text and neighbour stacked whole at full width",editor);
          check(fullPhonePair(visitor),"visitor Text and neighbour stacked whole at full width",visitor);
        } else check(positions(visitor,"11"),"visitor Text beside neighbour "+width,visitor);
        return;
      }
      const button=await joined(r);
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
    if(part==="text") return "Beside next part Yes, canvas and visitor "+(width===390?"stacked at full width":"side by side")+" after Save and reload. KNOWN GAP, on S0's list: no way to leave the row here";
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
