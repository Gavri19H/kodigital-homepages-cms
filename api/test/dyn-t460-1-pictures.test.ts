// T362's picture and T318's picture-wide walk. A panel that accepts pixels
// without changing the visitor is still a failure.
import { afterAll, describe, it } from "vitest";
import { cases, check, step, widths } from "./helpers/dyn-t460-cases";
import { design } from "./helpers/dyn-t460-design";
import { js, openEditor, phone, quiet, reload, style, vis, visit, world, type Ed, type One, type Tab, type World } from "./helpers/dyn-t308-page";
import { saveSection } from "./helpers/dyn-look-section-save";
import { editor } from "./helpers/t41-stage";
import { picture } from "./helpers/cms-design";

type Screen={p:Ed,w:World,one:One};
async function visitor({one,w}:Screen,width:number,act:(v:Tab)=>Promise<void>){
  const v=await editor(w.s,width);
  try{
    await v.setViewportSize({width,height:width===390?844:900});
    await visit(v,one,width);await act(v);
  } finally {await v.close()}
}
const bounds=(p:Tab,q:string,canvas:boolean)=>js<number[]>(p,`(()=>{
  const d=${canvas?'document.querySelector("'+phone+'").contentDocument':'document'};
  const host=d.querySelector('[data-question-id="${q}"],[data-lg-dyn-id="${q}"]');
  const img=host?.matches("img")?host:host?.querySelector("img");
  if(!img)return [];
  const r=img.getBoundingClientRect();return [r.width,r.height,r.x,r.y]})()`);
const look=(p:Ed,key:string)=>vis(p,'[data-look-key="'+key+'"]');
async function apply(s:Screen,width:number,press:string,key:string,amount:string){
  const {p,one}=s;
  const row=look(p,key);
  check(await row.count()===1,press,await row.count(),"one picture look for "+key);
  const list=row.locator("select:visible").first();
  if(await list.count()){
    const names=await list.evaluate((e:any)=>Array.from(e.options,(o:any)=>o.label as string));
    const name=names.find(n=>n===amount||n.replace(/\s/g,"")===amount)??names.find(n=>/^(px|Custom|Pixels)$/i.test(n));
    if(name)await list.selectOption({label:name});
  }
  const box=row.locator("input:visible:not([type=hidden])").first();
  if(await box.count()){await box.fill(amount);await box.press("Tab")}
  else if(!await list.count())await row.getByText(amount,{exact:true}).click();
  await quiet(p);await saveSection(p as never);await reload(p);await style(p,one.q);
  const shown=await bounds(p,one.q,true);
  await visitor(s,width,async v=>{
    const seen=await bounds(v,one.q,false);
    for(const r of [shown,seen]){
      check(r.length===4&&r[1]!>0&&(key==="size.width"?Math.abs(r[0]!-Number(amount))<=1:Math.abs(r[0]!/r[1]!-1)<.02),press+" > Save, reload, canvas and visitor",{shown,seen},key+" "+amount);
    }
  })
}
describe("piece 7",()=>{
 for(const width of widths)describe(width+"px",()=>{
  const pending=new Map<string,Promise<Screen>>();
  const page=(entry:string)=>{
    if(!pending.has(entry))pending.set(entry,(async()=>{
      const w=await world([entry],width===390);
      try{
        const one=w.parts.get(entry);check(one,"Open "+entry,w.failed.get(entry),"a placed part");
        const p=await openEditor(w.s,one,width);await style(p,one.q);
        return {p,w,one};
      }catch(e){await w.close();throw e}
    })());
    return pending.get(entry)!;
  };
  afterAll(async()=>{for(const promise of pending.values())await promise.then(s=>s.w.close(),()=>{})},60000);
  function row(n:number,entry:string,act:string,run:(s:Screen)=>Promise<void>){
    it(cases[n]+" "+act+" "+width,()=>step(act,async()=>{
      const s=await page(entry);await style(s.p,s.one.q);await run(s);
    }),105000);
  }
  row(19,"part-picture-answers","default picture cards",async s=>{
    await visitor(s,width,async v=>{
      const cards=await js<number[][]>(v,`[...document.querySelectorAll(".lg-card-img")].filter(e=>e.getBoundingClientRect().width).map(e=>{
        const a=e.getBoundingClientRect(), card=e.closest(".lg-card,[data-lg-choice],button,label")||e.parentElement;
        const b=card.getBoundingClientRect(),css=getComputedStyle(card);
        return [a.width,a.height,b.width-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight),getComputedStyle(e).maxHeight==="32px"?1:0]})`);
      check(cards.length&&cards.every(([x,y,c,cap])=>!cap&&y!>32&&x!>=c!-3),"View unedited cards",cards,"each picture fills its card without a 32px cap");
      await picture(v as never,"t460-cards");
    });
  });
  row(20,"part-beforeafter","compare slide",async s=>{
    const {p,one}=s;
    await visitor(s,width,async v=>{
      const state=await js<any>(v,`(()=>{
        const el=document.querySelector("[data-lg-compare]");if(!el)return {};
        const imgs=[...el.querySelectorAll("img")], labels=[...el.querySelectorAll("[data-lg-compare-label]")];
        const grip=[...el.querySelectorAll("*")].some(e=>{const b=e.getBoundingClientRect(),c=getComputedStyle(e);return b.width>15&&Math.abs(b.width-b.height)<2&&(parseFloat(c.borderRadius)>=b.width/2||c.borderRadius==="50%")});
        return {sources:imgs.map(img=>img.naturalWidth?img.src:""),labels:labels.map(e=>e.innerText),grip,
          bold:[...el.querySelectorAll("strong,b")].some(e=>Number(getComputedStyle(e).fontWeight)>=600),
          gradient:[el,...el.querySelectorAll("*")].some(e=>[null,"::before","::after"].some(a=>getComputedStyle(e,a).backgroundImage.includes("gradient")))} })()`);
      check(state.sources?.length>=2&&state.sources.every(Boolean)&&new Set(state.sources).size>=2&&state.labels.length===2&&state.grip&&state.bold&&state.gradient,"Open comparison",state,"two distinct pictures, overlay labels, strong captions, gradient and round grip");
    });
    await vis(p,'[data-insp-tab-btn="Content"]').click();
    const names=await p.locator(".studio-cell-inspector").innerText();
    check(/left picture/i.test(names)&&/right picture/i.test(names),"Select "+one.entry,names,"left and right picture pickers");
  });
  row(22,"part-picture","Width, bleed and preceding gaps",async({p})=>{
    const keys=await vis(p,"[data-look-key]").evaluateAll((es:any[])=>es.map(e=>String(e.dataset.lookKey)));
    check(["size.width","place.bleed","place.above_after.headline"].every(k=>keys.includes(k)),"Open picture Style",keys,"width, bleed and gap after headline");
  });
  row(23,"part-picture","Aspect ratio > 1:1",s=>apply(s,width,"Aspect ratio","size.aspect_ratio","1:1"));
  row(24,"part-picture","Width > 137px",s=>apply(s,width,"Width","size.width","137"));
  for(const part of ["part-picture","part-beforeafter"])
    it("Design "+part+" "+width,()=>step("Inspect "+part,async()=>{
      const {p,one}=await page(part);await reload(p);await style(p,one.q,false);
      const errors:string[]=[];await design(p,errors,"t460-"+part,false,one.q);
      check(!errors.length,"Open all folds",errors,"approved design");
    }),105000);
 });
});
