import { beforeAll, describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { judge, picture } from "./helpers/cms-design";
import { control, go, inWorld, js, openFolds, openTab, pick, progressStyle, put, save, scan, stored } from "./helpers/dyn-t127-page";
import { preview, frameOf, visit } from "./helpers/dyn-t355-2";
import { clean, need } from "./helpers/dyn-t435-parts";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import type { FrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
const TOKENS = resolveTokens(defaultFunnelDesign);
const CSS = funnelChromeCss(defaultFunnelDesign, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
const ROOT = {
  funnelId: "lgf_0000000000000000000000M101",
  funnelVariantId: "lgn_0000000000000000000000M102",
  quoteId: "lgq_0000000000000000000000M103",
  contentVersion: 1,
};

/**
 * A site whose mark the `site_logo` icon can actually resolve. With no branding
 * frame.ts falls back to the bare dot by design ("a blank marker is worse than
 * the default dot"), so a site_logo case needs a real site to be about site_logo
 * at all.
 */
const BRANDED = {
  site_name: "Probe Site",
  logo_url: "https://cdn.example.com/mark.png",
  tagline: null,
  legal_links: [],
  trust_logos: null,
};

/** The REAL served frame for a progress patch — the visitor's own bytes. */
function render(progress: Record<string, unknown>, branding: Parameters<typeof renderQuoteFrame>[0]["siteBranding"] = null): string {
  const { frame, problems } = effectiveFrame("centered", { progress } as unknown as FrameConfig);
  expect(problems.filter((p) => p.severity === "error"), JSON.stringify(problems)).toEqual([]);
  return renderQuoteFrame({
    effectiveTokens: TOKENS,
    frame,
    siteBranding: branding,
    sectionsHtml: "",
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionCount: 9, // the owner's funnel: "Step 1 of 9"
    root: ROOT,
  });
}
const ICON = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  style: "icon_on_track",
  icon: "star",
  thickness: "m",
  show_label: true,
  ...over,
});

// Pixel count catches a pseudo-element background just as it catches a replaced image.
for(const [i,width] of [390,1280].entries()) describe("piece "+(22+i),()=>{
  it("T435.1-4 P06:R7-177 "+width,async()=>{
    const browser=await chromium.launch();
    try{
      const p=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1});
      await p.route("**/mark.png",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="#ff00ef"/></svg>'}));
      await p.setContent("<style>"+CSS+"</style>"+render(ICON({icon:"site_logo"}),BRANDED));
      const fill=p.locator(".lg-progress-fill").first();
      await fill.evaluate((e:any)=>{e.style.width="50%"; e.style.transition="none";});
      const shot=await p.screenshot({animations:"disabled",fullPage:true});
      const size=await p.evaluate(async(data:string)=>{
        const w=globalThis as any, im=new w.Image(); im.src="data:image/png;base64,"+data; await im.decode();
        const c=w.document.createElement("canvas");c.width=im.width;c.height=im.height;
        const ctx=c.getContext("2d");ctx.drawImage(im,0,0);
        const bytes=ctx.getImageData(0,0,c.width,c.height).data, xs:number[]=[],ys:number[]=[];
        for(let j=0;j<bytes.length;j+=4) if(bytes[j]>235&&bytes[j+1]<30&&bytes[j+2]>210) { xs.push(j/4%c.width);ys.push(Math.floor(j/4/c.width)); }
        return [Math.max(...xs)-Math.min(...xs)+1,Math.max(...ys)-Math.min(...ys)+1];
      },shot.toString("base64"));
      need(size[0]!>0&&size[1]!>0&&size[0]!<=4&&size[1]!<=3,"Choose small image on track",size,"visible mark no bigger than 4 by 3");
    }finally{await browser.close();}
  });
});

const cases=[
  "T435.1-1 P01:CRA-065","T435.1-3 S0:STEPS-TOOLTIP","T435.1-5 P06:ST-127",
  "T435.1-6 P06:ST-215","T435.1-7 P06:CP-E60","T435.1-8 order:195",
];
for(const [i,width] of [390,1280].entries()) describe("piece "+(24+i),()=>{
  const faults=cases.map(()=>[] as string[]);
  const check=async(k:number,what:string,f:()=>Promise<unknown>)=>{
    try{await f();}catch(e){faults[k]!.push(what+" → "+clean(e));}
  };
  beforeAll(async()=>{
    try{
      await inWorld(width,{},async(w,page)=>{
        await go(w,"Layout Progress"); await progressStyle(w,/^Named steps/);
        await openFolds(page);
        await check(1,"Hover Show label",async()=>{
          const row=page.locator('[data-insp-control="theme-progress/look/show-the-label-e-g-step-2-of-5"]:visible').first();
          const help=row.locator('[title],[data-tip],[data-tooltip],button[aria-label*="Help" i]').first();
          await (await help.count()?help:row).hover();
          const text=await row.evaluate((e:any)=>[e,...e.querySelectorAll("*"),...e.ownerDocument.querySelectorAll('[role=tooltip]')].map(x=>[x.title,x.getAttribute("data-tip"),x.getAttribute("data-tooltip"),x.getAttribute("role")==="tooltip"?x.innerText:""].join(" ")).join(" ").trim());
          need(/step.*name|name.*step|step.*label|label.*step/i.test(text)&&!/step 2 of 5/i.test(text),"Named steps help",text,"explains showing step names");
        });
        await check(3,"Inspect Progress",async()=>{
          await js(page,"T127.place()");
          const bad=await judge(page,{root:"[data-t127=place]",content:"[data-t125=canvas], [data-insp-drawing]"});
          await picture(page,"T435-progress-"+width);
          need(!bad.length,"Progress settings",bad,"approved design");
        });
        const choose=async(re:RegExp,v:string|number)=>{
          const c=await control(page,re);
          if(typeof v==="number" && ["number","text"].includes(c.kind)) await put(w,c,String(v));
          else await pick(w,c,new RegExp(String(v),"i"));
          await openFolds(page);
        };
        await check(3,"Choose segmented steps",async()=>{
          await choose(/^Step look$/i,"Segment");
          await choose(/^Segment corners$/i,4);
        });
        await check(2,"Choose 9px gap",()=>choose(/^Segment gap$/i,9));
        await check(5,"Set step weights",async()=>{
          await choose(/current.*weight|weight.*current|picked.*weight/i,800);
          await choose(/upcoming.*weight|coming.*weight|weight.*coming/i,300);
        });
        await save(w);
        const inspect=async(where:string,p:any)=>{
          const x=await p.evaluate(()=>{
            const w=globalThis as any,d=w.document;
            const els=(k:string)=>[...d.querySelectorAll("[data-lg-progress-"+k+"]")].filter(e=>e.checkVisibility());
            const t=els("track"),l=els("label");
            return {gap:t.length>1?t[1].getBoundingClientRect().left-t[0].getBoundingClientRect().right:null,
              radius:t.map(e=>parseFloat(w.getComputedStyle(e).borderTopLeftRadius)),
              flags:["track","fill","label"].map(k=>els(k).map(e=>Number(e.hasAttribute("data-lg-step-on"))).join("")),
              weights:l.map(e=>w.getComputedStyle(e).fontWeight)};
          });
          await check(0,where,async()=>need(/^10+$/.test(x.flags[0])&&new Set(x.flags).size===1,"Open first step",x.flags,"active first track, fill and label only"));
          await check(2,where,async()=>need(x.gap!==null&&Math.abs(x.gap-9)<1,"Gap 9",x.gap,"9px separation"));
          await check(3,where,async()=>need(x.radius.length>1&&x.radius.every((v:number)=>v===4),"Corners 4",x.radius,"4px on every track"));
          await check(5,where,async()=>need(x.weights[0]==="800"&&x.weights[1]==="300","Current and coming",x.weights,"800 then 300"));
        };
        for(const where of ["Preview","Visitor"]) try{
          if(where==="Preview"){await preview(w);await inspect(where,await frameOf(w));}
          else await visit(w,width,p=>inspect(where,p));
        }catch(e){for(const j of [0,2,3,5])faults[j]!.push(where+" "+clean(e));}
        await check(4,"Centred label",async()=>{
          await choose(/^Step labels$/i,"Cent");
          await save(w);
          await visit(w,width,async p=>{
            const label=p.locator("[data-lg-progress-label]:visible");
            const n=await label.count();
            need(n===1,"Centre step names",n,"one current name");
            const offset=await label.evaluate((e:any)=>{
              const a=e.closest("[data-lg-dyn-progress]").getBoundingClientRect(),range=e.ownerDocument.createRange();
              range.selectNodeContents(e);const b=range.getBoundingClientRect();
              return Math.abs(a.left+a.width/2-b.left-b.width/2);
            });
            need(offset<2,"Centre step name",offset,"under 2px from centre");
          });
        });
      });
    }catch(e){for(const row of faults) row.push("Open Named steps → "+clean(e));}
  },200_000);
  cases.forEach((id,k)=>it(id+" "+width,()=>{if(faults[k]!.length)throw Error(faults[k]!.join(" | "));}));
});

for(const [i,width] of [390,1280].entries()) describe("piece "+(26+i),()=>{
  it("T435.2-13 P05:OL-38 "+width,{timeout:120_000},()=>inWorld(width,{},async(w,page)=>{
    const row=MAP_ROWS.find(r=>r.control==="theme-progress/look/position")!;
    const wrong:string[]=[];
    await go(w,"Layout Progress");
    await progressStyle(w,/^Counter \+ bar/);
    await openTab(page,"Look");
    for(const v of ["above_unit","in_card"])try{
      const c=(await scan(page)).find(x=>x.opts.some(o=>/above the question|inside the card/i.test(o)))??await control(page,/^Position$/);
      const option=v==="above_unit"?/Above the question/i:/Inside the card/i;
      await pick(w,c,option);await save(w);
      const state=stored(w);
      need(Object.entries(state).some(([k,x])=>/position|region/.test(k)&&x.includes(v)),"Save "+v,state,"stored position or look region");
      await visit(w,width,async p=>{
        const info=await p.locator('[data-frame-region="progress"]:visible').first().evaluate((e:any)=>[e.className,e.getBoundingClientRect().height,e.parentElement.className,e.outerHTML.slice(0,350),e.closest(".lg-frame")?.className]);
        need(info[1]>0 && JSON.stringify(info).replace(/-/g,"_").includes(v),"Open "+v,info,"visible "+v+" progress");
      });
      need((row.options as any)[v]["place.region"]===v,"Choose "+v,row.options,v);
    }catch(e){wrong.push(v+" "+clean(e));}
    if(wrong.length)throw Error(wrong.join(" | "));
  }));
});
