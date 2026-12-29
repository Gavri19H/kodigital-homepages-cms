// FB3 fixture and inspector, T46's Worker-backed Stage for browser geometry and real navigation.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { fixture, inspect, type Part } from "./helpers/dyn-t474-fb3-visuals";
import { openStage, go, editSection, words, next, yesNo, until, button, type Stage, type Page, type Obj } from "./helpers/t39-stage";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
const records: {id:number;content_json:string}[]=JSON.parse(readFileSync(PROD_CONFIG_DIR+"/leadgen_sections.json","utf8"));
const parts=(id:number): Part[]=>JSON.parse(records.find(s=>s.id===id)!.content_json).components;
const widths=[390,1280];
const active="[data-lg-section]:visible";
const visual=".lg-dyn-visual:visible";
const bar="[data-lg-dyn-bars] > * > :nth-child(2)";
const title="A plan that fits your schedule and gives you time to reach your goal";
const plan = (id:string,kind:string,props:Obj)=>({type:"Visual",question_id:id,props:{kind,...props}});
type Screen={name:string;parts:Obj[];more?:Obj};
async function funnel(s:Stage,site:string,screens:Screen[]){
  const ids:string[]=[];
  for(const page of screens) ids.push(await s.section(page.name,page.parts,page.more));
  const f=await s.funnel(site,ids[0]!,ids.slice(1));
  s.link(site,f.id,null);
  return {...f,ids,url:"https://"+site+".test/lg"};
}
async function visitor(s:Stage,width:number,url:string){
  const p=await s.open(width,844);
  await p.clock.install();
  await p.goto(url);
  await p.locator(active).first().waitFor();
  return p;
}
async function finishMotion(p:Page){
  await p.clock.runFor(650);
  return p.locator(active).evaluateAll((els:any[])=>els.map(el=>el.ownerDocument.defaultView.getComputedStyle(el).transform));
}
function screens(piece:number,fn:(stage:()=>Stage)=>void){
  describe("piece "+piece,()=>{
    let s:Stage;
    beforeAll(async()=>{s=await openStage({runtimeAssets:true,usVisitor:true});},180000);
    afterAll(async()=>{await s?.close();},60000);
    fn(()=>s);
  });
}
screens(6,stage=>{
  for(const width of widths){
    it(`T474.1-1 P10:R7-107 full width Walk 25, 33 and BMI ${width}`,async()=>{
      const s=stage();
      const loaders=([115,88] as const).map((id,i)=>{
        const node=fixture(id);
        node.props.fill.seconds=i?8.1:7.2;
        if(!i) node.props.bars.value_position="end_row";
        else delete node.props.bars.value_position;
        const ui=inspect(node,"part-bars-chart");
        ui.edit("style/gradient-inside-each-bar",true);
        const ends=ui.field("style/first-last").querySelectorAll("select");
        ui.change(ends[0]!,"own_369FFF");ui.change(ends[1]!,"own_48BC78");
        const saved=ui.save();
        return {name:"Walk "+(i?33:25),parts:parts(id).map(p=>p.type==="Visual"?saved:p).filter(p=>!("bind" in p)).concat([]) as Obj[]};
      });
      const bmi=fixture(116);
      bmi.props.start={num:27.7};bmi.props.min={num:15};bmi.props.max={num:40};
      const f=await funnel(s,"walkbars"+width,[...loaders.map((l,i)=>({...l,parts:[...l.parts,next(10+i)]})),{name:"Walk 26",parts:[bmi,next(12)]}]);
      const p=await visitor(s,width,f.url);
      try{
        for(const ms of [7200,8100]){
          const track=p.locator(bar+":visible").first();
          await track.waitFor();
          const measure=()=>track.evaluate((el:any)=>{
            const w=el.ownerDocument.defaultView;
            const rect=el.getBoundingClientRect(), chart=el.closest("[data-lg-dyn-bars]").getBoundingClientRect();
            const root=el.closest(".lg-dyn-visual").getBoundingClientRect();
            return {span:rect.width,chart:chart.width,root:root.width,ratio:el.firstElementChild.getBoundingClientRect().width/rect.width,
              gradient:w.getComputedStyle(el.firstElementChild).backgroundImage};
          });
          const a=await measure();
          expect.soft(Math.abs(a.span-a.root)<=2 && Math.abs(a.span-a.chart)<=2,`enter ${ms}: track/chart/visual ${a.span}/${a.chart}/${a.root}, expected full width`).toBe(true);
          expect.soft(a.gradient).toMatch(/rgb\(54, 159, 255\).*rgb\(72, 188, 120\)/);
          await p.clock.runFor(ms/2);
          expect.soft((await measure()).ratio).toBeCloseTo(.5,1);
          await p.clock.runFor(ms/2+32);
          expect.soft((await measure()).ratio).toBeCloseTo(1,2);
          await p.locator("[data-lg-continue]:visible").last().click();
        }
        await p.clock.runFor(1300);
        const pos=await p.locator("[data-lg-dyn-scale-marker]:visible").evaluate((e:any)=>e.style.left);
        expect(parseFloat(pos)).toBeCloseTo(50.8,1);
        expect(await p.locator("[data-lg-dyn-scale-zone]:visible").allTextContents()).toEqual(["UNDERWEIGHT","NORMAL","OVERWEIGHT","HIGH"]);
      }finally{await p.context().close();}
    },180000);

    it(`T474.1-15 P10:R7-106 Walk 03 and WF 48 full sections ${width}`,async()=>{
      const s=stage();
      const rows=([98,136] as const).map((id,i)=>{
        const node=fixture(id);
        if(!i){node.props.ring.animation="starts_full";Object.assign(node.props.fill,{mode:"value",seconds:.9});}
        const ui=inspect(node,"part-ring-loader");
        ui.edit("style/exact-number-size",i?"40":"22");ui.edit("style/number-weight",i?"Bold":"Black");
        ui.edit("style/number-colour",i?"own_626262":"own_0F1F3D");
        const record=ui.save();
        const full:Obj[]=parts(id).map(p=>p.type==="Visual"?record:p);
        if(!full.some(n=>n.type==="ContinueButton"))full.push(next(i+1));
        return {name:i?"WF 48":"Walk 03",parts:full};
      });
      const f=await funnel(s,"rings"+width,rows);
      const p=await s.open(width,844);
      try{
        await p.clock.install();
        await p.addInitScript(`window.samples=[];document.addEventListener("lg:visual-finished",()=>{});new MutationObserver(()=>{for(const el of document.querySelectorAll("[data-lg-dyn-count]")) if(el.getClientRects().length && el.closest(".lg-dyn-visual")){const c=getComputedStyle(el),arc=el.closest(".lg-dyn-visual").querySelectorAll("circle")[1];if(arc&&window.samples.at(-1)?.text!==el.textContent)window.samples.push({t:performance.now(),text:el.textContent,size:c.fontSize,weight:c.fontWeight,color:c.color,off:Number(arc.getAttribute("stroke-dashoffset"))});}}).observe(document,{subtree:true,childList:true,characterData:true});`);
        await p.goto(f.url);
        for(const ms of [900,15000]){
          await p.locator(visual).first().waitFor();
          await p.clock.runFor(ms+60);
          const frames:any[]=await p.evaluate("window.samples");
          const ring=ms===900;
          const origin=frames.find(r=>r.text===(ring?"0":"0%"))?.t;
          for(const t of [0,.25,.5,1]){
            const v=frames.filter(r=>r.t<=origin+ms*t+20).at(-1);
            const n=Number(v?.text.replace(/[,%]/g,""));
            expect.soft(Math.abs(n-(ring?7500:100)*t)<=(ring?200:1) && v?.size===(ring?"22px":"40px") &&
              v?.weight===(ring?"900":"700") && v?.color===(ring?"rgb(15, 31, 61)":"rgb(98, 98, 98)") &&
              (!ring || v?.off===0),`at ${t*ms}ms saw ${JSON.stringify(v)}, expected ${t*100}% with saved type and arc`).toBe(true);
          }
          expect.soft(frames.at(-1)?.text).toBe(ring?"7,500":"100%");
          if(ring){await p.evaluate("window.samples=[]");await p.locator("[data-lg-continue]:visible").last().click();}
        }
      }finally{await p.context().close();}
    },180000);
  }
});

screens(7,stage=>{
  for(const width of widths){
    it(`T474.1-3 P10:R6B-10 WF 036–042 four timed bars ${width}`,async()=>{
      const s=stage();
      const loader=parts(132).filter(n=>n.type==="Visual"||n.type==="ContinueButton");
      const f=await funnel(s,"load"+width,[
        {name:"Start",parts:[words("Start"),next()]},
        {name:"Building",parts:loader,more:{continue_timing_json:{mode:"visual",after:"unlock"}}},
        ...[1,2,3].map(i=>({name:"Question "+i,parts:[yesNo("Ready "+i+"?","ready"+i)],more:{display_mode:"popup"}})),
        {name:"Finish",parts:[words("Finished",10),next(10)]},
      ]);
      await s.send("PUT","/dyn/l7/settings?quote="+f.id,{rules:[0,1,2].map(i=>({
        id:"pause"+i,popup:f.ids[i+2],where:[f.ids[1]],once:true,trigger:{kind:"part_percent",part:loader[i]!.question_id,percent:50}
      }))});
      const p=await visitor(s,width,f.url);
      try{
        await p.locator("[data-lg-continue]:visible").click();
        const progress=()=>p.locator(bar+":visible").evaluateAll((els:any[])=>els.map(e=>Math.round(parseFloat(e.firstElementChild.style.width)||0)));
        const go=p.locator('[data-lg-section-id="'+f.ids[1]+'"] [data-lg-continue]');
        await go.waitFor();
        for(let i=0;i<4;i++){
          await p.clock.runFor(2550);
          const at=await progress();
          expect.soft(at.length===4&&at.every((v,j)=>j<i?v===100:j===i?Math.abs(v-50)<5:v===0),`bar ${i+1} 2.55s saw ${at}, expected only this bar half full`).toBe(true);
          expect.soft(await go.isDisabled(),"Continue disabled while building").toBe(true);
          expect.soft(await p.locator("[data-lg-dyn-bars]:visible").nth(i).innerText()).toMatch(/\d+%/);
          if(i<3){
            const popup=p.locator("[data-lg-dyn-popup-open]");
            await popup.waitFor();
            for(const name of ["Yes","No"])expect.soft(await popup.getByText(name,{exact:true}).isVisible()).toBe(true);
            await p.clock.runFor(1200);
            expect.soft((await progress()).join(),`popup ${i+1} should pause all bars`).toBe(at.join());
            await popup.getByText(i===1?"No":"Yes",{exact:true}).click();
            await p.clock.runFor(200);
          }
          await p.clock.runFor(2500);
          expect.soft(await p.locator("[data-lg-dyn-bar-tick]:visible").count(),`after bar ${i+1} expected one tick per completed bar`).toBe(i+1);
        }
        await p.clock.runFor(2000);
        expect(await go.isVisible()&&await go.isEnabled(),"no auto movement, Continue enabled").toBe(true);
        await go.click();
        await p.getByText("Finished",{exact:true}).waitFor();
      }finally{await p.context().close();}
    },180000);
  }
});

screens(8,stage=>{
  for (const width of [375,390,1280]) {
    it(`T474.1-20 P10:R7-418 saved popup skipped on visual finish ${width}`,async()=>{
      const s=stage(),node=fixture(115);
      node.props.fill.seconds=2;
      const f=await funnel(s,"notice"+width,[
        {name:"Loader",parts:[node],more:{continue_timing_json:{mode:"visual"}}},
        {name:"Notice",parts:[words("Dialog only",2),next(2)],more:{display_mode:"popup"}},
        {name:"Plan",parts:[words("Your plan",3),next(3)]},
        {name:"End",parts:[words("Final step",4),next(4)]},
      ]);
      await s.send("PUT","/dyn/l7/settings?quote="+f.id,{rules:[{id:"notice",popup:f.ids[1],where:[f.ids[2]],once:true,shape:"sheet_card",trigger:{kind:"time_on_screen",seconds:1}}]});
      const p=await visitor(s,width,f.url);
      try{
        await p.locator(visual).first().waitFor();
        await p.clock.runFor(2300);
        expect(await p.getByText("Your plan",{exact:true}).isVisible(),"visual finish should skip Notice and enter Plan").toBe(true);
        await p.clock.runFor(1500);
        const host=p.locator("[data-lg-dyn-popup-open]");
        expect(await host.innerText()).toContain("Dialog only");
        expect(await host.getAttribute("class")).toContain(width<640?"--sheet":"--card");
        await host.locator("[data-lg-dyn-popup-x]").click();
        await p.clock.runFor(450);
        await p.locator("[data-lg-continue]:visible").click();
        expect(await p.getByText("Final step",{exact:true}).isVisible()).toBe(true);
      }finally{await p.context().close();}
    },180000);
  }
  for(const width of widths){
    it(`T474.1-13 P10:R7-230 insert Rating from tile ${width}`,async()=>{
      const s=stage();
      const f=await funnel(s,"stars"+width,[{name:"Welcome",parts:[words("Welcome"),next()]},{name:"Ready",parts:[yesNo("Ready?","ready"),next(2)]}]);
      const url=editSection(f.ids[1]!,f.id),p=await s.open(width);
      try{
        await go(p,url);
        const layers=p.locator("[data-outline-row=part]:visible");
        await until(p,layers,()=>p.locator('[data-rail-tab="layers"]').click());
        await layers.filter({hasText:/^Yes \/ No/}).first().click();
        const tile='[data-part-id="part-rating"]',group=p.locator("[data-part-group]").filter({has:p.locator(tile)});
        const summary=group.locator("summary:visible").first();
        await until(p,summary,()=>p.locator('[data-rail-tab="add"]').click());
        if(!await group.locator(tile).isVisible())await summary.click();
        await group.locator(tile).click();
        await until(p,layers,()=>p.locator('[data-rail-tab="layers"]').click());
        await layers.filter({hasText:/Stars/}).first().click();
        await button(p,/^Content$/).click();
        expect(await p.getByLabel("Stars",{exact:true}).filter({visible:true}).first().inputValue()).toBe("5");
        const rendered=()=>p.locator(".studio-cell-canvas [data-lg-rating-star]:visible").count();
        expect.soft(await rendered(),"after Rating tile expected five painted canvas stars").toBe(5);
        await button(p,/^Save( section)?$/i).click();
        const stored=()=>JSON.stringify(s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(f.ids[1]!));
        await expect.poll(stored).toContain("Rating");
        await go(p,url);
        expect.soft(await rendered(),"five stars on reopened canvas").toBe(5);
        await p.goto(f.url);
        await p.locator("[data-lg-continue]:visible").click();
        await p.locator("[data-lg-rating-star]:visible").first().waitFor();
        expect(await p.locator("[data-lg-rating-star]:visible").count(),"visitor expected five painted stars").toBe(5);
      }finally{await p.context().close();}
    },180000);
  }
});
