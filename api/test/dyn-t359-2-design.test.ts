import { describe, it, expect } from "vitest";
import { judge, twice, picture, breakIt, noteBreak, type Finding, type Region } from "./helpers/cms-design";
import { seen, type Tab } from "./helpers/t39-stage";
import { stage, fixture, top, panel, visible, save, part, line, name, openTab, dot, toTop, withoutMessages, settle, edit, question, byName, ready,
  same, answer, press, otherWindow, check, SAVED, NO, CLASH, LOST, lineCount, notWhole, reload, stands, feedback, type Scene } from "./helpers/dyn-t359-b";

const rail=".studio-cell-library", canvas=".studio-cell-canvas", frame="#lg-studio-canvas-frame";
const tabs=["Content","Style","Animation","Show when"];
const bar:Region={root:top, fits:true, content:"#lg-section-name,[data-full-section-name]"};
const layers:Region={root:rail,content:"[data-outline-words]",tabs:["Layers","Add"],tabsAt:".studio-rail-tabs [role=tab]"};
const side:Region={root:panel,tabs,tabsAt:panel+" [data-insp-tab-btn]",panelSpacing:true};
const words=[".studio-back","#lg-section-name","[data-studio-status]","[data-studio-validation-chip]",".builder-context > summary","[data-preview-show]","#lg-section-save"];
const long="Morning plan for the longest walk around the lake after sunrise";
const N=JSON.stringify;
const rules=["Layout","Funnel editor","Side panel","One place","Words","Controls","Look","Canvas","Minimal","Clear","Phone and computer"];
function old(found:Finding[],where:string){
  for(const {rule,says} of found) console.log("OLD Design "+rule+" "+where+" "+says);
}
async function structure(p:Tab,plant=false):Promise<Finding[]> {
  const out:Finding[]=[];
  const say=(rule:string,what:unknown)=>out.push({rule,says:N(what)});
  const w=p.viewportSize()!.width;
  const boxes=await Promise.all([rail,canvas,panel].map(sel=>visible(p,sel).first().boundingBox()));
  if(boxes.some((b,i)=>!b||i>0&&(w<900?b.y<boxes[i-1]!.y+boxes[i-1]!.height-1:b.x<boxes[i-1]!.x+boxes[i-1]!.width-1))||
     w===1280&&(Math.abs(boxes[0]!.width-230)>1||Math.abs(boxes[2]!.width-270)>1))say("Layout",boxes);
  if(!await visible(p,'[data-canvas-switch=mobile][aria-pressed=true]').count())say("Layout","Phone not selected");
  const heads=await p.locator(top).evaluate((e:any,all)=>all.map(sel=>{
    const el=e.querySelector(sel); if(!el?.checkVisibility())return null;
    const r=el.getBoundingClientRect();return {label:el.getAttribute("aria-label")||el.innerText,x:r.x,y:r.y+r.height/2,right:r.right};
  }),words);
  if(![/Back|Sections/i,/name/i,/Active/i,/Checks/i,/⋯|More/,/Preview/i,/Save/].every((r,i)=>heads[i]&&r.test(heads[i]!.label)))say("Layout",heads);
  if(heads.some((b,i)=>b&&(b.x<0||b.right>w+1||i>0&&heads[i-1]&&(b.x<heads[i-1]!.right+2||Math.abs(b.y-heads[i-1]!.y)>4))))say("Phone and computer",heads);
  const label=(await save(p).allInnerTexts()).join("").trim();
  if(label!=="Save")say("Clear","Save action labelled "+label);
  const funnel=await visible(p,top+' [role=tab]').allInnerTexts();
  if(funnel.length&&N(funnel)!==N(["Screens","Look","Logic","Data","Launch"]))say("Funnel editor",funnel);
  const keys=await visible(p,"#lg-section-name,#lg-section-save,[data-insp-control]").evaluateAll((els:any[])=>els.map(e=>e.dataset.inspControl||e.id));
  out.push(...twice(keys));
  const issue=await p.evaluate(`(()=>{
    const d=document.querySelector("${frame}")?.contentDocument;
    if(!d?.body.innerText.includes("Water"))return "Missing visitor text";
    const selector="[data-part-name],[data-canvas-label],.studio-part-name,[data-canvas-name],[data-part-tag],[data-canvas-tag],[data-part-chip],[data-container-chip],.studio-container-chip";
    const walk=d.createTreeWalker(d.body,4),rs=[],rng=d.createRange();
    for(let n;(n=walk.nextNode());)if(n.data.trim()&&!n.parentElement.closest(selector+",script,style")&&n.parentElement.checkVisibility()){
      rng.selectNodeContents(n);for(const r of rng.getClientRects())if(r.width>1)rs.push([r,n.data]);
    }
    for(const e of d.querySelectorAll("button,input,select,textarea"))if(e.checkVisibility())rs.push([e.getBoundingClientRect(),e.tagName]);
    let plant;
    if(${plant}){
      const [r]=rs.find(([,s])=>s.includes("Water"));plant=d.createElement("div");plant.dataset.canvasName="";plant.innerText="Cover";
      plant.style.cssText="position:fixed!important;left:"+r.left+"px!important;top:"+r.top+"px!important;z-index:99999!important";d.body.append(plant);
    }
    const bad=[];
    for(const tag of d.querySelectorAll(selector))if(tag.checkVisibility()){
      const t=tag.getBoundingClientRect(),hit=rs.find(([r])=>Math.min(r.right,t.right)-Math.max(r.left,t.left)>=1&&Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>=1);
      if(hit||!document.querySelector("[data-outline-selected]")&&!d.querySelector("[data-question-id]:hover"))bad.push([tag.innerText,hit||"nothing selected"]);
    }
    plant?.remove();return bad.length?bad:null;
  })()`);
  if(issue)say("Canvas",issue);
  return out;
}
const faults:Record<string,string>={
  Words:"<label>Choose another name right here</label>",
  Controls:"<input type=range>",
  Look:"<div style='color:#ff00ff!important'>Lake</div>",
  Minimal:"<div style='position:fixed!important;top:110vh!important'>Below</div>",
  "Phone and computer":"<div><button aria-pressed='false' style='display:block!important'>Up</button><button aria-pressed='true' style='display:block!important'>Down</button></div>",
  "Side panel":"<button role=tab data-insp-tab-btn='Extra'>Extra</button>"
};
async function breaks(p:Tab,title:string) {
  for(const [rule,html] of Object.entries(faults)){
    const region=rule==="Side panel"?side:bar;
    const put=`(()=>{const e=document.createElement("div");e.id="bad";e.style.cssText="position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important";e.innerHTML=${N(html)};document.querySelector("${region.root}").append(e)})()`;
    check(await breakIt(p,region,rule,title+" "+html,put,"document.querySelector('#bad')?.remove()"),"missed "+rule,html);
  }
  const before=await structure(p);
  for(const [rule,html] of [
    ["One place",'<div data-insp-control="duplicate">Name</div><div data-insp-control="duplicate">Again</div>'],
    ["Layout","hide Save"],["Canvas","cover Water"],["Clear","replace Save with ?"],["Funnel editor",'<button role="tab">Wrong</button>']
  ] as const){
    const undo=await save(p).elementHandle();check(undo,"Save control",title);
    const old=await undo.innerHTML(),css=await undo.getAttribute("style");
    try {
      if(rule==="Layout")await undo.evaluate((e:any)=>e.style.setProperty("display","none","important"));
      else if(rule==="Clear")await undo.evaluate((e:any)=>e.innerText="?");
      else if(rule!=="Canvas")await p.locator(top).evaluate((e:any,html)=>e.insertAdjacentHTML("beforeend",'<div id="bad">'+html+'</div>'),html);
      await settle(p);
      const now=await structure(p,rule==="Canvas");
      const red=now.find(x=>x.rule===rule&&!before.some(y=>y.rule===rule&&x.says===y.says));
      check(red,"missed "+rule,{before,now});noteBreak(rule,title+" "+html,red.says);
    } finally {
      await p.evaluate("document.querySelector('#bad')?.remove()");
      if(rule==="Clear")await undo.evaluate((e:any,o)=>e.innerHTML=o,old);
      if(rule==="Layout")await undo.evaluate((e:any,c)=>c===null?e.removeAttribute("style"):e.setAttribute("style",c),css);
      await settle(p);
    }
  }
}
async function mark(p:Tab) {
  const card=await part(p,true);
  const corners=visible(card,'input[aria-label="Corners"]');
  await corners.fill("999");await corners.press("Tab");
  await line(card,"Reset").first().waitFor();same(await dot(p,true),"","mark on");
}
async function state(t:Scene,screen:string,which="",extra?:Region) {
  const {p,width}=t;await toTop(save(p));await p.mouse.move(0,0);await settle(p);
  const label=screen+which;
  await picture(p,label);
  const areas=extra&&(extra.menu||extra.fits)?[extra]:[bar,layers,{root:"[data-section-feedback]"},...(extra?[extra]:[])];
  for(const area of areas)old(await judge(p,area),label+" "+width);
}
async function exercise(t:Scene,screen:string) {
  const {p,width,live,a,mine}=t,title=screen+" "+width;
  await p.frameLocator(frame).getByText("Water",{exact:true}).first().waitFor();
  await state(t,screen,"-open");
  await part(p,true);
  for(const tab of tabs) {
    await openTab(p,side.tabsAt!,tab);
    const controls=visible(p,panel+" [data-insp-entry] :is(input,select,textarea,button:not([data-insp-tab-btn]),summary)");
    if(!await controls.count())old([{rule:"Side panel",says:tab+" empty"}],title);
    await toTop(visible(p,side.tabsAt!).first());
    old(await judge(p,side),title+" "+tab);
  }
  await mark(p);await edit(p,long,true);await toTop(save(p));
  await p.frameLocator(frame).getByText("Water",{exact:true}).first().waitFor();
  await state(t,screen,live?"-typed":"",side);
  const result=await withoutMessages(p,()=>structure(p));old(result,title);
  for(const rule of rules)console.log("Design "+rule+" "+title+(rule==="Clear"?" manual review":rule==="Funnel editor"?" section editor only":""));
  if(live){
    await save(p).click();await line(p,"Save for all").waitFor();
    const root=question(p);
    await root.waitFor();
    await root.evaluate((e:any)=>e.setAttribute("data-test-question",""));
    await state(t,screen,"",{root:"[data-test-question]",fits:true});
    for(const action of ["Save for all","Edit a copy","Cancel"]){
      const cut=await notWhole(await byName(root,action));if(cut)old([{rule:"Phone and computer",says:cut}],title);
    }
    await (await byName(root,"Cancel")).click();
  }
  await toTop(save(p));await breaks(p,title);
  const more=visible(p,top+" .builder-context > summary");await more.click();
  await state(t,screen,"-menu",{root:".builder-context .builder-pop",menu:true});
  await p.keyboard.press("Escape");
  a.way="refused";await answer(p,mine,NO);await state(t,screen,"-refused");
  await otherWindow(t.s,t.url,width,ready,mine,b=>edit(b,"Pond",true),b=>answer(b,mine));
  await answer(p,mine,CLASH);await state(t,screen,"-conflict",side);
  for(const w of width===390?[390,641,768,900,1024]:[1280]){
    await p.setViewportSize({width:w,height:w===390?844:900});await toTop(save(p));
    const warning=line(p,CLASH),n=await lineCount(warning),cut=await notWhole(warning);
    if(cut||n>(w<900?2:1))old([{rule:"Phone and computer",says:N({n,cut,w})}],title);
  }
  await p.setViewportSize({width,height:width===390?844:900});
  await reload(t,"Pond","Water");
  await edit(p,"Stream");a.way="late";
  try {
    await press(t);await expect.poll(()=>a.asked.at(-1)?.status,{timeout:20000}).toBe(200);
    await edit(p,"Creek");await state(t,screen,"-during");
  } finally {a.release()}
  await save(p).waitFor();await expect.poll(()=>save(p).isEnabled(),{timeout:20000}).toBe(true);
  a.way="lost";await answer(p,mine,LOST);await state(t,screen,"-lost");
  await press(t);same(await stands(line(p,SAVED),15000),"","retry");await feedback(p,SAVED);
  await state(t,screen,"-saved");await reload(t,"Pond","Creek");
}
async function longest(t:Scene,key:string){
  const {p,width,mine,s,url}=t;
  const limit=Number(await name(p).getAttribute("maxlength"));
  const title=(long+" ").repeat(5).slice(0,limit>0?limit:120).trimEnd();
  await mark(p);await edit(p,title,true);
  await otherWindow(s,url,width,ready,mine,b=>edit(b,"Pond",true),b=>answer(b,mine));
  await answer(p,mine,CLASH);await toTop(save(p));await p.mouse.move(0,0);
  const warning=line(p,CLASH),reset=line(p.locator(panel),"Reset").first();
  await reset.waitFor();same(await name(p).inputValue(),title,"longest name");same(await dot(p,true),"","longest");
  await picture(p,key);
  const issues:string[]=[];
  for(const c of [save(p),warning,name(p),visible(p,".studio-unsaved")]){
    const cut=await notWhole(c);if(cut)issues.push(cut);
  }
  const n=await lineCount(warning);if(n>(width===390?2:1))issues.push(n+" lines of warning");
  const boxes=await p.evaluate(`(()=>{
    const bad=[],bar=document.querySelector("${top}"),note=document.querySelector("[data-section-feedback]");
    const els=[...${N([...words,".studio-unsaved"])}.map(k=>bar.querySelector(k))];
    const rects=els.map(e=>e.getBoundingClientRect());
    if(innerWidth===390){
      const dot=rects.pop(), line=bar.querySelector("[data-studio-dirty-indicator]").getBoundingClientRect();
      if(line.left<0||line.right>innerWidth+1||dot.top<Math.max(...rects.map(r=>r.bottom))-1||dot.bottom>line.bottom+1)
        bad.push(["unsaved line",line,dot]);
    }
    for(const [i,r] of rects.entries()){
      if(r.left<0||r.right>innerWidth+1||Math.abs(r.top+r.height/2-rects[0].top-rects[0].height/2)>4)bad.push(["outside row",els[i].outerHTML,r]);
      for(const b of rects.slice(0,i))if(Math.min(b.right,r.right)-Math.max(b.left,r.left)>=1)bad.push(["overlap",b,r]);
    }
    for(const e of [...els,note]){
      const walker=document.createTreeWalker(e,4),range=document.createRange(),r=e.getBoundingClientRect();
      for(let m;(m=walker.nextNode());){
        if(!m.data.trim()||!m.parentElement.checkVisibility({checkVisibilityCSS:true})||m.parentElement.closest("[aria-hidden=true],svg,.sr-only"))continue;
        range.selectNodeContents(m);
        for(const b of range.getClientRects())if(b.width>1&&b.height>1&&(b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1))bad.push([m.data,r,b]);
      }
    }
    if(document.documentElement.scrollWidth>innerWidth+1)bad.push("sideways scroll");return bad;
  })()`) as unknown[];
  await reset.scrollIntoViewIfNeeded();await settle(p);
  const clipped=await notWhole(reset);if(clipped)issues.push("Reset "+clipped);
  await picture(p,key+"-reset");await toTop(save(p));
  same([...issues,...boxes],[],"cut, overlapping or split row");
  return title.length+" letters, dot, Reset, "+n+" lines of conflict fit";
}
for(const width of [390,1280])describe(width+"px",()=>{
  for(const live of [true,false]){
    const screen=live?"panel-save":"save-bar",key="T359-save-"+(live?"panel":"save")+"-1";
    const stress="T359-longest-"+screen;
    it(stress+" "+width,async()=>{
      const s=await stage();let t:Scene|undefined;
      try { t=await fixture(s,width,live); const result=await longest(t,stress);console.log("CASE "+stress+" "+width+" RIGHT: "+result) }
      catch(e){if(t)await picture(t.p,stress+"-failure");console.log("CASE "+stress+" "+width+" RED: "+String(e));throw e}
      finally {await s.close()}
    },240000);
    it(key+" Design "+screen+" "+width,async()=>{
      const s=await stage();let t:Scene|undefined;
      try{
        t=await fixture(s,width,live);await exercise(t,screen);
        console.log("CASE "+key+" "+width+" RIGHT: "+screen+" measured, breaks detected");
      } catch(e){
        if(t)await picture(t.p,screen+"-failure");
        const why=String(e)+(t?" "+N(await seen(t.p)):"");console.log("CASE "+key+" "+width+" RED: "+why);throw Error(why);
      } finally {await s.close()}
    },240000);
  }
});
