import type { Words } from "./dyn-t239";

export const required:Record<string,Record<string,string[]>>={
  "part-button":{Content:["Can be tapped","With valid answers"],Style:["Fits the text","Design default","Stuck after scrolling"]},
  "part-address":{Style:["Street first"],Animation:["Fade","One by one"]},
  Section:{Timing:["Can be tapped","With valid answers"]},
};
const old=new Set(["Design default (up to 320 px when unpinned)","Stuck to the bottom after the first part scrolls away",
  "Bottom, after the first part scrolls away","When the answers on this screen are valid","Street, then city · state · ZIP",
  "Fill in one by one","Take out of the row","Antialiased","Box sizing","Basis",
  "Yes · up to 3","Yes (up to 3 in a row)","Keep side by side on phones"]);
export const hints:Record<string,string>={
  last:"Needs a part below",full:"The row is full (3 parts).",different:"In different rows. Leave one first.",
  outside:"Not in a row. Use Beside next part.",popup:"No pop-ups yet. Add one: Logic, Pop-ups."
};
const titles:Record<string,string>={Yes:"Yes (up to 3 in a row)","Keep on phones":"Keep side by side on phones",Custom:"Custom (drag the edge)"};
export function titleFaults(items:Words,reason?:string){
  const bad:string[]=[];
  for(const x of items){
    const title=titles[x.word];
    if(!title||!["button","option"].includes(x.kind))continue;
    const want=x.disabled?(x.word==="Custom"?"Canvas resizing is unavailable for this part.":reason):title;
    if(want&&x.title!==want)bad.push(x.place+" "+(x.disabled?"disabled ":"")+x.kind+" "+x.word+" expected title "+want+", saw "+JSON.stringify(x.title));
  }
  return bad;
}
const short:Record<string,string[]>={"side-by-side-with-the-next-part":["Yes","Keep on phones"],
  "when-it-sits-in-a-row-with-other-parts":["Leave the row"],"text.smoothing":["Thin"],
  "size.box_sizing":["Size includes"],"size.basis":["Starting width"]};
const custom=["Custom · drag edge","Custom (drag the edge)"];
export function nameFaults(part:string,all:Map<string,Words>){
  const faults:string[]=[];
  for(const tab of Object.keys(required[part]??{}))if(!all.has(tab))faults.push("missing "+tab);
  for(const [tab,words] of all){
    const byPlace=new Map<string,Words>();
    for(const item of words){
      const list=byPlace.get(item.place)??[];
      list.push(item);byPlace.set(item.place,list);
      if(old.has(item.word))faults.push(tab+" "+item.place+" still says "+item.word);
    }
    for(const [place,items] of byPlace){
      const key=place.split("/").at(-1)!;
      const choices=items.filter(x=>x.kind==="button"||x.kind==="option");
      const has=(name:string)=>items.some(x=>x.word===name);
      const targets=[...(short[key]??[])];
      if((["part-card","part-columns","part-grid","part-group"].includes(part)&&(key==="stick-to-the-screen"||has("Pin to screen")))||
        part==="part-sticky"&&(key==="stick-to"||has("Stick to")))targets.push("Bottom after scrolling");
      if(["part-columns","part-group"].includes(part)&&(key==="on-phones"||has("On phones")||
          !targets.includes("Yes")&&(has("Keep side by side")||has("Side by side"))))targets.push("Side by side");
      if((/(^|[.-])(height|width)$/.test(key)||has("Height")||has("Width"))&&choices.some(x=>custom.includes(x.word)||x.word==="Custom"||custom.includes(x.title))){
        targets.push("Custom");
        for(const x of choices)if(custom.includes(x.word))faults.push(tab+" "+place+" "+x.kind+" still says "+x.word);
      }
      if((targets.includes("Yes")||targets.includes("Side by side"))&&has("Keep side by side"))faults.push(tab+" "+place+" still says Keep side by side");
      if(targets.includes("Yes")||targets.includes("Custom"))faults.push(...titleFaults(choices));
      for(const want of new Set(targets)){
        if(want==="Keep on phones"&&["part-plan-cards","part-checkout","part-get-app"].includes(part)&&choices.every(x=>["No","Yes"].includes(x.word)))continue;
        const here=["Starting width","Size includes"].includes(want)?items:choices;
        if(!here.some(x=>x.word===want&&!x.cut)&&!(want==="Custom"&&here.some(x=>custom.includes(x.word))))
          faults.push(tab+" "+place+" expected whole "+want+", saw "+JSON.stringify(here.map(x=>x.word)));
      }
    }
    for(const name of required[part]?.[tab]??[]){
      const key=["Can be tapped","With valid answers"].includes(name)?"/can-be-tapped":name==="Street first"?"/layout-of-the-boxes":part==="part-address"?"/when-the-lookup-fills-the-boxes":
        name==="Stuck after scrolling"?"/position":"/width";
      const here=words.filter(x=>x.place.endsWith(key));
      const matches=here.filter(x=>x.word===name);
      if(!matches.length||matches.some(x=>x.cut))faults.push(JSON.stringify([tab,name,here.map(x=>x.word),words.filter(x=>x.word===name).map(x=>x.place)]));
    }
  }
  return faults.sort((a,b)=>Number(/size\.|text\.smoothing/.test(a))-Number(/size\.|text\.smoothing/.test(b)));
}
