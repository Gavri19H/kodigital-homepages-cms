import type { Words } from "./dyn-t239";

// Fixed locations in the sweep fixture. The key for a look-panel preset
// differs from the inspector's height/width key, even on the same screen.
type Panel={tabs:string[];buttons:0|1|2;places:Record<string,string[]>};
const four=["Content","Style","Animation","Show when"];
const beside="side-by-side-with-the-next-part", row="when-it-sits-in-a-row-with-other-parts";
const pin="stick-to-the-screen", phones="on-phones", tap="can-be-tapped";
const basics=["text.smoothing","size.box_sizing","size.basis",beside,"look-for-the-whole-funnel"];
const standard=[...basics,beside+"/keep"]; // third choice in the same setting
const inspector=["height","width"], look=["size.height","size.width"];
const style=(...extra:string[]):Panel=>({tabs:four,buttons:2,places:{Style:[...standard,...extra]}});
const height=style("height"), both=style(...inspector), field=style(...look,row);
const cards=style("size.height","width",row,phones);
const fixed:Panel={tabs:four,buttons:2,places:{Style:[...basics,"height"]}};
const view:Panel={tabs:four,buttons:2,places:{}};
const older:Panel={tabs:["Content","Show when"],buttons:0,places:{}};
const panels:Record<string,Panel>={
  "part-headline":both, "part-group":style("height",phones,pin), "part-date":field,
  "part-button":{tabs:four,buttons:2,places:{Content:[tap],Style:[...standard,"height","width/default","position"]}},
  "part-choice":style(...inspector,phones,row), "part-picture-answers":cards, "part-multi-select":cards, "part-yes-no":height,
  "part-dropdown":style(...inspector,row), "part-number":style("width","size.height",row), "part-slider":both, "part-email":field,
  "part-phone":field, "part-name":field, "part-zip":field,
  "part-address":{tabs:four,buttons:2,places:{Style:[...standard,...look,row,"layout-of-the-boxes"],Animation:["when-the-lookup-fills-the-boxes"]}},
  "part-free-text":field, "part-amount":field, "part-car":style(...inspector,row), "part-tick-box":height,
  "part-question-group":height, "part-contact":height, "part-subheadline":both, "part-text":both,
  "part-highlight":height, "part-picture":both, "part-beforeafter":height, "part-table":height,
  "part-divider":style(), "part-iconlist":height, "part-trust":height, "part-legal":height,
  "part-card":{...style("height",pin),buttons:1}, "part-columns":style("height",phones,pin),
  "part-grid":style("height",pin), "part-slides":height,
  "part-foldout":height, "part-sticky":style("height","stick-to"), "part-loading-steps":height, "part-ring-loader":height,
  "part-line-chart":style(), "part-bars-chart":height, "part-cycle":height, "part-scale":height,
  "part-rating":height, "part-reviews":height, "part-timer":height, "part-in-page-progress":height,
  "part-scratch":height, "part-plan-stages":height, "part-story":height, "part-get-app":fixed,
  "part-answers-table":{tabs:["Content"],buttons:0,places:{}},
  "part-answer-toast":view, "part-popup":view, "part-exit-offer":view, "part-create-account":view,
  "part-plan-cards":fixed, "part-addon-offer":height, "part-checkout":fixed,
  step:older, badge:older, Section:{tabs:["Content","Timing","Show when"],buttons:0,places:{Timing:[tap]}}
};

export function placeFaults(part:string,seen:string[],buttons:string[],all:Map<string,Words>){
  const expected=panels[part];
  if(!expected)return ["MORE "+part+" panel (no table entry)"];
  const faults:string[]=[];
  function compare(want:string[],got:string[]){
    const left=[...got];
    for(const key of want){
      const i=left.indexOf(key);
      if(i<0)faults.push("MISSING "+part+" "+key);
      else left.splice(i,1);
    }
    for(const key of left)faults.push("MORE "+part+" "+key);
  }
  compare(expected.tabs.map(t=>t+" tab"),seen.map(t=>t+" tab"));
  if(!faults.length&&seen.join()!==expected.tabs.join()){
    const i=seen.findIndex((t,i)=>expected.tabs[i]!==t);
    faults.push("MISSING "+part+" "+expected.tabs[i]+" tab at "+(i+1)+", saw "+seen.join(", "));
  }
  const button=(s:string)=>"Style "+s;
  compare(["Use theme","Use for funnel"].slice(0,expected.buttons).map(button),buttons.map(button));
  const location=(tab:string,key:string)=>tab+" "+key+([...inspector,...look].includes(key)?" Custom":"");
  const want=Object.entries(expected.places).flatMap(([tab,keys])=>keys.map(k=>location(tab,k)));
  const got:string[]=[];
  for(const [tab,items] of all){
    const places=new Map<string,Words>();
    for(const item of items){
      const id=item.instance+" "+item.place;
      const here=places.get(id)??[];
      here.push(item);places.set(id,here);
    }
    for(const here of places.values()){
      const path=here[0]!.place;
      const key=path.split("/").at(-1)!;
      const choices=here.filter(x=>x.kind==="option"||x.kind==="button");
      const add=(k:string)=>got.push(location(tab,k));
      if([...basics,row,phones,pin,"stick-to",tap,"layout-of-the-boxes","when-the-lookup-fills-the-boxes"].includes(key)){
        add(key);
        if(key===beside&&choices.length>=3)add(key+"/keep");
      }
      if(path==="part-button/style/width")add("width/default");
      if(path==="part-button/style/position")add("position");
      if([...inspector,...look].includes(key)){
        for(const x of choices)if(x.word==="Custom"||custom.includes(x.word)||custom.includes(x.title)||x.custom)add(key);
      }
    }
  }
  compare(want,got);
  return faults;
}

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
      if([...inspector,...look].includes(key)&&panels[part]?.places[tab]?.includes(key)){
        targets.push("Custom");
        for(const x of choices)if(custom.includes(x.word))faults.push(tab+" "+place+" "+x.kind+" still says "+x.word);
      }
      if((targets.includes("Yes")||targets.includes("Side by side"))&&has("Keep side by side"))faults.push(tab+" "+place+" still says Keep side by side");
      if(targets.includes("Yes")||targets.includes("Custom"))faults.push(...titleFaults(choices));
      for(const want of new Set(targets)){
        if(want==="Keep on phones"&&!panels[part]?.places[tab]?.includes(beside+"/keep"))continue;
        const here=["Starting width","Size includes"].includes(want)?items:choices;
        if(!here.some(x=>x.word===want&&!x.cut))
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
