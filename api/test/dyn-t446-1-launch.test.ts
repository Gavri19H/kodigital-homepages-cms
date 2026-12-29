import {beforeAll,afterAll,describe,it} from "vitest";
import {startTrial} from "./helpers/dyn-t260";
import {answer} from "./helpers/dyn-t272-kinds";
import {settle} from "./helpers/dyn-t249";
import {broken,versions,pressFix,read,landed,publish,toCheck,errors,warned,launch,WARN,rowFaults} from "./helpers/dyn-t342-a-launch";
import {judge} from "./helpers/cms-design";
import {title,verify,short} from "./helpers/dyn-t446-rows";
import type {Page} from "playwright";

const root="#lg-preflight-panel";
const design=async(p:Page)=>(await judge(p,{root})).map(f=>f.rule+" "+f.says);
const say=(p:Page,path:string)=>p.locator('[data-problem-path="'+path+'"]');
const check="activation.check.";
const rare=[
  ["rule_never_matches","The rule Members can never match because the answer it looks for is no longer available in this funnel.","rule|Members"],
  ["returning_link","The link to Plans only works when Remember progress is on for this funnel and returning visitors.","link|progress|Plans"],
  ["popup_never_opens","The pop-up Welcome is stored but there is no button or answer which opens it in the funnel.","pop.up|Welcome"],
  ["raw_code","This screen uses a value that is not known to the page and visitors see the code instead.","code|value"],
  ["lost_partner_field","The partner Acme expects a field that is no longer sent when the visitor finishes the funnel.","partner|Acme|field"],
  ["nothing_after_payment","There is nothing for visitors to do after they have paid for their order on this screen.","pa(y|id)|checkout"],
  ["email_before_checkout","There is no question that asks visitors for their email address before they reach the checkout.","email"],
  ["jump_past_routing","This button jumps over a rule that should move the visitor to a different funnel when they continue.","rule|jump|routing"],
  ["jump_to_skipped","The Jump button opens a screen which these visitors might not see because a rule hides it.","skip|jump|hidden"],
  ["lead_condition","A condition on this lead field cannot be met because the answer it uses has been removed.","lead|condition|rule"],
  ["deleted_question","A question used in the rule has been deleted from the funnel and is no longer available here.","question|deleted"],
  ["payment_keys","Checkout offer has no payment keys (Club): visitors the split sends to it cannot pay.","Club|key"]
] as const;

for(const width of [390,1280]){
  describe("piece 5",()=>{
    it(title(1,width),()=>launch("launch-errors",title(1),width,async(t:any)=>{
      await broken(t,true);await t.r.reload();await toCheck(t);
      const initial=await read(t.p),on=await publish(t),refused=await read(t.p);
      const faults:string[]=[];
      for(const [name,v] of [["Open check",initial],["Publish",refused]] as const){
        const lines=v.rows.map((r:any)=>r.text);
        if(!lines.some((s:string)=>/version B/i.test(s)&&/auction/i.test(s))||on)faults.push(name+" "+JSON.stringify(lines));
      }
      verify("Expected B auction before and after refusal",faults);
    }),100000);
    it(title(2,width),()=>launch("launch-errors",title(2),width,async(t:any)=>{
      const b=await broken(t,true),a=await broken(t,false),bad:string[]=[];
      await t.r.reload();await toCheck(t);
      for(const stage of ["Open check","Publish"]){
        if(stage==="Publish"&&await publish(t))bad.push("published");
        const v=await read(t.p);
        for(const x of [a,b]){
          const row=v.rows.find((r:any)=>/auction/i.test(r.text)&&r.text.includes("Version "+x.label));
          if(row?.links.filter((l:any)=>l.text==="Fix ›").length!==1)bad.push(stage+" missing "+x.label+" Fix › among "+v.rows.map((r:any)=>r.text));
        }
        if(!/2 errors/i.test(await t.p.locator("body").innerText()))bad.push(stage+" expected 2 errors");
        bad.push(...rowFaults(v,()=>false,undefined).map((f:any)=>f.says));
      }
      for(const x of [a,b]){
        const row=(await read(t.p)).rows.find((r:any)=>/auction/i.test(r.text)&&r.text.includes("Version "+x.label));
        if(row?.links.length){await pressFix(t.p,row);await landed(t,"Fix",x);await toCheck(t);}
      }
      verify("Both auctions broken, expected A and B together",bad);
    }),100000);
    it(title(14,width),()=>launch("launch-errors",title(14),width,async(t:any)=>{
      const v=await broken(t,false);await publish(t);
      const row=(await read(t.p)).rows.find((r:any)=>/auction/i.test(r.text));
      if(!row)throw Error("Publish showed no auction row, expected Fix ›");
      await pressFix(t.p,row);await landed(t,"Fix",v);
      const box=t.p.locator("#lg-auction-id");
      const text=await box.evaluate((e:any)=>[e.selectedOptions[0]?.text,e.parentElement.innerText,e.getAttribute("aria-label")].join(" "));
      verify("Fix → Auction expected a gone auction message",/gone|missing|no longer|deleted|not found|unavailable/i.test(text)?[]:["saw "+text]);
    }),100000);
  });

  describe("piece 6",()=>{
    let t:any,p:Page,overlap:string,lander:string;
    const results=new Map<number,string[]>();
    beforeAll(async()=>{
      const trial=await startTrial("T446 Launch",width);
      p=trial.r.page;t={p,r:trial.r,wrong:trial.faults,width,screen:"launch-errors",name:"Checks"};
      const v=versions(t)[0];
      overlap="activation.section_overlap."+v.public_id;lander=check+"lander_closed."+v.public_id;
      const problem=(path:string,message:string,fix_url="",severity="warning")=>({path,message,fix_url,severity,scope:"component"});
      const problems=[
        problem(overlap,"First way — 'One' is stored twice, on the shared page and the first page of this version.","","error"),
        problem(lander,answer(t.r).problems.find(x=>x.path.includes("lander_closed"))!.message),
        problem(check+"live_change.engine","This switches the page to the new page engine"),
        problem(check+"unavailable.partner","Partner check failed"),
        problem(check+"unavailable.payment","Payment check failed"),
        problem(check+"blank",""),problem(check+"unsafe","Bad address","javascript:void(0)"),
        problem(check+"safe","See details","https://example.org/details"),
        ...rare.map(([rule,msg])=>problem(check+rule+"."+v.public_id,msg))
      ];
      await errors(t,{blocks:[],problems});
      const measure=async(n:number,go:()=>Promise<string[]>)=>{
        try{results.set(n,await go());}catch(e){results.set(n,[String(e)]);}
      };
      const words=async(path:string)=>(await say(p,path).locator("[data-check-said]").allTextContents()).join(" ").trim();
      await measure(15,async()=>{
        const text=await p.locator(root).innerText();
        return /page engine/i.test(text)?["saw internal page engine line, expected no engine claim"]:[];
      });
      await measure(19,async()=>{
        const bad:string[]=[],unique=new Set<string>();
        for(const [rule,,meaning] of rare){
          const s=await words(check+rule+"."+v.public_id);
          if(!short(s)||!new RegExp(meaning,"i").test(s)||unique.has(s))bad.push(rule+" saw "+JSON.stringify(s));
          unique.add(s);
        }
        return bad.concat(await design(p));
      });
      await measure(11,async()=>{
        const line=await words(lander);
        const db=t.r.w.kit.database;
        db.exec("UPDATE leadgen_funnel_variants SET lander_enabled=1");
        const result=await t.r.w.kit.send("GET","/quotes/"+t.r.w.id+"/activation");
        const message=result.activation_preflight.problems.find((r:any)=>r.path.includes("lander_closed"))?.message??"";
        if(!/Show it/.test(message)||!/As a pop-up/.test(message)||!/Opening lander/i.test(message)||!/Screens/.test(message)||!/Settings/.test(message)||/Funnel settings|Enable opening lander/i.test(message))
          return ["expected Screens → Settings → Opening lander, Show it and As a pop-up, saw "+message];
        return short(line)&&/lander/i.test(line)&&!/Enable opening lander|Funnel settings/i.test(line)?[]:["expected current Opening lander words, saw "+line];
      });
      await measure(10,async()=>{
        const bad:string[]=[];
        for(const path of [lander,...rare.slice(0,2).map(([k])=>check+k+"."+v.public_id)]){
          const fix=say(p,path).getByText("Fix ›",{exact:true});
          if(!await fix.count()){bad.push(path+" no Fix ›");continue;}
          await fix.click();await settle(p);
          const place=await p.evaluate(`(() => {const e=document.activeElement;return e===document.body?"":e.closest("details,section,[role=dialog],form")?.innerText||e.outerHTML;})()`);
          const match=path===lander?/Opening lander|lg-lander/i:path.includes("rule")?/rule|Members|Audience/i:/link|progress|Plans/i;
          if(!match.test(String(place)))bad.push(path+" Fix opened "+String(place).slice(0,90));
          await toCheck(t);
        }
        return bad;
      });
      await measure(9,async()=>{
        const bad:string[]=[];
        const text=await p.locator(root).innerText();
        if(/8 passed/i.test(text))bad.push("8 passed with failed partner");
        for(const k of ["partner","payment"]){
          const s=await words(check+"unavailable."+k);
          if(!s.toLowerCase().includes(k))bad.push(k+" failed, saw "+s);
        }
        if(await say(p,check+"blank").count()&&!await words(check+"blank"))bad.push("empty row");
        const links=await p.locator(root+" a[href]").evaluateAll((a:any[])=>a.map(e=>e.getAttribute("href")));
        if(!links.includes("https://example.org/details")||links.some((s:string)=>! /^(https?:\/\/|\/(?!\/)|[?#])/i.test(s)))bad.push("expected http or page links, saw "+links);
        const line=await words(overlap);
        if(!/page 2/i.test(line))bad.push("expected page 2, saw "+line);
        const fix=say(p,overlap).locator("button");
        if(!await fix.count())bad.push("no overlap Fix button");
        else{
          await fix.press("Enter");await settle(p);
          if(!await p.evaluate('!!document.activeElement.closest("[data-page-card]")'))bad.push("Enter left focus outside page card");
        }
        return bad;
      });
    },100000);
    afterAll(()=>t?.r.close());
    for(const n of [9,10,11,15,19])it(title(n,width),()=>{
      verify("Publish → open check, expected named short lines and working fixes",results.get(n)??["no reading"]);
    });
  });
  describe("piece 7",()=>{
    it(title(16,width),()=>launch("launch-check",title(16),width,async(t:any)=>{
      await warned(t);
      const chip=t.p.locator("[data-publish-warnings]").first();
      const look=await chip.evaluate((e:any)=>({text:e.textContent,ink:(globalThis as any).getComputedStyle(e).color}));
      verify("Funnel menu expected warning colour "+WARN,/warning/i.test(look.text)&&look.ink===WARN?[]:[JSON.stringify(look)]);
    }),100000);
  });
}
