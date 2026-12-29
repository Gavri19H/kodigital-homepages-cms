import { afterAll, describe, it } from "vitest";
import { boxes, choose, closeAll, look, near, note, part, readRow, save, seen, stored, toStyle,
  type Ed, type One, type Width } from "./helpers/dyn-t335-late";
import { js, N, panel, phone, reload, style } from "./helpers/dyn-t308-page";
import { copies, editorWithReplies, saving } from "./helpers/dyn-t457-save";
import { screen, step, verdict } from "./helpers/dyn-t457-design";
afterAll(closeAll, 60_000);
async function pullBy(p: Ed, one: One, width: Width, by: number) {
  await choose(p, "h", (await readRow(p, "h")).names.find(x => x.startsWith("Custom"))!);
  await look(p, one, width);
  const edge = p.frameLocator(phone).locator("[data-account-height-handle]").filter({ visible: true }).first();
  await edge.scrollIntoViewIfNeeded();
  const r = await edge.boundingBox(); if (!r) throw Error("no edge to drag");
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  const scale = await p.locator(phone).evaluate((e: any) => e.getBoundingClientRect().width / e.offsetWidth) as number; note(`${width} drawn at ${scale.toFixed(3)}`);
  let held: number[];
  await p.mouse.move(x, y); await p.mouse.down();
  try { await p.mouse.move(x, y + by * scale, { steps: 4 }); await p.waitForTimeout(150); held = await boxes(p, true); } finally { await p.mouse.up(); }
  await look(p, one, width);
  return { held, after: await boxes(p, true) };
}

function heights(red: string[], action: string, actual: number[], expected: number[]) {
  if (actual.length !== 5 || expected.length !== 5 || actual.some((n,i) => !near(n,expected[i]!)))
    red.push(action+" → "+N(actual)+", expected "+N(expected));
}

async function account(width: Width) {
  const undo: string[] = [], reset: string[] = [], selection: string[] = [], design: string[] = [];
  const { w, one } = await part("part-create-account");
  const { p } = await editorWithReplies(w, one, width);
  try {
    const password = ((await stored(w,one)).content_json as any).components.find((c:any)=>c.props?.dyn?.hidden_typing).question_id as string;
    const now = async () => { await look(p,one,width); return boxes(p,true); };
    const visitor = async () => { let list:number[]=[]; await seen(w,one,width,async v=>{list=await boxes(v,false);}); return list; };
    const own = async (t:Ed, label:string) => { await style(t,password); await choose(t,"h",label); };
    const group = async (label:string) => { await toStyle(p,one); await choose(p,"h",label); };
    const first = await now();
    await step(reset,"Original account",async()=>heights(reset,"Older account on visitor",await visitor(),first));
    await step(undo,"Password Large → Save → Undo",async()=>{
      await own(p,"Large");
      const large=await now();
      if (!near(large[3]!,60) || near(first[3]!,60)) undo.push("Password Large → "+N(large)+" from "+N(first)+", expected a change to 60");
      await save(p);
      await p.locator('[data-studio-topbar] [data-studio-act="undo"]').evaluate((e:any)=>e.click());
      heights(undo,"First Undo after Save",await now(),first);
      await save(p);
      heights(undo,"Save Undo on visitor",await visitor(),first);
    });
    await step(selection,"Create account → Save",async()=>{
      await reload(p);
      for (const size of ["Medium","Large","Auto"]) {
        await group(size); await save(p);
        const active = await p.locator(panel+" [data-insp-entry]").filter({visible:true}).evaluateAll(es=>es.map(e=>e.getAttribute("data-insp-entry")));
        if (active.length!==1 || active[0]!=="part-create-account") selection.push(size+" → Save showed "+N(active)+", expected Create account");
      }
    });
    await step(design,"Create account longest labels",async()=>{
      await style(p,one.entry,false); await screen(p,"Create account",design);
      await style(p,password,false); await screen(p,"Password",design);
    });
    for (const size of ["Medium","Large","drag"]) await step(reset,size+" → Auto",async()=>{
      await reload(p);
      if (size==="drag") {
        await toStyle(p,one);
        const {after}=await pullBy(p,one,width,40);
        if (near(after[3]!,first[3]!)) reset.push("Pull account → password did not move");
        await own(p,"Auto");
      } else {
        await own(p,size);
        const picked=await now();
        if (!near(picked[3]!,size==="Medium"?52:60)) reset.push("Password "+size+" → "+N(picked));
        await group("Auto");
      }
      heights(reset,size+" → Auto canvas",await now(),first);
      await save(p);
      heights(reset,size+" → Save visitor",await visitor(),first);
      await reload(p); await toStyle(p,one);
      heights(reset,size+" → reload",await now(),first);
    });
    return {undo, reset, selection, design};
  } finally { await p.context().close(); }
}

// Time the first visible frame. Start on the actual pick, before Studio's listener,
// and leave the normal paint queue alone (look() would flush it).
async function paint(p: Ed, one: One, width: Width) {
  await look(p,one,width);
  const old=await boxes(p,true);
  const target=old.length && old.every(n=>near(n,60))?52:60;
  await js(p,`(()=>{
    const root=document.querySelector("${panel}");
    const start=()=>{
      root.removeEventListener("click",start,true);root.removeEventListener("change",start,true);
      const begin=performance.now();window.__t457=-1;
      function tick(){
        const d=document.querySelector("${phone}")?.contentDocument;
        const inputs=[...(d?.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio])')||[])].filter(e=>e.getBoundingClientRect().width>1);
        if(inputs.length===${old.length}&&inputs.length&&inputs.every(e=>Math.abs(e.getBoundingClientRect().height-${target})<=1))
          window.__t457=performance.now()-begin;
        else if(performance.now()-begin<6000)requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    };
    root.addEventListener("click",start,true);root.addEventListener("change",start,true);
  })()`);
  await choose(p,"h",target===60?"Large":"Medium");
  await p.waitForFunction("window.__t457>0",undefined,{timeout:6000}).catch(()=>{});
  const ms=await js<number>(p,"window.__t457");
  if (!(ms>0 && ms<=200)) throw Error("saw "+(ms>0?Math.round(ms)+" ms":"no matching paint")+" from "+N(old)+", expected "+target+" px within 200 ms");
}

for (const width of [390,1280] as const) {
  describe("piece "+(width===390?3:4),()=>{
    let shared: ReturnType<typeof account> | undefined;
    for (const [id,key] of [
      ["T457.4-7 S0:UNDO-PASSWORD-SIZE","undo"],
      ["T457.4-8 S0:PASSWORD-AUTO-KEEPS-SIZE","reset"],
      ["T457.4-9 S0:NAME-FIELDS-JUMP-AFTER-SAVE","selection"],
      ["T457.4-8 S0:PASSWORD-AUTO-KEEPS-SIZE longest design","design"],
    ] as const) it(id+" "+width,async()=>verdict((await (shared??=account(width)))[key]),190_000);
  });
  for (const [name,base] of [["create-account",5],["free-text",11],["email",13]] as const)
  describe("piece "+(base+(width===390?0:1)),()=>{
    it("T457.4-10 S0:FORM-SIZE-DRAWN-LATE "+name+" "+width,async()=>{
      const red:string[]=[];
      const {w,one}=await part("part-"+name);
      const {p,replies}=await editorWithReplies(w,one,width);
      try {
        await step(red,name+" size",()=>paint(p,one,width));
        await step(red,name+" longest",async()=>{await style(p,name==="create-account"?one.entry:one.q,false);await screen(p,name,red);});
        await reload(p);
        const pass=name==="create-account"?((await stored(w,one)).content_json as any).components.find((c:any)=>c.props?.dyn?.hidden_typing).question_id as string:one.q;
        const picks=["Medium","Large","Small"];
        await saving(w,one,width,p,replies,async(t,n)=>{await style(t,pass);await choose(t,"h",picks[n]!);},
          async(t,n)=>{await style(t,pass);await look(t,one,width);const sizes=await boxes(t,true);
            if(!near(sizes[name==="create-account"?3:0]!,[52,60,44][n]!))throw Error("expected "+picks[n]+", saw "+N(sizes));},red);
        await copies(w,one,red);
      } finally {await p.context().close();}
      verdict(red);
    },190_000);
  });
}
