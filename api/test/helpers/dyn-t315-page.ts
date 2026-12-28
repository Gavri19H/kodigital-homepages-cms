import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { N, world, type One, type Obj, type World, type Tab } from "./dyn-t226-page";
import { editor, go, EDITOR, THEME, go_on, text, stored, funnelRow, type Locator } from "./t41-stage";
import { openPlace } from "./quote-tabs";
import { settle } from "./dyn-t308-pieces";
import { settings, type Setting } from "./dyn-t315-settings";

const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json",import.meta.url),"utf8"));
const entry = (r: Setting) => "part-"+(
  r.control.startsWith("theme-charts/") ? "line-chart" : r.control.startsWith("theme-fonts/") ? "text" : r.control.startsWith("theme-popups/") ? "headline" :
  r.control.includes("checkout-plans") ? "plan-cards" : r.control.includes("fields/") ? "email" :
  r.measure==="selected" || r.control.includes("short-messages") ? "choice" : "button");
const section = (o:One) => new URL(o.edit).pathname.split("/").at(-2)!;
const quote = (o:One) => new URL(o.edit).searchParams.get("quote_id")!;
export const get = (o:Obj,key:string) => key.split(".").reduce<any>((v,k)=>v?.[k],o);
export function put(o:Obj,key:string,v:unknown) {
  const path=key.split("."), last=path.pop()!;
  const parent=path.reduce<Obj>((at,k)=>at[k]??={},o);
  if (v===undefined) delete parent[last]; else parent[last]=v;
}
export async function stage(piece:number) {
  const entries=[...new Set(settings.filter(r=>r.piece===piece).map(entry))];
  const w=await world([...entries,"part-subheadline"]);
  try {
    const theme=(await w.s.send("POST","/themes",{...THEME,name:"Settings "+piece,
      typography:{...THEME.typography,body_font:"Newsreader"}})).item;
    const db=w.s.db as any;
    for(const o of w.parts.values()){
      await w.s.send("PUT","/funnels/"+o.funnel+"/theme",{theme_json:{theme_id:theme.id}});
      if(o.entry==="part-subheadline") continue;
      const id=section(o), c=stored(w.s,id), [head,part]=c.components as [Obj,Obj];
      delete head.props;
      const own=structuredClone(part);
      own.question_id="q_own";
      const other=(k:string)=>structuredClone(sample.screens.find((x:Obj)=>x.entry==="part-"+k).section.content_json.components[1]);
      if(o.entry==="part-line-chart"){
        const scale=other("scale"), bars=other("bars-chart");
        for(const chart of [part,bars,scale]) delete chart.props.dyn;
        scale.props.scale.zones=[{upto:30,label:"Low"},{upto:65,label:"Middle"},{upto:100,label:"High"}];
        delete own.props.dyn.motion;
        c.components=[head,part,bars,scale,own,go_on()];
      } else if(o.entry==="part-text"){
        part.props={role:"body",text:"A first line of body text and a second line for checking the line height."};
        delete own.props.dyn.motion;
        const field=other("email"); field.props={label:"Contact email"};
        c.components=[head,part,own,field,go_on()];
      } else if(o.entry==="part-button"){
        part.props={label:"Continue"};
        delete own.props.dyn.motion;
        own.props.label="Another action";
        c.components=[head,text("q_note","One question"),part,own];
      } else if(o.entry==="part-email"){
        part.props={label:"Contact email",placeholder:"Your address"};
        own.internal_field="second_address"; delete own.props.dyn.motion;
        c.components=[head,part,own,go_on()];
      } else if(o.entry==="part-choice"){
        part.props=piece===14 ? {auto_advance:false} : {dyn:{after_answer:other("answer-toast").props.dyn.after_answer}};
        c.components=[head,part,go_on()];
      } else if(o.entry==="part-plan-cards"){
        delete part.props.plan_cards_look; delete part.props.plans_look; delete part.props.dyn;
        const offer=structuredClone(sample.offers.plans);
        offer.name="Settings plans";
        for(const product of offer.products) if(product.kind==="subscription") product.first_cents=500;
        part.props.source={offer:(await w.s.send("POST","/dyn/l8/offers",offer)).id};
        c.components=[head,part,go_on()];
      } else {
        const notice=await w.s.section("Notice",[text("q_notice","The open pop-up"),go_on()],{activity:"Sample",vertical:"Sample"});
        const variant=db.prepare("SELECT x.public_id AS id FROM leadgen_funnel_variants x JOIN leadgen_funnels f ON f.id=x.funnel_id WHERE f.public_id=?").get(o.funnel).id;
        await w.s.pages(variant,[id,notice,section(w.parts.get("part-subheadline")!)]);
        await w.s.send("PUT","/dyn/l7/settings?quote="+quote(o),{rules:[{id:"notice",popup:notice,
          trigger:{kind:"time_on_screen",seconds:1},where:[id],once:false}]});
      }
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(N(c),id);
    }
    const read=async()=> (await w.s.send("GET","/themes/"+theme.id)).item;
    const peer=w.parts.get("part-subheadline")!;
    const baseline=await read(), sibling=funnelRow(w.s,peer.funnel);
    return {...w,theme:theme.id,baseline,peer,sibling,read,pages:new Map<number,Tab>()};
  } catch(e) { await w.close(); throw e; }
}
export type Desk=Awaited<ReturnType<typeof stage>>;
export function target(w:World,r:Setting) { return w.parts.get(entry(r))!; }
export async function windowFor(w:Desk,width:number){
  let p=w.pages.get(width);
  if(!p){
    p=await editor(w.s,width);
    p.setDefaultTimeout(2500);
    // The common stage forwards admin request bodies as text. Preserve binary multipart bytes.
    await p.route("**/api/admin/media/upload",async route=>{
      const req=route.request();
      const res=await w.s.ask(new URL(req.url()).pathname,{method:req.method(),headers:req.headers(),
        body:req.postDataBuffer() as unknown as string});
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    w.pages.set(width,p);
  }
  return p;
}
const visible={visible:true};
export const control=(p:Tab,r:Setting)=>p.locator('[data-insp-control="'+r.control+'"]').filter(visible).first();
export async function show(p:Tab,o:One,r:Setting,width:number,reload=false) {
  if(reload) { await p.reload(); await p.waitForTimeout(700); }
  else await go(p,EDITOR+"/admin/leadgen/quotes/"+quote(o)+"/edit?funnel="+o.funnel);
  await openPlace(p,"templates");
  const host=p.locator('[data-panel="templates"]');
  const device=host.locator('[data-builder-device="'+(width===390?"mobile":"desktop")+'"]').filter(visible).first();
  if(await device.count() && await device.getAttribute("aria-pressed")!=="true") await device.click();
  await host.locator("[data-template-view=settings]").filter(visible).first().click();
  const [screen,tab]=r.control.split("/");
  await settle(p);
  const trigger=p.locator('[data-insp-screen="'+screen+'"]').filter(visible).first();
  if(!await trigger.count()){
    const parent=host.locator('[data-insp-screen="'+screen+'"]').first().locator("xpath=ancestor::details[not(@open)]/summary").filter(visible).first();
    if(await parent.count()) await parent.click();
    if(!await trigger.count()) throw Error("NOT OFFERED "+screen);
  }
  await trigger.click();
  const field=p.locator('[data-insp-control="'+r.control+'"]').first();
  const name=await field.evaluate((e:any)=>e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"),undefined,{timeout:650}).catch(()=>null);
  const switcher=p.locator('[data-insp-tab-btn="'+(name||tab!.replace(/(^|-)(\w)/g,(_,a,b)=>(a?" ":"")+b.toUpperCase()))+'"]').filter(visible).first();
  if(await switcher.count()) await switcher.click();
  else if(name){
    const toggle=p.locator('[data-insp-tab-btn]').filter(visible);
    for(const btn of await toggle.all()) if(clean(await btn.getAttribute("data-insp-tab-btn"))===clean(name)){await btn.click();break;}
  }
  for(let i=0;i<5 && !await control(p,r).count();i++){
    const fold=field.locator("xpath=ancestor::details[not(@open)]/summary").filter(visible).first();
    if(!await fold.count()) break;
    await fold.click();
  }
  await settle(p);
  if(!await control(p,r).count()) throw Error("NOT OFFERED "+r.control);
  await p.waitForTimeout(300);
}
const titles:Record<string,string>={
  s:"Small",m:"Medium",l:"Large",xl:"Extra large",xxl:"Huge",sm:"Small",md:"Medium",lg:"Large",full:"Pill",
  mid:"Medium",as_written:"As written",capitals_spaced:"CAPITALS, spaced",top_right:"× top right",
  card:"Card over dimmed page",sheet:"Sheet from bottom",side_drawer:"Side drawer",
  sheet_card:"Sheet on phones, card on desktop",toast:"Small toast",above_field:"Above the field",inside_field:"Inside the field",
  strike_muted:"Strike, muted",strike_colour:"Strike in colour",inline:"Under the answers",top:"Top of the screen",bottom:"Bottom of the screen",
  "400":"Regular","500":"Medium","600":"Semi-bold","700":"Bold","800":"Extra bold",space_grotesk:"Space Grotesk",
};
export function label(r:Setting,v:string) {
  if(v==="unset") return r.measure==="popupRadius"?"Funnel default":r.measure==="weight"?"Theme default":"Theme";
  if(r.measure==="shape"&&v==="full") return "Full screen";
  if(r.measure==="popupRadius"&&v==="none") return "Square";
  if(r.measure==="headingSize"&&v==="m") return "Base";
  return titles[v]??(v[0]!.toUpperCase()+v.slice(1));
}
export const clean=(s:unknown)=>String(s??"").toLowerCase().replace(/[\s_'".-]/g,"");
export async function options(b:Locator){
  return b.locator("select").first().locator("option").evaluateAll((list:any[])=>list.filter(e=>!e.disabled).map(e=>({value:String(e.value),name:String(e.textContent).trim()})));
}
export async function choices(r:Setting,b:Locator) {
  if(r.choices[0]==="role") {
    const offered=(await options(b)).map(o=>o.value).filter(v=>/^[a-z][a-z_]+$/.test(v)&&v!=="theme");
    return [...new Set(["accent","success","error","brand_primary",...offered])];
  }
  if(r.choices[0]!=="select") return r.choices;
  if(r.path==="typography.headline_px") return ["16","18","20","22","24","26","28","30","32","36","40","44","48","56","64","72","unset"];
  const fonts=["Newsreader","Inter","Roboto Mono","Poppins","Space Grotesk","Fraunces","Playfair Display","Manrope","DM Sans","Work Sans","Lexend","Roboto"];
  if(r.measure==="bodyFont") fonts.push("same_as_headings");
  return [...new Set([...fonts,...(await options(b)).map(o=>o.value).filter(Boolean)])];
}
// Pack the test runner's local TrueType font as uncompressed WOFF 1.0. A signature alone cannot be drawn.
function fontFile(){
  const req=createRequire(import.meta.url);
  const dir=join(dirname(req.resolve("playwright-core/package.json")),"lib/vite/traceViewer");
  const t=readFileSync(join(dir,readdirSync(dir).find(x=>x.endsWith(".ttf"))!));
  const count=t.readUInt16BE(4),header=Buffer.alloc(44+count*20),chunks=[header];
  header.write("wOFF"); t.copy(header,4,0,4); header.writeUInt16BE(count,12);
  let offset=header.length,total=12+16*count;
  for(let i=0;i<count;i++){
    const a=12+i*16,b=44+i*20,pos=t.readUInt32BE(a+8),len=t.readUInt32BE(a+12);
    const data=Buffer.alloc((len+3)&~3); t.copy(data,0,pos,pos+len);
    t.copy(header,b,a,a+4); header.writeUInt32BE(offset,b+4); header.writeUInt32BE(len,b+8);
    header.writeUInt32BE(len,b+12); t.copy(header,b+16,a+4,a+8);
    chunks.push(data); offset+=data.length; total+=data.length;
  }
  header.writeUInt32BE(offset,8); header.writeUInt32BE(total,16);
  return {name:"settings.woff",mimeType:"font/woff",buffer:Buffer.concat(chunks)};
}
export async function press(p:Tab,r:Setting,v:string) {
  const b=control(p,r), title=label(r,v);
  const button=b.locator('[data-insp-option="'+title+'"],[data-font-picture="'+title+'"]').filter(visible).first();
  if(v==="upload"){
    await b.locator('input[type=file]').first().setInputFiles(fontFile());
    await b.locator("output").filter({hasText:/\.woff/i}).first().waitFor();
  } else if(await button.count()) await button.click();
  else if(v.startsWith("#")){
    const hex=b.locator("[data-insp-hex]").first();
    if(!await hex.isVisible()) await b.locator("[data-insp-own] > :is(summary,button)").first().click();
    await hex.fill(v); await hex.press("Tab");
  } else if(r.measure==="outside"){
    const c=b.locator('input[type=checkbox]').first();
    if(await c.isChecked()!==(v==="true")) await c.setChecked(v==="true",{force:true});
  } else if(await b.locator("select").count()){
    const all=await options(b);
    const pick=all.find(o=>o.value===v)||all.find(o=>v==="unset"&&!o.value)||all.find(o=>[title,v,v+" px"].some(x=>clean(x)===clean(o.name)));
    if(!pick) throw Error("NOT OFFERED "+v+" in "+N(all).slice(0,180));
    await b.locator("select").first().selectOption({value:pick.value});
  } else if(await b.locator('input[type=number]').count()){
    const n=b.locator('input[type=number]').first();
    await n.fill(v); await n.press("Tab");
  } else throw Error("NOT OFFERED "+r.control+" "+title);
  await settle(p);
}
export async function panel(p:Tab,r:Setting){
  return control(p,r).evaluate((e:any)=>{
    const one=(q:string)=>e.querySelector(q),active=one('[aria-pressed=true][data-insp-option],[aria-pressed=true][data-font-picture]');
    const select=one("select"),box=one("input[type=checkbox]");
    if(e.querySelector("[data-insp-hex]")&&/^#/.test(select?.value??"")) return String(select.value);
    return String(active?.getAttribute("data-insp-option")??active?.getAttribute("data-font-picture")??
      (box?box.checked:one("input[type=number]")?.value??select?.value??one("output")?.textContent??""));
  });
}
