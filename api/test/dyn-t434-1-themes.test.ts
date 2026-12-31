import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { startWorld,type World } from "./helpers/dyn-t121-world";
import { openThemes,js } from "./helpers/dyn-t121-themes";
import { judgeThemes } from "./helpers/dyn-look-design-orders";
import { picture } from "./helpers/cms-design";

const center='[data-pin="8.4-center-pane"]';
const time=90_000;
for(const width of [375,390,1280]) describe("piece "+(width===375?8:width===390?9:10),()=>{
  let w:World;
  beforeAll(async()=>{
    w=await startWorld(width,{second:true});
    await openThemes(w,true);
  },time);
  afterAll(()=>w?.close());
  const design=async(root:string,screen:string)=>{
    await js(w.page,"T121.content()");
    const findings=await judgeThemes(w.page,{root,content:"iframe,[data-insp-drawing]"});
    expect.soft(findings.length,screen+" "+width+" "+findings.slice(0,5).map(f=>f.rule+" "+f.says).join(", ")).toBe(0);
    await picture(w.page,screen);
  };
  it("T434.1-10 P08:R7-265 jump links clear the header "+width,async()=>{
    const p=w.page;
    await p.goto(new URL("/admin/leadgen/themes",w.edit).href);
    await p.locator(".tm-jumps").waitFor({state:"visible"});
    const problems:string[]=[];
    for(const id of ["colours","type","shapes"]){
      const a=p.locator('a[href="#tm-panel-'+id+'"]:visible').first();
      if(!await a.count()){problems.push(id+" link missing");continue;}
      if(await a.evaluate(e=>e.getAttribute("role")==="tab"||!!e.closest('[role=tablist],.tm-tabs'))) problems.push(id+" still a tab");
      await a.click();
      const target=p.locator("#tm-panel-"+id);
      const clear=await target.evaluate(async e=>{
        const win=globalThis as any;
        await new Promise<void>(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(()=>r())));
        const b=e.getBoundingClientRect(), x=b.left+b.width/2;
        return b.top>=0 && b.top<win.innerHeight && e.contains(win.document.elementFromPoint(x,b.top+3));
      });
      if(!clear)problems.push(id+" covered");
    }
    if(await p.evaluate(()=>{
      const win=globalThis as any;
      return win.document.documentElement.scrollWidth>win.innerWidth;
    })) problems.push("page wider than viewport");
    expect.soft(problems.length,"Press Colours, Type, Shapes found "+problems.join(", ")+" expected separate links and clear targets").toBe(0);
    await design(center,"Theme jump links");
  },time);
  if(width!==375){
    it("T434.1-9 P07:R7-240 same labels, Pop-ups controls and Progress art "+width,async()=>{
      const p=w.page, pane=p.locator(center+":visible").first();
      await pane.locator('a[href="#tm-panel-colours"]').click();
      const words=await pane.innerText();
      expect.soft(words,"Open Colours expected Main colour").toContain("Main colour");
      expect.soft(words,"Open Colours found a second label for Main colour").not.toContain("Brand primary");
      for(const title of [/pop.up/i,/progress/i]){
        const tab=pane.locator(".tm-tabs").getByText(title).first();
        expect.soft(await tab.count(),"Expected Themes control "+title).toBe(1);
        if(!await tab.count())continue;
        await tab.click();
        const shown=pane.locator('[role="tabpanel"]:visible').first();
        if(title.test("progress")){
          const art=await shown.locator('button:visible,[role=radio]:visible').evaluateAll(nodes=>nodes.filter(e=>e.querySelector("svg,img,canvas")||/bar|steps|ring/i.test(e.textContent??"")).map(e=>{
            const icon=e.querySelector("svg path[d],svg rect,svg circle,img[src],canvas");
            return !!icon && icon.getBoundingClientRect().width>0;
          }));
          expect.soft(art.length>0&&art.every(Boolean),"Open Progress, expected painted art on every tile, saw "+art).toBe(true);
        }
        await design(center,"Theme "+title.source);
      }
    },time);
    it("T434.1-14 P08:R5-12 compare one section in two themes "+width,async()=>{
      const p=w.page;
      const compare=p.getByRole("button",{name:/compare themes/i}).first();
      if(await compare.count())await compare.click();
      const previews=p.locator("iframe[data-tm-preview-body]:visible");
      const views=await previews.evaluateAll(nodes=>nodes.map(n=>{
        const b=n.getBoundingClientRect();
        return {left:b.left,right:b.right,y:b.top,body:JSON.parse(n.getAttribute("data-tm-preview-body")!),
          words:n.contentDocument?.body?.innerText.trim()};
      }));
      expect(views.length,"Open Themes comparison saw "+views.length+" previews, expected two").toBe(2);
      const [a,b]=[views[0]!,views[1]!];
      expect(a.words).toBeTruthy();
      expect(b.words).toBe(a.words);
      expect(b.body).not.toEqual(a.body);
      expect(a.right<=b.left && Math.abs(a.y-b.y)<5,"Compare previews should stand side by side").toBe(true);
    },time);
    const looks=()=>w.page.locator("[data-look-panel]:visible").first();
    async function choose(){
      const p=w.page;
      const link=p.getByText("Looks",{exact:true}).filter({visible:true}).first();
      if(await link.count()) await link.click();
      const kind=looks().locator('[data-look-kind-toggle="headline"]');
      if(await kind.count()&&await kind.getAttribute("aria-expanded")!=="true")await kind.click();
      return link;
    }
    it("T434.1-11 P08:R4-01 Looks under Themes opens one strip of kinds "+width,async()=>{
      const link=await choose();
      expect.soft(await link.count(),"Open Themes expected a visible Looks destination").toBe(1);
      const kinds=await looks().locator("[data-look-kind-toggle]").evaluateAll(nodes=>nodes.map(n=>({id:n.getAttribute("data-look-kind-toggle"),y:n.getBoundingClientRect().top})));
      for(const id of ["page","headline","answer_card","button","input"]) expect.soft(kinds.map(k=>k.id),"Looks strip missing "+id).toContain(id);
      expect.soft(new Set(kinds.map(k=>Math.round(k.y))).size,"Open Looks expected a one-row kind strip").toBe(1);
      if(await looks().count())await design("[data-look-panel]","Theme Looks");
    },time);
    it("T434.1-12 P08:R4-02 Headline usage counts distinct cards in this funnel "+width,async()=>{
      await choose();
      const count=new Set(Object.values(w.sections).filter(row=>JSON.stringify(row.content_json??row).includes("QuestionHeadline")).map(row=>row.public_id??row.id??row)).size;
      const usage=looks().getByText(/^Used on \d+ cards? in this funnel$/i);
      const labels=await usage.allInnerTexts();
      expect(labels,"Choose Headline saw "+JSON.stringify(labels)+" expected one usage count per chosen kind").toEqual(["Used on "+count+" card"+(count===1?"":"s")+" in this funnel"]);
    },time);
  }
});
