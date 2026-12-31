import { describe } from "vitest";
import { EDITOR } from "./helpers/t39-stage";
import { inRow, LONG, nameBox, picture, row as ruleRow, settle, until } from "./helpers/dyn-t249";
import { cancel, WINDOW } from "./helpers/dyn-t289";
import { world302 } from "./helpers/dyn-t302";
import { measure, plantAll, top } from "./helpers/dyn-t290";
import { isOpen, release, save } from "./helpers/dyn-t128-page";
import { mark, ruleWorld, typeKeys } from "./helpers/dyn-t275-number";
import { filled, saveAt } from "./helpers/dyn-t303";
import { tab } from "./helpers/dyn-t356";
import { alerts, idle, open, press, shared, testRow, verify, type Trial } from "./helpers/dyn-t445-cases";

const widths=[390,1280] as const;
const version=(t:Trial)=>t.p.locator("#lg-frr-variant");
const rules=/\/variants\/[^/]+\/rules$/;
const panels=/\/dyn\/r6-p16\/scr-funnel-offer-rules\?.*only=intro/;
const variantId=(w:Trial["w"])=>String(w.s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnel_rules r ON r.variant_id=v.id WHERE r.public_id=?").get(w.winter).public_id);

shared(9,row=>{
  row(18,"Pick Quote, Funnel and Variant, check leave prompt",async t=>{
    const prompted=await t.p.evaluate(`(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented})()`);
    verify(!prompted,prompted,"no unsaved auction after navigation");
  });
  row(21,"Edit Winter at priority zero",async t=>{
    await t.h.edit("Winter");
    const words=await t.p.locator(WINDOW).innerText();
    const priority=t.p.locator("#lg-frr-priority");
    const zero=await priority.inputValue();
    await priority.fill("-1"); await press(t); await idle(t);
    const why=await alerts(t);
    verify(zero==="0" && /lowest first/i.test(words) && !/1\s*=\s*highest/i.test(words)
      && /^Priority\b/i.test(why.trim()) && !/region_rules|priority:/i.test(why.replace(/^Priority:/,"")),
      [zero,words,why],"Priority, Lowest first, refusal starts Priority without internal path");
  });
  row(19,"Longest Offer rules list and selectors",async t=>{
    await top(t.p); await picture(t.p,"T445-pickers");
    const issues=await measure(t.p,"offer-rules");
    verify(!issues.length,issues,"T290 selector measurements");
  });
  row(23,"Reload without repicking",async t=>{
    const before=await version(t).inputValue();
    await t.p.reload(); await idle(t);
    const after=await version(t).inputValue();
    verify(before && before===after && await ruleRow(t.p,"Winter").isVisible(),after,"same version "+before+" and Winter");
  });
},w=>w.there({priority:0}));

describe("piece 10",()=>{
  for(const width of widths) {
    for(const empty of ["funnels","variants"]) testRow(2,"Pick quote with no "+empty,width,async()=>{
      const w=await world302();
      try {
        const p=await w.s.open(width,width===390?844:900);
        await p.route(/\/quotes\/[^/]+\/funnels$/,async r=>{
          const body=await w.s.send("GET","/quotes/"+w.quote+"/funnels");
          await r.fulfill({json:{...body,items:empty==="funnels"?[]:body.items.map((f:object)=>({...f,variants:[]}))}});
        });
        await p.goto(EDITOR+"/admin/leadgen/auction/"+w.auction+"/edit?tab=rules&screen=scr-funnel-offer-rules");
        await p.locator("#lg-frr-quote").selectOption(w.quote); await p.waitForLoadState("networkidle");
        if(empty==="variants") await p.locator("#lg-frr-funnel").selectOption({label:"Fresh start"});
        const msg=await p.locator("#lg-frr-root").innerText();
        verify(new RegExp("no "+empty+"?\\b","i").test(msg) && !/pick a quote, funnel/i.test(msg),msg,"nothing to pick yet for "+empty);
      } finally {await w.close();}
    });
    testRow(2,"Withhold Split and In the funnel, Retry after 15 seconds",width,async()=>{
      const t=await open(width);
      let resume!:()=>void;
      const hold=new Promise<void>(done=>{resume=done;});
      try {
        const v=await version(t).inputValue();
        await version(t).selectOption("");
        await t.p.route(panels,async r=>{await hold; await r.abort().catch(()=>{});});
        await version(t).selectOption(v);
        const retry=t.p.locator("[data-look-retry]:visible");
        const waiting=await t.p.getByText("Loading…",{exact:true}).filter({visible:true}).count();
        const n=await until(t.p,()=>retry.count(),x=>x>=2,16_000);
        verify(waiting>=2 && n>=2,[waiting,n],"both panels change from Loading to Not loaded with Retry");
        resume(); await t.p.unroute(panels);
        await retry.first().click(); await retry.first().click(); await idle(t);
        verify(!await retry.count(),await retry.count(),"both panels recovered");
      } finally {resume();await t.w.close();}
    });
    testRow(19,"Plant T290 selector design faults",width,async()=>{
      const t=await open(width);
      try {await top(t.p);const missed=await plantAll(t.p,width);verify(!missed.length,missed,"all selector faults detected");}
      finally {await t.w.close();}
    });
  }
});

shared(11,row=>{
  row(19,"Switch versions while list is pending",async t=>{
    let releaseRead!:()=>void;
    const wait=new Promise<void>(r=>{releaseRead=r;});
    await t.p.route(rules,async r=>{await wait;await r.fallback();},{times:1});
    try {
      await version(t).selectOption({label:"B"}); await settle(t.p);
      const text=await t.p.locator("#lg-frr-root").innerText();
      verify(/loading/i.test(text) && !await ruleRow(t.p,"Winter").isVisible(),text,"Loading in place of old list");
    } finally {releaseRead(); await idle(t);}
  });
  row(19,"Disable a row removed before reply, scroll back quickly",async t=>{
    await version(t).selectOption({label:"A"}); await idle(t);
    let finish!:()=>void;
    const wait=new Promise<void>(r=>{finish=r;});
    await t.p.route(/\/rules\/[^/]+$/,async r=>{await wait;await r.fulfill({status:412,json:{error:"changed"}});},{times:1});
    try {
      await inRow(t.p,"Winter","Disable").click();
      const path=t.h.log.find(e=>rules.test(e.path))!.path;
      await t.w.s.ask(path+"/"+t.w.winter,{method:"DELETE"});
      await inRow(t.p,LONG,"Duplicate").click();
      await until(t.p,()=>ruleRow(t.p,"Winter").isVisible(),x=>!x);
      await t.p.mouse.wheel(0,3000);
    } finally {finish();}
    await idle(t);
    const msg=await alerts(t);
    const seen=await t.p.locator("[role=alert]:visible").evaluateAll(nodes=>nodes.some(e=>{
      const b=e.getBoundingClientRect();
      return [b.top+2,b.bottom-2].every(y=>e.contains(e.ownerDocument.elementFromPoint(b.x+b.width/2,y)));
    }));
    verify(seen && /changed|another window|deleted/i.test(msg),[seen,msg],"refusal in sight below sticky header");
  });
},async w=>{
  await w.s.send("POST","/variants/"+variantId(w)+"/fork",{arm:{share_bp:5000,start:true}});
  for(let i=0;i<24;i++) await w.make("Long row "+i,"eligibility",i+5);
});

describe("piece 12",()=>{
  for(const width of widths) {
    testRow(22,"Open first, Cancel, open Winter, release first questions last",width,async()=>{
      const w=await world302();
      let releaseFirst!:()=>void;
      const held=new Promise<void>(r=>{releaseFirst=r;});
      try {
        const p=await w.s.open(width,width===390?844:900);
        await p.goto(EDITOR+"/admin/leadgen/auction/"+w.auction+"/edit?tab=rules&screen=scr-funnel-offer-rules");
        await p.locator("#lg-frr-quote").selectOption(w.quote);await p.waitForLoadState("networkidle");
        await p.locator("#lg-frr-funnel").selectOption({label:"Fresh start"});
        let reads=0;
        await p.route(/\/rule-fields$/,async r=>{if(++reads<=2) await held;await r.fallback();});
        await p.locator("#lg-frr-variant").selectOption({label:"A"});
        await inRow(p,LONG,"Edit").click();await nameBox(p).waitFor();
        await until(p,()=>reads,n=>n>=2,3000);
        await cancel(p); await inRow(p,"Winter","Edit").click();
        await until(p,()=>p.locator("#lg-frr-cond-mount").innerText(),s=>s.includes("Add condition"),3000);
        releaseFirst(); await p.waitForLoadState("networkidle");
        const raw=await p.locator("#lg-frr-cond-out").inputValue();
        const count=await p.locator('[aria-label="Field"]:visible').count();
        verify(reads>=2 && !count && !raw.includes("winter") && await nameBox(p).inputValue()==="Winter",
          [reads,raw,count],"Winter still has no conditions");
      } finally {releaseFirst();await w.close();}
    });
    for(const stored of [0,-3]) testRow(1,"Rename stored "+stored+" in alternate editor, set zero and 101",width,async()=>{
      const w=await world302();
      try {
        w.s.db.prepare("UPDATE leadgen_funnel_rules SET priority=? WHERE public_id=?").run(stored,w.winter);
        const p=await w.s.open(width,width===390?844:900);
        await p.goto(EDITOR+"/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?quote_id="+w.quote+"&variant="+variantId(w)+"&rule="+w.winter);
        const form=p.locator("#p16-rule"), order=form.locator("[name=priority]"), name=form.locator("[name=rule_name]");
        await name.fill(LONG+" again");
        const seen=[];
        for(const n of [stored,101,0]){
          if(n!==stored)await order.fill(String(n));
          const button=form.getByRole("button",{name:"Save rule",exact:true});
          if(await button.isEnabled()) {
            await Promise.all([p.waitForEvent("load",{timeout:15000}),button.click()]);
          }
          await p.waitForLoadState("networkidle");
          seen.push([w.one(w.winter)?.rule_name,w.one(w.winter)?.priority]);
        }
        await p.reload();
        verify(seen.every(([s,n],i)=>s===LONG+" again"&&n===[stored,101,0][i])&&await order.inputValue()==="0",seen,"rename preserves old value, 101 and 0 reload");
      } finally {await w.close();}
    });
  }
});

describe("piece 13",()=>{
  for(const width of widths) {
    for(const draft of ["1,299",""]) testRow(12,"Save, type "+(draft||"an empty multiplier")+" before answer",width,async()=>{
      const w=await ruleWorld(width);
      try {
        const p=w.page;
        const box=await mark(p,"multiplier");
        await typeKeys(p,box,"2");
        w.hold=true;
        await save(p);
        const held=await until(p,()=>w.held.length,n=>n===1,3000);
        await typeKeys(p,box,draft);
        release(w); await p.waitForLoadState("networkidle"); await settle(p);
        const openNow=await isOpen(p);
        verify(held && openNow && await (await mark(p,"multiplier")).inputValue()===draft,
          [held,openNow,w.rules()[0]?.value_multiplier],"earlier Save leaves the exact newer text in Edit rule");
      } finally {release(w);await w.close();}
    });
    testRow(12,"Save negative ambiguous FB multiplier",width,async()=>{
      const w=await ruleWorld(width);
      try {
        const p=w.page, before=w.writes.length;
        await typeKeys(p,await mark(p,"multiplier"),"-1,299"); await save(p); await settle(p);
        const text=await p.locator("[data-qr-modal-error]:visible,[role=alert]:visible,.lg-qr-error:visible").allInnerTexts();
        verify(w.writes.length===before && await isOpen(p) && text.join("").trim() && !/-1\.299|-1299/.test(text.join(" ")),
          text,"local refusal without invalid negative suggestions");
      } finally {await w.close();}
    });
    testRow(24,"Compare auction and quote Edit rule actions",width,async()=>{
      const t=await open(width);
      let auction:string[]=[];
      try {
        await t.h.edit(LONG);
        auction=(await t.p.locator(WINDOW+" .toolbar button:visible").allInnerTexts()).map(s=>s.trim());
        await picture(t.p,"T445-auction-edit");
      } finally {await t.w.close();}
      const w=await ruleWorld(width,{long:true});
      try {
        const p=w.page;
        const quote=(await p.locator(".lg-qr-modal-foot button:visible").allInnerTexts()).map(s=>s.trim());
        await picture(p,"T445-quote-edit");
        verify(auction.join("|")==="Save rule|Cancel|Delete" && quote.join("|")===auction.join("|"),
          {auction,quote},"Save rule, Cancel, Delete in both Edit windows");
      } finally {await w.close();}
    });
  }
});

describe("piece 14",()=>{
  for(const width of widths) {
    testRow(20,"Who gets it, region order -1, Save",width,async()=>{
      const w=await world302();
      try {
        const p=await w.s.open(width,width===390?844:900);
        await p.goto(EDITOR+"/admin/leadgen/offers/"+w.offers.long+"/edit");
        await filled(p); await tab(p,"Who gets it");
        await p.locator("#lg-region-add").click();
        const country=p.locator('[data-region-input="country"]:visible').last();
        const state=p.locator('[data-region-input="state"]:visible').last();
        if(await country.isVisible()) await country.selectOption({index:1});
        else if(await state.isVisible()) await state.selectOption({index:1});
        else await p.locator('[data-region-input="text"]:visible').last().fill("90210");
        await p.locator("[data-region-add]:visible").last().click();
        const input=p.locator("[data-rule-field=priority]:visible").last();
        const caption=await input.getAttribute("aria-label");
        await input.fill("-1");await saveAt(p).click();await p.waitForLoadState("networkidle");
        const errors=(await p.locator('[role=alert]:visible,.form-error:visible,.alert-error:visible').allInnerTexts()).join(" ");
        await picture(p,"T445-region-refusal");
        verify(caption==="Evaluation order" && /Evaluation order:.*whole number/i.test(errors)
          && !/region_rules|\bpriority\b/i.test(errors),[caption,errors],"Evaluation order on the box and at the start of the refusal");
      } finally {await w.close();}
    });

    testRow(26,"Create Acme rule, Edit, Save changes untouched",width,async()=>{
      const w=await world302();
      try {
        const {s}=w;
        const placement=(await s.send("GET","/offers/"+w.offers.long)).placements[0].id;
        const auction=await s.send("POST","/auctions",{auction_name:"Walk",quote_id:s.rowId("leadgen_quotes",w.quote),auction_type:"static"});
        const path="/auctions/"+auction.public_id;
        await s.send("PUT",path+"/offers",{offers:[{offer_placement_id:placement}]});
        const share=(await s.send("GET",path+"/buckets")).items[0].shares[0].public_id;
        const p=await s.open(width,width===390?844:900);
        await p.goto(EDITOR+"/admin/leadgen/auction/"+auction.public_id+"/edit");
        await p.locator("[data-bucket-edit]").first().click();
        await p.locator("#lg-bk-form [data-bk-share-open]").first().click();
        await p.waitForURL(url=>url.searchParams.get("share")===share);
        await p.locator("#lg-a-share-add-rule").click();
        await p.locator('[data-chips-for="lg-r-level"] [data-insp-option="carrier"]').click();
        await p.locator('[data-chips-for="lg-r-action"] [data-insp-option="exclude"]').click();
        await p.locator("#lg-r-company-input").fill("Acme");
        await p.locator("#lg-r-company-input").press("Enter");
        await p.locator("#lg-r-from-offer").selectOption({label:"Any offer"});
        await p.locator("#lg-r-enabled").uncheck();
        await p.locator("#lg-r-priority").fill("1");
        const button=p.locator("#lg-a-rule-add");
        await Promise.all([p.waitForEvent("load"),button.click()]);
        await p.locator("[data-edit-rule]").first().click();
        await p.locator("#lg-r-priority").waitFor();
        const writes:string[]=[];
        p.on("request",r=>{if(r.method()!=="GET" && /\/rules\b/.test(r.url()))writes.push(r.method()+" "+r.url());});
        if(await button.isEnabled())await button.click();
        await p.waitForLoadState("networkidle");
        verify(!writes.length,writes,"zero rule writes on unchanged Save changes");
      } finally {await w.close();}
    });
  }
});
