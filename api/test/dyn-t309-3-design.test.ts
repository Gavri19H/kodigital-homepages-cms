import { afterAll, beforeAll, describe, it } from "vitest";
import { judge, labels, twice, picture, breakIt, noteBreak, type Region } from "./helpers/cms-design";
import { panel, phone, world, type World, type Tab } from "./helpers/dyn-t226-page";
import { editor, text } from "./helpers/t41-stage";
import { Row, setup, type Setting } from "./helpers/dyn-t309-table";
import { check, settle, toTop, dot, pressAndHear, line, withoutMessages } from "./helpers/dyn-t247-pieces";

const bar = [".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]","[data-preview-show]","#lg-section-save"];
const tabs=["Content","Style","Animation","Show when"];
const tabButtons=panel+" [data-insp-tab-btn]";
const canvas=".studio-cell-canvas", library=".studio-cell-library";
const control='[data-insp-control$="/side-by-side-with-the-next-part"]';
const setting:Setting={
  task:"T309.3",name:"Beside next part",slug:"side-by-side-with-the-next-part",parts:["card"],
  prepare(_,body) {
    const cs=body.content_json.components;
    cs[1].children=[text("within","Within")];
    if(!cs.some((c:{question_id:string})=>c.question_id==="beside")) cs.splice(2,0,text("beside","Beside"));
  },
  async run(){}
};
const paint = async(p:Tab,name:string,focus:string)=>{
  await p.locator(focus).filter({visible:true}).first().evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  await p.mouse.move(1,1); await settle(p);
  await picture(p as never,name);
};
async function layout(p:Tab) {
  return p.evaluate(({regions,bar})=>{
    const w=globalThis as any, d=w.document;
    const box=(css:string)=>{
      const e=[...d.querySelectorAll(css)].find((e:any)=>e.checkVisibility() && e.offsetHeight);
      if(!e) return null;
      const {x,y,right,bottom,width,height}=e.getBoundingClientRect();
      return {x,y,right,bottom,width,height,scroll:e.scrollTop};
    };
    const [left,mid,right]=regions.map(box), wide=w.innerWidth===1280;
    const cells=bar.map(css=>box("[data-studio-topbar] "+css));
    const full=cells.every(e=>e && e.x>=-1 && e.right<=w.innerWidth+1 && e.y>=-1 && e.bottom<=70 &&
      cells.every(f=>f && Math.min(e.bottom,f.bottom)>Math.max(e.y,f.y)));
    const ordered=left&&mid&&right&&(wide ?
      left.width===230 && right.width===270 && left.right<=mid.x+1 && mid.right<=right.x+1 :
      left.bottom<=mid.y+1 && mid.bottom<=right.y+1);
    const mobile=box('[data-canvas-switch=mobile][aria-pressed=true]');
    return ordered&&full&&mobile ? [] : [{left,mid,right,cells,mobile,scroll:w.scrollY}];
  },{regions:[library,canvas,panel],bar});
}
async function names(p:Tab,empty=false) {
  return p.locator(phone).evaluate((frame:any,empty)=>{
    const d=frame.contentDocument,w=frame.contentWindow;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().height;
    const tags=[...d.querySelectorAll(".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name,[data-t309-tag]")].filter(visible);
    const hits:string[]=[];
    const words=[...d.querySelectorAll("input,button,select,textarea")].filter(visible).map((e:any)=>e.getBoundingClientRect());
    const walker=d.createTreeWalker(d.body,4);
    for(let n;(n=walker.nextNode());){
      if(!n.data.trim()||!visible(n.parentElement)||tags.some(t=>t.contains(n))) continue;
      const range=d.createRange(); range.selectNodeContents(n); words.push(...range.getClientRects());
    }
    for(const t of tags) {
      const a=t.getBoundingClientRect();
      if(empty || words.some((b:any)=>Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>=1 && Math.min(a.right,b.right)-Math.max(a.x,b.x)>=1))
        hits.push(JSON.stringify({name:t.innerText,box:a,scroll:w.scrollY}));
    }
    return hits;
  },empty);
}
async function red(rule:string,where:string,what:string,read:()=>Promise<unknown[]>,put:()=>Promise<unknown>,undo:()=>Promise<unknown>,p:Tab) {
  const before=await read();
  await put();
  try {
    await settle(p);
    const after=await read(), added=after.filter(a=>!before.some(b=>JSON.stringify(a)===JSON.stringify(b)));
    check(added.length,where+" missed "+rule+" "+what,{before,after});
    noteBreak(rule,where+" "+what,JSON.stringify(added));
  } finally { await undo(); await settle(p); }
  check(!before.length,rule+" "+where,before);
}

const faults=[
  ["Side panel","extra tab",'<div data-insp-tab-btn role="tab">Surplus</div>'],
  ["Look","magenta words",'<div style="color:#ff00ff!important">Ink</div>'],
  ["Words","six-word label","<label>Choose where the next part stands</label>"],
  ["Controls","unapproved slider",'<input type="range" style="display:block!important">'],
  ["Phone and computer","cut text",'<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
  ["Minimal","common setting below window",'<div style="position:fixed!important;top:110vh!important">Below</div>']
] as const;
const side:Region={root:panel,tabs,tabsAt:tabButtons,panelSpacing:true};
const tools:Region={root:"[data-t309-tools]"};
const place:Region={root:"[data-t309-place]"};
async function mark(r:Row) {
  const {p}=r;
  await r.control.evaluate((e:any)=>e.setAttribute("data-t309-place",""));
  await p.locator("[data-canvas-switch=mobile]").filter({visible:true}).first()
    .evaluate((e:any)=>e.parentElement.parentElement.setAttribute("data-t309-tools",""));
}
async function inventory(p:Tab) {
  const ids:string[]=[], seen:string[]=[], missing:string[]=[];
  for(const name of tabs) {
    const button=p.locator(tabButtons+'[data-insp-tab-btn="'+name+'"]').filter({visible:true});
    if(!await button.count()) { missing.push(name); continue; }
    await button.click(); await settle(p);
    await p.locator(panel+" details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
    await settle(p);
    const stored=await p.locator(panel+" [data-insp-control]").filter({visible:true}).evaluateAll((es:any[])=>es.map(e=>e.dataset.inspControl));
    const live=await p.locator(panel+" :is(input,textarea,select,button):not([data-insp-tab-btn])").filter({visible:true}).count();
    if(!live) missing.push(name);
    ids.push(...stored);
    seen.push(...(await labels(p as never,panel)).map(s=>name+" / "+s));
  }
  return {missing,duplicates:[...twice(ids),...twice(seen)]};
}
for(const width of [390,1280]) describe(width+"px",()=>{
  let w:World;
  beforeAll(async()=>{w=await world(["part-card"]);},60000);
  afterAll(async()=>{await w?.close();},30000);
  async function open(select=true) {
    const r=new Row(w,"card",setting,await setup(w,"card"),await editor(w.s,width));
    await r.start(select);
    await r.p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await r.p.frameLocator(phone).getByText("Within",{exact:true}).first().waitFor();
    await settle(r.p);
    return r;
  }
  for(const screen of ["panel-beside","canvas-beside"]) describe(screen,()=>{
    const where=screen+" "+width, isPanel=screen==="panel-beside";
    let r:Row,p:Tab;
    beforeAll(async()=>{r=await open(); p=r.p;},45000);
    afterAll(async()=>{await p?.context().close();});
    it("Design picture "+where,async()=>{await paint(p,screen,isPanel?control:phone);});
    it("Design Layout "+where,async()=>{
      await toTop(r.control);
      await red("Layout",where,"hide Save",()=>layout(p),
        ()=>r.saveButton.evaluate((e:any)=>{e.dataset.original=e.style.cssText;e.style.setProperty("display","none","important");}),
        ()=>r.saveButton.evaluate((e:any)=>{e.style.cssText=e.dataset.original;delete e.dataset.original;}),p);
    });
    for(const [rule,what,html] of faults) it("Design "+rule+" "+where,async()=>{
      if(rule==="Minimal"){
        await p.locator(tabButtons+'[data-insp-tab-btn=Content]').filter({visible:true}).first().click();
        await settle(p);
      }
      try {
        await toTop(p.locator(panel));
        if(rule==="Minimal" && width===390) {
          await p.locator(panel).evaluate((e:any)=>e.scrollIntoView({block:"start"}));
          await settle(p);
        } else if(rule!=="Minimal") await mark(r);
        const at=rule==="Minimal"?{...side,fits:true}:rule==="Side panel"?side:isPanel?place:tools;
        const found=(await judge(p as never,at)).filter(f=>f.rule===rule);
        const put=`document.querySelector(${JSON.stringify(at.root)}).insertAdjacentHTML("afterbegin",${JSON.stringify('<div id="t309-bad">'+html+'</div>')})`;
        check(await breakIt(p as never,at,rule,where+" "+what,put,'document.getElementById("t309-bad").remove()'),where+" missed "+what,found);
        check(!found.length,rule+" "+where,found);
      } finally { if(rule==="Minimal") await r.open(); }
    },20000);
    it("Design One place "+where,async()=>{
      try {
        await red("One place",where,"duplicate the Beside binding",async()=>{
          const {duplicates,missing}=await inventory(p);
          return [...duplicates,...missing];
        },async()=>{
          await r.open();
          await r.control.evaluate((e:any)=>{const c=e.cloneNode(true);c.id="t309-copy";e.after(c);});
        },()=>p.evaluate('document.getElementById("t309-copy")?.remove()'),p);
      } finally { await r.reload(); }
    },45000);
    it("Design Canvas "+where,async()=>{
      const idle=await open(false);
      try {
        await idle.p.mouse.move(1,1); await settle(idle.p);
        const bare=await names(idle.p,true);
        const part=idle.p.frameLocator(phone).getByText("Within",{exact:true}).first();
        await part.hover(); await settle(idle.p);
        const pointed=await names(idle.p);
        await red("Canvas",where,"name covering Within",()=>names(p),()=>p.locator(phone).evaluate((frame:any)=>{
          const d=frame.contentDocument, word=[...d.querySelectorAll("*")].find(e=>e.innerText==="Within" && !e.children.length);
          const n=d.createElement("div"),b=word.getBoundingClientRect();
          n.dataset.t309Tag="";n.innerText="Part name";
          n.style.cssText="position:fixed!important;z-index:2147483647!important;background:#1b3a5c!important;color:white!important;left:"+b.x+"px!important;top:"+b.y+"px!important;width:"+b.width+"px!important";
          d.body.append(n);
        }),()=>p.locator(phone).evaluate((f:any)=>f.contentDocument.querySelector("[data-t309-tag]")?.remove()),p);
        check(!bare.length&&!pointed.length,"Canvas "+where,{bare,pointed});
        const v=await r.visit(390), c=await r.canvas(390);
        check([v,c].every(a=>a.part.y>=a.above.y+a.above.h-1 && a.below.y>=a.part.y+a.part.h-1),"same order as visitor",{v,c});
      } finally {
        await idle.p.context().close();
        await Promise.all([...r.visitors.values()].map(v=>v.context().close()));
      }
    },40000);
  });
  // Both views are the same section tab. No part means no Beside control.
  it("Design states panel-beside "+width,async()=>{
    const r=await open(), {p,replies}=r;
    const faults:unknown[]=[];
    async function state(name:string,focus=control,region:Region=place) {
      await mark(r);
      await paint(p,"panel-beside-"+name,focus);
      await toTop(r.control);
      if(region.menu) {
        const old=await judge(p as never,region);
        if(old.length) console.log("OLD section ⋯ menu "+width,JSON.stringify(old));
      }
      const found=await withoutMessages(p,async()=>[...await judge(p as never,place),...await judge(p as never,tools)]);
      if (found.length && region.menu) {
        console.log("Open menu hit targets", await p.evaluate(`(() => {
          const menu = document.querySelector(".builder-context[open] .builder-pop");
          return [menu, ...document.querySelectorAll("dialog[open], [role=dialog], button")].filter(e =>
            e && e.checkVisibility() && (menu?.contains(e) || /Funnel screens/.test(e.innerText))).map(e => {
            const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            return [e.innerText.slice(0,40), r.toJSON(), hit?.outerHTML.slice(0,140), e.contains(document.activeElement)];
          });
        })()`));
      }
      // At 390 the open menu is as wide as the page and lies over the bar of the canvas. Only what lies under the menu itself is let go,
      // and with the menu closed again everything has to be free.
      if(region.menu && found.some(f=>f.says.startsWith("covered by "))) {
        const over=await p.evaluate(`[...document.querySelectorAll("[data-t309-tools] :is(button,select,input), [data-t309-place] :is(button,select,input)")].filter(e=>e.checkVisibility()).map(e=>{
          const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return !hit || e.contains(hit) || hit.contains(e) ? "" : hit.closest(".builder-context[open]") ? "menu" : hit.outerHTML.slice(0,120);
        }).filter(Boolean)`) as string[];
        console.log("Lies over the bar "+width,JSON.stringify(over));
        if(over.length && over.every(what=>what==="menu")) found.splice(0,found.length,...found.filter(f=>!f.says.startsWith("covered by ")));
        await p.locator(".builder-context[open] > summary").first().click();
        await settle(p);
        found.push(...await withoutMessages(p,async()=>[...await judge(p as never,place),...await judge(p as never,tools)]));
      }
      if(found.length) faults.push({name,found});
    }
    try {
      await state("empty");
      await r.press("Keep on phones");
      check(!await dot(p,true),"unsaved",await r.control.innerText());
      await state("unsaved");
      replies.way="refused";
      const error=p.locator("#lg-section-error,[role=alert]").filter({visible:true}).first();
      const refusal=await pressAndHear(p,r.saveButton,r.mine,error);
      check(!refusal && !/x{10}/.test(await error.innerText()),"handled refusal",refusal);
      await state("refused","#lg-section-save");
      replies.way="lost";
      const lost=await pressAndHear(p,r.saveButton,r.mine,line(p,"Save not confirmed. Try again."));
      check(!lost,"stored without an answer",lost);
      await state("lost","#lg-section-save");
      // T337 confirms a stored PATCH by reading it back. A second PATCH would overwrite a later edit.
      await r.save(true, true);
      await state("saved","#lg-section-save");
      await r.press("Yes");
      check(!await line(p,"Saved.").count() && !await dot(p,true),"saved line goes at edit",await r.control.innerText());
      replies.way="late";
      const count=replies.asked.length;
      await r.saveButton.click();
      const confirm=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
      for(let i=0;i<100 && replies.asked.length===count;i++){
        if(await confirm.count()) await confirm.click();
        await p.waitForTimeout(50);
      }
      await p.waitForFunction('document.querySelector("#lg-section-save").disabled');
      check(replies.asked.length===count+1,"Save started",replies.asked);
      await r.press("No");
      await state("saving");
      const response=p.waitForResponse(res=>r.mine(res.request().method(),new URL(res.url()).pathname));
      replies.release();
      await (await response).finished();
      await settle(p);
      check(!await dot(p,true),"edit remains after late answer",await r.control.innerText());
      await p.locator(".builder-context > summary").filter({visible:true}).first().click();
      await settle(p);
      await state("menu",".builder-context > summary",{root:".builder-context[open]",menu:true});
      check(!faults.length,"Design states "+width,faults);
    } finally { replies.release(); await p.context().close(); }
  },55000);
});
