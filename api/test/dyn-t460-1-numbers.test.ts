import { describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { check, cases, widths, step } from "./helpers/dyn-t460-cases";
import { judge, picture } from "./helpers/cms-design";
import { openWorld, typeIn, saveButton } from "./helpers/dyn-t244-offer";
import { field, pressRule, pressSave, ruleWorld, startRate, typeKeys } from "./helpers/dyn-t275-number";
import * as lead from "./helpers/dyn-t270";
import * as create from "./helpers/dyn-t265-lead";
import { lab, unfoldAll, visible } from "./helpers/dyn-t239";
import { saveSection } from "./helpers/dyn-look-section-save";
import { openEditor, style, vis, world, quiet } from "./helpers/dyn-t308-page";
import { EDITOR, hit, named, open, rest, world as setup, lost, refused, older, together, trial, type Row, type World } from "./helpers/dyn-t325";

const design=async(p:Page,at:Locator,name:string)=>{
  await at.evaluate((e:any)=>(e.closest('[data-insp-control],.form-group,.lg-qr-field,label')??e.parentElement).setAttribute("data-t460-number",""));
  const findings=await judge(p as never,{root:"[data-t460-number]"});
  await picture(p as never,"t460-"+name);
  return findings;
};
const priceCases=["29,99","1.299,00","2,499.00"," 29,99 "];
const refusedPrices=["1,299","12,50,00","$29.99","12,34.56","1.000","29.999","-5","90071992547410"];
const price=[29.99,1299,2499,29.99];
const whole=async(box:Locator,typed:string,count:number,before:unknown,after:unknown)=>{
  const seen=await box.evaluate((e:any)=>{
    const b=e.getBoundingClientRect();
    return [...e.ownerDocument.querySelectorAll('[role=alert],.form-error,[data-error],.field-error,small,span')]
      .filter((x:any)=>x.checkVisibility()&&x.offsetWidth&&Math.abs(x.getBoundingClientRect().top-b.bottom)<60&&/whole|integer|no decimals/i.test(x.innerText))
      .map((x:any)=>x.innerText);
  });
  check(!count&&JSON.stringify(before)===JSON.stringify(after)&&seen.length,"Type "+typed+" and Save",{count,seen,after},"a whole number sentence by the box and no write");
};
describe("piece 3",()=>{
 for(const width of widths){
  const row=(n:number,what:string,run:()=>Promise<void>)=>it(cases[n]+" "+what+" "+width,()=>step(what,run),150000);
  row(12,"empty number > incomplete > leave",async()=>{
    const w=await world(["part-grid"],width===390);
    try{
      const one=w.parts.get("part-grid")!, p=await openEditor(w.s,one,width);
      await style(p,one.q);
      const empty=vis(p,'input[type=number]:enabled').filter({visible:true});
      const at=await empty.evaluateAll((es:any[])=>es.findIndex(e=>e.value===""));
      check(at>=0,"Grid Style",await empty.count(),"an empty number box");
      const box=empty.nth(at), save=p.locator("#lg-section-save");
      for(const typed of ["-","1e"]){
        await box.click();await box.press("ControlOrMeta+A");await p.keyboard.type(typed);
        await quiet(p);
        const state=await box.evaluate((e:any)=>({bad:e.validity.badInput,v:e.value,why:e.parentElement.innerText}));
        const leave=await p.evaluate(`(()=>{const e=new Event('beforeunload',{cancelable:true});return !window.dispatchEvent(e)})()`);
        check((state.bad||state.v===typed)&&(/enter|number|must/i.test(state.why)||await save.isEnabled())&&leave,"Type "+typed,{state,leave,save:await save.isEnabled()},"visible help or Save on, and a departure warning");
        await box.press("ControlOrMeta+A");await box.press("Backspace");
      }
    }finally{await w.close()}
  });
  row(17,"Priority > 1,5",async()=>{
    const w=await ruleWorld(width);
    try{
      const box=w.page.locator("[data-qr-modal-priority]"), before=w.rules();
      await typeKeys(w.page,box,"1,5");
      await whole(box,"1,5",await pressRule(w),before,w.rules());
      const faults=await design(w.page,box,"priority");
      check(!faults.length,"Priority",faults,"approved controls and line");
    }finally{await w.close()}
  });
  row(17,"Decimals > 0,2",async()=>{
    const w=await openWorld(width);
    try{
      await startRate(w);
      const box=field(w.page,"Decimals"), before=await w.stored();
      await typeKeys(w.page,box,"0,2");
      await whole(box,"0,2",await pressSave(w),before,await w.stored());
      const faults=await design(w.page,box,"decimals");
      check(!faults.length,"Decimals",faults,"approved controls and line");
    }finally{await w.close()}
  });
  for(const kind of ["bid","click","multiplier"] as const)row(kind==="multiplier"?13:15,"Lead "+kind,async()=>{
    const l=await lead.openLead(width), p=l.page;
    const find=async()=>{
      if(kind==="bid")return lead.cardBox(p);
      await lead.showPartner(l);
      const click=await lead.clickBox(l);
      return kind==="click"?click:p.locator('input[name=clickout_meta_value_multiplier], [data-insp-control$="/value-multiplier"] input').filter({visible:true}).first();
    };
    try{
      const faults=await design(p,await find(),"lead-"+kind);
      if(kind!=="bid")await lead.showCard(l);
      const multi=kind==="multiplier";
      for(const typed of multi?["0,8","0,01","100","0,009","100,01","1,2,3"]:[...priceCases,...refusedPrices]){
        const i=priceCases.indexOf(typed), amount=multi?Number(typed.replace(",",".")):price[i];
        const valid=multi?Number(amount)>=.01&&Number(amount)<=100:i>=0;
        const at=await find(), n=l.sent.length;
        await typeIn(p,at,typed);
        await at.press("Tab");
        if(await saveButton(p).isEnabled())await saveButton(p).click();
        await rest(p as never);
        if(!valid){
          check(l.sent.length===n&&await at.isVisible()&&await at.evaluate((e:any)=>/enter|amount|decimal|at least|at most|between|more than|must|less than|use |number|or less|or more/i.test(e.closest("[data-insp-control],.form-group")?.innerText??e.parentElement.innerText)),"Save "+typed,l.sent.slice(n),"refused by the box");
        }else{
          const db=await lead.stored(l);
          check(l.sent.length===n+1&&(multi||(kind==="click"?db.click:db.price)===amount),"Save "+typed,{db,count:l.sent.length-n},"one write of "+amount);
        }
        await lead.reload(l);
        if(valid){
          const again=await (await find()).inputValue();
          check(Number(again)===amount,"Reopen "+typed,again,String(amount));
          if(kind!=="bid")await lead.showCard(l);
        }
      }
      check(!faults.length,"Lead "+kind,faults,"approved input design");
    }finally{await l.close()}
  });
  row(15,"new lead > Fixed price",async()=>{
    const w=await create.openWorld(width);
    try{
      for(const [i,typed] of priceCases.entries()){
        if(i)await create.fresh(w,i===1);
        const at=create.box(w.page);await typeIn(w.page,at,typed);
        const bad=create.madeFaults(await create.press(w,at,typed,""),price[i]!);
        check(!bad.length,"Create "+typed,bad,"stored "+price[i]);
      }
    }finally{await w.close()}
  });
 }
});
const ruleId=(w:World)=>w.rows("SELECT public_id FROM leadgen_funnel_rules WHERE rule_name = 'Redirect test'")[0]?.public_id;
const redirect:Row={
 name:"Redirect %",tables:["leadgen_funnel_rules"],
 url:w=>EDITOR+"/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?quote_id="+w.q.id+"&variant="+w.q.variant+"&rule="+ruleId(w),
 ready:async p=>p.locator("#p16-rule [name=redirect_pct]").waitFor(),
 reset:async w=>{
   const base="/variants/"+w.q.variant+"/rules";
   if(ruleId(w))return w.s.send("PATCH",base+"/"+ruleId(w),{redirect_pct:20});
   const id=w.rows("SELECT id FROM leadgen_offers WHERE offer_name='Acme'")[0]!.id;
   await w.s.send("PATCH","/offers/"+w.rows("SELECT public_id FROM leadgen_offers WHERE id=?",id)[0]!.public_id,{banner_url_template:"https://goal.example/start"});
   return w.s.send("POST",base,{rule_type:"redirect_direct_offer",rule_name:"Redirect test",priority:2,status:"active",match_mode:"all",conditions_json:{groups:[]},target_offer_id:id,redirect_pct:20,redirect_show_seconds:5,redirect_display:"banner"});
 },
 place:"[role=status], [role=alert]",last:/^Save rule$/,
 press:p=>hit(p.locator("#p16-rule"),/^Save rule$/),
 type:async(p,n)=>{const field=p.locator("#p16-rule [name=redirect_pct]");await typeKeys(p as never,field as never,(10+n)+",5");return field},
 there:w=>w.s.send("PATCH","/variants/"+w.q.variant+"/rules/"+ruleId(w),{redirect_pct:68.25}),
};
describe("piece 4",()=>{
 const room=lab();
 for(const width of widths){
  it(cases[14]+" second rules page "+width,()=>step("Redirect % > Save rule",async()=>{
    const w=await setup();
    try{
      await redirect.reset!(w);
      const {p}=await open(w,width,redirect.url(w));await redirect.ready(p,w);
      const box=p.locator("#p16-rule [name=redirect_pct]");
      const bad=await design(p as never,box as never,"redirect");
      for(const typed of ["0,8","12,50","99.99"]){
        await typeKeys(p as never,box as never,typed); await redirect.press(p,1,w);await rest(p);
        const db=w.rows("SELECT redirect_pct FROM leadgen_funnel_rules WHERE public_id=?",ruleId(w))[0]!;
        check(db.redirect_pct===Number(typed.replace(",",".")),"Save "+typed,db,"stored percentage");
        await p.goto(redirect.url(w));await redirect.ready(p,w);
        check(Number(await box.inputValue())===db.redirect_pct,"Reopen",await box.inputValue(),"same percentage");
      }
      check(!bad.length,"Rule input",bad,"approved input design");
    }finally{await w.close()}
  }),150000);
  for(const [what,test] of [["refused",refused],["lost reply and retry",lost],["other window",older],["double press",together]] as const)
    it(cases[14]+" "+what+" "+width,()=>step(what,async()=>{
      const w=await setup();try{await redirect.reset!(w);await trial(what,async(add,run)=>{await test(w,width,redirect,add,run)})}finally{await w.close()}
    }),150000);
  for(const [tab,selector] of [["Offers","[data-static-bid]"],["Settings","#lg-s-floor-value"]] as const)
    it(cases[15]+" auction "+tab+" "+width,()=>step("Auction > "+tab,async()=>{
      const w=await setup();
      try{
        const url=EDITOR+"/admin/leadgen/auction/"+w.auction+"/edit";
        const {p}=await open(w,width,url);
        const show=async()=>{await named(p,tab).last().click();await rest(p)};
        await show();
        const at=p.locator(selector).filter({visible:true}).first();
        const bad=await design(p as never,at as never,"auction-"+tab);
        for(const [i,typed] of priceCases.entries()){
          if(tab==="Settings")await p.locator("#lg-s-floor-type").evaluate((e:any)=>{if(e.value!=="absolute_bid"){e.value="absolute_bid";e.dispatchEvent(new Event("change",{bubbles:true}))}});
          await typeIn(p as never,at as never,typed);await hit(p,/^Save$/);await rest(p);
          await p.goto(url);await rest(p);await show();
          check(Number(await at.inputValue())===price[i],"Save "+typed,await at.inputValue(),"reopened "+price[i]);
        }
        check(!bad.length,"Auction "+tab,bad,"approved price design");
      }finally{await w.close()}
    }),150000);
  it(cases[15]+" add-on old price "+width,()=>step("Add-on > Old price",async()=>{
    const p=await room.pick(width,"part-addon-offer","Content");
    try{
      await unfoldAll(p);
      const box=visible(p,"[data-l9-compare-at]").first();
      const bad=await design(p as never,box as never,"addon");
      for(const [i,typed] of priceCases.entries()){
        await typeIn(p as never,box as never,typed);await saveSection(p as never);
        await room.pick(width,"part-addon-offer","Content",p);await unfoldAll(p);
        check(Number(await box.inputValue())===price[i],"Save "+typed,await box.inputValue(),"reopened "+price[i]);
      }
      check(!bad.length,"Old price",bad,"approved price design");
    }finally{await p.close()}
  }),150000);
  it(cases[16]+" payout "+width,()=>step("Listicles > Create an Offer > Payout",async()=>{
    const w=await setup();
    try{
      const path=EDITOR+"/admin/listicles/offers", {p}=await open(w,width,path);
      for(const [i,typed] of priceCases.entries()){
        await p.locator("[data-open-offer-modal]:visible").first().click();
        const name="Partner payout "+width+" "+i;
        for(const [id,v] of Object.entries({name,provider:"Partner",activity:"travel",vertical:"flights","url-template":"https://track.acme.example/c?cid={clickid}&geo={country}"}))await p.locator("#offer-"+id).fill(v);
        await p.locator("#offer-tracking-method").selectOption("s2s_postback");
        await p.locator("#offer-payout-method").selectOption("in_site");await p.locator("#offer-payout-currency").selectOption("USD");
        const at=p.locator("#offer-payout-value");
        const bad=await design(p as never,at as never,"payout");
        await typeIn(p as never,at as never,typed);await p.locator("#offer-modal-save").click();await rest(p);
        const seen=w.rows("SELECT payout_value FROM listicle_offers WHERE offer_name=?",name);
        check(seen.length===1&&seen[0]?.payout_value===price[i],"Create "+typed,seen,"stored "+price[i]);
        check(!bad.length,"Payout",bad,"approved price design");await p.goto(path);
      }
    }finally{await w.close()}
  }),150000);
 }
});
