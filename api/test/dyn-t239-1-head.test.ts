import { describe, it } from "vitest";
import { appendFileSync, mkdirSync } from "node:fs";
import type { Page, Tab } from "./helpers/t39-stage";
import { check, settle, writes, toTop } from "./helpers/dyn-t239-pieces";
import { area, heading, lab, names, panel, picker, ready, lastSetting, shot, shotEnd, show, sizePicture, sweepParts, tabNames, tabs, two, unfoldAll, views, visible, inventory } from "./helpers/dyn-t239";
import { designTrial } from "./helpers/dyn-t239-design";
import { nameFaults, placeFaults } from "./helpers/dyn-t239-words";

const room=lab();
async function readRow(p:Page,style:boolean){
  if(style){
    const buttons=area(p).locator("button:visible").filter({hasText:/^\s*(Use for funnel|Use theme)\s*$/});
    if(await buttons.count()){
      await buttons.first().evaluate((b:any)=>b.scrollIntoView({block:"center",behavior:"instant"}));
      await settle(p);
    }
  }
  return area(p).evaluate((host:any,style)=>{
    const w=host.ownerDocument.defaultView, rect=host.getBoundingClientRect(), css=w.getComputedStyle(host);
    const left=rect.left+parseFloat(css.borderLeftWidth)+12,right=rect.right-parseFloat(css.borderRightWidth)-12;
    const drawn=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.offsetHeight;
    const errors:string[]=[];
    const items=[...host.querySelectorAll(style?"button":"[data-insp-tab-btn]")].filter(e=>drawn(e)&&(!style||["Use for funnel","Use theme"].includes(e.innerText.trim())));
    const rows=items.map(e=>{
      const c=w.getComputedStyle(e),r=e.getBoundingClientRect(),picked=e.getAttribute("aria-selected")==="true";
      const range=e.ownerDocument.createRange();range.selectNodeContents(e);
      const cut=e.scrollWidth>e.clientWidth+1||[...range.getClientRects()].some(b=>b.width&&(b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1));
      return {word:e.innerText.trim(),x:r.left,y:r.top,end:r.right,h:r.height,cut,picked,font:c.fontSize,weight:c.fontWeight,
        padding:c.padding,radius:c.borderRadius,bg:c.backgroundColor};
    });
    for(const [i,row] of rows.entries()){
      const prev=rows[i-1];
      if(row.weight!=="600"||row.font!==(style?"11.5px":"11px")||row.padding!==(style?"5px 12px":"3px 8px")||row.radius!==(style?"7px":"6px")||
        !style&&row.picked!==(row.bg==="rgb(234, 240, 246)") || row.cut||row.x<left-1||row.end>right+1||
        (prev&&(Math.abs(prev.y-row.y)>0.5||prev.h!==row.h||row.x<prev.end-.5||style&&Math.abs(row.x-prev.end-4)>.5))) errors.push(row.word);
    }
    if(!style&&(!rows.length||Math.abs(rows[0]!.x-left)>1||rows.filter(r=>r.picked).length!==1)) errors.push("first edge or pick");
    if(style&&rows.length&&right-rows.at(-1)!.end<7.99)errors.push("right space");
    return {left,right,errors,rows};
  },style);
}
for(const width of [390,1280]) describe(width+"px",()=>{
  // One pass through each part. Report every finding even if its first tab is wrong.
  for(let i=0;i<sweepParts.length;i+=4){
    const group=sweepParts.slice(i,i+4);
    it("T239.1 row 1 tabs · T239.1 row 2 buttons · T239.2 row 1 names "+group.join(", "),async()=>{
      const bad:unknown[]=[];
      let pictured=false;
      let previous:Tab|undefined;
      try{for(const part of group){
          const p:Tab=await room.pick(width,part,undefined,previous);
          previous=p;
          const seen=await tabNames(p);
          const all=new Map<string,Awaited<ReturnType<typeof inventory>>>();
          const findings=new Set<string>();
          const labels:string[]=[];
          for(const tab of seen){
            await show(p,tab);
            const row=await readRow(p,false);
            if(row.errors.length)findings.add("row 1 "+JSON.stringify(row));
            await unfoldAll(p); await toTop(visible(p,tabs).first());
            if(tab==="Style"){
              const buttons=await readRow(p,true);
              labels.push(...buttons.rows.map(r=>r.word));
              if(buttons.errors.length)findings.add("row 2 "+JSON.stringify(buttons));
            }
            if(!views.includes(part)){
              const words=await inventory(p);
              // Adapt only these names for the shared T239 vocabulary checks.
              if ((part==="part-button" && tab==="Content") || (part==="Section" && tab==="Timing")) {
                const valid=words.filter(w=>w.place.endsWith("/can-be-tapped")&&w.word==="Answers are valid");
                if(!valid.length||valid.some(w=>w.cut))findings.add("T152 expected whole Answers are valid");
                for(const choice of valid)choice.word="With valid answers";
              }
              if(part==="part-text"&&tab==="Style"){
                // T304: one control for each dimension. Count its px choice as
                // the custom option, retaining duplicate and clipping checks.
                for(const key of ["size.min_height","size.max_width"]){
                  const choices=words.filter(w=>w.place===key && w.word==="px" && ["button","option"].includes(w.kind));
                  if(choices.length!==1||choices.some(w=>w.cut))findings.add("T304 expected one whole px option for "+key);
                  // Preserve the actual wording for nameFaults. placeFaults uses
                  // the older dimension ids for its one-place count.
                  for(const choice of choices)choice.custom=true;
                }
              }
              all.set(tab,words);
              if(tab==="Style"&&!pictured&&nameFaults(part,new Map([[tab,words]])).some(f=>f.includes("Custom"))){
                await sizePicture(p,part);
                pictured=true;
              }
              if(process.env.DESIGN_PICS&&width===1280){
                mkdirSync(process.env.DESIGN_PICS,{recursive:true});
                appendFileSync(process.env.DESIGN_PICS+"/panel-words.jsonl",JSON.stringify({part,tab,words})+"\n");
              }
            }
          }
          const locations=new Map(all);
          if(part==="part-text")locations.set("Style",(all.get("Style")??[]).map(w=>{
            if(!w.custom)return w;
            if(w.place==="size.min_height")return {...w,place:"height"};
            if(w.place==="size.max_width")return {...w,place:"width"};
            return w;
          }));
          const differences=placeFaults(part,seen,labels,locations);
          if(!views.includes(part)) for(const what of nameFaults(part,all)) findings.add("T239.2 row 1 "+what);
          if(differences.length||findings.size)bad.push([...differences,...Array.from(findings,f=>part+" "+f)]);
      }}finally{await previous?.context().close()}
      check(!bad.length,"panel sweep",bad);
    },90000);
  }
  for(const same of [false,true])it("T239.1 row 3 Which funnel? "+(same?"one quote":"two quotes"),async()=>{
    const {p,funnels}=await two(room.s,width,same);
    try{
      const list=visible(p,picker+" select").first();
      const issues:unknown[]=[];
      for(const tab of await tabNames(p)){
        await show(p,tab);
        if(!await list.count()){issues.push([tab,"no list",await area(p).innerText()]);continue}
        const read=await list.evaluate((e:any,head)=>{
          const host=e.closest(".studio-cell-inspector"), w=e.ownerDocument.defaultView;
          const c=w.getComputedStyle(e), box=e.getBoundingClientRect(), panel=host.getBoundingClientRect(), side=w.getComputedStyle(host);
          const label=[...e.closest("[data-insp-funnel-pick]").querySelectorAll("*"),e.closest("[data-insp-funnel-pick]")]
            .find(el=>el.checkVisibility()&&[...el.childNodes].some(n=>n.nodeType===3&&n.data.trim()==="Which funnel?"));
          const l=label&&w.getComputedStyle(label),r=label?.getBoundingClientRect();
          const name=[...e.ownerDocument.querySelectorAll(head)].find(el=>el.checkVisibility());
          const words=[...e.options].map(o=>o.label);
          const measure=e.ownerDocument.createElement("canvas").getContext("2d");
          measure.font=c.font;
          const selected=e.selectedOptions[0]?.label;
          return {background:c.backgroundColor,font:c.fontSize,radius:c.borderRadius,border:c.border,words,selected,title:e.title,ellipsis:c.textOverflow,
            paddingTop:parseFloat(c.paddingTop),paddingBottom:parseFloat(c.paddingBottom),paddingLeft:parseFloat(c.paddingLeft),paddingRight:parseFloat(c.paddingRight),
            long:measure.measureText(selected).width>e.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight),
            labelSize:l?.fontSize,labelWeight:l?.fontWeight,labelColour:l?.color,gap:box.top-(r?.bottom??0),above:box.bottom<=name?.getBoundingClientRect().top,
            x:box.left-panel.left-parseFloat(side.borderLeftWidth),right:panel.right-box.right-parseFloat(side.borderRightWidth)};
        },heading);
        const wanted={above:true,labelSize:"10.5px",labelWeight:"600",labelColour:"rgb(107, 116, 134)",
          background:"rgb(255, 255, 255)",font:"11.5px",radius:"7px",border:"1px solid rgb(225, 230, 238)",title:read.selected};
        for(const key of Object.keys(wanted) as (keyof typeof wanted)[])
          if(read[key]!==wanted[key])issues.push([tab,key,"expected",wanted[key],"saw",read[key]]);
        const lengths={x:12,right:12,gap:3,paddingTop:6,paddingBottom:6,paddingLeft:8,paddingRight:24};
        for(const key of Object.keys(lengths) as (keyof typeof lengths)[]){
          const goal=lengths[key], delta=read[key]-goal;
          if(Math.abs(delta)>(key.startsWith("padding")?0:key==="gap"?.51:1))issues.push([tab,key,read[key],"expected",goal,"off by",delta,"px"]);
        }
        if(read.long&&read.ellipsis!=="ellipsis")issues.push([tab,"text overflow",read.ellipsis]);
        if(!names.includes(read.selected)||!names.every(n=>read.words.includes(n)))issues.push([tab,"names",read.words,"picked",read.selected]);
      }
      if(!same)await shot(p,"panel-head");
      if(await list.count()){
        const choice=await list.evaluate((e:any)=>[...e.options].find(o=>!o.selected&&!o.disabled&&o.value)?.value as string|undefined);
        check(choice&&funnels.includes(choice),"other funnel",await list.innerText());
        await Promise.all([p.waitForURL(u=>Array.from(u.searchParams.values()).includes(choice),{waitUntil:"load"}),list.selectOption(choice)]);
        await visible(p,ready).first().waitFor();await settle(p);
      }
      check(!writes(p).length,"no writes on switch",writes(p));
      check(!issues.length,"Which funnel? name, list and title",issues);
    }finally{await p.context().close()}
  },45000);
  it("T239.1 row 2 FULLEST Choice",async()=>{
    const {p}=await two(room.s,width,false,true);
    try{
      await show(p,"Style");await unfoldAll(p);await settle(p);
      await shot(p,"FULLEST",true);
      const inPicture=await area(p).evaluate((host:any)=>{
        const w=host.ownerDocument.defaultView, rect=host.getBoundingClientRect();
        return [...host.querySelectorAll("button")].filter(b=>b.checkVisibility()&&["Use for funnel","Use theme"].includes(b.innerText.trim()))
          .map(b=>b.getBoundingClientRect()).filter(b=>b.top>=Math.max(0,rect.top)-1&&b.bottom<=Math.min(w.innerHeight,rect.bottom)+1).length;
      });
      const before=await lastSetting(p);
      const end=await shotEnd(p,"FULLEST-end");
      check(!end.cut&&!end.shut.length&&end.name&&end.boxes.every(b=>b.left<=1),"FULLEST-end: the panel's last setting is wholly in sight",{before,end});
      await toTop(visible(p,tabs).first());
      const head=await readRow(p,false),buttons=await readRow(p,true);
      const choices=await visible(p,picker+" select").evaluateAll((els:any[])=>els.flatMap(e=>[...e.options].map(o=>o.label)));
      check(!head.errors.length&&!buttons.errors.length&&buttons.rows.length===2&&inPicture===2&&names.every(n=>choices.includes(n)),
        "Choice head and buttons",{inPicture,choices,head,buttons});
    }finally{await p.context().close()}
  },30000);
  it("Design Side panel panel-head "+width,async()=>{
    const {p}=await two(room.s,width);
    try{await designTrial(p,"panel-head",width)}finally{await p.context().close()}
  },60000);
});
