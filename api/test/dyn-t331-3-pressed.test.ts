import { describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { editor, text, unfold, type Obj } from "./helpers/t41-stage";
import { phone, picsDir, world } from "./helpers/dyn-t226-page";
import { check, dot, line, settle } from "./helpers/dyn-t247-pieces";
import { Row, setup, type View } from "./helpers/dyn-t309-table";
import { canvas, findRow, positions, saveRow, setting } from "./helpers/dyn-t331-pieces";

async function beside(r:Row, member:Obj, choice:string) {
  const {p}=r;
  const row=p.locator(`[data-outline-qid="${member.question_id}"] [data-outline-row]`).filter({visible:true}).first();
  await row.click();
  const entry=p.locator(`[data-insp-entry="part-${member.type==="TextBlock"?"text":"email"}"]`).filter({visible:true});
  const style=entry.locator('[data-insp-tab-btn="Style"]').filter({visible:true});
  if(await style.getAttribute("aria-selected")!=="true") await style.click();
  await settle(p);
  const control=entry.locator('[data-insp-control$="/side-by-side-with-the-next-part"]');
  const id=await control.getAttribute("data-insp-control");
  check(id,"Beside next part",await entry.innerText());
  await unfold(p,id);
  const select=control.locator("select").filter({visible:true});
  if(await select.count()) await select.selectOption({label:choice});
  else await line(control,choice).click();
  await settle(p);
  const mark=await dot(p,true);
  check(!mark,"edited Beside next part",{choice,mark});
}

// Watch the live preview, without switching canvas size or prompting another render.
async function press(r:Row, button:Awaited<ReturnType<typeof findRow>>, before:View, lines:string) {
  const ids:string[]=r.body.content_json.components.map((c:Obj)=>c.question_id);
  await button.evaluate((b:any)=>b.addEventListener("click",()=>{
    b.ownerDocument.defaultView.t331Pressed=performance.now();
  },{once:true}));
  await button.click();
  const read=()=>r.p.locator(phone).evaluate((frame:any,ids)=>{
    const d=frame.contentDocument;
    const inside=ids.flatMap(id=>{
      const el=[...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)]
        .find(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height);
      if(!el) return [];
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      return [{x,y,w,h}];
    });
    return {ms:performance.now()-frame.ownerDocument.defaultView.t331Pressed,inside};
  },ids);
  let seen=await read();
  const ready=()=>seen.inside.length===ids.length && positions({...before,inside:seen.inside,slots:[]},lines);
  while(!ready() && seen.ms<2000) {
    await r.p.evaluate("new Promise(done=>requestAnimationFrame(()=>done(true)))");
    seen=await read();
  }
  check(ready() && seen.ms<=2000,"canvas "+lines+" within 2 seconds of press",seen);
}

function same(start:View, end:View, width:number) {
  const a=start.inside,b=end.inside;
  check(a.length===b.length && a.every((box,i)=>(["x","y","w","h"] as const)
    .every(k=>Math.abs(box[k]-b[i]![k])<1)),width+" visitor, all parts in their original places",{a,b});
}

const cases=[
  ["pair","TE","12"],["three","TTE","112"],["phones","TTE","112"],
  ["first","ETT","122"],["middle","TET","123"],["rest","TED","123"]
] as const;
for(const [name,order,end] of cases) {
  const keep=name==="phones", widths=keep?[1280,390]:[1280], choice=keep?"Keep on phones":"Yes";
  describe(keep?"390px":"1280px",()=>{
    it("T331.1 row "+name+" pressed "+order+" and saved, Email leaves",async()=>{
      const w=await world(name==="rest"?["part-email","part-dropdown"]:["part-email"]);
      const p=await editor(w.s,1280);
      const f=await setup(w,"email"), cs:Obj[]=f.clean.content_json.components;
      const dropdown=name==="rest"?(await setup(w,"dropdown")).clean.content_json.components[1]:undefined;
      const members:Obj[]=[...order].map((letter,i)=>letter==="E"?cs[1]!:letter==="D"?dropdown:
        text("neighbour_"+i,["River","Lake","Sea"][i]!));
      // The fixture otherwise reserves the row's entire width for the input.
      for(const member of members) delete member.layout;
      cs.splice(1,1,...members);
      const r=new Row(w,"email",{...setting,prepare:undefined},f,p);
      try {
        await r.start();
        // Record the exact visitor layout to return to, including heading and Next.
        // Where a pair survives, make that pair by hand before extending it.
        const pair=end.startsWith("11")?0:end.indexOf("22");
        if(pair>=0) {
          await beside(r,members[pair]!,choice);
          await saveRow(r,"for reference pair");
          await r.reload();
        }
        const original=new Map<number,View>();
        for(const width of widths) {
          const v=await r.visit(width);
          check(v.inside.length===cs.length && positions(v,end),"starting visitor "+width+" "+end,v);
          original.set(width,v);
        }
        for(let i=0;i<members.length-1;i++) if(i!==pair) await beside(r,members[i]!,choice);
        await saveRow(r,"after joining "+order);
        await r.reload();
        // Email owns ETT through layout.row. Judge it by the three boxes and
        // the Leave button. Elsewhere each Text with an outgoing join owns a slot.
        if(name!=="first") {
          const joined:Obj[]=(await f.read()).content_json.components;
          const texts=joined.slice(1,order.length).filter(c=>c.type==="TextBlock");
          check(texts.length===order.slice(0,-1).split("T").length-1 && texts.every(c=>c.look?.slot?.["place.row"] && !c.layout?.row),
            "every Text pressed uses look.slot[place.row] only",texts);
        }
        const full="1".repeat(order.length);
        for(const width of widths) {
          const v=await r.visit(width);
          check(positions(v,full),"joined visitor "+width+" "+full,v);
          await canvas(r,width,full);
        }
        if(name==="rest") {
          await beside(r,members[0]!,"No");
          await canvas(r,1280,"122");
          await r.open();
        }
        const width=widths.at(-1)!;
        const before=await canvas(r,width,name==="rest"?"122":full);
        await press(r,await findRow(r),before,end);
        await settle(p);
        await findRow(r,true);
        const saved=await saveRow(r,"after Email left");
        await r.reload();
        await findRow(r,true);
        for(const width of widths) {
          await canvas(r,width,end);
          const v=await r.visit(width);
          check(positions(v,end),"visitor after Leave "+width+" "+end,v);
          same(original.get(width)!,v,width);
        }
        await p.locator("#lg-section-name").fill("Morning plan");
        await p.locator("#lg-section-name").press("Tab");
        const mark=await dot(p,true);
        check(!mark,"unsaved name",mark);
        const renamed=await saveRow(r,"after rename");
        check(isDeepStrictEqual(saved.content_json.components,renamed.content_json.components),
          "renaming leaves every component unchanged",{saved,renamed});
        await r.reload();
        const title=await p.locator("#lg-section-name").inputValue();
        check(title==="Morning plan","unrelated setting persisted",title);
        await findRow(r,true);
        for(const width of widths) {
          await canvas(r,width,end);
          same(original.get(width)!,await r.visit(width),width);
        }
      } catch(error) {
        if(picsDir()) await p.screenshot({path:picsDir()+"/pressed-"+name+".png"});
        throw error;
      } finally {
        await Promise.all([p,...r.visitors.values()].map(page=>page.context().close()));
        await w.close();
      }
    },90000);
  });
}
