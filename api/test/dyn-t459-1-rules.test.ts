import { logicTab } from "./helpers/dyn-t354-logic";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EDITOR, editSection, openStage, next, words, type Stage, type Tab, type Obj } from "./helpers/t39-stage";
import { T, WIDTHS } from "./dyn-t225-page";
import { offer, save } from "./helpers/dyn-t459-stage";
import { inspect } from "./helpers/dyn-t459-design";

const root = EDITOR + "/admin/leadgen";
const weight = { type:"NumberInputQuestion",question_id:"q_weight",question_key:"weight",internal_field:"weight",answer_type:"number",props:{label:"Weight"} };
const panel = "[data-l1-vars]";
const sample = '[data-l1-answers] [data-l1-row] input[data-l1-sample]';
const button = "[data-l1-save]";
const sections = async (s:Stage, name:string) => {
  const a=await s.section(name+" first",[words("Welcome",1),next(1)]);
  const b=await s.section(name+" weight",[weight,next(2)]);
  const c=await s.section(name+" plan",[words("Your plan",3),next(3)]);
  const q=await s.funnel(name,a,[b,c]);
  return {...q,a,b,c};
};
type Q = Awaited<ReturnType<typeof sections>>;
const variables = (q:Q)=>"/dyn/l1/variables?quote_id="+q.id;
const draft = (n:number) => ({v:1,timers:[],samples:{"answer:weight":n},
  calcs:[{id:"c1",label:"Double weight",tree:{op:"add",args:[{var:"answer:weight"},{var:"answer:weight"}]}}]});
async function openVars(p:Tab,q:Q){
  await p.goto(q.edit+"#tab=dyn-variables");
  const vars = p.locator(panel);
  if(!await vars.isVisible()) {
    const tab=p.locator('[data-tab="dyn-variables"]:visible').first();
    if(await tab.count()) await tab.click();
  }
  await logicTab(p, "Samples");
  await vars.locator('[data-l1-row="ready:today"]').waitFor({state:"attached"});
}
for (const [i,width] of WIDTHS.entries()) {
  describe("piece " + (10+i),()=>{
    let s:Stage;
    beforeAll(async()=>{s=await openStage({runtimeAssets:true});},T);
    afterAll(async()=>{await s?.close();});
    it("T459.2-9 P07:R7-377 before and after placement "+width,async()=>{
      const q=await sections(s,"Placement");
      await s.pages(q.variant,[q.c]);
      const p=await s.open(width,900);
      await openVars(p,q);
      const seen=await p.locator(panel).innerText();
      const issues = /Weight/.test(await p.locator("[data-l1-answers]").innerText()) ||
        /(?:place|add|put).{0,40}(?:section|screen).{0,50}answer|answer.{0,50}(?:add|place).{0,30}(?:section|screen)/i.test(seen.replace(/\s+/g," ")) ? [] :
        ["Weight absent, expected an explanation that placing its section adds answers"];
      await inspect(p,panel,"Opened Variables before placement",issues);
      await s.pages(q.variant,[q.b,q.c]);
      await openVars(p,q);
      expect(await p.locator("[data-l1-answers]").innerText()).toContain("Weight");
      await p.close();
    },T);

    for(const way of ["twice","offline","refused","lost","other"]) it("T459.2-12 P07:R7-269 clear used sample "+way+" "+width,async()=>{
      const q=await sections(s,"Samples "+way);
      await s.send("PUT",variables(q),draft(84));
      const p=await s.open(width,900);
      await openVars(p,q);
      const input=p.locator(sample).first();
      expect(await input.inputValue(),"Opened Weight sample expected stored 84").toBe("84");
      await input.fill("");await input.blur();
      if(way==="other"){
        const second=await s.open(width,900);
        await openVars(second,q);
        await second.locator(sample).first().fill("69");
        await second.locator(sample).first().blur();
        const submit = async (tab:Tab)=> (await Promise.all([tab.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/l1/variables")),tab.locator(button).click()]))[0];
        expect((await submit(second)).ok()).toBe(true);
        expect((await submit(p)).status(),"Stale sample reset expected conflict").toBe(409);
        await openVars(second,q);
        expect(await second.locator(sample).first().inputValue()).toBe("69");
        await second.close();
      } else {
        const original=(await s.send("GET",variables(q))).answers[0].defaultSample;
        await save(p,"/dyn/l1/variables",button,way,async()=>["",String(original)].includes(await input.inputValue()),s);
        await openVars(p,q);
        const data=await s.send("GET",variables(q));
        expect(data.settings.samples,"Clear used Weight then Save expected no override").not.toHaveProperty("answer:weight");
        expect(await input.inputValue()).toBe(String(original));
      }
      await p.close();
    },T);

    it("T459.2-15 P07:R7-268 ready groups, samples and result types "+width,async()=>{
      const q=await sections(s,"Examples");
      const path=variables(q);
      await s.send("PUT",path,{v:1,samples:{},timers:[],calcs:[{id:"c2",label:"Plan date",tree:{op:"if",cond:{groups:[{field:"weight",op:"gt",value:0}]},args:[{var:"ready:today"},{var:"ready:today"}]}}]});
      const p=await s.open(width,900);
      await openVars(p,q);
      const data=await s.send("GET",path);
      const issues=await p.locator("[data-l1-ready]").evaluate((e:any)=>{
        const w=e.ownerDocument.defaultView;
        return Array.from(e.querySelectorAll("li") as any[]).filter((li:any)=>w.getComputedStyle(li).display==="list-item" && w.getComputedStyle(li).listStyleType!=="none").map((li:any)=>"bullet "+li.innerText.slice(0,30));
      });
      const vars=data.data??data;
      const example=vars.answers.find((a:Obj)=>a.label==="Weight");
      if(!example || typeof example.defaultSample!=="number" || example.defaultSample===1) issues.push("Weight expected a useful number, saw "+example?.defaultSample);
      const result=vars.calculationExamples?.c2;
      if(!result || !/[A-Za-z]{3} \d{1,2}/.test(result)) issues.push("if returning Today expected a formatted date, saw "+result);
      const today=vars.ready.find((r:Obj)=>r.id==="ready:today");
      if((today?.sample??today?.defaultSample)!==new Date().toISOString().slice(0,10)) issues.push("expected UTC Today");
      await inspect(p,panel,"Opened Variables",issues);
      await p.close();
    },T);
  });

  describe("piece "+(12+i),()=>{
    let s:Stage;
    beforeAll(async()=>{s=await openStage({runtimeAssets:true});},T);
    afterAll(async()=>{await s?.close();});
    it("T459.2-10 P07:R7-248 empty lists refuse beside Add rule "+width,async()=>{
      const q=await sections(s,"Rules");
      const a=await offer(s,"Stripe A"), b=await offer(s,"Stripe B");
      const id="lga_"+"4".repeat(26);
      s.db.prepare("INSERT INTO leadgen_auctions (public_id,auction_name,auction_type,quote_id) VALUES (?, 'Walk checkout','static',?)")
        .run(id,s.rowId("leadgen_quotes",q.id));
      const path="/dyn/l8/auctions/"+id;
      await s.send("PUT",path+"/members",{members:[{offer:a,share:0},{offer:b,share:100}]});
      const p=await s.open(width,900);
      await p.goto(root+path);
      const mount=p.locator("#l8-r-cond-mount");
      await mount.getByText("+ Add condition",{exact:true}).click();
      await mount.locator('[aria-label="Field"]').selectOption("state");
      for(const op of ["in","not_in"]){
        await mount.locator('[aria-label="Condition"]').selectOption(op);
        await mount.locator(".lg-rb-chip-entry").fill("CA");
        await p.locator("#l8-add-rule").click();
        const line=p.getByText("Add at least one value to each list before saving the rule.",{exact:true}).filter({visible:true});
        const r=await line.first().boundingBox(), add=await p.locator("#l8-add-rule").boundingBox();
        expect.soft(r && add && r.y>=0 && r.y+r.height<=900 && r.x>=0 && r.x+r.width<=width+1 &&
          Math.max(add.y-r.y-r.height,r.y-add.y-add.height)<=12,op+" pressed Add rule saw "+JSON.stringify(r)+" expected message beside "+JSON.stringify(add)).toBe(true);
        expect.soft(await mount.locator(".lg-rb-chip-entry").inputValue()).toBe("CA");
      }
      await inspect(p,"#l8-rule-form","Add rule");
      await p.close();
    },T);

    it("T459.2-11 P07:R7-267 choose funnel in frame picker "+width,async()=>{
      const q=await sections(s,"Frame");
      await s.send("PUT",variables(q),draft(84));
      const p=await s.open(width,900);
      await p.goto(editSection(q.b));
      const frame=p.locator("[data-preview-in]").first();
      await frame.waitFor({state:"attached"});
      const option=await frame.locator("option").filter({hasText:"Frame"}).first().getAttribute("value");
      await frame.selectOption(option!);
      await p.locator('[data-outline-qid="q_weight"] [data-outline-row]').first().click();
      await p.locator('[data-insp-tab-btn="Show when"]:visible').first().click();
      const panel=p.locator("[data-insp-entry]:visible").filter({has:p.locator('[data-insp-tab-btn="Show when"]')}).first();
      const add=panel.getByRole("button",{name:/Add condition|Add rule/}).first();
      if(await add.isVisible()) await add.click();
      await expect.poll(()=>panel.locator("option").allTextContents(),{message:"Chose Frame, expected Double weight among Show when fields"}).toContain("Double weight");
      await inspect(p,"[data-insp-entry]","Show when");
      await p.close();
    },T);

    for(const problem of ["later","deleted","own"]) it((problem==="later"?"T459.2-13 P07:R7-228":"T459.2-14 P07:R7-227")+" "+problem+" rule "+width,async()=>{
      const q=await sections(s,"Screen "+problem);
      const path="/dyn/l12/flow?quote_id="+q.id;
      const target=problem==="own"?q.b:q.c;
      const rule={match:"all",conditions:[{when:"weight",op:"gt",value:10}]};
      const settings={v:1,screens:[{section:target,show_when:rule}]};
      if(problem==="own"){
        const reply=await s.ask("/api/admin/leadgen"+path,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(settings)});
        expect([400,422].includes(reply.status),"Save rule using this screen's own answer expected refusal, saw "+reply.status).toBe(true);
      } else {
        await s.send("PUT",path,settings);
        if(problem==="later") await s.pages(q.variant,[q.c,q.b]);
        else await s.send("PATCH","/sections/"+q.b,{content_json:{components:[words("Removed",2),next(2)]}});
      }
      const p=await s.open(width,900);
      await p.goto(q.edit+"#tab=dyn-flow");
      const row=p.locator('[data-l12-screen="'+target+'"]').first();
      await row.waitFor({state:"attached"});
      if(problem==="own") {
        await row.locator("[data-l12-show-add]").click();
        expect(await row.locator('select[name=rule_field] option[value="weight"]').count(),"Own question available before tap").toBe(0);
      } else {
        const label=await row.locator('[name=rule_field] option:checked').first().textContent();
        const text=await row.innerText();
        expect.soft(problem==="later"? /Weight/i.test(label??"") && /later|after|earlier|before/i.test(text) : /deleted|no longer|removed/i.test(text+" "+label),
          problem+" field showed "+label+" expected saved answer and reason").toBe(true);
        expect.soft(width!==390 || !/on the left/i.test(text),"Library is above at 390").toBe(true);
        await row.locator("[data-l12-rule-remove]").first().click();
        await Promise.all([p.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/l12/flow")),
          p.locator("[data-l12-save]:visible,[data-insp-host-save]:visible").first().click()]);
        const got=await s.send("GET",path);
        expect(JSON.stringify(got.settings?.screens??got.screens??got),"Removed obsolete rule and saved, expected no stale condition").not.toContain('"when":"weight"');
      }
      await inspect(p,'[data-l12-screen="'+target+'"]',"Show this screen");
      await p.close();
    },T);
  });
}

