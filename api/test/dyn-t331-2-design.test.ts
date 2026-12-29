import { afterAll, beforeAll, describe, it } from "vitest";
import { judge, labels, twice, picture, breakIt, noteBreak, type Region } from "./helpers/cms-design";
import { panel, phone, world, type World, type Tab } from "./helpers/dyn-t226-page";
import { editor } from "./helpers/t41-stage";
import { Row, setup } from "./helpers/dyn-t309-table";
import { check, settle, toTop, dot, pressAndHear, line, withoutMessages } from "./helpers/dyn-t247-pieces";
import { action, alone, leave, note, positions, remove, setting } from "./helpers/dyn-t331-pieces";

const bar = [".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]","[data-preview-show]","#lg-section-save"];
const tabs=["Content","Style","Animation","Show when"];
const tabButtons=panel+" [data-insp-tab-btn]";
const canvas=".studio-cell-canvas", library=".studio-cell-library";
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
    const tags=[...d.querySelectorAll(".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name,[data-t331-tag]")].filter(visible);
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
const tools:Region={root:"[data-t331-tools]"};
const place:Region={root:"[data-t331-place]"};
async function mark(r:Row) {
  const {p}=r;
  await r.control.evaluate((e:any)=>e.setAttribute("data-t331-place",""));
  await p.locator("[data-canvas-switch=mobile]").filter({visible:true}).first()
    .evaluate((e:any)=>e.parentElement.parentElement.setAttribute("data-t331-tools",""));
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
    // Address has a separate Required setting for each field. Count all
    // stored bindings, and count the task label even under a different id.
    seen.push(...(await labels(p as never,panel)).filter(s=>/^row layout$/i.test(s.trim())));
  }
  if (ids.filter(id=>id.endsWith("/"+setting.slug)).length!==1) missing.push("one Row layout binding");
  return {missing,duplicates:[...twice(ids),...twice(seen)]};
}
const control='[data-insp-control$="/when-it-sits-in-a-row-with-other-parts"]';
const rules=["Words","Look","Controls","Side panel","Phone and computer","Minimal","Layout","One place","Canvas","Funnel editor","Clear"];
async function sections(p:Tab) {
  const back=p.locator("[data-studio-topbar] .studio-back").filter({visible:true});
  const links=await back.evaluateAll((es:any[])=>es.map(e=>({name:e.innerText.trim(),destination:e.getAttribute("href"),
    description:[e.title,e.getAttribute("aria-label"),e.textContent].join(" "),enabled:!e.matches(":disabled,[aria-disabled=true]"),
    navigation:e.matches("button,a[href],[role=button]")})));
  const link=links[0];
  return links.length===1 && link && link.name && /sections/i.test(link.description+" "+link.destination) && link.enabled && link.navigation
    ? [] : [{wanted:"way back to Sections",links}];
}
// The wording and its context are the measurable part of Clear.
async function clear(r:Row,left:boolean) {
  const label=await r.control.locator(".form-label").filter({visible:true}).allInnerTexts();
  const button=await r.control.locator(action).filter({visible:true}).allInnerTexts();
  const message=await r.control.locator(note).filter({visible:true}).allInnerTexts();
  const fold=await r.control.evaluate((e:any)=>e.closest("details")?.querySelector("summary")?.innerText.trim());
  return label.join("")==="Row layout" && button.join("")===leave && fold==="More" &&
    (!left || message.join("")===alone) ? [] : [{label,button,message,fold,left}];
}

const screens = ["panel-style", "panel-folds", "panel-beside"];
async function openFolds(p:Tab) {
  await p.locator(panel+" details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
  await settle(p);
  const headings=await p.locator(panel+" details[open] > summary").filter({visible:true}).allInnerTexts();
  const required=["Size","Colour","Corners","Border","Shadow","Spacing","Position","More"];
  check(required.every(name=>headings.some(h=>h.trim().startsWith(name))),"all Style folds open",headings);
}
async function focusOn(r:Row, screen:string) {
  const area = r.p.locator(panel);
  const focus = screen === "panel-style" ? area.locator("[data-insp-control]").filter({visible:true}).first() :
    screen === "panel-folds" ? area.locator("summary").filter({visible:true,hasText:/^\s*More\b/}).last() : r.control;
  await toTop(focus);
  await r.p.locator("[data-t331-place]").evaluateAll((es:any[])=>es.forEach(e=>e.removeAttribute("data-t331-place")));
  await focus.evaluate((e:any)=>{ e.setAttribute("data-t331-place",""); e.scrollIntoView({block:"center"}); });
  await r.p.mouse.move(1,1);
  await settle(r.p);
}
for(const width of [390,1280]) describe(width+"px",()=>{
  let w:World;
  beforeAll(async()=>{w=await world(["part-address"]);},60000);
  afterAll(async()=>{await w?.close();},30000);
  async function open(select=true) {
    const f=await setup(w,"address");
    f.clean.content_json.components=f.clean.content_json.components.filter((c:{question_id:string})=>c.question_id!=="neighbour");
    const r=new Row(w,"address",setting,f,await editor(w.s,width));
    await r.start(select);
    await r.p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await r.p.frameLocator(phone).getByText("Beside",{exact:true}).first().waitFor();
    await settle(r.p);
    return r;
  }
  for(const screen of screens) describe(screen,()=>{
    const where=screen+" "+width;
    let r:Row, after:Row, p:Tab;
    beforeAll(async()=>{
      r=await open(); p=r.p;
      after=await open();
      await remove(after);
      if(screen==="panel-folds") for(const row of [r,after]) await openFolds(row.p);
    },45000);
    afterAll(async()=>{
      for (const row of [r,after]) if(row) await row.p.context().close();
    });
    it("Design picture "+where,async()=>{
      for(const row of [r,after]) {
        await focusOn(row,screen);
        await picture(row.p as never,screen+(row===r?"":"-alone"));
      }
    });
    const measured:string[]=[];
    function ruleTest(rule:string, test:()=>Promise<void>) {
      measured.push(rule);
      it("Design "+rule+" "+where,test,45000);
    }
    it("Design eleven rules "+where,()=>{
      check(measured.length===11 && rules.every(rule=>measured.includes(rule)),"eleven distinct rules",measured);
    });
    ruleTest("Layout",async()=>{
      await toTop(r.control);
      await toTop(after.control);
      await red("Layout",where,"hide Save",()=>layout(p),
        ()=>r.saveButton.evaluate((e:any)=>{e.dataset.original=e.style.cssText;e.style.setProperty("display","none","important");}),
        ()=>r.saveButton.evaluate((e:any)=>{e.style.cssText=e.dataset.original;delete e.dataset.original;}),p);
      const found=await layout(after.p);
      check(!found.length,"Layout after Leave "+where,found);
    });
    ruleTest("Funnel editor",async()=>{
      const initial=await sections(p);
      check(!initial.length,"Funnel editor "+where,initial);
      const found=await sections(after.p);
      check(!found.length,"Funnel editor after Leave "+where,found);
    });
    ruleTest("Clear",async()=>{
      const b=await r.control.locator(action).elementHandle();
      await red("Clear",where,"replace Leave the row with Do it",()=>clear(r,false),
        ()=>b!.evaluate((e:any)=>{e.dataset.original=e.innerHTML;e.textContent="Do it";}),
        ()=>b!.evaluate((e:any)=>{e.innerHTML=e.dataset.original;delete e.dataset.original;}),p);
      const found=await clear(after,true);
      check(!found.length,"Clear after Leave "+where,found);
    });
    for(const [rule,what,html] of faults) ruleTest(rule,async()=>{
      const expanded=rule==="Minimal" && screen==="panel-folds";
      const at=expanded?{root:"[data-t331-common]",fits:true}:rule==="Minimal"?{...side,fits:true}:rule==="Side panel"?side:place;
      const found=[];
      for(const row of [r,after]) {
        await focusOn(row,screen);
        if(at.root===panel || expanded) {
          await toTop(row.control);
          if(width===390) await row.p.locator(panel).evaluate((e:any)=>e.scrollIntoView({block:"start"}));
          await settle(row.p);
        }
        // With every fold open, the last common setting above them must still fit.
        if(expanded) {
          await row.p.locator(panel+" [data-insp-control]").filter({visible:true}).evaluateAll((es:any[])=>{
            es.filter(e=>!e.closest("details")).at(-1).setAttribute("data-t331-common","");
          });
        } else if(rule==="Minimal") {
          await row.control.evaluate((e:any)=>e.closest("details").open=false);
          await settle(row.p);
        }
        const issues=(await judge(row.p as never,at)).filter(f=>f.rule===rule);
        if(issues.length) found.push({left:row===after,issues});
      }
      try {
        const put=`document.querySelector(${JSON.stringify(at.root)}).insertAdjacentHTML("afterbegin",${JSON.stringify('<div id="t331-bad">'+html+'</div>')})`;
        check(await breakIt(p as never,at,rule,where+" "+what,put,'document.getElementById("t331-bad").remove()'),where+" missed "+what,found);
      } finally {
        if(rule==="Minimal" && screen!=="panel-folds") for (const row of [r,after]) await row.open();
      }
      check(!found.length,rule+" "+where,found);
    });
    ruleTest("Canvas",async()=>{
      const idle=await open(false);
      try {
        await idle.p.mouse.move(1,1); await settle(idle.p);
        const bare=await names(idle.p,true);
        const part=idle.p.frameLocator(phone).getByText("Beside",{exact:true}).first();
        await part.hover(); await settle(idle.p);
        const pointed=await names(idle.p);
        await red("Canvas",where,"name covering Beside",()=>names(p),()=>p.locator(phone).evaluate((frame:any)=>{
          const d=frame.contentDocument, word=[...d.querySelectorAll("*")].find(e=>e.innerText==="Beside" && !e.children.length);
          const n=d.createElement("div"),b=word.getBoundingClientRect();
          n.dataset.t331Tag="";n.innerText="Part name";
          n.style.cssText="position:fixed!important;z-index:2147483647!important;background:#1b3a5c!important;color:white!important;left:"+b.x+"px!important;top:"+b.y+"px!important;width:"+b.width+"px!important";
          d.body.append(n);
        }),()=>p.locator(phone).evaluate((f:any)=>f.contentDocument.querySelector("[data-t331-tag]")?.remove()),p);
        check(!bare.length&&!pointed.length,"Canvas "+where,{bare,pointed});
        const left=await names(after.p);
        const v=await r.visit(390), c=await r.canvas(390), a=await after.canvas(390);
        check(!left.length && [v,c,a].every(x=>positions(x,"12")),"Phone order and labels",{left,v,c,a});
      } finally {
        await idle.p.context().close();
        await Promise.all([...r.visitors.values()].map(v=>v.context().close()));
      }
    });
    ruleTest("One place",async()=>{
      const read=async(tab:Tab)=>{
        const {duplicates,missing}=await inventory(tab);
        return [...duplicates,...missing];
      };
      await red("One place",where,"duplicate Row layout",()=>read(p),async()=>{
        await r.open();
        await r.control.evaluate((e:any)=>{const c=e.cloneNode(true);c.id="t331-copy";e.after(c);});
      },()=>p.evaluate('document.getElementById("t331-copy")?.remove()'),p);
      const found=await read(after.p);
      check(!found.length,"One place after Leave "+where,found);
    });
  });
  // These are three views of Style. No selection means no Row layout.
  it("Design states panel-beside "+width,async()=>{
    const r=await open(), {p,replies}=r;
    const faults:unknown[]=[];
    async function state(name:string,focus=control) {
      await mark(r);
      await paint(p,"panel-beside-"+name,focus);
      await toTop(r.control);
      const found=await withoutMessages(p,async()=>[...await judge(p as never,place),...await judge(p as never,tools)]);
      if(found.length) faults.push({name,found});
    }
    try {
      await state("empty");
      await remove(r);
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
      await r.reload();
      await state("saved","#lg-section-save");
      const join=p.locator('[data-insp-control$="/side-by-side-with-the-next-part"]').filter({visible:true});
      await line(join,"Yes").click();
      await settle(p);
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
      await remove(r);
      await state("saving");
      const response=p.waitForResponse(res=>r.mine(res.request().method(),new URL(res.url()).pathname));
      replies.release();
      await (await response).finished();
      await settle(p);
      check(!await dot(p,true),"edit remains after late answer",await r.control.innerText());
      check(!faults.length,"Design states "+width,faults);
    } finally { replies.release(); await p.context().close(); }
  },55000);
  it("Design menu OLD panel-beside "+width,async()=>{
    const {p}=await open();
    try {
      const summary=".builder-context > summary";
      await p.locator(summary).filter({visible:true}).first().click();
      const root=".builder-context[open]";
      await p.locator(root).filter({visible:true}).waitFor();
      await paint(p,"panel-beside-menu",summary);
      // The popover extends outside the bounds of the details trigger.
      const pop=root+" > .builder-pop";
      const found=await judge(p as never,{root:pop,menu:true});
      // T263 specifies a compact tool switch and a usage chip inside this menu.
      const compact=await p.locator(pop+" [data-studio-tools] button, "+pop+" [data-studio-usage]").filter({visible:true}).evaluateAll(nodes=>nodes.map(node=>{
        const css=(globalThis as any).getComputedStyle(node);
        return {name:node.textContent?.trim(),usage:node.hasAttribute("data-studio-usage"),font:css.fontSize,weight:css.fontWeight,padding:css.padding};
      }));
      const expected=new Set<string>();
      for(const item of compact){
        check(item.font==="10.5px"&&item.weight==="600"&&item.padding===(item.usage?"2px 8px":"4px 7px"),"compact control",item);
        expected.add("menu entry in 10.5px/600 instead of 11.5px/600: "+item.name);
        if(item.usage){
          check(item.name==="Used in 2 funnels","usage count",item);
          expected.add("menu entry of 4 words: "+item.name);
          expected.add("menu entry inside 2px 8px instead of 4px 7px: "+item.name);
        }
      }
      const faults=found.filter(issue=>!expected.delete(issue.says));
      check(!faults.length,"open section menu "+width,faults);
    } finally { await p.context().close(); }
  },30000);
});
