import { describe } from "vitest";
import { API, button, next, words, type Page, type Locator } from "./helpers/t39-stage";
import { js, until, WINTER } from "./helpers/dyn-t128-page";
import { settle, line } from "./helpers/dyn-t255-pieces";
import { board, visible as shown, look, stage, type Visit, openName, typeOver, rename } from "./helpers/dyn-t255-page";
import { design } from "./helpers/dyn-t229-design";
import { visit } from "./helpers/dyn-t448-cases";

// T150 picker and target, T255 articles and activity.
const picker = "[data-template-menu]";
type Side = "East" | "West";
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const pages = (l: Locator) => visible(l, "[data-page-card]");
const target=(p:Page,side:Side)=>pages(col(p,side)).filter({
  has:visible(p,"[data-sec-chip] .lg-sc-name").filter({hasText:side==="East" ? /^Details$/ : /^Finish$/})
});
async function openPicker({p,width}:Visit,side:Side) {
  const card=target(p,side), number=visible(card,".lg-page-num");
  if (width===390) await number.tap();
  else await number.hover();
  await visible(card,"[data-add-section]").click();
  await visible(p,picker).waitFor();
  await settle(p);
}
const newSection=(p:Page)=>visible(p,picker).getByText(/^\+\s*New section$/i).filter({visible:true});
async function drawn(p: Page, name: string) {
  return pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(card =>
    [...card.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility())
      .map(e => e.querySelector(".lg-sc-name")?.innerText.trim())));
}
const tab = async (v: Visit, name: string) => {
  await shown(v.p, `${board} [data-insp-tab-btn="${name}"]`).click();
  await settle(v.p);
};
const nameEast = (v: Visit, name: string) => v.hereEast.send(async () => { await typeOver(v,"east",name); await v.p.keyboard.press("Enter"); });
const activity = (v: Visit) => (v.s.db.prepare("SELECT q.activity AS a FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id WHERE f.public_id = ?").get(v.west) as {a:string}).a;
const choice = (v: Visit) => shown(v.p, '[data-insp-control$="name/activity"]').first().locator("select");
async function refuse(v: Visit, name: string) {
  await v.there();
  await v.here.send(() => rename(v,name),true);
  const l = await until(v.p, () => look(v), x => x.lines, 2500);
  return l;
}
const guard = (p: Page) => js<boolean>(p, "!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))");
const long = "Walk challenge for the whole family over the winter holidays";
const variant = /\/variants\/[^/?]+(?:\?.*)?$/;
const add = (p:Page) => visible(col(p,"East"),"[data-add-page]").click();
const notices = (p:Page) => visible(p, '[role=alert],[role=status],#lg-quote-error,#lg-quote-ok').allInnerTexts();
const loan = (v:Visit) => v.s.section("Loan", [words("Loan",9),next(9)], {activity:"Loans",vertical:"Home"});
async function change(v:Visit) {
  await tab(v,"Name");
  await choice(v).selectOption({label:"Loans"});
  await button(v.p,"Save").click();
  await until(v.p,()=>activity(v),a=>a==="Loans",5000);
  await settle(v.p);
  await tab(v,"Funnel");
}
describe("piece 1", () => {
  visit([1,3,10],"refused West with another stored name",async(width,check)=>{
    const v=await stage(width), {p}=v;
    try {
      await v.load();
      const l=await refuse(v,"Autumn");
      await button(p,"Save").click();
      await settle(p);
      const messages=await notices(p);
      const header=await visible(p,".lg-editor-head [role=status],.lg-editor-head [role=alert],#lg-quote-error,#lg-quote-ok").allInnerTexts();
      check(1,"Save after conflict",{header,messages},"header names the open funnel name",header.some(s=>/name|rename|Autumn/i.test(s) && !/^Saved\.$/.test(s.trim())));
      const after=await look(v), asks=await guard(p);
      check(3,"Save then leave",{asks,name:after.shown.west},"guard and refused Autumn retained",l.lines===1 && asks && after.shown.west==="Autumn" && v.row(v.west).funnel_name==="Snow");
      await nameEast(v,long);
      await settle(p);
      await openName(v,"west");
      const oldBoard=await p.locator('[data-panel="builder"]').elementHandle();
      await p.keyboard.press("Escape");
      await p.waitForFunction(el=>!!el&&!el.isConnected,oldBoard,{timeout:10000});
      await settle(p);
      const snapshot=async()=>{
        const body=await visible(p,board).innerText();
        await visible(col(p,long),"[data-funnel-kebab]").click();
        const chip=await visible(p,'[data-menu-action="template"]').innerText();
        await visible(p,'[data-menu-action="funnel-settings"]').click();
        const title=await visible(p,"#lg-funnel-settings-title").innerText();
        await p.keyboard.press("Escape");
        return {body:body.replace(/\s+/g," "),title,chip};
      };
      const seen=await snapshot();
      await v.load();
      const stored=await snapshot();
      check(10,"Store East then Escape West",seen,"same routing, title and Template as reload "+JSON.stringify(stored),JSON.stringify(seen)===JSON.stringify(stored));
    } finally {await v.close();}
  });
  for(const end of ["Escape","Enter"]) visit([2],"finish rename with "+end,async(width,check)=>{
    const v=await stage(width),{p}=v;
    try {
      await v.load();
      await typeOver(v,"west",long);
      if(end==="Enter") await v.here.send(()=>p.keyboard.press(end));
      else await p.keyboard.press(end);
      await settle(p);
      const dirty=await until(p,()=>guard(p),x=>!x,2000);
      const stored=v.row(v.west).funnel_name;
      check(2,end,{dirty,stored},"no leave question and correct stored name",!dirty && stored===(end==="Enter"?long:"West"));
      await v.load();
      check(2,"Reload",(await look(v)).shown,"stored name",(await look(v)).shown.west===stored);
    } finally {await v.close();}
  });
  visit([4],"typing during page redraw",async(width,check)=>{
    const v=await stage(width),{p}=v;
    let free!:()=>void;
    const gate=new Promise<void>(r=>free=r);
    try {
      await v.load();
      let held=false;
      await p.route(variant,async route=>{
        if(route.request().method()!=="PUT")return route.fallback();
        held=true;
        await gate;
        await route.fallback();
      });
      await add(p);
      await until(p,()=>held,Boolean,2000);
      await typeOver(v,"west","Autumn");
      free();
      await until(p,()=>visible(col(p,"East"),"[data-page-card]:not([data-provisional])").count(),n=>n===3,5000);
      await settle(p);
      const l=await look(v);
      check(4,"+ Page, type Autumn, release PUT",{held,name:l.shown.west,cards:l.east.cards.length},"three cards and Autumn",held && l.shown.west==="Autumn" && l.east.cards.length===3);
    } finally {free();await v.close();}
  });
});

describe("piece 2",()=>{
  for(const failure of ["name","unconfirmed","silent"]) visit([failure==="name"?6:7],"activity renewal "+failure,async(width,check)=>{
    const v=await stage(width), {p}=v;
    let free!:()=>void;
    const gate=new Promise<void>(r=>free=r);
    try {
      await loan(v);
      await v.load();
      if(failure==="name") await refuse(v,"Autumn");
      else {
        await p.route(variant,r=>r.request().method()==="PUT"?r.fulfill({status:503,body:""}):r.fallback());
        await add(p);
        await visible(p,"[data-pages-retry]").waitFor();
      }
      let failed=0, recover=false;
      await p.route(u=>u.pathname===new URL(p.url()).pathname,async r=>{
        if(recover || r.request().method()!=="GET" || r.request().resourceType()!=="fetch") return r.fallback();
        failed++;
        if(failure==="silent") await gate;
        await r.fulfill({status:503,body:""}).catch(()=>{});
      });
      await change(v);
      const reload=button(p,"Reload");
      const seen=await until(p,()=>reload.count(),Boolean,failure==="silent"?15500:2000);
      const retry=visible(p,"[data-pages-retry] button");
      const usable=(l:Locator)=>l.evaluate((e:any)=>!e.closest("[inert]")&&!e.disabled && e.checkVisibility());
      const locked=!(await usable(visible(col(p,"East"),"[data-add-page]")));
      const id=failure==="name"?6:7;
      check(id,"Activity Loans then Funnel",{failed,seen,locked,lines:await notices(p)},"failed read offers Reload, stale board locked",activity(v)==="Loans" && failed && seen===1 && locked);
      if(id===7) check(7,"retry remains available",await retry.count(),"one working Try again",await retry.count()===1 && await usable(retry));
      recover=true;
      if(seen===1) {
        await reload.click();
        await until(p,()=>reload.count(),n=>!n,5000);
        await settle(p);
        if(id===6) {
          const state=await look(v);
          check(6,"Reload after refusal",state.shown,"Autumn still open for correction",state.shown.west==="Autumn" && await usable(visible(p,"[data-funnel-name]").last()));
          await openPicker(v,"East");
          check(6,"+ section after recovery",await visible(p,picker).innerText(),"Loans library",await visible(p,picker).getByText("Loan",{exact:true}).count()>0);
        }
      }
    } finally {free();await v.close();}
  });
});

describe("piece 3",()=>{
  visit([5],"known page refusals",async(width,check)=>{
    const v=await stage(width),{p}=v;
    try {
      await v.load();
      const cases=[
        [400,{error:"Validation failed",fields:{pages:"zebra"}},/content|section|check.*page/i],
        [400,{error:"Validation failed",fields:{engine:"zebra"}},/engine/i],
        [404,{error:"Not found"},/version|variant/i],
        [409,{error:"This would empty every page. Reload the board and try again."},/empty|erase|remove|missing/i]
      ] as const;
      let i=0;
      await p.route(variant,async r=>{
        if(r.request().method()!=="PUT")return r.fallback();
        const [status,json]=cases[i++]!;
        await r.fulfill({status,json});
      });
      const reasons=new Set<string>();
      for(const [status,json,re] of cases){
        await add(p);
        await until(p,()=>i,n=>n>reasons.size,2000);
        await settle(p);
        const alerts=await visible(col(p,"East"),"[role=alert]").allInnerTexts();
        const msg=alerts.join(" ");
        reasons.add(msg);
        check(5,"+ Page "+status+" "+JSON.stringify(json),alerts,"one plain reason "+re,alerts.length===1 && re.test(msg) && !/zebra|would_empty/.test(msg));
      }
      check(5,"four refusals",[...reasons],"four distinct reasons",i===4 && reasons.size===4);
    }finally{await v.close();}
  });

  for(const late of [true,false]) visit([late?9:11],late?"late section":"refused creation",async(width,check)=>{
    const v=await stage(width),{p,s}=v;
    const count=()=>s.db.prepare("SELECT id FROM leadgen_sections").all().length;
    let free!:()=>void, created="", attempts=0;
    const gate=new Promise<void>(r=>free=r);
    try {
      await v.load();
      const before=count();
      await p.route(u=>u.pathname===API+"/sections",async r=>{
        const req=r.request();
        if(req.method()!=="POST")return r.fallback();
        attempts++;
        if(!late && attempts===1)return r.fulfill({status:400,json:{error:"zebra",fields:{name:"zebra"}}});
        const res=await s.ask(API+"/sections",{method:"POST",body:req.postData()!,headers:await req.allHeaders()});
        const body=await res.text();
        created=JSON.parse(body).section_name;
        if(late) await gate;
        await r.fulfill({status:res.status,contentType:"application/json",body});
      });
      const press=async()=>{await openPicker(v,"East");await newSection(p).click();};
      await press();
      if(late){
        await until(p,()=>created,Boolean,4000);
        await p.route(variant,r=>r.fulfill({status:400,json:{error:"Validation failed"}}),{times:1});
        await add(p);
        await visible(p,"[data-pages-refusal]").waitFor();
        await add(p);
        await until(p,()=>visible(col(p,"East"),"[data-page-card]:not([data-provisional])").count(),n=>n===3,5000);
        free();
      }
      await until(p,()=>visible(col(p,"East"),"[role=alert]").count(),Boolean,2000);
      await settle(p);
      const text=await col(p,"East").innerText();
      if(late){
        const outside=await col(p,"East").evaluate((e:any)=>Array.from(e.querySelectorAll("[role=alert]"),(a:any)=>!a.closest("[data-funnel-body]") && a.innerText).filter(Boolean));
        check(9,"release created section after refused then stored page",{text,outside,created},"one Section created but not added above the scrolling body",count()===before+1 && created && outside.length===1 && /created|made|saved/i.test(String(outside)) && /not (added|placed)|couldn.t (add|place)/i.test(String(outside)) && !text.includes("Not saved.") && !(await drawn(p,"East")).flat().includes(created));
      } else {
        const msg="Not saved. Try again.";
        check(11,"New section refused",text,"one retry line at East, nothing created",count()===before && !text.includes("zebra") && await line(p,msg).count()===1 && await line(col(p,"East"),msg).count()===1);
        await press();
        const drawnAfter=await until(p,()=>drawn(p,"East"),a=>!!created && a.flat().includes(created),5000);
        check(11,"New section again",drawnAfter,"one created and placed",attempts===2 && count()===before+1 && drawnAfter.flat().filter(x=>x===created).length===1 && !await line(p,msg).count());
      }
    }finally{free();await v.close();}
  });
  visit([8],"boundary menu",async(width,check)=>{
    const v=await stage(width),{p}=v;
    try {
      await v.load();
      await visible(p,"[data-funnel-kebab]").last().click();
      const menu=visible(p,'[data-board-menu="funnel"]');
      check(8,"last funnel menu",await menu.innerText(),"no Move right",!await visible(menu,'[data-menu-action="move-right"]').count());
      const findings=await design(p,"last-funnel-"+width,width,{tabs:true,root:'[data-board-menu="funnel"]:not(.lg-hidden)',names:[WINTER]});
      check(8,"menu design",findings,"T229 measures clean",!findings.length);
    }finally{await v.close();}
  });
});
