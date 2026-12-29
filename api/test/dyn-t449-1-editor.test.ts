import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, editSection, type Page } from "./helpers/t39-stage";
import { judge, labels, picture, twice } from "./helpers/cms-design";
import { col, design, report, settle, visible, visit } from "./helpers/dyn-t449-board";
import { openLake, layout, compareVisitor, pickCard, findTile, selectors, ready, unique, names, frameScreen } from "./helpers/dyn-t449-lake";

const widths=[390,1280] as const;
const hurdles="T449.1-4 P07:R7-052 ";
const tools=[
  ["Analytics label",'#lg-inspector-question-key,[aria-label="Analytics label"]'],
  ["Raw part JSON","[data-studio-node-json]"],
  ["Style presets","[data-preset-select]"],
  ["Colour overrides","[data-inspector-override-hex]"],
  ["Simulator",'[aria-label="State simulator"]'],
] as const;

async function look(p:Page,root:string,name:string,errors:string[],fits=true){
  await picture(p,"T449-"+name+"-"+p.viewportSize()?.width);
  const findings=[...await judge(p,{root,fits}),...twice(await labels(p,root))];
  errors.push(...findings.map(x=>x.rule+" "+x.says));
}
async function attempt(label:string,errors:string[],work:()=>Promise<void>){
  try{await work();}catch(e){errors.push(label+" "+String(e).split("\n")[0]!.slice(0,190));}
}
describe("piece 8",()=>{
  for(const width of widths)describe("Lake "+width,()=>{
    let lake:Awaited<ReturnType<typeof openLake>>;
    beforeAll(async()=>{lake=await openLake(width);},120_000);
    afterAll(async()=>{if(lake){await lake.close();lake.stage.db.close();}});
    it(hurdles+"Studio bar, canvas and layers "+width,()=>report("Open Lake, expected one Save, clear chrome and visitor drawing",async errors=>{
      const {page}=lake;
      await attempt("Layout",errors,()=>layout(lake));
      await attempt("Canvas",errors,()=>names(lake,[]));
      await attempt("Visitor",errors,()=>compareVisitor(lake));
      await attempt("One place",errors,()=>unique(lake,"section-layers"));
      await look(page,selectors.bar,"studio",errors);
      await look(page,selectors.list,"layers",errors,width===1280);
      const count=await page.getByRole("button",{name:"Save",exact:true}).count();
      if(count!==1)errors.push("Save × "+count);
    }),120_000);
    it(hurdles+"Add Number, Email and Text, then Delete "+width,()=>report("Select Card → Add, expected Number and Email, body Text after Card and Delete",async errors=>{
      const p=lake.page;
      await pickCard(lake);
      for(const name of ["Number","Email"])await attempt(name,errors,async()=>{
        const tile=await findTile(p,name);
        const id=await tile.getAttribute("data-part-id");
        if(id!=="part-"+name.toLowerCase())errors.push(name+" opens "+id);
      });
      const tile=await findTile(p,"Text");
      await frameScreen(lake,"add-parts");
      await attempt("One place",errors,()=>unique(lake,"add-parts"));
      await look(p,"#lg-add-parts-panel","add",errors,false);
      await tile.click();
      await ready(lake);
      const text=p.frameLocator(selectors.frame).getByText("New text",{exact:true});
      await text.waitFor();
      const tag=await text.evaluate((e:any)=>e.closest("h1,h2,h3,h4,h5,h6,[role=heading]")?.tagName);
      if(tag)errors.push("new text is heading "+tag);
      const layers=p.locator('[data-rail-tab="layers"]');
      if(await layers.getAttribute("aria-selected")!=="true")await layers.click();
      const row=p.locator('[data-outline-qid="card"]').first();
      const next=await row.evaluate((e:any)=>e.closest("li").nextElementSibling?.querySelector("[data-outline-words]")?.innerText);
      if(next!=="New text")errors.push("after Card saw "+next);
      const panel=selectors.settings;
      const tabs=await visible(p,panel+" [data-insp-tab-btn]").allInnerTexts();
      if(tabs.map(t=>t.trim()).join("|")!=="Content|Style|Animation|Show when")errors.push("Text tabs "+tabs);
      await look(p,panel,"new-text",errors,width===1280);
      await visible(p,"[data-outline-row]").filter({hasText:"New text"}).first().click();
      await p.keyboard.press("Delete");
      await ready(lake);
      if(await text.count()||await row.count()!==1)errors.push("Delete did not remove just New text");
    }),120_000);
    it("T449.1-3 P07:R8-055 developer tools "+width,()=>report("Open Studio and Developer for Lake, expected all five tools only in Developer",async errors=>{
      const p=lake.page;
      for(const developer of [false,true]){
        await p.goto(developer?EDITOR+"/admin/leadgen/developer?section="+lake.id:editSection(lake.id));
        await visible(p,selectors.bar).first().waitFor();
        await settle(p);
        if(await p.locator("html[data-developer]").count()!==Number(developer))errors.push("wrong page marker");
        const more=visible(p,selectors.more);
        if(await more.count())await more.first().click();
        if(!developer&&await visible(p,'[data-section-design],[data-studio-drawer-tab="design"]').count())errors.push("Design overrides on operator menu");
        if(await more.count())await p.keyboard.press("Escape");
        const designButton=visible(p,"[data-section-design]");
        if(developer&&await designButton.count())await designButton.first().click();
        for(const [name,css] of tools){
          const controls=p.locator(css);
          if(developer&&!await controls.count())errors.push(name+" absent from Developer");
          if(!developer&&await controls.filter({visible:true}).count())errors.push(name+" on plain Studio");
        }
        if(developer){
          for(const selector of ["[data-play-screen]","[data-studio-overlay-toggle]",'[data-insp-widget-slot="saved-values"]']){
            if(await p.locator(selector).count()!==1)errors.push("expected one "+selector);
          }
          await look(p,selectors.bar,"developer",errors);
          await look(p,selectors.settings,"developer-settings",errors,false);
        }
      }
    }),120_000);
  });
});

describe("piece 9",()=>{
  for(const width of widths){
    it(hurdles+"Offers, Settings and theme "+width,()=>report("Open funnel navigation, Settings and Theme, expected Offers, one Save and uninterrupted hex typing",async errors=>{
      const v=await visit(width);
      const {p}=v;
      try{
        const offers=visible(p,'nav a,nav button,[role=tab]').filter({hasText:/^\s*Offers\s*$/});
        if(await offers.count()!==1)errors.push("Offers × "+await offers.count());
        errors.push(...await design(p,".lg-qtabs","navigation"));
        const menu=async(action:string)=>{
          await col(p,"West").locator("[data-funnel-kebab]").click();
          await visible(p,'[data-board-menu=funnel] [data-menu-action="'+action+'"]').click();
          await settle(p);
        };
        await attempt("Settings",errors,async()=>{
          await menu("funnel-settings");
          const saves=p.getByRole("button",{name:"Save",exact:true}).filter({visible:true});
          if(await saves.count()!==1)errors.push("Settings Save × "+await saves.count());
          errors.push(...await design(p,"[data-funnel-settings]","settings",false));
        });
        await p.keyboard.press("Escape");
        await menu("theme");
        const box=visible(p,'input[placeholder*="#"],input[aria-label*="hex" i],input[value^="#"]:not([type=color])').first();
        await box.waitFor();
        const old=await box.elementHandle();
        await box.selectText();
        await p.keyboard.type("#3157AC");
        await settle(p);
        if(!old||!await old.evaluate((e:any)=>e.isConnected&&e.ownerDocument.activeElement===e&&e.value.toUpperCase()==="#3157AC"))errors.push("hex lost value, focus or input");
        await box.evaluate((e:any)=>e.closest("form,[role=tabpanel],section")?.setAttribute("data-t449-theme",""));
        errors.push(...await design(p,"[data-t449-theme]","theme",false));
      }finally{await v.close();}
    }),120_000);
  }
});

describe("piece 10",()=>{
  for(const width of widths)for(const choice of ["Open a link","Plan length"]){
    it(hurdles+choice+" "+width,()=>report("Lake → "+choice+" → Save, expected an actionable field hint for incomplete input",async errors=>{
      const lake=await openLake(width);
      const p=lake.page;
      try{
        const link=choice==="Open a link";
        if(link){
          await visible(p,'[data-outline-qid="next"] > [data-outline-row]').click();
        }else{
          await (await findTile(p,"Text")).click();
        }
        await ready(lake);
        const panel=visible(p,selectors.settings);
        const choose=async(pattern:RegExp)=>{
          const button=visible(panel,"button,[role=button],summary,label,[role=option],[role=tab]").filter({hasText:pattern}).first();
          if(await button.count()){await button.click();return true;}
          for(const box of await visible(panel,"select").all()){
            const option=box.locator("option").filter({hasText:pattern}).first();
            if(await option.count()){await box.selectOption({label:(await option.textContent())!.trim()});return true;}
          }
          return false;
        };
        await choose(link?/^(Action|On click|When pressed)$/i:/^(Insert value|Add value|Values|Insert answer)$/i);
        if(!await choose(link?/^Open a link$/i:/^Plan length$/i))throw new Error("expected "+choice+" in inspector, found "+(await panel.innerText()).slice(0,220));
        await ready(lake);
        const field=visible(panel,link?'input[type=url],input[placeholder*="http"],input[aria-label*="link" i]':'input[type=number],input[inputmode=numeric]').first();
        if(await field.count()){await field.fill("");await field.press("Tab");}
        const from=p.sent.length;
        await p.getByRole("button",{name:"Save",exact:true}).first().click();
        await p.waitForLoadState("networkidle",{timeout:1500}).catch(()=>{});
        await settle(p);
        const feedback=await visible(panel,'[role=alert],[aria-live],.form-help,[data-insp-error]').allInnerTexts();
        const refused=p.sent.slice(from).some(r=>r.status>=400);
        if((refused||!p.sent.slice(from).some(r=>r.method==="PATCH"&&r.status===200))&&
          !feedback.some(line=>(link?/link|url|address/i:/plan|days|length/i).test(line)&&!/validation failed|HTTP 400/i.test(line)))
          errors.push("no useful local hint, saw "+feedback.join(" "));
        await look(p,selectors.settings,link?"link":"plan",errors,width===1280);
      }finally{await lake.close();lake.stage.db.close();}
    }),120_000);
  }
});
