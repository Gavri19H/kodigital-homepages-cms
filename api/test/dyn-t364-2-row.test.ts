import { describe } from "vitest";
import { boxes, CASES, walk } from "./helpers/dyn-t318-boxes";
import { arrange, action, positions, canvas, note } from "./helpers/dyn-t331-pieces";
import { byName, check, choose, each, entry, field, history, picked, settle, tab, trial, widths } from "./helpers/dyn-t364-b";

const beside="side-by-side-with-the-next-part", lookup="when-the-lookup-fills-the-boxes";
for(const width of widths) describe(width+"px",()=>{
  trial("T364.2-7","after 3 join leave",width,async()=>{
    const wrong:string[]=[];
    await each(["address"],width,async r=>{
      const panel=entry(r);
      async function layout(joined:boolean) {
        await tab(r,"Style");
        const row=panel.locator(action).filter({visible:true});
        const hint=await panel.locator(note).filter({visible:true,hasText:/Not in a row|Beside next part/}).allInnerTexts();
        const choices=await field(r,beside).locator("button").filter({visible:true}).allInnerTexts();
        const texts=await panel.locator('[data-insp-control$="/when-it-sits-in-a-row-with-other-parts"]').filter({visible:true}).allInnerTexts();
        const on=await picked(field(r,beside));
        if(joined) check(await row.count()===1 && await row.isEnabled() && texts.join().includes("Row layout"),"in row",{texts,choices,on});
        else if(await row.count() || texts.length || hint.length || choices.join()!=="No,Yes,Keep on phones")
          wrong.push(JSON.stringify({texts,hint,choices,on}));
      }
      await layout(false);
      await choose(r,field(r,beside),"Yes"); await layout(true);
      const kept=await r.save(false); await r.reload(); await layout(true);
      const pair=kept.content_json.components.slice(1,3).map((x:any)=>x.layout?.row);
      check(pair[0] && pair[0]===pair[1],"joined pair",pair);
      await (await byName(panel,"Leave the row")).click(); await settle(r.p); await layout(false);
      const alone=await r.save(false); await r.reload(); await layout(false);
      const layoutNow=alone.content_json.components.slice(1,3).map((x:any)=>x.layout);
      check(layoutNow.every((x:any)=>!x?.row),"both alone",layoutNow);
      await canvas(r,width,"12");const v=await r.visit(width);
      check(positions(v,"12"),"visitor parts apart",v);
    },(_,body)=>{arrange(body,"pair");for(const c of body.content_json.components.slice(1,3)) delete c.layout;});
    check(!wrong.length,"alone only Beside next part",wrong);
    return "Yes joined pair, Leave separated both after reload";
  });
  trial("T364.2-8","after 4 short names",width,async()=>{
    await each(["address"],width,async r=>{
      async function read() {
        await tab(r,"Style");
        const row=await entry(r).locator(action).filter({visible:true}).allInnerTexts();
        const boxes=entry(r).locator('[data-insp-control$="/layout-of-the-boxes"]');
        const street=await boxes.locator("button, select").or(entry(r).locator("select").filter({hasText:/One under another/})).filter({visible:true})
          .evaluateAll((es:any[])=>es.flatMap(e=>e.options?[...e.options].map(o=>o.label):[e.innerText.trim()]));
        await tab(r,"Animation");
        const one=await field(r,lookup).locator("button").filter({visible:true}).allInnerTexts();
        check(row.join()==="Leave the row" && street.includes("Street first") && one.join()==="None,One by one,Fade","short names",{row,street,one});
        return (await picked(field(r,lookup))).join();
      }
      const initial=await read();
      await choose(r,field(r,lookup),"Fade");
      check(await read()==="Fade","edited lookup",await picked(field(r,lookup)));
      await history(r); check(await read()===initial,"Undo",await picked(field(r,lookup)));
      await history(r,true); check(await read()==="Fade","Redo",await picked(field(r,lookup)));
    },(_,body)=>arrange(body,"pair"));
    return "Leave the row, Street first, One by one before/after edit, Undo and Redo";
  });
  trial("T364.2-8","after 4 lookup choices",width,async()=>{
    const base=CASES.find(c=>c.part==="part-address" && c.rows.some(r=>r.id.endsWith(lookup)))!;
    const c={...base,rows:base.rows.filter(r=>r.id.endsWith(lookup)),set:(parts:Record<string,any>[])=>{
      parts[1]!.props.dyn.answer_motion={wrong:"shake"};
    }};
    const w=await boxes([c]);
    try {
      const errors=await walk(w,c,width);
      check(!errors.length,"lookup stored once, reload and visitor",errors);
    } finally {await w.close();}
    return "Lookup None, One by one, Fade and return";
  });
});
