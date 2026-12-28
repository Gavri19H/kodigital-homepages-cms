import { describe } from "vitest";
import { widths, each, tab, check } from "./helpers/dyn-t364-b";
import { side } from "./helpers/dyn-t364-a";
import { arrange } from "./helpers/dyn-t331-pieces";
import { longest, fillAll, seedStyle } from "./helpers/dyn-t364-d";
import { dot, settle } from "./helpers/dyn-t364-b";

const screens = [
  ["panel-animation", "car", "Animation"],
  ["panel-style", "button", "Style"],
  ["panel-beside", "address", "Style"],
  ["panel-address-animation", "address", "Animation"],
  ["panel-names-address", "address", "Style"],
  ["panel-text", "text", "Content"]
] as const;

for (const width of widths) describe(width+"px", () => {
  for (const [screen, part, name] of screens) longest(screen, width, measure =>
    each([part], width, async r => {
      check(await tab(r,name), name, part);
      const panel=side(r);
      await measure(panel,async()=>{
        if(name==="Style") await seedStyle(r);
        if(part==="car" || part==="address") {
          await tab(r,"Content");
          const label=panel.locator('[data-insp-control$="/label"] :is(input,textarea), [data-insp-control$="/question-label"] :is(input,textarea), textarea[aria-label="Question"], input[aria-label="Question label"]').filter({visible:true}).first();
          if(await label.count()) {
            const max=await label.evaluate((e:any)=>e.maxLength);
            await label.fill("W".repeat(max>=0?max:120));
            await r.p.keyboard.press("Tab");
            await settle(r.p);
          }
          check(await tab(r,name), name, part);
        }
        const edits=await fillAll(panel);
        check(edits>0,"changed settings",await panel.innerText());
        const missing=await dot(r.p,true);
        check(!missing,"unsaved",missing);
      });
    }, (_,body) => {
      const item=body.content_json.components[1];
      if (part==="car" || part==="address") item.required=true;
      if (part==="button") item.props.label="W".repeat(120);
      if (part === "address") arrange(body,"pair",screen==="panel-names-address",true);
    }));
});
