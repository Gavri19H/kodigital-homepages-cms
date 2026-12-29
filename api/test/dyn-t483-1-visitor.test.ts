import { afterAll, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { openKit, VISITOR, WIDTHS, type Obj } from "./helpers/t02-nothing-lost";
import { allChecks } from "./helpers/dyn-t466-walk";
import { check } from "./helpers/dyn-t466-capture";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";

// dyn-t477-1-walk's quote 16 activation. Keep both report names and the
// split for readback before routing this visitor to B.
for(const width of WIDTHS) describe("piece "+(width===390?5:6),()=>{
  let kit:Awaited<ReturnType<typeof openKit>>,page:Page;
  let variants:Obj[],flow:Obj,vars:Obj,rules:Obj[];
  const section=(id:number)=>kit.database.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(id);
  const key=(id:number)=>section(id).public_id;
  const screen=(id:number)=>page.locator('[data-lg-section-id="'+key(id)+'"]');
  const setting=(area:string)=>JSON.parse(kit.database.prepare(
    "SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area=?").get(area).json);
  async function start(first:number) {
    const db=kit.database;
    for(const table of ["leadgen_funnel_pages","leadgen_funnel_variant_sections"])
      db.exec("UPDATE "+table+" SET position=position+100 WHERE variant_id=44 AND position<"+(first-1));
    const res=await page.goto(VISITOR+"/lg/walk");
    check("open Walk "+first,res?.status(),200);
  }
  beforeAll(async()=>{
    kit=await openKit({usVisitor:true});
    const db=kit.database;
    kit.live({id:db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=16").get().public_id});
    variants=db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=41 ORDER BY id").all();
    flow=setting("flow");vars=setting("variables");rules=setting("popups").rules;
    db.exec("UPDATE leadgen_site_quotes SET slug='walk' WHERE site_id='sample'; UPDATE leadgen_quotes SET status='active' WHERE id=16; UPDATE leadgen_funnel_variants SET traffic_allocation_bp=CASE WHEN id=44 THEN 10000 ELSE 0 END WHERE funnel_id=41;");
    page=await kit.open(width,width===390?844:950);
    await start(4);
  });
  afterAll(async()=>{await kit?.close();kit?.database.close();});

  it(`T483.1-2 P10:R7-119 Walk 04 picture band, label and tap feedback ${width}`,async()=>{
    const tile=screen(85).locator("[data-lg-choice]:visible").first();
    const inspect=()=>tile.evaluate(el=>{
      const parts=[el,...Array.from(el.querySelectorAll("*"))].map(e=>getComputedStyle(e));
      return {bg:parts.map(s=>s.backgroundColor),flash:getComputedStyle(el).getPropertyValue("-webkit-tap-highlight-color"),
        radius:parts.some(s=>parseFloat(s.borderRadius)>0)};
    });
    const before=await inspect();
    await tile.click();
    const after=await inspect();
    allChecks([
      ()=>check("inspect rounded photo",before.radius,true),
      ()=>check("press photo without browser flash",before.flash,"rgba(0, 0, 0, 0)"),
      ()=>check("read navy band",before.bg,"#0F1F3D",before.bg.includes("rgb(15, 31, 61)")),
      ()=>check("pick blue band",after.bg,"#369FFF",after.bg.includes("rgb(54, 159, 255)")),
    ]);
  });
  it(`T483.1-14 P10:SS-S1-17 Walk 005 Back belongs to the frame and has no visible text ${width}`,async()=>{
    // S1 stop-2, S0 decision A: no section content edit was planned.
    await start(5);
    check("read activity grid",await screen(74).isVisible(),true);
    check("look for Back in stored card",JSON.stringify(kit.stored(key(74))).includes('"Back"'),false);
    const back=page.locator("[data-lg-back]:visible").first();
    const visibleText=await back.evaluate(el=>{
      const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      const words:string[]=[];
      while(text.nextNode()) {
        const n=text.currentNode,range=document.createRange();
        range.selectNodeContents(n);
        if(parseFloat(getComputedStyle(n.parentElement!).fontSize)>0&&range.getBoundingClientRect().width>0) words.push(n.textContent||"");
      }
      return words.join("").trim();
    });
    check("inspect Back label on 005",visibleText,"");
  });
  it(`T483.1-1 P10:R7-114 RB-P3 nine readbacks and hidden-header Back on Walk 39 ${width}`,async()=>{
    const calc=(id:string)=>{
      const c=vars.calcs.find((v:Obj)=>v.id===id);
      return c&&evaluateTree(c.tree,k=>vars.samples[k],{now:Date.UTC(2026,11,12)});
    };
    const screenRule=(id:number)=>flow.screens.find((s:Obj)=>s.section===key(id));
    const names=variants.map(v=>[flow.ab_names.find((x:Obj)=>x.variant===v.public_id)?.name,v.traffic_allocation_bp]);
    const popup=(id:number,trigger:string)=>rules.find(r=>r.trigger.kind===trigger&&r.where.includes(key(id)));
    const header=kit.database.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=41").get();
    const frame=JSON.parse(header.frame_config_json);
    const pictures=kit.stored(key(85)).find(x=>x.type==="ImageCardAnswerGrid");
    await start(39);
    const arrow=await page.locator(".lg-frame-back--arrow_only [data-lg-back]:visible svg").count();
    const visibleHeader=await page.locator(".lg-frame-header:visible").count();
    allChecks([
      ()=>check("08 read names and split",names,[["control",5000],["twelve_default",5000]]),
      ()=>check("09 About You members",frame.progress.steps?.find((s:Obj)=>s.name==="About You")?.screens,[84,85,74].map(key)),
      ()=>check("11 inspect picture answers",pictures?.props?.dyn?.choice_look,"rounded navy and blue bands with tick",
        /0f1f3d/i.test(JSON.stringify(pictures))&&/369fff/i.test(JSON.stringify(pictures))&&/rounded/.test(JSON.stringify(pictures))&&/tick/.test(JSON.stringify(pictures))),
      ()=>check("12 evaluate BMI and age",["c1","c2","c5"].map(calc),[27.7,22.5,44]),
      ()=>check("13 read date or Back rule",screenRule(107)?.show_when,{match:"any",conditions:[
        {when:"targetDateChoice",op:"eq",value:"yes"},{when:"dyn:l12:opened_with_back",op:"eq",value:"yes"}]}),
      ()=>check("15 read purchase guard",screenRule(90)?.show_when,"all, purchased yes",screenRule(90)?.show_when?.match==="all"&&/purchased/.test(JSON.stringify(screenRule(90).show_when))),
      ()=>check("19 sample predicted purchase",calc("c71"),43),
      ()=>check("23 leave 38",[popup(82,"leave_pointer")?.once,popup(82,"leave_pointer")?.shape,popup(82,"condition")?.trigger.condition.when],["screen_visit","sheet","dyn:l9:back_from_payment"]),
      ()=>check("25 Back on 39",[popup(89,"back_press")?.once,popup(89,"back_press")?.shape],[false,"card"]),
      ()=>check("39 open payment",[screenRule(89)?.back_button,visibleHeader,arrow],["arrow_only",0,1]),
    ]);
  });
  it(`T483.1-3 P10:R7-270 press payment Back and return to 38 from P2 ${width}`,async()=>{
    if(!await screen(89).isVisible()) await start(39);
    check("open Walk 39",await screen(89).isVisible(),true);
    await page.locator("[data-lg-back]:visible").first().click();
    const p2=rules.find(r=>r.trigger.kind==="back_press")!.popup;
    const dialog=page.locator('[data-lg-section-id="'+p2+'"]:visible');
    check("press Back to open P2",await dialog.count(),1);
    await dialog.locator("[data-lg-continue]:visible").first().click();
    check("leave P2 for 38",await screen(82).isVisible(),true);
  });
});
