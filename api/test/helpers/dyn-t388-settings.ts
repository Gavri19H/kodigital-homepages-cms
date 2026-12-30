import { isDeepStrictEqual as equal } from "node:util";
import { phone,N,type World,type Tab,type Obj } from "./dyn-t226-page";
import { Row as Part, setup } from "./dyn-t309-table";
import { quiet,type Ed } from "./dyn-t308-page";
import { get } from "./dyn-t315-page";
import { checkStand,rowStand,type Drawn } from "./setting-check";
import { editor } from "./t41-stage";
import { unfold,API } from "./t39-stage";
import { settle,line,pressAndHear } from "./dyn-t247-pieces";
import { observe,draw } from "./dyn-t388-draw";

export type Value=string|number|boolean|null;
export type Choices=Record<string,Value>;
export type Setting={
  n:number; name:string; part:string; control:string; path:string;
  measure:string; choices:Choices; preset:Obj;
};
type Fixture=Awaited<ReturnType<typeof setup>>;
const component=(b:Obj):Obj=>b.content_json.components[1];
const colour=(r:Setting)=>["boxColour","link"].includes(r.measure);
const numeric=(r:Setting)=>["seconds","from","px"].includes(r.measure);
const stored=(body:Obj,r:Setting):Value=>{
  const value=get(component(body),r.path);
  return r.measure==="count"?value!=null:value??null;
};
function baseline(f:Fixture,r:Setting) {
  const body=structuredClone(f.clean), c=component(body);
  delete c.look;
  delete c.design_overrides;
  delete c.layout;
  const numbers="100 and 200";
  switch(r.part) {
    case "part-text": c.props={role:r.measure==="size"?"heading":"body",text:numbers}; break;
    case "part-headline": c.props={}; body.headline_text=numbers; break;
    case "part-subheadline": c.props={}; body.subheadline_text=numbers; break;
    case "part-divider": c.props={variant:"line"}; break;
    case "part-legal": c.props={html:'Read our <a href="/terms">terms</a> first.'}; break;
    case "part-card": c.props={dyn:{card_border:"accent",card_detail:{border_px:3}}}; break;
    case "part-columns": c.props={mobile:"keep"}; break;
    case "part-group": c.props=r.measure==="mobile"?{direction:"horizontal"}:r.measure==="direction"?{mobile:"keep"}:{}; break;
    case "part-grid": c.props={}; break;
  }
  if (r.measure==="corner") c.layout={width:"s"};
  if (Object.keys(r.preset).length) c.props.dyn=structuredClone(r.preset);
  return body;
}
const errorText=(e:unknown)=>String(e instanceof Error?e.message:e).split("\n")[0]!.slice(0,180);
const visible={ visible:true };
export class Session extends Part {
  current!: Setting;
  dirty=true;
  visitTab?: Tab;
  
  constructor(w:World, f:Fixture, p:Tab) {
    super(w,f.entry.slice(5),{task:"T388",name:"settings",slug:"",parts:[f.entry],run:async()=>{}},f,p);
  }
  override get controlId() { return this.current.control; }
  override async open() {
    const {p,current:r}=this;
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    const entry=p.locator('[data-insp-entry="'+r.part+'"]').filter(visible).first();
    for (let i=0;i<6 && !await entry.count();i++) {
      await settle(p);
      const view=p.locator('[data-outline-view="'+r.part+'"]').first();
      const row=p.locator('[data-outline-qid="'+this.f.q+'"] [data-outline-row]').first();
      const target=await view.count()?view:row;
      if (await target.count()) await target.evaluate((e:any)=>e.click());
      await p.waitForTimeout(150);
    }
    if (!await entry.count()) throw Error("NOT OFFERED "+r.part+" inspector");
    const tabs=r.control.includes("/animation/")?["Animation","Timing","Style"]:["Style"];
    for (const tab of tabs) {
      if (await this.control.count()) return;
      const btn=entry.locator('[data-insp-tab-btn="'+tab+'"]').filter(visible).first();
      if (await btn.count() && await btn.getAttribute("aria-selected")!=="true") {
        await btn.click(); await settle(p);
      }
      if (!await this.control.count() && await entry.locator('[data-insp-control="'+r.control+'"]').count()) {
        await unfold(p,r.control);
      }
    }
    if (!await this.control.count()) throw Error("NOT OFFERED "+r.control);
  }
  async picked():Promise<string> {
    const c=this.control.first(),check=c.locator('input[type=checkbox]').first();
    if (await check.count()) return await check.isChecked()?"On":"Off";
    if (colour(this.current)) return c.locator("select").first().inputValue();
    if (numeric(this.current)) return c.locator('input[type=number]').first().inputValue();
    return this.control.first().evaluate((e:any)=>{
      const w=globalThis as any;
      const shown=(a:any)=>a.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
      const all=(sel:string)=>[...e.querySelectorAll(sel)].filter(shown);
      const select=all("select")[0], field=all("input:not([type=radio]):not([type=checkbox])")[0];
      if (select) return String(select.selectedOptions[0]?.text.trim()??"");
      if (field) return String(field.value);
      return all("button,[role=radio]").filter(a=>a.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true],.active,.is-active,.btn-primary")||w.getComputedStyle(a).backgroundColor==="rgb(27, 58, 92)")
        .map(a=>(a.innerText||a.getAttribute("aria-label")||"").trim()).join("+");
    });
  }
  async choose(name:string, keyboard:boolean, issues:string[]) {
    const c=this.control.first(), list=c.locator("select").filter(visible).first();
    const box=c.locator("input[type=number]").filter(visible).first();
    const check=c.locator("input[type=checkbox]").first();
    const numericInput=numeric(this.current), select=await list.count()>0;
    const toggle=await check.count()>0;
    const button=toggle?check:select?list:numericInput?box:c.locator("button,[role=radio]").filter(visible)
      .filter({hasText:new RegExp("^\\s*"+name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$")}).first();
    if (!await button.count()) throw Error("NOT OFFERED "+name+" in "+this.controlId);
    if (keyboard) {
      await button.focus();
      await this.p.keyboard.press("Shift+Tab"); await this.p.keyboard.press("Tab");
      if (!await button.evaluate((e:any)=>e.ownerDocument.activeElement===e)) {
        issues.push("Tab missed choice"); await button.focus();
      }
    }
    if (numericInput) {
      await box.fill(name); await box.press("Tab");
    } else if (select) {
      await list.focus();
      if (colour(this.current)) await list.selectOption({value:name});
      else await list.selectOption({label:name});
    } else if (keyboard) await button.press("Space");
    else await button.click();
    await settle(this.p);
    if (!numericInput && !await c.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement))) issues.push("focus left setting");
  }
  async reset() {
    const reset=this.control.locator("button").filter(visible).filter({hasText:/^\s*(Reset|↺)/i})
      .or(this.control.locator('button[aria-label^="Reset"],button[title^="Reset"]').filter(visible)).first();
    if (!await reset.count()) throw Error("NOT OFFERED Reset "+this.controlId);
    await reset.click(); await settle(this.p);
  }
  async canvasReading() {

    const {p}=this, desktop=this.size===1280;
    await quiet(p as Ed);
    const sw=p.locator('[data-canvas-switch="'+(desktop?"desktop":"mobile")+'"]').first();
    if (await p.locator(phone).evaluate((e:any)=>e.contentWindow.innerWidth>=900)!==desktop) {
      await sw.evaluate((e:any)=>e.click()); await settle(p);
    }
    await p.waitForFunction(({phone,desktop,q})=>{
      const win=(globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth>=900)===desktop && !!win.document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
    },{phone,desktop,q:this.f.q});
    const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
    if (!frame) throw Error("no canvas");
    await frame.evaluate(async()=>{
      const w=globalThis as any;
      await w.document.fonts.ready;
      for (const a of w.document.getAnimations()) if (isFinite(a.effect.getComputedTiming().endTime)) a.finish();
    });
    return frame;
  }
  async visitorPage() {
    if (!this.visitTab) {
      const v=this.visitTab=await this.w.s.open(this.size,844) as Tab;
      v.setDefaultTimeout(3500);
      await v.addInitScript(observe,this.f.q);
      await v.goto("https://one.test/lg/"+this.f.slug);
    } else await this.visitTab.reload({waitUntil:"domcontentloaded"});
    const v=this.visitTab;
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await settle(v);
    return v;
  }
  async close(){
    await Promise.all([this.visitTab?.context().close(), this.p.context().close()]);
  }
}
export async function start(w:World,part:string,width:number) {
  const f=await setup(w,part.slice(5));
  const page=await editor(w.s,width) as unknown as Ed;
  page.busy=new Set();
  page.on("request",req=>{ if (req.url().includes("/admin/") && req.resourceType()!=="document") page.busy.add(req); });
  page.on("requestfinished",req=>{page.busy.delete(req);});
  page.on("requestfailed",req=>{page.busy.delete(req);});
  const row=new Session(w,f,page);
  await page.addInitScript(observe,f.q);
  try {
    await row.start(false);
    page.setDefaultTimeout(3500);
    return row;
  } catch(e){ await row.close(); throw e; }
}

// A section setting issues one PATCH. There is no second record, archive,
// delete or duplicate action on these controls.
async function failures(row:Session,r:Setting) {
  row.current=r;

  const {p,replies}=row, issues:string[]=[];
  const name="Thick";
  await row.open();
  await row.choose(name,false,issues);
  const unconfirmed="Save not confirmed. Try again.";
  replies.way="refused";
  const refused=await pressAndHear(p,row.saveButton,row.mine,line(p,"Not saved. Try again."));
  if (refused || await row.picked()!==name || (await p.locator("body").innerText()).includes("x".repeat(100)) || stored(await row.f.read(),r)!==null) issues.push("refusal "+refused);
  const path=API+row.section;
  let offline=true;
  const events:string[]=[];
  const match=(url:URL)=>url.pathname===path;
  await p.route(match,async route=>{
    const method=route.request().method();
    events.push(method);
    if (!offline) return route.fallback();
    if (method==="GET") return route.abort("internetdisconnected");
    return route.fulfill({status:503,body:"service unavailable"});
  });
  try {
    const error=await pressAndHear(p,row.saveButton,row.mine,line(p,unconfirmed));
    if (error || await row.picked()!==name) issues.push("offline "+error+" "+events);
    offline=false; events.length=0;
    const n=replies.asked.length;
    replies.way="lost";
    const reply=p.waitForResponse(res=>row.mine(res.request().method(),new URL(res.url()).pathname));
    await row.saveButton.click();
    const all=p.locator("[data-insp-save-all]").filter(visible);
    if (await all.count()) await all.first().click();
    await (await reply).finished().catch(()=>null);
    await settle(p);
    if (await line(p,unconfirmed).count()) {
      await row.saveButton.click();
      await settle(p);
    }
    if (events[0]!=="GET" || replies.asked.length!==n+1 || replies.asked.at(-1)?.status!==200 ||
      await line(p,unconfirmed).count() || await row.picked()!==name || stored(await row.f.read(),r)!=="thick")
      issues.push("retry must read first and send once "+events);
  } finally { await p.unroute(match); }
  if (issues.length) throw Error(detail("Save "+name,await read(row,issues),issues));
}

type Reading={panel:string;canvas:string;visitor:string;value:Value|string};
const empty=():Reading=>({panel:"?",canvas:"?",visitor:"?",value:"?"});
function detail(step:string,last:Reading,issues:string[]){
  return (step+" panel="+N(last.panel)+" stored="+N(last.value)+" canvas="+last.canvas+
    " visitor="+last.visitor+" "+issues.join(", ")).replace(/\s+/g," ");
}
async function read(s:Session,issues:string[],want?:Value) {
  const r=s.current, result=empty();
  const capture=async(key:keyof Reading,fn:()=>Promise<any>)=>{
    try { result[key]=await fn(); } catch(e){ issues.push(key+" "+errorText(e)); }
  };
  await capture("value",async()=>stored(await s.f.read(),r));
  const value=want===undefined?result.value:want;
  await Promise.all([
    capture("panel",()=>s.picked()),
    capture("canvas",async()=>{
      const frame=await s.canvasReading();
      const reading=await draw(frame,r,s.f.q,s.f.head,value);
      if(!reading.ok) issues.push("canvas does not draw "+N(value));
      return reading.actual;
    }),
    capture("visitor",async()=>{
      const p=await s.visitorPage();
      const reading=await draw(p,r,s.f.q,s.f.head,value);
      if(!reading.ok) issues.push("visitor does not draw "+N(value));
      if(r.measure==="tablet"){
        try {
          await p.setViewportSize({width:768,height:900});
          await settle(p);
          const tablet=await draw(p,r,s.f.q,s.f.head,value);
          if(!tablet.ok) issues.push("768 visitor "+tablet.actual);
        } finally {await p.setViewportSize({width:s.size,height:844});}
      }
      return reading.actual;
    })
  ]);
  if(!samePaint(result.canvas,result.visitor,r)) issues.push("canvas and visitor differ");
  return result;
}
function samePaint(a:string,b:string,r:Setting){
  if(a===b) return true;
  if(r.measure==="seconds") return Math.abs(Number(a)-Number(b))<200;
  if(r.measure==="from"||r.measure==="speed") return Math.abs(Number(a)-Number(b))<7;
  if(r.measure==="split") return Math.abs(Number(a)-Number(b))<.015;
  if(r.measure==="corner") return a.split(",")[0]===b.split(",")[0]&&
    Math.abs(Number(a.split(",")[1])-Number(b.split(",")[1]))<.02;
  return false;
}
export async function exercise(s:Session,r:Setting,red:string[]){
  s.current=r;
  try {
    const seed=baseline(s.f,r);
    if(!equal(s.body,seed)||s.dirty){
      await s.seed(seed);
      s.body=seed;
      await s.p.reload({waitUntil:"domcontentloaded"});
    }
    s.dirty=true;
    await s.open();
    const choices:Choices={...r.choices};
    if(colour(r)){
      const options=await s.control.first().locator("select option").evaluateAll((es:any[])=>es.map(e=>({
        key:String(e.value), absent:e.hasAttribute("data-insp-absent"),disabled:e.disabled
      })));
      for(const key of Object.keys(choices)) delete choices[key];
      for(const o of options) if(!o.disabled && (o.absent||/^[a-z]+(_[a-z]+)*$/.test(o.key))) choices[o.key]=o.absent?null:o.key;
      for(const key of ["brand_primary","brand_secondary","accent","success","error","page_background","card_background","surface_wash","border","text_primary","text_muted","button_primary_bg","button_primary_text","button_secondary_bg"]) if(!(key in choices)) choices[key]=key;
      if(!Object.values(choices).includes(null)) choices.Automatic=null;
    }
    const at="content_json.components.1.";
    const view=(d:{actual:string;ok:boolean},value:Value):Drawn=>({saw:d.actual,...(!d.ok&&{no:"does not draw "+N(value)})});
    const found=await checkStand({
      id:r.name, control:r.control, width:s.size, choices, owners:[at+r.path],
      alike:(a,b)=>samePaint(a,b,r),
      ...(r.measure==="count" && {stores:(value:Value)=>value?{}:null}),
      // `draw` judges each value where it is drawn; without a value the part draws what stood before.
      wrong:(_,value,saw,before)=>value!==null||samePaint(saw,before,r)?"":before,
      differ:["hug","height","sub","edge","lineWidth"].includes(r.measure),
    },rowStand(s,()=>settle(s.p),
      async(_,value)=>view(await draw(await s.canvasReading(),r,s.f.q,s.f.head,value),value),
      async(_,value)=>{
        const p=await s.visitorPage(), d=view(await draw(p,r,s.f.q,s.f.head,value),value);
        if(r.measure!=="tablet") return d;
        try {
          await p.setViewportSize({width:768,height:900});
          await settle(p);
          const tablet=await draw(p,r,s.f.q,s.f.head,value);
          return tablet.ok?d:{...d,no:"at 768 "+tablet.actual};
        } finally { await p.setViewportSize({width:s.size,height:844}); }
      }));
    red.push(...found);
    s.dirty=found.length>0;
    if(r.n===9) { s.dirty=true; await failures(s,r); }
  }catch(e){ red.push(r.control+" "+errorText(e)); }
}
