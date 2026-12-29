import { describe, expect, it } from "vitest";
import { openKit, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { THEME, canvas, visitor } from "./helpers/t41-stage";
import { trial, edit } from "./helpers/dyn-t334-page";
import { startWorld } from "./helpers/dyn-t121-world";
import { openThemes, fold } from "./helpers/dyn-t121-themes";
import offers from "./fixtures/prod-config-fixture/leadgen_dyn_product_offers.json";

const title = {type:"QuestionHeadline",question_id:"title",bind:"section_headline"};
const next = {type:"ContinueButton",question_id:"next",props:{label:"Continue"}};
const T={timeout:120000};
for(const [i,width] of [390,1280].entries()){
  const piece = (n:number, run:()=>void) => describe("piece "+(37+5*i+n),run);
  piece(0,()=>{
    it("T433.2-6 S0:BADGE-THEME "+width,T,async()=>{
      const k=await openKit();
      try {
        const q=await k.quote("Plan colour",[{headline:"Your plan",parts:[title,
          {type:"Checkout",question_id:"plans",props:{mode:"buy",show:{plans:true,summary:false,payment:false,guarantee:false},
            plans_look:"cards",source:{offer:offers[0]!.public_id},most_popular:"12_week",
            plan_cards_look:{badge_look:"square_tag",badge_colour:"success",badge_text_colour:"brand_primary",size:"regular"}}},next]}]);
        const preset=(await k.send("POST","/themes",{...THEME,name:"Badge",looks:{chip:{"text.colour":"own_812345"}}},{"X-Look-Version":"1"})).item;
        await k.send("PUT","/funnels/"+q.funnel+"/theme",{theme_json:{theme_id:preset.id}});
        k.live(q);
        const page=await k.open(width);
        await page.goto(VISITOR+"/lg");
        const badge=page.locator("[data-l9-badge]").first();
        await badge.waitFor();
        expect(await badge.evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).color),"Open plan with own Brand badge, expected Brand over theme chip").toBe("rgb(27, 58, 92)");
      } finally {await k.close();}
    });
  });
  piece(1,()=>{
    it("T433.2-8 S0:SITE-NAME-OWN-FILL "+width,T,async()=>{
      const k=await openKit();
      try {
        const q=await k.quote("Site name",[{headline:"Picture",parts:[title,
          {type:"ImageBlock",question_id:"logo",props:{source:"auto_logo"},look:{picture:{"box.fill.colour":"own_ffffff"}}},next]}]);
        await k.send("PUT","/funnels/"+q.funnel+"/theme",{theme_json:{engine:"dyn",palette:{page_background:"#111111",text_primary:"#ffffff"}}});
        k.live(q);
        const page=await k.open(width);
        await page.goto(VISITOR+"/lg");
        const logo=page.locator(".lg-image-block-logo .lg-logo:visible").first();
        await logo.waitFor();
        expect((await logo.innerText()).trim()).not.toBe("");
        const paint=await logo.evaluate((el:any)=>{
          const win=el.ownerDocument.defaultView!;
          let box:any=el;
          while(box && win.getComputedStyle(box).backgroundColor==="rgba(0, 0, 0, 0)") box=box.parentElement;
          return {ink:win.getComputedStyle(el).color,background:box && win.getComputedStyle(box).backgroundColor};
        });
        expect(paint.background,"Picture's own white fill").toBe("rgb(255, 255, 255)");
        const [r,g,b]=String(paint.ink).match(/\d+/g)!.map(n=>{const x=Number(n)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});
        expect(1.05/(.2126*r!+.7152*g!+.0722*b!+.05),"Open dark page with white Picture, site name "+paint.ink+" needs 4.5:1").toBeGreaterThanOrEqual(4.5);
      } finally {await k.close();}
    });
  });
  piece(2,()=>{
    trial("T433.2-10 S0:SECTION-COLOUR-LOOKS "+width,"part-headline",width,async r=>{
      const db=r.s.db;
      const node={...title,question_id:"second",props:{dyn:{text_look:{look:"band"}}},look:{headline:{"text.colour":"brand_primary"}}};
      db.prepare("UPDATE leadgen_sections SET design_overrides_json=?,content_json=json_set(content_json,'$.components[0]',json(?)) WHERE public_id=?")
        .run(JSON.stringify({palette:{brand_primary:"#005CAB"}}),JSON.stringify(node),r.sections.second!);
      const p=await edit(r,"second"), selector='[data-question-id="second"]';
      const f=await canvas(p,width,selector);
      const v=await visitor(r.s,"cover",width,{still:true});
      for(const [where,doc] of [["canvas",f],["visitor",v]] as const){
        const colour=await doc.locator(selector).first().evaluate((el:any)=>{
          const css=el.ownerDocument.defaultView!.getComputedStyle(el);
          return {brand:css.getPropertyValue("--lg-dyn-role-brand_primary").trim().toLowerCase(),ink:css.color};
        });
        expect.soft(colour.ink,where+" section Brand on title should be #005CAB, role was "+colour.brand).toBe("rgb(0, 92, 171)");
      }
    });
  });
  // Local library reopening. Propagation across two distinct KV locations is LIVE.
  piece(3,()=>{
    it("T433.2-12 S0:THEME-LIBRARY-COPY-AGE reopen library "+width,T,async()=>{
      const w=await startWorld(width);
      try {
        await openThemes(w);
        const newer=(await w.kit.send("POST","/themes",{name:"New harbour",...THEME},{"X-Look-Version":"1"})).item;
        const b=await w.window();
        await openThemes(w,false,b); await fold(b,"presets");
        const option=b.locator('#lg-theme-preset-select option[value="'+newer.id+'"]');
        await option.waitFor({state:"attached"});
        expect(await option.innerText(),"Reopen theme library after another save").toContain("New harbour");
      } finally {await w.close();}
    });
  });
  // Direct-reference control for R7-223. The historical rule-only setup is not in P05.
  piece(4,()=>{
    it("T433.2-9 P07:R7-223 version-only reference control "+width,T,async()=>{
      const w=await startWorld(width,{second:true});
      try {
        const t=(await w.kit.send("GET","/themes")).items[0];
        await w.kit.send("PUT","/variants/"+w.second,{frame_overrides_json:{theme_id:t.id}});
        await openThemes(w,true);
        const rows=()=>w.kit.database.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id=?").get(w.mainA) as Obj;
        const version=rows().content_version;
        await w.kit.send("PATCH","/themes/"+t.id,{roles:{...THEME.roles,brand_primary:"#123456"}},{"X-Look-Version":"1"});
        expect.soft(rows().content_version,"Edit referenced preset must refresh the funnel").not.toBe(version);
        const del=await w.kit.ask("/api/admin/leadgen/themes/"+t.id,{method:"DELETE"});
        expect([400,409,422],"Delete referenced preset should be refused, got "+del.status).toContain(del.status);
      } finally {await w.close();}
    });
  });
}
