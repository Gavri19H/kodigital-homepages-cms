import { describe } from "vitest";
import { anotherOffer, atPart, check, drawings, history, keep, read, show, side, snap, storedPart, trial } from "./helpers/dyn-t364-a";
import { N } from "./helpers/dyn-t226-page";

const positions=["After the parts","Stuck below","Stuck on top","Stuck after scrolling"];
for(const width of [390,1280]) describe(width+"px",()=>{
  trial(3,"after 3 Button Position",width,["button"],async w=>{
    const errors:string[]=[];
    await atPart(w,"button",width,async r=>{
      await show(r,"Style");
      await snap(r,"stick-button");
      const names=async()=>{
        const lines=(await side(r).innerText()).split("\n").map(x=>x.trim());
        const group=await side(r).locator("summary").filter({visible:true,hasText:/^Position$/}).count();
        if(group!==1||lines.filter(x=>x==="Position").length!==1||lines.filter(x=>x==="Stick to screen").length!==1)
          errors.push("Position groups "+group+" labels "+N(lines.filter(x=>/Position|Stick to screen/.test(x))));
      };
      await names();
      const first=await read(r,"Style");
      check(first.picked==="Stuck on top"&&N(first.choices)===N(positions),"saved top and choices",first);
      console.log("Button",width,"opened with",first.picked);
      for(const choice of ["Stuck below","Stuck after scrolling","Stuck on top","After the parts"]) {
        const saved=await keep(r,"Style",choice);
        const stick=saved.props.dyn?.stick;
        const to=choice==="After the parts"?undefined:choice==="Stuck on top"?"top":choice==="Stuck after scrolling"?"bottom_after_first":"bottom";
        if(stick?.to!==to) errors.push(choice+" stored "+N(stick));
        const views=await drawings(r,choice,choice==="Stuck below");
        console.log("Button",width,"saved and reloaded",choice,N(stick),N(views));
        for(const [where,v] of Object.entries(views)) {
          // The canvas grows with the page. Only a scrolling viewport can trigger pinning.
          if(where==="canvas"&&!v.scrollTop) {
            if(to==="bottom_after_first"&&!v.height) continue;
            if(to==="top"&&!v.pins.length&&v.height) continue;
          }
          const correct=to==="top"?v.pins.some(pin=>/^(sticky|fixed) 0px /.test(pin)):
            to?v.pins.length&&Math.abs(v.below-12)<=1:!v.pins.length;
          if(!correct||!v.height) errors.push(where+" at "+choice+" "+N(v));
        }
      }
      await show(r,"Style"); await names();
      if(!await history(r,"Style","After the parts","Stuck below")) console.log("OLD Button has no Reset",width);
    },(c,body)=>{
      (c.props.dyn??={}).stick={to:"top"};
      body.content_json.components[2].props.text="Scroll down to see the button. ".repeat(120);
    });
    check(!errors.length,"Button Style",errors);
    return "Position contains Stick to screen, stored top and all four choices reload";
  });
  trial(4,"after 4 Offer from",width,["plan-cards"],async w=>{
    const errors:string[]=[];
    // First open with the original single offer. A second offer changes the room needed by a bar.
    await atPart(w,"plan-cards",width,async r=>{
      await show(r,"Content");
      const original=await read(r,"Content");
      await snap(r,"offer-single");
      if(!original.list) errors.push("Offer from is a bar "+N(original));
      const source=storedPart(await r.f.read()).props.source.offer;
      const other=await anotherOffer(w);
      await r.reload(); await show(r,"Content");
      const loaded=await read(r,"Content");
      if(!loaded.list) errors.push("two offers shown as a bar "+N(loaded));
      const a="Offer · Sample plans", b="Offer · Other plans";
      check(loaded.picked===a&&loaded.choices.includes(b),"real offers",loaded);
      for(const choice of [b,a]) {
        const saved=await keep(r,"Content",choice);
        if(saved.props.source?.offer!==(choice===a?source:other)) errors.push(choice+" stored "+N(saved.props.source));
        const views=await drawings(r,choice,choice===b);
        for(const [where,v] of Object.entries(views)) {
          if(!v.text.includes(choice===a?"$10.00":"$28.00")) errors.push(where+" "+choice+" saw "+v.text);
        }
      }
      await show(r,"Content");
      if(!await history(r,"Content",a,b)) console.log("OLD Offer from has no Reset",width);
    },()=>{});
    check(!errors.length,"Offer from",errors);
    return "list, two offer IDs saved and reloaded, prices changed";
  });
});
