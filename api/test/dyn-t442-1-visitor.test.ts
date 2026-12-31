import { readFileSync } from "node:fs";
import { afterAll, describe, it } from "vitest";
import { buildSummaryLines } from "../src/public/leadgen/dynamic/l9/client/summary";
import { closeBrowser, emailQuestion, FOUR_PLAN, go, plansOnly, startShop, text, type Obj } from "./helpers/dyn-t74-shop";
import { design, only, panel, shoot } from "./helpers/dyn-t238-shop";
import { check, report, type Results } from "./helpers/dyn-t442-result";

afterAll(closeBrowser);
describe("piece 9",()=>{
  it("T442.3-18 P08:R7-324",()=>{
    const discount=(pattern?:string)=>{
      const args=[{currency:{display:"USD",rate:1,decimals:2}},FOUR_PLAN,{cents:1999,crossed:2499,savingPct:20},
        pattern ? {texts:{discount_line:pattern}} : {}] as unknown as Parameters<typeof buildSummaryLines>;
      const part=buildSummaryLines(...args).find(([a])=>a!=="save" && a.kind==="discount")?.[0];
      return part && part!=="save" ? part.amount : "";
    };
    const seen=[discount(),discount("Special −{amount}"),discount("Special ({amount})")];
    if(seen.join("|")!=="-$5.00|−$5.00|($5.00)") throw Error("Render default and saved discounts → saw "+seen.join(", ")+" expected -$5.00, −$5.00, ($5.00)");
  });
  it("T442.3-20 P06:R8-185 timer style bindings",()=>{
    const map=JSON.parse(readFileSync(new URL("../src/public/leadgen/look/map/part-timer.json",import.meta.url),"utf8")) as Obj[];
    const missing=["format","before","under","background","colour","separator","size"].filter(key=>!map.some(r=>{
      const path="props.dyn.timer_face."+key;
      return (r.binding.path===path || r.binding.owns?.includes(path)) && r.look.length>0;
    }));
    if(missing.length) throw Error("Read Timer look bindings → missing "+missing.join(", ")+" expected all seven face settings linked");
  });
});

// T82's two screens and running sale. Keep one published snapshot for the editor and visitor.
async function setup(shop:Awaited<ReturnType<typeof startShop>>,face:Obj={format:"mmss",separator:"colon",size:"small"}){
  const q=await shop.quote("North");
  const products=[4,12,1].map(n=>({...FOUR_PLAN,key:"new_"+n,name:n+"-Week",provider_ref:"price_week"+n,
    ...(n!==4 && {renews_into:"new_4"}),interval:{unit:"week",count:n},period:{unit:"week",count:n}}));
  const offer=await shop.offer("Club",products);
  const email=await shop.screen("Email",[text("intro","Email"),emailQuestion,go("next")]);
  const pay=await shop.screen("Pay",[text("details","Pay"),go("forward")]);
  const thanks=await shop.screen("Thanks",[text("end","Thanks"),go("finish")]);
  await shop.lay(q,email,[pay,thanks]);
  await shop.timers(q,[{id:"t1",label:"Sale",start:pay.ref,seconds:600}]);
  const timer={type:"Timer",question_id:"sale",props:{timer_id:"t1",dyn:{timer_face:face}}};
  const components=[
    {type:"Stack",question_id:"bar",props:{dyn:{stick:{to:"top"}}},children:[timer,go("forward","GET MY PLAN")]},
    text("details","Choose a plan"),
    {type:"Checkout",question_id:"buy",props:{source:{offer:offer.id},mode:"buy",show:plansOnly,plans_look:"cards",price_shown:"total"}},
    ...Array.from({length:12},(_,i)=>text("terms_"+i,"Membership terms and conditions ".repeat(5)))
  ];
  await shop.send("PATCH","/sections/"+pay.id,{content_json:{components}});
  return {q,pay};
}

for(const width of [390,1280] as const) describe("piece 10",()=>{
  const rows:Results={};
  let run:Promise<void>|undefined;
  const measure=()=>run??=(async()=>{
    const shop=await startShop();
    try{
      const {q,pay}=await setup(shop);
      const editor=await shop.editor(width,{runtime:true}), p=editor.page;
      await editor.open(pay.ref,q.ref);
      const canvas=p.frameLocator("#lg-studio-canvas-frame").locator("#lg-studio-canvas-render");
      await canvas.waitFor();
      await canvas.getByText("4-Week",{exact:false}).first().waitFor();
      const preview=await canvas.innerText();
      check(rows,"plans","Open Checkout preview",preview.slice(0,200),"1-Week, 4-Week and 12-Week",[1,4,12].every(n=>preview.includes(n+"-Week")));
      await editor.layer(/Plan cards|Checkout/i); await editor.tab("Content");
      await only(p,["After","Plans","Plan cards","Order"],false);
      const drag=panel(p).getByText("Drag to reorder",{exact:true}).filter({visible:true}).first();
      const found=await drag.isVisible();
      check(rows,"drag","Open Order",found,"Drag to reorder",found);
      check(rows,"plans","Open Order",found,"editable order",found);
      if(found){
        await drag.click();
        const tr=panel(p).locator("tr[data-plan-key][draggable=true]:visible");
        const handles=await tr.evaluateAll((items:any[])=>items.map(row=>[...row.querySelectorAll("svg,[aria-label*=drag i],[class*=handle i],[title*=drag i]")].some((e:any)=>{
          const s=e.ownerDocument.defaultView.getComputedStyle(e);
          return e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0 && s.visibility!=="hidden" &&
            (e.matches("svg") || /[⠿⠇☰⋮≡⠶]/.test(e.textContent) || s.backgroundImage!=="none" || !!e.querySelector("svg"));
        })));
        check(rows,"drag","Choose Drag to reorder",handles,"visible handle on all three rows",handles.length===3&&handles.every(Boolean));
        await shoot(p,"T442-order",width);
        const designIssues=await design(p,"Order");
        check(rows,"design","Inspect Order",designIssues,"CMS design",!designIssues.length);
        if(await tr.count()===3){
          await tr.last().dragTo(tr.first());
          const order=await tr.allInnerTexts();
          check(rows,"plans","Drag 1-Week first",order,"1-Week first",!!order[0]?.includes("1-Week"));
          if(order[0]?.includes("1-Week")){
            const status=await editor.save();
            await editor.open(pay.ref,q.ref);
            await canvas.waitFor();
            await canvas.getByText("4-Week",{exact:false}).first().waitFor();
            const saved=await canvas.innerText();
            check(rows,"plans","Save and reopen",saved.slice(0,180),"1-Week before 4-Week",status===200&&saved.includes("1-Week")&&saved.indexOf("1-Week")<saved.indexOf("4-Week"));
          }
        }else check(rows,"plans","Inspect order",await tr.count(),"three editable rows",false);
      }
      shop.live(q);
      const v=await shop.visitor(q,width);
      try {
        await v.typeInto("q_email",v.email); await v.press("Continue");
        const card=(n:number)=>v.page.getByRole("radio",{name:new RegExp(n+"-Week")}).filter({visible:true}).first();
        await card(4).waitFor();
        const hasChip=()=>card(4).getByText("Balanced commitment",{exact:true}).isVisible();
        const before=await hasChip();
        await card(12).click(); await card(1).click();
        const after=await hasChip();
        check(rows,"plans","Tap 12-Week then 1-Week",[before,after],"Balanced commitment appears on 4-Week after taps",!before&&after);
      }finally{await v.close();}
    }finally{await shop.close();}
  })();
  it("T442.1-6 S0:DRAG-SAYS-NOTHING "+width,async()=>{await measure();report(rows,"drag");},120000);
  it("T442.3-19 P06:R7-019 "+width,async()=>{await measure();report(rows,"plans");},120000);
  it("T442.3 design Plan cards "+width,async()=>{await measure();report(rows,"design");},120000);
});

for(const width of [390,1280] as const) describe("piece 11",()=>{
  it("T442.3-17 P08:R7-085 "+width,async()=>{
    const shop=await startShop();
    try{
      const {q}=await setup(shop); shop.live(q);
      const v=await shop.visitor(q,width);
      try{
        await v.typeInto("q_email",v.email);await v.press("Continue");
        const p=v.page, timer=p.locator("[data-lg-timer]:visible").first(), action=p.getByText("GET MY PLAN",{exact:true}).first();
        await timer.waitFor();await action.waitFor();
        const rows:Results={};
        for(const y of [0,400]){
          await p.evaluate("window.scrollTo(0,"+y+")");
          const a=await timer.boundingBox(), b=await action.boundingBox(), digits=await timer.innerText();
          const scroll=Number(await p.evaluate("window.scrollY"));
          check(rows,"bar","Scroll to "+y,{digits,a,b,scroll},"pinned MM : SS beside GET MY PLAN within top 96px",
            !!a && !!b && (!y||scroll>0) && /\d\s*\d\s*:\s*\d\s*\d/.test(digits) && !/minutes|seconds/i.test(digits) &&
            Math.min(a.y,b.y)>=0 && Math.max(a.y+a.height,b.y+b.height)<=96 && a.x+a.width<=b.x+1 &&
            Math.abs(a.y+a.height/2-b.y-b.height/2)<=8 && b.x+b.width<=width+1);
        }
        report(rows,"bar");
      }finally{await v.close();}
    }finally{await shop.close();}
  },120000);
  for(const format of ["mmss","hmmss","minutes"]) it("T442.3-20 P06:R8-185 "+format+" "+width,async()=>{
    const shop=await startShop();
    try{
      const face={before:"Membership ends in",under:"Time remaining",format,separator:format==="mmss"?"colon":"words",size:"large",colour:"accent",background:"#ffffff"};
      const {q,pay}=await setup(shop,face);shop.live(q);
      const v=await shop.visitor(q,width);
      try{
        await v.typeInto("q_email",v.email);await v.press("Continue");
        const clock=v.page.locator("[data-lg-timer]:visible").first();
        await clock.waitFor();
        const words=await clock.innerText(),rows:Results={};
        const style=await clock.evaluate((e:any)=>{
          const digits=e.querySelector("[data-lg-timer-digits]"), css=e.ownerDocument.defaultView.getComputedStyle(digits);
          return [css.color,css.fontSize,e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor];
        });
        check(rows,"face","Display "+format,{words,style},"both labels, matching units, large coloured digits on a background",
          words.includes(face.before)&&words.includes(face.under)&&
          (format==="mmss"?/\d\s*:\s*\d/.test(words):format==="minutes"?/minutes/i.test(words)&&!/seconds/i.test(words):/hours.*minutes.*seconds/is.test(words)) &&
          parseFloat(style[1])>=24 && style[0]!==style[2] && style[2]!=="rgba(0, 0, 0, 0)");
        report(rows,"face");
      }finally{await v.close();}
      const editor=await shop.editor(width,{runtime:true});
      await editor.open(pay.ref,q.ref);await editor.layer(/Timer/);await editor.tab("Style");
      await shoot(editor.page,"T442-timer-"+format,width);
      const issues=await design(editor.page,"Timer");
      if(issues.length)throw Error("Open Timer Style → "+issues.join(" | ")+" expected CMS design");
    }finally{await shop.close();}
  },120000);
});
