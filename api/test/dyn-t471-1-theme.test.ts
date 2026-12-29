import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { check, finish, report } from "./helpers/dyn-t471-check";

describe("piece 2",() => {
  it("T471.1-10 P10:R7-471 audit catalogue seeds and colour options",()=>{
    ensureDynamicRegistered();
    const errors:string[]=[];
    const parts=CATALOGUE.filter(e=>e.kind==="part" && !e.inside && !e.readOnly);
    check("list addable parts",parts.length,"nonempty catalogue",parts.length>0);
    for(const part of parts){
      const props=ADD_PART_TYPES[part.id]?.defaultProps;
      const foreign=JSON.stringify(props??{}).match(/#[a-f0-9]{6}\b|own_[a-f0-9]{6}|https?:\/\/|\bwalk[- ]?fit\b|\bwalk challenge\b|\blgs_[A-Z0-9]+/ig);
      report(errors,()=>check("add "+part.name+" with neutral defaults",foreign,null));
      for(const c of part.controls){
        if(!/colou?r|palette/i.test(JSON.stringify(c)))continue;
        const custom=JSON.stringify(c).match(/"t":"(?:hex|color-input)"|"(?:own_colour|custom_colour|allowCustom)":true/g);
        report(errors,()=>check("inspect "+part.name+" colour options",custom,null));
      }
    }
    finish(errors);
  });
});
