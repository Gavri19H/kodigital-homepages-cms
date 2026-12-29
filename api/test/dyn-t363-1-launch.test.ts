import {describe} from "vitest";
import {toSites,open, save, set, shown, LINE, type Rig} from "./helpers/dyn-t234-rig";
import {startTrial, press, toStatus, status, type Trial} from "./helpers/dyn-t260";
import {Checks, id, line, raw, REFUSED, LOST, row, saves, widths, visible} from "./helpers/dyn-t363-rows";
const taken="Address taken. Choose another.", archive="Not archived. Turn off all sites first.";
const attempts:[string,number,object,string,string][]=[
  ["north",400,{error:"Validation failed",fields:{duplicate_slug:"slug 'north' is already used on site east"}},taken,"Validation failed"],
  ["",400,{error:"Validation failed",fields:{root_conflict:"Another enabled root on site east"}},taken,"Validation failed"],
  ["bad.address",400,{error:"invalid slug",fields:{slug:"must be lowercase letters, digits, and hyphens (/^[a-z0-9-]+$/)"}}, "Not saved. Use small letters, digits and hyphens.","invalid slug"],
  ["dyn",400,{error:"The address “dyn” is reserved. Choose another one."},"Reserved address. Choose another.","is reserved"],
  ["north-east",409,{error:"Member cover is archived. Reactivate it first (Funnels list → ⋮ → Reactivate), then turn it on."},"Funnel archived. Copy your changes before reloading.","Reactivate it first"],
  ["east-2",422,{error:raw},REFUSED,raw],
];
const here=(r:Rig)=>visible(r.page,"[data-site-id]").filter({hasText:/East/}).first();
async function attempt(c:Checks,r:Rig,[address,code,json,want,secret]:typeof attempts[number]){
  const before=r.stored("East"), label="Save East "+(address||"root");
  await set(r.page,"East",{address});
  r.w.kit.rule.refuse=q=>q.method==="PUT"&&q.path.includes("/activation/")?Response.json(json,{status:code}):null;
  try{
    const sent=await save(r,"East",{once:true});
    c.is(label+" answer",sent.map(s=>s.status),[code]);
    await line(c,r.page,here(r),label,want,secret);
    c.is(label+" stored",r.stored("East"),before);
    c.is(label+" typed",(await shown(r.page,"East")).address,address);
  }finally{r.w.kit.rule.refuse=null;}
}
async function archived(c:Checks,t:Trial){
  const r=t.r,p=r.page,old=status(r);
  await toStatus(t);
  const pending=press(t,"Archived");
  await p.locator("dialog[open]").filter({hasText:"Archive this funnel?"}).getByRole("button",{name:"Archive",exact:true}).click();
  await pending;
  c.is("Archive answer",r.sent.at(-1)?.status,409);
  c.is("Archive stored",status(r),old);
  await line(c,p,p.locator('[aria-label="Funnel status"]').locator(".."),"Archive live",archive,"Turn it off there first");
}
function launch(title:string,width:number,what:string,go:(c:Checks,r:Rig,t:Trial)=>Promise<void>){
  row(title,width,what,async c=>{
    const t=await startTrial(what,width);
    try{await go(c,t.r,t);}finally{await t.r.close();}
  });
}
describe("piece 1",()=>{
  for(const width of widths){
    launch(id(1),width,"East refusals",async(c,r)=>{
      for(const a of attempts) await c.try(a[3],()=>attempt(c,r,a));
      await r.refuse(true);
      await set(r.page,"East",{address:"blocked"});
      await save(r,"East",{once:true});
      c.is("Publish blocked",await r.page.getByText("Not published. Fix the errors below.",{exact:true}).isVisible(),true);
    });
    launch(id(2),width,"Archive while East live",(c,r,t)=>archived(c,t));
    launch("T363-longest-launch-site",width,"East archived",async(c,r)=>{
      const longest:typeof attempts[number]=[...attempts[4]!];longest[0]="member-cover-health-insurance-application-2026";await attempt(c,r,longest);
      await c.design(r.page,"launch-site","[data-site-id][open]");
    });
    launch("T363-longest-launch-status",width,"Archive live",async(c,r,t)=>{
      await archived(c,t);
      await c.design(r.page,"launch-status",'.lg-qpanel.active[data-panel="activation"]');
    });
  }
});
describe("piece 2",()=>{
  for(const width of widths) for(const n of [1,2,3,4,5,6]){
    launch("T363-save-launch-"+n,width,saves[n]!,async(c,r,t)=>{
      const p=r.page,address="east-member-coverage";
      if(n===1){await attempt(c,r,attempts[5]!); await archived(c,t); return;}
      await set(p,"East",{address});
      if(n===5){
        await archived(c,t); await open(p,"East");
        c.is("Archive beside dirty East",(await shown(p,"East")).address,address);
        c.is("Archive stored East",r.stored("East").address,"join");return;
      }
      if(n===3)r.meanwhile("East",{address:"another"},()=>{});
      if(n===2)await r.cutNext();
      if(n===4){
        await here(r).locator("[data-save-activation]").evaluate((e:any)=>{e.click();e.click();});
        await rest(p);
        const confirm=p.getByRole("button",{name:"Publish anyway",exact:true}).filter({visible:true});
        if(await confirm.count()){await confirm.first().click();await rest(p);}
      }
      else await save(r,"East",{once:true});
      if(n===3){
        c.is("Save stale East",r.stored("East").address,"another");
        await line(c,p,here(r),"stale Save",LINE);
        c.is("Save stale typed",(await shown(p,"East")).address,address);return;
      }
      if(n===2){
        c.is("Cut stored East",r.stored("East").address,address);
        if(await p.getByText(LOST,{exact:false}).isVisible()){
          // Confirmation reads the site without another activation write.
          await here(r).locator("[data-save-activation]").click();await rest(p);
        }
        c.is("Confirmed after reading",await p.getByText(LOST,{exact:false}).filter({visible:true}).count(),0);
      }
      c.is("Save East writes",r.sent.filter(s=>s.path.includes("/activation/")&&s.status>=200&&s.status<300).length,1);
      c.is("Save East stored",r.stored("East").address,address);
      await r.reload();
      c.is("Reload East",(await shown(p,"East")).address,address);
      c.is("Reload West unchanged",r.stored("West").on,false);
      // Address and status belong to the quote. Neither is a part or a variant setting.
    });
  }
});
import {afterAll,beforeAll} from "vitest";
import {openPlace} from "./helpers/quote-tabs";
import {startSectionWindows} from "./helpers/section-answer-message";
import {place,openWindow,type as seconds,staysFor,close,save as saveTemplate,funnelOwn,type Kit} from "./helpers/dyn-t53-two";
import {deny,rest} from "./helpers/dyn-t363-rows";
import type {Page} from "playwright";
const topSave=async(p:Page)=>{await p.locator("#lg-variant-save").click();await rest(p);};
const warning=/Unsaved changes in |Unsaved: /;
async function warn(c:Checks,p:Page,both:boolean){
  const at=p.getByText(warning).filter({visible:true});
  c.is("Top Save warning",await at.count(),1);
  if(await at.count()){
    c.is("Warning ink",await at.first().evaluate((e:any)=>(globalThis as any).getComputedStyle(e).color),"rgb(138, 90, 0)");
    c.is("Warning names Launch",/Activation|Sites|Launch/.test(await at.first().innerText()),true);
    if(both)c.is("Refusal first",await p.locator("body").innerText().then(t=>t.includes(REFUSED)&&t.indexOf(REFUSED)<t.search(warning)),true);
  }
}
async function shortMessages(p:Page){
  await openPlace(p,"templates");
  for(const sel of ["[data-template-view=settings]","[data-insp-screen=part-defaults]",'[data-insp-tab-btn="Short messages"]']){
    const at=visible(p,sel);if(await at.count())await at.first().click();
  }
  const box=visible(p,'[data-insp-control$="short-messages/stays-for"] input').first();
  return box;
}
async function changeTemplates(p:Page){
  const box=await shortMessages(p);
  await box.fill("5");await box.press("Tab");return box;
}
async function together(c:Checks,r:Rig,both:boolean,design=false){
  const p=r.page;
  await set(p,"East",{address:"member-coverage"});
  const box=await changeTemplates(p);
  if(both){
    const done=await deny(p);
    try{await topSave(p);}finally{c.is("Templates refused",await done(),1);}
    await line(c,p,p.locator("body"),"Save templates",REFUSED);
    c.is("Template draft",await box.inputValue(),"5");
    await warn(c,p,true);
  }
  await topSave(p);await warn(c,p,false);
  if(design)await c.design(p,"save-bar",".lg-editor-head");
  await toSites(p);await open(p,"East");
  c.is("Launch draft",(await shown(p,"East")).address,"member-coverage");
  await save(r,"East",{once:true});
  c.is("Panel saved",r.stored("East").address,"member-coverage");
  c.is("Cleared warning",await p.getByText(warning).filter({visible:true}).count(),0);
  c.is("Saved.",await p.getByText("Saved.",{exact:true}).filter({visible:true}).count(),1);
}
describe("piece 9",()=>{
  for(const width of widths){
    launch(id(11),width,"Templates and Launch",(c,r)=>together(c,r,false));
    launch(id(12),width,"Both at once",(c,r)=>together(c,r,true));
    launch("T363-longest-save-bar",width,"Save then panel Save",(c,r)=>together(c,r,true,true));
  }
});
describe("piece 10",()=>{
  let kit:Kit;
  beforeAll(async()=>{kit=await startSectionWindows();},60000);
  afterAll(()=>kit?.close());
  for(const width of widths)for(const n of [1,2,3,4,5,6]){
    row("T363-save-tpl-"+n,width,saves[n]!,async c=>{
      const at=await place(kit,undefined,{bare:true}),w=await openWindow(kit,at,"funnel","first",undefined,width);
      try{
        const old=await funnelOwn(kit,at);
        await seconds(w,"5");
        if(n===1){
          const done=await deny(w.page);
          try{await saveTemplate(w);}finally{c.is("Templates Save",await done(),1);}
          await line(c,w.page,w.page.locator("body"),"Save templates",REFUSED);
          c.is("Typed",await staysFor(w),"5");
          c.is("Stored",await funnelOwn(kit,at),old);
        }
        if(n===2){
          await w.page.route(/\/api\/admin\/leadgen\//,r=>r.request().method()==="GET"?r.fallback():r.abort("failed"));
          await saveTemplate(w);
          await line(c,w.page,w.page.locator("body"),"No answer",LOST);
          c.is("Kept",await staysFor(w),"5");
          await w.page.unroute(/\/api\/admin\/leadgen\//);
        }
        if(n===3){
          const second=await openWindow(kit,at,"funnel","second",w,width);
          await seconds(second,"6");await saveTemplate(second);
          const other=await funnelOwn(kit,at);
          await saveTemplate(w);
          c.is("Second window",await funnelOwn(kit,at),other);
          c.is("Copy my change",await staysFor(w),"5");return;
        }
        if(n===5){
          await openPlace(w.page,"activation");await shortMessages(w.page);
          c.is("Still typed",await staysFor(w),"5");
          c.is("Unsent",await funnelOwn(kit,at),old);return;
        }
        const from=w.sent.length;
        await saveTemplate(w,n===4?"spot":"once");
        c.is("Saved once",w.sent.slice(from).filter(q=>q.status>=200&&q.status<300).length,1);
        const again=await openWindow(kit,at,"funnel","after Save",w,width);
        c.is("Reload",await staysFor(again),"5");
      }finally{await close(w);}
    });
  }
});
import {inWorld,js,openTab,scan} from "./helpers/dyn-t127-page";
import {again,namedSteps,flip} from "./helpers/dyn-t344-steps";
describe("piece 11",()=>{
  for(const width of widths)for(const [screen,view] of [["tpl-look","Look"],["tpl-steps","Style"]] as const){
    row("T363-longest-"+screen,width,"Named steps "+view,async c=>{
      await inWorld(width,{},async(w,p)=>{
        await namedSteps(w,true);await again(w);
        await openTab(p,view);await scan(p);await js(p,"T127.place()");
        await js(p,"innerWidth > 900 || T127.place()?.scrollIntoView({block:'start'})");
        await p.mouse.move(2,2);
        await c.design(p,screen,"[data-t127=place]");
      });
    });
    row(id(12),width,"Refused on "+view,async c=>{
      await inWorld(width,{},async(w,p)=>{
        await namedSteps(w,true);await again(w);await flip(w,0);await openTab(p,view);
        const done=await deny(p);
        try{await topSave(p);}finally{c.is(view+" Save",await done(),1);}
        await line(c,p,p.locator("body"),view,REFUSED);
      });
    });
  }
});

