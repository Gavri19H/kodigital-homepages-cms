import { expect,it } from "vitest";
import { partLookSheet } from "../src/public/leadgen/look/css";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { partLookRows } from "../src/public/leadgen/look/write-through";

const car={type:"DropdownQuestion",question_id:"q_make",props:{choice_source:"vehicle",vehicle_asks:"make"}};
it("Car Look offers Logo tiles, Buttons, Dropdown and List with circles",()=>{
  const row=partLookRows(car).find(r=>r.control==="part-car/style/look");
  expect(row?.kind).toBe("look");
  expect(row?.binding.valueMap.map(x=>x.option)).toEqual(["Logo tiles","Buttons","Dropdown","List with circles"]);
  expect(row?.options.dropdown).toEqual({"place.variant":"dropdown"});
});
it("Car Dropdown Small draws 300px around the vehicle list on both surfaces",()=>{
  const row=MAP_ROWS.find(r=>r.control==="part-car/style/width")!;
  expect(row.options.s).toEqual({"size.width":"300px"});
  const node={...car,look:{[row.role]:row.options.s}};
  for(const place of ["canvas","page"] as const){
    const css=partLookSheet("",[node],getFunnelDesign().breakpoints,{place});
    expect(css).toMatch(/\.lg-vehicle-dropdown[^{}]*\{[^}]*width:300px/);
  }
});

for(const width of [390,1280] as const) it.runIf(process.env.B29_BROWSER==="1")("Small vehicle dropdown at "+width,async()=>{
  const {startBoth,next}=await import("./helpers/dyn-look-editor-page");
  const both=await startBoth({cars:true});
  try{
    await both.stored([{...car,internal_field:"make",answer_type:"enum",props:{...car.props,label:"Make"},
      choices:[{label:"Toyota",value:"448",analytics_id:"448"},{label:"Honda",value:"474",analytics_id:"474"}],
      look:{answer_list:{"size.width":"300px"}}},next()]);
    for(const where of ["canvas","page"] as const){
      const seen=await both.measure(where,width,()=>{
        const el=(globalThis as any).document.querySelector(".lg-vehicle-dropdown");
        return el?.getBoundingClientRect().width || null;
      },undefined);
      expect(seen).toBeCloseTo(300,0);
    }
  }finally{await both.stop();}
},120000);
