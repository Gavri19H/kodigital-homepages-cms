import { readFileSync } from "node:fs";
import { afterAll, beforeAll } from "vitest";
import { API, editSection, openStage, type Obj, type Stage, type Tab, type Page } from "./t39-stage";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { loadFixture, type Fixture, type FixtureIds } from "./dyn-look-p05-fixture-load";
import { check, notWhole, openAt, openTab, settle, toTop } from "./dyn-t239-pieces";
import { picture } from "./cms-design";

export const panel = ".studio-cell-inspector", tabs = panel+" [data-insp-tab-btn]", ready = "[data-outline-current-section]";
export const heading = panel+" [data-insp-entry]>.builder-group", picker = panel+" [data-insp-funnel-pick]";
export const area = (p: Page) => p.locator(panel);
export const visible = (p: Page, sel: string) => p.locator(sel).filter({visible:true});
export const tabNames = async (p: Page) => (await visible(p,tabs).allInnerTexts()).map(t=>t.trim());
export const text = (question_id:string, value:string) => ({type:"TextBlock",question_id,props:{role:"body",text:value}});
export const next = () => ({type:"ContinueButton",question_id:"next",props:{label:"Continue"}});
const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("field_allparts_", "answer")
  .replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt")) as Fixture;
for (const {entry,section} of sample.screens) {
  section.section_name = "Sample "+entry.replace(/^part-/,"").replaceAll("-"," ");
  const parts = (section.content_json as Obj).components as Obj[];
  for(const node of parts) if(node.type==="ContinueButton") (node.props??={}).label="Continue";
  if(!parts.some(n=>n.type==="TextBlock")) parts.splice(parts.length===2?2:-1,0,text("line_"+parts[0]!.question_id,"A short line"));
}
for (const [entry,type,props] of [["step","StepIndicator",{steps:5,current:2}],["badge","ReassuranceBadge",{text:"Safe"}]] as const)
  sample.screens.push({entry,section:{section_name:"Sample "+entry,activity:"Sample",vertical:"Sample",headline_text:"Sample headline",
    status:"active",continue_mode:"button",content_json:{components:[text("line"+entry,"A short line"),{type,question_id:entry,props},next()]}}});
const first = ["part-headline","part-group","part-date"];
export const sweepParts = [...first,...sample.screens.map(x=>x.entry).filter(x=>x.startsWith("part-")&&x!=="part-defaults"&&!first.includes(x)),"step","badge","Section"];
export const views = ["part-answer-toast","part-popup","part-exit-offer","part-create-account"];
export const nodeFor = (part:string) => structuredClone((sample.screens.find(x=>x.entry===part)!.section.content_json as Obj).components[1]) as Obj;

// As in T115, neighbouring examples share a screen. Keep the reference
// targets, special views and checkout pages at their original addresses.
const scene=new Map<string,string>();
function groupedFixture(){
  const fixture=structuredClone(sample);
  const single=new Set([...first,...views,"part-button","part-choice","part-card","part-answers-table","part-text",
    "part-timer","part-plan-cards","part-checkout","part-addon-offer","part-in-page-progress","Section"]);
  for(let i=0;i<sweepParts.length;i+=4){
    let leader="";
    for(const part of sweepParts.slice(i,i+4)){
      if(single.has(part))continue;
      if(!leader){leader=part;continue}
      const target=fixture.screens.find(x=>x.entry===leader)!;
      const children=(target.section.content_json as Obj).components as Obj[];
      children.splice(children.length-1,0,nodeFor(part));
      fixture.screens=fixture.screens.filter(x=>x.entry!==part);
      scene.set(part,leader);
    }
  }
  return fixture;
}

export function lab(){
  let s:Stage, ids:FixtureIds;
  beforeAll(async()=>{
    s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
    ids=await loadFixture(async(method,path,body)=>{
      if(path.startsWith("/variants/")) for(const page of (body as Obj).pages) page.name="Sample "+page.name.replace(/^part-/,"").replaceAll("-"," ");
      const res=await s.ask(API+path,{method,headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      return { status:res.status,text:await res.text() };
    },groupedFixture(),id=>markOlderEngine(s.db as never,id));
  },120000);
  afterAll(async()=>{await s?.close()},30000);
  async function pick(width:number,part:string,tab?:string,previous?:Tab){
    const entry=part==="Section"?"part-headline":part;
    const url=editSection(ids.sections[scene.get(entry)??entry]!,ids.quote);
    if(previous&&previous.url()!==url)await previous.context().close();
    const p=previous?.url()===url?previous:await openAt(s,url,width,ready,async p=>{
      await p.route(/\/media\/allparts\/right.webp/, r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="green"/></svg>'}));
    });
    await selectPart(p,part,nodeFor(entry).question_id);
    if(tab) await show(p,tab);
    return p;
  }
  return {get s(){return s}, get ids(){return ids}, pick};
}

export async function selectPart(p:Page,part:string,qid:string){
  const row=visible(p,'[data-outline-qid="'+qid+'"] [data-outline-row]').first();
  const wait=(id:string)=>visible(p,panel+' [data-insp-entry="'+id+'"]').first().waitFor();
  if(part==="Section") await visible(p,ready).first().click();
  else if(views.includes(part)||part==="part-answers-table"){
    if(part==="part-answer-toast"||part==="part-answers-table"){
      await row.click(); await wait("part-choice");
      if(await row.getAttribute("aria-expanded")==="false") await row.locator("..").locator("[data-outline-toggle]").click();
    }
    await visible(p,'[data-outline-view="'+part+'"]').first().click();
  }else await row.click();
  await wait(part==="Section"?"section-settings":part==="step"||part==="badge"?"part-older":part);
  await settle(p);
}
async function looks(p:Page){
  await p.waitForFunction("![...document.querySelectorAll('.studio-cell-inspector [data-here-role], .studio-cell-inspector [data-look-status]')].some(e => e.checkVisibility() && (e.disabled || /^Loading/.test(e.textContent)))");
  await settle(p);
}
export async function show(p:Page,name:string){
  await openTab(p,tabs,name);
  if(name==="Style") await looks(p);
  await toTop(visible(p,tabs).first());
}
export async function unfoldAll(p:Page) {
  if (await area(p).evaluate(openFolds)) await looks(p)
}
function openFolds(root:any) {
    const selector = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])'
    let looks = false
    for (let i=0; i<100; i++) {
      const next = [...root.querySelectorAll(selector)].find(e=>e.checkVisibility() && e.offsetHeight &&
        !e.closest("[role=menu],.builder-menu,.lg-choice-emoji-palette") &&
        !/^(?:choose )?emoji$/i.test((e.title || e.ariaLabel || e.innerText).trim()) &&
        !e.parentElement.querySelector(":scope > .lg-choice-emoji-palette,:scope > [data-emoji-picker],:scope > [data-l2=media-palette]"))
      if (!next) return looks
      looks ||= /Different here/i.test(next.innerText)
      next.click()
      if (next.isConnected && next.matches(selector)) throw Error("stuck fold "+next.innerText)
    }
    throw Error("folds still closed")
}

export const names=["Morning","Evening"].map(t=>t+" offer for people who come back from the newsletter");
export async function two(s:Stage,width:number,same=false,choice=false) {
  const tags={activity:"Sample",vertical:"Sample"};
  const card=(id:string,props:Obj)=>({type:"CardPanel",question_id:id,props,children:[text(id+"_text","Safe")]});
  const parts=[text("line","A short line"),card("first_card",{background:"wash",radius:"md",shadow:"sm",padding:"s",dyn:{card_border:"accent"}}),
    card("second_card",{}),...(choice?[nodeFor("part-choice")]:[]),{...next(),design_overrides:{corners:"pill"}}];
  const sec=await s.section("Morning plan",parts,tags);
  let quote="";
  const funnels:string[]=[];
  for(const name of names){
    const made:Obj=same&&quote ? {funnels:[await s.send("POST","/quotes/"+quote+"/funnels",{funnel_name:name})]} :
      await s.send("POST","/quotes",{quote_name:name,funnel_name:name,activity:"Sample",verticals:["Sample"],status:"active"});
    const first=made.funnels[0], funnel=first.public_id;
    funnels.push(funnel);
    const last=await s.section("Finish "+funnels.length,[text("done","Done"),next()],tags);
    await s.pages(first.variants[0].public_id,[sec,last]);
    const move="/dyn/looks-move/"+funnel;
    const {token}=await s.send("GET",move+"/compare");
    await s.send("POST",move,{token});
    if(!quote || !same){
      quote=made.public_id??made.quote.public_id;
      s.link("one",quote,"offer-"+quote);
    }
  }
  const p=await openAt(s,editSection(sec,same?quote:undefined),width,ready);
  await selectPart(p,choice?"part-choice":"part-card",choice?nodeFor("part-choice").question_id:"first_card");
  return {p,funnels};
}
// The panel's lowest setting, measured, and whether anything is left to scroll or to open below it.
export async function lastSetting(p:Page){
  return area(p).evaluate((panel:any)=>{
    const d=panel.ownerDocument,w=d.defaultView;
    const drawn=[...panel.querySelectorAll("button,input,select,textarea,[role=slider]")].filter(e=>e.checkVisibility()&&e.offsetHeight);
    const bottom=(e:any)=>e.getBoundingClientRect().bottom;
    const last=drawn.reduce((a,e)=>bottom(e)>=bottom(a)?e:a);
    const row=last.closest("[data-insp-control],[data-look-key],[data-look-preset]")??last.parentElement;
    for(const e of d.querySelectorAll("[data-t239-last]"))e.removeAttribute("data-t239-last");
    row.setAttribute("data-t239-last","");
    const boxes:any[]=[];
    for(let a=row.parentElement;a;a=a.parentElement)
      if(a.scrollHeight>a.clientHeight+1&&/auto|scroll/.test(w.getComputedStyle(a).overflowY)||a===d.scrollingElement)
        boxes.push({box:a.className||a.tagName,left:Math.round(a.scrollHeight-a.clientHeight-a.scrollTop),height:a.clientHeight,all:a.scrollHeight});
    const r=row.getBoundingClientRect();
    return {name:row.innerText.trim().replace(/\s+/g," ").slice(0,120),key:row.dataset.inspControl||row.dataset.lookKey||row.dataset.lookPreset||"",
      top:Math.round(r.top),bottom:Math.round(r.bottom),window:w.innerHeight,boxes,
      shut:[...panel.querySelectorAll("details:not([open])>summary")].filter(e=>e.checkVisibility()&&e.offsetHeight).map(e=>e.innerText.trim())};
  });
}
export async function shotEnd(p:Page,screen:string){
  await lastSetting(p);
  const row=area(p).locator("[data-t239-last]");
  await row.evaluate((e:any)=>{
    for(let a=e.parentElement;a;a=a.parentElement)a.scrollTop=a.scrollHeight;
    e.scrollIntoView({block:"nearest"});
  });
  await settle(p);
  const last=await lastSetting(p);
  const cut=await notWhole(area(p).locator("[data-t239-last]"));
  await picture(p,screen);
  return {...last,cut};
}
export async function shot(p:Page,screen:string,end=false){
  const item=visible(p,tabs).first();
  await toTop(item);
  if(screen.startsWith("save-bar")){await picture(p,screen);return}
  await item.evaluate((e:any,end)=>{
    const w=e.ownerDocument.defaultView, panel=e.closest(".studio-cell-inspector");
    if(w.innerWidth<900) panel.scrollIntoView({block:"start"});
    if(end) {
      const theme=[...panel.querySelectorAll("button")].find(b=>b.checkVisibility()&&b.innerText.trim()==="Use theme");
      for(let a=theme??e;a&&a!==panel.parentElement;a=a.parentElement) a.scrollTop=a.scrollHeight;
    }
    if(end&&w.innerWidth<900)panel.scrollIntoView({block:"end"});
  },end);
  if(screen==="panel-names"){
    const theme=area(p).locator("button:visible").filter({hasText:/^Use theme$/}).first();
    await theme.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  }
  await settle(p);
  await picture(p,screen);
}
export async function reload(p:Tab){
  await p.reload({waitUntil:"load"});
  await visible(p,ready).first().waitFor();await settle(p);
}
export async function sizePicture(p:Page,part:string){
  if(!process.env.DESIGN_PICS)return;
  await toTop(visible(p,tabs).first());
  const height=area(p).locator('[data-look-key="size.height"],[data-insp-control="size.height"],[data-insp-control$="/height"]').filter({visible:true}).first();
  if(await height.count())await height.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  await settle(p);
  await picture(p,"panel-names-"+part);
}
export async function fresh(s:Stage,width:number,before?:(p:Tab,id:string)=>Promise<unknown>){
  const address=nodeFor("part-address");
  delete address.props.dyn.answer_motion;
  const sec=await s.section("Your details",[
    {...address,layout:{row:"pair"}},{...text("right","Second"),layout:{row:"pair"}},next()
  ]);
  const made=await s.send("POST","/quotes",{quote_name:"Details",funnel_name:"Details",activity:"quote_funnel",verticals:["finance"],status:"active"});
  await s.pages(made.funnels[0].variants[0].public_id,[sec]);
  const url=editSection(sec,made.public_id);
  const p=await openAt(s,url,width,ready,p=>before?.(p,sec)??Promise.resolve());
  const stored=async()=> (await s.send("GET","/sections/"+sec)).content_json.components as Obj[];
  check((await stored()).filter(x=>x.layout?.row==="pair").length===2,"two parts in a row",await stored());
  return {p,sec,stored,url};
}

// The last part, two adjacent rows, and a full following row. The plan
// widget has its own sentence and sometimes a separate repair button.
export async function hintPage(l:ReturnType<typeof lab>, width:number, part:string, state:string){
  const node=nodeFor(part);
  if(part==="part-plan-cards")node.props.source.offer=l.ids.offers.plans;
  delete node.layout;
  const member=(id:string,row:string)=>({...text(id,"Line"),layout:{row}});
  const components:Obj[]=[next()];
  if(state==="different"){
    components.push(member("previous","first"));node.layout={row:"first"};
  }
  components.push(node);
  if(state==="full")components.push(member("a","second"));
  if(state==="full"||state==="different")components.push(member("b","second"),member("c","second"));
  const sec=await l.s.section("Layout example",components,{activity:"Sample",vertical:"Sample"});
  const p=await openAt(l.s,editSection(sec,l.ids.quote),width,ready);
  await selectPart(p,part,node.question_id);
  await show(p,"Style");await unfoldAll(p);await settle(p);
  return p;
}

// Only drawn words, including the displayed label of each choice in a drawn list.
// Measure text fragments within the control, excluding text the operator entered.
export async function inventory(p:Page){
  return area(p).evaluate((root:any)=>{
    const w=root.ownerDocument.defaultView, out:{word:string;kind:string;place:string;instance:number;cut:boolean;size:string;colour:string;selected:boolean;title:string;disabled:boolean;custom:boolean}[]=[];
    const instances=new Map<any,number>();
    const ctx=root.ownerDocument.createElement("canvas").getContext("2d");
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    for(const e of root.querySelectorAll("*")){
      if(!visible(e)||e.closest("option,svg,textarea,[contenteditable=true],[aria-hidden=true]")) continue;
      const container=e.closest("[data-insp-control],[data-look-key]");
      if(!instances.has(container))instances.set(container,instances.size);
      const place=container?.dataset.inspControl||container?.dataset.lookKey||e.className||e.tagName;
      const c=w.getComputedStyle(e), r=e.getBoundingClientRect();
      const control=e.closest("button,[role=radio],select")??e;
      const base={place:String(place),instance:instances.get(container)!,size:c.fontSize,colour:c.color,title:control.title||"",disabled:control.matches(":disabled,[aria-disabled=true]"),
        custom:/^Custom(?: |$)/.test(control.dataset.inspOption||"")};
      if(e.tagName==="SELECT"){
        ctx.font=c.font;
        for(const o of e.options) if(!o.hidden) out.push({...base,word:o.label,kind:"option",selected:o.selected,
          title:o.title||(o.selected?e.title:""),disabled:base.disabled||o.disabled,custom:/^Custom(?: |$)/.test(o.value),
          cut:ctx.measureText(o.label).width>e.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)+1});
        continue;
      }
      for(const n of e.childNodes){
        if(n.nodeType!==3 || !n.data.trim())continue;
        const range=root.ownerDocument.createRange();range.selectNodeContents(n);
        const rects=[...range.getClientRects()].filter(x=>x.width>.5);
        if(!rects.length)continue;
        const button=e.closest("button,[role=radio],[role=tab]");
        const kind=button?"button":e.closest("label,legend,.form-label")?"label":e.tagName;
        const box=(button|| (c.display==="contents"?e.parentElement:e)).getBoundingClientRect();
        const cut=rects.some(x=>x.left<box.left-1||x.right>box.right+1||x.left<0||x.right>w.innerWidth+1||Math.abs(x.top-rects[0].top)>1);
        out.push({...base,word:n.data.replace(/\s+/g," ").trim(),kind,cut,selected:!!button?.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]")});
      }
    }
    return out;
  });
}
export type Words=Awaited<ReturnType<typeof inventory>>;
