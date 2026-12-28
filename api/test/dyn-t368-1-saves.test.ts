import { describe } from "vitest";
import { testRow } from "./helpers/dyn-t368-cases";
import { entry, open, screens, stageFor } from "./helpers/dyn-t368-page";
import { saveCase } from "./helpers/dyn-t368-save";

const actions=["refuse then retry","lose response then Save","save in second window","press twice","cancel leaving","duplicate and fork"];
for(const [i,width] of [390,1280].entries())for(const [j,k] of screens.entries()){
  describe("piece "+(21+i*7+j)+" "+k,()=>{
    const world=stageFor([entry(k)]);
    for(const [index,action] of actions.entries()) {
      const n=index+1;
      testRow(width,"T368-save-"+k.split("-")[0]+"-"+n,k+" "+action,async()=>{
        const v=await open(world(),k,width);
        try {await saveCase(v,n);}
        finally {v.wire.release();await v.close();}
      });
    }
  });
}
