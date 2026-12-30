import type { Page } from "./t39-stage";
import { canvasWords, layout, look, wide } from "./dyn-t343d";
import { panel, tabNames, visible } from "./dyn-t239";
import { settle } from "./dyn-t239-pieces";
import { check } from "./dyn-t421-cases";

export async function design(p:Page, name:string, root=panel, fits=false, plant=false, ownRows="", twoStores:readonly string[]=[]) {
  await settle(p);
  const faults=await look(p,"t421-"+name,{root, fits, ...(root===panel ? {panelSpacing:true,ownList:"[data-insp-funnel-pick] select"}:{})},[],plant);
  // The five tabs belong to the funnel editor: only in the side panel of the section editor they are a fault.
  if(root!==panel) faults.splice(0,faults.length,...faults.filter(f=>!String(f).startsWith("Funnel editor: its tabs stand on this screen")));
  // A name that stands once in each row that opens isn't one setting in two places. The words are compared as twice() in cms-design.ts does.
  if(ownRows) for(const f of faults.slice()){
    const name=String(f).match(/^One place: (.+) stands there (\d+) times$/);
    if(name && await p.evaluate(`(() => { const rows=[...document.querySelectorAll(${JSON.stringify(root+" "+ownRows)})].filter(e=>e.checkVisibility()), at=e=>[...e.querySelectorAll("label,legend,summary,.form-label")].filter(x=>x.checkVisibility()&&[...x.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").toLowerCase().replace(/[^\\p{L}\\p{N} ]/gu,"").trim()===${JSON.stringify(name[1])}).length; const n=rows.map(at).filter(Boolean); return n.length===${name[2]}&&n.every(x=>x===1); })()`)) faults.splice(faults.indexOf(f),1);
  }
  // A name on two settings is one place each only if the case has just shown, by saving, that the two boxes store different things. A third place stays red.
  for(const name of twoStores){ const at=faults.indexOf("One place: "+name.toLowerCase()+" stands there 2 times"); if(at!==-1) faults.splice(at,1); }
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
  const funnel=visible(p,".lg-qtabs .lg-qgroup[role=tab]");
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
