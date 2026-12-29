import { describe, it } from "vitest";
import { cases, check } from "./helpers/dyn-t460-cases";
import { TABLE } from "../src/admin/leadgen/looks-copy/adapt";
import { role } from "../src/public/leadgen/look/roles/answer_picture";
import shape from "../src/public/leadgen/look/shape.v2.json";
import { MAP_ROWS } from "../src/public/leadgen/look/map";

// Check the role inventory as well as the generic selector. A shared CSS rule alone
// cannot make a setting available on a part the role doesn't list.
describe("piece 5",()=>{
  for(const part of ["part-choice","part-multi-select","part-yes-no","part-tick-box"])
    it(cases[18]+" "+part+" media",()=>{
      const selectors=role.elements.filter(e=>e.part===part).map(e=>e.selector);
      const keys=MAP_ROWS.filter(r=>r.entry===part&&r.role==="answer_picture").flatMap(r=>r.look);
      check(selectors.some(s=>s.includes(".lg-l2-media"))&&keys.some(k=>k.startsWith("size."))&&keys.some(k=>k.startsWith("text.")),part+" Answer picture",{selectors,keys},".lg-l2-media with size and text mappings");
    });
  it(cases[21]+" paired size conversion",()=>{
    const pair=TABLE.props["picture.size"]!.conv("237x119");
    check(typeof pair!=="string"&&pair.some(([k,v])=>k==="size.width"&&v==="237px")&&pair.some(([k,v])=>k==="size.height"&&v==="119px"),"Copy 237x119",pair,"both dimensions from the picture");
  });
  it(cases[23]+" shape",()=>{
    check("size.aspect_ratio" in shape.values,"Open picture shape",Object.keys(shape.values).filter(k=>k.startsWith("size.")),"size.aspect_ratio");
  });
  for(const [n,key] of [[22,"place.bleed"],[22,"place.above_after"],[24,"size.width"]] as const)
    it(cases[n]+" "+key,()=>{
      const rows=MAP_ROWS.filter(r=>r.entry==="part-picture"&&r.role==="picture");
      check(rows.some(r=>r.look.some(k=>k===key||k.startsWith(key+"."))),"Picture look > "+key,rows.flatMap(r=>r.look),"a picture mapping for "+key);
    });
});
