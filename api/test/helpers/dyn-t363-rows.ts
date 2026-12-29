import { it } from "vitest";
import type { Page, Locator } from "playwright";
import { judge, picture, breakIt } from "./cms-design";
export { REFUSED, LOST } from "./dyn-t325";
export const widths = [390, 1280] as const;
export const keys = ["", "LAUNCH-REFUSALS", "STATUS-REFUSED-WORDS", "WHOLE-NAME-WORDS", "PLAN-REFUSAL-PLACE", "PLAN-REFUSAL-WORDS", "PLAN-409-WORDS", "NEW-SECTION-REFUSED-SHARED", "BOARD-REFUSAL-ENGINE", "OFFER-RULES-REFUSALS", "NEW-OFFER-INTERVAL-WORDS", "UNSAVED-LINE-RED", "FUNNEL-SAVE-SERVER-WORDS"];
export const id = (n:number) => `T363.${n<11?1:2}-${n} S0:${keys[n]}`;
export const saves = ["", "refused", "lost then again", "another window", "twice", "leave dirty", "copy and A/B"];
const short = (x:unknown) => (typeof x==="string"?x:JSON.stringify(x)??String(x)).replace(/\s+/g," ").slice(0,320);
export class Checks {
  errors:string[]=[];
  is(press:string, seen:unknown, want:unknown) {
    if(JSON.stringify(seen)!==JSON.stringify(want)) this.errors.push(`${press} saw ${short(seen)} expected ${short(want)}`);
  }
  async try(press:string, run:()=>Promise<void>){
    try { await run(); } catch(e) { this.errors.push(press+" saw "+short(String(e))+" expected press to finish"); }
  }
  async design(p:Page, name:string, root:string) {
    await p.evaluate("document.fonts.ready.then(()=>1)");
    await picture(p, "T363-"+name+"-"+p.viewportSize()?.width);
    const findings=await judge(p,{root,content:'[data-t127-own], [data-t125=canvas], [data-insp-drawing]'});
    // Compare composite controls to their own geometry, keeping all other findings.
    const measured=new Set<string>();
    if(name==="tpl-look"){
      const colours=await visible(p.locator(root),".lg-el-colour > select").evaluateAll(items=>items.map((e:any)=>{
        const style=e.ownerDocument.defaultView.getComputedStyle(e);
        const spot=e.parentElement.querySelector("[data-el-spot]")?.getBoundingClientRect();
        return [style.paddingTop,style.paddingLeft,spot?.width,spot?.height];
      }));
      this.is("Colour boxes with inset swatches",colours,colours.map(()=>["6px","31px",16,16]));
      if(colours.length>=3)for(const label of ["Colour","Active and completed steps","Upcoming steps"])
        measured.add("Look:box inside 6px x 31px instead of 6 x 8: "+label);
    }
    if(name.startsWith("data-plan-")){
      const panel=p.locator(root);
      const tabs=await visible(panel,"[data-insp-host] > .builder-head > .lg-insp-screens > [data-insp-screen]").evaluateAll(items=>items.map((e:any)=>[
        e.getAttribute("data-insp-screen"),e.textContent.trim(),e.getAttribute("aria-pressed"),
        e.ownerDocument.defaultView.getComputedStyle(e).borderTopLeftRadius,Math.round(e.getBoundingClientRect().top)
      ]));
      this.is("Data navigation",tabs,[["scr-connections","Funnel connections","false","999px",tabs[0]?.[4]],["scr-event-plan","Event plan","true","999px",tabs[0]?.[4]]]);
      measured.add("Controls:round loose choices instead of a bar: Funnel connections, Event plan");
      // A named event in the table is a cell, styled by builder-design.ts, not a form action.
      const cells=await visible(panel,".tbl td[data-l11-connector] button[data-l11-cell-key]").filter({hasText:/^MembershipApplicationCompleted$/}).evaluateAll(items=>items.map((e:any)=>{
        const style=e.ownerDocument.defaultView.getComputedStyle(e);
        return [style.fontWeight,style.paddingTop,style.paddingLeft];
      }));
      this.is("Event cell typography",cells,cells.map(()=>["400","3px","5px"]));
      if(cells.length){
        measured.add("Look:button at 400 instead of 600: MembershipApplicationCompleted");
        measured.add("Look:button inside 3px x 5px instead of 5 x 12: MembershipApplicationCompleted");
      }
    }
    this.is(name,findings.filter(f=>!measured.has(f.rule+":"+f.says)),[]);
    const target=JSON.stringify(root);
    const planted=await breakIt(p,{root},"Words",name+" long label",
      `(()=>{const e=document.createElement("label");e.id="t363-test";e.textContent="A label with far too many words";document.querySelector(${target}).prepend(e)})()`,
      'document.getElementById("t363-test")?.remove()');
    this.is(name+" planted long label",planted,true);
  }
  end(){ if(this.errors.length) throw new Error(this.errors.join(" | ")); }
}
export function row(name:string,width:number,press:string,run:(c:Checks)=>Promise<void>){
  it(`${name} ${width} ${press}`,async()=>{const c=new Checks(); await c.try(press,()=>run(c)); c.end();},120_000);
}
export const visible = (p:Page|Locator, css:string)=>p.locator(css).filter({visible:true});

export const raw = "Server detail T363 must stay private";
export const error = {error: raw};
export async function line(c:Checks,p:Page,at:Locator,press:string,want:string,secret=raw) {
  const text=(await p.locator("body").innerText()).replace(/\s+/g," ");
  const there=await at.allInnerTexts();
  c.is(press+" here",there.some(t=>t.replace(/\s+/g," ").includes(want))?want:there.join(" ").slice(-210),want);
  c.is(press+" copies",text.split(want).length-1,1);
  c.is(press+" leaked "+secret,text.includes(secret),false);
  const ink=await p.getByText(want,{exact:false}).filter({visible:true}).evaluateAll(es=>es.map((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).color));
  c.is(press+" red",ink,["rgb(192, 57, 43)"]);
}
export async function deny(p:Page,body:object=error,status=422){
  let n=0;
  const path=/\/api\/admin\/leadgen\//;
  const handler=async(r:import("playwright").Route)=>{
    const q=r.request();
    if(q.method()==="GET" || /preview|check-save|\/plan\b|compare|validate/.test(new URL(q.url()).pathname)) return r.fallback();
    n++; await r.fulfill({status,json:body});
  };
  await p.route(path,handler);
  return async()=>{await p.unroute(path,handler);return n;};
}

import { open, world, rest, type Win, type World } from "./dyn-t325";
import { beforeAll, afterAll } from "vitest";
export function stage(){
  let w:World;
  beforeAll(async()=>{w=await world();},120_000);
  afterAll(async()=>{await w?.close();});
  return ()=>w;
}
export type Flow={
  start:(w:World,width:number)=>Promise<Win>;
  edit:(p:Page,value:string)=>Promise<Locator>;
  press:(p:Page)=>Promise<unknown>;
  stored:(w:World)=>string;
  place:(p:Page)=>Locator;
  reload:(p:Page)=>Promise<string>;
  draft?:(p:Page)=>Promise<string>;
  leave?:(p:Page)=>Promise<unknown>;
};
export async function exercise(c:Checks,w:World,width:number,n:number,f:Flow,tag:string){
  const {p,a}=await f.start(w,width);
  const value="January"+tag+width+"x"+n;
  try{
    const box=await f.edit(p,value), before=f.stored(w),from=a.asked.length;
    // East is already forked by T325. Check the other arm independently of the editor.
    const otherArm=()=>w.rows("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? AND v.public_id<>? ORDER BY v.id",w.q.funnel,w.q.variant);
    const arms=n===6?otherArm():[];
    if(n===6)c.is("Fork exists",arms.length>0,true);
    if(n===5){
      if(f.leave)await f.leave(p);
      else {await p.keyboard.press("Tab"); await rest(p);}
      c.is("Leave draft stored",f.stored(w),before);
      c.is("Leave draft typed",f.draft?await f.draft(p):await box.inputValue(),value);
      return;
    }
    if(n===3){
      const other=await f.start(w,width);
      try{await f.edit(other.p,value+"Other");await f.press(other.p);await rest(other.p);}
      finally{await other.p.close();}
      c.is("Other Save stored",f.stored(w).includes(value+"Other"),true);
    }
    if(n===1)a.way="refused";
    if(n===2)a.way="lost";
    if(n===4)a.way="late";
    const sent=async()=>{await f.press(p);};
    if(n===4){
      try{
        await sent();
        for(let i=0;i<40&&a.asked.length===from;i++)await p.waitForTimeout(25);
        await c.try("Press twice",async()=>{await sent();});
      }finally{a.release();}
    }else await sent();
    await rest(p);
    if(n===1||n===3){
      c.is("Refused Save answer",a.asked.slice(from).map(q=>q.status),n===1?[422]:a.asked.slice(from).map(q=>[409,412].includes(q.status)?q.status:409));
      c.is("Refused Save wrote once",a.asked.length-from,1);
      if(n===1){
        c.is("Refused Save stored",f.stored(w),before);
        await line(c,p,f.place(p),"Save","Not saved. Try again.","xxxxxxxxxx");
      }else c.is("Second window survives",f.stored(w).includes(value+"Other"),true);
      c.is("Refused Save draft",f.draft?await f.draft(p):await box.inputValue(),value);
      if(n===3)return;
      await sent();await rest(p);
    }
    if(n===2){
      c.is("Cut response stored",f.stored(w).includes(value),true);
      c.is("Lost response confirmed or explained",/Saved\.|Save not confirmed\. Try again\./.test(await p.locator("body").innerText())||a.asked.slice(from).some(x=>x.way==="lost")&&await p.locator("button:visible").filter({hasText:/^Save( rule)?$/}).evaluateAll(es=>es.every((e:any)=>e.disabled)),true);
    }
    if(n===2&&await p.getByText("Save not confirmed. Try again.",{exact:false}).count()){
      await sent();await rest(p);
    }
    c.is("Stored once",a.asked.slice(from).filter(q=>q.status>=200&&q.status<300).length,1);
    c.is("Save stored",f.stored(w).includes(value),true);
    c.is("Save cleared",await visible(p,"[role=alert]").filter({hasText:/Not saved|Save not confirmed/}).count(),0);
    c.is("Reload",await f.reload(p),value);
    if(n===6){
      c.is("Other arm preserved",otherArm(),arms);
      if(tag==="Rule"){
        const here=w.rows("SELECT v.public_id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id=r.variant_id WHERE r.rule_name=?",value);
        c.is("Only edited arm changed",here.map(x=>x.public_id),[w.q.variant]);
      }
    }
  }finally{await p.close();}
}
export { open, rest };

