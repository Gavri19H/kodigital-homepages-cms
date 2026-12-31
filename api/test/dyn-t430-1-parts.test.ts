import { describe, it } from "vitest";
import { title, widths, check } from "./helpers/dyn-t430-cases";
import { inspectPart } from "./helpers/dyn-t430-design";
import { world, openEditor, save, reload } from "./helpers/dyn-t226-page";
import { setUp, content, TABLE, tab, press, walk } from "./helpers/dyn-t318-words";
import { startEditor } from "./helpers/dyn-look-p05-editor";
import { chooseElement, openParents, studioControl } from "./helpers/part-style";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { WEIGHTS } from "./helpers/dyn-t304-rows";
import { judge } from "./helpers/cms-design";
import { lookKeyOffered } from "../src/public/leadgen/look";
import "../src/admin/leadgen/inspector/binder";

for (const width of widths) {
  describe("piece 7",()=>{
    it(title(4,width),async()=>{
      const w=await world(["part-highlight"],width===390);
      try {
        const one=w.parts.get("part-highlight")!;
        setUp(w,one,"highlight");
        const p=await openEditor(w.s,one,width);
        const errors:string[]=[];
        for (const [name,value] of [["Number size","Huge"],["Exact number size",70],["Number size","Large"]] as const) {
          const r=TABLE.highlight!.find(x=>x.name===name)!;
          await p.locator(`[data-outline-qid="${one.q}"] [data-outline-row]`).first().evaluate((e:any)=>e.click());
          await p.locator(`[data-outline-qid="${one.q}"][data-outline-selected]`).first().waitFor({state:"attached"});
          await tab(p,r);
          await press(p,r,value);
          if(await p.locator("#lg-section-save").isEnabled()) await save(p);
          const part=content(w,one).part, old=part.props?.dyn?.highlight_style;
          const sizes=[old?.number_size,old?.number_size_px,
            ...Object.values(part.look??{}).map((v:any)=>v["text.size"])].filter(v=>v!=null);
          if(sizes.length!==1 || value===70 && sizes[0]!==70 || value==="Large" && sizes[0]===70)
            errors.push(value+" saved "+JSON.stringify(sizes));
          await reload(p);
        }
        check("Huge → 70 px → Large",errors,"one source after each save",!errors.length);
        const design=await inspectPart(p as never,"T430-highlight-"+width);
        check("Inspect Highlight",design,"CMS design",!design.length);
      } finally { await w.close(); }
    },115000);
  });
  describe("piece 8",()=>{
    it(title(9,width),async()=>{
      const w=await world(["part-text"],width===390);
      try {
        const errors=await walk(w,"text",width,{
          rows:["words-appear"],
          look:async p=>inspectPart(p,"T430-typed-"+width)
        });
        check("Save Words appear → Typed out",errors,"progressive visitor playback, restored on reset",!errors.length);
      } finally { await w.close(); }
    },115000);
  });
  for(const [index,entry,role] of [[9,"part-headline","headline"],[10,"part-subheadline","sub_line"],[11,"part-card","info_card"]] as const){
    describe("piece "+index,()=>{
      it(title(index===11?15:10,width)+" "+entry,async()=>{
        const e=await startEditor();
        try{
          if(index===11){const card=structuredClone(e.part(entry));delete card.props.round_corners;e.setPart(entry,card);}
          await e.open(entry,width); await e.tab("Style");
          const style=e.page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`);
          await chooseElement(style,role);
          const key=(name:string)=>style.locator(`[data-look-key="${name}"]`).first();
          if(index===11){
            const common=key("box.corners.all");
            await openParents(common);
            const corners=["tl","tr","br","bl"].map(k=>key("box.corners."+k));
            const visible=()=>Promise.all(corners.map(c=>c.isVisible()));
            const closed=await visible();
            check("Open Corners",closed,"only the common radius visible",await common.isVisible() && !closed.some(Boolean));
            const toggle=style.locator('button,[role=switch],input[type=checkbox]').filter({visible:true}).and(
              style.getByRole("button",{name:/each corner|individual corner|separate corner/i})
              .or(style.getByRole("switch",{name:/each corner|individual corner|separate corner/i}))
              .or(style.getByRole("checkbox",{name:/each corner|individual corner|separate corner/i})));
            check("Open Corners",await toggle.count(),"one Each corner toggle",await toggle.count()===1);
            await toggle.click();
            const opened=await visible();
            check("Press Each corner",opened,"four visible fields",opened.every(Boolean));
            for(const [i,c] of corners.entries()){
              await c.locator("input[type=number]").fill(String(11+i));
              await c.locator("input[type=number]").press("Tab");
            }
            await e.save();
            const saved=e.part(entry).look?.[role];
            check("Save four radii",saved,"11,12,13,14 clockwise",["tl","tr","br","bl"].every((k,i)=>saved?.["box.corners."+k]===11+i));
          } else {
            const field=key("text.weight");
            await openParents(field);
            const names=await field.locator("select option").allTextContents();
            check("Open "+entry+" Weight",names,WEIGHTS.join(", "),names.join()===WEIGHTS.join());
            await field.locator("select").selectOption({label:"Semi-bold"});
            await e.save();
            const saved=e.part(entry).look?.[role];
            check("Save Semi-bold",saved,"weight 600",saved?.["text.weight"]===600);
          }
          const faults=await judge(e.page,{root:".studio-cell-inspector",panelSpacing:true});
          check("Inspect Style",faults,"CMS design",!faults.length);
        }finally{await e.stop();}
      },115000);
    });
  }
  describe("piece 12",()=>{
    for(const [control,label,stored] of [
      ["part-picture-answers/style/picture-shape","Round pop","round_pop"],
      ["part-button/style/letters","Capitals spaced","caps_spaced"]
    ] as const) it(title(19,width)+" "+label,async()=>{
      const e=await startEditor();
      try {
        const r=MAP_ROWS.find(x=>x.control===control)!, entry=control.split("/")[0]!;
        const group=e.page.locator(`[data-insp-entry="${entry}"] [data-look-preset="${control}"] [data-look-control="chips"]`);
        const panel=async()=>{
          await e.open(entry,width); await e.tab("Style");
          await chooseElement(e.page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`),r.role);
          check("Open "+control,await group.count(),"one preset group offering "+label,await group.count()===1);
          await studioControl(group).reveal();
        };
        await panel(); await studioControl(group).pick(label); await e.save(); await panel();
        const picked=await group.locator('[data-look-chip][aria-pressed=true]').getAttribute("data-look-chip");
        const got=e.part(entry).look?.[r.role], want=(r.options as any)?.[stored];
        check("Reload "+label,[picked,got],"selected chip and existing look values",
          picked===label && want && Object.keys(want).length && Object.keys(want).every(k=>lookKeyOffered(r.role,k) && got?.[k]===want[k]));
        const faults=await judge(e.page,{root:".studio-cell-inspector",panelSpacing:true});
        check("Inspect "+label,faults,"CMS design",!faults.length);
      }finally{await e.stop();}
    },115000);
  });
}
