import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { registerDynamicLanes, __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

it("Show it as names MAR for a Goal date from More formats", () => {
  __resetDynamicRegistryForTests();
  try {
    registerDynamicLanes([{register:registerL1StudioGroups}]);
    const js = dynInspectorGroups().find(g=>g.key==="vars")!.v2Script!;
    const document = miniDocument("<div id='row'></div>"), row=document.getElementById("row")!;
    const declarations = js.match(/var (formats|formatControls) = .*?;\n/g)!.join("\n");
    runInNewContext(declarations + js.slice(js.indexOf("function combination("),js.indexOf("function render()",js.indexOf("function fillRow("))) +
      'fillRow(row,{var:"answer:goal_date",format:"date_month_caps"},{label:"Goal date",valueType:"date"});',
      {document,row,view:{widgetControl:true},formatId:(id:string)=>id,fillWords(){}});
    expect(row.querySelector("select")!.value).toBe("date_month_caps");
    expect(row.querySelector('[aria-label="Show it as"] [aria-pressed="true"]')?.textContent).toBe("MAR");
  } finally { __resetDynamicRegistryForTests(); }
});

for (const width of [390,1280]) it.runIf(process.env.B29_BROWSER==="1")("Today shows MAR and Event plan lines up with Add event at "+width, async () => {
  const {newStage} = await import("./helpers/dyn-t156-title");
  const {add,format,place,scope,settings,start} = await import("./helpers/dyn-t326-values");
  const s = await newStage();
  try {
    const p = await start(s,width,await place(s),"Text");
    await add(p,"Text","Today");
    await format(p,"Text");
    const area = settings(p).first();
    await area.getByText("More formats",{exact:true}).click();
    await area.locator("select").first().selectOption({label:"MAR"});
    expect(await area.locator('[aria-label="Show it as"] [aria-pressed=true]').innerText()).toBe("MAR");
    const panel = scope(p,"Text");
    await panel.locator('[data-insp-group$="/content/after"] > summary').click();
    const links = panel.locator("[data-m08-plan-links]");
    const plan = links.getByText("Event plan ›",{exact:true});
    await plan.waitFor();
    const y = await links.locator("a").evaluateAll((els:any[])=>els.map(e=>{const b=e.getBoundingClientRect();return b.top+b.height/2;}));
    expect(Math.abs(y[1]!-y[0]!)).toBeLessThanOrEqual(1);
  } finally { await s.close(); }
},60000);
