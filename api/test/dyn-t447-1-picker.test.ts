// dyn-i-popup-pickers destinations and dyn-l4-action values. The current
// T115 Content panel is opened as in dyn-t03-3-deleted-target.
import { afterAll,beforeAll,describe,it } from "vitest";
import type { Page,Locator } from "playwright";
import { EDITOR,openKit,type Obj } from "./helpers/t02-nothing-lost";
import { click,until,visit } from "./helpers/dyn-t03-rows";
import { judge,picture,labels,twice } from "./helpers/cms-design";

const panel=".studio-cell-inspector",tabs=["Content","Style","Animation","Show when"];
const plain=(label:string)=>[{type:"TextBlock",question_id:"x",props:{role:"body",text:label}},
  {type:"ContinueButton",question_id:"y",props:{label:"Continue"}}];
const button=(screen?:string)=>({type:"ContinueButton",question_id:"b",props:{label:"Tell me more",
  ...(screen?{dyn:{button_action:{do:"go_to",screen}}}:{})}});
const car=(screen:string)=>({type:"DropdownQuestion",question_id:"q_year",question_key:"year",answer_type:"enum",internal_field:"vehicle_year",
  props:{label:"Which year",choice_source:"vehicle",vehicle_asks:"year",dyn:{after_answer:{then:"go_to",go_to:{"2002":screen}}}}});
const N=JSON.stringify;
type Kit=Awaited<ReturnType<typeof openKit>>;
async function seed(kit:Kit){
  const a=await kit.quote("North",[{headline:"Welcome",parts:[...plain("Welcome").slice(0,1),button()]},{headline:"Finish",parts:plain("Finish")}]);
  const b=await kit.quote("South",[{headline:"Other",parts:plain("Other")}]);
  const section=a.sections[0]!, next=a.sections[1]!, other=b.sections[0]!;
  await kit.send("PUT","/variants/"+b.variant,{pages:[section,other].map((section_id,i)=>({name:"Page "+(i+1),slots:[{kind:"fixed",section_id}]}))});
  async function popup(id:string,label:string){
    const made=await kit.send("POST","/sections",{section_name:label,activity:"quote_funnel",vertical:"life",headline_text:label,status:"active",display_mode:"popup",continue_mode:"button",content_json:{components:plain(label)}});
    await kit.send("PUT","/dyn/l7/settings?quote="+id,{rules:[{id:"r0",popup:made.public_id,trigger:{kind:"manual"},where:[section],once:true}]});
    return String(made.public_id);
  }
  const one=await popup(a.id,"North terms"),two=await popup(b.id,"South terms");
  const patch=(components:Obj[])=>kit.send("PATCH","/sections/"+section,{content_json:JSON.stringify({components})});
  await patch([car(next),button(other)]);
  return {a,b,section,next,other,one,two,patch};
}
type Place=Awaited<ReturnType<typeof seed>>;
async function openPage(kit:Kit,at:Place,width:number,quote:boolean){
  const p=await kit.open(width,width===390?844:900);
  const checked=p.waitForResponse(r=>/\/dyn\/check\/section\//.test(r.url()),{timeout:20000});
  await visit(p,EDITOR+"/admin/leadgen/sections/"+at.section+"/edit"+(quote?"?quote_id="+at.a.id+"&funnel="+at.a.funnel:""));
  await p.locator("[data-outline-row=part]").first().waitFor(); await checked;
  return p;
}
async function part(p:Page,kind="button",qid="b"){
  await click(p,'[data-outline-qid="'+qid+'"] [data-outline-row=part]');
  const entry=p.locator('[data-insp-entry="part-'+kind+'"]:visible');
  await entry.locator('[data-insp-tab-btn="Content"]').click();
  return entry.locator('[data-insp-tab="Content"]');
}
async function field(content:Locator,selector:string){
  const p=content.page(),target=content.locator(selector).first();
  await until(p,target,async()=>{
    await content.locator("details:not([open])").filter({has:p.locator(selector)}).locator(":scope > summary:visible").first().click({timeout:2000});
  });
  await target.focus();
  return target;
}
async function design(p:Page,title:string){
  await picture(p,"t447-"+title);
  const findings=[...await judge(p,{root:panel,tabs,tabsAt:panel+" [data-insp-tab-btn]"}),...twice(await labels(p,panel))];
  return findings.map(f=>f.rule+" "+f.says);
}
const option=(s:Locator,id:string)=>s.locator('option[value="'+id+'"]');
const choices=(s:Locator)=>s.locator("option").evaluateAll((es:any[])=>es.map(e=>[e.value,e.textContent,e.closest("optgroup")?.label]));
async function groups(s:Locator,a:string,b:string){
  const rows=await choices(s);
  return rows.some(x=>x[0]===a && x[2]==="North") && rows.some(x=>x[0]===b && x[2]==="South") ? [] :
    ["opened picker, saw "+N(rows)+" expected North and South groups with "+a+" and "+b];
}
function result(lines:string[]){if(lines.length) throw new Error(lines.join(" | ").replace(/\s+/g," "));}
const scope="T447.1-2 P07:R8-079 ";
describe("piece 8",()=>{
  for(const width of [390,1280]) describe("Content "+width,()=>{
    let kit:Kit,at:Place,p:Page;
    beforeAll(async()=>{kit=await openKit();at=await seed(kit);p=await openPage(kit,at,width,true);},60000);
    afterAll(async()=>{await kit?.close();});
    it("T447.1-1 P09:R7-280 current destination "+width,async()=>{
      const content=await part(p),s=await field(content,"select[data-l4=screen]");
      await option(s,at.next).waitFor({state:"attached"});
      const rows=await choices(s);
      const here=rows.find(x=>x[0]===at.section);
      const errors=here && !/\(this screen\)/i.test(here[1]) && !await option(s,at.section).isDisabled()?
        ["Go to a screen saw "+N(here)+" expected (this screen) or unavailable for selection"]:[];
      result([...errors,...await design(p,"current")]);
    },45000);
    it(scope+"saved destination in the other funnel "+width,async()=>{
      const s=await field(await part(p),"select[data-l4=screen]");
      await option(s,at.next).waitFor({state:"attached"});
      await option(s,at.other).filter({hasText:"South 1"}).waitFor({state:"attached",timeout:5000}).catch(()=>{});
      const label=await s.locator("option:checked").allTextContents();
      result(await s.inputValue()===at.other && label.some(x=>x.includes("South 1"))?[]:["open North, saw "+N(label)+" expected saved South 1"]);
    },30000);
    describe("from Sections",()=>{
      let free:Page;
      beforeAll(async()=>{free=await openPage(kit,at,width,false);},40000);
      for(const popup of [false,true]) it(scope+(popup?"pop-ups":"screens")+" grouped by using funnel "+width,async()=>{
        const c=await part(free);
        const action=await field(c,"select[data-l4=action]");
        await action.selectOption(popup?"popup_open":"go_to");
        const s=await field(c,popup?"select[data-l4=popup]":"select[data-l4=screen]");
        await option(s,popup?at.two:at.other).waitFor({state:"attached",timeout:5000}).catch(()=>{});
        const faults=await groups(s,popup?at.one:at.next,popup?at.two:at.other);
        result([...faults,...await design(free,popup?"popups":"screens")]);
      },45000);
      it(scope+"vehicle years, grouped screens, stored answer "+width,async()=>{
        const c=await part(free,"car","q_year");
        const s=await field(c,'select[aria-label="Goes to, 2002"]');
        await option(s,at.next).waitFor({state:"attached"});
        const errors=await groups(s,at.next,at.other);
        const years=await c.locator('select[aria-label^="Goes to, "]').evaluateAll(es=>es.map(e=>e.getAttribute("aria-label")));
        for(let year=1981;year<=new Date().getFullYear()+1;year++) if(!years.includes("Goes to, "+year)) errors.push("car answers missing "+year);
        if(await s.inputValue()!==at.next) errors.push("open car answer 2002 expected saved North 2");
        result([...errors,...await design(free,"years")]);
      },45000);
    });
  });
});
describe("piece 9",()=>{
  for(const w of [390,1280]) it(scope+"Save twice, reload, duplicate section and fork version "+w,async()=>{
    const kit=await openKit();
    try{
      const at=await seed(kit);
      await at.patch([car(at.next),button(at.next)]);
      const p=await openPage(kit,at,w,false), s=await field(await part(p),"select[data-l4=screen]");
      await option(s,at.other).waitFor({state:"attached"});
      await s.selectOption(at.other);
      const path="/sections/"+at.section, writes:string[]=[];
      p.on("request",q=>{if(q.method()==="PATCH" && q.url().endsWith(path)) writes.push(q.url());});
      const saved=p.waitForResponse(r=>r.request().method()==="PATCH" && r.url().endsWith(path));
      await p.locator("#lg-section-save").evaluate((e:any)=>{e.click();e.click();});
      const reply=await saved;
      if(!reply.ok()) throw new Error("Save South 1 saw "+reply.status()+" expected success");
      await p.reload();await p.locator("[data-outline-row=part]").first().waitFor();
      const again=await field(await part(p),"select[data-l4=screen]");
      await option(again,at.other).waitFor({state:"attached"});
      const bad:string[]=[];
      if(writes.length!==1 || await again.inputValue()!==at.other) bad.push("Save twice then reload saw "+N(writes)+" expected one write and South 1");
      const copy=await kit.send("POST",path+"/duplicate",{});
      const fork=await kit.send("POST","/variants/"+at.a.variant+"/fork",{arm:{share_bp:0,start:true}});
      const arm=fork.public_id ?? fork.variant?.public_id ?? fork.variant_public_id;
      const copied=kit.database.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(copy.public_id) as Obj;
      const rows=kit.database.prepare("SELECT s.content_json FROM leadgen_sections s JOIN leadgen_funnel_variant_sections vs ON vs.section_id=s.id JOIN leadgen_funnel_variants v ON vs.variant_id=v.id WHERE v.public_id=?").all(arm) as Obj[];
      for(const [what,values] of [["Duplicate",[copied]],["A/B",rows]] as const){
        if(!values.some(x=>JSON.parse(x.content_json).components.some((n:Obj)=>n.props?.dyn?.button_action?.screen===at.other))) bad.push(what+" saw no saved South 1, expected original destination");
      }
      result(bad);
    }finally{await kit.close();}
  },75000);
});
