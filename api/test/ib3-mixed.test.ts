import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";
import { expect, it, vi } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { dynamicPartCss, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";

vi.hoisted(() => { globalThis.__LG_DYN_LANES_OFF__ = false; });

// Build the visitor hooks from this checkout. Nothing is written to the pack or served remotely.
function bundle(off: boolean) {
  const dir = resolve("src/public/leadgen/dynamic/l3/client");
  const source = readFileSync(resolve(dir,"stick.ts"), "utf8");
  const seed = 'let height = 0;';
  expect(source.split(seed)).toHaveLength(2);
  const variant = off ? source.replace(seed,
    'let height = edge === "bottom" ? parts.filter(part => part.hasAttribute("data-lg-stick-active") && !part.hasAttribute("data-lg-stick-fixed") && part.parentElement?.hasAttribute("data-lg-pin-footer")).reduce((sum, part) => sum + part.getBoundingClientRect().height, 0) : 0;') : source;
  return buildSync({ stdin: { contents: variant + '\nexport { slidesHooks } from "./slides";', resolveDir: dir, loader: "ts" },
    bundle: true, write: false, platform: "browser", format: "iife", globalName: "ib3" }).outputFiles[0].text;
}

it.each(["peek","stack"])("F-IB-29 %s mixed pins", async mode => {
  ensureDynamicRegistered();
  const nodes: LeadgenComponentNode[] = [
    {type:"Stack",question_id:"header",props:{dyn:{stick:{to:"top"}}}},
    {type:"Stack",question_id:"slides",props:{dyn:{show_as:{mode:"slides",nav:"swipe",peek:mode==="peek"}}},
      children:["first","second"].map(id=>({type:"CardPanel",question_id:id,children:[
        {type:"Stack",question_id:id+"_pin",props:{dyn:{stick:{to:"bottom"}}}},
      ]}))},
    {type:"ContinueButton",question_id:"next",props:{label:"Get my plan",dyn:{stick:{to:"bottom"}}}},
  ];
  const config = {section_index:0,components:projectSectionComponents(nodes)};
  const design = getFunnelDesign();
  const css = funnelChromeCss(design) + dynamicPartCss(["l3-stick"]);
  const markup = renderSectionComponents(nodes,design);
  const browser = await chromium.launch();
  try {
    for (const off of [false,true]) {
      const js = bundle(off);
      // Compare the unmodified empty parts and the dimensions represented by the Node fixture.
      for (const tall of [false,true]) {
        const page = await browser.newPage({viewport:{width:375,height:812}});
        try {
          const sizes = tall ? '[data-question-id="slides"]{min-height:1400px}[data-question-id="first_pin"],[data-question-id="second_pin"]{height:32px!important}[data-question-id="next"]{height:52px!important}' : "";
          await page.setContent('<!doctype html><style>'+css+sizes+'</style><div id="lg-funnel-root" data-funnel-design="default-funnel"><main class="lg-content"><section data-lg-section hidden>'+markup+'</section></main></div>');
          await page.addScriptTag({content:js});
          await page.evaluate(cfg=>{
            const {stickHooks,slidesHooks}=(window as any).ib3;
            const root=document.querySelector<HTMLElement>("[data-lg-section]")!;
            for(const part of cfg.components) {
              const host=root.querySelector('[data-question-id="'+part.question_id+'"]')!;
              stickHooks.decorateComponent(part,host);
              slidesHooks.decorateComponent(part,host);
            }
            slidesHooks.screenEnter(0,cfg,root);
            stickHooks.screenEnter(0,cfg,root);
            root.hidden=false;
          },config);
          await page.waitForSelector('[data-lg-pin-footer] > .lg-continue',{state:"attached"});
          await page.waitForSelector('[data-question-id="first_pin"][data-lg-stick-fixed=bottom]',{state:"attached"});
          await page.evaluate(async()=>{await document.fonts.ready; await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
          for(const scroll of tall?[0,300,5000]:[0]) {
            const result=await page.evaluate(async y=>{
              window.scrollTo(0,y);
              await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
              const pin=document.querySelector<HTMLElement>('[data-question-id="first_pin"]')!;
              const button=document.querySelector<HTMLElement>('[data-question-id="next"]')!;
              const wrap=button.closest<HTMLElement>("[data-lg-pin-footer]")!;
              const inspect=(el:HTMLElement)=>{
                const c=getComputedStyle(el),r=el.getBoundingClientRect();
                return {position:c.position,z:c.zIndex,bottom:c.bottom,offset:c.getPropertyValue("--lg-stick-offset"),rect:r.toJSON()};
              };
              const a=pin.getBoundingClientRect(),b=button.getBoundingClientRect();
              const x1=Math.max(a.left,b.left,0),x2=Math.min(a.right,b.right,innerWidth);
              const y1=Math.max(a.top,b.top,0),y2=Math.min(a.bottom,b.bottom,innerHeight);
              const overlap=x2>x1 && y2>y1 ? y2-y1 : 0;
              const hits=(x:number,y:number)=>document.elementsFromPoint(x,y).slice(0,6).map(e=>
                button.contains(e)?"Continue":pin.contains(e)?"Stack":e.tagName+"."+e.className);
              return {scrollY,pin:inspect(pin),button:inspect(button),footer:inspect(wrap),
                inactiveFixed:document.querySelector('[data-question-id="second_pin"]')!.hasAttribute("data-lg-stick-fixed"),
                overlap,sharedHits:overlap?hits((x1+x2)/2,(y1+y2)/2):[],buttonHits:hits(b.left+b.width/2,b.top+b.height/2),
                pinHits:hits(a.left+a.width/2,a.top+a.height/2)};
            },scroll);
            console.log(JSON.stringify({mode,off,tall,...result}));
            expect(result.inactiveFixed).toBe(false);
            expect(result.footer.position).toBe("sticky");
            expect(result.pin.position).toBe("fixed");
            if(tall && scroll<5000) {
              expect.soft(result.pin.rect.height).toBeGreaterThan(0);
              expect.soft(result.overlap,JSON.stringify({mode,off,scroll,hits:result.sharedHits})).toBeLessThanOrEqual(0.5);
              expect.soft(result.buttonHits[0]).toBe("Continue");
              expect.soft(result.pinHits[0]).toBe("Stack");
            }
          }
        } finally {await page.close();}
      }
    }
  } finally {await browser.close();}
},90000);
