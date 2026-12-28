import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { all, table, withRows, shard, type Row, type Setting } from "./helpers/dyn-t309-table";
import { arrange, besideControl, both, canvas, findRow, parts, remove, saveRow, rowSetting as setting, stored, triple } from "./helpers/dyn-t331-pieces";
import { check, dot, gone, line, notWhole, pressAndHear, settle, stands, toTop } from "./helpers/dyn-t247-pieces";

// Keep the table and the one-offs in separate workers. Running four
// concurrent pairs of full editors at once starves the design workers.
if (shard.index<2) table([setting],2);
if (!shard.index) it("T331.1 counts 14 distinct question parts",()=>{
  const registered=all.filter(part=>setting.parts.includes(part));
  check(parts.length===14 && registered.length===14 && new Set(registered).size===14,"14 parts",registered);
});

function once(part:string, name:string, run:(r:Row)=>Promise<void>, prepare=setting.prepare) {
  const one:Setting={...setting,prepare};
  it("T331.1 "+name+" on "+part,()=>withRows([part],one,run),90000);
}
async function rename(r:Row) {
  await r.p.locator("#lg-section-name").fill("Morning plan");
  await r.p.locator("#lg-section-name").press("Tab");
  const mark=await dot(r.p,true);
  check(!mark,"unsaved name",mark);
}
async function named(r:Row) {
  const name=await r.p.locator("#lg-section-name").inputValue();
  check(name==="Morning plan","retained the other setting",name);
}

if (shard.index===2) once("address","whole placement note across panel widths",async r=>{
  await remove(r);
  for(const width of [390,641,768,900,1024,1280]) {
    await r.p.setViewportSize({width,height:width===390?844:900});
    await settle(r.p);
    await r.open();
    // The old placement note must be gone. Its replacement must fit whole.
    const beside=await findRow(r,true);
    await toTop(beside);
    await beside.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
    await settle(r.p);
    const cut=await notWhole(beside);
    check(!cut,"whole Beside next part at "+width,cut);
  }
});

for (const part of ["address","choice","dropdown"]) {
  const sized:Setting["prepare"]=(_,body)=>arrange(body,"pair",false,true);
  if (shard.index===2) {
    for (const seat of ["middle","last"] as const)
      once(part,seat+" of three leaves and saves",r=>triple(r,seat),(_,body)=>arrange(body,seat));

    once(part,"Keep on phones at 390, Leave preserves widths and answers",async r=>{
      const before=await r.f.read();
      await both(r,"11","11");
      await canvas(r,390,"11");
      await remove(r);
      await canvas(r,390,"12");
      stored(before,await saveRow(r,"after Leave on phone"),"pair");
      await r.reload();
      await findRow(r,true);
      await both(r,"12","12");
    },(_,body)=>arrange(body,"pair",true,true));
  }
  if (shard.index!==3) continue;
  once(part,"mouse and Tab and Space focus after Leave",async r=>{
    const issues=[];
    for(const keyboard of [false,true]) {
      if(keyboard) {
        await r.p.keyboard.press("Control+z");
        const mark=await dot(r.p,false);
        check(!mark,"Undo mouse press",mark);
        await r.open();
      }
      await remove(r,keyboard);
      const focus=await besideControl(r).evaluate((e:any)=>{
        const a=e.ownerDocument.activeElement;
        return {here:e.contains(a),active:a.outerHTML.slice(0,100)};
      });
      if (!focus.here) issues.push({keyboard,active:focus.active});
    }
    check(!issues.length,"focus returned to Beside next part",issues);
  });
  once(part,"unsaved name survives Leave and reload",async r=>{
    const before=await r.f.read();
    await rename(r);
    await remove(r);
    await named(r);
    stored(before,await saveRow(r,"after Leave and rename"),"pair");
    await r.reload();
    await named(r);
    await findRow(r,true);
  },sized);
  once(part,"existing row draws identically after saving another setting",async r=>{
    const before=await r.f.read(), start=await both(r,"11","12");
    await rename(r);
    const saved=await saveRow(r,"after rename");
    await r.reload();
    await named(r);
    await findRow(r);
    const end=await both(r,"11","12");
    check(isDeepStrictEqual(before.content_json.components,saved.content_json.components),"row unchanged",{before,saved});
    for (const key of Object.keys(start) as (keyof typeof start)[]) {
      const a=start[key].inside, b=end[key].inside;
      check(a.length===b.length && a.every((box,i)=> (["x","y","w","h"] as const)
        .every(k=>Math.abs(box[k]-b[i]![k])<1)),key+" same boxes",{a,b});
    }
  },sized);
  once(part,"refused Save, lost answer and second press",async r=>{
    const before=await r.f.read(), {p,replies}=r;
    await remove(r);
    replies.way="refused";
    const refusal=await pressAndHear(p,r.saveButton,r.mine,line(p,"Not saved. Try again."));
    const actual=await r.f.read();
    const issues:unknown[]=[];
    if (refusal || /x{10}/.test(await p.locator("body").innerText()) || !isDeepStrictEqual(before,actual))
      issues.push({refusal,actual});
    await findRow(r,true);
    await canvas(r,1280,"12");
    replies.way="lost";
    const lost=line(p,"Save not confirmed. Try again.");
    const message=await pressAndHear(p,r.saveButton,r.mine,lost);
    if (message || replies.asked.at(-1)?.status!==200) issues.push({message,asked:replies.asked});
    stored(before,await r.f.read(),"pair");
    await findRow(r,true);
    const n=replies.asked.length;
    await r.saveButton.click();
    const confirm=p.getByRole("button",{name:"Save for all",exact:true}).filter({visible:true});
    for (let i=0;i<100;i++) {
      if (await confirm.count()) { await confirm.click(); break; }
      if (await line(p,"Saved.").count() || replies.asked.length>n) break;
      await p.waitForTimeout(50);
    }
    const saved=await stands(line(p,"Saved."),20000);
    const remains=await gone(lost.or(line(p,"Not saved. Try again.")),5000), mark=await dot(p,false,6000);
    const writes=replies.asked.map(a=>[a.way,a.status]);
    console.log(part+" refused, lost and retry requests",writes.length);
    if (saved || mark || remains || n!==2 || writes.length>3 || replies.asked.slice(n).some(a=>a.status!==200))
      issues.push({saved,mark,remains,writes,page:(await p.locator("body").innerText()).slice(0,300)});
    stored(before,await r.f.read(),"pair");
    check(!issues.length,"retry confirmed the same single change",issues);
    await r.reload();
    await findRow(r,true);
    await both(r,"12","12");
  });
}
