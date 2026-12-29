import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { startUnit } from "../src/public/leadgen/dynamic/l2/shared/units-math";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { themeLookSheet } from "../src/public/leadgen/look/css";

describe("piece 1", () => {
  it("T435.2-11 P01:R7-272 country unit initialization", () => {
    const src = readFileSync(new URL("../src/public/leadgen/dynamic/l2/client/units.ts", import.meta.url), "utf8");
    const wrong = [];
    if (/["']ready:country["']/.test(src)) wrong.push("still reads ready:country");
    if (!src.includes("ready:visitor_country") || !src.includes("navigator.language")) wrong.push("lost visitor or locale fallback");
    for (const [country, expected] of [["us", "b"], ["GB", "a"], [undefined, "a"]] as const)
      if (startUnit({ start: "country" }, country) !== expected) wrong.push(country + " expected " + expected);
    expect(wrong.join(", "), "Initialize by country using visitor country then locale only").toBe("");
  });

  it("T435.1-8 order:195 upcoming alone in panel and sheet", () => {
    const key = "state.upcoming.text_weight";
    const panel = lookPanelRole("progress_label").tabs.flatMap(t => t.keys.map(k => k.key));
    const sheet = themeLookSheet("#page", { saved: { progress_label: { [key]: 300 } } }, { desktopMin: "640px" });
    expect([panel.includes(key), /font-weight:\s*300/.test(sheet)].join("/"),
      "Choose upcoming weight 300 → panel offers it / stylesheet draws it").toBe("true/true");
  });
});

import { draw, segmented } from "./helpers/dyn-t435-steps";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, partLookRowsOf, planLookSave } from "./helpers/dyn-look-c1-count-up";
import { part } from "./helpers/dyn-look-p05-draw";

function requireMap(id:string, role?:string, key?:string) {
  const row=MAP_ROWS.find(r=>r.control===id);
  if (!row?.binding.kind || row.kind!=="look" || !row.look.length || (role && row.role!==role) || (key && !row.look.includes(key)))
    throw Error("Choose "+id+" → saw "+JSON.stringify([row?.binding.kind,row?.role,row?.look])+" expected bound "+(role??"role")+" "+(key??"look"));
  return row;
}
function roundTrip(entry:string, edits:[string,unknown][]) {
  let n=part(entry,1) as Record<string,any>;
  for(const [slug,value] of edits) {
    const id=entry+"/style/"+slug;
    const row=requireMap(id);
    const plan=planLookSave({scope:"part",targetId:"s",rows:MAP_ROWS,control:{id,value},
      current:{section:{content_json:{components:[n]}},nodePath:[0]}} as never);
    const body=lookSaveRequests(plan)[0]?.body as Record<string,any>;
    if(!body?.content_json) throw Error("Choose "+id+" → no section save for "+value);
    n=JSON.parse(JSON.stringify(body.content_json.components[0]));
    if(!row.look.some(k=>n.look?.[row.role]?.[k]!=null)) throw Error("Choose "+id+" → missing "+row.look+" in saved "+row.role);
  }
  return markupRecord(n,n.look,partLookRowsOf(n));
}
describe("piece 1",()=>{
  it("T435.1-1 P01:CRA-065 forward and back",async()=>{
    const s=await draw(segmented);
    for(const [screen,want] of [["a","100"],["c","110"],["a","100"]] as const) {
      s.enter(screen);
      const flags=["track","fill","label"].map(k=>s.host.querySelectorAll("[data-lg-progress-"+k+"]").map(e=>Number(e.hasAttribute("data-lg-step-on"))).join(""));
      expect(flags.join("/"),"Enter "+screen+" → track/fill/label picked flags").toBe([want,want,want].join("/"));
    }
  });
  it("T435.1-2 P05:ST-133 six look values survive",()=>{
    requireMap("part-in-page-progress/style/look","progress_track","place.variant");
    for(const v of ["numbered","filled_circles","dots","bar","segments","down_page"])
      expect(roundTrip("part-in-page-progress",[["look",v]]).props.look,"Choose "+v+" → player look").toBe(v);
  });
  it("T435.1-5 P06:ST-127 row gap",()=>{requireMap("theme-progress/style/segment-gap","progress_row","place.gap");});
  it("T435.1-6 P06:ST-215 four segment bindings",()=>{
    for(const slug of ["step-look","segment-gap","segment-corners","step-labels"]) requireMap("theme-progress/style/"+slug);
  });
  it("T435.1-7 P06:CP-E60 segment geometry",()=>{
    for(const entry of ["part-bars-chart","part-scale"]){
      requireMap(entry+"/style/segment-gap",undefined,"place.gap");
      requireMap(entry+"/style/segment-corners");
    }
    requireMap("theme-progress/style/step-labels","progress_label");
  });
  it("T435.2-12 order:54 box fill and exact radius together",()=>{
    requireMap("part-free-text/style/box-fill","input","box.fill.colour");
    const out=roundTrip("part-free-text",[["box-fill","own_2244aa"],["box-corner-radius",7]]);
    const f=out.props.dyn.field_appearance;
    expect([f.box_fill,f.box_radius].join("/"),"Pick blue and 7px → player").toBe("own_2244aa/7");
  });
  it("T435.2-13 P05:OL-38 frame locations",()=>{
    const row=requireMap("theme-progress/look/position","progress_row","place.region");
    for(const v of ["above_unit","in_card"]) expect((row.options as any)[v]["place.region"],"Choose phone position "+v).toBe(v);
  });
});
