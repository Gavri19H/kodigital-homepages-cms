import { readdirSync, readFileSync } from "node:fs";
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
    // The server's own words (forceOfferWarning). Each piece must still stand in its code, so a new wording there turns this red.
    const none = "No checkout in this funnel can show the selected offer", noCheckout = ", so the link opens without forcing it.", fix = "choose the selected offer as the checkout source";
    const server = source("../src/admin/leadgen/dynamic/l8/test-link-handler");
    const gone = [`"${none}"`,`"${noCheckout}"`,`", so on" : "On"`,"${lead} “${screen.name}”, ${fixes.join(\" and \")}.",`"${fix}"`].filter(piece=>!server.includes(piece));
    check("Read the server's warning",gone,"the pieces of both forms",!gone.length);
    // A checkout that can't show the offer: its name and the repair reach the page unchanged.
    for (const lead of [none+", so on","On"]) {
      const sent = `${lead} “Sample checkout”, ${fix}.`, seen = say("valid",200,sent);
      check("Force an offer the checkout can't show",seen,sent,seen===sent);
    }
    // A funnel without any checkout.
    const seen = say("valid",200,none+noCheckout), wanted = "No checkout supports this offer. Add a checkout for it or choose another offer.";
    check("Force an offer without a checkout",seen,wanted,seen===wanted);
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
  // The pop-up's speed stands in a tab of the side panel: the line of that panel covers it (measured in dyn-t421-1-shared).
  const places: [number,Record<string,RegExp>][]=[
    [22,{frame:/el-entry|el-row/,panel:/entry-fields/,connections:/connect|integration|conn-|draw-line/,flow:/flow|l12/,progress:/progress|step/}],
    [23,{frame:/el-unit|el-px|el-pixel|el-size/,panel:/look-control|part-px|insp-unit|part-pixel/,themes:/theme|th-size/,checkout:/checkout|wait|account/,timing:/timing|timeline/,popup:/data-builder-studio\] :is\(\[data-insp-tab\]/}],
    [24,{themes:/lg-fold/,progress:/progress/,templates:/tpl|template/,connections:/connect|integration|conn-/,events:/event/,settings:/settings/,rules:/rule/,flow:/flow|l12/,offers:/offer/,manager:/theme/}],
    [25,{frame:/el-sw/,panel:/studio-switches|insp-type=.?(toggle)|insp-toggle/,connections:/connect|integration|conn-/,settings:/settings/,rules:/rule/,offers:/offer/,picture:/picture|edge-to-edge/}],
  ];
  // THE NAMES OF THE LISTS: each class, id and mark in them is made somewhere in src/admin. A selector, a comment and panel-pieces.ts itself don't make it.
  const admin=new URL("../src/admin/",import.meta.url), PIECES="leadgen/panel-pieces.ts";
  const code=(text:string)=>text.replace(/^\s*\/\*[\s\S]*?\*\//gm,"").replace(/(^|\s)\/\/.*$/gm,"");
  let all="";
  const made=()=>all||=(readdirSync(admin,{recursive:true}) as string[]).filter(f=>f.endsWith(".ts")&&f!==PIECES).map(f=>code(readFileSync(new URL(f,admin),"utf8"))).join("\n");
  const LISTS:Record<number,string[]>={22:["entry","entryLine"],23:["unit","numberPlaces"],24:["notFolds","foldPlaces"],25:["switches"]};
  // The page writes these two from the catalogue.
  const fromCatalogue:Record<string,()=>string[]>={"data-insp-entry":()=>CATALOGUE.map(e=>e.id),"data-insp-type":()=>CATALOGUE.flatMap(e=>e.controls.map(c=>c.t))};
  const nowhere=(name:string)=>{
    const [,attr,op,value]=name.match(/^\[([\w-]+)(?:([*^]?=)([\w-]+))?\]$/)??[];
    if(!new RegExp("(?<![.#\\[\\w-])"+(attr??name.slice(1))+"(?![\\w-])").test(made()))return true;
    if(!value)return false;
    const values=[...made().matchAll(new RegExp("(?<![\\[\\w-])"+attr+"(?:=\\\\?[\"']?|[\"'],\\s*[\"']|[\"']?:\\s*[\"'])([\\w-]+)","g"))].map(m=>m[1]!).concat(fromCatalogue[attr!]?.()??[]);
    return !values.some(v=>op==="="?v===value:op==="^="?v.startsWith(value):v.includes(value));
  };
  for (const [n,placesOf] of places) it(row(n)+" shared list",()=>{
    const selectors = panelPieces.replace(/\{[^}]*\}/g," ");
    const missing=Object.entries(placesOf).filter(([,pattern])=>!pattern.test(selectors)).map(([name])=>name);
    check("Read panel-pieces selectors",missing,"all named places represented in the shared sheet",!missing.length);
    const file=code(readFileSync(new URL(PIECES,admin),"utf8")), wrong:string[]=[];
    for(const list of LISTS[n]!){
      const text=file.match(new RegExp("const "+list+" = (\\[[\\s\\S]*?\\n\\]|.*);"))?.[1]??"";
      const names=[...new Set(text.replace(/\$\{\w+\}/g," ").match(/[.#][a-z][\w-]*|\[[a-z][\w-]*(?:[*^]?=[\w-]+)?\]/g))];
      wrong.push(...(names.length?names.filter(nowhere):["no names"]).map(name=>list+": "+name));
    }
    check("Look up each name of the lists in src/admin",wrong,"each is made there",!wrong.length);
  });
});
