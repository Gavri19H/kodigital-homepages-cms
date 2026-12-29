// The T115 all-parts fixture and outline picker. Keep each screen open across its tab checks.
import {readFileSync} from "node:fs";
import {describe,it,expect,beforeAll,afterAll} from "vitest";
import {API,editSection} from "./helpers/t39-stage";
import {openStage,editor,type Stage,type Page,type Locator} from "./helpers/t41-stage";
import {loadFixture,type Fixture,type FixtureIds} from "./helpers/dyn-look-p05-fixture-load";
import {markOlderEngine} from "./helpers/dyn-look-engine-marker";
import {saveSection} from "./helpers/dyn-look-section-save";
const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("field_allparts_", "answer")
  .replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt")) as Fixture
const area=(p:Page)=>p.locator(".studio-cell-inspector");
const active=(p:Page)=>area(p).locator("[data-insp-entry]:visible").first();
const tab=async(p:Page,name:string)=>{
 const t=area(p).locator('[data-insp-tab-btn="'+name+'"]:visible').first();
 await t.click(); expect(await t.getAttribute("aria-selected")).toBe("true");
};
async function folds(p:Page){
 for(const f of await active(p).locator("details:not([open])>summary:visible").all())if(await f.isVisible())await f.click();
}
function setup(width:number){
 let s:Stage,ids:FixtureIds,p:Awaited<ReturnType<typeof editor>>,current="";
 beforeAll(async()=>{
   s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
   const fixture=structuredClone(sample);
   const components=(id:string)=>(fixture.screens.find(x=>x.entry===id)!.section.content_json as any).components;
   const nodes=components("part-cycle")[1].props.cycle.nodes;
   ["Stress","Cravings","Weight Gain"].forEach((label,i)=>nodes[i].label=label);
   ids=await loadFixture(async(method,path,body)=>{
     const r=await s.ask(API+path,{method,headers:{"content-type":"application/json"},body:JSON.stringify(body)});
     return {status:r.status,text:await r.text()};
   },fixture,id=>markOlderEngine(s.db as never,id));
   p=await editor(s,width);p.setDefaultTimeout(6000);
   await p.setViewportSize({width,height:width===1280?900:844});
 },180000);
 afterAll(async()=>{await s?.close()},60000);
 function read(id:string){
   const r=s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(ids.sections[id]!) as any;
   return JSON.parse(r.content_json).components as any[];
 }
 async function pick(id:string,name:string,force=false){
   if(force||current!==id){
     await p.goto(String(editSection(ids.sections[id]!,ids.quote)),{waitUntil:"load",timeout:15000});
     await p.locator("[data-outline-current-section]:visible").first().waitFor();
     await p.evaluate("document.fonts.ready.then(()=>true)");
     current=id;
   }
   const qid=read(id)[1].question_id;
   await p.locator(id==="part-exit-offer"?'[data-outline-view="'+id+'"]:visible':'[data-outline-qid="'+qid+'"] [data-outline-row]').first().click();
   await area(p).locator('[data-insp-entry="'+id+'"]:visible').first().waitFor();
   await tab(p,name);
   return p;
 }
 return {pick,read,page:()=>p};
}
const timeout=120000;
for(const width of [390,1280]){
 describe("piece 7",()=>{
  const h=setup(width);
  it(`T479.1-4 S0:CLAIM-NOTE-LONG open Claim ${width}`,async()=>{
    const p=await h.pick("part-exit-offer","Content");
    const slot=active(p).locator('[data-insp-control$="/claim-button"]');
    const note=slot.locator(".form-help:visible,[role=status]:visible,a:visible,button:visible").filter({hasText:/\S/}).first();
    const got=await note.evaluate((e:any)=>{
      const d=e.ownerDocument,range=d.createRange();range.selectNodeContents(e);
      const rgb=d.defaultView.getComputedStyle(e).color.match(/\d+/g).map(Number);
      return {words:e.innerText.trim(),lines:new Set([...range.getClientRects()].map((r:any)=>r.top)).size,
        blue:rgb[2]>rgb[0]+45&&rgb[2]>rgb[1]+20,link:!!e.closest("a[href],button:enabled,[role=link],[role=button]")};
    });
    expect.soft(got.words.split(/\s+/).length,"Claim → "+got.words+" should be shorter than ten words").toBeLessThan(10);
    if(width===1280)expect.soft(got.lines,"Claim note → one line").toBe(1);
    expect([got.blue,/›$/.test(got.words)],"Claim note → blue arrow only for action").toEqual([got.link,got.link]);
  },timeout);
  it(`T479.1-7 S0:ALWAYS-TWICE open Show when ${width}`,async()=>{
    const p=await h.pick("part-card","Show when");await folds(p);
    const summary=active(p).getByText("Always",{exact:true}).filter({visible:true}).first();
    if(await summary.count() && await summary.evaluate((e:any)=>!!e.closest("button")))await summary.click();
    const count=await active(p).evaluate((root:any)=>{
      const copy=root.cloneNode(true);
      for(const [i,e] of [...root.querySelectorAll("*")].entries() as any){
        const target=copy.querySelectorAll("*")[i];
        if(!e.getClientRects().length)target.hidden=true;
        if(e.tagName==="SELECT")target.setAttribute("data-word",e.selectedOptions[0]?.textContent??"");
      }
      return [...root.querySelectorAll("*")].reduce((n:number,e:any)=>{
        if(!e.getClientRects().length||e.tagName==="OPTION")return n;
        const text=e.tagName==="SELECT"?e.selectedOptions[0]?.textContent:[...e.childNodes].filter((c:any)=>c.nodeType===3).map((c:any)=>c.textContent).join(" ");
        return n+(text?.match(/\bAlways\b/g)?.length??0);
      },0);
    });
    expect(count,"open rule → visible Always occurrences").toBe(1);
  },timeout);
  it(`T479.1-18 S0:CARD-SHADOW-BORDER-TWICE Card Style ${width}`,async()=>{
    const p=await h.pick("part-card","Style");await folds(p);
    const names=(await active(p).innerText()).split("\n").map(t=>t.trim());
    for(const [a,b] of [["Shadow","Theme shadow"],["Border edge","Border sides"]] as const){
      const labels=names.filter(x=>new RegExp(a.split(" ")[0]+"|"+b,"i").test(x));
      expect.soft(labels.length,"Card Style → "+a+" visible").toBeGreaterThan(0);
      expect.soft(names.includes(a)&&names.includes(b),a+" and "+b+" → label scope or combine").toBe(false);
      expect.soft(names.filter(x=>x===a).length).toBeLessThanOrEqual(1);
    }
  },timeout);
 });
 describe("piece 8",()=>{
  const h=setup(width);
  it(`T479.1-10 S0:MULTI-SELECT-EMOJI-OPEN picture and Answer height ${width}`,async()=>{
    const p=await h.pick("part-multi-select","Content");
    const tiles=active(p).locator('button:visible').filter({hasText:/^\s*\p{Extended_Pictographic}\s*$/u});
    expect.soft(await tiles.count(),"open answers → emoji choices folded").toBe(0);
    const picture=active(p).getByRole("button",{name:/picture|image/i}).first();
    await picture.click();
    const emoji=active(p).getByRole("button",{name:/^emoji$/i}).first();
    if(await emoji.isVisible())await emoji.click();
    expect.soft(await tiles.count(),"picture → sixteen emoji").toBe(16);
    await p.keyboard.press("Escape"); await tab(p,"Style");await folds(p);
    const gap=await active(p).getByText("Answer height",{exact:true}).first().evaluate((e:any)=>{
      const r=e.getBoundingClientRect();
      const ends=[...e.closest("[data-insp-entry]").querySelectorAll("button,input,select,[role=group]")].map((x:any)=>x.getBoundingClientRect()).filter(b=>b.width&&b.bottom<=r.top&&b.right>r.left);
      return Math.round(r.top-Math.max(...ends.map(x=>x.bottom)));
    });
    expect(gap,"bar → Answer height gap in px").toBe(9);
  },timeout);
 });
 describe("piece 9",()=>{
  const h=setup(width);
  for(const part of ["tick-box","line-chart","rating","bars-chart","scale"]){
    it(`T479.1-11 P06:R8-060 wrap ${part} and Save ${width}`,async()=>{
      const id="part-"+part,p=await h.pick(id,"Style");await folds(p);
      const original=h.read(id)[1];
      const wrap=active(p).locator('[data-binary-card="wrap"]:visible');
      if(!await wrap.count()){await tab(p,"Content");await folds(p)}
      await wrap.click();await saveSection(p);
      const parent=h.read(id)[1];
      expect(parent.type,part+" → stored parent").toBe("CardPanel");
      expect(parent.children).toEqual([original]);
      expect(Object.keys(parent.children[0].props?.dyn??{}).filter(k=>/^card($|_)/.test(k))).toEqual([]);
      await p.reload();
      await p.locator('[data-outline-qid="'+original.question_id+'"] [data-outline-row]').first().waitFor();
    },timeout);
  }
 });
 describe("piece 10",()=>{
  const h=setup(width);
  it(`T479.1-8 P06:R7-005 cycle Never and answer lighting ${width}`,async()=>{
    const id="part-cycle",p=await h.pick(id,"Content");await folds(p);
    const choices=active(p).locator('select[aria-label^="Lights up when"]');
    for(let i=0;i<3;i++){
      if(!await choices.nth(i).isVisible())await active(p).getByText(["Stress","Cravings","Weight Gain"][i]!,{exact:true}).first().click();
      await choices.nth(i).selectOption({label:"Never"});
    }
    await saveSection(p);
    const nodes=()=>h.read(id)[1].props.cycle.nodes;
    expect(nodes().map((x:any)=>x.lit),"Never → all three stored").toEqual(Array(3).fill({never:true}));
    await h.pick(id,"Content",true);await folds(p);
    const canvas=p.frameLocator("#lg-studio-canvas-frame");
    for(const label of ["Stress","Cravings","Weight Gain"]){
      const lit=await canvas.getByText(label,{exact:true}).first().evaluate((e:any)=>!!e.closest('.is-lit,[data-lit=true],.lit'));
      expect.soft(lit,label+" after reload should be dark").toBe(false);
    }
    await choices.first().selectOption("rule");
    const rule=active(p).locator("[data-insp-answer-rule]:visible").first();
    const q=rule.locator("select").first();await q.locator('option[value^="answer:"]').first().waitFor({state:"attached"});
    const key=await q.locator('option[value^="answer:"]').first().getAttribute("value");
    await q.selectOption(key!);
    const answer=rule.locator("select").last();await answer.selectOption({index:1});
    const value=await answer.inputValue();await saveSection(p);
    expect(nodes()[0].lit).toMatchObject({var:key,op:"eq",value});
  },timeout);
 });
}
for(const width of [375,390,1280])describe("piece 11",()=>{
 const h=setup(width);
 it(`T479.1-9 P07:R7-234 failed usage → disabled Unlock and visible reason ${width}`,async()=>{
   const p=h.page();
   const button=()=>active(p).locator("[data-insp-lock] button:visible").first();
   const paint=()=>button().evaluate((e:any)=>{const c=e.ownerDocument.defaultView.getComputedStyle(e);return [c.opacity,c.backgroundColor,c.color,c.borderColor]});
   await h.pick("part-choice","Content");await folds(p);
   expect(await button().isEnabled()).toBe(true);const enabled=await paint();
   await p.route(/\/sections\/[^/]+\/usage(?:\?|$)/,r=>r.fulfill({status:503,body:"{}"}));
   await h.pick("part-choice","Content",true);await folds(p);
   expect(await button().isDisabled()).toBe(true);
   expect.soft(await paint(),"usage failed → disabled paint").not.toEqual(enabled);
   const reason=p.locator("#"+await button().getAttribute("aria-describedby"));
   expect(await reason.innerText()).toMatch(/could not check where this section is used/i);
   const b=await reason.boundingBox();
   expect(!!b&&b.x>=0&&b.x+b.width<=width&&b.y>=0&&b.y+b.height<=p.viewportSize()!.height,"Unlock → explanation in view "+JSON.stringify(b)).toBe(true);
 },timeout);
});
