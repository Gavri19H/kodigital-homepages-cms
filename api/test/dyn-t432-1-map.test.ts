import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { phaseKeys } from "../scripts/dyn-look/check7";
import { lookHeldControls, lookPanelKinds } from "../src/admin/leadgen/look-panel/model";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { ROLES, roleById } from "../src/public/leadgen/look/roles";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
import { exceptions, residual, entries, leaves, restored, widgets } from "./helpers/dyn-t432-start";

// I5 / S3-S5. Drive coverage from the inspector, not the rows that survived generation.
const universe = mapUniverse();
const ids = universe.map(u => u.control);
const byId = new Map(MAP_ROWS.map(r => [r.control, r]));
const separate = new Set(MAP_ROWS.filter(r=>!r.kind && keepsOwnSave(r)).map(r=>r.control));
const listed = (owner:string) => universe.filter(u=>entries[owner]?.includes(u.entry)).map(u=>u.control);
const reason = (r:MapRow) => !r.kind ? "empty kind" : r.kind;
const visual = (r:MapRow) => {
  if(r.kind!=="look") return reason(r);
  if(!r.look_kind || !roleById(r.role)?.elements.length || !r.look.length) return "no drawing role or keys";
  const bad = r.look.find(k => !lookKeyOffered(r.role,k));
  return bad && "key not offered "+r.role+"."+bad;
};
const classify = (r:MapRow) => {
  if(separate.has(r.control)) return;
  if(residual.has(r.control) || exceptions.has(r.control) || r.kind==="look") return visual(r);
  if((r.kind==="behaviour" || r.kind==="content") && r.why.trim()) return;
  return reason(r)+" without classification";
};
function check(group:Iterable<string>, inspect:(row:MapRow)=>string|undefined=visual){
  const problems:string[]=[];
  let count=0;
  for(const id of group){
    count++;
    const row=byId.get(id);
    const issue=!row?"missing":inspect(row);
    if(issue) problems.push(id+" "+issue);
  }
  if(!count || problems.length) throw Error(`Opened ${count} controls, saw ${problems.length} unresolved (${problems.slice(0,3).join(", ")}), expected one proven owner per control`);
}
describe("piece 1",()=>{
  it("T432.1-1 P05:OM-01 every catalogue control has one owner",()=>{
    if(byId.size!==MAP_ROWS.length || byId.size!==ids.length) throw Error(`Read ${MAP_ROWS.length} rows, expected one per control (${ids.length})`);
    check(ids,classify);
  });
  it("T432.1-2 P01:OM-02 I5 includes every map file in R-b",()=>{
    const suite=readFileSync(new URL("./dyn-look-i5-parity.test.ts",import.meta.url),"utf8");
    const fixed=/const RB_FILES[^=]*=\s*\[([^\]]*)\]/.exec(suite);
    const entries=new Set(universe.map(u=>u.entry));
    if(fixed && suite.includes("RB_FILES.includes(r.entry)")){
      const missing=[...entries].filter(e=>!fixed[1]!.includes('"'+e+'"') && !fixed[1]!.includes("'"+e+"'"));
      if(missing.length) throw Error(`Opened R-b, saw ${entries.size-missing.length} guarded entries, expected ${entries.size} including ${missing[0]}`);
    }
  });
  it("T432.1-3 P06:CRB-063 X20 stays reachable in the panel",()=>{
    const held=lookHeldControls(lookPanelKinds().map(k=>k.role));
    check(residual,r=>held.has(r.control)?"hidden by "+held.get(r.control)!.role:undefined);
  });
  // The live-use subset of HO-110 needs the live census. Check every local candidate for a resolvable binding.
  it("T432.1-4 P05:HO-110 page and animation candidates",()=>{
    check(universe.filter(u=>u.tab==="Animation" || u.entry==="screen-settings" || u.entry==="theme-frame").map(u=>u.control),
      r=>classify(r) || (r.kind==="look" && !(r.binding.path || r.binding.owns?.length || r.binding.valueMap.some(v=>v.path) || r.binding.fields?.length)?"no storage path":undefined));
  });
  it("T432.1-5 P05:TR-061 S3 widgets",()=>check(widgets,classify));
  it("T432.1-6 P05:SS-S3-04 S3 parts, fonts and charts",()=>check(listed("S3"),classify));
  it("T432.1-7 P05:SS-S4-03 questions and part defaults",()=>check(listed("S4"),classify));
  it("T432.1-8 P05:HO-109 frame and overlay roles",()=>{
    for(const role of ["divider","footer_row","popup"]){
      if(!roleById(role)?.elements.length || !MAP_ROWS.some(r=>r.role===role && r.kind==="look"))
        throw Error("Opened S5, no mapped element for "+role+", expected a drawing role");
    }
    check(listed("S5"),classify);
  });
  it("T432.1-9 P05:CAT-62 header, background and sheet transitions",()=>check(ids.filter(id=>id.startsWith("screen-settings/")),classify));
  it("T432.1-10 P05:SS-S5-04 all S5 controls",()=>check(listed("S5"),classify));
  it("T432.1-11 P05:ST-024 tick cells follow the drawing role and G1 has no holes",()=>{
    for(const role of ROLES){
      const cells=phaseKeys(role);
      for(const state of Object.keys(role.states??{})){
        const key="state."+state+".tick", offered=lookKeyOffered(role.id,key);
        if(offered!==cells.keys.includes(key) || offered && !role.elements.some(e=>e.tick))
          throw Error(`Opened Check 7, ${role.id} ${key} offered=${offered}, expected exactly the offered ticks to draw`);
      }
    }
    check(exceptions);
  });
  it("T432.1-12 P05:CT-X57 every START allowance resolves",()=>check(exceptions));
  it("T432.1-13 P05:CP-V24 every theme group",()=>check(ids.filter(id=>id.startsWith("theme-")),classify));
  it("T432.1-14 P05:ST-178 old storage paths",()=>check(leaves));
  it("T432.1-15 P05:HO-066 each residual has a drawing element",()=>check(residual));
  it("T432.1-16 P05:TR-115 card colour and all residuals",()=>check(["part-card/style/text-colour-on-the-card",...residual]));
  it("T432.1-17 P05:TR-149 layout reversions including answers per row",()=>check(restored));
  it("T432.1-18 P05:HO-189 restored editor controls",()=>check([
    "number/underline-weight","dropdown/box-text-size","dropdown/box-text-weight","button/disabled-fill",
    "email/exact-box-height","free-text/box-fill","free-text/box-corner-radius","text/exact-size",
    "highlight/exact-number-size","addon-offer/badge-colour","addon-offer/badge-text-colour",
  ].map(pair=>"part-"+pair.replace("/","/style/"))));
});
