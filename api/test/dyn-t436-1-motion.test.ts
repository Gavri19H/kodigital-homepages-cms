import type { Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { motionChoices, motionPlayed } from "../src/public/leadgen/look/motion-played";
import { closePages, onPage, part, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import "../src/public/leadgen/dynamic";
import { lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
type Frame = { at: number; x: number; y: number; w: number; h: number; opacity: number; turn: number; shown: number; text: string };
const TIMEOUT = 240_000;
afterAll(closePages);

const node = (entry: string, id: string, role: string, look: Obj, props: Obj = {}): Obj => {
  const n = part(entry, 1);
  return { ...n, question_id: id, props: { ...n.props, ...props }, look: { [role]: look } };
};
/** Samples the part on every frame. `again`: leaves its screen and comes back first, so an entrance is seen from its first frame. */
async function frames(page: Page, id: string, ms: number, again = false): Promise<Frame[]> {
  return page.evaluate(async ([root, ms, again]) => {
    const w = globalThis as any, el = w.document.querySelector(root), out: any[] = [];
    const wait = (n: number) => new Promise(done => w.setTimeout(done, n));
    if (again) {
      const e = w.p05Engine, at = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.contains(el));
      e.goTo(at === 0 ? 1 : at - 1);
      await wait(1500);
      e.goTo(at);
    }
    const start = w.performance.now();
    await new Promise<void>(done => {
      const take = () => {
        const r = el.getBoundingClientRect(), css = w.getComputedStyle(el), at = w.performance.now() - start;
        const cut = /inset\(([^)]*)\)/.exec(css.clipPath)?.[1]?.split(" ").map(parseFloat) ?? [0], right = cut[1] ?? cut[0]!, left = cut[3] ?? right;
        out.push({ at, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, opacity: +css.opacity,
          turn: css.rotate === "none" ? 0 : parseFloat(css.rotate), shown: 100 - right - left, text: el.textContent });
        if (at < ms) w.requestAnimationFrame(take); else done();
      };
      take();
    });
    return out;
  }, [ROOT(id), ms, again] as const);
}
const span = (list: Frame[], key: "x" | "y" | "w" | "h" | "opacity" | "turn" | "shown") => Math.max(...list.map(f => f[key])) - Math.min(...list.map(f => f[key]));
const still = (list: Frame[]) => Math.max(span(list, "x"), span(list, "y"), span(list, "w"), span(list, "h"), span(list, "turn")) < 0.6;
/** The entrance's first frame. Before it the part waits for its turn, unseen, where it will stand in the end. */
const begun = (list: Frame[]) => {
  const end = list.at(-1)!, i = list.findIndex(f => f.w > 0 && (f.opacity > 0 || Math.abs(f.x - end.x) + Math.abs(f.y - end.y) + Math.abs(f.w - end.w) > 0.5));
  return list[i]!;
};
const page = (id: string, parts: Obj[], width: (typeof WIDTHS)[number], run: (page: Page) => Promise<void>, theme?: Obj) =>
  onPage([`[data-question-id="${id}"]`], lookFixture({ parts, ...theme && { theme } } as never), width, run);


import { animation, frames as settle, js, openEditor, quiet, reload, save, vis, words, type Ed } from "./helpers/dyn-t226-page";
import { world436, type World436 } from "./helpers/dyn-t436-stage";
import { design, PART } from "./helpers/dyn-t436-design";
import { plant } from "./helpers/dyn-t304-design";

const q="q_move", curve=[.2,.8,.2,1];
const exit={ "motion.out.type":"fade","motion.out.delay_ms":200,"motion.out.duration_ms":800,"motion.out.curve":"linear" };
// C1's real engine, including the outgoing screen. Record opacity while the node is still painted.
async function leaving(p:Page,children=false){
 return p.evaluate(async ([root,children])=>{
   const w=globalThis as any,e=w.p05Engine,box=w.document.querySelector(root);
   const targets=children?[...box.querySelectorAll("button,[role=radio],[role=checkbox]")]:[box];
   const at=e.config.sections.findIndex((_:unknown,i:number)=>e.sectionEl(i)?.contains(box));
   const start=w.performance.now(),out:number[][]=[];
   e.goTo(at===0?1:at-1);
   do{
     out.push([w.performance.now()-start,...targets.map((x:any)=>x.getClientRects().length?+w.getComputedStyle(x).opacity:-1)]);
     await new Promise<void>(ok=>w.requestAnimationFrame(()=>ok()));
   }while(w.performance.now()-start<2000);
   return out;
 },[ROOT(q),children] as const)
}
describe("piece 2",()=>{
 for(const width of WIDTHS){
  it("T436.1-2 P04:R4-08 leave a Button with a delayed linear fade "+width,async()=>{
   await page(q,[node("part-button",q,"button",exit)],width,async p=>{
     const rows=await leaving(p),mid=rows.find(r=>r[0]!>=600);
     expect(rows.some(r=>r[0]!<180&&r[1]===1),"pressed next, Button must stand through delay").toBe(true);
     expect(mid?.[1],"600 ms, halfway through outgoing Fade").toBeCloseTo(.5,0);
     expect(rows.filter(r=>r[1]!>0&&r[1]!<1).length,"visible intermediate frames").toBeGreaterThan(3);
     const end=rows.find(r=>r[1]!<=.02)?.[0]??2000;
     expect(Math.abs(end-1000),"exit end, expected 200 + 800 ms").toBeLessThan(130);
   })
  },TIMEOUT);
  it("T436.1-3 P04:NT-36 exit Item gap "+width,async()=>{
   await page(q,[node("part-choice",q,"answer_list",{...exit,"motion.out.stagger_ms":250})],width,async p=>{
     const rows=await leaving(p,true);
     const starts=rows[0]!.slice(1).map((_,i)=>rows.find(r=>r[i+1]!<.95&&r[i+1]!>0)?.[0]);
     expect(starts.length,"Choice needs at least two answers").toBeGreaterThan(1);
     expect(starts,"Next should fade each child").not.toContain(undefined);
     starts.sort((a,b)=>a!-b!);
     for(let i=1;i<starts.length;i++)expect(Math.abs(starts[i]!-starts[i-1]!-250),"successive exit fades 250 ms apart").toBeLessThan(95);
   })
  },TIMEOUT);
  for(const dir of ["left","right","up_left","up_right","down_left","down_right"]){
   it("T436.1-8 P04:CRA-039 Slide "+dir+" "+width,async()=>{
     await page(q,[node("part-button",q,"button",{"motion.in.type":"slide","motion.in.direction":dir,"motion.in.distance":60,"motion.in.duration_ms":900})],width,async p=>{
       const a=await frames(p,q,2500,true),start=begun(a),end=a.at(-1)!;
       expect(Math.abs(start.x-end.x),"Slide "+dir+" needs horizontal travel").toBeGreaterThan(20);
       expect(Math.abs(start.y-end.y)>15,"diagonal travel").toBe(dir.includes("_"));
       expect(motionPlayed("button","motion.in.direction",false)).toBe(true);
     })
   },TIMEOUT)
  }
  it("T436.1-7 P04:OM-06 screen change uses its own curve and duration "+width,async()=>{
    const plain={...node("part-button",q,"button",{},{dyn:{motion:{start:"after_prev"}}}),look:undefined};
    await page(q,[plain],width,async p=>{
      const a=await frames(p,q,3000,true),first=begun(a),last=a.at(-1)!;
      const done=a.find(f=>f.at>first.at+100&&Math.abs(f.w-last.w)<.1);
      expect(done!.at-first.at,"linear screen Pop should last 1.5 seconds").toBeGreaterThan(1250);
      expect(done!.at-first.at).toBeLessThan(1700);
      const mid=a.find(f=>f.at>=first.at+750)!;
      expect(Math.abs((mid.w-first.w)/(last.w-first.w)-.5),"linear halfway position").toBeLessThan(.12);
      expect(motionPlayed("page","motion.in.curve",false)).toBe(true);
    },{looks:{page:{"motion.in.type":"pop","motion.in.duration_ms":1500,"motion.in.curve":"linear"}}})
  },TIMEOUT);
  for(const place of ["page","play"] as const)it("T436.1-4 P04:ST-181 old Slide in on "+place+" "+width,async()=>{
    const old={...node("part-button",q,"button",{},{dyn:{motion:{enter:"slide",delay_s:.5}}}),look:undefined};
    await onPage(['[data-question-id="q_move"]'],lookFixture({parts:[old]}),width,async p=>{
      const a=await frames(p,q,2500,place==="page"),visible=a.find(f=>f.w>0&&f.opacity>.02);
      expect(visible,"legacy Slide in visible").toBeDefined();
      expect(visible!.x-a.at(-1)!.x,"old slide starts at right").toBeGreaterThan(4);
      if(place==="page")expect(visible!.at).toBeGreaterThan(410);
    },place)
  },TIMEOUT)
 }
});

const ctl=(p:Ed,key:string)=>vis(p,'[data-look-key="'+key+'"],.studio-cell-inspector [data-look-editing="'+key+'"]').first();
const change=async(p:Ed,key:string,value:string)=>{
 const r=ctl(p,key),select=r.locator("select").first();
 if(await select.isVisible())await select.selectOption({label:value});
 else await r.getByText(value,{exact:true}).first().click();
 await quiet(p)
};
const group=async(p:Ed,phase:string)=>{
 const tab=vis(p,"button").filter({hasText:new RegExp("^"+phase+"$")}).first();
 if(await tab.isVisible())await tab.click();
 await settle(p);
};
for(const [i,width] of WIDTHS.entries())describe("piece "+(40+i),()=>{
 let stage:Promise<World436>|undefined;
 const start=async()=>{
   const w=await(stage??=world436()),one=await w.part("part-button"),p=await openEditor(w.s,one,width);
   await animation(p,one.q);return {w,one,p}
 };
 let opened:ReturnType<typeof start>|undefined;
 const editor=()=>opened??=start();
 afterAll(async()=>{if(stage)await(await stage).close()},60000);
 it("T436.1-2 P04:R4-08 Entrance and Exit switch "+width,async()=>{
   const {p}=await editor();
   for(const [title,phase] of [["Exit","out"],["Entrance","in"]] as const){
     await group(p,title);
     expect(await vis(p,"button").filter({hasText:new RegExp("^"+title+"$")}).count(),await words(p)).toBe(1);
     await change(p,"motion."+phase+".type","Slide in");
     for(const k of ["type","distance","duration_ms","delay_ms","curve"])expect(await ctl(p,"motion."+phase+"."+k).isVisible(),title+" needs "+k).toBe(true);
   }
 },90000);
 it("T436.1-1 P04:R4-09 typed curve editor, validation, Save and canvas "+width,async()=>{
   const {p,one}=await editor();await reload(p);await animation(p,one.q);
   await group(p,"Entrance");await change(p,"motion.in.type","Fade");
   const key="motion.in.curve",field=()=>ctl(p,key).locator("input").first();
   for(const value of ["2,0,0,1","0.2,0.8,0.2"]){
     await field().fill(value);await field().press("Tab");await quiet(p);
     expect(await js<boolean>(p,'!!document.querySelector("[aria-invalid=true],input:invalid,[role=alert]:not(:empty)")'),"invalid curve "+value+" should be refused").toBe(true);
   }
   await field().fill(curve.join(", "));await field().press("Tab");await quiet(p);
   await save(p);await reload(p);await animation(p,one.q);await group(p,"Entrance");
   expect((await field().inputValue()).split(",").map(Number)).toEqual(curve);
   const css=await js<string>(p,'document.querySelector("#lg-studio-canvas-frame").contentDocument.documentElement.innerHTML');
   expect(css.replace(/\s/g,"").includes("cubic-bezier(0.2,0.8,0.2,1)"),"saved curve must reach canvas").toBe(true);
 },90000);
 it("T436.1-2 P04:R4-08 Animation design "+width,async()=>{
   const {p,one}=await editor();await reload(p);await animation(p,one.q);await group(p,"Exit");
   const bad:string[]=[];await design(p,bad,"motion-exit",PART,true);
   const read=async()=>await vis(p,"button").filter({hasText:/^Exit$/}).count()===1?[]:["Clear: Exit is not reachable"];
   bad.push(...await read());
   const fault=await plant(p as never,"Clear","Exit cannot be reached",read,
     'document.querySelectorAll("button").forEach(b=>{if(b.innerText==="Exit"){b.setAttribute("data-t436","");b.style.display="none"}})',
     'document.querySelectorAll("[data-t436]").forEach(b=>b.style.removeProperty("display"))');
   if(fault)bad.push(fault);
   if(bad.length)throw Error(bad.join(" | "));
 },90000);
});

