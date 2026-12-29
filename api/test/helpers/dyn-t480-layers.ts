// T46 Stage, T118 conditional rows and scroll container.
import { row } from "./dyn-t480-rows";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, button, editSection, go, next, openStage, put, run, seen, until, words, yesNo,  type Locator, type Page, type Stage, type Tab } from "./t39-stage";

const A = "Your plan is ready and waiting for you this morning", B = "Your plan is ready and waiting for you this evening";
const C = `${"We made this plan from what you told us about your days and your walks and your sleep, ".repeat(5).slice(0, 399).replace(/\W$/, "s")}.`;
const layers = (p: Page) => p.locator("[data-outline-row=part]").filter({ visible: true });
const list = (p: Page) => p.locator(".studio-outline-line")
  .filter({ has: p.locator("[data-outline-badge]:visible", { hasText: /^when$/ }) })
  .locator("[data-outline-row=part]:visible");
const redraws = (p: Page) => p.evaluate(`new Promise(done => { let n = 0; const row = () => document.querySelector('[data-outline-row=part]'); let was = row();
  const look = setInterval(() => { const now = row(); if (now !== was) { n++; was = now; } }, 20); setTimeout(() => { clearInterval(look); done(n); }, 2000); })`) as Promise<number>;

export function layerCases(width:number){
describe("piece 7",()=>{
  let s:Stage,p:Tab;
  const name="Ready for a walk?";
  const frame=()=>p.frameLocator("#lg-studio-canvas-frame");
  const tag=()=>frame().locator('[data-canvas-name][aria-label="Yes / No"][data-name-visible]');
  const select=async()=>{
    await layers(p).filter({hasText:/Yes \/ No/}).first().click();
    await tag().waitFor();
  };
  beforeAll(async()=>{
    s=await openStage();
    const welcome=await s.section("Welcome",[words("Welcome"),next(1)]);
    const hidden=[A,B,C].map((t,i)=>({...words(t,i+1),conditional:{when:"ready",op:"eq",value:"yes"}}));
    const ready=await s.section("Ready",[yesNo(name,"ready"),...hidden,
      ...Array.from({length:14},(_,i)=>words("An afternoon beside the lake. ".repeat(7),i+10)),next(2)]);
    const f=await s.funnel("Hidden parts",welcome,[ready]);
    s.link("hidden",f.id,null);
    p=await s.open(width);
    await go(p,editSection(ready,f.id));
    await layers(p).first().waitFor();
  },120000);
  afterAll(async()=>{await s?.close();});
  row(10,width,"Layers places when beside each visible part name",async c=>{
    const positions=await list(p).evaluateAll((nodes:any[])=>nodes.map(n=>{
      const line=n.closest(".studio-outline-line");
      const badge=line.querySelector("[data-outline-badge]").getBoundingClientRect();
      const r=n.ownerDocument.createRange();r.selectNodeContents(n);
      const box=n.getBoundingClientRect();
      const right=Math.min(box.right,r.getBoundingClientRect().right);
      return {gap:badge.left-right,overlap:Math.min(box.bottom,badge.bottom)-Math.max(box.top,badge.top)};
    }));
    c.is("conditional names",positions.length,3);
    for(const b of positions)c.ok("name ends before when on same line",b.gap>=0&&b.overlap>0,b);
  });
  const hiddenList=()=>p.getByText("Not on the page at the start",{exact:true}).filter({visible:true}).first();
  row(9,width,"all three hidden texts appear under the canvas",async c=>{
    const title=hiddenList();
    c.is("visible list heading",await title.count(),1);
    if(!await title.count())return;
    const below=await title.evaluate((el:any)=>{
      const canvas=el.ownerDocument.querySelector("#lg-studio-canvas-frame");
      return el.getBoundingClientRect().top>=canvas.getBoundingClientRect().bottom;
    });
    c.is("heading below drawing",below,true);
    const block=title.locator("xpath=..");
    for(const name of [A,B,C]) c.ok("listed "+name.slice(0,45),(await block.innerText()).includes(name));
  });
  row(8,width,"press hidden part once and open its Show when rule",async c=>{
    const title=hiddenList();
    const target=await title.isVisible()?title.locator("xpath=..").getByText(A,{exact:false}).first():list(p).first();
    await target.click();
    await redraws(p);
    const selected=p.locator('[data-insp-tab-btn][aria-selected=true]:visible');
    c.ok("Show when selected without another press",(await selected.allInnerTexts()).some(s=>s.trim()==="Show when"),await selected.allInnerTexts());
    c.ok("rule visible",await p.locator('[data-insp-tab="Show when"]:visible').first().isVisible());
  });
  row(14,width,"select Yes / No and measure clearance from question ink",async c=>{
    await select();
    const mark=await tag().boundingBox();
    const question=frame().getByText(name,{exact:true}).first();
    const b=await question.boundingBox();
    if(!mark||!b)throw Error("selected Yes / No expected visible tag and question");
    const gap=Math.max(mark.x-b.x-b.width,b.x-mark.x-mark.width,mark.y-b.y-b.height,b.y-mark.y-mark.height);
    c.ok("positive space from question",gap>0,{gap,mark,b});
  });
  row(13,width,"scroll selected Yes / No fully above canvas viewport",async c=>{
    if(!await tag().isVisible())await select();
    const pane=p.locator(".studio-cell-canvas");
    await pane.evaluate((el:any)=>{el.scrollTop=el.scrollHeight;});
    await redraws(p);
    const q=await frame().getByText(name,{exact:true}).first().boundingBox();
    c.ok("question scrolled out",!!q&&q.y+q.height<=(await pane.boundingBox())!.y,q);
    c.is("visible name after scroll",await tag().count(),0);
  });
});
}

