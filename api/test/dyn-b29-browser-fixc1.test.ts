// S0 runs these with B29_BROWSER=1. All pages, assets and measurements stay local.
import { it, expect } from "vitest";
import type { Locator, Page } from "playwright";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { once } from "node:events";

const browser = it.runIf(process.env.B29_BROWSER === "1");
const widths = [390,1280] as const;
const screens = Array.from({length:59},(_,i)=>"screen_"+(i+1));
async function localPage(width:number, run:(page:Page)=>Promise<void>) {
  const { chromium } = await import("playwright");
  const app = await chromium.launch();
  try {
    const page = await app.newPage({ viewport:{width,height:900} });
    await page.route("**/*", route=>route.abort());
    await run(page);
  } finally { await app.close(); }
}
async function secondary(button:Locator) {
  await button.waitFor({state:"visible"});
  const pair = await button.evaluate((el:any)=>{
    const sample = el.ownerDocument.createElement("button");
    sample.className = "btn btn-sm btn-secondary";
    sample.textContent = el.textContent;
    el.after(sample);
    const read = (node:any)=>{
      const cs = node.ownerDocument.defaultView.getComputedStyle(node);
      return [cs.color,cs.backgroundColor,cs.border,cs.borderRadius,cs.fontSize,cs.fontWeight,cs.padding];
    };
    const styles = [read(el),read(sample)];
    sample.remove();
    return styles;
  });
  expect(pair[0]).toEqual(pair[1]);
  expect(await button.evaluate((e:any)=>e.classList.contains("btn-secondary"))).toBe(true);
}
async function reveal(row:Locator) {
  await row.evaluate((e:any)=>{
    for(let p=e.parentElement;p;p=p.parentElement) if(p.tagName==="DETAILS") p.open=true;
    e.scrollIntoView({block:"center"});
  });
}
for (const width of widths) {
  browser("P01-C4 / HO-141 empty progress row across 59 screens "+width, async()=>localPage(width,async page=>{
    const {effectiveFrame}=await import("../src/public/leadgen/designs/frames");
    const {renderQuoteFrame,LG_BANNERS_MOUNT_HTML}=await import("../src/public/leadgen/designs/frame");
    const {resolveTokens}=await import("../src/public/leadgen/designs/theme");
    const {defaultFunnelDesign}=await import("../src/public/leadgen/designs/default-funnel/tokens");
    const {funnelChromeCss}=await import("../src/public/leadgen/designs/default-funnel/styles");
    const {HIDDEN_PROGRESS_ROW_CSS}=await import("../src/public/leadgen/dynamic/l6/client/progress");
    const {ensureDynamicRegistered}=await import("../src/public/leadgen/dynamic");
    ensureDynamicRegistered();
    for (const style of ["bar","dots","numbered","percent","dyn_sections","dyn_counter"] as const) {
      const {frame}=effectiveFrame("centered",{progress:{style},back:{position:"beside_progress",style:"text"}});
      const html=renderQuoteFrame({frame,effectiveTokens:resolveTokens(defaultFunnelDesign),
        siteBranding:{site_name:"River",logo_url:null,tagline:null,legal_links:[],trust_logos:null},
        root:{funnelId:"lgf_one",funnelVariantId:"lgn_one",quoteId:"lgq_one",contentVersion:1},
        sectionsHtml:screens.map(id=>`<section hidden data-lg-section data-lg-section-id="${id}"></section>`).join(""),
        bannersMountHtml:LG_BANNERS_MOUNT_HTML,sectionCount:screens.length,headerScreen:{step:2,barHiddenOn:screens}});
      await page.setContent('<style>'+funnelChromeCss(defaultFunnelDesign)+HIDDEN_PROGRESS_ROW_CSS+'</style>'+html);
      const row = page.locator('[data-frame-region="progress"]');
      const heights=await row.evaluate((el:any,{screens,dynamic})=>{
        const root=el.closest("#lg-funnel-root"), wrapper=el.querySelector('[data-frame-region="back"]');
        const button=wrapper.querySelector(".lg-back");
        const height=()=>el.getBoundingClientRect().height;
        button.hidden=false;
        const initial=height();
        const rows=screens.map((id:string)=>{
          const section=root.querySelector('[data-lg-section-id="'+id+'"]');
          section.hidden=false;
          el.hidden=dynamic;
          const shown=height();
          button.hidden=true;
          const direct=height();
          button.hidden=false;
          wrapper.hidden=true;
          const hidden=height();
          wrapper.hidden=false;
          wrapper.setAttribute("data-lg-screen-hidden","");
          const screen=height();
          wrapper.removeAttribute("data-lg-screen-hidden");
          section.hidden=true;
          return {shown,direct,hidden,screen};
        });
        return {initial,rows};
      },{screens,dynamic:style.startsWith("dyn_")});
      expect(heights.initial).toBeGreaterThan(0);
      for(const [i,r] of heights.rows.entries()) {
        expect(r.shown,style+" "+screens[i]).toBeGreaterThan(0);
        expect([r.direct,r.hidden,r.screen],style+" "+screens[i]).toEqual([0,0,0]);
      }
    }
  }),120000);

  browser("R7-174 classic Picture and bare picture edges "+width,async()=>localPage(width,async page=>{
    const {renderComponent}=await import("../src/public/leadgen/components/presets");
    const {withPlainMediaUrls}=await import("../src/public/templates/responsive-img");
    const {defaultFunnelDesign:design}=await import("../src/public/leadgen/designs/default-funnel/tokens");
    const {funnelChromeCss}=await import("../src/public/leadgen/designs/default-funnel/styles");
    const html=withPlainMediaUrls(()=>renderComponent({type:"ImageBlock",question_id:"pic",props:{
      source:"media",logoMediaId:"old/before.png",alt:"Bicycle"},design_overrides:{size:{width:{custom_px:206},height:{custom_px:124}}}},design));
    await page.route("**/*",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"/>'}));
    await page.setContent('<base href="https://local.test/"><style>'+funnelChromeCss(design)+'</style><main data-funnel-design="default-funnel">'+html+'</main>');
    const box=page.locator(".lg-image-block");
    await box.locator("img").evaluate((el:any)=>el.decode());
    const measure=(n:any)=>{
      const r=n.getBoundingClientRect(), s=n.ownerDocument.defaultView.getComputedStyle(n);
      return {edges:[r.left,r.top,r.right,r.bottom], size:[r.width,r.height], border:s.borderWidth, padding:s.padding,shadow:s.boxShadow};
    };
    const outer=await box.evaluate(measure), image=await box.locator("img").evaluate(measure);
    expect(outer.size).toEqual([206,124]);
    expect(image.size).toEqual([206,124]);
    expect(image.edges).toEqual(outer.edges);
    for(const el of [outer,image]) expect([el.border,el.padding,el.shadow]).toEqual(["0px","0px","none"]);
  }),90000);

  browser("ST-030 smoothing and nested versus direct button labels "+width,async()=>localPage(width,async page=>{
    const {INVENTORY,call}=await import("../scripts/looks-copy/runner/lib");
    const {observePair}=await import("../scripts/looks-copy/observe");
    const capture=async(nested:boolean)=>{
      const buttons=["Continue","Go back"].map((text,i)=>{
        const label=nested?'<span>'+text+'</span>':text;
        return `<button class="lg-btn lg-continue" data-component-type="ContinueButton" data-lg-part="ContinueButton:${i}" style="font-size:${16+i*3+(nested?2:0)}px">${label}</button>`;
      });
      await page.setContent(`<section data-lg-section-id="walk"><style>button{-webkit-font-smoothing:${nested?"antialiased":"auto"}}</style>${buttons.join("")}</section>`);
      const inv:any=await page.evaluate(call(INVENTORY));
      const labels=inv.rows.filter((r:any)=>r.tb && r.t);
      expect(labels.map((r:any)=>[r.tag,r.t,r.sm])).toEqual(["Continue","Go back"].map(t=>[nested?"span":"button",t,nested?"antialiased":"auto"]));
      return {n:"001",key:"Continue",inv};
    };
    const paired=observePair(await capture(true),await capture(false),width);
    const text=paired.filter(r=>r.part==="part-button" && r.el.includes("text"));
    expect(text.filter(r=>r.prop==="text.smoothing").map(r=>[r.orig,r.ours])).toEqual([["antialiased","auto"],["antialiased","auto"]]);
    expect(text.filter(r=>r.prop==="text.size").map(r=>[parseFloat(r.orig),parseFloat(r.ours)])).toEqual([[18,16],[21,19]]);
  }),90000);

  browser("S0 canvas text behind the shared Save question and R6A-14 Cancel "+width,async()=>{
    const {setUp,next,words}=await import("./helpers/t37-set-up");
    const t=await setUp({seedOffers:false,usVisitor:true,hasTouch:width===390});
    try {
      const {page}=t;
      await page.setViewportSize({width,height:900});
      const intro=await t.plain("Welcome"), details=await t.screen("Details",[words("Original text"),next]);
      const f=await t.funnel("River",intro,[details]);
      await t.second(f,"Hill",[details]);
      await t.op.screen(details.public_id,f.id);
      const row=page.locator('[data-outline-qid="t_words"] [data-outline-row=part]').first();
      if(!await row.isVisible()) await page.locator("[data-rail-tab=layers]").click();
      await row.click();
      await page.route("**/sections/preview",async route=>{await new Promise(done=>setTimeout(done,450));await route.fallback();});
      await page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first().fill("Edited before saving");
      await page.locator("#lg-section-save").click();
      await page.getByRole("button",{name:"Save for all",exact:true}).waitFor();
      const part=page.frameLocator("#lg-studio-canvas-frame").locator('[data-question-id="t_words"]');
      expect(await part.innerText()).toContain("Edited before saving");
      await secondary(page.locator("[data-insp-save-cancel]:visible"));
    } finally { await t.close(); }
  },120000);

  browser("R6A-14 Library section buttons use the admin secondary style "+width,async()=>{
    const {startMedia}=await import("./helpers/media-browser");
    const {renderInspectorV2,inspectorClientScript}=await import("../src/admin/leadgen/inspector/engine");
    const {STUDIO_LIBRARY_SCRIPT}=await import("../src/admin/leadgen/inspector/studio-library");
    const {placementFunnelChoices,renderSectionPlacementDialog}=await import("../src/admin/leadgen/sections-list-shared");
    const {env}=await import("./helpers/x06-a2-sqlite");
    const m=await startMedia();
    try {
      const {page}=m;
      await page.setViewportSize({width,height:900});
      await page.goto(m.origin+"/admin/leadgen/sections");
      const styles=await page.locator("style,link[rel=stylesheet]").evaluateAll((nodes:any[])=>nodes.map(n=>n.outerHTML).join(""));
      const placement=renderSectionPlacementDialog(await placementFunnelChoices(env(m.db).DB));
      await page.setContent(styles+placement+renderInspectorV2({sectionPublicId:null,quoteId:61,live:false},{entries:["fn-library"]}));
      await page.addScriptTag({content:inspectorClientScript()});
      await page.evaluate(()=>{ (globalThis as any).__LG_INSPECTOR__.populate("fn-library",{},{},true); });
      await page.addScriptTag({content:STUDIO_LIBRARY_SCRIPT});
      const picks=page.locator("[data-fo-library-pick]:visible");
      await picks.first().waitFor();
      expect(await picks.count()).toBeGreaterThan(1);
      for(const button of await picks.all()) await secondary(button);
    } finally {await m.stop();}
  },120000);

  browser("R4-13 mounted older-engine notice and S0 funnel menu edges "+width,async()=>{
    const {startEditor}=await import("./helpers/dyn-look-p05-editor");
    const editor=await startEditor();
    try {
      const {page}=editor;
      const made=await editor.call("POST","/quotes",{quote_name:"Branches",funnel_name:"River",activity:"quote_funnel",verticals:["life"],status:"active"});
      const quote=JSON.parse(made.text);
      const ids={quote:quote.public_id,funnel:quote.funnels[0].public_id};
      const {markOlderEngine}=await import("./helpers/dyn-look-engine-marker");
      await markOlderEngine(editor.db,ids.funnel);
      await page.setViewportSize({width,height:850});
      for(let n=1;n<=25;n++){
        const reply=await editor.call("POST","/quotes/"+ids.quote+"/funnels",{funnel_name:"Branch "+n});
        expect(reply.status).toBeLessThan(300);
      }
      await page.goto(`https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${ids.funnel}#tab=themes`);
      const action=page.locator("[data-lg-looks-move-open]:visible");
      await action.first().waitFor();
      const panel=page.locator("[data-look-panel]:visible").filter({has:action});
      expect(await panel.getByText(/older (page )?engine/i).filter({visible:true}).count()).toBe(1);
      expect(await panel.locator("button:visible,a:visible").allInnerTexts()).toEqual(["Move to the new engine"]);
      const menu=page.locator("[data-funnel-menu]");
      const opener=menu.locator("..").locator("summary");
      await opener.click();
      const rows=menu.getByRole("menuitemradio");
      await expect.poll(()=>rows.count()).toBeGreaterThanOrEqual(26);
      const inSight=(item:Locator)=>item.evaluate((el:any)=>{
        const r=el.getBoundingClientRect(),doc=el.ownerDocument,w=doc.defaultView;
        const hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return r.width>0 && r.height>0 && r.left>=0 && r.right<=w.innerWidth+1 &&
          r.top>=0 && r.bottom<=w.innerHeight+1 && el.contains(hit);
      });
      expect(await inSight(opener)).toBe(true);
      await rows.last().scrollIntoViewIfNeeded();
      expect(await inSight(opener)).toBe(true);
      expect(await inSight(rows.last())).toBe(true);
    } finally {await editor.stop();}
  },240000);

  browser("R7-242 text and line chart variable controls match the editor "+width,async()=>{
    const {startEditor}=await import("./helpers/dyn-look-p05-editor");
    const e=await startEditor();
    try {
      const {page}=e;
      const styles=async (l:Locator,props:string[])=>l.evaluate((node:any,keys)=>{
        const s=node.ownerDocument.defaultView.getComputedStyle(node);
        return keys.map(k=>s[k]);
      },props);
      await e.open("part-text",width);
      await page.locator('[data-insp-entry="part-text"] [data-dyn-var-target]:visible').first().click();
      const picker=page.locator("#lg-dyn-var-picker:visible");
      const field=picker.locator("fieldset:visible").first(),option=field.locator("button:visible").first();
      await option.waitFor();
      expect(await styles(field,["borderTopWidth","padding","minWidth"])).toEqual(["0px","0px","0px"]);
      const keys=["fontFamily","fontSize","height","borderRadius","borderColor","backgroundColor","paddingLeft"];
      const search=await styles(picker.locator("input[type=search]"),keys);
      const font=await styles(option,["fontFamily","fontSize","color"]);
      expect(await styles(option,["borderTopWidth","paddingLeft"])).toEqual(["1px","12px"]);
      await picker.locator("[data-dyn-var-close]").click();
      await e.open("part-line-chart",width);
      const slot=page.locator('[data-insp-widget-slot="value-ref"]').first();
      await reveal(slot);
      const chart=slot.locator("input[type=search]");
      await chart.waitFor();
      expect(await styles(chart,keys)).toEqual(search);
      const select=slot.locator("select");
      await select.click();
      const choice=select.locator("option:not([value=''])").first();
      await choice.waitFor({state:"attached"});
      expect(await styles(choice,["fontFamily","fontSize","color"])).toEqual(font);
      await page.keyboard.press("Escape");
      const label=(await choice.textContent())!.trim();
      await chart.fill(label);
      expect(await choice.evaluate((o:any)=>o.hidden)).toBe(false);
    } finally {await e.stop();}
  },160000);

  browser("R8-092 each answer leads to its bucket from a quote and standalone "+width,async()=>{
    const {startEditor}=await import("./helpers/dyn-look-p05-editor");
    const e=await startEditor();
    try {
      const {page,ids}=e, part=e.part("part-choice");
      const choices=part.choices.slice(0,2);
      expect(choices).toHaveLength(2);
      const fields=choices.map((c:any,i:number)=>({field:part.internal_field,values:[c.value],buckets:[{
        bucket_public_id:"bucket"+i,bucket_name:"Group "+i,auction_name:"River",href:"/admin/leadgen/auction/edit?bucket=bucket"+i
      }]}));
      await page.route("**/answer-buckets",r=>r.fulfill({json:{fields}}));
      for(const from of [ids.quote,null]){
        await e.open("part-choice",width,from);
        await page.locator('a[data-insp-view="part-answers-table"]:visible').first().click();
        const panel=page.locator('[data-insp-entry="part-answers-table"]:visible');
        const control=panel.locator('[data-insp-control$="/answers-drive-routing"]').first();
        const tab=await control.evaluate((n:any)=>n.closest("[data-insp-tab]").getAttribute("data-insp-tab"));
        await e.tab(tab);
        await reveal(control);
        const rows=control.locator("li:visible");
        await expect.poll(()=>rows.count()).toBe(2);
        for(let i=0;i<2;i++){
          const row=rows.filter({hasText:choices[i].label});
          expect(await row.innerText()).toContain("River · Group "+i);
          expect(await row.locator("a").getAttribute("href")).toBe(fields[i].buckets[0].href);
        }
      }
    } finally {await e.stop();}
  },160000);

  for (const entry of ["part-email","part-button"]) browser("order:65 shipped roles survive a press and then Save "+entry+" "+width,async()=>{
    const {startEditor}=await import("./helpers/dyn-look-p05-editor");
    const {chooseElement,studioControl}=await import("./helpers/part-style");
    const e=await startEditor();
    try {
      const {page,ids}=e;
      const node=e.part(entry);
      delete node.design_overrides;
      delete node.props.dyn;
      if(entry==="part-button") node.design_overrides={buttonBackground:"accent"};
      else node.props.dyn={field_appearance:{border_colour:"brand_primary"}};
      e.setPart(entry,node);
      const own=()=>JSON.parse((e.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(ids.funnel) as any).theme_json||"{}");
      const before=own();
      await e.open(entry,width,ids.quote+"&funnel="+ids.funnel);
      await e.tab("Style");
      const row=page.locator(`[data-insp-control^="${entry}/style/"][data-insp-control$="look-for-the-whole-funnel"]`).first();
      await reveal(row);
      const press=page.waitForResponse(r=>r.url().endsWith("/r6-m02/funnel-look") && r.request().postDataJSON()?.save===true);
      await row.locator("button:visible").first().click();
      await page.locator("dialog.studio-confirm:visible").getByRole("button",{name:"Use",exact:true}).click();
      expect((await press).ok()).toBe(true);
      await page.waitForURL(u=>u.searchParams.get("q")===node.question_id);
      await page.waitForLoadState("load");
      const given=own(), stored=e.part(entry);
      const role=entry==="part-email"?"input":"button";
      expect(given.looks[role]).not.toEqual(before.looks?.[role]);
      await e.tab("Style");
      if(entry==="part-email"){
        const style=page.locator('[data-insp-entry="part-email"] [data-insp-tab="Style"]');
        await chooseElement(style,"input");
        await studioControl(style.locator('[data-look-preset="part-email/style/width"] [data-look-control="chips"]')).pick("S");
      } else await page.locator('[data-insp-control^="part-button/style/"]:not([data-insp-control$="look-for-the-whole-funnel"]) button[aria-pressed="false"]:visible:enabled').first().click();
      await e.save();
      expect(e.part(entry)).not.toEqual(stored);
      expect(own()).toEqual(given);
    } finally {await e.stop();}
  },180000);

  browser("R7-476 AI Pictures cost, shape, cutout, crop and usage "+width,async()=>{
    const {startMedia,png}=await import("./helpers/media-browser");
    const {SEC}=await import("./helpers/dyn-look-s6-apply");
    const {call}=await import("./helpers/x06-a2-sqlite");
    const m=await startMedia({OPENAI_API_KEY:"test-only"});
    try {
      const {page,db}=m;
      db.prepare("INSERT INTO prompt_presets (slug,name,category,prompt_template) VALUES ('local-photo','Local photo','image','A photo.')").run();
      const file=new FormData();
      file.append("file",new File([new Uint8Array(png(300,400))],"bicycle.png",{type:"image/png"}));
      file.append("site_id","visitor");
      expect((await m.request("/api/admin/media/upload",{method:"POST",body:file})).ok).toBe(true);
      const [image]=m.rows("bicycle.png");
      const parts=[
        {type:"ImageBlock",question_id:"photo",props:{source:"media",logoMediaId:image!.storage_key,alt:"A bicycle",dyn:{picture:{crop_to:"top"}}}},
        {type:"ImageCardAnswerGrid",question_id:"cards",question_key:"trip",internal_field:"trip",answer_type:"enum",props:{label:"How do you travel?"},
          choices:["Walk","Ride"].map(value=>({label:value,value,analytics_id:value.toLowerCase(),imageMediaId:"old/before.png",image_alt:value}))},
        {type:"ContinueButton",question_id:"go",props:{label:"Next"}}];
      expect((await call(db,"PATCH","/api/admin/leadgen/sections/"+SEC.a,{content_json:{components:parts}})).status).toBe(200);
      const generated:any[]=[];
      await page.route("**/api/admin/ai/image",async r=>{
        const body=r.request().postDataJSON();
        if(body.estimate||body.preview) return r.fallback();
        generated.push(body);
        await r.fulfill({json:{storage_key:image!.storage_key,set:body.set,quota:{used:1,limit:10}}});
      });
      await page.setViewportSize({width,height:900});
      await page.goto(m.origin+"/admin/leadgen/sections/"+SEC.a+"/edit?quote_id=61");
      const pick=async(id:string)=>page.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first().evaluate((e:any)=>e.click());
      await page.waitForFunction(()=>!!(globalThis as any).__LG_INSPECTOR__?.studio);
      await pick("cards");
      const panel=page.locator('[data-insp-entry="part-picture-answers"]:visible');
      const actions=panel.locator('[data-insp-control="part-picture-answers/content/pictures"]');
      await panel.locator("[data-inspector-choices] [data-choice-row]").first().evaluate((e:any)=>e.click());
      await secondary(actions.locator("[data-picture-library]").first());
      await actions.locator("[data-ai-create]").first().click();
      const picker=page.locator("#lg-media-picker");
      await picker.locator("[data-ai-one]").click();
      await picker.locator("#lg-media-ai-prompt").fill("A bicycle");
      await picker.locator("#lg-ai-size").selectOption("tall_3_4");
      await picker.locator("#lg-ai-background").selectOption("remove");
      await expect.poll(()=>picker.locator("[data-ai-cost]").innerText()).toMatch(/1 picture.*\d+ of \d+/);
      expect(generated).toHaveLength(0);
      await picker.locator("#lg-media-ai-generate").click();
      await expect.poll(()=>picker.locator("[data-ai-use]").isEnabled()).toBe(true);
      expect(generated).toEqual([expect.objectContaining({shape:"tall_3_4",background:"remove"})]);
      expect(await picker.locator("[data-ai-tile] img").getAttribute("src")).toContain(image!.storage_key);
      await picker.locator("[data-ai-use]").click();
      await pick("photo");
      const picture=page.locator('[data-insp-control="part-picture/content/picture"]:visible');
      await picture.getByRole("button",{name:"Library",exact:true}).first().click();
      const used=picker.locator(`[data-media-pick="${image!.storage_key}"]`).locator("..");
      await expect.poll(()=>used.innerText()).toMatch(/used in 1 place\b/);
      await picker.locator("#lg-pictures-tab-2").click();
      const face=picker.locator('[data-crop-to="face"]');
      expect(await face.getAttribute("aria-pressed")).toBe("false");
      await face.click();
      expect(await face.getAttribute("aria-pressed")).toBe("true");
      await picker.locator("#lg-media-picker-close").click();
      const current=await page.evaluate(()=> (globalThis as any).__LG_INSPECTOR__.studio.draftSection().content.components);
      expect(current[0].props.dyn.picture.crop_to).toBe("face");
      expect(current[1].choices[0].imageMediaId).toBe(image!.storage_key);
    } finally {await m.stop();}
  },180000);
}

// A complete walk in the two widths of the operator command. Browser navigation
// is local. The target reads the section and funnel again on every measurement.
browser("CT-F3 / ST-003 walk, import, compare, save and independently remeasure both widths",async()=>{
  const {startMedia}=await import("./helpers/media-browser");
  const {SEC,FUNNEL}=await import("./helpers/dyn-look-s6-apply");
  const {themeLookSheet,partLookSheet}=await import("../src/public/leadgen/look/css");
  const {renderComponent}=await import("../src/public/leadgen/components/presets");
  const {defaultFunnelDesign}=await import("../src/public/leadgen/designs/default-funnel/tokens");
  const m=await startMedia();
  const dir=mkdtempSync(join(tmpdir(),"copy-walk-"));
  const hosts=join(dir,"hosts.json"), out=join(dir,FUNNEL);
  const pattern={source:"/blocked-fixture/",flags:"i"};
  writeFileSync(hosts,JSON.stringify({track_hosts:["blocked.invalid"],our_paths:["/blocked-fixture/"],events_re:pattern,stub_bad_re:pattern,
    p0_track_re:pattern,p0_account_re:pattern,p0_ourpath_re:pattern,p0_our_hosts_re:{source:"127\\.0\\.1",flags:""},payframe_re:pattern}));
  const json=(file:string)=>JSON.parse(readFileSync(join(out,file),"utf8"));
  const theme=()=>JSON.parse((m.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as any).theme_json);
  const ids=screens.map((_,i)=>"lgs_"+String(i+61).padStart(26,"0"));
  const read=()=>ids.map(id=>JSON.parse((m.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as any).content_json));
  const label=(i:number)=>"Walking "+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26);
  const server=createServer((req,res)=>{
    if(!["/reference","/target"].includes(req.url!)){res.writeHead(404).end();return;}
    const ref=req.url==="/reference";
    const bp=defaultFunnelDesign.breakpoints;
    const levels={funnel:theme().looks};
    const contents=read();
    const css=themeLookSheet("#lg-funnel-root",levels,bp)+contents.map((c,i)=>partLookSheet("#s"+i,c.components,bp,{levels})).join("");
    const cards=contents.map((c,i)=>`<section id="s${i}" data-lg-section data-lg-section-id="${ids[i]}" ${i?"hidden":""}>
      ${renderComponent(c.components[0],defaultFunnelDesign)}
      ${i===58?"":'<button type="button" class="lg-btn lg-continue" onclick="this.parentNode.hidden=true;this.parentNode.nextElementSibling.hidden=false">Continue</button>'}</section>`).join("");
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>h1{font-size:20px}button{padding:12px 24px}
      ${ref?"h1{font-size:28px!important}#s0 h1{font-size:32px!important}":css}</style><main id="lg-funnel-root">${cards}</main>`);
  });
  try {
    for(const [i,id] of ids.entries()){
      const content=JSON.stringify({components:[{type:"QuestionHeadline",question_id:"title",props:{text:label(i)}}]});
      if(i<4) m.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(content,id);
      else {
        m.db.prepare("INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json) VALUES (?, ?, ?, 'quote_funnel','life', ?, ?)").run(61+i,id,label(i),label(i),content);
        m.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (61,61+?,?)").run(i,i);
      }
    }
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const base="http://127.0.0.1:"+(server.address() as {port:number}).port;
    const {page}=m;
    const open=async(width:number)=>{
      await page.setViewportSize({width,height:900});
      await page.goto(m.origin+"/admin/leadgen/sections/"+SEC.a+"/edit?quote_id=61&funnel="+FUNNEL);
      const file=page.locator("[data-copy-file]").first();
      await file.waitFor({state:"attached"});
      await reveal(file);
      await page.locator("[data-copy-reference]").fill(base+"/reference");
      await page.locator("[data-copy-ours]").fill(base+"/target");
      expect(await page.locator("[data-copy-command]").innerText()).toContain("npm run looks:copy");
    };
    const walk=async(after=false)=>promisify(execFile)("npm",["run","looks:copy","--","--reference",base+"/reference","--ours",base+"/target",
      "--out",out,"--hosts",hosts,"--guard-reference","--max","59",...(after?["--after"]:[])],{maxBuffer:16*1024*1024});
    const before=[theme(),read()];
    await open(390);
    await walk();
    const proposal=json("proposal.json");
    expect(proposal.theme.headline["text.size"]).toBe(28);
    expect(proposal.parts.some((p:any)=>p.section===SEC.a && p.key==="text.size" && p.value===32)).toBe(true);
    for(const width of widths){
      await page.setViewportSize({width,height:900});
      await page.locator("[data-copy-file]").setInputFiles(join(out,"proposal.json"));
      await page.locator("[data-copy-rule]").first().waitFor();
      await page.locator("[data-copy-exception]").first().waitFor();
      for(const mode of ["before","after"]) {
        const ready=page.waitForResponse(r=>r.url().includes("/sections/preview") &&
          Boolean(r.request().postDataJSON()?.copy_looks)===(mode==="after"));
        await page.locator(`[data-copy-preview="${mode}"]`).click();
        expect((await ready).ok()).toBe(true);
        const size=()=>page.frameLocator("[data-copy-frame]").locator("h1").first().evaluate((e:any)=>parseFloat(e.ownerDocument.defaultView.getComputedStyle(e).fontSize));
        if(mode==="after") await expect.poll(size).toBe(32);
        else expect(await size()).not.toBe(32);
      }
      expect([theme(),read()]).toEqual(before);
    }
    await page.locator("[data-copy-save]").click();
    await expect.poll(()=>page.locator("[data-copy-status]").innerText(),{timeout:30000}).toMatch(/^Saved/);
    expect(theme().looks.headline["text.size"]).toBe(28);
    await walk(true);
    const remaining=json("remaining.json").cards;
    for(const width of widths){
      const captures=["ref","ours","ours-after"].map(dir=>json("cap/"+dir+"-"+width+"/cards.json").cards);
      for(const cards of captures) expect(cards).toHaveLength(59);
      const paired=remaining.filter((r:any)=>r.width===width);
      expect(paired).toHaveLength(59);
      for(let i=0;i<59;i++){
        const [ref,old,after]=captures.map(cards=>cards[i].inv.rows.find((r:any)=>r.tag==="h1"&&r.t===label(i)));
        expect(parseFloat(old.fs)).toBe(20);
        expect(Math.abs(parseFloat(ref.fs)-parseFloat(after.fs))).toBeLessThan(0.5);
        for(let k=0;k<4;k++) expect(Math.abs(ref.box[k]-after.box[k])).toBeLessThanOrEqual(1);
        expect(paired[i].pixelPct).not.toBeNull();
        expect(paired[i].pixelPct).toBeLessThanOrEqual(1);
      }
    }
  } finally {server.close();await m.stop();}
},3600000);
