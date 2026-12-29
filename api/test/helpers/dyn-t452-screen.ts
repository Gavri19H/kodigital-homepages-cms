import {expect} from "vitest";
import type { Page, Locator } from "playwright";
import { layout, look, canvasWords, wide, panel } from "./dyn-t343d";
import { settle } from "./dyn-t247-pieces";

export function check(press:string, seen:unknown, expected:unknown) {
  const brief = (v:unknown) => String(JSON.stringify(v)).replace(/\s+/g," ").slice(0,350);
  expect.soft(seen,press+" → saw "+brief(seen)+", expected "+brief(expected)).toEqual(expected);
}
export const focused = (l:Locator) => l.evaluateAll((es:any[])=>es.some(e=>e===e.ownerDocument.activeElement));
export const question = (p:Page) => p.locator('dialog:visible,[role=dialog]:visible,[role=alertdialog]:visible').last();
export const press = (p:Page, name:string) => p.getByRole("button",{name,exact:true}).filter({visible:true}).last();
export const named = (p:Page) => p.locator("#lg-section-name");
export const long = "Residential mortgage protection with an existing policy and additional family benefits";
export async function design(p:Page, name:string, region:string, state=true) {
  await settle(p);
  const bad = await look(p,name,{root:region, fits:region==="[data-t452-question]", panelSpacing:region===panel},[],state);
  const overflow = await wide(p);
  if(overflow) bad.push(overflow);
  if(state) {
    const positions = await layout(p);
    const order = ({layers,canvas,panel,bar}:typeof positions) => {
      if(![layers,canvas,panel,bar].every(x=>x.length===3)) return false;
      return p.viewportSize()!.width===390 ? new Set([layers[1],canvas[1],panel[1]]).size===3 :
        layers[0]!<canvas[0]! && canvas[0]!<panel[0]!;
    };
    if(!order(positions)) bad.push("Layout "+JSON.stringify(positions));
    const words = await canvasWords(p);
    if(words.length) bad.push("Canvas "+words.join(","));
    const tabs = await p.locator(panel).locator("[data-insp-tab-btn]:visible").allInnerTexts();
    const section = await p.locator(panel).locator("[data-insp-entry=section-settings]:visible").count();
    const screen = await p.locator(panel).locator("[data-insp-entry=screen-settings]:visible").count();
    const expected = screen ? "Look|Flow" : section ? "Content|Timing|Show when" : "Content|Style|Animation|Show when";
    if((section || tabs.length) && tabs.join("|")!==expected) bad.push("Side panel "+tabs.join("|"));
  }
  check("Design "+name,bad,[]);
}
export async function measureQuestion(p:Page, name:string) {
  const box = question(p);
  if(!await box.count()) return check("Open "+name+" → shared question",false,true);
  await box.evaluate((e:any)=>e.setAttribute("data-t452-question",""));
  await design(p,name,"[data-t452-question]");
}
