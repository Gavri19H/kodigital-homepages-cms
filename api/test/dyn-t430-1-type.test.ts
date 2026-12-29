import { afterAll, describe, it } from "vitest";
import { check, title, widths } from "./helpers/dyn-t430-cases";
import { spring } from "./helpers/dyn-t430-events";
import { inspectPart } from "./helpers/dyn-t430-design";
import { judge } from "./helpers/cms-design";
import { save, openText, clean, drawn, js, pick, reload, row, says, stored, type, wait, world, WEIGHTS, SLOW, type World } from "./helpers/dyn-t304-rows";
import { openAt, dot, gone, line, pressAndHear } from "./helpers/dyn-t304-pieces";
import { CASES, Sized, put, readPanel } from "./helpers/dyn-t337";
import { setup } from "./helpers/dyn-t309-table";
import { editor } from "./helpers/t41-stage";
import { world as parts } from "./helpers/dyn-t226-page";

for (const width of widths) {
  describe("piece 1", () => {
    let page: Promise<World> | undefined;
    const same = () => page ??= world(width, {});
    afterAll(async () => { if (page) await (await page.catch(() => null))?.close(); });
    const label = async (p: World["page"]) => (await row(p, "Text size")).times ? "Text size" : "Size";

    it(title(2,width), SLOW, async () => {
      const { page:p } = await same(), d = await drawn(p);
      for (const [key,n] of [[await label(p), d.size], ["Weight", d.weight]] as const) {
        const r = await row(p,key);
        const visible = await js<string>(p,`(()=>{ const t=T304, a=t.named(${JSON.stringify(key)})[0].closest("[data-look-key],[data-insp-control]") || t.named(${JSON.stringify(key)})[0].parentElement;
          return a.innerText+" "+Array.from(a.querySelectorAll("input,select")).map(e=>e.placeholder||e.selectedOptions?.[0]?.text).join(" ") })()`);
        const word = key==="Weight" ? WEIGHTS[n/100] : "";
        check("Open Style → "+key, [says(r),visible], "effective "+n,
          new RegExp("\\b"+n+"\\b").test(visible) || word && visible.includes(word));
      }
    });
    it(title(8,width), SLOW, async () => {
      const { page:p } = await same();
      const names = await js<string[]>(p,"T304.names().map(T304.own)");
      check("Open Size fold", names, "one Text size and no setting named Size",
        names.filter(n=>n==="Text size").length===1 && !names.includes("Size"));
    });
    it(title(2,width)+" design", SLOW, async () => {
      const faults = await inspectPart((await same()).page as never, "T430-type-"+width);
      check("Open Text Style",faults,"CMS design",!faults.length);
    });
    it(title(6,width), SLOW, async () => {
      const w = await same(), p = w.page, key = await label(p), before = JSON.stringify(w.part());
      try {
        await pick(p,key,"Large"); await pick(p,key,"px");
        await type(p,key,"");
        const empty = await js<string>(p,`document.querySelector('[data-t304-at="${(await row(p,key)).all.find(c=>c.kind==="box")?.id}"]')?.placeholder`);
        await type(p,key,"5"); await p.locator("#lg-section-save").click();
        const r = await wait(()=>row(p,key),v=>!!v.refused);
        check("Clear px, enter 5 and Save", [empty,r.refused,says(r)], "Not set, 6–200 and unchanged store",
          empty==="Not set" && /\b6\b/.test(r.refused) && /\b200\b/.test(r.refused) && before===JSON.stringify(w.part()));
      } finally { await reload(w); }
    });
    it(title(7,width)+" concurrent save", SLOW, async()=>{
      const w=await world(width,{old:{size_px:22}});
      try {
        const p=w.page, key=await label(p);
        const second=await openAt(w.stage,p.url(),width,"[data-outline-current-section]");
        const other={...w,page:second};
        await openText(other);
        await pick(p,key,"rem"); await type(p,key,"1.25");
        await pick(second,key,"Large");
        const code=await save(other);
        check("Save Large in another window",code,"saved",code===200);
        const kept=JSON.stringify(w.part());
        const status=await save(w);
        check("Save stale 1.25rem",status,"conflict without overwriting Large",
          [409,412].includes(status) && JSON.stringify(w.part())===kept && (await row(p,key)).box==="1.25");
      }finally{await w.close();}
    });
    for (const unit of ["rem","em"]) it(title(7,width)+" "+unit, SLOW, async () => {
      const w = await same(), p = w.page, key = await label(p);
      const r = await row(p,key);
      check("Open "+key,r.choices,unit+" unit",r.choices.includes(unit));
      await pick(p,key,unit); await type(p,key,"1.25");
      const size = (await drawn(p)).size;
      await type(p,key,"1.5");
      const bigger = (await drawn(p)).size;
      check("Change 1.25 to 1.5 "+unit,[size,bigger],"20% larger",size>0 && Math.abs(bigger/size-1.2)<0.01);
      const before = JSON.stringify(w.part()), save = p.locator("#lg-section-save"), start=w.wire.asked.length;
      w.wire.way="refused";
      const failed = await pressAndHear(p,save,w.mine,line(p,"Not saved. Try again."));
      check("Refuse Save",failed,"unchanged store and retained input",!failed && before===JSON.stringify(w.part()) &&
        (await row(p,key)).box==="1.5" && !(await dot(p,true)) && !(await p.getByText(/x{50}/).count()));
      w.wire.way="lost";
      const lost = line(p,"Save not confirmed. Try again.");
      const cut = await pressAndHear(p,save,w.mine,lost);
      check("Lose Save answer",cut,"Save not confirmed. Try again.",!cut);
      await save.click();
      const message=await gone(lost);
      check("Save again",[message,w.wire.asked.length-start],"read back without second write",
        !message && !(await clean(w)) && w.wire.asked.length===start+2);
      await reload(w);
      const actual=stored(w.part(),"Size");
      check("Reload "+unit,actual,"one 1.5"+unit+" look and same drawing",
        actual.old===null && actual.look==="1.5"+unit && (await drawn(p)).size===bigger);
      await type(p,key,"1.75"); w.wire.way="late"; await save.click();
      await wait(async()=>w.wire.asked.length,n=>n>start+2);
      try { await save.click({force:true,timeout:2000}); } finally { w.wire.release(); }
      const result=await clean(w);
      check("Press Save twice",w.wire.asked.slice(start+2),"one stored change",!result &&
        w.wire.asked.length===start+3 && stored(w.part(),"Size").look==="1.75"+unit);
    });
  });

  describe("piece 2", () => {
    it(title(3,width), SLOW, async () => {
      const w=await spring(width);
      try {
        const buttons=await w.grid.locator("button:visible").evaluateAll(nodes=>nodes
          .filter(b=>["Start","Red","Blue"].includes((b as any).innerText.trim()))
          .map(b=>{const s=(b as any).ownerDocument.defaultView.getComputedStyle(b); return [(b as any).innerText,s.fontWeight,s.padding];}));
        const faults=await judge(w.p,{root:".event-plan"});
        check("Open Event plan",buttons,"three 600 weight buttons with 5px 12px padding",
          buttons.length===3 && buttons.every(([,weight,pad])=>weight==="600" && pad==="5px 12px"));
        check("Inspect event row",faults,"CMS design",!faults.length);
      } finally { await w.close(); }
    });
  });

  for (const [index,part] of ["choice","picture-answers","yes-no"].entries()) describe("piece "+(3+index),()=>{
    it(title(5,width)+" "+part, SLOW, async()=>{
      const w=await parts(["part-"+part],width===390);
      try {
        const f=await setup(w,part), p=await editor(w.s,width);
        const cases=CASES.filter(c=>c.part===part && c.words);
        const first=cases[0]!;
        const make=(c:typeof first)=>new Sized(w,c,f,p,x=>{for(const s of cases){s.first?.(x);put(x,s.path,undefined);}});
        const r=make(first); await r.start(); await r.editorAt(width);
        const faults:string[]=[];
        for(const c of cases){
          const size=make(c);
          const picked=(await readPanel(size)).picked;
          await size.pick(c.words!.find(x=>x!==picked)!);
          const option=size.control.first().locator("select option").filter({hasText:/^Not set$/});
          if(!await option.count() || await option.first().isDisabled()) faults.push(c.label+" has no enabled Not set");
        }
        check("Pick a named size",faults,"Not set remains selectable",!faults.length);
        await r.save(); await r.reload();
        for(const c of cases){
          const s=make(c);
          check("Save "+c.label,await s.value(),"stored size",(await s.value())!==undefined);
          await s.pick("Not set");
        }
        await r.save(); await r.reload();
        for(const c of cases){
          const s=make(c), v=await s.value();
          check("Reset and reload "+c.label,v,"no stored override",v===undefined);
        }
        const design=await inspectPart(p as never,"T430-"+part+"-"+width);
        check("Open "+part,design,"CMS design",!design.length);
      } finally { await w.close(); }
    });
  });
}
