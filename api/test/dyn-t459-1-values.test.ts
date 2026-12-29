import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EDITOR, editSection, openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { T, WIDTHS, canvasText, read, openPlan, openWindow, pick, close, windowLook, stored, walk } from "./dyn-t225-page";
import { inspect } from "./helpers/dyn-t459-design";
import { offer, save } from "./helpers/dyn-t459-stage";

const ui = EDITOR + "/admin/leadgen";
const dialog = "dialog[open]:has([data-dyn-var-list])";
const next = {type:"ContinueButton", question_id:"go", props:{label:"Continue"}};
const target = (name:string) => '[data-dyn-var-target="l8-' + name + '"]';
const hosts = ["predicted_value_var","ab_variant_var","Named steps"];
const title = '[data-insp-control="part-headline/content/headline"]';
const box = (p: Tab) => p.locator(title + " [data-insp-input]:visible").first();
async function chooseTitle(p: Tab) {
  await p.locator('[data-outline-qid="own"] [data-outline-row]').first().click();
  if (!await box(p).isVisible()) await p.locator('[data-insp-tab-btn="Content"]:visible').first().click();
  await box(p).waitFor();
}

for (const [i,width] of WIDTHS.entries()) {
  describe("piece " + (6 + i), () => {
    let s: Stage;
    beforeAll(async()=>{s=await openStage({runtimeAssets:true});},T);
    afterAll(async()=>{await s?.close();});
    const page = async () => {
      const p = await s.open(width,900);
      p.setDefaultTimeout(10000);
      return p;
    };
    it("T459.3-16 S0:VALUES-MIXED-NAMES custom names in list and inserted field " + width, async()=>{
      const id = await offer(s,"Walk sale " + width);
      s.db.prepare("INSERT INTO leadgen_dyn_price_lists (product_offer_id,public_id,key,name,kind,position) SELECT id,?, 'sale','Walk sale','sale',0 FROM leadgen_dyn_product_offers WHERE public_id=?")
        .run("lgpr_"+"7".repeat(26),id);
      const w = await walk(s);
      // Older stored Checkout and number input, as in dyn-l8-public and dyn-g-w1-answers.
      s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({components:[
        {type:"NumberInputQuestion",question_id:"q_height",question_key:"height",internal_field:"height",answer_type:"number",props:{label:"Height",dyn:{units:{pair:"cm_ftin",start:"a"}}}},
        {type:"Checkout",question_id:"pay",props:{}},next]}),w.goal);
      s.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?, 'flow', ?)")
        .run(s.rowId("leadgen_quotes",w.quote),JSON.stringify({v:1,ads:{extra_click_ids:["Partner_7"]}}));
      const p = await openPlan(s,w,width);
      for(const [name,token] of [["Height unit","unitlabel_height"],["Price: Walk sale","price_in_sale"],["Click ID: Partner_7","click_partner_7"]] as const){
        const win=await openWindow(p);
        const got=win.rows.map(r=>r.name);
        if (!got.includes(name)) {
          expect.soft(false,"Opened {+}, saw " + got.filter(n=>/Height|Walk sale|Partner_7/.test(n)).join("/") + ", expected " + name).toBe(true);
          await close(p);
          continue;
        }
        await pick(p,name);
        const at=p.locator('[data-insp-entry="part-text"]:visible').first();
        expect.soft(await at.innerText(),"Inserted " + name + " expected same chip").toContain(name);
        expect.soft(await at.innerText()).not.toContain(token);
      }
      await p.close();
    },T);

    it("T459.3-18 S0:VALUES-NEW-SECTION-NOTE new Section Title {+} note " + width,async()=>{
      const p=await page();
      await p.goto(ui+"/sections/new");
      const insert = p.locator('[data-dyn-var-target="lg-section-headline"]:visible, [data-insp-control*="headline"] [data-dyn-var-target]:visible, [data-insp-control*="title"] [data-dyn-var-target]:visible').first();
      if (!await insert.isVisible()) {
        const section = p.locator('[data-insp-screen="screen-settings"]:visible, [data-outline-view="section"]:visible').first();
        if(await section.count()) await section.click();
      }
      await insert.click();
      const note = p.locator("[data-dyn-var-note]:visible").first();
      const got = await note.evaluate((e:any)=>{
        const css=e.ownerDocument.defaultView.getComputedStyle(e), range=e.ownerDocument.createRange();
        range.selectNodeContents(e);
        return [e.innerText,css.fontSize,css.color,range.getClientRects().length];
      });
      expect.soft(got.join("|"),"Pressed Title {+}, expected short single-line note").toBe("Open from a funnel to pick answers.|10.5px|rgb(138, 147, 163)|1");
      await inspect(p,dialog,"Open new section values");
      await p.close();
    },T);

    for (const way of ["twice","refused","offline","lost","other"]) it("T459.3-21 S0:UNLINKED-TITLE-BOX unlinked headline " + way + " " + width,async()=>{
      const q=await s.quote("Detached "+way,[{headline:"Section words",parts:[{type:"QuestionHeadline",question_id:"own",props:{text:"Own heading"}},next]}]);
      const section=String(q.sections[0]), url=editSection(section,String(q.id));
      const p=await page();
      await p.goto(url);
      await chooseTitle(p);
      const before=await box(p).inputValue();
      expect.soft(before,"Selected unlinked Title, field showed " + before + " expected Own heading").toBe("Own heading");
      const mine="The first step on your walking plan";
      await box(p).fill(mine);
      await box(p).blur();
      if (way==="twice") {
        await inspect(p,'[data-insp-entry="part-headline"]',"Headline");
        await expect.poll(()=>canvasText(p),{message:"Typed Title, expected updated phone"}).toContain(mine);
        expect.soft(await p.locator('[data-outline-qid="own"]').first().innerText(),"Typed Title, expected updated Layers").toContain(mine);
      }
      const savedText=()=>JSON.parse(stored(s,section)).components[0].props.text;
      const button="#lg-section-save";
      if(way==="other"){
        const other=await page();
        await other.goto(url);
        await chooseTitle(other);
        await box(other).fill("Newer words");
        await box(other).blur();
        await other.locator(button).filter({visible:true}).first().click();
        await expect.poll(savedText).toBe("Newer words");
        await Promise.all([p.waitForResponse(r=>r.request().method()==="PATCH"),p.locator(button).filter({visible:true}).first().click()]);
        expect(savedText(),"Saved stale Title, expected other window's words").toBe("Newer words");
        expect(await box(p).inputValue()).toBe(mine);
        await other.close();
      } else {
        await save(p,"/sections/"+section,button,way,async()=>await box(p).inputValue()===mine,s);
        expect(savedText(),"Saved unlinked Title expected part.props.text updated").toBe(mine);
        expect(s.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id=?").get(section)).toMatchObject({headline_text:"Section words"});
        await p.reload();
        await chooseTitle(p);
        expect(await box(p).inputValue()).toBe(mine);
        if(way==="twice"){
          const copy=structuredClone(JSON.parse(stored(s,section)).components[0]);
          copy.question_id="second_title";
          const other=await s.section("Copy of title",[copy,next]);
          const shared=await s.section("Welcome",[next]);
          const variant=await s.funnel("Versions",shared,[other]);
          const experiment=await s.send("POST","/funnels/"+variant.funnel+"/experiments",{});
          await s.send("POST","/experiments/"+experiment.public_id+"/start",{});
          await s.send("POST","/variants/"+variant.variant+"/fork",{});
          expect(JSON.parse(stored(s,other)).components[0].props.text).toBe(mine);
        }
      }
      await p.close();
    },T);
  });

  describe("piece " + (8+i),()=>{
    let s:Stage, id:string, q: Awaited<ReturnType<Stage["quote"]>>;
    beforeAll(async()=>{
      s=await openStage({runtimeAssets:true});
      id=await offer(s,"Membership");
      q=await s.quote("Steps",[{headline:"Start",parts:[next]}]);
    },T);
    afterAll(async()=>{await s?.close();});
    for(const host of hosts) describe(host,()=>{
      const templates=host==="Named steps";
      let p: Tab;
      const field=()=>p.locator(templates?"[data-l6-label]:visible":("#l8-"+host));
      const insert=()=>p.locator(templates?"[data-dyn-var-target]:visible":target(host)).filter({visible:true}).first();
      async function openHost(){
        if (templates) {
          await p.goto(ui+"/quotes/"+q.id+"/edit?funnel="+q.funnel+"#tab=templates");
          await p.locator('[data-tplbox-pick="progress"]:visible').first().click();
          await p.locator('input[name="lg-progress-style"][value="dyn_sections"]').first().check({force:true});
          if(!await field().count()) await p.locator("[data-l6-add]:visible").first().click();
          return;
        }
        await p.goto(ui+"/dyn/l8/offers/"+id);
        const tab=await p.locator(target(host)).first().evaluate((e:any)=>e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"));
        if(tab) await p.locator('[data-insp-tab-btn="'+tab+'"]:visible').first().click();
      }
      const press=async()=>{
        if(templates) await field().first().locator("..").locator("..").locator("[data-dyn-var-target]").first().click();
        else await insert().click();
      };
      const win=()=>p.locator(dialog);
      const dismiss=async()=>{if(await win().isVisible())await win().locator("[data-dyn-var-close]").click();};
      beforeAll(async()=>{p=await s.open(width,900);p.setDefaultTimeout(10000);await openHost();},T);
      afterAll(async()=>{await p?.close();});
      it("T459.3-20 S0:VALUES-WINDOW-OTHERS " +host+" T225 loading, failure, search and design "+width,async()=>{
        const path="**/api/admin/leadgen/dyn/variables*";
        let release=()=>{};
        const wait=new Promise<void>(resolve=>{release=resolve;});
        await p.route(path,async route=>{await wait;await route.fulfill({status:500,json:{error:"internal"}});});
        try{
          await press();
          const status=win().locator("[role=status]").first();
          const loading=await status.innerText();
          release();
          await expect.poll(()=>status.innerText()).not.toBe(loading);
          expect.soft(loading,host+" opened picker, expected Loading…").toBe("Loading…");
          expect.soft(await status.innerText(),host+" failed read, expected T225 retry").toBe("Values not loaded. Close, then open again.");
        } finally {release();await p.unroute(path);await dismiss();}
        await press();
        await win().locator("[data-dyn-var-list] button").first().waitFor();
        const snap=await read(p);
        const errors=snap.found ? windowLook(snap) : ["expected Insert a value, saw "+await win().locator("h2").innerText()];
        if(!snap.rows.some(r=>r.name==="Device type")) errors.push("missing Device type");
        await inspect(p,dialog,host+" {+}",errors);
        await win().locator('input[type="search"]').fill("zzzznothere");
        expect.soft(await win().innerText()).toContain("No value found.");
        await dismiss();
      },T);
      if(!templates) {
        it("T459.3-19 S0:VALUES-PREVIEW-ON-OFFER "+host+" no section preview "+width,async()=>{
          await dismiss();await press();
          await win().locator("[data-dyn-var-list] button").first().waitFor();
          expect((await win().innerText()).split("\n").filter(x=>/^Preview$|No sample visitor/i.test(x)).join(" "),host+" opened offer picker, expected no Preview").toBe("");
          await dismiss();
        },T);
        it("T459.3-17 S0:OFFER-VALUE-FIELD-CODE "+host+" visible name and stored code "+width,async()=>{
          await dismiss(); await press();
          await win().getByRole("button",{name:/Final predicted value/}).first().click();
          const check=async()=>{
            const group=p.locator(target(host)).first().locator("xpath=ancestor::*[contains(@class,'form-group')][1]");
            const got=await group.evaluate((el:any)=>{
              const rect=(e:any)=>e.getBoundingClientRect();
              const clear=el.querySelector("[data-dyn-var-clear]");
              const names=Array.from(el.querySelectorAll("input,span,[role=textbox]") as any[]).filter((e:any)=>e.getClientRects().length);
              const shown=names.map((e:any)=>e.value||e.innerText);
              const label=names.find((e:any)=>(e.value||e.innerText)==="Final predicted value");
              return {shown, gap:label&&clear?rect(clear).left-rect(label).right:-1};
            });
            expect.soft(got.shown.includes("Final predicted value") && !got.shown.join("").includes("ready:") && got.gap>=6,host+" picked Final predicted value, saw "+JSON.stringify(got)+" expected name only and 6px clear gap").toBe(true);
          };
          await check();
          const [res]=await Promise.all([p.waitForResponse(r=>r.request().method()==="PUT"),p.locator("[data-insp-host-save]:visible").first().click()]);
          expect(res.ok()).toBe(true);
          expect(res.request().postDataJSON()[host==="ab_variant_var"?"label_settings":"payment_settings"][host]).toBe("ready:final_predicted_value");
          await openHost();
          await check();
        },T);
      }
    });
  });
}

