import { describe } from "vitest";
import { type Row } from "./helpers/dyn-t309-table";
import { parts } from "./helpers/dyn-t331-pieces";
import { canvas, visitor, preview, closePreview } from "./helpers/t41-stage";
import { check, dot, each, entry, field, history, label, line, old, picked, question, settle, shot, tab, trial, widths } from "./helpers/dyn-t364-b";

const phrase="Where should we go?";
async function rendering(r:Row,show:boolean) {
  const q=`[data-question-id="${r.f.q}"]`;
  const page=await visitor(r.w.s,r.f.slug,r.size);
  try {
    const frame=await canvas(r.p,r.size,q);
    const pop=await preview(r.p,r.size,undefined,q);
    for(const at of [frame,page,pop]) {
      await at.locator(q).first().waitFor({state:"attached"});
      const visible=await at.getByText(phrase,{exact:true}).evaluateAll((es:any[])=>es.filter(e=>{
        const b=e.getBoundingClientRect();
        return e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && b.width>2 && b.height>2;
      }).length);
      check(visible===Number(show),"Address label rendering",{show,visible,url:at.url()});
    }
    await closePreview(r.p);
  } finally { await page.context().close(); }
}

for(const width of widths) describe(width+"px",()=>{
  for(const part of ["group","grid"]) trial("T364.2-5","after 1 "+part,width,async()=>{
    await each([part],width,async r=>{
      await tab(r,"Style");
      const scope=entry(r), item=scope.locator("button,select").filter({visible:true,hasText:/Part slot|Place on page/});
      const seen=await item.evaluateAll((es:any[])=>es.flatMap(e=>e.options?[...e.options].map(o=>o.label).filter(s=>/^(Part slot|Place on page)$/.test(s)):[e.innerText.trim()]));
      check(seen.length===1 && (await scope.innerText()).includes("Different here"),"Different here",{seen,words:(await scope.innerText()).slice(0,180)});
      await shot(r,"panel-"+part,item);
      if(await item.evaluate((e:any)=>e.tagName==="SELECT")) await item.selectOption({label:seen[0]!});
      else await item.click();
      await settle(r.p);
      await tab(r,"Style");
      const medium=scope.locator("button[aria-pressed=true]").filter({visible:true,hasText:/^Medium$/});
      const widthNames=await medium.evaluateAll((es:any[])=>es.map(e=>{
        while(e && !e.innerText?.includes("Row width") && !e.matches("[data-insp-entry]")) e=e.parentElement;
        return e?.innerText;
      }));
      check(widthNames.some(s=>s?.includes("Row width")),"stored width",await picked(scope));
      check(seen.join()==="Place on page",part+" Different here",seen);
    });
    return "Place on page under Different here";
  });
  for(let i=0;i<parts.length;i+=4) trial("T364.2-6","after 2 questions "+i,width,async()=>{
    const bad:string[]=[],tested:string[]=[];
    await each(parts.slice(i,i+4),width,async r=>{
      await tab(r,"Style");
      const row=question(r);
      const read=async()=>{
        const t=(await row.allInnerTexts()).join(" ").replace(/\s+/g," ").trim();
        if(t.replace(/●|Reset/g,"").replace(/\s+/g," ").trim()!=="Question label Show Hide"){
          if(!bad.length && await row.count()) await shot(r,"question-"+i,row);
          bad.push(r.part+" "+t);
        }
        return picked(row);
      };
      const start=await read();
      check(start.length===1,r.part+" switch",start);
      if(start[0]==="Hide") {await label(r,"Show");await r.save(false);await r.reload();}
      await label(r,"Hide"); const saved=await r.save(false); await r.reload(); await tab(r,"Style");
      const again=await read(), stored=saved.content_json.components[1].props?.dyn?.choice_look;
      // Name has separate fields. Only Address's storage path is specified.
      check(again.join()==="Hide" && (r.part!=="address" || stored?.label==="hidden"),"Hide after Save and reload",{part:r.part,again,stored});
      tested.push(r.part);
    });
    console.log("Hidden",tested.join(", "));
    check(!bad.length,"one name over Show and Hide",bad);
    return "Hide saved and reloaded on "+tested.join(", ");
  });
  trial("T364.2-6","after 2 Address stored and history",width,async()=>{
    await each(["address"],width,async r=>{
      await tab(r,"Content");
      const box=field(r,"question-label").locator("input").filter({visible:true}).first();
      await box.fill(phrase); await box.press("Tab");
      await r.save(false); await r.reload();
      await label(r,"Show"); await rendering(r,true);
      await label(r,"Hide"); check(!await dot(r.p,true),"dirty",await picked(question(r)));
      await history(r); await tab(r,"Style");
      check((await picked(question(r))).join()==="Show","Undo Hide",await picked(question(r)));
      await history(r,true); await tab(r,"Style");
      check((await picked(question(r))).join()==="Hide","Redo Hide",await picked(question(r)));
      const hide=await r.save(false); await r.reload();
      await rendering(r,false); await tab(r,"Style");
      const back=line(question(r),"Reset");
      if(await back.count()) await back.click(); else {old("no Reset on Question label",await question(r).innerText());await label(r,"Show");}
      const show=await r.save(false); await r.reload(); await tab(r,"Style");
      const stored=[hide,show].map(s=>s.content_json.components[1].props.dyn.choice_look);
      check((await picked(question(r))).join()==="Show" && stored[0]?.label==="hidden" && !stored[1]?.label,"Show restored",stored);
      await rendering(r,true);
    });
    return "Address Hide, Undo, Redo and Show saved";
  });
});
