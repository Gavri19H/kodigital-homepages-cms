import { expect, it } from "vitest";

import { readDeleted } from "../src/admin/leadgen/dynamic/check/destinations";
import { levelFor } from "../src/admin/leadgen/dynamic/check/live";

it.each(["archived","deleted"])("Checks names Welcome and Gift for an %s pop-up", async status => {
  const {createDb,env}=await import("./helpers/x06-a2-sqlite");
  const db = createDb();
  try {
    if(status==="archived") db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json,display_mode,status) VALUES ('lgs_help','Help','quote_funnel','finance','Help','{}','popup','archived')").run();
    const screen = {section:"lgs_start",sectionName:"Welcome",nodes:[{type:"ContinueButton",question_id:"gift",props:{
      label:"Gift",dyn:{button_action:{do:"popup_open",popup:"lgs_help"}}
    }}]};
    const rows = await readDeleted({screens:[screen]} as any,env(db).DB);
    expect(rows.map(r=>r.message).join(" ")).toMatch(/Welcome.*Gift.*pop-up/i);
  } finally {db.close();}
},400000);

it("Checks marks old findings on a live funnel", () => {
  const row = {rule:"dead_end",level:"block",message:"Screen 1 has no way forward"} as const;
  expect(levelFor(row as any,true,null,null).message).toBe("Old finding on a live funnel: Screen 1 has no way forward");
},400000);

import {launchCheckScript} from "../src/admin/leadgen/quotes-tabs/check-list";
import {runInNewContext} from "node:vm";
import {miniDocument} from "./helpers/mini-dom";
it("Both unchecked price lines wrap in opened Checks",()=>{
  const doc=miniDocument("<body></body>");
  const row=runInNewContext(launchCheckScript.slice(launchCheckScript.indexOf("function checkMake"),launchCheckScript.indexOf("function checkFold"))+";checkRow",{document:doc,quotePublicId:"Spring"});
  for(const name of ["April","May"]){
    const said="Price "+name+" has not been checked yet (offer Summer)";
    expect(row({said,message:said,level:"warning",rule:"price",block:{code:"price"}}).hasAttribute("data-check-wrap")).toBe(true);
  }
},400000);
