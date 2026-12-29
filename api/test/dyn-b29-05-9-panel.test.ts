import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";

it("Adjust position says across, down and which devices move", () => {
  const method = inspectorClientScript().match(/positionText: (function \(move, phones\) \{[\s\S]*?\n    \})/)![1];
  const say = runInNewContext("("+method+")");
  expect(say({x:8,y:4},true)).toBe("8px across, 4px down · Phones too");
  expect(say({x:8,y:4},false)).toBe("8px across, 4px down · Desktop only");
});

for(const width of [390,1280]) {
  it.runIf(process.env.B29_BROWSER==="1")("Multi-select folds emojis and leaves 9px above Answer height at "+width,async()=>{
    const {alone}=await import("./helpers/dyn-t335-same");
    const {openEditor,vis}=await import("./helpers/dyn-t308-page");
    const {settle}=await import("./helpers/dyn-t308-pieces");
    await alone("part-multi-select",async(w,one)=>{
      const p=await openEditor(w.s,one,width);
      await p.locator('[data-outline-qid="'+one.q+'"] [data-outline-row]').first().evaluate((el:any)=>el.click());
      await vis(p,'[data-insp-tab-btn="Content"]').first().click();
      await settle(p);
      const tiles=vis(p,".lg-choice-emoji-palette");
      expect(await tiles.count()).toBe(0);
      await vis(p,"[data-emoji-picker]").first().click();
      expect(await tiles.locator("[data-choice-emoji]").count()).toBe(16);
      await p.keyboard.press("Escape");
      expect(await tiles.count()).toBe(0);
      await vis(p,'[data-insp-tab-btn="Style"]').first().click();
      await settle(p);
      const height=vis(p,'[data-insp-tab=Style]').getByText("Answer height",{exact:true}).filter({visible:true}).first();
      const gap=await height.evaluate((el:any)=>{
        const top=el.getBoundingClientRect().top;
        const above=Array.from<any>(el.closest("[data-insp-tab]").querySelectorAll("button,select,[role=group],[data-choice-bar]"))
          .filter(n=>n.checkVisibility()).map(n=>n.getBoundingClientRect().bottom).filter(b=>b<=top);
        return Math.round(top-Math.max(...above));
      });
      expect(gap).toBe(9);
    });
  },90000);
}
