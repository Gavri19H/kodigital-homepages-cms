import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
import { FLOW_MESSAGE } from "../src/admin/leadgen/dynamic/l12/flow-editor";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { shownTabs } from "../src/admin/leadgen/inspector/render";
import { panelPieces } from "../src/admin/leadgen/panel-pieces";
import { check, row } from "./helpers/dyn-t421-cases";

const source = (file:string) => readFileSync(new URL(file+".ts", import.meta.url),"utf8");
describe("piece 1", () => {
  it(row(11), () => {
    for (const file of ["fbc-3-30-phone-bindings", "fbc-3-38-question-group-contact-bindings"]) {
      const body = source("./"+file+".test").split('.getAttribute("data-insp-control")).sort()')[0]!;
      const title = body.slice(body.lastIndexOf("\nit")).split("=> {")[0]!.trim();
      check("Read "+file+" sorted binding check", title, "coverage without claiming order", /control/i.test(title) && !/in order|catalogue order|ordered/i.test(title));
    }
  });
  it(row(14), () => {
    const titles = source("./dyn-look-p05-item-breaks.test").split("\n").filter(l=>/it\.todo.*(R6A-17|R7-223)/.test(l));
    check("Read held item-breaks cases",titles,"both name accepted P05-R-03", titles.length===2 && titles.every(l=>/P05-R-03/.test(l) && !/owner decides/i.test(l)));
  });
  it(row(13)+" test link", () => {
    const say = runInNewContext(FLOW_MESSAGE+";flowMessage");
    const answer = say("valid",200,"No checkout in this funnel can show the selected offer");
    check("Force an unavailable offer",answer,"explain no compatible checkout and give a next step",/checkout/i.test(answer) && /choose|pick|add|change|open|switch|select another/i.test(answer));
  });
  for (const n of [2,6]) it(row(n)+" Content table", () => {
    const parts = n===2 ? ["addon-offer"] : "button picture-answers headline subheadline text picture card slides foldout sticky line-chart bars-chart rating plan-cards".split(" ");
    const wrong:string[]=[];
    for(const part of parts){
      const entry=CATALOGUE.find(x=>x.id==="part-"+part)!;
      const content=shownTabs(entry).find(t=>t.label==="Content")!.controls;
      const after=content.find(c=>c.id===entry.id+"/content/after")?.items??[];
      for(const c of after) if(c.tab!=="Action" && c.t!=="note" && !c.id.endsWith("/advanced")) wrong.push(c.id);
    }
    check("Open After",wrong,"only outcomes, with other settings before After",!wrong.length);
  });
  // A registry entry must contribute a selector to the shared sheet. A list in a comment cannot satisfy this.
  const places: [number,Record<string,RegExp>][]=[
    [22,{frame:/el-entry|el-row/,panel:/entry-fields/,connections:/connect|integration|conn-|draw-line/,flow:/flow|l12/,progress:/progress|step/}],
    [23,{frame:/el-unit|el-px|el-pixel|el-size/,panel:/look-control|part-px|insp-unit|part-pixel/,themes:/theme|th-size/,checkout:/checkout|wait|account/,timing:/timing|timeline/,popup:/popup|pop-up|speed/}],
    [24,{themes:/lg-fold/,progress:/progress/,templates:/tpl|template/,connections:/connect|integration|conn-/,events:/event/,settings:/settings/,rules:/rule/,flow:/flow|l12/,offers:/offer/,manager:/theme/}],
    [25,{frame:/el-sw/,panel:/studio-switches|insp-type=.?(toggle)|insp-toggle/,connections:/connect|integration|conn-/,settings:/settings/,rules:/rule/,offers:/offer/,picture:/picture|edge-to-edge/}],
  ];
  for (const [n,placesOf] of places) it(row(n)+" shared list",()=>{
    const selectors = panelPieces.replace(/\{[^}]*\}/g," ");
    const missing=Object.entries(placesOf).filter(([,pattern])=>!pattern.test(selectors)).map(([name])=>name);
    check("Read panel-pieces selectors",missing,"all named places represented in the shared sheet",!missing.length);
  });
});
