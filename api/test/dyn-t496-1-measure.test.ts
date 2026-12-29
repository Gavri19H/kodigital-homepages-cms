import { it, expect } from "vitest";
import { editor, visitor } from "./helpers/t41-stage";
import { world } from "./helpers/dyn-t226-page";
import { Row, setup } from "./helpers/dyn-t309-table";
import { area, show, unfoldAll } from "./helpers/dyn-t239";
import { settle } from "./helpers/dyn-t247-pieces";
import { alone, openVisitor } from "./helpers/dyn-t335-same";
import { openEditor, canvas, visit, phone } from "./helpers/dyn-t308-page";
import { piece } from "./helpers/dyn-t347-page";

for(const part of ["addon-offer","choice"]) it("measure "+part,async()=>{
  const w=await world(["part-"+part]);
  try{
    const f=await setup(w,part),p=await editor(w.s,390);
    p.on("pageerror",e=>console.log("measure page error",e.message));
    p.on("console",e=>{if(e.type()==="error") console.log("measure console",e.text().slice(0,250))});
    const r=new Row(w,part,{task:"T321",name:part,parts:[part],slug:"",keepToastPosition:true,async run(){},
      prepare(_,body){delete body.content_json.components[1].look}},f,p);
    await r.start();
    await show(p,part==="choice"?"Style":"Content");await unfoldAll(p);await settle(p);
    const inspect=async()=>console.log("measure",JSON.stringify(await area(p).evaluate((root:any,part)=>{
      const entry=root.querySelector('[data-insp-entry="part-'+part+'"]');
      const field=entry.querySelector('[data-insp-control$="/exact-card-height"]');
      const slot=entry.querySelector('[data-insp-widget-slot="checkout"]');
      const view=slot?.addonView;
      const dom=(n:any)=>[n.tagName,n.className,n.getAttribute("data-insp-control"),n.hidden,n.getBoundingClientRect().width,getComputedStyle(n).display];
      const parents=[];for(let n=field;n&&n!==entry;n=n.parentElement)parents.push(dom(n));
      return {words:entry.innerText.slice(0,310),parents,field:field?.outerHTML.slice(0,980),keys:view?.keys,source:slot?.addonSource?.value,
        choices:view?.sources?.offers?.map((o:any)=>[o.id,o.products.map((i:any)=>[i.key,i.addon])]),failed:view?.failed,
        switches:entry.querySelector('[data-addon-switches]')?.outerHTML.slice(0,750),checked:entry.querySelectorAll('[data-addon-switches] input:checked').length};
    },part)));
    await inspect();
    if(part==="addon-offer")for(const name of ["This add-on","One of several"]){
      await area(p).getByText(name,{exact:true}).filter({visible:true}).first().click({timeout:2500});await settle(p);await inspect();
      const c=(await r.save(false)).content_json.components[1];console.log("measure stored",JSON.stringify([c.props.products,c.previousAddons]));
      await show(p,"Content");await unfoldAll(p);await settle(p);await inspect();
    }
  }finally{await w.close()}
},60000);
it("measure contact",()=>alone("part-contact",async(w,one)=>{
  const path="/sections/"+one.id;
  const {content_json}=await w.s.send("GET",path);
  content_json.components[1].props.dyn.group_look.look="label_above";
  await w.s.send("PATCH",path,{content_json});
  const p=await openEditor(w.s,one,390),v=await openVisitor(w,390);
  await visit(v,one,390);await canvas(p,one,"Phone");
  for(const page of [v,p.frameLocator(phone)]){
    console.log("measure contact",JSON.stringify(await page.locator('.lg-stack input.lg-input:visible').first().evaluate((e:any)=>{
      const out=[];
      for(let n=e;n&&out.length<8;n=n.parentElement){
        const c=n.ownerDocument.defaultView.getComputedStyle(n);
        out.push([n.className,n.getAttribute("style"),c.width,c.display,c.alignItems,c.gridTemplateColumns,c.flexDirection]);
      }
      return out;
    })));
  }
}),60000);
for(const width of [390,1280])piece(8,width,["picture"],row=>row(14,"picture","measure picture",async({p})=>{
  console.log("measure picture",width, JSON.stringify(await p.locator('[data-ai-upload]:visible').first().evaluate((button:any)=>{
    const describe=(e:any)=>{
      const c=getComputedStyle(e),b=e.getBoundingClientRect();
      return [e.className,b.x,b.y,b.width,c.width,c.padding,c.borderWidth,c.margin,c.gap,c.flex,c.boxSizing,c.fontSize];
    };
    const out=[];
    for(let n=button.parentElement;n&&out.length<5;n=n.parentElement)out.push([describe(n),[...n.children].filter((k:any)=>k.getBoundingClientRect().width).map(describe).slice(0,5)]);
    return out;
  })));
}));
it("measure phone slot",async()=>{
  const w=await world(["part-text"]);
  try{
    const f=w.parts.get("part-text")!;
    await w.s.send("PUT","/funnels/"+f.funnel+"/frame",{frame_config_json:{progress:{position:"above_unit",style:"bar"},mobile:{progress_position:"in_card"}}});
    const p=await visitor(w.s,f.slug,390,{still:true});
    const slot=p.locator(".lg-frame-slot > .lg-frame-progress");
    console.log("measure phone",await p.evaluate(`(()=>{const b=document.querySelector(".lg-frame-progress");return [b?.className,b?.parentElement.className,document.querySelector(".lg-frame")?.className,getComputedStyle(document.querySelector("#lg-funnel-root")).getPropertyValue("--lg-bp-mobile-max")]})()`));
    await expect.poll(()=>slot.count()).toBe(1);
    await p.setViewportSize({width:1280,height:900});
    await expect.poll(()=>slot.count()).toBe(0);
  }finally{await w.close()}
},60000);
import {start} from "./helpers/dyn-t422-panel";
it("measure answer list",async()=>{
 const r=await start("choice",390,c=>{c.choices=Array.from({length:40},(_,i)=>i<2?c.choices[i]:{label:String(1980+i),value:"year_"+i,analytics_id:"year_"+i})});
 try{
   const l=r.root.locator("[data-choice-row]:visible").last();
   await l.evaluate((e:any)=>e.scrollIntoView({block:"end"}));
   await r.root.locator("#lg-choice-add:visible").click();
   console.log("measure answers",await l.evaluate((row:any)=>{
     const show=(e:any)=>[e.tagName,e.className,e.getAttribute("data-choice-cell"),Math.round(e.getBoundingClientRect().y),e.offsetHeight,e.clientHeight,e.scrollHeight,e.scrollTop,getComputedStyle(e).overflowY,e.open];
     const out=[];for(let n=row;n;n=n.parentElement)out.push(show(n));
     return JSON.stringify([out,[...row.children].map(show),[...row.querySelectorAll("button")].filter(b=>b.getClientRects().length).map(b=>[show(b),b.checkVisibility(),b.textContent.slice(0,24)])]);
   }));
   await r.root.locator('a[data-insp-view="part-answers-table"]:visible').first().click();await settle(r.p);await unfoldAll(r.p);await settle(r.p);
   console.log("measure table",await r.p.locator('[data-insp-entry=part-answers-table]:visible').first().evaluate((el:any)=>JSON.stringify([el.innerText.slice(-620),[...el.querySelectorAll("[data-l2=sets-rows]")].map(e=>[e.childElementCount,e.parentElement.hidden,e.parentElement.parentElement.innerText.slice(0,145)])])));
 }finally{await r.w.close()}
},90000);
