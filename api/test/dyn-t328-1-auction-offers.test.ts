import {describe,it} from "vitest";
import {world,open,EDITOR,rest,hit,yes,named,type World,type Page} from "./helpers/dyn-t325";
import {check,conflict,cut,design,lost,refused,wasStored,widths,words} from "./helpers/dyn-t328-check";

const modal=(p:Page)=>p.locator("#lg-frr-modal");
const winter=(p:Page)=>p.locator("[data-frr-row]:visible").filter({hasText:"Winter"}).first();
const saveRule=(p:Page)=>hit(modal(p),/^Save/);
const edit=async(p:Page,name:string)=>{
  await hit(winter(p),/^Edit$/);
  await p.locator("#lg-frr-name").fill(name);
};
const rules=(w:World)=>w.rows("SELECT * FROM leadgen_funnel_rules WHERE variant_id=1 ORDER BY priority");
const first=(w:World)=>rules(w).find(x=>x.priority===1);
const rowKey="T328.1-10 S0:RULE-OWN-PRESS-ROW ";
const newKey="T328.1-7 S0:NEW-RULE-LOST-ANSWER-TWICE ";
const rulePath=/\/rules\/[^/]+$/;
async function ready(w:World,p:Page) {
  await p.locator("#lg-frr-quote").selectOption(w.q.id);
  await rest(p);
  await p.locator("#lg-frr-funnel").selectOption({label:"East"});
  await rest(p);
  await p.locator("#lg-frr-variant").selectOption({label:"A"});
  await rest(p);
  await winter(p).waitFor();
}
for(const width of widths) {
  function row(title:string,run:(w:World,p:Page)=>Promise<void>,place:"rules"|"bucket"|"share"="rules"){
    it(title+" "+width,async()=>{
      const w=await world();
      try{
        const share=w.rows("SELECT public_id FROM leadgen_auction_bucket_shares WHERE deleted_at IS NULL ORDER BY id LIMIT 1")[0]?.public_id;
        const path=EDITOR+"/admin/leadgen/auction/"+w.auction+"/edit";
        const {p}=await open(w,width,path+(place==="rules"?"?tab=rules&screen=scr-funnel-offer-rules":place==="share"?"?share="+share:""));
        if(place==="rules") await ready(w,p);
        else if(!await p.locator(place==="bucket"?"[data-bucket-add]":"#lg-a-share-add-rule").isVisible()){
          await named(p,"Who goes where").last().click();
          await rest(p);
        }
        await run(w,p);
      } finally {await w.close();}
    },60_000);
  }
  describe("piece 3",()=>{
    for(const action of ["Disable","Enable","Delete","Delete in window"]){
      row(rowKey+action,async(w,p)=>{
        if(action==="Enable"){
          await hit(winter(p),/^Disable$/);
          await yes(p,/^(Yes|Disable|Turn off)/);
          await named(winter(p),"Enable").waitFor();
        }
        const del=action.startsWith("Delete");
        if(action==="Delete in window") await hit(winter(p),/^Edit$/);
        await cut(p,rulePath);
        await hit(action==="Delete in window"?modal(p):winter(p),del?/^Delete$/:new RegExp("^"+action+"$"));
        await yes(p,/^(Yes|Delete|Disable|Enable|Turn off|Turn on)/);
        await wasStored(p,action);
        await rest(p);
        if(del){
          if(await modal(p).isVisible()) await hit(modal(p),/^Cancel$/);
          await winter(p).waitFor({state:"hidden"});
          await p.reload();
          await rest(p);
          if(!await p.locator("[data-frr-row]:visible").count()){
            await p.locator("#lg-frr-quote").selectOption(w.q.id);
            await rest(p);
            await p.locator("#lg-frr-funnel").selectOption({label:"East"});
            await rest(p);
            await p.locator("#lg-frr-variant").selectOption({label:"A"});
          }
          await p.locator("[data-frr-row]:visible").filter({hasText:"No renters"}).waitFor();
          check("Delete then reopen",await winter(p).count(),0);
          return;
        }
        const status=action==="Disable"?"disabled":"active";
        check(action+" reply lost",first(w)?.status,status);
        await edit(p,"Winter own");
        await saveRule(p);
        await rest(p);
        check(action+" then Edit and Save",[first(w)?.status,first(w)?.rule_name,(await words(p)).includes(conflict)],[status,"Winter own",false]);
      });
    }
    row("T485 New rule distinguishes a refusal from a lost answer",async(_,p)=>{
      await p.locator("[data-lg-frr-new]:visible").first().click();
      await p.locator("#lg-frr-name").fill("Autumn");
      const line=modal(p).locator("#lg-frr-error:visible");
      await p.route(/\/rules$/,r=>r.fulfill({status:400,json:{error:"private485"}}),{times:1});
      await saveRule(p);
      check("New rule refused",await words(line),refused);
      await cut(p,/\/rules$/);
      await saveRule(p);
      await wasStored(p,"New rule");
      check("New rule answer lost",await words(line),lost);
    });
    row(newKey+"Offer rules",async(w,p)=>{
      await p.locator("[data-lg-frr-new]:visible").first().click();
      await p.locator("#lg-frr-name").fill("Autumn");
      const count=()=>rules(w).filter(x=>x.rule_name==="Autumn").length;
      await cut(p,/\/rules$/);
      await saveRule(p);
      await wasStored(p,"New rule");
      await rest(p);
      check("New rule",count(),1);
      if(await modal(p).isVisible()){
        await saveRule(p);
        await rest(p);
      }
      check("Retry New rule",[count(),await p.locator("[data-frr-row]:visible").filter({hasText:"Autumn"}).count()],[1,1]);
    });
    row(newKey+"bucket",async(w,p)=>{
      await p.locator("[data-bucket-add]:visible").click();
      await p.locator("#lg-bk-name").fill("New arrivals");
      const count=()=>w.rows("SELECT id FROM leadgen_auction_buckets WHERE deleted_at IS NULL AND name='New arrivals'").length;
      await cut(p,/\/buckets$/);
      await p.locator("#lg-bk-save").click();
      await wasStored(p,"Save bucket");
      await rest(p);
      check("Save bucket",count(),1);
      if(await p.locator("#lg-bk-save").isVisible()) await p.locator("#lg-bk-save").click();
      await rest(p);
      check("Retry Save bucket",count(),1);
    },"bucket");
    row(newKey+"auction share",async(w,p)=>{
      await p.locator("#lg-a-share-add-rule").click();
      await p.locator('[data-chips-for="lg-r-level"] [data-insp-option="carrier"]').click();
      await p.locator('[data-chips-for="lg-r-action"] [data-insp-option="exclude"]').click();
      await p.locator("#lg-r-company-input").fill("Acme");
      await p.locator("#lg-r-company-input").press("Enter");
      await p.locator("#lg-r-from-offer").selectOption({label:"Any offer"});
      await p.locator("#lg-r-priority").fill("1");
      const count=()=>w.rows("SELECT id FROM leadgen_auction_rules").length;
      const before=count();
      await cut(p,/\/rules$/);
      await p.locator("#lg-a-rule-add").click();
      await wasStored(p,"Add rule");
      await rest(p);
      check("Add rule",count(),before+1);
      if(await p.locator("#lg-a-rule-add").isVisible()) await p.locator("#lg-a-rule-add").click();
      await rest(p);
      check("Add rule again",count(),before+1);
    },"share");
  });
  describe("piece 4",()=>{
    row("T328-save-auction-1 refused",async(w,p)=>{
      await edit(p,"Winter refused");
      await p.route(u=>rulePath.test(u.pathname),route=>route.request().method()==="PATCH"?route.fulfill({status:400,json:{error:"private328"}}):route.fallback());
      await saveRule(p);
      await rest(p);
      const body=await words(p);
      check("Save refused",[body.includes(refused),body.includes("private328"),await p.locator("#lg-frr-name").inputValue(),first(w)?.rule_name],[true,false,"Winter refused","Winter"]);
    });
    row("T328-save-auction-2 lost",async(w,p)=>{
      await edit(p,"Winter changed");
      await cut(p,rulePath);
      await saveRule(p);
      await wasStored(p,"Edit Save");
      await rest(p);
      if(await modal(p).isVisible()) await saveRule(p);
      await rest(p);
      check("Retry edit",[first(w)?.rule_name,(await words(p)).includes(conflict),await modal(p).isVisible()],["Winter changed",false,false]);
    });
    row("T328-save-auction-3 other window",async(w,p)=>{
      await edit(p,"Winter here");
      await w.s.send("PATCH","/variants/"+w.q.variant+"/rules/"+first(w)?.public_id,{rule_name:"Winter there"});
      await saveRule(p);
      await rest(p);
      check("Stale Save",[first(w)?.rule_name,(await words(p)).includes(conflict),await p.locator("#lg-frr-name").inputValue()],["Winter there",true,"Winter here"]);
    });
    row("T328-save-auction-4 twice",async(w,p)=>{
      await edit(p,"Winter twice");
      let count=0;
      p.on("request",r=>{if(r.method()==="PATCH" && rulePath.test(new URL(r.url()).pathname)) count++;});
      await modal(p).locator("[data-lg-frr-save]").evaluate((e:any)=>{e.click();e.click();});
      await rest(p);
      check("Save twice",[first(w)?.rule_name,count],["Winter twice",1]);
    });
    row("T328-save-auction-5 unsaved",async(w,p)=>{
      await edit(p,"Winter unsaved");
      await hit(modal(p),/^Cancel$/);
      await hit(winter(p),/^Edit$/);
      check("Cancel and reopen",[first(w)?.rule_name,await p.locator("#lg-frr-name").inputValue()],["Winter","Winter"]);
    });
    row("T328-save-auction-6 A/B",async(w,p)=>{
      const other=()=>w.rows("SELECT * FROM leadgen_funnel_rules WHERE variant_id<>1 ORDER BY id");
      const before=other();
      check("Fork copied Winter",before.some(r=>r.rule_name==="Winter"),true);
      await edit(p,"Winter A");
      await saveRule(p);
      await rest(p);
      check("Edit A only",[first(w)?.rule_name,other()],["Winter A",before]);
    });
    row("T328-longest-auction",async(w,p)=>{
      await edit(p,"Winter "+"W".repeat(72));
      const more=modal(p).locator("details:not([open]) > summary:visible");
      if(await more.count()) await more.first().click();
      await design(p,"auction",{root:"#lg-frr-modal"});
    });
  });
}

import * as product from "./helpers/dyn-t258-new-offer";
import * as lead from "./helpers/dyn-t265-lead";
import {typeIn} from "./helpers/dyn-t244-offer";

for(const width of widths) describe("piece 5",()=>{
  const title="T328.1-6 S0:NEW-OFFER-LOST-ANSWER ";
  it(title+"product "+width,async()=>{
    const w=await product.openWorld(width);
    const p=w.page;
    try{
      await cut(p,/\/l8\/offers$/);
      await product.save(p).click();
      await wasStored(p,"Save offer");
      const warning=(await words(p)).includes(lost);
      const t=await product.press(w,product.box(p,"Regular price"),"24.99","");
      check("Save offer again",[warning,t.made.length,t.opened],[true,1,true]);
    }finally{await w.close();}
  },60_000);
  it(title+"lead "+width,async()=>{
    const w=await lead.openWorld(width);
    const p=w.page;
    try{
      await typeIn(p,lead.box(p),"5.25");
      await cut(p,/\/leadgen\/offers$/);
      await lead.create(p).click();
      await wasStored(p,"Create Offer");
      const warning=(await words(p)).includes(lost);
      const t=await lead.press(w,lead.box(p),"5.25","");
      check("Create Offer again",[warning,t.made.length,t.stored],[true,1,5.25]);
    }finally{await w.close();}
  },60_000);
});
