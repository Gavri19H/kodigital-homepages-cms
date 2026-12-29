import { describe, it, beforeAll, afterAll } from "vitest";
import { inWorld, settle, T, WIDTHS } from "./helpers/dyn-t253";
import { hold, SAVE } from "./helpers/dyn-t267";
import { THE_PLACES, openPlace, startWorld, lookAt, turn, wrongLook, type World } from "./helpers/dyn-t232-page";
import { visible, panel } from "./helpers/dyn-t232-readers";
import { lab, unfoldAll } from "./helpers/dyn-t239";
import { check, row } from "./helpers/dyn-t421-cases";
import { design } from "./helpers/dyn-t421-page";

for(const [i,width] of WIDTHS.entries())describe(i===0?"piece 10":"piece 11",()=>{
  it(row(21,width),()=>inWorld(width,async(_w,h)=>{
    const p=h.p, gate=await hold(p), save=visible(p,SAVE).first();
    try{
      await h.type("Here");await save.focus();await p.keyboard.press("Space");
      await p.waitForFunction(`[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Save a new version"&&(b.disabled||b.ariaDisabled==="true"))`);
      const style=await save.evaluate((e:any)=>{
        const c=e.ownerDocument.defaultView.getComputedStyle(e);
        const rgb=(s:string)=>s.match(/[\d.]+/g)!.slice(0,3).map(Number);
        const light=(a:number[])=>a.reduce((total,x,i)=>{
          const u=x/255;return total+[.2126,.7152,.0722][i]!*(u<=.04045?u/12.92:((u+.055)/1.055)**2.4);
        },0);
        const alpha=Number(c.opacity),paint=(v:number)=>255+(v-255)*alpha;
        const bg=c.backgroundColor==="rgba(0, 0, 0, 0)"?[255,255,255]:rgb(c.backgroundColor);
        const a=light(rgb(c.color).map(paint)),b=light(bg.map(paint));
        return {ink:c.color,opacity:alpha,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
      });
      await p.keyboard.press("Space");gate.release();
      await p.waitForFunction(`[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Save a new version"&&!b.disabled&&b.ariaDisabled!=="true")`);
      await settle(p);
      const focused=await save.evaluate((e:any)=>e.ownerDocument.activeElement===e);
      check("Space twice on Save a new version",{style,focused,posts:gate.posts.length},"legible disabled text (4.5:1), one save, focus returned",style.ratio>=4.5&&focused&&gate.posts.length===1);
      await design(p,"offer","main");
    }finally{gate.release();}
  }),T);

  const frame=THE_PLACES.find(place=>place.name.startsWith("Page frame"))!;
  const card=THE_PLACES.find(place=>place.name==="Card, Style")!;
  let w:World, live:World;
  beforeAll(async()=>{
    w=await startWorld(width,frame);await openPlace(w,frame);
  },90000);
  afterAll(async()=>{await w?.close();await live?.close();});
  it(row(4,width),async()=>{
    live=await startWorld(width,card);
    // Undo the two draft-only switches of startWorld in Cedar's isolated in-memory database.
    const db=live.kit.database;
    db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE public_id = ?").run(live.quote);
    db.prepare("UPDATE leadgen_site_quotes SET enabled = 1").run();
    await openPlace(live,card);
    const p=live.page;
    const note=p.getByText(/Used in 1 live funnel/).filter({visible:true}).first();
    await note.waitFor();
    const measure=await visible(p,panel).first().evaluate((e:any)=>{
      const r=e.getBoundingClientRect();
      const bottom=Math.max(...[...e.querySelectorAll("summary,input,button,select,textarea,label")].filter((x:any)=>x.checkVisibility()).map((x:any)=>x.getBoundingClientRect().bottom));
      return {bottom,height:bottom-r.top};
    });
    check("Open Card Style with live notice",measure,"collapsed tab inside 900 desktop or 844 high on phone",width===1280?measure.bottom<=900:measure.height<=844);
    await design(p,"live-card",panel,true);
  },90000);
  it(row(24,width),async()=>{
    for(const open of [false,true,false]){
      await turn(w,frame,"Size and place",open,"Enter");
      const look=await lookAt(w,frame,"Size and place"),bad=wrongLook("Size and place",look);
      check("Enter on Page frame fold",bad,"T232 fold and correct state",!bad.length&&look.open===open);
    }
    await design(w.page,"frame",frame.root,false,true);
  },90000);
  it(row(23,width),async()=>{
    await turn(w,frame,"Size and place",true);
    const units=await visible(w.page,frame.root+" .lg-el-unit").evaluateAll((es:any[])=>es.map(e=>{
      const css=e.ownerDocument.defaultView.getComputedStyle(e);
      return [e.innerText.trim(),Math.round(e.getBoundingClientRect().width),css.borderRadius,css.fontWeight];
    }));
    check("Open Size and place",units,"equal px boxes, 68px wide, 7px corners",units.length>=2&&units.every(u=>u[0]==="px"&&u[1]===68&&u[2]==="7px"));
    await design(w.page,"units",frame.root);
  },90000);
});

for(const [i,width] of WIDTHS.entries())describe(i===0?"piece 12":"piece 13",()=>{
  const room=lab();
  it(row(22,width),async()=>{
    for(const part of ["address","reviews"]){
      const p=await room.pick(width,"part-"+part,"Content");
      try{
        await unfoldAll(p);
        const head=visible(p,panel+" [data-entry-fields]>summary").first();
        const seen=[];
        for(const open of [false,true]){
          if(await head.evaluate((e:any)=>e.parentElement.open)!==open)await head.press("Enter");
          await settle(p);
          const info=await head.evaluate((e:any)=>{
            const css=e.ownerDocument.defaultView.getComputedStyle(e,"::after");
            return {height:e.getBoundingClientRect().height,sign:css.content,open:e.parentElement.open};
          });
          seen.push(info);
        }
        check("Open "+part+" row",seen,"32px, arrow at end, opens from keyboard",seen.every((x,i)=>Math.abs(x.height-32)<=1&&x.open===!!i&&/[▸▾]/.test(x.sign)));
        await design(p,"entry-"+part);
      }finally{await p.context().close();}
    }
  },90000);
  it(row(25,width),async()=>{
    const p=await room.pick(width,"part-picture","Show when");
    try{
      const sw=visible(p,"[data-part-hidden]").first();
      const state=async()=>sw.evaluate((e:any)=>{
        const r=e.getBoundingClientRect(),input=e.querySelector("input,[role=switch]"),b=input.getBoundingClientRect(),label=e.querySelector(".form-label").getBoundingClientRect();
        return {h:r.height,checked:input.checked??(input.ariaChecked==="true"),gap:r.right-b.right,label:label.left-r.left,line:e.ownerDocument.defaultView.getComputedStyle(e).borderBottomWidth};
      });
      const start=await state();
      const values=[];
      for(let i=0;i<2;i++){await sw.click();await settle(p);values.push((await state()).checked);}
      check("Toggle Picture Hide here twice",{start,values},"30px row, label left, switch right, dividing line, reversible",Math.abs(start.h-30)<=1&&start.label<8&&start.gap<8&&parseFloat(start.line)>0&&values[0]!==start.checked&&values[1]===start.checked);
      await design(p,"picture-switch",panel,true);
    }finally{await p.context().close();}
  },90000);
});
