import { afterAll, describe, it } from "vitest";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page, Locator } from "playwright";
import { EDITOR, openStage } from "./helpers/t39-stage";
import { stage, shown, overlay } from "./helpers/dyn-t215-rig";
import { check, finish } from "./helpers/dyn-t471-check";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";

const theme = {
  name: "Indigo 471",
  roles: { brand_primary:"#193A57",accent:"#F5C518",page_bg:"#DCEAF8",card:"#FFFFFF",
    text:"#193654",success:"#0E7C3A",error:"#B23A2C" },
  typography:{headline_font:"Newsreader",body_font:"Inter",base_px:16},
  controls:{field_height:"medium",button_size:"m",corners:"rounded"}
};
const dir=process.env.DESIGN_PICS || "/tmp/t471";
async function capture(p:Page,name:string){
  mkdirSync(dir,{recursive:true});
  await p.screenshot({path:join(dir,name+".png"),fullPage:true});
}
async function drive(action:string,run:()=>Promise<void>){
  try {await run();}
  catch(e){
    const msg=String(e instanceof Error?e.message:e).replace(/\s+/g," ");
    if(msg.includes("| saw "))throw e;
    throw new Error(action+" | saw "+msg.slice(0,210)+" | expected the requested control and its result");
  }
}
const visible=(x:Locator)=>x.filter({visible:true}).first();
const press=(p:Page,word:RegExp)=>visible(p.getByText(word)).click();

const tab=(p:Page,name:RegExp)=>visible(p.getByRole("tab",{name}).or(p.getByRole("button",{name}))).click();
const T={timeout:80000};

describe("piece 3",()=>{
  for (const width of [390,1280]) {
    it(`T471.1-12 P10:R3-06 choose a saved theme and read both preview documents ${width}`,T,()=>drive("pick Indigo in Preview",async()=>{
      const me=await stage(width,"above");
      try {
        const saved=await me.s.send("POST","/themes",theme);
        const id=saved.id??saved.theme?.id;
        check("create saved theme",id,"library id",!!id);
        await me.load();await me.make();await me.preview();
        const p:Page=me.p;
        const list=visible(overlay(p).locator("select"));
        const frames=shown(overlay(p).locator("iframe")) as Locator;
        const inks=async()=>Promise.all([0,1].map(async n=>{
          const word=visible(frames.nth(n).contentFrame().getByText("Welcome",{exact:true}));
          return word.evaluate(el=>getComputedStyle(el).color);
        }));
        const before=await inks();
        const option=list.locator("option").filter({hasText:theme.name});
        const value=await option.getAttribute("value");
        check("find Indigo in saved themes",value,"enabled choice",!!value);
        await list.selectOption(value!);
        for(const n of [0,1]){
          const f=frames.nth(n).contentFrame();
          await f.locator('body').getByText("Welcome",{exact:true}).first().waitFor();
          await f.locator('body').evaluate(async el=>{
            await el.ownerDocument.fonts.ready;
          });
        }
        const after=await inks();
        check("select saved Indigo and redraw phone and desktop", {before,after,selected:await list.inputValue()},
          "both Welcome labels change to the stored text colour",await list.inputValue()===value && after.every((c,i)=>c==="rgb(25, 54, 84)"&&c!==before[i]));
        await capture(p,"preview-"+width);
      } finally {await me.s.close();}
    }));

    it(`T471.1-8 P10:R7-465 type each plain name in Add part ${width}`,T,()=>drive("search Add part",async()=>{
      const me=await stage(width);
      try{
        await me.load();
        const p:Page=me.p;
        const search=visible(p.locator('[data-part-search]'));
        if(!await search.isVisible())await press(p,/^\+?\s*Add part$/i);
        const errors:string[]=[];
        for(const [word,key] of Object.entries({group:"group",headline:"headline",highlight:"highlight","before/after":"beforeafter",slides:"slides","fold-out":"foldout",sticky:"sticky",consent:"tick-box",checkout:"checkout"})){
          await search.fill(word);
          const entry=CATALOGUE.find(c=>c.id==="part-"+key)!;
          const tile=p.locator('[data-part-id="'+entry.id+'"],[data-entry-id="'+entry.id+'"],[data-add-part="'+entry.id+'"],[data-insp-entry="'+entry.id+'"]');
          if(!await visible(tile).isVisible())errors.push("type "+word+" | saw no matching tile | expected "+entry.name);
        }
        finish(errors);
      }finally{await me.s.close();}
    }));
  }
});

describe("piece 4",()=>{
  for(const width of [390,1280]){
    it(`T471.1-6 P10:R3-04 populated analytics beside each list name ${width}`,T,()=>drive("read list analytics",async()=>{
      const s=await openStage();
      try{
        const page=await s.open(width);
        const errors:string[]=[];
        for(const name of ["offers","sections","quotes","auctions"]){
          try{
            await page.goto(EDITOR+"/admin/leadgen/"+name);
            const table=visible(page.locator("table[data-lg-analytics]"));
            await table.waitFor({timeout:5000});
            const rows=table.locator("tbody tr[data-entity-id]");
            const cells=rows.locator("td[data-metric]");
            const keys=await cells.evaluateAll(xs=>Array.from(new Set(xs.map(x=>x.getAttribute("data-metric")!))));
            check("load "+name+" metric columns",keys,"named metrics",keys.length>0);
            const values=Object.fromEntries(keys.map((key,n)=>[key,/rate|ratio|percent|ctr|cr$/.test(key)?0.23:31+n]));
            const route="**/analytics?*";
            await page.route(route,r=>r.fulfill({json:{analytics:values}}));
            await page.reload();
            await cells.filter({hasText:/\d/}).first().waitFor({timeout:5000});
            const seen=await rows.evaluateAll(rs=>rs.map(row=>{
              const label=(row.querySelector("td a,td strong")??row.querySelector("td")!).getBoundingClientRect();
              return Array.from(row.querySelectorAll("td[data-metric]")).map(c=>{
                const b=c.getBoundingClientRect();
                return {key:c.getAttribute("data-metric")!,text:c.textContent?.trim()??"",right:b.left>=label.right-1&&b.width>0&&b.top<label.bottom&&b.bottom>label.top};
              });
            }));
            await capture(page,name+"-"+width);
            check("show "+name+" numbers right of each name",seen.flat().filter(c=>!c.right||!/[0-9]/.test(c.text)),
              "known counts on every row",seen.length>0&&seen.every(row=>row.length===keys.length&&row.every(c=>c.right&&/\d/.test(c.text)&&
                (values[c.key]===0.23?/23/.test(c.text):c.text.replace(/,/g,"").includes(String(values[c.key]))))));
            await page.unroute(route);
          } catch(e){errors.push("open "+name+" | saw "+String(e).split("\n")[0]+" | expected populated numbers beside each name");}
        }
        finish(errors);
      }finally{await s.close();}
    }));
  }
});

async function namedTheme(width:number){
  const s=await openStage({seedOffers:false,runtimeAssets:true});
  try{
    const made=await s.send("POST","/themes",theme);
    const id=made.id??made.theme?.id;
    check("save Indigo",id,"saved theme id",!!id);
    const p=await s.open(width);
    const read=async()=> (await s.send("GET","/themes")).items.find((t:Record<string,string>)=>t.id===id);
    const load=async()=>{
      await p.goto(EDITOR+"/admin/leadgen/themes?theme="+id);
      await p.locator('[data-insp-control]').first().waitFor({state:"attached"});
    };
    await load();
    return {p,read,load,s,id};
  }catch(e){await s.close();throw e;}
}
async function savePanel(p:Page,path:RegExp){
  const reply=p.waitForResponse(r=>path.test(r.url())&&["PUT","PATCH","POST"].includes(r.request().method()));
  await visible(p.getByRole("button",{name:/^Save$/i})).click();
  const res=await reply;
  check("press Save",res.status(),"successful response",res.ok());
}
describe("piece 5",()=>{
  for(const width of [390,1280]){
    let ui:Awaited<ReturnType<typeof namedTheme>>|undefined;
    const screen=async()=>ui??=await namedTheme(width);
    afterAll(async()=>{await ui?.s.close();});
    it(`T471.1-19 P10:R7-416 switch selected answer style and reopen both fields ${width}`,T,()=>drive("choose selected answer style",async()=>{
      const {p,read,load}=await screen();
      const motion=p.locator('[data-insp-control$="/picked-answer-motion-stored-read-by-question-parts"]');
      for(const [label,style,answer] of [["Tick","mark","tick"],["Outline","wash","outline"],["Filled","wash","filled"]]){
        await tab(p,/^Motion$/i);
        const choice=motion.locator('[data-insp-option="'+label+'" i]');
        await choice.click();
        await savePanel(p,/\/themes\//);
        const saved=await read();
        check("choose "+label+" and read both stored fields",[saved.button_style?.selected??"wash",saved.dyn?.motion?.selected??"filled"],[style,answer]);
        await load();
        await tab(p,/^Motion$/i);
        check("reopen "+label,await choice.getAttribute("aria-pressed"),"true");
        await tab(p,/^Shapes$/i);
        const shape=visible(p.locator('[data-insp-option="'+style+'" i]'));
        check("open Shapes after "+label,await shape.getAttribute("aria-pressed"),"true");
        if(label==="Outline"){
          await shape.click();
          check("press Wash and return to Motion",await choice.getAttribute("aria-pressed"),"true");
        }
      }
    }));
    it(`T471.1-20 P10:R7-483 change colour, fix contrast, check Progress and unchanged Save ${width}`,T,()=>drive("edit saved theme",async()=>{
      const {p,load,read}=await screen();
      await load();
      await tab(p,/^Colou?rs$/i);
      const canvas=p.frameLocator("iframe.tm-canvas-frame").first();
      const ink=()=>canvas.locator("body").evaluate(el=>getComputedStyle(el).color);
      const before=await ink(),navigations:string[]=[];
      p.on("framenavigated",frame=>{if(frame===p.mainFrame())navigations.push(frame.url());});
      const text=visible(p.locator('[data-insp-control$="/text"] input, input[data-role="text"]'));
      await text.fill(theme.roles.page_bg);
      await text.blur();
      await visible(p.getByText(/readability|hard to read|contrast/i)).waitFor();
      const after=await ink();
      check("change text colour in preview",[before,after,navigations],"changed colour without a navigation",before!==after&&!navigations.length);
      await press(p,/^(Use it|Fix|Fix contrast)$/i);
      await savePanel(p,/\/themes\//);
      check("fix unreadable text",(await read()).roles.text,"different from background",(await read()).roles.text!==theme.roles.page_bg);
      await tab(p,/^Progress$/i);
      const saves=p.getByRole("button",{name:/^Save$/i}).filter({visible:true});
      check("open Progress",await saves.count(),1);
      const writes:string[]=[];
      p.on("request",r=>{if(/\/themes\//.test(r.url())&&r.method()==="PATCH")writes.push(r.method());});
      if(await saves.isEnabled())await saves.click();
      await p.waitForLoadState("networkidle");
      check("save unchanged theme",writes,[]);
    }));
  }
});

describe("piece 6",()=>{
  for(const width of [390,1280]){
    it(`T471.1-9 P10:R7-463 open old part, save, add same type and reopen ${width}`,T,()=>drive("reopen a seedless Text and insert Text",async()=>{
      const me=await stage(width);
      try{
        const {s,p,first}=me;
        const read=()=>JSON.parse(s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(first).content_json).components;
        const original=read();
        const old=original.find((c:{type:string})=>c.type==="TextBlock");
        delete old.props.role;
        s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({components:original}),first);
        await me.load();
        const save=visible(p.getByRole("button",{name:/^Save$/i}));
        if(await save.isEnabled())await save.click();
        await p.waitForLoadState("networkidle");
        check("open and save older Text",read(),original);
        const search=visible(p.locator('[data-part-search]'));
        if(!await search.isVisible())await press(p,/^\+?\s*Add part$/i);
        await search.fill("Text");
        await search.press("Enter");
        await savePanel(p,/\/sections\//);
        await me.load();
        const all=read().filter((c:{type:string})=>c.type==="TextBlock");
        check("add Text and reload",[all.length,all.find((c:{question_id:string})=>c.question_id===old.question_id),
          all.find((c:{question_id:string})=>c.question_id!==old.question_id)?.props?.role],[2,old,"body"]);
      }finally{await me.s.close();}
    }));
    it(`T471.1-17 P10:R3-05 set new section activity and vertical before mapping ${width}`,T,()=>drive("create section and inspect offer mapping",async()=>{
      const s=await openStage();
      try{
        const p=await s.open(width);
        await p.goto(EDITOR+"/admin/leadgen/sections/new");
        const name="Travel cover "+width;
        await visible(p.locator('[name="section_name"]')).fill(name);
        const activity=p.locator("[data-studio-activity]"),vertical=p.locator("[data-studio-vertical]");
        await activity.selectOption("quote_funnel");
        await vertical.selectOption("finance");
        await visible(p.locator('[name="headline_text"]')).fill(name);
        await savePanel(p,/\/sections(?:\?|$)/);
        const row=s.db.prepare("SELECT public_id, activity, vertical FROM leadgen_sections WHERE section_name=?").get(name);
        check("create section",[row?.activity,row?.vertical],["quote_funnel","finance"]);
        await p.reload();
        check("reload selectors",[await activity.inputValue(),await vertical.inputValue()],["quote_funnel","finance"]);
        await press(p,/offer mapping|map offers/i);
        const offers=s.db.prepare("SELECT offer_name,activity,vertical FROM leadgen_offers WHERE status='active'").all();
        const matches=offers.filter((o:Record<string,string>)=>o.activity===row.activity&&o.vertical===row.vertical);
        check("open mapping for saved section",matches.length,"some eligible and some excluded offers",matches.length>0&&matches.length<offers.length);
        for(const offer of offers)check("map "+offer.offer_name,await visible(p.getByText(offer.offer_name,{exact:true})).isVisible(),matches.includes(offer));
      }finally{await s.close();}
    }));
  }
});
