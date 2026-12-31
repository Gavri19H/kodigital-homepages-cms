import { describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { EDITOR, openStage, type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import { judge } from "./helpers/cms-design";

const visible = (parent: Page | Locator, selector: string) => parent.locator(selector).filter({visible: true});
const button = (parent: Page | Locator, text: RegExp) =>
  visible(parent, "button, [role=button], summary, a, [role=tab]").filter({hasText: text});
const plan = (p: Page) => visible(p, '.lg-qpanel[data-panel="dyn-connectors"]');
const heads = "thead th, th[scope=col], [role=columnheader]";
const momentTable = (p: Page) => visible(plan(p), "table, [role=table]").filter({
  has: visible(p, heads).filter({hasText: /^\s*Moment\b/i}),
});
const grid = (p: Page) => momentTable(p).filter({
  has: visible(p,"tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)"),
});
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
// The following measurement must still run on a missing mark or stuck menu,
// so it can report what was drawn and take the design picture.
async function waitForPaint(target: Locator, state: "visible"|"hidden"="visible") {
  try { await target.first().waitFor({state}); }
  catch (error) {
    if (!(error instanceof Error && error.name==="TimeoutError")) throw error;
  }
  await frame(target.page());
}
function check(ok: unknown, why: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(why + " — " + JSON.stringify(seen));
}

// T140's first world. Set up through the same editor, once per width. Each
// visit below starts with a real reload, including after a failed assertion.
async function data(p: Page) {
  const tab = visible(p, '[data-insp-screen="scr-event-plan"]');
  for (let n=0; n<4 && !await tab.count(); n++) {
    await openPlace(p, "dyn-connectors");
    await tab.waitFor({timeout:600}).catch(()=>{});
  }
  await tab.waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
  return tab;
}
async function showGrid(p: Page, tab: Locator) {
  if (!await momentTable(p).count()) await tab.click();
  await momentTable(p).waitFor();
  await grid(p).waitFor();
  await frame(p);
}

// As in T140, read the painted label, skipping the ⋯ and menu text. Keep the
// index among all visible rows (including the header and inline editors).
async function readTable(p: Page, ...moments: string[]) {
  const table = grid(p);
  await table.waitFor();
  for (const name of ["Pine"])
    await visible(table,heads).filter({hasText:new RegExp(name,"i")}).waitFor();
  for (const name of moments)
    await visible(table,"tbody tr > :first-child, [role=row] > :first-child")
      .filter({hasText:new RegExp(name,"i")}).first().waitFor();
  return table.evaluate((table:any)=>{
    const all=(e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(el=>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getBoundingClientRect().width>1);
    const cells=(r:any)=>all(r,":scope > :is(th,td,[role=columnheader],[role=rowheader],[role=cell])");
    const rows=all(table,"tr,[role=row]");
    const head=rows.find(r=>r.closest("thead") || r.querySelector("[role=columnheader]")) ?? rows[0];
    const label=(e:any)=>{
      const walker=e.ownerDocument.createTreeWalker(e,4);
      for (let t;t=walker.nextNode();) {
        const owner=t.parentElement;
        if (!owner.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || owner.getBoundingClientRect().width<=1 ||
            owner.closest("input,select,svg,[role=switch]")) continue;
        const text=t.textContent.trim();
        if (/[\p{L}\p{N}]/u.test(text) && !/^(Row|Column) (on|off)$/i.test(text)) return String(text);
      }
      return "";
    };
    const heads=cells(head).map(e=>label(e).toLowerCase());
    const moments=rows.flatMap((r,index)=>{
      const entries=cells(r);
      if (r===head || entries.length<2 || entries[0].colSpan>1) return [];
      const events=entries.slice(1).map(td=>all(td,"button,a,[role=button]")
        .filter(e=>!e.closest("[role=menu]")).map(e=>String(e.innerText).trim())
        .filter(t=>/^(Start|Red|Blue)$/.test(t)));
      const caption=label(entries[0]);
      return [{index,name:caption.toLowerCase(),caption,events}];
    });
    return {heads,rows:moments};
  });
}
type Table = Awaited<ReturnType<typeof readTable>>;
function rowAt(table: Table, name: string) {
  const rows=table.rows.filter(r=>r.name===name.toLowerCase());
  check(rows.length===1,"Expected one moment "+name,table);
  return rows[0]!;
}
function columnAt(table: Table, name: string) {
  const i=table.heads.indexOf(name.toLowerCase());
  check(i>0 && i===table.heads.lastIndexOf(name.toLowerCase()),"Expected one column "+name,table);
  return i;
}
const crossing = (p: Page, row: Table["rows"][number], col: number) =>
  visible(grid(p),"tr,[role=row]").nth(row.index)
    .locator(":scope > :is(th,td,[role=cell],[role=rowheader])").filter({visible:true}).nth(col);
function choices(cell: Locator, pattern: RegExp) {
  const bar = button(cell, pattern);
  const list = visible(cell,"select").filter({has:cell.page().locator("option").filter({hasText:pattern})});
  return {bar,list};
}
async function choose(cell: Locator, pattern: RegExp) {
  const {bar,list}=choices(cell,pattern);
  await bar.or(list).first().waitFor();
  if (await bar.count()) return bar.click();
  const index = await list.locator("option").filter({hasText:pattern}).evaluate((e:any)=>e.index);
  await list.selectOption({index});
}
import {expect} from "vitest";
import {PRESETS} from "../src/public/leadgen/dynamic/l11/shared/presets";
import {API} from "./helpers/t39-stage";
import {settle} from "./helpers/dyn-t437-pieces";

describe("piece 12",()=>{
  for(const width of [390,1280] as const)it("T437.2-9 P09:R7-245 hidden typing and ordinary Continue "+width,async()=>{
    const stage=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
    try{
      const one=await stage.section("Passphrase",[
        {type:"QuestionHeadline",question_id:"title",props:{text:"Choose a passphrase"}},
        {type:"FreeTextQuestion",question_id:"part_password",question_key:"password",internal_field:"stored_pin",answer_type:"string",
          required:false,props:{label:"Passphrase",dyn:{secret:true,hidden_typing:{min_length:4}}}},
        {type:"ContinueButton",question_id:"go",props:{label:"Continue"}}],{vertical:"life"});
      const quote=await stage.send("POST","/quotes",{quote_name:"Spring",activity:"quote_funnel",verticals:["life"],status:"draft"});
      const id=quote.public_id;
      await stage.pages(quote.funnels[0].variants[0].public_id,[one]);
      const path="/dyn/l11/quotes/"+id+"/connectors";
      const account={id:crypto.randomUUID(),name:"Pine",kind:"app_account" as const,preset:"app_account" as const,app_account:{base_url:"https://account.example"}};
      const area:ConnectorsArea={v:1,connectors:[account],plan:[]};
      await stage.send("PUT",path,area);
      const p=await stage.open(width,width===390?844:900);
      p.setDefaultTimeout(5000);
      await p.goto(EDITOR+"/admin/leadgen/quotes/"+id+"/edit");
      await showGrid(p,await data(p));
      const issues:string[]=[];
      const root='.lg-qpanel[data-panel="dyn-connectors"]';
      const inspect=async()=>{
        await settle(p);
        const findings=await judge(p,{root});
        if(findings.length)issues.push("Inspect Event plan saw "+JSON.stringify(findings).slice(0,360)+" expected CMS design");
        const tabs=await visible(p,".lg-qtabs [role=tab]").allInnerTexts();
        if(tabs.map(t=>t.trim()).join()!=="Screens,Look,Logic,Data,Launch")issues.push("Data saw "+tabs+" expected five funnel tabs in order");
      };
      await inspect();
      for(const [moment,name] of [["answer","Answer"],["button_tapped","Button tapped"]] as const){
        const sample=PRESETS.app_account.defaultCells.button_tapped!.find(c=>c.op==="set_password")!;
        const cell={...sample,connector_id:account.id,key:"set-password",rules:{...sample.rules,parts:["go"]}};
        const payload={...area,plan:[{moment,cells:[cell]}]};
        const response=await stage.ask(API+path,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
        const said=await response.text();
        if(![400,422].includes(response.status)||!/hidden.typing|password|create.account/i.test(said))
          issues.push("Save Set the password on "+name+" saw "+response.status+" expected refusal for hidden typing");
        if(response.ok)await stage.send("PUT",path,area);
        try{
          const table=await readTable(p,name);
          const at=crossing(p,rowAt(table,name),columnAt(table,"Pine"));
          const add=button(at,/^\s*\+\s*$/);
          if(!(await add.count())||await add.isDisabled())continue;
          await add.click();await settle(p);
          const save=button(p,/^\s*Save cell\s*$/);
          await save.waitFor();
          const box=save.locator('xpath=ancestor::*[.//select or .//input][1]');
          const action=/^Set the password$/i;
          const {bar,list}=choices(box,action);
          if(!await bar.count()&&!await list.count()){
            const actions=await box.innerText();
            if(!/register|profile|account/i.test(actions))issues.push("Open "+name+" saw "+actions.slice(0,100)+" expected app account actions");
            continue;
          }
          if(await bar.count()&&await bar.first().isDisabled())continue;
          if(await list.count()&&await list.first().locator("option").filter({hasText:action}).isDisabled())continue;
          await choose(box,action);await settle(p);
          await inspect();
          if(await save.isEnabled())await save.click();
          await settle(p);
          const warning=await visible(p,'[role=alert],.form-error,[data-l11-error]').allInnerTexts();
          if(!await save.isVisible()||!/hidden.typing|create.account|password/i.test(warning.join()))
            issues.push(name+" > Set the password saw "+warning+" expected unavailable action or explanation at the cell");
        }catch(e){issues.push("Open "+name+" saw "+String(e).split("\n")[0]+" expected password action or refusal")}
        finally{
          if(moment==="answer"){await p.reload();await showGrid(p,await data(p))}
        }
      }
      expect(issues.join(" | ").replace(/\s+/g," ")).toBe("");
    }finally{await stage.close()}
  },160_000);
});
