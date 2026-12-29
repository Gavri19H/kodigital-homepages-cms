import {describe,it,beforeAll,afterAll} from "vitest";
import {editor} from "./helpers/t41-stage";
import {world, type Obj, type World, phone} from "./helpers/dyn-t226-page";
import {setup} from "./helpers/dyn-t309-table";
import {visit, type One} from "./helpers/dyn-t308-page";

import {Part,need,clean} from "./helpers/dyn-t437-editor";
import {checkOf} from "../scripts/dyn-look/check7";


const ids=["","T437.1-1 order:7","T437.1-2 P06:R7-384","T437.1-3 P09:R7-277","T437.1-4 P06:ST-224","T437.1-5 P05:ST-088","T437.1-6 P03:ST-134","T437.1-7 P06:R7-126"];
const variants=[["Dots","dots"],["Progress dashes","dashes"],["Tabs","tabs"],["Arrows","arrows"],["Swipe only","swipe"]] as const;
const ink="#2758bc";
const captures=(x:Obj,v:string)=>JSON.stringify(x).toLowerCase().includes(JSON.stringify(v.toLowerCase()));
// Use one inspector for the two Slides bindings. Each case keeps its own diagnostics.
for(const [offset,width] of ([390,1280] as const).entries()){
  for(const [i,part] of (["story","slides","slider","loading-steps"] as const).entries()){
    describe("piece "+(2+offset*4+i),()=>{
      let w:World, r:Part;
      const errors=new Map<number,string[]>();
      const rows=part==="story"?[1,6,7]:part==="slides"?[4,5]:part==="slider"?[6]:[2];
      const note=(id:number,s:string)=>errors.set(id,[...errors.get(id)??[],clean(s)]);
      async function attempt(id:number,action:string,run:()=>Promise<void>){
        try{await run()}catch(e){note(id,action+" → "+clean(e))}
        for(const s of r.misses.splice(0))note(id,s);
      }
      async function page(){
        const p=await w.s.open(width,844);
        await visit(p,r.f as unknown as One,width);
        return p;
      }
      async function start(){
        const f=await setup(w,part);
        const p=await editor(w.s,width);
        const suffix=part==="story"?"text-size":part==="slides"?"move-between-slides-with":part==="slider"?"more-style/height":"backdrop";
        r=new Part(w,{part,name:part,control:"part-"+part+"/style/"+suffix,kind:"words"},f,p);
        const partData=f.clean.content_json.components[1];
        if(part==="slides")delete partData.props.dyn.show_as.autoplay_s;
        if(part==="loading-steps"){
          const review=w.parts.get("part-reviews")!;
          const src=await w.s.send("GET","/sections/"+review.edit.split("/sections/")[1]!.split("/")[0]);
          const card=src.content_json.components[1];
          delete card.props.dyn.motion;
          f.clean.content_json.components.splice(2,0,card);
          partData.props.bars.percent=true;
          partData.props.fill.seconds=5;
        }
        await r.start(); await r.wire();
        await attempt(rows[0]!,"Inspect "+part,()=>r.design());
      }
      async function height(){
        const selector=part==="slider"?".lg-range":'[data-lg-dyn="Story"]';
        const id="part-"+part+"/style/"+(part==="slider"?"more-style":"more-placement")+"/height";
        const px=String(checkOf("size.height")!.samples[0]);
        const change=async()=>{await r.set("Custom",id);await r.set(parseInt(px),id)};
        const shown=async()=>r.p.locator('[data-insp-control="'+id+'"] input:visible').evaluateAll((list:any[],v)=>list.some(e=>e.value===v),String(parseInt(px)));
        await r.saveMatrix(change,n=>captures(n,px)||JSON.stringify(n).includes(":"+parseInt(px)),shown,px,async()=>{
          const v=await page();
          for(const [place,root] of [["canvas",r.p.frameLocator(phone)],["visitor",v]] as const){
            const actual=await root.locator(selector).first().evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).height);
            need(actual===px,place+" Height",actual,px+" on "+selector);
          }
          await v.close();
        });
      }
      async function textSize(){
        const legacy=await page();
        const font=(p:typeof legacy)=>p.locator("[data-lg-story-text]").evaluateAll((nodes:any[])=>nodes.map(n=>n.ownerDocument.defaultView.getComputedStyle(n).fontSize));
        const old=await font(legacy);
        need(old.length===2&&old.every(x=>x===(width===390?"28px":"48px")),"Open stored Large",old,"fluid Large on both slides");
        await legacy.close();
        await r.saveMatrix(async()=>{await r.set("Custom");await r.set(37)},
          n=>/\b37(px)?\b/.test(JSON.stringify(n)),
          async()=>r.control.locator("input:visible").evaluateAll((xs:any[])=>xs.some(x=>x.value==="37")),"Custom 37px",async()=>{
            const p=await page(),sizes=await font(p);
            need(sizes.length===2&&sizes.every(x=>x==="37px"),"Save Custom and visit",sizes,"37px on every slide");await p.close();
          });
      }
      async function deck(){
        const colour="part-slides/style/dot-and-tab-colour";
        const old=await page();
        const nav=async(p:typeof old)=>p.evaluate(`(()=>{
          const b=document.querySelector("[data-lg-slide-nav]");if(!b)return ["swipe",0,""];
          const dot=b.querySelector("[aria-current=true]"),tab=b.querySelector("[aria-selected=true]"),arrow=b.querySelector("button");
          const style=getComputedStyle(dot||tab||arrow,dot?"::after":null);
          return [b.dataset.lgSlideNav,b.querySelectorAll("button").length,dot||tab?style.backgroundColor:style.color,
           getComputedStyle(b).display,tab?style.color:"", b.getBoundingClientRect().width]
        })()`) as Promise<any[]>;
        const initial=await nav(old);
        if(initial[0]!=="dashes"||initial[1]!==2)note(5,"Open stored dashes saw "+initial+" expected two dashes");
        await old.close();
        for(const [label,key] of variants){
          await attempt(5,"Choose "+label,async()=>{await r.set(label);need(await r.value()===label,label,await r.value(),label)});
          await attempt(4,"Choose own colour",async()=>{if(key!=="swipe")await r.set(ink,colour)});
          await attempt(5,"Save "+label,async()=>{
            const trace=await r.hit();await r.reload();
            const p=await page(),actual=await nav(p);
            if(key!=="swipe"&&(actual[2]!=="rgb(39, 88, 188)"||actual[4]===actual[2]))note(4,"Save "+label+" #2758bc saw "+actual+" expected blue active control and distinct tab ink");
            need(actual[0]===key&&actual[1]===(key==="swipe"?0:2)&&(key==="swipe"||actual[5]>0),trace,actual,label+" visible as before");
            await p.close();
          });
        }
        await r.saveMatrix(async()=>{await r.set("Tabs");await r.set("#8639ac",colour)},
          n=>captures(n,"tabs")&&captures(n,"#8639ac"),async()=>await r.value()==="Tabs"&&/8639ac/i.test(await r.value(colour)),"Tabs with #8639ac");
      }
      async function storyMotion(){
        const progress="part-story/style/shows-progress-with",text="part-story/animation/text-comes-in";
        await r.saveMatrix(async()=>{await r.set("Dashes below",progress);await r.set("Fades up during",text)},
          n=>/below/.test(JSON.stringify(n))&&/during/.test(JSON.stringify(n)),
          async()=>await r.value(progress)==="Dashes below"&&await r.value(text)==="Fades up during","Dashes below and Fades up during",async()=>{
            const p=await w.s.open(width,844);
            await p.addInitScript(`addEventListener("animationstart",e=>{
              if(!e.target.matches("[data-lg-story-text]"))return;
              const a=e.target.getAnimations().find(a=>a.animationName===e.animationName);
              const keys=a.effect.getKeyframes(),slide=e.target.closest("[data-lg-story-slide]");
              (window.rises??=[]).push([e.target.textContent, new DOMMatrix(keys[0].transform).m42,
                +keys[0].opacity,+keys.at(-1).opacity,slide.getAnimations().some(a=>a.playState==="running"&&a.effect.getKeyframes().some(k=>k.opacity!==undefined))])
            },true)`);
            await p.goto("https://one.test/lg/"+r.f.slug,{waitUntil:"domcontentloaded"});
            await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
            await p.waitForFunction('document.querySelectorAll("[data-lg-story-bar=full]").length>=1',undefined,{timeout:5000});
            const data=await p.evaluate(`(()=>{const bar=document.querySelector("[data-lg-story-bars]"),first=bar.firstElementChild,
              line=document.querySelector("[data-lg-slide-active] [data-lg-story-text]");
              return {lines:window.rises||[],below:bar.getBoundingClientRect().top>=line.getBoundingClientRect().bottom,
              full:first.firstElementChild.getBoundingClientRect().width>=first.getBoundingClientRect().width-1}})()`) as any;
            need(data.below&&data.full&&["First slide","Second slide"].every(t=>data.lines.some(([name,y,a,b,during]:any[])=>name===t&&y===32&&a===0&&b===1&&during)),"Advance Story",data,"both captions rise 32px during fade, earlier dash filled below");
            await p.close();
          });
      }
      async function loader(){
        await r.saveMatrix(async()=>{await r.set("World map")},n=>/map/i.test(JSON.stringify(n)),async()=>await r.value()==="World map","World map",async()=>{
          const p=await w.s.open(width,844);
          await p.goto("https://one.test/lg/"+r.f.slug,{waitUntil:"domcontentloaded"});
          await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
          await p.locator("[data-lg-step-status]").first().waitFor({timeout:4000});
          const got=await p.evaluate(`(()=>{
            const map=document.querySelector("[data-lg-world-map], [aria-label='World map']");
            const percent=[...document.querySelectorAll("[data-lg-step-status]")].find(e=>e.textContent.includes("%"));
            const review=[...document.querySelectorAll("*")].find(e=>!e.children.length&&e.textContent.includes("Reviewer A"));
            if(!map||!percent||!review)return [!!map,!!percent,!!review];
            const r=map.getBoundingClientRect(),pill=percent.getBoundingClientRect();
            const dots=map.querySelectorAll("circle,[data-lg-map-dot]").length;
            const pulses=map.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===Infinity&&a.effect.getKeyframes().some(k=>k.opacity||k.transform)&&getComputedStyle(a.effect.target).fill.match(/rgb\\(\\d+, \\d+, (1[5-9]\\d|2\\d\\d)\\)/)).length;
            const covers=[review,percent].every(e=>{const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
              return x>r.left&&x<r.right&&y>r.top&&y<r.bottom&&e.contains(document.elementFromPoint(x,y))});
            return [dots,pulses,covers,parseFloat(getComputedStyle(percent).borderRadius),pill.height]
          })()`) as any[];
          need(got[0]>30&&got[1]>=2&&got[2]&&got[3]>=got[4]/2-1,"Visit loader",got,"dotted world map, pulsing blue points behind review and round percent");
          await p.close();
        });
      }
      beforeAll(async()=>{
        try{
          w=await world(part==="loading-steps"?["part-loading-steps","part-reviews"]:["part-"+part]);
          await start();
          if(part==="slides"){
            await attempt(4,"Palette and Save",deck);
            if(errors.get(4)?.some(s=>s.startsWith("Palette and Save")))note(5,"Save combined navigation and palette saw "+errors.get(4)!.at(-1)+" expected persisted Tabs");
          }
          if(part==="story")await attempt(1,"Text size > Custom",textSize);
          if(part==="story"||part==="slider")await attempt(6,"Height > Custom",height);
          if(part==="story")await attempt(7,"Text comes in and progress",storyMotion);
          if(part==="loading-steps")await attempt(2,"Backdrop > World map",loader);
        }catch(e){for(const n of rows)note(n,"Open "+part+" saw "+clean(e)+", expected editable part")}
      },220_000);
      afterAll(async()=>{await w?.close()});
      for(const id of rows)it(ids[id]+" "+part+" "+width,()=>{
        if(errors.has(id))throw Error(errors.get(id)!.join(" | "));
      });
    });
  }
}
