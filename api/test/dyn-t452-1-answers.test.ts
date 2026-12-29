import {describe,it} from "vitest";
import {world,panel} from "./helpers/dyn-t226-page";
import {editor} from "./helpers/t41-stage";
import {Row,setup} from "./helpers/dyn-t309-table";
import {setting} from "./helpers/dyn-t331-pieces";
import {line,pressAndHear,settle} from "./helpers/dyn-t247-pieces";
import {check,design} from "./helpers/dyn-t452-screen";

import type {Locator} from "playwright";
async function reveal(box:Locator) {
  await box.evaluate((e:any)=>{for(let a=e.parentElement;a;a=a.parentElement) if(a.tagName==="DETAILS") a.open=true;});
}
for(const [i,width] of [390,1280].entries()){
  describe("piece "+(18+i),()=>{
    it("T452.4-21 S0:REMOVE-OTHER-AND-PASTE "+width+"px",async()=>{
      const w=await world(["part-choice"]);
      try{
        const f=await setup(w,"choice"),p=await editor(w.s,width);
        const r=new Row(w,"choice",{...setting,prepare:undefined},f,p);
        const q=f.clean.content_json.components[1];
        const target=await w.s.section("Linked destination",[{type:"ContinueButton",question_id:"next",props:{label:"Continue"}}],{activity:"Sample",vertical:"Sample"});
        const answer=(value:string)=>({value,label:value,analytics_id:"size_"+value});
        q.choices=["small","big","medium"].map(answer);
        q.props={label:"Select the level of cover for this policy",auto_advance:false,
          other:{enabled:true,label:"Other",choices:["extra","retained"].map(answer)},
          dyn:{after_answer:{then:"go_to",go_to:{small:target,big:target}}}};
        await r.start(false);
        await p.locator('[data-outline-qid="'+f.q+'"] [data-outline-row]').first().click();
        await p.locator('[data-insp-entry=part-choice] [data-insp-tab-btn="Content"]:visible').first().click();
        // New sections cannot save destinations on Other rows. Exercise an
        // older dangling destination in the draft without sending an invalid seed.
        const links=()=>p.evaluate(()=>(globalThis as any).__LG_INSPECTOR__.studio.selected().props.dyn.after_answer.go_to);
        await p.evaluate(destination=>{
          (globalThis as any).__LG_INSPECTOR__.studio.selected().props.dyn.after_answer.go_to.extra=destination;
        },target);
        check("Before Remove",await links(),{small:target,big:target,extra:target});
        const other=p.locator("[data-other-remove]").first(),bulk=p.locator("[data-choice-bulk]").first();
        await reveal(other);
        await other.click();
        check("Remove Other → only ordinary links",await links(),{small:target,big:target});
        await reveal(bulk);
        await bulk.fill("Big = big\nMedium = medium\nNew = new");
        await p.locator("#lg-choice-bulk-apply").click();
        await settle(p);
        check("Paste → only the retained link",await links(),{big:target});
        const err=await pressAndHear(p,r.saveButton,r.mine,line(p,"Saved."));
        check("Remove Other, paste list, Save → Saved.",err,"");
        const part=(await f.read()).content_json.components[1];
        check("Remove extra + paste without small → only big link",part.props.dyn?.after_answer?.go_to,{big:target});
        check("Keep answer identity",part.choices[0].analytics_id,"size_big");
        check("Keep other answer",part.props.other.choices.map((a:any)=>a.value),["retained"]);
        check("Paste list → new answers",part.choices.map((a:any)=>a.value),["big","medium","new"]);
        await design(p,"other-paste",panel);
      } finally {await w.close();}
    },90000);
    it("T452.4-23 S0:STARS-TAKES-VALUE-OUT "+width+"px",async()=>{
      const w=await world(["part-rating"]);
      try{
        const f=await setup(w,"rating"),p=await editor(w.s,width);
        const r=new Row(w,"rating",{...setting,prepare:undefined},f,p);
        f.clean.content_json.components[1].props.stars=4;
        await r.start(false);
        const open=async()=>{
          await p.locator('[data-outline-qid="'+f.q+'"] [data-outline-row]').first().click();
          await p.locator('[data-insp-entry=part-rating] [data-insp-tab-btn=Content]:visible').first().click();
          const select=p.locator('[data-insp-control="part-rating/content/stars"] select').first();
          await reveal(select);
          return select;
        };
        await (await open()).selectOption("5");
        await r.save(false);
        check("Pick five → stored",(await f.read()).content_json.components[1].props.stars,5);
        const box=await open();
        check("Reopen Rating → shows five",await box.inputValue(),"5");
        await design(p,"rating-stars",panel);
      } finally {await w.close();}
    },90000);
  });
}
