import {describe,it} from "vitest";
import {title,verify,short} from "./helpers/dyn-t446-rows";
import {judge} from "./helpers/cms-design";
import {markOlderEngine} from "./helpers/dyn-look-engine-marker";
import {studio,abEditor,records} from "./helpers/dyn-t446-ab";
import type { Page } from "playwright";
import { EDITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { click, texts, until, visit } from "./helpers/dyn-t03-rows";
let kit: Awaited<ReturnType<typeof openKit>>;
const T = 180_000, PANEL = "[data-insp-entry=part-choice]", QUESTION = "Which one suits you";


// T03 with one target left on an unmarked, older stored funnel.

type Answer = [label: string, value: string, id: string, to: string | null];
interface Place { id: string; funnel: string; section: string; next: string; answers: Answer[] }
const question = (answers: Answer[], more: Obj = {}): Obj[] => [
  { type: "ButtonAnswerGroup", question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
    props: { label: QUESTION, auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: { ...Object.fromEntries(answers.filter(a => a[3]).map(a => [a[1], a[3]])), ...more } } } },
    choices: answers.map(([label, value, analytics_id]) => ({ label, value, analytics_id })) },
  { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }];
const row = (at: Place) => (kit.database.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(at.section) as Obj).c as string;
const inStore = (at: Place): Answer[] => { const q = JSON.parse(row(at)).components[0], go = q.props.dyn?.after_answer?.go_to ?? {}; return q.choices.map((a: Obj) => [a.label, a.value, a.analytics_id, go[a.value] ?? null]); };

/* ---------- the editor ---------- */

async function open(at: Place,width:number): Promise<Page> {
  const p = await kit.open(width, 1000);
  await visit(p, `${EDITOR}/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}&funnel=${at.funnel}`);
  await p.locator("[data-outline-row=part]").first().waitFor(); await p.waitForTimeout(1000);
  await answersPanel(p);
  return p;
}
const answersPanel = (p: Page) => until(p, p.locator(`${PANEL} [data-choice-field=label]`).first(), async () => {
  await p.locator("[data-outline-row=part]").filter({ hasText: /Choice/ }).first().click({ timeout: 2000 }); await click(p, '[data-insp-tab-btn="Content"]'); });
const labels = (p: Page) => p.locator(`${PANEL} [data-choice-field=label]`).evaluateAll((l: any[]) => l.map(e => e.value as string));
async function remove(p: Page, label: string) {
  const i = (await labels(p)).indexOf(label), gone = p.locator(`${PANEL} [data-choice-remove]`).nth(i);
  await until(p, gone, () => p.locator(`${PANEL} summary`).filter({ hasText: /^More$/, visible: true }).nth(i).click({ timeout: 2000 }));
  await gone.click(); await p.waitForTimeout(400);
  if ((await labels(p)).includes(label)) throw new Error(`set-up: "${label}" still stands in the panel`);
}
import { setUp, reveal } from "./helpers/t37-controls";
import { next } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
const goal = { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum", required: true, props: { label: "Goal", auto_advance: false },
  choices: [["Gain", "gain"], ["Lose", "lose"]].map(([label, value]) => ({ label, value, analytics_id: value })) };
const missesRouting = (f: Finding) => /Goal/.test(f.text) && /routing|other funnel/i.test(f.text);
const canBeSkipped = (f: Finding) => /Goal/.test(f.text) && /Last/.test(f.text) && /skip|hid|not (be )?shown/i.test(f.text);
const email = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } };

async function setup(){
  const parts=[{type:"TextBlock",question_id:"intro",props:{role:"body",text:"Choose a colour"}},{type:"ContinueButton",question_id:"next",props:{label:"Continue"}}];
  const q=await kit.quote("Colours",["Start","Next","Red"].map(headline=>({headline,parts})));
  const [section,next,target]=q.sections as [string,string,string];
  const answers:Answer[]=[["Red one","red","r",target],["Green one","green","g",null],["Blue one","blue","b",null]];
  const set=(parts:Obj[])=>kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({components:parts}),section);
  set(question(answers));await markOlderEngine(kit.database as never,q.funnel);
  return {...q,section,next,answers,set,target};
}
async function withKit(run:(a:Awaited<ReturnType<typeof setup>>)=>Promise<void>){
  kit=await openKit({seedOffers:false});
  try{await run(await setup());}finally{await kit.close();}
}
for(const width of WIDTHS){
  describe("piece 8",()=>{
    it(title(5,width),()=>withKit(async a=>{
      const p=await open(a,width), label=p.locator(PANEL+" [data-choice-field=label]").nth(1);
      await label.fill("");await label.blur();
      await p.locator("#lg-section-save").click();
      const seen=(await texts(p)).filter(s=>/answer116|missing.*label|label.*missing|enter.*label|add.*label|needs?.*label|answer.*name|name.*answer/i.test(s));
      const faults=(await judge(p,{root:PANEL,panelSpacing:true})).map(f=>f.says);
      const near=await label.evaluate((e:any)=>e.closest("[data-choice-index],li,fieldset")?.innerText??e.parentElement.parentElement.innerText);
      if(seen.length!==1||!short(seen[0]!)||!near.includes(seen[0]!)||/\(one\)|answer116/.test(seen.join("")))faults.push("saw "+JSON.stringify(seen)+" near "+near.slice(0,140));
      verify("Clear second answer label, Save, expected one short message there",faults);
    }),T);
    for(const n of [6,7])it(title(n,width),()=>withKit(async a=>{
      const parts=question(a.answers);
      if(n===7){
        delete parts[0]!.props.dyn;
        parts[1]!.props.dyn={button_action:{do:"go_to",screen:a.target}};
      }
      a.set(parts);
      kit.database.exec("PRAGMA foreign_keys=OFF");
      kit.database.prepare("DELETE FROM leadgen_sections WHERE public_id=?").run(a.target);
      const p=await open(a,width);
      await p.locator(PANEL+" [data-choice-field=label]").nth(1).fill("Emerald");
      await click(p,"#lg-section-save");
      await p.locator("[data-studio-validation-chip]").click();
      const panel=p.locator("[data-studio-check-panel]");
      await panel.waitFor();
      const lines=(await panel.innerText()).split("\n").filter(s=>/deleted|gone|no longer|missing|not exist/i.test(s));
      const expected = n === 6 ? '“Which one suits you”: The answer “Red one” goes to a deleted screen. Choose another.'
        : '“Continue”: A button goes to a deleted screen. Choose another.';
      verify("Save question → Checks expected "+expected,lines.length&&lines.every(s=>s.includes(expected)&&!s.includes("lgs_"))?[]:["saw "+JSON.stringify(lines)]);
    }),T);
  });
  describe("piece 9",()=>{
    for(const mode of ["refuse","lost","another window","twice"] as const)it(title(22)+" "+mode+" "+width,()=>withKit(async a=>{
      const p=await open(a,width);
      await remove(p,"Red one");
      const path="/sections/"+a.section, save=p.locator("#lg-section-save");
      if(mode==="another window")await kit.send("PATCH",path,{section_name:"Other window"});
      let sent=0;
      kit.rule.refuse=r=>{
        if(r.method!=="PATCH"||!r.path.endsWith(path))return null;
        sent++;
        if(sent===1&&mode==="refuse")return Response.json({error:"private_detail"},{status:400});
        if(sent===1&&mode==="lost")return "lost";
        return null;
      };
      await save.click({clickCount:mode==="twice"?2:1});
      await p.waitForLoadState("networkidle");
      const bad:string[]=[];
      if(mode==="refuse"){
        const text=await p.locator("body").innerText();
        if(!text.includes("Not saved. Try again.")||text.includes("private_detail")||inStore(a).length!==3||(await labels(p)).length!==2)bad.push("refusal lost edit, leaked server detail or wrong retry message");
      }
      if(mode==="refuse"||mode==="lost"){
        if(await save.isEnabled())await save.click();
        await p.waitForLoadState("networkidle");
      }
      if(mode==="another window"){
        const name=kit.database.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(a.section).section_name;
        if(name!=="Other window")bad.push("overwrote other window");
        if(inStore(a).length===3&&!(await p.locator("body").innerText()).match(/changed|reload|another|not saved/i))bad.push("silently discarded removal");
      }else{
        const got=inStore(a);
        if(JSON.stringify(got)!==JSON.stringify(a.answers.slice(1)))bad.push("expected two intact answers, stored "+JSON.stringify(got));
        if(sent!==(mode==="refuse"?2:1))bad.push("PATCH count "+sent);
        const again=await open(a,width);
        if(JSON.stringify(await labels(again))!==JSON.stringify(["Green one","Blue one"]))bad.push("reload "+JSON.stringify(await labels(again)));
      }
      verify("Remove final targeted answer → Save "+mode,bad);
    }),T);
  });
  describe("piece 10",()=>{
    it(title(23,width),async()=>{
      const k=await studio();
      try{
        const q=await records(k,"preview"),p=await k.open(width),editor=await abEditor(k,p,q);
        await editor.save(25);await editor.stop();await editor.reload();
        const bad:string[]=[];
        for(let i=0;i<12;i++){
          await p.locator("#lg-ab-preview-session").fill("visitor"+i);
          const response=p.waitForResponse(r=>r.url().includes("/assignment-preview?"));
          await p.locator("[data-preview-assignment]:visible").first().click();
          const pick=await (await response).json();
          if(pick.variant.variant_label!=="B")bad.push("visitor"+i+" got "+pick.variant.variant_label);
        }
        verify("Stopped 25/75 test, expected every preview to match B",bad);
      }finally{await k.close();}
    },T);
    it(title(26,width),async()=>{
      const t=await setUp();
      try{
        await t.page.setViewportSize({width,height:900});
    const welcome = await t.plain("Welcome"), middle = await t.plain("Middle"), last = await t.plain("Last"), gain = await t.plain("Gain page");
    const g = await t.screen("Goal", [email,goal, next, { type: "ContinueButton", question_id: "b_jump", conditional:{when:"email",op:"eq",value:"visitor@example.org"}, props: { label: "Jump" } }]);
    const q = await t.funnel("Main", welcome, [g, middle, last]);
    await t.second(q, "Gain", [gain]);
    t.kit.live(q);
    const id = { goal: g.public_id, last: last.public_id };
    await t.op.screen(g.public_id, q.id); await t.op.part("b_jump");
    await t.page.locator("#l4-action:visible").selectOption({ label: "Go to a chosen screen" });
    const destination = t.page.locator('[data-insp-entry="part-button"]:visible select[data-l4="screen"]');
    await reveal(destination);
    await destination.filter({ visible: true }).selectOption({ label: "Last" });
    await t.op.saveScreen();
    await t.op.board(q.id, q.funnel); await t.op.newRule("Gain", "gain", "Gain"); 
    await t.op.screen(id.last!, q.id); await t.op.sectionRow(); await t.op.tab("Show when");
    await t.page.locator("[data-l12-show-add]:visible").click();
    await t.page.locator("[name=rule_field]:visible").selectOption({ label: "Goal" });
    await t.page.locator("[name=rule_op]:visible").selectOption({ label: "is" });
    await t.page.locator("[name=rule_value]:visible").selectOption({ label: "Lose" });
    await t.op.saveScreen(/l12\/flow/);
        const findings=await t.list(q);
        const mine=findings.filter(f=>f.kind==="warning");
        verify("Check typed-email Jump on Goal expected both routing and hidden Last warnings",
          mine.some(missesRouting)&&mine.some(canBeSkipped)?[]:["saw "+JSON.stringify(mine)]);
      }finally{await t.close();}
    },T);
  });
}
