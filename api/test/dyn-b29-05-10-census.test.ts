import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {...fs, readFileSync: vi.fn(fs.readFileSync)};
});
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";

const file = new URL("../scripts/dyn-look/map-gen/base-rows.json",import.meta.url);
const rows = JSON.parse(readFileSync(file,"utf8"));
it("The ten original controls name only properties their element draws",()=>{
  const controls = Object.keys(rows).filter(key=>rows[key].draws);
  expect(controls).toHaveLength(10);
  for(const id of controls){
    const row = MAP_ROWS.find(r=>r.control===id)!;
    if(!row.look.length) expect(row.draws,id).toEqual(rows[id].draws);
    for(const key of rows[id].draws) expect(lookKeyOffered(rows[id].role,key),id+" "+key).toBe(true);
  }
});
it("The generator refuses a row width on the Answer text size control",async()=>{
  const fs=await import("node:fs"), id="part-choice/style/answer-text-size";
  const real=(await vi.importActual<typeof import("node:fs")>("node:fs")).readFileSync;
  const read=vi.mocked(fs.readFileSync).mockImplementation(((path:any,options:any)=>
    String(path)===file.pathname ? JSON.stringify({...rows,[id]:{...rows[id],draws:["size.row_width"]}}) : real(path,options)) as typeof readFileSync);
  try { expect(generate(false).faults.join("\n")).toContain(id); } finally {read.mockRestore();}
},30000);
