import {png} from "./helpers/media-browser";
import {describe,it,expect} from "vitest";
import {alone,openVisitor} from "./helpers/dyn-t335-same";
import {visit, type Obj} from "./helpers/dyn-t308-page";
import {settle} from "./helpers/dyn-t437-pieces";
import {startT08} from "./helpers/dyn-t437-visit";

describe("piece 10",()=>{
  for(const width of [390,1280] as const)it("T437.1-3 P09:R7-277 drag a peek slide while the first picture loads "+width,()=>alone("part-slides",async(w,one)=>{
    const {s}=w;
    const last=s.db.prepare("SELECT s.public_id id FROM leadgen_funnel_variant_sections x JOIN leadgen_sections s ON s.id=x.section_id JOIN leadgen_funnel_pages p ON p.id=x.page_id JOIN leadgen_funnel_variants v ON v.id=p.variant_id JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? AND s.public_id<>? ORDER BY p.id DESC LIMIT 1").get(one.funnel,one.id) as Obj;
    for(const [id,name] of [[one.id,"first"],[last.id,"next"]] as const){
      const path="/sections/"+id,body=(await s.send("GET",path)).content_json;
      if(name==="first"){
        const deck=body.components[1];
        delete deck.props.dyn.show_as.autoplay_s;
        deck.children[0].props.text="Take a look at all the details";
        deck.children[1].props.text="More details {{v:s1}}";
      }
      await s.env.MEDIA.put("allparts/"+name+".webp",new Blob([new Uint8Array(png(800,240))],{type:"image/png"}),{httpMetadata:{contentType:"image/png"}});
      body.components.splice(-1,0,{type:"ImageBlock",question_id:name+"_photo",props:{logoMediaId:"allparts/"+name+".webp",image_fit:"contain"}});
      await s.send("PATCH",path,{content_json:body});
    }
    const p=await openVisitor(w,width);
    // Request and response boundaries on the same clock, with the first screen still painting.
    const times:Record<string,number>={};
    let release!:()=>void;
    const gate=new Promise<void>(done=>{release=done});
    const photo=(url:string)=>decodeURIComponent(url).match(/allparts\/(first|next)\.webp/)?.[1];
    p.on("request",req=>{const name=photo(req.url());if(name)times[name]??=performance.now()});
    await p.route(url=>photo(url.href)==="first",async route=>{await gate;await route.fallback()});
    const opening=visit(p,one,width);
    try{
      await p.locator("[data-lg-slide-track=peek]").first().waitFor({timeout:4000});
      await settle(p);
    }finally{times.release=performance.now();release();await opening}
    const track=p.locator("[data-lg-slide-track=peek]").first();
    const first=track.getByText("Take a look at all the details",{exact:true}).first();
    await first.scrollIntoViewIfNeeded();
    const [x,y]=await first.evaluate((el:any)=>{
      const range=el.ownerDocument.createRange();range.selectNodeContents(el);
      const box=range.getClientRects()[0];return [box.right-8,box.top+box.height/2] as const;
    }) as readonly [number,number];
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-108,y,{steps:14});
    const selection=await p.evaluate("String(window.getSelection())");
    await p.mouse.up();await settle(p);
    const active=await track.locator("[data-lg-slide-active]").first().innerText();
    const issues=[];
    if(selection)issues.push("drag selected "+JSON.stringify(selection)+" expected no selection");
    if(!active.includes("More details")||active.includes("{{v:"))issues.push("swipe saw "+active+" expected More details without raw token");
    if(!(times.first!<times.release!&&times.next!>=times.release!))issues.push("open saw "+JSON.stringify(times)+" expected next picture only after first released");
    if(issues.length)throw Error(issues.join(" | ").replace(/\s+/g," "));
  }),100_000);
});
describe("piece 11",()=>{
  for(const width of [390,1280] as const)it("T437.2-8 P09:R7-071 two separate visitors finish once each on T08 "+width,async()=>{
    const rig=await startT08(width);
    try{
      for(const n of [1,2]){
        const v=await rig.visit({kind:"single choice"});
        try{
          await v.arrives("1");await v.pick("first");await v.press("Continue");
          await v.arrives("2");await v.answerTheRest();await v.arrives("end");
          await v.leadArrived();await v.quiet(1000);await v.leave();await v.quiet(1000);
          const seen=v.log().filter(r=>r.partner===1&&r.moment==="quote_completed");
          expect.soft(seen.length,"Visitor "+n+" finished saw "+seen.length+" expected one quote_completed").toBe(1);
        }finally{await v.close()}
      }
    }finally{await rig.stop()}
  },180_000);
});
