import { mergeLooks } from "../src/admin/leadgen/themes-handlers";
import { saveLooks } from "../src/public/leadgen/look/save";
import { it,expect } from "vitest";
import { checkLookKeys,validateLook } from "../src/public/leadgen/look/shape";

it.each(["theme","funnel"] as const)("Side by side is a part choice, refused on %s",scope=>{
  expect(validateLook({slot:{"place.row":"with_next"}},scope).map(x=>x.path)).toEqual(["slot.place.row"]);
  expect(validateLook({slot:{"place.row":"with_next"}},"part")).toEqual([]);
});
it("A refused Body size names the actual setting",()=>{
  const answer=checkLookKeys({body_text:{"text.size":-1}},"part");
  expect(answer.refused[0]).toMatchObject({role:"body_text",key:"text.size"});
});
it("Null look is refused without losing the reason",()=>{
  expect(checkLookKeys(null as never,"part").refused[0]?.reason).toMatch(/look/i);
});
it("Empty body style leaves the visitor defaults alone",()=>{
  expect(validateLook({body_text:{}},"part")).toEqual([]);
});

it("Width 300 and Maximum width 240 together refuse both real keys",async()=>{
  const result=saveLooks([{role:"input",targetId:"q_email",changes:{"size.width":"300px","size.max_width":240}}],{scope:"part",dryRun:true});
  expect(result.refused.map(x=>x.key).sort()).toEqual(["size.max_width","size.width"]);
  expect(result.refused[0]?.reason).toMatch(/Width or Maximum width/);
});
it("A saved row stays when changing just the text size to 22",async()=>{
  const prior={slot:{"place.row":"own"}},errors={};
  const update={...prior,body_text:{"text.size":22}};
  expect(mergeLooks(update,prior,"theme",errors)).toEqual(update);
  expect(errors).toEqual({});
});
