import { describe,expect,it,beforeAll,afterAll } from "vitest";
import type { Both } from "./helpers/dyn-look-editor-page";
import { module as preview } from "../src/admin/leadgen/studio/preview";

it("The editor lifts a bottom pin over the footer",()=>{
  expect(preview.script).toContain('.lg-frame-slot.lg-frame-slot:has([data-lg-pin="bottom"]){z-index:2}');
});
describe.runIf(process.env.B29_BROWSER==="1")("Centered card, frame and spacing",()=>{
  let both:Both;
  beforeAll(async()=>{
    const {startBoth}=await import("./helpers/dyn-look-editor-page");
    both=await startBoth();
  },120000);
  afterAll(async()=>{await both?.stop();});
  for(const width of [390,1280] as const){
    it("Preview shows the centered card once, with progress and the whole footer. Play shows both list entries "+width,async()=>{
      const {FUNNEL}=await import("./helpers/dyn-look-s6-apply");
      const {text,next}=await import("./helpers/dyn-look-editor-page");
      await both.show([text("q_first","Walk with us"),text("q_second","Every day"),next()]);
      const footer={enabled:true,show_on:"all",blocks:[{type:"list",align:"left",items:["About walking","Our routes"],list_style:"unordered"}]};
      both.db.prepare("UPDATE leadgen_funnels SET frame_template_id='centered', frame_config_json=? WHERE public_id=?").run(JSON.stringify({footer,progress:{style:"bar",position:"under_header"}}),FUNNEL);
      const read=()=>{
        const d=(globalThis as any).document;
        const shown=(sel:string)=>[...d.querySelectorAll(sel)].filter(e=>e.getClientRects().length);
        const frame=shown('[data-frame-region="footer"]')[0],card=shown(".lg-question-card")[0];
        if(!frame||!card)return null;
        const r=card.getBoundingClientRect();
        return {first:shown('[data-question-id="q_first"]').length,progress:shown('[data-frame-region="progress"]').length,
          header:shown(".lg-header-inner").length,left:Math.round(r.left),width:Math.round(r.width),
          list:[...frame.querySelectorAll("li")].map((el:any)=>el.innerText.trim())};
      };
      const live=await both.measure("page",width,read,undefined);
      expect(live).toMatchObject({first:1,progress:1,list:["About walking","Our routes"]});
      expect(await both.measure("preview",width,read,undefined)).toEqual(live);
      expect((await both.measure("play",width,read,undefined)).list).toEqual(live.list);
    },180000);
    it("Gap on the canvas matches the visitor "+width,async()=>{
      const {text,next}=await import("./helpers/dyn-look-editor-page");
      for(const step of [undefined,"none","m"]){
        await both.show([text("q_first","First",step?{dyn:{spacing:{space_above_below:step}}}:{}),text("q_second","Second"),next()]);
        const gap=()=>{
          const d=(globalThis as any).document;
          const rect=(id:string)=>d.querySelector('[data-question-id="'+id+'"]')?.getBoundingClientRect();
          const a=rect("q_first"),b=rect("q_second");
          return a?.height&&b?.height?Math.round(b.top-a.bottom):null;
        };
        const live=await both.measure("page",width,gap,undefined);
        for(const place of ["canvas","preview"] as const) expect(await both.measure(place,width,gap,undefined)).toBe(live);
      }
    },240000);
    it("Pinned Next stays above a long footer "+width,async()=>{
      const {FUNNEL}=await import("./helpers/dyn-look-s6-apply");
      const {text,next}=await import("./helpers/dyn-look-editor-page");
      await both.show([text("q_first","Walk with us"),next("q_next",{stick:{to:"bottom"}})]);
      const footer={enabled:true,show_on:"all",blocks:Array.from({length:30},()=>({type:"about_paragraph",text:"Our routes"}))};
      both.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?").run(JSON.stringify({footer}),FUNNEL);
      expect(await both.measure("canvas",width,()=>{
        const d=(globalThis as any).document,pin=d.querySelector('[data-question-id="q_next"]'),footer=d.querySelector('[data-frame-region="footer"]');
        if(!pin||!footer)return null;
        const b=pin.getBoundingClientRect(),f=footer.getBoundingClientRect();
        const start=Math.max(b.top,f.top),end=Math.min(b.bottom,f.bottom);
        return end-start>8&&pin.contains(d.elementFromPoint(b.left+b.width/2,(start+end)/2));
      },undefined)).toBe(true);
    },120000);
  }
});
