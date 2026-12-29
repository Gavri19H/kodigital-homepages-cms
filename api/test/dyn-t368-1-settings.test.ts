import { afterAll, describe } from "vitest";
import { need, testRow } from "./helpers/dyn-t368-cases";
import { entry, expand, field, open, screens, stageFor, type View } from "./helpers/dyn-t368-page";
import { corners, oneBox, tools } from "./helpers/dyn-t368-colours";
import { bars, common, design, fits, gaps, groups, longest, speeds } from "./helpers/dyn-t368-layout";
import { judge } from "./helpers/cms-design";
import { panel } from "./helpers/dyn-t308-page";
import { settle } from "./helpers/dyn-t308-pieces";
import { THE_PLACES, startWorld, openPlace, lookAt, turn, wrongLook } from "./helpers/dyn-t232-page";

for(const [i,width] of [390,1280].entries()){
  for(const [j,k] of screens.entries()) describe("piece "+(1+7*i+j)+" "+k,()=>{
    const world=stageFor([entry(k)]);
    let current:View|undefined;
    const get=async()=>current??=await open(world(),k,width);
    const reset=async()=>{await current?.close();current=undefined;};
    afterAll(reset);
    const row=(n:number|string,action:string,run:(v:View)=>Promise<unknown>)=>
      testRow(width,n,k+" "+action,async()=>run(await get()));
    row("T368 design "+k,"open",design);
    if(k==="theme-page"||k==="popup-frame"){
      row(6,"open common settings",common);
      row(6,"unfold remaining settings",async v=>{
        await expand(v);
        if(k==="popup-frame")await speeds(v.root);
        else need(await v.root.locator("[data-colour-role]").filter({visible:true}).count()===14,await v.root.innerText(),"14 colours");
      });
      row(10,"open settings folds",async v=>{
        await expand(v);
        const a=await gaps(v.root,true);
        need(a.measured.length && !a.bad.length,a,"9px above labels, line and arrow at the edge");
      });
    }
    if(k==="popup-frame")row(5,"Shape list",async v=>{
      const shape=await field(v,'[data-insp-control$="/shape"]');
      need((await shape.locator("select,[role=combobox],[aria-haspopup]").filter({visible:true}).count())===1,await shape.innerText(),"Shape as a list");
      await bars(v.root);
    });
    row(1,"inspect colour",async v=>oneBox(await field(v)));
    if(k!=="popup-rule")row(1,"inspect all visible colour controls",async v=>{
      await expand(v);
      const list=v.root.locator("[data-colour-role],[data-theme-role],[data-insp-control]:has([data-insp-hex]),[data-look-control=colour]").filter({visible:true});
      const failures:string[]=[];
      const count=await list.count();
      for(let i=0;i<count;i++){
        const row=list.nth(i);
        try{await oneBox(row);}catch(e){failures.push((await row.innerText()).slice(0,40)+" "+String(e));}
      }
      need(count && !failures.length,failures,"each colour uses the same box");
    });
    row(3,"open colour tools",tools);
    if(k==="part-defaults")row(10,"open Buttons folds",async v=>{
      await expand(v);
      const result=await gaps(v.root,true);
      need(!result.bad.length,result,"consistent spacing and fold lines");
    });
    if(k==="popup-rule"||k==="themes-colour")row(4,"open colour choices",corners);
    if(k==="part-defaults"){
      row(5,"inspect Buttons",async v=>{await expand(v);await bars(v.root);});
      row(5,"switch all eight groups",groups);
    }
    testRow(width,"T368-longest-"+k,"expand and fill "+k,async()=>{
      await reset();
      try {await longest(await get());} finally {await reset();}
    });
  });

  describe("piece "+(15+i)+" studio folds",()=>{
    const names=["part-text","part-button","part-foldout","part-picture"];
    const world=stageFor(names);
    for(const key of names) for(const [n,what] of [[9,"first and later names"],[10,"boxes and lines"]] as const) {
      testRow(width,n,key+" open all folds, "+what,async()=>{
        const v=await open(world(),"panel-style",width,key);
        try{
          const tabs=await v.root.locator("[data-insp-tab-btn]").filter({visible:true}).evaluateAll((a:any[])=>a.map(x=>String(x.dataset.inspTabBtn)));
          const failures:string[]=[], seen:string[]=[];
          for(const tab of tabs){
            await v.root.locator('[data-insp-tab-btn="'+tab+'"]').filter({visible:true}).first().click();
            await settle(v.p);
            await expand(v);
            const check=async()=>{
              const a=await gaps(v.root,n===10);
              seen.push(...a.measured);
              if(n===9)failures.push(...a.bad.map(x=>tab+" "+x));
              else {
                failures.push(...a.bad.filter(x=>/line|arrow/.test(x)));
                const issues=await judge(v.p,{root:panel,panelSpacing:true});
                failures.push(...issues.filter(x=>/gap|spacing|overlap|touch|apart|space between/i.test(x.says)).map(x=>x.says));
              }
            };
            await check();
            const changes=v.root.locator('details[open] input[type=checkbox]:enabled, details[open] [role=switch]:enabled, details[open] [data-insp-option][aria-pressed=false]:enabled').filter({visible:true});
            const count=await changes.count();
            if(n===9 && count){
              const toggles=await changes.evaluateAll((a:any[])=>a.map((x,i)=>({i,fold:x.closest("details").querySelector("summary")?.innerText})));
              for(const {i} of toggles.filter((x,i,a)=>i===a.findIndex(y=>y.fold===x.fold)).reverse()){
                const toggle=changes.nth(i);
                if(!(await toggle.isVisible()))continue;
                await toggle.evaluate((x:any)=>x.click());
                await settle(v.p); await expand(v); await check();
              }
            }
          }
          need(seen.length && !failures.length,{failures,seen},what+" follow DESIGN in every visible fold");
        } finally {await v.close();}
      });
    }
  });
  describe("piece "+(17+i)+" Screen look and Page frame",()=>{
    for(const place of THE_PLACES.filter(x=>["section-popup","frame-background"].includes(x.screen))) {
      testRow(width,place.screen==="section-popup"?8:10,"open "+place.name,async()=>{
        const w=await startWorld(width,place);
        try{
          await openPlace(w,place);
          const root=w.page.locator(place.root).first();
          if(place.screen==="section-popup"){
            if(width===1280)await fits(root);
            await turn(w,place,"Screen look",true);
            await speeds(root.locator("details").filter({has:w.page.locator("summary").filter({hasText:/^Screen look$/})}).last());
          } else {
            const bad:string[]=[];
            for(const name of place.folds){
              await turn(w,place,name,true);
              bad.push(...wrongLook(name,await lookAt(w,place,name)));
            }
            bad.push(...(await gaps(root)).bad);
            need(!bad.length,bad,"Page frame fold arrows, lines and spacing");
          }
        }finally{await w.close();}
      });
    }
  });
}
