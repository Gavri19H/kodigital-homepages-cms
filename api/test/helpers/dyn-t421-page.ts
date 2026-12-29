import type { Page } from "./t39-stage";
import { canvasWords, layout, look, wide } from "./dyn-t343d";
import { panel, tabNames, visible } from "./dyn-t239";
import { settle } from "./dyn-t239-pieces";
import { check } from "./dyn-t421-cases";

export async function design(p:Page, name:string, root=panel, fits=false, plant=false) {
  await settle(p);
  const faults=await look(p,"t421-"+name,{root, fits, ...(root===panel ? {panelSpacing:true,ownList:"[data-insp-funnel-pick] select"}:{})},[],plant);
  const over=await wide(p);
  if(over) faults.push(over);
  if(root===panel){
    const tabs=await tabNames(p), place=await layout(p);
    const allowed=tabs.includes("Timing") ? ["Content","Timing","Show when"] : ["Content","Style","Animation","Show when"];
    if(tabs.includes("Content") && tabs.join()!==allowed.filter(t=>tabs.includes(t)).join()) faults.push("tabs "+tabs);
    if(p.viewportSize()!.width===1280 && (place.layers[0]!>=place.canvas[0]! || place.canvas[0]!>=place.panel[0]!)) faults.push("Layout "+JSON.stringify(place));
    const extra=await canvasWords(p);
    if(extra.length) faults.push("Canvas "+extra.join(", "));
  }
  const funnel=visible(p,".lg-qtabs [role=tab]");
  if(await funnel.count()){
    const labels=(await funnel.allInnerTexts()).map(t=>t.trim());
    if(labels.join()!=="Screens,Look,Logic,Data,Launch") faults.push("Funnel tabs "+labels);
  }
  check("Inspect "+name, faults, "CMS design at "+p.viewportSize()!.width, !faults.length);
}

// Gather observations on one load. Each it reports only its own failure.
export async function record(errors:Map<number,string[]>, n:number, press:string, fn:()=>Promise<void>){
  try { await fn(); }
  catch(e){
    const message=(e instanceof Error?e.message:String(e)).split("\n")[0]!;
    errors.set(n,[...(errors.get(n)??[]), press+" → "+message]);
  }
}
export function result(errors:Map<number,string[]>,n:number){
  const bad=errors.get(n);
  if(bad?.length) throw new Error(bad.join(" | ").replace(/\s+/g," "));
}
