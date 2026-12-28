import { describe } from "vitest";
import { themes, section, group, widths, col, lib, mixed } from "./helpers/dyn-t364-c";
import { panel } from "./helpers/dyn-t226-page";
import { longest, fillAll } from "./helpers/dyn-t364-d";
import { check, dot, settle, phone } from "./helpers/dyn-t364-c";
import { reload, quiet, places, js } from "./helpers/dyn-t121-themes";
import type { Page } from "playwright";

async function settings(page: Page) {
  const root=page.locator(col);
  await fillAll(root);
  // The colour pickers are menus rather than native selects. Keep the
  // funnel picker closed so the settings still belong to this funnel.
  const colours=root.locator("summary.lg-pick-box").filter({visible:true,hasText:/^\s*Base design\s*$/});
  for(let i=await colours.count()-1;i>=0;i--) {
    if(i>=await colours.count()) continue;
    await js(page,"T121.forget(); T121.old()");
    await colours.nth(i).evaluate((e:any)=>e.click());
    await settle(page);
    await js(page,`(()=>{const t=T121;
      const choice=t.fresh(t.CLICK).find(e=>t.is(e,"Second button"));
      if(choice) choice.click();
      t.forget();
    })()`);
    await page.keyboard.press("Escape");
    await settle(page);
  }
}

for (const width of widths) describe(width+"px", () => {
  longest("panel-section", width, measure => section(width, async ({page}) => {
    const root=page.locator(panel).filter({visible:true}).first();
    await measure(root,async()=>{
      await page.locator("#lg-section-name").fill("W".repeat(120));
      await fillAll(root);
      const missing=await dot(page,true);
      check(!missing,"unsaved",missing);
    });
  }));
  for (const screen of ["themes-buttons","themes-phone"]) longest(screen, width, measure =>
    themes(width, async w => {
      const {page}=w;
      if(screen==="themes-buttons") {
        await group(page,"buttons");
        const root=page.locator(col);
        await measure(root,async()=>{
          await settings(page);
          await quiet(w);
          await places(page);
        });
        return;
      }
      const name="W".repeat(80), activity="Worldwide walking challenge", vertical="Business Loans";
      w.kit.database.prepare("UPDATE leadgen_sections SET section_name=?, activity=?, vertical=? WHERE public_id=?")
        .run(name,activity,vertical,w.sections.long!.public_id);
      await reload(w);
      const library=page.locator(lib);
      const frame=page.locator(phone);
      const both=library.locator("xpath=ancestor::*[.//iframe[@data-t121='frame']][1]");
      await measure(both,async()=>{
        await library.locator("select").first().selectOption({label:activity});
        await library.locator("select").last().selectOption({label:vertical});
        await library.locator("input[type=search]").fill(name);
        const match=library.getByText(name,{exact:true}).filter({visible:true}).first();
        await match.click();
        await quiet(w);
        await group(page,"buttons");
        await settings(page);
        await quiet(w);
        await frame.waitFor();
        await settle(page);
      });
    }, mixed, true));
});
