// T317 groups, T304 exact values, T115 open folds, T308 part worlds and T41's theme-free start.
import { afterAll, describe, it } from "vitest";
import { cases, check, longest, step, widths } from "./helpers/dyn-t460-cases";
import { choose, expandStyle, frames, js, measure, openEditor, PAGE, panel, quiet, readRow, reload, style, vis, world, type Ed, type One, type World } from "./helpers/dyn-t308-page";
import { editor, go_on, openPart, openStage, stored, tab, text } from "./helpers/t41-stage";
import { saveSection } from "./helpers/dyn-look-section-save";
import { design } from "./helpers/dyn-t460-design";
import { MAP_ROWS } from "../src/public/leadgen/look/map";

const label = ".form-label,summary,label,[data-look-label]";
const input = 'input:not([type=hidden]),select,button:not([data-look-reset])';
const prefix = '[data-look-key^="place.above_after."]';
type Screen = {p:Ed, one:One, w:World};
const read = <T>(p:Ed, code:string) => js<T>(p,`(()=>{${PAGE}
 const titles=()=>all('${label}').map(own).filter(Boolean);
 ${code}})()`);
async function custom(p:Ed, name:string) {
  const pick = await p.evaluateHandle(`(()=>{${PAGE}
    const l=all('*').find(e=>own(e)===${JSON.stringify(name)});
    for(let r=l;r&&r!==root;r=r.parentElement){
      const c=all('button,select',r).find(e=>e.tagName==='SELECT'?[...e.options].some(o=>o.label==='Custom'):clean(e)==='Custom');
      if(c)return c;
      if(r.matches('[data-insp-tab]'))break;
    }})()`);
  const h=pick.asElement() as any;
  check(h,name,await read(p,'return titles()'),'Custom beside '+name);
  if(await h.evaluate((e:any)=>e.tagName==="SELECT")) await h.selectOption({label:"Custom"});
  else await h.click();
  await frames(p);
}
async function exact(p:Ed, name:string, id:string) {
  const field=vis(p,`[data-insp-control$="/${id}"] input, ${panel} [data-look-key="${id==="exact-box-height"?"size.height":"box.corners.all"}"] input:not([type=hidden])`);
  await custom(p,name);
  check(await field.count()===1,name+" > Custom",await field.count(), "one editable exact value");
  return field.first();
}
async function saved({p,one}:Screen) {
  await saveSection(p as never);
  await reload(p);
  await style(p,one.q);
}
for(const [piece,entries] of [
  [1,["button","grid","text"]], [2,["picture-answers","email","free-text"]]
] as const) describe("piece "+piece,()=>{
 for(const width of widths) describe(width+"px",()=>{
  const pages = new Map<string,Promise<Screen>>();
  const screen = (part:string) => {
    if(!pages.has(part)) pages.set(part,(async()=>{
      const entry="part-"+part, w=await world([entry],width===390);
      try {
        const one=w.parts.get(entry);
        check(one,"Open "+part,w.failed.get(entry),"a placed part");
        const p=await openEditor(w.s,one,width);
        await style(p,one.q);
        return {w,p,one};
      } catch(e){await w.close(); throw e;}
    })());
    return pages.get(part)!;
  };
  afterAll(async()=>{for(const s of pages.values())await s.then(x=>x.w.close(),()=>{});},60000);
  function row(n:number,part:string,act:string,fn:(s:Screen)=>Promise<void>){
    it(cases[n]+" "+part+" "+act+" "+width,()=>step(part+" Style > "+act, async()=>{
      const s=await screen(part);
      await style(s.p,s.one.q);
      await fn(s);
    }),105000);
  }
  if(piece===1){
    row(1,"button","Corners",async({p})=>{
      const state=await read<any>(p,`
        const t=all('*').filter(e=>own(e)==='Corners'), r=t[0]?.closest('details')??t[0]?.parentElement;
        return [t.length,r&&['Square','Rounded','Pill'].every(s=>all('button,option',r).some(b=>clean(b)===s)||all('select',r).some(b=>[...b.options].some(o=>o.label===s))),
          r&&['tl','tr','bl','br'].filter(k=>all('[data-look-key="box.corners.'+k+'"] input',r).length)]`);
      check(state[0]===1&&state[1]&&state[2]?.length===4,"Open Corners",state,"one Corners with Square/Rounded/Pill and four radii");
    });
    row(4,"text","Spacing",async({p,one})=>{
      await style(p,one.q,false);
      await p.locator(panel+" details").evaluateAll((els:any[])=>els.forEach(e=>e.open=false));
      const allKeys=()=>read<string[]>(p,`return all('${prefix}').map(e=>e.dataset.lookKey.split('.').pop())`);
      const spacing=vis(p,"summary").filter({hasText:/^Spacing$/});
      if(!await spacing.evaluate((e:any)=>e.parentElement.open)) await spacing.click();
      const old=vis(p,"summary").filter({hasText:/^Gap after( page)?$/i});
      if(await old.count()&&!await old.first().evaluate((e:any)=>e.parentElement.open)) await old.first().click();
      const first=await allKeys();
      check(first.length===1&&first[0]==="headline","Open Text after Headline",first,"only Headline before More");
      const more=vis(p,'[data-part-fold="Spacing"] :is(summary,button)').filter({hasText:/more|other|all (parts|kinds)/i});
      check(await more.count()===1,"Look below Headline",await more.allTextContents(),"one more step");
      await more.click();
      const rest=await allKeys();
      check(rest.length>=44&&new Set(rest).size===rest.length&&["headline","page","column","progress_fill","chart_label"].every(k=>rest.includes(k)),"Show remaining gaps",rest,"all distinct preceding kinds");
    });
    row(5,"grid","Columns",async({p})=>{
      const group=await read(p,`const rows=['phones','tablets','desktop'].map(k=>all('[data-insp-control$="/columns-on-'+k+'"]')[0]);
        return rows.map(r=>r&&[clean(r).slice(0,30),all("details").indexOf(r.closest("details")),all('${input}',r).length]);`);
      const g=group as number[][];
      check(g.every(r=>r&&r[1]!>=0&&r[1]===g[0]![1]&&r[2]!>0),"Open Grid",g,"three active breakpoint rows together in one fold");
    });
    row(6,"button","Height > Auto",async s=>{
      const {p,one}=s;
      const field=vis(p,'[data-look-key="size.height"] input:not([type=hidden])');
      if(!await field.count())await custom(p,"Height");
      check(await field.count()===1,"Height",await field.count(),"one exact height");
      await field.fill("144"); await field.press("Tab"); await quiet(p);
      await saved(s);
      const before=await measure(p,one,true);
      check(Math.abs(before.height-144)<2,"Save 144",before,"144px on canvas");
      await choose(p,"h","Auto"); await quiet(p); await saved(s);
      const r=await readRow(p,"h"), box=await measure(p,one,true);
      const names=await read<string[]>(p,'return titles().filter(s=>/^(Element height|Minimum height|Height)$/.test(s))');
      check(r.picked==="Auto"&&names.length===1&&box.height<143&&(!await field.count()||!await field.inputValue()),"Auto, Save, reopen",{r,names,box},"one Height, Auto, no exact pixels");
    });
    row(10,"button","Look > Outline > Reset",async s=>{
      const {p,w,one}=s, key="part-button/style/look";
      const field=vis(p,'[data-insp-control="'+key+'"]');
      const pick=field.getByText("Outline",{exact:true});
      if(await pick.count())await pick.click();else await field.locator("select").selectOption({label:"Outline"});
      await saved(s);
      const look=()=>stored(w.s,one.id).components[1].props.dyn.button_look;
      const reset=field.locator("[data-look-reset]:visible");
      check(look().look==="outline"&&await field.locator("[data-here-dot]:visible").count()===1&&await reset.count()===1,"Save Outline",look(),"dot and Reset at Look");
      await reset.click(); await saved(s);
      check(!look()?.look&&look()?.width==="full"&&!await reset.count(),"Reset Look and reload",look(),"only Look cleared, Full width kept");
    });
  }else{
    for(const part of ["email","free-text"])for(const [name,id,value] of [["Box height","exact-box-height","83"],["Corners","box-corner-radius","13"]] as const)
      row(2,part,name+" > Custom",async s=>{
        const {p}=s, box=await exact(p,name,id);
        await box.fill(value);await box.press("Tab");await quiet(p);await saved(s);
        check(await box.count()===1&&await box.inputValue()===value,"Save "+value,await box.evaluateAll((xs:any[])=>xs.map(e=>e.value)),"same pixels after reload");
      });
    row(7,"picture-answers","Answer height",async({p})=>{
      const state=await read<any>(p,`
        const lists=all("select").filter(e=>[...e.options].some(o=>o.label==="Extra small"));
        return {bar:all("button").some(e=>clean(e)==="Extra small"),names:titles(),lists:lists.map(e=>e.labels?.[0]?.innerText.trim()||e.closest('[data-insp-control],[data-look-key]')?.querySelector('.form-label')?.innerText.trim()||'')}`);
      check(state.names.includes("Answer height")&&state.lists.every((s:string)=>s&&s!=="Answer height"||!state.names.includes("Height")&&s==="Answer height"&&!state.bar&&state.names.filter((n:string)=>n===s).length===1&&state.lists.length===1),"Open height choices",state,"one Answer height or a distinct caption per list");
    });
    row(8,"picture-answers","Different here",async({p})=>{
      const gaps=await read<number[]>(p,`
        const role=all('select[data-here-role]')[0], pairs=[[role?.closest('label'),role]];
        for(const l of all('.form-label')){const b=all('select,button:not([data-look-reset])',l.parentElement).find(e=>rect(e).top>=rect(l).bottom&&rect(e).top-rect(l).bottom<16);if(b)pairs.push([l,b])}
        return pairs.map(([l,b])=>{if(!l||!b)return -1;const ink=l.firstChild,range=document.createRange();range.selectNodeContents(ink);return Math.round(rect(b).top-range.getBoundingClientRect().bottom)})`);
      check(gaps.length>=2&&gaps[0]!>=7&&gaps[0]!<=9&&Math.max(...gaps)-Math.min(...gaps)<=2,"Compare caption gaps",gaps,"same 7–9px distance");
    });
    row(9,"picture-answers","open every fold",async({p})=>{
      const list=await read<string[]>(p,`return all('*').map(own).filter(s=>/^(More|Disabled|Corners|Upload several|Picture shape|Background|Size)$/.test(s))`);
      const wrong=["More","Disabled","Corners","Upload several","Picture shape","Background","Size"].filter(k=>list.filter(x=>x===k).length!==1);
      check(!wrong.length,"Expand Style",{list,wrong},"one reachable place per setting");
    });
    it(cases[11]+" no saved theme "+width,()=>step("Picture cards without a theme > Label style",async()=>{
      const s=await openStage({seedOffers:false,ordinaryBrowser:true});
      try{
        const sec=await s.section("Labels",[text("t","Page words"),{type:"ImageCardAnswerGrid",question_id:"q_p",question_key:"p",internal_field:"p",answer_type:"enum",required:false,props:{dyn:{answer_style:{look:"photo_band"}}},choices:["One","Two"].map(l=>({label:l,value:l,analytics_id:"p_"+l,imageMediaId:"allparts/right.webp",image_alt:l}))},go_on()]);
        const f=await s.funnel("labels",await s.section("Welcome",[text("w","Welcome"),go_on("w_go")]),[sec]);
        const p=await editor(s,width);
        await openPart(p,sec,f.id,"q_p"); await tab(p,"Style");await expandStyle(p as unknown as Ed);
        const live=p.locator('[data-insp-control$="/label-style"] :is(button:not([data-look-reset]),select):enabled:visible');
        check(!await live.count(),"Look for Label style",await live.allTextContents(),"no enabled theme-only choices without a saved theme");
      }finally{await s.close()}
    }),105000);
  }
  for(const part of entries)it("Design "+part+" "+width,()=>step(part+" design",async()=>{
    const {p,one}=await screen(part), errors:string[]=[];
    await reload(p);await style(p,one.q,false);
    await design(p,errors,"t460-"+part,part==="button",one.q);
    if(width===390&&part==="picture-answers"){
      for(const size of longest.slice(1,-1)){
        await p.setViewportSize({width:size,height:900});await style(p,one.q);
        await design(p,errors,"t460-longest-"+size,false,one.q);
      }
    }
    check(!errors.length,"Inspect "+part,errors,"T308 layout, canvas, tabs, labels, controls, spacing and folds");
  }),105000);
 });
});

// T115 inventory. The disabled choice must be found, even if an enabled Left on
// a different setting would otherwise satisfy the finder.
describe("piece 6",()=>{
 for(const width of widths){
  it(cases[3]+" disabled Left "+width,()=>step("Open Style > Left",async()=>{
    const candidates=[...new Set(MAP_ROWS.filter(r=>String(JSON.stringify(r.binding)).includes('"Left"')&&r.entry.startsWith("part-")).map(r=>r.entry))];
    const w=await world(candidates,width===390);
    try{
      const found:string[]=[];
      for(const one of w.parts.values()){
        const p=await openEditor(w.s,one,width);
        try{
          await style(p,one.q);
          const rows=await read<string[]>(p,`return all("button:disabled,[aria-disabled=true]").filter(e=>clean(e)==="Left").map(e=>{
            const at=e.closest("[data-insp-control],[data-look-key],[data-look-preset]")||e.parentElement.parentElement;
            return clean(at);
          })`);
          for(const words of rows){
            found.push(one.entry+" "+words);
            check(/(?:only|requires?|when|until|because|not available for|choose|switch|change|needs?|cannot|can't)\b/i.test(words),one.entry+" disabled Left",words,"one inline sentence saying why");
          }
        }finally{await p.close()}
      }
      check(found.length,"Find disabled Left",candidates,"the unavailable choice with an explanation");
    }finally{await w.close()}
  }),150000);
 }
});
