import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe,it } from "vitest";
import { check,widths } from "./helpers/dyn-t466-capture";
import { mission,read,tool } from "./helpers/dyn-t466-walk";

// Use the verified local replay receipts and real screenshots consumed by the
// mission's competitor-compare. Its capture validator checks saved section IDs,
// actions, uppercase source and rendered title, five tracks and label geometry.
const dir=process.env.T466_K4 || join(mission,"tmp/k4");
const pages=["mb16","mb23","mb40","bb54","bb55","bb56"];
const groups=[...pages,"title","progress"];
type Score={key:string; state:string; within:boolean; pct:number; bigCells:number};
type Result={
  groups:Record<string,{within:boolean;widths:Record<number,{within:boolean;scores:Score[];interactions:{key:string;ok:boolean}[]}>}>;
  total:number; comp_within:number; blocked:{group:string;width?:number;reason:string}[];
};
function input(name:string) {
  const path=join(dir,name);
  if(!existsSync(path))throw new Error("replay K4 | saw no "+name+" | expected conductor evidence in "+dir);
  return read(path);
}
let comparing:Promise<Result>|undefined;
function report():Promise<Result> {
  if(!comparing) {
    const pass=input("pages/pass.json"),resolutions=input("evidence-resolutions.json");
    input("capture/competitor-captures.json");
    comparing=tool("measure/competitor-compare").compare(pass,join(dir,"capture"),resolutions);
  }
  return comparing!;
}
function verify(r:Result,w:number,names:string[]) {
  const failed:string[]=[];
  for(const name of names) {
    const row=r.groups[name]?.widths[w];
    if(!row?.within||!row.scores.length||!row.interactions.length||row.interactions.some(a=>!a.ok))failed.push(name+" incomplete");
    for(const score of row?.scores||[]) if(!score.within||!(score.pct<=0.2&&score.bigCells<=12))
      failed.push(score.key+" "+score.state+" "+score.pct+"%/"+score.bigCells);
    if(name==="mb23")for(const key of ["mb23","mb24","mb25","mb26"])
      if(!row?.scores.some(s=>s.key===key))failed.push(key+" missing");
  }
  const blockers=r.blocked.filter(b=>names.includes(b.group)&&(!b.width||b.width===w));
  check("measure "+names.join(",")+" "+w,[failed.slice(0,4),blockers.slice(0,1)],"all frames ≤0.2%, largest patch ≤12, all interactions pass",!failed.length&&!blockers.length);
}
describe("piece 5",()=>{
  for(const w of widths) {
    it(`T466.1-13 P10:HO-197 K4 eight comparisons at each width ${w}`,async()=>{
      const r=await report();
      for(const width of widths)verify(r,width,groups);
      check("count groups passing both widths",groups.filter(g=>r.groups[g]?.within).length,8);
    });
    it(`T466.1-20 P10:FL-8 six pages, uppercase title, five segments and one centred label ${w}`,async()=>{
      verify(await report(),w,groups);
    });
    it(`T466.1-21 P10:SS-S8-09 compare country, review popups, scratch and paywall ${w}`,async()=>{
      verify(await report(),w,["bb54","mb23","bb56","bb55"]);
    });
    it(`T466.1-22 P10:ST-092 verified local replay, capture and compare ${w}`,async()=>{
      const r=await report();
      check("replay and compare K4 total/within/blocked",[r.total,r.comp_within,r.blocked.length],[8,8,0]);
      verify(r,w,groups);
    });
    it(`T466.1-23 P10:TR-058 K4-Z handoff, prerequisites and evidence ${w}`,async()=>{
      const pass=input("pages/pass.json");
      check("assemble K4-Z",[pass.creations.length,pass.links.prerequisites.length,pass.missingEvidence.length],[16,29,5]);
      const handoff=Object.keys(pass.handoff.localIds);
      const registry=input("evidence-resolutions.json").registry||input("capture/verified-registry.json");
      const ids=handoff.map(key=>registry.ids[key]).filter(r=>r?.verified&&r.id).map(r=>r.id);
      check("verify W3 saved section handoff",[handoff.length,new Set(ids).size],[16,16]);
      const r=await report();
      check("resolve K4 evidence and dependencies",r.blocked.slice(0,2),[]);
      verify(r,w,groups);
    });
  }
});
