import { describe, it } from "vitest";
import { phone, world, panel } from "./helpers/dyn-t226-page";
import { editor, text, unfold, type Obj } from "./helpers/t41-stage";
import { check, line, settle, byName } from "./helpers/dyn-t247-pieces";
import { Row, setup, carrier, type Setting, type Box } from "./helpers/dyn-t309-table";
import { action, arrange, remove, saveRow, setting, findRow } from "./helpers/dyn-t331-pieces";
import { beside, sections } from "./helpers/dyn-t352-pieces";
import { Findings, keys as k, widths } from "./helpers/dyn-t424-check";
import { inspect } from "./helpers/dyn-t424-design";

const choice = {...setting,slug:"side-by-side-with-the-next-part"};
const members=(body:Obj):Obj[]=>body.content_json.components;
const joins=(a:Obj,b:Obj)=>a.layout?.row && a.layout.row===b.layout?.row ||
  ["with_next","with_next_keep"].includes(a.look?.slot?.["place.row"]);
const testRow=async(width:number,part:string,s:Setting,run:(r:Row)=>Promise<void>,odd=false)=>{
  const w=await world([carrier(part)]);
  try {
    const f=await setup(w,part);
    const r=new Row(w,part,s,f,await editor(w.s,width));
    await r.start();
    if(odd){
      const saved=await f.read();
      for(const c of members(saved).slice(1,3)) c.layout.mobile="old_phone";
      w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?")
        .run(JSON.stringify(saved.content_json),f.id);
      await r.reload();
    }
    await run(r);
  } finally {await w.close();}
};
const pickPart=async(r:Row,id:string)=>{
  await r.p.locator('[data-outline-qid="'+id+'"] [data-outline-row]:visible').first().click();
  await settle(r.p);
};
const act=async(r:Row,id:string,name:string)=>{
  await pickPart(r,id);
  const b=r.p.locator('[data-studio-act="'+name+'"]:visible').first();
  check(await b.count(),name+" offered",id);
  if(await b.isEnabled()) await b.click();
  await settle(r.p);
};
const warning=async(r:Row)=>(await r.p.locator("#lg-section-error,[role=alert],[role=status],[data-studio-status], [data-fh-placement-note],.toast")
  .filter({visible:true}).allInnerTexts()).join(" ");
const explains=(s:string)=>/row|beside|side by side|three parts|3 parts/i.test(s);
const runs=(r:Row)=>r.p.frameLocator(phone).locator(".lg-el-row").evaluateAll((rows:any[])=>rows.map(e=>e.children.length));
function rowCase(n:keyof typeof k,width:number,what:string,expected:string,run:()=>Promise<unknown>){
  it(k[n]+" "+what+" "+width,async()=>{
    const f=new Findings();
    await f.see(k[n],what,expected,async()=>{await run();return true;});
    f.report(k[n]);
  },90000);
}
describe("piece 1",()=>{
  for(const w of widths){
    const section=sections(w);
    rowCase(9,w,"Subtitle beside Email, save, move Email down, Leave the row","active Leave and one accepted Save",
      ()=>section("detach","HSETT",async(r,a)=>{
        await beside(r,a[1]!,"Yes"); await saveRow(r,"joined"); await r.reload();
        await findRow(r);
        await act(r,a[2]!.question_id,"move-down");
        await r.open(); await remove(r,true);
        const cs=members(await saveRow(r,"detached Email"));
        check(cs[3]?.question_id===a[2]!.question_id&&!cs[3]?.layout?.row,"Email moved and left",cs);
      }));
    rowCase(18,w,"move Text below another part","visible split warning before Save or intact pair",
      ()=>section("move","HETT",async(r,a)=>{
        await beside(r,a[1]!,"Yes");await saveRow(r,"pair");await r.reload();
        await act(r,a[2]!.question_id,"move-down");
        const said=await warning(r), rows=await runs(r);
        if(!explains(said)){
          check(rows.includes(2),"row or explanation",{rows,said});
          if(await r.saveButton.isEnabled()){
            const cs=members(await saveRow(r,"moved pair"));
            const at=cs.findIndex(c=>c.question_id===a[1]!.question_id);
            check(cs[at+1]?.question_id===a[2]!.question_id&&joins(cs[at]!,cs[at+1]!),"pair kept",cs);
          }
        }
      }));
    rowCase(19,w,"Leave first in an old Keep on phones row","both remaining Texts together on phones",
      ()=>testRow(w,"email",{...setting,prepare(_,b){arrange(b,"first");members(b)[1]!.layout.mobile="keep";}},async r=>{
        await remove(r);const cs=members(await saveRow(r,"keep after Leave"));
        const [a,b]=cs.slice(2);
        check(joins(a!,b!)&&(a!.layout?.mobile==="keep"||a!.look?.slot?.["place.row"]==="with_next_keep"),"keep inherited",cs);
        await r.reload();
        for(const v of [await r.canvas(390),await r.visit(390)]){
          const [x,y]=v.inside.slice(1);
          check(x&&y&&x.x+x.w<=y.x+1&&x.y<y.y+y.h&&x.y+x.h>y.y,"phone pair",v.inside);
        }
      }));
  }
});
describe("piece 2",()=>{
  for(const w of widths){
    for(const wrap of ["group-stack","group-cardpanel"])rowCase(16,w,"middle Email → "+wrap,"reason before Save or a saved wrapper",
      ()=>testRow(w,"email",{...setting,prepare(_,b){arrange(b,"middle");}},async r=>{
        await act(r,r.f.q,wrap);
        const msg=await warning(r);
        if(explains(msg)&&/cannot|can't|first|leave|only|not |before/i.test(msg)) return;
        const cs=members(await saveRow(r,wrap));
        check(cs.some(c=>c.type===(wrap==="group-stack"?"Stack":"CardPanel")&&c.children?.some((child:Obj)=>child.question_id===r.f.q)),"wrapped",cs);
      }));
    rowCase(17,w,"move last down, duplicate first, move last back","never four columns",
      ()=>testRow(w,"email",{...setting,prepare(_,b){arrange(b,"middle");members(b).splice(4,0,text("outside","Outside"));}},async r=>{
        check((await runs(r)).includes(3),"three initially",await runs(r));
        for(const [qid,name] of [["another","move-down"],["neighbour","duplicate"],["another","move-up"]] as const){
          await act(r,qid,name);
          const rows=await runs(r);
          check(rows.every(n=>n<=3),"up to three after "+name,rows);
          if(explains(await warning(r))&&/cannot|can't|full|maximum/i.test(await warning(r))) return;
        }
        const saved=members(await saveRow(r,"move back"));
        check(!saved.some((a,i)=>saved[i+3]&&[0,1,2].every(j=>joins(saved[i+j]!,saved[i+j+1]!))),"no four in store",saved);
        await r.reload();check((await runs(r)).every(n=>n<=3),"no four on reload",await runs(r));
      }));
    rowCase(11,w,"open old slot pair and Leave","old join recognised and removed",
      ()=>testRow(w,"email",{...setting,prepare(_,b){
        arrange(b,"pair");const [a,c]=members(b).slice(1);delete a!.layout;delete c!.layout;
        a!.look={slot:{"place.row":"with_next"}};
      }},async r=>{
        await findRow(r);check((await runs(r)).includes(2),"old pair drawn",await runs(r));
        await remove(r);const cs=members(await saveRow(r,"old pair"));
        check(!joins(cs[1]!,cs[2]!),"no stale join",cs);await r.reload();await findRow(r,true);
      }));
    rowCase(12,w,"Leave pair one and recolour Text in pair two","only second pair remains after Save",
      ()=>testRow(w,"email",{...setting,prepare(_,b){
        arrange(b,"pair");members(b).splice(3,0,...["second","end"].map(id=>({...text(id,id),layout:{row:"row_two"}})));
      }},async r=>{
        await remove(r);
        await pickPart(r,"second");
        const tab=r.p.locator(panel+' [data-insp-tab-btn=Style]:visible').first();
        if(await tab.getAttribute("aria-selected")!=="true") await tab.click();
        const id="part-text/style/text-colour";
        await unfold(r.p,id);
        const field=r.p.locator('[data-insp-control="'+id+'"]:visible').first();
        const list=field.locator("select:visible");
        if(await list.count()) await list.selectOption({index:2});
        else {
          await field.locator('[aria-label="Theme colour palette"]').click();
          await field.locator('button[aria-label^="Use "]:visible').nth(1).click();
        }
        await settle(r.p);
        const cs=members(await saveRow(r,"Leave + recolour"));
        check(!joins(cs[1]!,cs[2]!)&&joins(cs[3]!,cs[4]!)&&
          (cs[3]!.design_overrides?.featureColor||cs[3]!.look?.body_text?.["text.colour"]),"second pair and colour",cs);
        await r.reload();check((await runs(r)).join()==="2","one drawn pair",await runs(r));
      }));
  }
});

// Each part has its own inspector. Open only the selected part's folds,
// starting with the outermost visible summary.
async function styleField(r:Row,selector:string){
  const entry=r.p.locator('[data-insp-entry="part-'+r.entry+'"]:visible');
  const field=entry.locator(selector);
  for(let i=0;i<6&&!await field.isVisible();i++){
    const head=field.locator("xpath=ancestor::details[not(@open)]/summary").filter({visible:true}).first();
    await head.click();
    await settle(r.p);
  }
  return field;
}

describe("piece 3",()=>{
  for(const width of widths) {
    for(const part of ["button","card","picture","text"]){
      const f=new Findings(), cases=[k[10]+" "+part,"Design "+part];
      if(part==="card") cases.push(k[15]);
      f.cases(cases,width,()=>testRow(width,part,{...choice,prepare(_,b){arrange(b,"pair");}},async r=>{
        const {p}=r;
        await f.see("Design "+part,"open Style","approved placement controls",async()=>{
          await inspect(r,part,/Beside next part|Leave the row|Row layout/i);return true;
        });
        if(part==="card") await f.see(k[15],"open Alignment in a pair","effective alignment (Stretch by default)",async()=>{
          const id="part-card/style/more-placement/alignment";
          await styleField(r,'[data-insp-control="'+id+'"]');
          const got=await p.locator('[data-insp-control="'+id+'"]:visible').evaluate((e:any)=>{
            const sel=e.querySelector("select");
            return sel?sel.selectedOptions[0]?.text:e.innerText;
          });
          return /stretch|fill|full width/i.test(got)&&!/not set/i.test(got)||got;
        });
        await f.see(cases[0]!,"press Leave on "+part,"active Leave, pair gone after Save",async()=>{
          const leave=await styleField(r,action);
          if(await leave.count()!==1||!await leave.isEnabled()||!/^Leave the row$/i.test((await leave.innerText()).trim())) return await leave.allInnerTexts();
          await leave.click();await settle(p);
          const cs=members(await saveRow(r,"Leave "+part));await r.reload();
          return !joins(cs[1]!,cs[2]!)&&!(await runs(r)).length||cs;
        });
      }));
    }
  }
});
describe("piece 4",()=>{
  for(const width of widths) {
    for(const part of ["card","button"])rowCase(13,width,part+" beside Text → Yes","reason or pair after reload",
      ()=>testRow(width,part,{...choice,prepare(_,b){
        const cs=members(b);delete cs[1]!.layout;cs.splice(2,0,text("neighbour","Beside"));
      }},async r=>{
        const before=await warning(r),control=r.control;
        const yes=control.getByRole("button",{name:"Yes",exact:true});
        if(await yes.count()&&await yes.isDisabled()){
          check(explains(await control.innerText())&&/cannot|needs|only|unavailable/i.test(await control.innerText()),"reason",await control.innerText());return;
        }
        await pick(r,"Yes");const said=await warning(r);
        if(said!==before&&explains(said))return;
        check((await runs(r)).includes(2),"joined in canvas or explained",said);
        const cs=members(await saveRow(r,"Beside Text"));await r.reload();
        check(joins(cs[1]!,cs[2]!)&&(await runs(r)).includes(2),"stored pair",cs);
        const v=await r.visit(1280);check(together(v.part,v.below),"visitor pair",v);
      }));
    rowCase(14,width,"Create account last in Group","disabled Yes and Needs a part below",
      ()=>testRow(width,"create-account",{...choice,prepare(_,b){
        const cs=members(b);
        const children=cs.splice(1);
        cs.push({type:"Stack",question_id:"account_group",props:{},children},text("outside","Outside"));
      }},async r=>{
        const yes=await byName(r.control,"Yes");
        check(await yes.isDisabled()&&await line(r.control,"Needs a part below").count()===1,"last in group",await r.control.innerText());
        await inspect(r,"create-account",/Beside next part/i);
      }));
    rowCase(21,width,"old phone mode on two Cards → Yes","Custom (kept), then Yes with unknown value removed",
      ()=>testRow(width,"card",{...choice,prepare(_,b){
        const cs=members(b),card=cs[1]!;
        card.layout={row:"cards"};
        cs.splice(2,0,{type:"CardPanel",question_id:"card_two",props:{},layout:{row:"cards"},children:[text("child_two","Second")]});
      }},async r=>{
        const shown=await r.control.evaluate((e:any)=>e.querySelector("select")?.selectedOptions[0]?.text??e.innerText);
        await pick(r,"Yes");
        check(await r.saveButton.isEnabled(),"Yes replaces old_phone, initial label "+shown,await r.control.innerText());
        const cs=members(await saveRow(r,"clean phone value"));await r.reload();await picked(r,"Yes");
        check(/Custom \(kept\)/i.test(shown)&&joins(cs[1]!,cs[2]!)&&!JSON.stringify(cs).includes("old_phone"),"preserve until press",{shown,cs});
      },true));
  }
});
const list=(r:Row)=>r.control.locator("select").filter({visible:true});
async function options(r:Row) {
  const select=list(r);
  if(await select.count()) return select.evaluate((e:any)=>Array.from(e.options,(o:any)=>o.text.trim()));
  return r.control.locator("button").filter({visible:true}).allInnerTexts();
}
async function pick(r:Row,choice:string) {
  const choices=await options(r);
  check(choices.includes(choice),r.part+" offers "+choice,{choices,control:await r.control.allInnerTexts()});
  if(await list(r).count()) { await list(r).selectOption({label:choice}); await settle(r.p); }
  else await r.press(choice);
}
async function picked(r:Row,choice:string) {
  const got=await list(r).count() ? [await list(r).evaluate((e:any)=>e.selectedOptions[0]?.text.trim())] :
    await r.control.locator('button[aria-pressed=true],button[aria-checked=true],button.active,button.btn-primary,button.is-active').filter({visible:true}).allInnerTexts();
  check(got.length===1&&got[0]===choice,r.part+" picked "+choice,{got,choices:await options(r)});
}
const bottom=(a:Box)=>a.y+a.h;
const together=(a:Box,b:Box)=>a.x+a.w<=b.x+1 && Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y)>=1;

// T309's spacing and placement samples. Preserve the normal fixed width here:
// the neighbouring Text must still have room in the narrow content column.
const narrow=["email","button","card","picture","choice","name","phone","number","group"];
for(let i=0;i<narrow.length;i+=3) describe("piece "+(11+i/3),()=>{
  for(const part of narrow.slice(i,i+3))for(const width of widths){
    rowCase(20,width,part+" Small and Medium beside Text","usable neighbour or a wrapped pair on both surfaces",async()=>{
      const faults:unknown[]=[];
      for(const size of ["s","m"]){
        await testRow(width,part,{...choice,prepare(_,body){
          arrange(body,"pair");members(body)[1]!.layout.width=size;
        }},async r=>{
          for(const [where,v] of [["canvas",await r.canvas(width)],["visitor",await r.visit(width)]] as const){
            const [a,b]=v.slots.length===2?v.slots:[v.part,v.below];
            if(!a||!b||a.w<48||b.w<48||
              !(a.y+a.h<=b.y+1||a.x+a.w<=b.x+1&&a.w+b.w<=Math.max(width,326)))
              faults.push({size,where,a,b});
          }
        });
      }
      check(!faults.length,"no squeezed column",faults);
    });
  }
});
const spaceParts = "addon-offer answer-toast bars-chart beforeafter columns create-account cycle divider exit-offer foldout grid group highlight iconlist in-page-progress legal line-chart picture plan-cards plan-stages popup rating ring-loader scale scratch slides sticky story table tick-box timer trust choice loading-steps reviews".split(" ");
const spaceSetting:Setting={
  task:"T309.4",name:"Vertical space",slug:"space-above-and-below-overrides-the-section-gap",parts:spaceParts,run:setting.run,
  prepare(part,body){
    const cs=body.content_json.components;
    if(part==="sticky") delete cs[1].props.dyn.stick;
    if(part==="create-account") cs.push(text("after_form","After"));
    else if(!windowPart(part)) cs.splice(2,0,text("neighbour","Below"));
  }
};
import {windowPart} from "./helpers/dyn-t309-table";


// Use T309's own popup, toast and form navigation and its settled visitor.
// Read the same boxes without the old inline edge corrections immediately,
// before the resize observer can put them back.
for(let i=0;i<spaceParts.length;i+=3)describe("piece "+(14+i/3),()=>{
  for(const part of spaceParts.slice(i,i+3))for(const width of widths){
    rowCase(24,width,part+" Extra large, first/middle/last","identical settled CSS gaps in px without script corrections",
      ()=>testRow(width,part,spaceSetting,async r=>{
        await pick(r,"Extra large");await r.save(false);await r.reload();await picked(r,"Extra large");
        let report:unknown;
        const measure=r.measure.bind(r);
        r.measure=async(page,where)=>{
          const v=await measure(page,where);
          report=await page.evaluate(async id=>{
            const g=globalThis as any,d=g.document;
            const live=(e:any)=>e?.getClientRects().length&&e.getBoundingClientRect().height;
            const root=[...d.querySelectorAll('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]')].find(live);
            const marked=[...d.querySelectorAll("[data-lg-part-space]")].filter(live);
            const own=marked.find(e=>e===root||e.contains(root)||root?.contains(e))??marked[0]??root;
            if(!own)return ["missing visible part "+id];
            const target=own.closest(".lg-el")??own;
            const parent=target.parentElement;
            const siblings=[...parent.children].filter(live);
            const index=siblings.indexOf(target);
            const earlier=siblings.slice(0,index),later=siblings.slice(index+1);
            const frame=()=>new Promise(resolve=>g.requestAnimationFrame(resolve));
            const errors:string[]=[];
            for(const [place,hide] of [["middle",[]],["first",earlier],["last",later]] as const){
              const old=hide.map((e:any)=>e.style.cssText);
              hide.forEach((e:any)=>e.style.setProperty("display","none","important"));
              await frame();await frame();await frame();
              const rect=(e:any)=>e.getBoundingClientRect();
              const a=earlier.filter(live).at(-1),b=later.find(live);
              const gaps=()=>[rect(target).top-(a?rect(a).bottom:rect(parent).top),
                (b?rect(b).top:rect(parent).bottom)-rect(target).bottom];
              const original=gaps(),restore:(()=>void)[]=[];
              for(const e of [parent,...parent.querySelectorAll("[style]")]){
                for(const prop of [...e.style] as string[]){
                  if(!/^margin/.test(prop)||e.style.getPropertyPriority(prop)!=="important")continue;
                  const value=e.style.getPropertyValue(prop);
                  restore.push(()=>e.style.setProperty(prop,value,"important"));
                  e.style.removeProperty(prop);
                }
              }
              const css=gaps();
              if(restore.length||css.some((n,j)=>Math.abs(n-original[j]!)>0.5))
                errors.push(place+" old "+original.join("/")+"px CSS "+css.join("/")+"px, "+restore.length+" inline overrides");
              restore.forEach(fn=>fn());hide.forEach((e:any,j:number)=>e.style.cssText=old[j]);
              await frame();await frame();
            }
            return errors;
          },r.f.q);
          return v;
        };
        await r.visit(width);
        check(Array.isArray(report)&&!report.length,part+" px",report);
      }));
  }
});

describe("piece 26",()=>{
  for(const width of widths){
    rowCase(10,width,"Leave, refused Save, lost answer and retry","draft kept, one accepted write, clean reload",
      ()=>testRow(width,"button",{...choice,prepare(_,b){arrange(b,"pair");}},async r=>{
        const {p,replies}=r;
        const button=await styleField(r,action);
        check((await button.innerText()).trim()==="Leave the row","Leave caption",await button.innerText());
        await button.click();await settle(p);
        replies.way="refused";
        await r.saveButton.click();
        await line(p,"Not saved. Try again.").first().waitFor();
        const cs=members(await r.f.read());
        check(joins(cs[1]!,cs[2]!)&&!(await runs(r)).length,"draft, original stored",cs);
        replies.way="lost";
        const from=replies.asked.length;
        await r.saveButton.click();
        await line(p,"Save not confirmed. Try again.").or(line(p,"Saved.")).first().waitFor();
        const saved=members(await r.f.read());
        check(!joins(saved[1]!,saved[2]!),"lost reply committed",saved);
        if(await r.saveButton.isEnabled()){await r.saveButton.click();await settle(p);}
        check(replies.asked.length===from+1,"retry reads before writing",replies.asked.slice(from));
        await r.reload();check(!(await runs(r)).length,"Leave survives reload",await runs(r));
      }));
  }
});
