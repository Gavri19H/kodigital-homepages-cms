import { afterAll, describe, it } from "vitest";
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { behaviourProbe } from "./helpers/dyn-look-behaviour-probe";
import { isMapped, judge, openAsold } from "./helpers/dyn-look-p05-asold";
import { lookWriterDeclarations } from "./helpers/dyn-t432-writers";
import { residual, exceptions } from "./helpers/dyn-t432-start";

// Both finished probes draw the two widths internally. A piece owns its browser and all its fixtures.
const entries=[...new Set(mapUniverse().map(u=>u.entry))].sort();
const limit=210_000;
for(let i=0;i<entries.length;i+=5) describe("piece "+(5+i/5),()=>{
  const batch=entries.slice(i,i+5);
  it("T432.1-2 P01:OM-02 R-b "+batch.join(", ")+" 390 1280",async()=>{
    const rows=MAP_ROWS.filter(r=>batch.includes(r.entry) && r.kind==="behaviour");
    for(const entry of batch) if(!MAP_ROWS.some(r=>r.entry===entry)) throw Error("Opened "+entry+", expected catalogue rows, found none");
    if(!rows.length) return;
    const runner=await behaviourProbe(lookWriterDeclarations());
    try {
      const result=await runner.probe(rows);
      const faults=[...result.noise];
      for(const r of rows){
        const answer=result.rows.find(a=>a.control===r.control);
        const change=answer?.changes.find(c=>c.property!=="element count");
        for(const c of answer?.changes??[]) console.log("G5A change: "+r.control+" "+c.option+" "+c.property+" "+c.before+" -> "+c.after);
        if(answer?.unprobed) console.log("G5A not probed: "+r.control+" ("+answer.unprobed+")");
        else if(!answer || !answer.writes) faults.push(r.control+" no writes");
        else if(change && !["theme-progress/look/stays-on-top-while-scrolling","theme-progress/look/track-same-colour-as-chart-colours-track","theme-progress/style/style","part-button/style/position","theme-header/header/header-stays-on-top-while-scrolling"].includes(r.control))
          faults.push(`${r.control} ${change.option} changed ${change.property} ${change.before} → ${change.after} at ${change.where}`);
      }
      if(faults.length) throw Error("Pressed behaviour controls, saw "+faults.join(", ")+", expected all writes measured and no look change");
    } finally { await runner.close(); }
  },limit);
});

const checks=[
  ["T432.1-9 P05:CAT-62",/^screen-settings\/look\/(header|logo|logo-alignment|back-button|background|sheet-font|backdrop-fade|sheet-slides-up|sheet-slides-down)$/],
  ["T432.2-23 P02:ST-074",/^part-text\/style\/exact-size$/],
  ["T432.2-24 P02:ST-075",/^part-text\/style\/weight$/],
  ["T432.2-19 order:6",/^part-card\/style\/corners$/],
  ["T432.2-25 order:224",/^part-date\/style\/width$/],
] as const;
const targets=[...new Set([...residual,...exceptions,...MAP_ROWS.filter(r=>checks.some(([,re])=>re.test(r.control))).map(r=>r.control)])].sort();
// The list of pieces must be stable when mappings land. Keep related controls together.
for(let i=0;i<targets.length;i+=6) describe("piece "+(5+Math.ceil(entries.length/5)+i/6),()=>{
  const batch=targets.slice(i,i+6);
  let opened:ReturnType<typeof openAsold>|undefined;
  afterAll(async()=>{ if(opened) await (await opened).close(); });
  const title=checks.find(([,re])=>batch.some(id=>re.test(id)))?.[0]??"T432.1-17 P05:TR-149";
  it(title+" old fields, saved look and editor "+batch[0]+" 390 1280",async()=>{
    const rows=MAP_ROWS.filter(r=>batch.includes(r.control) && isMapped(r));
    const faults:string[]=[];
    for(const id of batch) if(!rows.some(r=>r.control===id)) console.log("G5A not linked: "+id);
    if(rows.length){
      const runner=await (opened??=openAsold());
      const results=await runner.prove(rows);
      faults.push(...judge(results,{carried:()=>false,final:true}).faults);
      const edits=await runner.editorLeg(rows);
      for(const r of rows){
        const edit=edits.find(e=>e.control===r.control);
        if(!edit || !results.some(e=>e.control===r.control)) faults.push("no comparison for "+r.control);
        else faults.push(...edit.faults.map(f=>r.control+" "+f));
      }
    }
    if(faults.length) throw Error("Pressed "+batch.length+" old settings, saw "+faults.join(", ")+", expected matching draws and saved editor values");
  },limit);
});
