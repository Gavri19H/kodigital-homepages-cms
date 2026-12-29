import { describe, it } from "vitest";
import { panel, world } from "./helpers/dyn-t226-page";
import { partCase, Part, need, clean } from "./helpers/dyn-t435-parts";
import { editor } from "./helpers/t41-stage";
import { setup } from "./helpers/dyn-t309-table";
import { settle } from "./helpers/dyn-t247-pieces";
import { unfold } from "./helpers/t39-stage";

partCase(14,"T435.3-14 S0:COUNT-FROM-MINUS","headline","animation/count-up-from",async r=>{
  await unfold(r.p,r.controlId);
  const input=r.control.locator("input:visible").first();
  await input.click();
  await input.selectText();
  await input.press("-");
  const from=r.log.length;
  await r.saveButton.click();
  await settle(r.p);
  const warning=(await r.said()).concat(await r.control.allInnerTexts()).join(" ");
  const saved=await r.data();
  need(/count up from/i.test(warning) && /number|incomplete|invalid|enter|finish|missing|digits/i.test(warning)
    && !r.patches(from).length && saved.props.dyn.count_up.from===24,
    "Type - then Save",[warning,r.order(from),saved.props.dyn.count_up],"Count up from named in numeric refusal, 24 unchanged");
},n=>{(n.props.dyn??={}).count_up={from:24,seconds:1,in_turn:true};},"Animation");

async function reveal(r:Part){
  await r.p.locator(panel+" details").evaluateAll((es:any[])=>es.forEach(e=>e.open=true));
  await settle(r.p);
  return r.p.locator(panel+" [data-insp-control]:visible");
}

partCase(16,"T435.3-16 P06:R7-287","line-chart","content/labels-along-the-bottom/goal-label",async r=>{
  const rows=await reveal(r);
  const names=await rows.evaluateAll((es:any[])=>es.map(e=>e.querySelector(".form-label,label,legend")?.innerText?.trim()??e.dataset.inspControl));
  await r.probe("Content",async()=>need(!names.some(n=>/^(required|must be answered|when answered|if it.s wrong|when-answered)|must-be-answered|if-it-s-wrong/i.test(n)),
    "Open Visual Content",names,"no question validation or answer controls"));
  const goal=r.control;
  need(await goal.count(),"Expand bottom labels",names,"Goal label picker");
  const plus=goal.locator("button:visible").first();
  await plus.click(); await settle(r.p);
  const options=r.p.locator('[role=option]:visible,[role=menuitem]:visible,[data-var-ref]:visible,[data-pick-ref]:visible,[role=dialog] button:visible').filter({hasText:/country|today|date|day|time|name/i});
  need(await options.count(),"Open Goal label picker",await r.p.locator(panel).allInnerTexts(),"a selectable variable");
  await options.first().click(); await settle(r.p);
  const check=async()=>{
    const raw=await rows.locator("input:visible,textarea:visible").evaluateAll((es:any[])=>es.map(e=>e.value).filter(v=>/\{\{v:s\d+\}\}/.test(v)));
    const chips=await goal.locator('[contenteditable=false]:visible,[class*=chip]:visible,[data-var-span]:visible').count();
    need(!raw.length && chips,"Choose variable",[raw,chips],"visible chip, no raw variable tokens");
  };
  await check(); await r.save(); await r.reload(); await reveal(r); await check();
},undefined,"Content");

// Chart type is selected in Content, as in the existing Visual editor.
partCase(18,"T435.3-15 P06:OM-11","bars-chart","content/kind",async r=>{
  const rows=await reveal(r);
  for(const name of ["Pie","Donut"]) await r.probe("Choose "+name,async()=>{
    const b=rows.getByRole("button",{name,exact:true});
    const select=rows.locator("select").filter({has:r.p.locator("option",{hasText:new RegExp("^"+name+"$","i")})});
    need(await b.count()||await select.count(),"Open chart type",await rows.allInnerTexts(),name);
    if(await b.count()) await b.first().click(); else await select.first().selectOption({label:name});
    await settle(r.p);
    await r.save(false);
    const n=await r.data();
    need(n.type==="Visual" && JSON.stringify(n.props).toLowerCase().includes('"'+name.toLowerCase()+'"'),"Save "+name,n.props,"stored chart type");
    await r.surfaces(async(p,root,where)=>{
      const marks=await p.locator(root+" :is(svg path,canvas,[style*=conic-gradient]):visible").count();
      need(marks,name+" "+where,marks,"drawn circular chart");
    });
  });
},undefined,"Content");

for(const [i,width] of [390,1280].entries()) describe("piece "+(20+i),()=>{
  it("T435.3-17 P06:R7-080 "+width,{timeout:200_000},async()=>{
    const jobs=[
      ["ring-loader",/maximum|max value/i,"Ring maximum"],
      ["tick-box",/pre.?tick|start.*tick|tick.*(start|default)|initial.*tick/i,"Ticked at start"],
      ["bars-chart",/fill|all bars take/i,"Bars fill"],
      ["bars-chart",/messages/i,"Messages"],
      ["line-chart",/calendar months?/i,"Calendar months"]
    ] as const;
    const entries=[...new Set(jobs.map(j=>j[0]))];
    const w=await world(entries.map(v=>"part-"+v));
    const wrong:string[]=[];
    try{
      for(const part of entries) {
        try {
          const p=await editor(w.s,width), f=await setup(w,part);
          const r=new Part(w,{part,control:"part-"+part+"/content/max",name:part,kind:"words"},f,p);
          r.tabName="Content";
          await r.start(); await r.wire();
          await r.probe("design",()=>r.design());
          const found=new Set<string>();
          for(const tab of ["Content","Style","Animation"]){
            if(!await p.locator(panel+' [data-insp-tab-btn="'+tab+'"]:visible').count()) continue;
            await r.tab(tab);
            const rows=await reveal(r);
            for(const [entry,re,label] of jobs) if(entry===part && !found.has(label)){
              const matches=rows.filter({hasText:re});
              if(!await matches.count()) continue;
              const control=matches.last();
              if(!await control.locator("input:enabled,select:enabled,button:enabled,[contenteditable=true]").count()) continue;
              found.add(label);
              if(part==="ring-loader") await r.probe("Walk 03",async()=>{
                await control.locator("input:visible").first().fill("7500"); await control.locator("input:visible").first().press("Tab");
                await r.save(false);
                need((await r.data()).props.max===7500,"Save maximum",(await r.data()).props,"7500");
              });
              if(part==="tick-box") await r.probe("Walk 40",async()=>{
                await control.locator("input[type=checkbox],[role=switch]").first().evaluate((el:any)=>{if(!(el.checked??el.ariaChecked==="true")) el.click();});
                await settle(p); await r.save(false);
                await r.surfaces(async(page,root,where)=>need(await page.locator(root+' :is(input:checked,[aria-checked=true])').count(),"Open terms "+where,"unchecked","ticked initially"));
              });
            }
          }
          for(const [entry,,label] of jobs) if(entry===part&&!found.has(label)) wrong.push("Open "+part+" → missing "+label+" control");
          wrong.push(...r.misses);
          await p.context().close();
        }catch(e){wrong.push(part+" "+clean(e));}
      }
    }finally{await w.close();}
    if(wrong.length) throw Error(wrong.join(" | "));
  });
});
