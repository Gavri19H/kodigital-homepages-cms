import { exactWait } from "./helpers/page-ready";
import { isDeepStrictEqual } from "node:util";
import { isPublicId, mintPublicId } from "../src/leadgen/ids";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { SECTIONS, editSection, openStage, type Stage, type Obj } from "./helpers/t39-stage";
import { go_on, save, stored, text, type Tab } from "./helpers/t41-stage";
import { openParents } from "./helpers/part-style";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { savedPart, customBadge, localName, cornerAtRim, testCorners, feedbackLine, phoneSurface, usageReview, accountHint, menuRows, menuJudge, menuSpacing, moreChoices, phoneActions, pictureRow, plant, refusalWords, serverWords, usageWords, type GlyphReader, withInk, toolLayout, toolMovement, groupDrawing, groupQuestionName, menuAction, canvasPoint, olderRing, pickedDesign, readable, refusedTile, failedCheck, groups, head, liveNotice, liveView, review, stableTrail, switchInput, textPlacement, tools, toolItems, type Surface } from "./helpers/t118-repair";

const cardName = "Morning walks beside the lake before the first train arrives";
const above = "Read every word above the card";
const screens = ["section-layers", "canvas-phone", "add-parts"] as const;
type Screen = typeof screens[number];
type Width = 390 | 1280;
function check(ok: unknown, rule: string, saw: unknown): asserts ok {
  if (!ok) throw new Error(rule + " — " + JSON.stringify(saw));
}

const saveFaults=["422","422-html","422-broken-body","409","500","non-json","no-answer","lost","lost-changed","lost-reverted","lost-other-window","lost-repeat","repeat-500","repeat-422",
  "id-only","missing-id","missing-revision","wrong-id","missing-content","unreadable-content"] as const;
const conflictLine="Changed in another window. Copy your change, reload, then save again.";

for (const mode of ["content","mapping"] as const)
  it("T118.2 row 4 — stale If-Match accepts only a no-op "+mode+" PATCH without writing",async()=>{
    const stage=await openStage({seedOffers:false});
    try {
      const {offer,target}=await mappingOffer(stage,"Lake receipt");
      const id=await stage.section("Stale "+mode,[text("note","Shore"),
        {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
        go_on()]);
      const path=sectionPath(id), initial=await stage.ask(path,{method:"GET"});
      const tag=initial.headers.get("etag");
      check(initial.ok && tag,"Opening revision",initial.status);
      const payload=(letter:string)=>{
        if (mode==="mapping") return {answer_maps:[{question_id:"town",offer_id:offer.id,
          offer_payload_field_path:target,provider_expected_type:"string",default_value:"Lake "+letter}]};
        const content=stored(stage,id);
        content.components[0].props.text="Shore "+letter;
        return {content_json:content};
      };
      const patch=(body:string)=>stage.ask(path,{method:"PATCH",headers:{"content-type":"application/json","if-match":tag},body});
      const body=JSON.stringify(payload("A")), first=await patch(body);
      const present=await stage.ask(path,{method:"GET"}), current=present.headers.get("etag");
      const snapshot=()=>{
        const db=stage.db, row=db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id) as Obj;
        return {row,maps:db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id=? ORDER BY id").all(row.id),
          offers:db.prepare("SELECT * FROM leadgen_section_available_offers WHERE section_id=? ORDER BY offer_id").all(row.id),
          changes:db.prepare("SELECT total_changes() AS count").get()};
      };
      const before=snapshot();
      check(first.status===200 && current && current!==tag && first.headers.get("etag")===current &&
        (mode==="mapping" ? before.maps.length===1 && (before.maps[0] as Obj).default_value==="Lake A" :
          stored(stage,id).components[0].props.text==="Shore A"),"First write changes the guarded value",
        {status:first.status,body:await first.text(),before});
      const again=await patch(body), record=await again.json() as Obj, after=snapshot();
      check(again.status===200 && again.headers.get("etag")===current && record.public_id===id &&
        isDeepStrictEqual(record,{...await present.json() as Obj,problems:[]}) && isDeepStrictEqual(before,after),
        "Stale no-op returns the current record and revision without touching any row",{before,after,record,status:again.status});
      const changed=await patch(JSON.stringify(payload("B"))), final=snapshot();
      check(changed.status===412 && isDeepStrictEqual(before,final),"One different letter must refuse the stale write",
        {before,final,status:changed.status});
    } finally { await stage.close(); }
  },25_000);

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let lake: Lake;
  beforeAll(async () => { lake = await openLake(width); }, 120_000);
  afterAll(async () => { await lake?.close(); }, 60_000);

  for (const change of ["same part","another part","Text inside Card"] as const)
    if (width===1280 || change==="same part")
      it("T118.2 row 4 — Design Words section-layers "+width+" lost text then another window changes "+change,
        ()=>lostTextConflict(lake,change),30_000);
  for (const kind of ["Card","Group","Question group"] as const)
    it("T118.1 row 4 — Design Canvas canvas-phone "+width+" reopens the whole "+kind+
      (kind==="Card" ? " after Top padding 3 then 16" : " after Save"),()=>savedContainer(lake,kind),35_000);

  it("T118.1 row 4 — Design Canvas canvas-phone "+width+" older frame without a logo leaves progress clear",
    ()=>olderFrameWithoutLogo(lake),60_000);
  for (const fault of ["422-html","422-broken-body"] as const)
    it("T118.2 row 4 — Design Words section-layers "+width+" creation POST "+fault+" and retry",
      ()=>createRefusal(lake,fault),25_000);
  it("T118.2 row 4 — Design Words section-layers "+width+" lost timer save and refused removal then retry",
    ()=>retryTimerRemoval(lake),25_000);
  it("T118.2 row 4 — Design Words section-layers "+width+" background check-save 422 and 500 without fields",
    ()=>fieldlessChecks(lake),25_000);

  it(`T118.1 row 1 — Design Canvas canvas-phone ${width} page fills Phone and Desktop from first paint`,
    ()=>canvasFill(lake),60_000);
  it(`T118.2 row 1 — Design Words section-layers ${width} live dot follows Edit a copy during refresh`,
    ()=>liveSeparator(lake),20_000);
  it(`T118.1 row 4 — Design Canvas canvas-phone ${width} custom size leaves the narrow part name clear`,
    ()=>narrowBadge(lake),20_000);
  for (const device of ["mobile","desktop"] as const)
    it(`T118.1 row 4 — Design Canvas canvas-phone ${width} ${device} keeps scroll through pick, label, move and undo`,
      ()=>scrollThroughRedraws(lake,device),30_000);

  it("T118.2 row 1 Lake opens on Phone with the complete single bar", async () => {
    await frameScreen(lake, "section-layers");
    const faults:string[]=[];
    await layout(lake).catch(e=>faults.push(String(e)));
    await bar(lake).catch(e=>faults.push(String(e)));
    check(!faults.length,"Layout",faults);
  }, 30_000);

  it("T118.1 row 1 no names at rest and the same drawing as a 390 visitor", async () => {
    await section(lake);
    const faults:string[] = [];
    await names(lake, []).catch(e=>faults.push(String(e)));
    await compareVisitor(lake).catch(e=>faults.push(String(e)));
    check(!faults.length,"Canvas",faults);
  }, 30_000);

  it("T118.1 row 2 only the precise target is named, without covering or moving anything", async () => {
    await section(lake);
    const still = await marks(lake);
    const faults = [];
    for (const target of ["Group", "Card", "Columns", "Inside"] as const) {
      try {
        await outside(lake);
        await point(lake, target);
        await names(lake, [target === "Inside" ? "Text" : target]);
        await unchanged(lake, still);
      } catch (e) { faults.push([target, String(e)]); }
    }
    check(!faults.length, "Canvas", faults);
  }, 30_000);

  it("T118.1 row 3 Tab to Card without activation leaves the canvas unnamed", async () => {
    await section(lake);
    await tabToCard(lake);
    await names(lake, []);
  }, 20_000);

  it("T118.1 row 4 press the name from Card padding and leave", async () => {
    const before = await pressName(lake);
    await names(lake, ["Card"]);
    await pickedPage(lake, before);
  }, 20_000);

  it("T118.1 row 5 selected name clears the inside top edge on scroll", async () => {
    await pressName(lake);
    await scrollCard(lake);
    await names(lake, ["Card"]);
  }, 20_000);

  it("T118.1 row 6 pick Section to clear Card", async () => {
    await pressName(lake);
    await names(lake, ["Card"]);
    await section(lake);
    await names(lake, []);
  }, 20_000);

  it("T118.1 row 7 pointing inside the picked Card shows exactly two clear names", async () => {
    await pressName(lake);
    await point(lake, "Inside");
    await names(lake, ["Card", "Text"]);
  }, 20_000);

  it("T118.2 row 2 Layers selection, icons, descriptions, condition and ellipsis", async () => {
    await section(lake);
    const before=await marks(lake);
    await pickCard(lake);
    const faults:string[]=[];
    await rows(lake).catch(e=>faults.push(String(e)));
    await pickedPage(lake,before).catch(e=>faults.push(String(e)));
    check(!faults.length,"Layers and Phone",faults);
  }, 20_000);

  it("T118.2 row 3 the hover title includes arrives", async () => {
    await pickCard(lake);
    await title(lake);
  }, 20_000);

  for (const screen of screens) describe(screen, () => {
    const add = screen === "add-parts";
    const canvas = screen === "canvas-phone";
    const findings: Finding[] = [];
    beforeAll(async () => {
      if (canvas) await section(lake);
      else await pickCard(lake);
      if (add) await openParts(lake);
      await frameScreen(lake, screen);
      await picture(lake.page, screen);
      for (const region of areas(screen)) findings.push(...await judge(lake.page, region));
      if (screen === "section-layers") {
        try { findings.push(...(await menu(lake)).findings); }
        catch (e) { findings.push({rule:"Controls",says:"More menu "+String(e)}); }
      }
    }, 30_000);

    if (add) it("T118.2 row 4 pressing Add twice leaves Parts open without adding a part", async () => {
      await parts(lake);
    }, 20_000);

    const design = (rule: string, run: () => Promise<void>) => it(`Design ${rule} ${screen} ${width}`, run, 30_000);
    const where = (fault: string) => `${screen} ${width} ${fault}`;
    design("Layout", async () => {
      await challenge(lake, "Layout", where("settings displaced across the phone"),
        selectors.settings, "transform:translate(-180px,-180px)!important", () => layout(lake));
    });
    design("One place", async () => {
      await challenge(lake, "One place", where(add ? "duplicate part tile" : "duplicate visible action"),
        action(screen), "duplicate", () => unique(lake, screen));
    });
    design("Canvas", async () => {
      const faults:string[] = [];
      if (add && width===390) await frameScreen(lake,"canvas-phone");
      try {
        await challenge(lake, "Canvas", where("permanent name on the first text"),
          selectors.canvas, "tag", () => names(lake, canvas ? [] : ["Card"])).catch(e=>faults.push(String(e)));
      } finally {
        if (add && width===390) await frameScreen(lake,screen);
      }
      if (canvas) {
        if (width===390) await phoneFrame(lake, "Section", faults);
        const before = await marks(lake);
        try {
          await pickCard(lake);
          await challenge(lake, "Canvas", where("Move up inside the phone"), selectors.phone,
            "tool", () => pickedPage(lake, before)).catch(e=>faults.push(String(e)));
          if (width===390) await phoneFrame(lake, "Card", faults);
          else await picture(lake.page,"canvas-phone-card");
        } finally {
          await section(lake);
          await frameScreen(lake, screen);
        }
      }
      check(!faults.length, "Canvas", faults);
    });
    const probes = {
      "Side panel": ["a third list tab", '<button role="tab">Extra</button>'],
      Words: ["a five word label", "<label>Choose a different part here</label>"],
      Controls: ["a slider", '<input type="range">'],
      Look: ["a bright pink label", '<label style="color:#ff0099!important">Wrong ink</label>'],
      Minimal: ["common control below fold", '<div style="padding-top:12000px"><button>Save</button></div>'],
      "Phone and computer": ["a tab on another line", ""],
    };
    for (const [rule, [fault, html]] of Object.entries(probes)) design(rule, async () => {
      const regions = areas(screen);
      const tabs = rule === "Side panel" || rule === "Phone and computer";
      const region = regions.find(r => tabs ? r.tabs : add && rule!=="Minimal" ? r.root===selectors.list : r.fits)!;
      const put = html
        ? `document.querySelector(${JSON.stringify(tabs ? selectors.tabs : region.root)}).insertAdjacentHTML("beforeend", '<div id="lakeFault" style="position:absolute;top:0;left:0;z-index:10000">${html}</div>')`
        : `(async () => {
            const el=document.querySelector("${selectors.tabs} [role=tab]:last-of-type");
            const was=el.getAttribute("style");
            window.undoLakeTab=()=>was===null ? el.removeAttribute("style") : el.setAttribute("style",was);
            el.style.setProperty("transition","none","important");
            el.style.setProperty("position","relative","important");
            el.style.setProperty("top","24px","important");
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          })()`;
      const undo=html ? 'document.getElementById("lakeFault")?.remove()' : 'window.undoLakeTab(); delete window.undoLakeTab';
      const caught = await breakIt(lake.page, region, rule, where(fault!), put, undo);
      check(caught, rule + " missed break", fault);
      const wrong = findings.filter(f => f.rule === rule || f.rule === "Clear");
      if (rule==="Side panel") await panelOpen(lake.page,canvas ? "section-settings" : "part-card");
      if (rule==="Look") {
        const target = canvas ? selectors.sizes : add ? selectors.tiles : "[data-studio-validation-chip]";
        await challenge(lake, rule, where("green border on "+(canvas ? "device bar" : add ? "tiles" : "Checks")),
          target, "border:1px solid #1F8A5B!important;transition:none!important", () => lines(lake,screen))
          .catch(e=>wrong.push({rule,says:String(e)}));
        await appearance(lake,screen).catch(e=>wrong.push({rule,says:String(e)}));
      }
      check(!wrong.length, rule, wrong);
    });
  });

  it(`T118.2 row 2 repair — Design Look add-parts ${width} all Add groups fold, fit and use the Layers names`, async () => {
    await catalogue(lake);
  }, 45_000);

  it(`T118.2 row 5 Design Look section-layers ${width} Page frame menu row`,async()=>{
    const {page}=lake;
    await frameScreen(lake,"section-layers");
    const pop=page.locator(selectors.menu);
    await page.locator(selectors.more).click();
    try {
      await pop.waitFor();
      const row=pop.locator("label").filter({hasText:/Page frame/i,visible:true});
      const issues=await menuSpacing(page,row,"section-layers Page frame");
      check(await row.count()===1 && !issues.length,"Look Page frame menu padding",{issues,menu:await pop.innerText()});
    } finally { if (await pop.isVisible()) await page.locator(selectors.more).click(); }
  },15_000);

  it("T118.2 row 5 repair — short menu names and switch after its label", async () => {
    await moreMenu(lake);
  }, 20_000);

  it("T118.2 row 6 repair — opening Used in again wins even when the first reply comes last", async () => {
    await usageRace(lake);
  }, 25_000);

  it("T118.2 row 6 repair — Used in leaves every row whole",async()=>{
    const {page}=lake;
    await frameScreen(lake,"section-layers");
    const {list,pressUsage,dismiss}=usageControls(page);
    try {
      await pressUsage();
      await list.getByText(/Lake walk/).first().waitFor({timeout:4000}).catch(()=>{});
      await page.evaluate(stable);
      await picture(page,"section-layers-used-in");
      check((await list.innerText()).includes("Lake walk"),"Used in needs the Lake funnel",await list.innerText());
      await usageEdges(lake,list);
      const issues=await usageReview(page);
      check(!issues.length,"Used in list",issues);
    } finally { await dismiss(); }
  },15_000);

  it(`T118.2 row 1 Design Layout section-layers ${width} unsaved dot keeps the status in place`,async()=>{
    const {page}=lake;
    await frameScreen(lake,"section-layers");
    const measure=()=>page.locator(selectors.bar).evaluate((bar:any)=>{
      const rect=(s:string)=>bar.querySelector(s).getBoundingClientRect();
      const dot=bar.querySelector("[data-studio-dirty-indicator]");
      return {right:rect("#lg-section-name").right,x:rect("[data-studio-status]").left,
        dirty:dot?.getAttribute("data-dirty")};
    });
    const before=await measure();
    const input=page.locator("#lg-section-name");
    try {
      await input.evaluate((e:any)=>{e.focus();e.setSelectionRange(e.value.length,e.value.length);});
      await page.keyboard.type("m");
      await page.evaluate(stable);
      const verify=async()=>{
        const now=await measure(), dx=now.x-before.x, growth=now.right-before.right;
        return before.dirty==="false" && now.dirty==="true" && dx>=-1 && dx<=Math.max(0,growth)+1
          ? [] : ["Layout unsaved dot moves status "+JSON.stringify({before,now,dx,growth})];
      };
      await picture(page,"section-layers-dot");
      const failures=await plant(page,page.locator("[data-studio-status]"),"Layout","section-layers displaced status",
        {css:"position:relative;left:16px"},verify);
      check(!failures.length,"Layout unsaved dot",failures);
    } finally { await page.reload(); await ready(lake); }
  },20_000);

  it(`Design Phone and computer section-layers ${width} empty and typed name`, async () => {
    await nameStates(lake);
  }, 25_000);
  it(`T118.2 row 1 — Design Words section-layers ${width} hover title follows clipping`,
    ()=>topNameTitle(lake),15_000);

  it(`Design Words section-layers ${width} refused usage list`, async () => {
    await refusedUsage(lake);
  }, 20_000);

  it("T118.1 row 4 repair — picking a choice keeps its tools clear and the question still", async () => {
    await choiceTools(lake);
  }, 30_000);

  it(`T118.2 row 2 — Design Words section-layers ${width} Move into and Move out`,async()=>{
    const {page}=lake;
    await pick(lake,'[data-outline-qid="above"] > [data-outline-row]');
    await frameScreen(lake,"section-layers");
    const details=page.locator(".studio-outline-tools > details").filter({has:page.locator("[data-outline-move-into]")});
    const trigger=details.locator(":scope > summary");
    await trigger.click();
    const root=".studio-outline-tools > details[open] > .builder-pop:has([data-outline-move-into])";
    const menu=page.locator(root);
    try {
      await menu.waitFor();
      await page.evaluate(stable);
      await picture(page,"section-layers-move");
      const read=()=>menu.evaluate((el:any)=>{
        const field=el.querySelector("[data-outline-move-into]");
        const out=el.querySelector('[data-outline-act="move-out"]');
        const seen={label:field?.getAttribute("aria-label"),prompt:field?.querySelector('option[value=""]')?.textContent?.trim(),
          selected:field?.selectedOptions[0]?.textContent?.trim(),out:out?.innerText.trim(),menu:el.innerText};
        return field?.checkVisibility() && out?.checkVisibility() && seen.label==="Move into" && seen.prompt==="Move into" &&
          seen.selected==="Move into" && seen.out==="Move out" ? [] : ["Words wrong move labels "+JSON.stringify(seen)];
      });
      const issues:unknown[]=await menuJudge(page,{root,fits:true});
      issues.push(...await menuRows(page,menu,"section-layers part menu"));
      issues.push(...await plant(page,menu.locator('[data-outline-act="move-out"]'),"Words","section-layers long Move out",
        {text:"Move out of the group"},read));
      issues.push(...await plant(page,menu.locator("[data-outline-move-into]"),"Words","section-layers missing Move into prompt",
        {text:"Move into a group"},read));
      const group=menu.locator("[data-outline-group] > summary");
      const arrow=async()=>{
        if (!await group.isVisible()) return ["Controls missing Group as fold"];
        const result=await group.evaluate((e:any)=>{
          const win=e.ownerDocument.defaultView, css=win.getComputedStyle(e);
          const before=win.getComputedStyle(e,"::before"), marker=win.getComputedStyle(e,"::marker");
          const glyph=(s:any)=>s.display!=="none" && s.visibility==="visible" && parseFloat(s.fontSize)>0 &&
            (/[^" ]/.test(s.content) && !["none","normal"].includes(s.content) || s.backgroundImage!=="none");
          const native=css.display==="list-item" && css.listStyleType!=="none" && marker.content!=='""';
          const icon=e.querySelector("svg, [aria-hidden=true]");
          const label=e.innerText.trim();
          return {label,arrow:native || glyph(marker) || glyph(before) || icon?.getBoundingClientRect().width>0 ||
            /^[▸▾▶▼▿▷›⌄⌃]/.test(label),before:before.content,marker:marker.content,list:css.listStyleType};
        });
        return result.arrow && result.label.endsWith("Group as") ? [] : ["Controls Group as needs a leading arrow "+JSON.stringify(result)];
      };
      issues.push(...await plant(page,group,"Controls","section-layers missing Group as fold",{css:"display:none"},arrow));
      if (await group.isVisible()) {
        await group.click();
        await page.evaluate(stable);
        await picture(page,"section-layers-group-as");
        const children=menu.locator("[data-outline-group] button:visible");
        const labels=await children.allInnerTexts();
        if (!labels.length) issues.push({rule:"Controls Group as must open",labels});
        issues.push(...await arrow(),...await menuJudge(page,{root,fits:true}),
          ...await menuRows(page,menu,"section-layers open Group as"));
      }
      check(!issues.length,"Layers move menu",issues);
    } finally {
      if (await menu.isVisible()) await trigger.click();
      await section(lake);
    }
  },20_000);

  it(`T118.1 row 4 — Design Words canvas-phone ${width} Title and other selected names agree with Layers`,async()=>{
    const id=await lake.stage.section("Morning",[
      {type:"QuestionHeadline",question_id:"heading",bind:"section_headline"},
      {type:"Subheadline",question_id:"intro",bind:"section_subheadline"},
      text("notice","Shore"),
      {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
      go_on("next")
    ],{activity:"Sample",vertical:"Sample",subheadline_text:"Welcome"});
    const {page}=await privateEditor(lake,id);
    const issues:string[]=[];
    try {
      await page.goto(editSection(id));
      await waitForUsage(page);
      const frame=page.frameLocator(selectors.frame);
      for (const key of ["heading","intro","notice","town","next"]) {
        const row=page.locator('[data-outline-qid="'+key+'"] > [data-outline-row]');
        await row.click();
        await row.and(page.locator('[aria-pressed="true"]')).waitFor();
        await frame.locator('[data-question-id="'+key+'"]').waitFor({state:"attached"});
        await frameScreen({...lake,id,page},"canvas-phone");
        await frame.locator('[data-question-id="'+key+'"]').evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
        await page.evaluate(stable);
        issues.push(...await selectedName(page,key));
        await picture(page,"canvas-phone-name-"+key);
      }
      check(!issues.length,"Words canvas part names",issues);
    } finally { await page.context().close(); }
  },25_000);

  it(`T118.1 row 4 — Design Canvas canvas-phone ${width} first free corner, else the nearest free place (T200)`,async()=>{
    const id=await lake.stage.section("Corner order",[
      {type:"Stack",question_id:"group",props:{gap_px:40},children:[
        text("word0","Air"),text("word1","Air"),
        {type:"CardPanel",question_id:"card",props:{padding:"m"},children:[text("inside","Inside")]},
        text("word2","Air"),text("word3","Air")
      ]},
      // Leave enough drawing below Card to scroll its frame to the rim.
      {type:"Stack",question_id:"below",props:{gap_px:40},
        children:Array.from({length:12},(_,i)=>text("below_"+i,"Valley"))},go_on()
    ],{activity:"Sample",vertical:"Sample"});
    const {page}=await privateEditor(lake,id);
    try {
      await page.goto(editSection(id));
      await waitForUsage(page);
      const issues:string[]=[];
      for (let blocked=0;blocked<=4;blocked++) {
        await page.locator(selectors.section).first().click();
        await page.frameLocator(selectors.frame).locator('[data-question-id="word3"]').waitFor();
        await page.evaluate(stable);
        issues.push(...await testCorners(page,canvasSelectors,blocked));
        await picture(page,"canvas-phone-corner-"+blocked);
        if (blocked===4) for (const offset of [3,2,1,0]) {
          issues.push(...await cornerAtRim(page,canvasSelectors,offset));
          await picture(page,"canvas-phone-corner-top"+(offset===3 ? "" : "-"+offset));
        }
      }
      check(!issues.length,"Canvas corner order",issues);
    } finally { await page.context().close(); }
  },25_000);

  for (const part of ["Card","Text","Button"] as const) {
    it(`T118.1 row 4 repair — picking ${part} on Phone moves nothing`, async () => {
      await pickWithoutMotion(lake,part);
    }, 20_000);
  }

  it("T118.1 row 1 repair — drag a side handle to narrow Trail", async () => {
    await trailGesture(lake,"drag");
  },20_000);
  for (const action of ["remove","key"] as const) {
    it(`T118.1 row 3 repair — ${action==="key" ? "Delete key" : "toolbar Delete"} removes only Pond, then Undo`, async () => {
      await trailGesture(lake,action);
    },20_000);
  }
  it("T118.1 row 2 repair — the older editor retains its orange answer ring", async () => {
    const page=await lake.stage.open(width,width===390 ? 844 : 900);
    try {
      await page.goto(editSection(lake.choice)+"?inspector=1");
      await olderRing(page,selectors.frame);
    } finally { await page.context().close(); }
  },20_000);
  for (const selection of ["question","answer"] as const) {
    it(`T118.1 row 3 repair — + Add choice above Phone with the ${selection} picked`, async () => {
      await trailGesture(lake,selection);
    },25_000);
  }
  for (const name of ["Pop-up","Answer toast","blocked","Exit offer"] as const) {
    it(`T118.2 row 4 repair — ${name} leaves Add open with one visible reason`,async()=>{
      await refusal(lake,name);
    },20_000);
  }
  for (const count of [0,1] as const) for (const reopen of [false,true]) {
    it(`T118.2 row 4 repair — Card check returns ${count} after Layers${reopen ? " then Add" : ""}`,async()=>{
      await staleCard(lake,count,reopen);
    },20_000);
  }
  it(`T118.1 row 1 Design Canvas canvas-phone ${width} question group and its question`,async()=>{
    await groupTools(lake);
  },30_000);
  it(`T118.1 row 2 Design Look canvas-phone ${width} picture answer tools`,async()=>{
    await pictureTools(lake);
  },40_000);
  it(`Design Words add-parts ${width} unavailable parts`,async()=>{
    await unavailableParts(lake);
  },25_000);
  for (const timing of ["during press","after Layers"] as const) {
    it(`T118.2 row 5 repair — Card usage 503 ${timing}`,async()=>{
      await earlyFailure(lake,timing);
    },20_000);
  }

  it(`T118.1 row 3 Design Canvas canvas-phone ${width} hidden Local stays accessible in Layers`,async()=>{
    const {page}=lake;
    const errors:string[]=[];
    for (const state of ["next","local"]) {
      await pick(lake,'[data-outline-qid="'+state+'"] > [data-outline-row]');
      await frameScreen(lake,"canvas-phone");
      await page.locator(selectors.phone).evaluate((p:any)=>{p.scrollTop=p.scrollHeight;});
      await page.evaluate(stable);
      await picture(page,"canvas-phone-hidden-"+state);
      errors.push(...await phoneSurface(page,selectors.phone,selectors.frame,state));
    }
    const badge=page.locator('[data-outline-qid="local"] [data-outline-badge]');
    const checkWhen=async()=>{
      const color=await badge.evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).color);
      return color==="rgb(91, 63, 214)" && (await badge.innerText()).trim()==="when" ? [] : ["Look Local when "+color];
    };
    errors.push(...await plant(page,badge,"Look","section-layers Local when",{css:"color:black"},checkWhen));
    await section(lake);
    check(!errors.length,"Canvas hidden part",errors);
  },25_000);

  for (const count of [0,1,2,"parent","refresh"] as const) {
    it(`T118.2 row 1 repair — Design Words section-layers ${width} usage in ${count} funnels`,async()=>{
      await usageCount(lake,count);
    },20_000);
  }
  for (const fault of ["fields","problems","warning","finding"] as const) {
    it(`T118.2 row 4 repair — Design Words section-layers ${width} server ${fault}`,async()=>{
      await namedProblems(lake,fault);
    },20_000);
  }
  for (const edit of ["name","part","same ETag"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} confirmed Save with ${edit}`,()=>normalizedSave(lake,edit),20_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} Medium replaces 17 px and the next save keeps it so`,
    ()=>mediumAfterExact(lake),60_000);
  for (const mode of ["repeat","simultaneous","invalid"] as const)
    it(`T118.2 row 4 — section creation handler ${mode} public id`,()=>createRequests(lake.stage,mode),15_000);
  for (const mode of ["committed","offline","edited","slow","missing-etag","twice","live",
      "read-offline","read-503","read-incomplete","different-record","patch-lost"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} new section answer lost ${mode}`,
      ()=>lostCreation(lake,mode),25_000);
  for (const field of ["plain","display_mode","continue_timing","subheadline_text"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} creation ${field==="plain" ? "keeps plain defaults" : "lost then reset "+field}`,
      ()=>creationDefaults(lake,field),25_000);
  for (const mode of ["lost","conflict","usage"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} typed during creation then ${mode==="usage" ? "usage Retry and Archive" : "PATCH "+mode}`,
      ()=>creationGuard(lake,mode),30_000);
  for (const change of ["condition","add-condition","border","add-border","unchanged"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} lost creation replay ${change}`,
      ()=>replayParts(lake,change),change==="add-condition" ? 90_000 : 30_000);
  for (const source of ["Used in","Add"] as const)
    it(`T118.2 row 1 — Design Phone and computer section-layers ${width} live refresh from ${source} protects Save`,
      ()=>newlyLive(lake,source),20_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} replayed removal after moving Local into Card`,
    ()=>removedCondition(lake,true),25_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} lost content save then another window maps Town`,
    ()=>mappingRecovery(lake,"content-conflict"),30_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} lost outline rename then another window maps Town`,
    ()=>mappingRecovery(lake,"rename-conflict"),30_000);
  for (const kind of ["content-only-conflict","rename-only-conflict"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} lost ${kind.split("-")[0]} save then another window changes only Town's mapping`,
      ()=>mappingRecovery(lake,kind),30_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} lost text then a draft name conflicts with another window mapping Town`,
    ()=>mappingRecovery(lake,"name-only-conflict"),30_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} lost Saves to rename carries Town's mapping and allows the next name`,
    ()=>mappingRecovery(lake,"saves-to"),30_000);
  for (const kind of ["rename","mapping"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} lost ${kind} alone is confirmed on retry`,
      ()=>mappingRecovery(lake,kind),25_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} vehicle mapping from ID back to Name`,
    ()=>vehicleName(lake),25_000);
  it(`T118.2 row 2 — Design Phone and computer section-layers ${width} sixteen parts with two marks`,
    ()=>markedLayerRows(lake),25_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} replayed removal of a condition`,()=>removedCondition(lake),25_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} concurrent outline rename`,()=>renameConflict(lake),20_000);
  for (const result of ["refused","offline","archived"] as const)
    it(`T118.2 row 4 — Design Controls section-layers ${width} slow Archive ${result}`,()=>slowArchive(lake,result),25_000);
  it(`T118.2 row 4 — Design Words section-layers ${width} offer mapping saves without send_as`,
    ()=>offerMapping(lake),25_000);
  for (const source of ["Add","Used in"] as const)
    it(`T118.2 row 4 — Design Words section-layers ${width} Save waits for a failed refresh from ${source}`,
      ()=>saveDuringUsage(lake,source),25_000);
  for (const fault of saveFaults) {
    it(`T118.2 row 4 repair — Design Words section-layers ${width} Save ${fault} and retry`,async()=>{
      await saveFault(lake,fault);
    },25_000);
  }
  for (const state of ["local","conflict","typing"] as const) {
    it(`T118.2 row 4 repair — Design Words section-layers ${width} Save ${state}`,async()=>{
      await saveState(lake,state);
    },25_000);
  }
  for (const fault of ["archive","first usage","list usage"] as const) {
    const row=fault==="list usage" ? 5 : 4;
    it(`T118.2 row ${row} repair — Design Words section-layers ${width} ${fault} refusal`,async()=>{
      await otherFault(lake,fault);
    },20_000);
  }
  for (const start of ["Section","Card","inside Card"] as const) {
    it(`T118.2 row 6 repair — Design Words add-parts ${width} Create account after ${start}`,async()=>{
      await createAccount(lake,start);
    },20_000);
  }

  for (const stale of ["end","before","inside"] as const) {
    it(`T118.2 row 4 Design Controls add-parts ${width} ignores stored ${stale} after reload`,async()=>{
      await storedPlacement(lake,stale);
    },30_000);
  }
  it("T118.2 row 3 repair — Adds after Card and the actual Text position agree", async () => {
    await placement(lake);
  }, 25_000);

  // Open the live question independently of timeout and retry support.
  describe("add-parts-live", () => {
    let live:Lake;
    const findings:Finding[]=[];
    beforeAll(async()=>{
      const page=await lake.stage.open(width,width===390 ? 844 : 900);
      live={...lake,page};
      try {
        const tile=await cardTile(live);
        await tile.click();
        await page.locator(liveView.root).waitFor({timeout:3500});
        await page.evaluate(stable);
        await picture(page,"add-parts-live");
        findings.push(...await review(page,liveView));
      } catch (e) {
        findings.push({rule:"Clear",says:"Opening live question "+JSON.stringify({
          error:String(e),add:await page.locator(selectors.list).allInnerTexts(),errors:page.said
        })});
      }
    },30_000);
    afterAll(async()=>{await live?.page.context().close();});
    const design=(rule:string,plant:()=>Promise<void>)=>it(`Design ${rule} add-parts-live ${width}`,async()=>{
      const wrong=findings.filter(f=>f.rule===rule || f.rule==="Clear");
      if (!findings.some(f=>f.rule==="Clear")) {
        await plant().catch(e=>wrong.push({rule,says:String(e)}));
      }
      check(!wrong.length,rule,wrong);
    },15_000);
    const accept="[data-part-card-accept]";
    design("Layout",()=>surfaceBreak(live,liveView,"Layout","button above notice",accept,
      "position:relative;top:-80px"));
    design("Phone and computer",()=>surfaceBreak(live,liveView,"Phone and computer","second button row",accept,
      "position:relative;top:40px"));
    design("Look",()=>surfaceBreak(live,liveView,"Look","pink confirm button",accept,
      "background-color:#ff0099"));
    design("One place",()=>challenge(live,"One place",`add-parts-live ${width} duplicate confirmation`,
      liveView.root+" "+accept,"duplicate",async()=>{
        const duplicates=twice(await live.page.locator(liveView.root).locator(liveView.items).filter({visible:true}).allInnerTexts());
        check(!duplicates.length,"One place",duplicates);
      }));
    for (const [rule,what,html] of [
      ["Words","five word label","<label>Choose a different part here</label>"],
      ["Controls","slider",'<input type="range">'],
      ["Minimal","control below window",'<div style="padding-top:12000px"><button>Save</button></div>'],
    ] as const) design(rule,async()=>{
      const fault=`<div id="lakeFault" style="position:absolute;left:0;top:0">${html}</div>`;
      const caught=await breakIt(live.page,{root:liveView.root,fits:true},rule,`add-parts-live ${width} ${what}`,
        `document.querySelector("${liveView.root}").insertAdjacentHTML("beforeend", '${fault}')`,
        'document.getElementById("lakeFault").remove()');
      check(caught,rule+" missed break",what);
    });
  });

  for (const fault of ["timeout","503"] as const) {
    it(`T118.2 row 4 repair — Add shows the failed live check (${fault}) and retries Card`, async () => {
      await retryCard(lake,fault);
    }, 30_000);
  }

  it("T118.2 row 1 repair — Layout adds both Spacer and Line and both survive Save and reload", async () => {
    await bothSpacers(lake);
  }, 45_000);
});

async function challenge(lake: Lake, rule: string, fault: string, selector: string, change: string, test: () => Promise<void>) {
  const before = await test().then(() => "", String);
  const saved = await lake.page.evaluateHandle(`(() => {
    const matches = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const mode = ${JSON.stringify(change)};
    const el = matches.find(e=>e.checkVisibility() && e.offsetWidth &&
      (mode !== "duplicate-new-tab" || (e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        /new\\s+tab/i.test(e.innerText || e.getAttribute("aria-label") || e.title))));
    if (!el) throw Error("missing " + mode + " in " + JSON.stringify(matches.map(e=>e.innerText)));
    if (mode === "duplicate" || mode === "duplicate-new-tab") {
      const clone = el.cloneNode(true); clone.id = "lakeFault"; el.after(clone);
    } else if (mode === "generic-refusal") {
      const original=[...el.childNodes];
      el.textContent="Not available here.";
      return [[el,original]];
    } else if (mode === "cover") {
      const r=el.getBoundingClientRect(), cover=document.createElement("div");
      cover.id="lakeFault";
      cover.style.cssText="position:fixed!important;pointer-events:auto!important;z-index:2147483647!important;"+
        "background:white!important;width:12px!important;height:12px!important;left:"+
        (r.left+r.width/2-6)+"px!important;top:"+(r.top+r.height/2-6)+"px!important";
      document.body.appendChild(cover);
    } else if (mode === "tool") {
      const tool = document.createElement("button");
      tool.id = "lakeFault"; tool.type = "button"; tool.textContent = "Move up";
      tool.setAttribute("data-studio-act", "move-up");
      tool.style.cssText = "position:absolute;top:40px;left:12px;z-index:10000";
      el.appendChild(tool);
    } else if (mode === "tag") {
      const doc = document.querySelector("#lg-studio-canvas-frame").contentDocument;
      const word = doc.querySelector('[data-question-id="above"]').getBoundingClientRect();
      const name = doc.createElement("span");
      name.id = "lakeFault";
      name.setAttribute("data-canvas-name", "above");
      name.setAttribute("aria-label", "Text");
      const style = doc.createElement("style");
      style.textContent = "#lakeFault::after{content:attr(aria-label)!important;color:black;font:12px Inter}";
      name.appendChild(style);
      name.style.cssText = "position:fixed;display:block!important;visibility:visible!important;opacity:1!important;top:"+word.y+"px;left:"+word.x+"px;background:white;z-index:10000";
      doc.body.appendChild(name);
    } else {
      const declarations = document.createElement("div").style;
      declarations.cssText = mode;
      return matches.map(el => {
        const original = el.getAttribute("style");
        for (const name of declarations) {
          el.style.setProperty(name, declarations.getPropertyValue(name), "important");
        }
        return [el, original];
      });
    }
    return [];
  })()`);
  let after: string;
  try {
    await lake.page.evaluate(stable);
    after = await test().then(() => "", String);
  }
  finally {
    await saved.evaluate((styles: any) => {
      for (const [el, original] of styles) {
        if (Array.isArray(original)) el.replaceChildren(...original);
        else if (original === null) el.removeAttribute("style");
        else el.setAttribute("style", original);
      }
    });
    await saved.dispose();
    await lake.page.evaluate(`{
      document.getElementById("lakeFault")?.remove();
      document.querySelector("#lg-studio-canvas-frame").contentDocument.getElementById("lakeFault")?.remove();
    }`);
  }
  check(after && after !== before, rule + " missed break", {fault, before, after});
  noteBreak(rule, fault, after);
  if (before) throw Error(before);
}

async function layout({page, width}: Lake) {
  const rects = await Promise.all([selectors.bar,selectors.list,selectors.canvas,selectors.settings].map(s => page.locator(s).first().boundingBox()));
  const [b,l,c,r] = rects;
  check(b && l && c && r && b.y + b.height <= l.y + 1 && (width === 390
    ? l.y + l.height <= c.y + 1 && c.y + c.height <= r.y + 1
    : l.x + l.width <= c.x + 1 && c.x + c.width <= r.x + 1 && l.width === 230 && r.width === 270
      && [l,c,r].every(a => Math.abs(a.y - l.y) <= 1)), "Layout", rects);
  const choice = await phoneChoice(page);
  check(choice === "Phone", "Layout", {choice});
  const items = await page.locator(selectors.bar).locator(
    '.studio-back,#lg-section-name,[data-studio-status],[data-studio-validation-chip],.builder-context>summary,[data-preview-show],#lg-section-save'
  ).filter({visible:true}).evaluateAll((els:any[])=>els.map(e=>{
    const r=e.getBoundingClientRect();
    return {name:e.value || e.innerText,x:r.x,right:r.right,y:r.y+r.height/2};
  }).sort((a,b)=>a.x-b.x));
  check(items.length===7 && items.every((m,i)=>m.x>=0 && m.right<=width && Math.abs(m.y-items[0]!.y)<=2 &&
    (!i || m.x>=items[i-1]!.right-0.5)),"Layout top row",items);
}

async function unique(lake: Lake, screen: Screen) {
  const controls = await actionNames(lake, screen);
  const wrong = twice(controls);
  if (screen==="add-parts" && await quickAdd(lake.page)) wrong.push({rule:"One place",says:"Quick add is visible"});
  check(controls.length > 1 && !wrong.length, "One place", {controls, wrong});
}

type Box = {x:number; y:number; width:number; height:number};
type Mark = Box & {text:string; paint?:string; clipped?:boolean};
async function names(lake: Lake, expected: string[]) {
  const {tags, tagObstacles, bounds, scale} = await marks(lake);
  const covers = (a: Box,b: Box) => Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>=scale
    && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>=scale;
  const faults = tags.map((a,i) => ({
    box:a, outside:a.x < bounds.x || a.y < bounds.y || a.x+a.width > bounds.x+bounds.width || a.y+a.height > bounds.y+bounds.height,
    covers:[...tagObstacles,...tags.slice(i+1)].filter(b => covers(a,b))
  }));
  check(JSON.stringify(tags.map(t=>t.text).sort()) === JSON.stringify([...expected].sort())
    && faults.every(f => !f.outside && !f.box.clipped && !f.covers.length), "Canvas", {expected, bounds, faults});
}

async function compareVisitor(lake: Lake) {
  const visitor = await visitorDrawing(lake);
  const canvas = await drawing(lake);
  compare("Canvas", visitor, canvas);
}

function compare(rule:string, a:Mark[], b:Mark[]) {
  check(a.length > 4 && a.length === b.length && a.every((v,i) => {
    const w = b[i]!;
    return v.text === w.text && v.paint === w.paint &&
      (["x","y","width","height"] as const).every(k => Math.abs(v[k]-w[k]) <= 1);
  }), rule, {expected:a, actual:b});
}

async function unchanged(lake: Lake, initial: Snapshot) {
  const now=await marks(lake);
  compare("Canvas", initial.ink, now.ink);
  compare("Canvas", Object.values(initial.positions), Object.values(now.positions));
}

async function pickedPage(lake:Lake, before:Snapshot) {
  await selectedCard(lake);
  const after = await marks(lake);
  // A Layers click can scroll the editor. Measure the page against the phone's
  // own inside edge, without resetting the phone's scroll after selecting Card.
  const relative = (snap:Snapshot) => Object.values(snap.positions).map(m=>({
    ...m, x:m.x-snap.pane.x, y:m.y-snap.pane.y
  }));
  const faults:string[]=[];
  for (const read of [relative, (snap:Snapshot)=>snap.drawing]) {
    try { compare("Canvas page moved on selection", read(before), read(after)); }
    catch (e) { faults.push(String(e)); }
  }
  check(!after.tools.length && !faults.length,"Canvas picked page",{tools:after.tools,faults});
}

const selectors = {
  bar: "[data-studio-topbar]",
  list: ".studio-cell-library",
  canvas: ".builder-desk",
  settings: ".studio-cell-inspector",
  tabs: ".studio-rail-tabs",
  phone: ".studio-cell-canvas",
  frame: "#lg-studio-canvas-frame",
  sizes: ".studio-canvas-switch",
  section: "[data-outline-current-section]",
  card: '[data-outline-qid="card"] > [data-outline-row]',
  more: "[data-studio-topbar] .builder-context > summary",
  menu: "[data-studio-topbar] .builder-context > .builder-pop",
  tiles: "#lg-add-parts-panel [data-part-id]",
};
type Lake = { sun:string; page:Tab; width:Width; stage:Stage; id:string; choice:string; close:()=>Promise<void>; prior?:string[] };

async function upload(page: Page, stage: Stage) {
  const data = await page.evaluate(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 2560;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#c3e5ff"; pen.fillRect(0,0,canvas.width,canvas.height);
    pen.scale(5,5);
    pen.translate(60,70); pen.fillStyle = "#ffb800";
    pen.beginPath(); pen.arc(0,0,30,0,2*Math.PI); pen.fill();
    for (let i=0;i<12;i++) { pen.rotate(Math.PI/6); pen.fillRect(-2,36,4,14) }
    return canvas.toDataURL().split(",")[1];
  })()`) as string;
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(Buffer.from(data, "base64"))], {type:"image/png"}), "sun.png");
  const reply = await stage.ask("/api/admin/media/upload", {method:"POST", body:form});
  const saved = await reply.json() as Obj;
  check(reply.status === 201 && saved.item?.storage_key, "Sun upload", saved);
  return String(saved.item.storage_key);
}

async function openLake(width: Width): Promise<Lake> {
  const stage = await openStage({seedOffers:false, usVisitor:true, runtimeAssets:true, ordinaryBrowser:true});
  try {
    const page = await stage.open(width, width === 390 ? 844 : 900);
    const sun = await upload(page, stage);
    // No bound headline part means the Section's Title switch is off.
    const id = await stage.section("Lake", [
      {type:"Stack",question_id:"group",props:{gap_px:2},children:[
        text("above", above),
        {type:"CardPanel",question_id:"card",props:{padding:"m",dyn:{name:cardName}},children:[text("inside","Inside")]},
        {type:"Columns",question_id:"columns",props:{ratio:"50/50",mobile:"keep"},children:[
          {type:"ImageBlock",question_id:"picture",props:{source:"media",logoMediaId:sun,alt:"Sun"}},
          text("right","Right")
        ]}
      ]},
      {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
      {...text("local","Local"),conditional:{when:"town",op:"eq",value:"Bath"}},
      go_on("next")
    ], {activity:"Sample",vertical:"Sample"});
    const choice = await stage.section("Trail", [{
      type:"ButtonAnswerGroup",question_id:"route",question_key:"route",internal_field:"route",
      answer_type:"enum",required:true,props:{label:"Pick a trail",auto_advance:true},
      choices:["Hill","Pond","Wood"].map(label=>({label,value:label.toLowerCase(),analytics_id:"route_"+label.toLowerCase()}))
    },text("trail_end","End of trail")],{activity:"Sample",vertical:"Sample",continue_mode:"auto_advance"});
    const quote = await stage.send("POST","/quotes",{
      quote_name:"Lake walk",funnel_name:"Lake walk",activity:"Sample",verticals:["Sample"],status:"active"
    });
    const quoteId = quote.public_id ?? quote.quote.public_id;
    const shared = await stage.send("GET","/quotes/"+quoteId+"/shared-page");
    check(!shared.shared_page,"Lake must have no shared page",shared);
    const first = quote.funnels[0];
    await stage.pages(first.variants[0].public_id, [id,choice]);
    const move = "/dyn/looks-move/" + first.public_id;
    const {token} = await stage.send("GET",move + "/compare");
    await stage.send("POST",move,{token});
    stage.link("one", quoteId, "lake");
    await page.goto(editSection(id));
    await waitForUsage(page);
    const lake = {page,width,stage,id,choice,sun,close:stage.close};
    await ready(lake);
    await section(lake);
    return lake;
  } catch (e) { await stage.close(); throw e; }
}

const stable = `(async () => {
  await document.fonts.ready;
  const frame = document.querySelector("#lg-studio-canvas-frame");
  for (const doc of [document, frame?.contentDocument]) if (doc) {
    for (const a of doc.getAnimations()) if (a instanceof doc.defaultView.CSSTransition) a.finish();
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
})()`;

// srcset may change the density-adjusted natural size. Check the aspect ratio
// of the 640 by 2560 upload on both hosts.
async function ready({page}: Lake) {
  await page.waitForFunction(`(() => {
    const doc = document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const img = doc?.querySelector('img[alt="Sun"]');
    return img?.complete && img.naturalWidth > 0 && Math.abs(img.naturalHeight/img.naturalWidth-4)<0.2 &&
      img.getBoundingClientRect().width > 0 &&
      doc.fonts.status === "loaded" && doc.querySelector('[data-question-id="inside"]');
  })()`, undefined, {timeout:8000});
  await page.evaluate(stable);
}

async function outside(lake:Lake) {
  await lake.page.mouse.move(2,2);
  await lake.page.evaluate(stable);
}

async function frameScreen(lake:Lake, screen:Screen) {
  const {page}=lake;
  await page.locator(screen === "canvas-phone" ? selectors.canvas : selectors.bar)
    .evaluate((el:any)=>el.scrollIntoView({block:"start"}));
  await outside(lake);
}

async function pick(lake: Lake, selector: string) {
  const {page} = lake;
  const layers = page.locator('[data-rail-tab="layers"]');
  if (await layers.getAttribute("aria-selected") !== "true") await layers.click();
  await page.locator(selector).click();
  await page.locator(selector+'[aria-pressed="true"]').waitFor();
  await page.locator(selectors.phone).evaluate((e:any,reset:boolean) => {
    if (reset) e.scrollTop = 0;
    e.scrollIntoView({block:"center"});
  },selector===selectors.section);
  await outside(lake);
  await ready(lake);
}
const pickCard = (lake:Lake) => pick(lake, selectors.card);
const section = (lake:Lake) => pick(lake, selectors.section);

async function tabToCard({page}: Lake) {
  const route = [];
  for (let i=0;i<40;i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(`({
      card: !!document.activeElement.closest('${selectors.card}'),
      label: document.activeElement.getAttribute("aria-label") || document.activeElement.innerText
    })`) as {card:boolean;label:string};
    route.push(at.label);
    if (at.card) { await page.evaluate(stable); return; }
  }
  check(false,"Tab never reached Card",route);
}

async function selectedCard({page}:Lake) {
  const picked = await page.locator("[data-outline-qid][data-outline-selected], [data-outline-qid]:has(> [data-outline-selected])")
    .evaluateAll((els:any[])=>els.map(el=>el.getAttribute("data-outline-qid")));
  check(picked.length===1 && picked[0]==="card","Card selection",picked);
}

async function phoneChoice(page:Page) {
  return (await page.locator('[data-canvas-switch][aria-pressed="true"]').allInnerTexts()).join();
}

async function phoneFrame(lake:Lake, picked:"Section"|"Card", faults:string[]) {
  const {page}=lake;
  await frameScreen(lake,"canvas-phone");
  if (picked==="Card") await picture(page,"canvas-phone-card");
  const probes = [
    ["line", "thin left edge", "border-left:2px solid black"],
    ["corners", "square bottom right", "border-bottom-right-radius:0"],
    ["width", "phone past right edge", "translate:410px 0"],
    ["gap", "phone too far below device row", "translate:0 80px"],
  ] as const;
  for (const [part, fault, css] of probes) {
    await challenge(lake, "Canvas", `canvas-phone 390 ${picked} · ${fault}`, selectors.phone,
      `transition:none!important;${css}!important`, async () => {
        await page.evaluate(stable);
        const seen = await page.locator(selectors.phone).evaluate((el:any, sizes:string)=>{
          const doc=el.ownerDocument, win=doc.defaultView, style=win.getComputedStyle(el);
          const r=el.getBoundingClientRect(), row=doc.querySelector(sizes).getBoundingClientRect();
          const edges=["Top","Right","Bottom","Left"].map(side=>({
            side, width:style["border"+side+"Width"], style:style["border"+side+"Style"],
            color:style["border"+side+"Color"]
          }));
          const corners=["TopLeft","TopRight","BottomRight","BottomLeft"].map(c=>String(style["border"+c+"Radius"]));
          let left=0, right=win.innerWidth;
          for (let p=el.parentElement;p;p=p.parentElement) {
            if (win.getComputedStyle(p).overflowX==="visible") continue;
            const start=p.getBoundingClientRect().left+p.clientLeft;
            left=Math.max(left,start);
            right=Math.min(right,start+p.clientWidth);
          }
          return {edges,corners,left:r.left,right:r.right,visible:[left,right] as const,
            rowBottom:row.bottom,top:r.top,gap:r.top-row.bottom};
        },selectors.sizes);
        const ok = {
          line: seen.edges.every(e=>e.width==="6px" && e.style==="solid" && e.color!=="rgba(0, 0, 0, 0)"),
          corners: seen.corners.every(c=>c.split(" ").every(v=>parseFloat(v)>0)),
          width: seen.left>=seen.visible[0] && seen.right<=seen.visible[1] && seen.right>seen.left,
          gap: seen.gap>=0 && seen.gap<=24,
        };
        check(ok[part], "Canvas phone "+part, {picked,seen});
      }).catch(e=>faults.push(String(e)));
  }
}

// Work in the frame's CSS pixels for comparison, and the editor's viewport pixels for the
// mouse and clipping. Reading all the rectangles in one frame avoids a mixed scroll state.
function inspect({editor, selectors:s, tagSelector}: {editor:boolean;selectors:typeof selectors;tagSelector:string}, glyphReader:GlyphReader) {
  const outer = globalThis as Obj;
  const root = outer.document;
  const frame = editor && root.querySelector(s.frame);
  const phone = editor && root.querySelector(s.phone);
  const doc = editor ? frame.contentDocument : root;
  const win = doc.defaultView;
  const visible = (el:any) => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0;
  const box = (r:any,text:string):Mark => ({x:r.x,y:r.y,width:r.width,height:r.height,text});
  const f = frame && frame.getBoundingClientRect();
  const scale = editor ? f.width/frame.offsetWidth : 1;
  const screen = (m:Mark) => editor ? {...m,
    x:f.x+(frame.clientLeft+m.x)*scale,y:f.y+(frame.clientTop+m.y)*scale,
    width:m.width*scale,height:m.height*scale,text:m.text
  } : m;
  const tagNodes = new Set<any>();
  const readTags = (scope:any) => {
    const found = new Set<any>(scope.querySelectorAll(tagSelector));
    // Also notice a plain text label placed beside the frame, or a leaf
    // whose name is painted by a different widget than the container's.
    for (const el of scope.querySelectorAll("span,b,div,button,label")) {
      if (!el.closest(tagSelector) && !el.children.length &&
          /^(Group|Card|Text|Columns|Picture|Button|Free text)$/.test(el.textContent.trim())) found.add(el);
    }
    return [...found].filter(visible).flatMap(el=>{
      tagNodes.add(el);
      const view=el.ownerDocument.defaultView, r=el.getBoundingClientRect();
      if (r.right<=0 || r.bottom<=0 || r.x>=view.innerWidth || r.y>=view.innerHeight) return [];
      const after=view.getComputedStyle(el,"::after");
      const paints = (style:any)=>style.display!=="none" && style.visibility==="visible" && Number(style.opacity)>0 &&
        parseFloat(style.fontSize)>0 && style.color!=="rgba(0, 0, 0, 0)" && style.clipPath!=="inset(50%)";
      const generated = paints(after) && (after.content.startsWith('"') ? after.content.slice(1,-1).trim()
        : after.content.includes("attr(aria-label") && el.getAttribute("aria-label")?.trim());
      const name=(paints(view.getComputedStyle(el)) && el.innerText?.trim()) || generated;
      if (!name) return [];
      let clipped = r.x<0 || r.y<0 || r.right>view.innerWidth+0.1 || r.bottom>view.innerHeight+0.1;
      for (let p=el;p;p=p.parentElement) {
        const b=p.getBoundingClientRect(), style=view.getComputedStyle(p);
        if (p===el) {
          clipped ||= style.overflowX!=="visible" && el.scrollWidth>el.clientWidth+1 ||
            style.overflowY!=="visible" && el.scrollHeight>el.clientHeight+1;
        } else {
          if (style.overflowX!=="visible" && (r.right<=b.left || r.left>=b.right) ||
              style.overflowY!=="visible" && (r.bottom<=b.top || r.top>=b.bottom)) return [];
          clipped ||= style.overflowX!=="visible" && (r.x<b.x-0.1 || r.right>b.right+0.1) ||
            style.overflowY!=="visible" && (r.y<b.y-0.1 || r.bottom>b.bottom+0.1);
        }
      }
      return [{...box(r,name),clipped}];
    });
  };
  const tags:Mark[] = editor ? [...readTags(doc).map(screen),...readTags(root.querySelector(s.canvas))] : [];
  const ink:Mark[] = [], drawing:Mark[] = [], glyphs=glyphReader(doc);
  const tagObstacles:Mark[]=[], lines=glyphReader(doc,true);
  const byId = (id:string) => doc.querySelector('[data-question-id="'+id+'"]');
  const add = (m:Mark, visitor:boolean, textRange=false) => {
    if (!m.width || !m.height) return;
    if (!textRange) { ink.push(screen(m)); tagObstacles.push(screen(m)); }
    if (visitor) drawing.push(m);
  };
  for (const el of doc.body.querySelectorAll("*")) {
    if (!visible(el) || tagNodes.has(el) || el.closest(tagSelector) || el.matches("script,style,option,template")) continue;
    const css=win.getComputedStyle(el);
    if (el.matches(".lg-card-panel,.lg-stack,.lg-columns")) {
      drawing.push({...box(el.getBoundingClientRect(),el.matches(".lg-card-panel")?"Card":el.matches(".lg-stack")?"Group":"Columns"),
        paint:[css.backgroundColor,css.borderRadius,css.padding,css.gap].join(" ")});
    }
    if (el.matches("img,input,button,textarea,select,[role=button],a[href],video")) {
      const label = el.matches("img") ? el.alt : el.matches("input") ? "input" : el.innerText.trim();
      add({...box(el.getBoundingClientRect(),label),paint:[css.backgroundColor,css.borderRadius,css.objectFit].join(" ")},
        ["Sun","Continue","input"].includes(label));
    }
    for (const n of el.childNodes) {
      if (n.nodeType!==3 || !n.data.trim()) continue;
      const t = n.data.trim();
      const range = doc.createRange(); range.selectNodeContents(n);
      if (editor) for (const r of lines(n))
        tagObstacles.push(screen({x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top,text:t}));
      if (editor) for (const r of glyphs(n))
        ink.push(screen({x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top,text:t}));
      const paint=[css.fontFamily,css.fontSize,css.fontWeight,css.color].join(" ");
      for (const r of range.getClientRects()) add({...box(r,t),paint},!!el.closest("[data-question-id]") ||
        ["Inside","Local","Town","Right","Read every word above the card","Continue"].includes(t),true);
    }
  }
  const top = drawing.find(m=>m.text==="Read every word above the card")?.y;
  // The visitor's surrounding page frame is outside this section.
  for (const m of drawing) if (top!==undefined) m.y-=top;
  if (!editor) return {drawing, width:win.innerWidth};
  const positions:Record<string,Mark> = {};
  for (const id of ["above","group","card","inside","columns","picture","right","next"]) {
    const node = byId(id);
    if (node) positions[id] = screen(box(node.getBoundingClientRect(),id));
  }
  const p = phone.getBoundingClientRect();
  const pane = {x:p.x+phone.clientLeft,y:p.y+phone.clientTop,width:phone.clientWidth,height:phone.clientHeight};
  // Lake has no choice question. Check where the contextual tools are mounted
  // even when dormant, and catch tools outside the pane that paint over it.
  const tools:Mark[]=[];
  for (const scope of [root,doc]) {
    for (const el of scope.querySelectorAll('[data-toolbar-cluster="choice"],[data-toolbar-cluster="structure"],[data-choice-act],[data-choice-value-chip],[data-studio-act="move-up"],[data-studio-act="move-down"]')) {
      const m=box(el.getBoundingClientRect(),el.getAttribute("aria-label") || el.innerText.trim() || el.getAttribute("data-toolbar-cluster"));
      const rect=scope===doc ? screen(m) : m;
      if (scope===doc || phone.contains(el) || (visible(el) && rect.x<p.right && rect.y<p.bottom &&
          rect.x+rect.width>p.left && rect.y+rect.height>p.top)) tools.push(rect);
    }
  }
  const left = Math.max(0,p.x+phone.clientLeft), y = Math.max(0,p.y+phone.clientTop);
  const bounds = {x:left,y,width:Math.min(outer.innerWidth,p.x+phone.clientLeft+phone.clientWidth)-left,
    height:Math.min(outer.innerHeight,p.y+phone.clientTop+phone.clientHeight)-y};
  const desk=box(root.querySelector(s.canvas).getBoundingClientRect(),"Canvas");
  return {tags,ink,tagObstacles,bounds,pane,desk,tools,drawing,positions,width:win.innerWidth,scale};
}
const tagSelector = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
const canvasSelectors={frame:selectors.frame,phone:selectors.phone,tags:tagSelector};
type Snapshot = {tags:Mark[];ink:Mark[];tagObstacles:Mark[];bounds:Box;pane:Box;desk:Box;tools:Mark[];drawing:Mark[];positions:Record<string,Mark>;width:number;scale:number};
async function marks(lake: Lake):Promise<Snapshot> {
  return await withInk(lake.page,inspect,{editor:true,selectors,tagSelector}) as Snapshot;
}
async function drawing(lake:Lake) {
  const result = await marks(lake);
  check(result.width===390 && result.scale>0 && result.scale<=1,"Canvas",result);
  return result.drawing;
}
async function visitorDrawing({stage}:Lake) {
  const visitor = await stage.open(390,844);
  try {
    await visitor.goto("https://one.test/lg/lake");
    await visitor.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await visitor.waitForFunction(`[...document.querySelectorAll('img[alt="Sun"]')].some(e=>e.complete && e.naturalWidth>0 && Math.abs(e.naturalHeight/e.naturalWidth-4)<0.2 && e.getBoundingClientRect().width>0)`);
    await visitor.evaluate(stable);
    const {drawing} = await withInk(visitor,inspect,{editor:false,selectors,tagSelector});
    check([above,"Inside","Right","Sun","input","Continue"].every(t=>drawing.some(m=>m.text===t))
      && !drawing.some(m=>m.text==="Local"), "Visitor", drawing);
    return drawing;
  } finally { await visitor.context().close(); }
}

async function point(lake:Lake, target:"Group"|"Card"|"Columns"|"Inside") {
  const {page}=lake;
  const {positions,ink,bounds}=await marks(lake);
  const {above:a,card:c,inside:i,picture:p,right:r,columns:k}=positions;
  const words = ink.filter(m=>m.text==="Inside").at(2);
  check(a&&c&&i&&p&&r&&k&&words,"Canvas",{positions,ink});
  const [x,y] = target==="Group" ? [c.x+c.width/2,(a.y+a.height+c.y)/2]
    : target==="Card" ? [c.x+c.width/2,(c.y+i.y)/2]
    : target==="Columns" ? [(p.x+p.width+r.x)/2,k.y+12]
    : [words.x+words.width/2,words.y+words.height/2];
  check(x>bounds.x && x<bounds.x+bounds.width && y>bounds.y && y<bounds.y+bounds.height &&
    (target!=="Group" || c.y>a.y+a.height) && (target!=="Columns" || r.x>p.x+p.width),
    "Canvas pointer",{target,x,y,positions,bounds});
  await page.mouse.move(x,y);
  await page.evaluate(stable);
}

async function pressName(lake:Lake) {
  await section(lake);
  const before=await marks(lake);
  await point(lake,"Card");
  const {tags}=await marks(lake);
  const card = tags.find(t=>t.text==="Card");
  check(card,"Canvas Card name",tags);
  const x=card.x+card.width/2,y=card.y+card.height/2;
  await lake.page.mouse.move(x,y,{steps:12});
  await lake.page.evaluate(stable);
  const there = (await marks(lake)).tags;
  check(there.some(m=>m.text==="Card" && x>=m.x && y>=m.y && x<=m.x+m.width && y<=m.y+m.height),
    "Canvas name under pointer",there);
  await lake.page.mouse.click(x,y);
  await outside(lake);
  await ready(lake);
  await selectedCard(lake);
  return before;
}

async function scrollCard(lake:Lake) {
  const snap = await marks(lake);
  const delta=snap.positions.card!.y-snap.bounds.y;
  await lake.page.locator(selectors.phone).evaluate((el:any,dy:number)=>{el.scrollTop+=dy;},delta);
  await lake.page.evaluate(stable);
  const now = await marks(lake);
  check(delta>1 && Math.abs(now.positions.card!.y-now.bounds.y)<=1,"Canvas at top",{delta,bounds:now.bounds,card:now.positions.card});
}

// Read what is painted, including the value in a one-line name field. Inner text
// ignores words hidden by the compact version of the bar.
async function bar({page,width}:Lake) {
  const narrow = width===390;
  const header = page.locator(selectors.bar);
  const seen = await header.evaluate((root:any)=>{
    const win = root.ownerDocument.defaultView;
    return [...root.querySelectorAll('a,button,summary,input,[data-studio-status],[role=button]')]
      .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.offsetWidth>1 && e.offsetHeight>1)
      .map(e=>{
        const r=e.getBoundingClientRect(), s=win.getComputedStyle(e);
        const words = (e.value || e.innerText).trim().replace(/\s+/g," ");
        return {words, x:r.x,end:r.right, y:r.y+r.height/2, top:r.top,bottom:r.bottom,
          cut:e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1,overflow:s.textOverflow,
          color:s.color,bg:s.backgroundColor,weight:s.fontWeight,size:s.fontSize};
      }).sort((a,b)=>a.x-b.x);
  });
  const usage=/^In 1 funnel$/;
  const expected = [narrow?/^‹$/:/^‹ Sections$/, /^Lake$/, /^Active$/, ...narrow?[]:[usage],
    /^Checks\b/, /^⋯$/, narrow?/^▶$/:/^(▶ )?Preview$/, /^Save$/];
  const truncated = !!seen[1]?.cut || seen[1]?.words.endsWith("…");
  const spoken = await Promise.all(["Sections","Preview"].map(name=>header.getByRole("link",{name,exact:true})
    .or(header.getByRole("button",{name,exact:true})).count()));
  const details = await menu({page});
  const correct = seen.length===expected.length && seen.every((m,i)=>
    (i===1 && truncated ? (m.overflow==="ellipsis" || /^L(?:a|ak)?…$/.test(m.words)) : expected[i]!.test(m.words) && !m.cut)
    && m.x>=0 && m.end<=width && m.top>=0 && Math.abs(m.y-seen[0]!.y)<=2 &&
    (!i || m.x>=seen[i-1]!.end-0.5));
  check(correct && (!narrow || spoken.every(n=>n===1) && /\bIn 1 funnel\b/.test(details.content))
    && (!truncated || /\bLake\b/.test(details.content)), "Layout section bar", {seen,spoken,menu:details.content});
}

async function menu({page}:Pick<Lake,"page">) {
  const pop = page.locator(selectors.menu);
  const trigger=page.locator(selectors.more);
  await trigger.click();
  try {
    await pop.waitFor();
    const content = await pop.innerText();
    const findings = await menuJudge(page,{root:selectors.menu},1);
    findings.push(...await borderFindings(page,selectors.menu));
    return {content,findings};
  } finally {
    if (await pop.isVisible()) await trigger.click();
    await page.mouse.move(2,2);
  }
}

const blue="rgb(234, 240, 246)", navy="rgb(27, 58, 92)", white="rgb(255, 255, 255)";
async function rail(page:Page, selected:"Layers"|"Add") {
  const tabs = await page.locator(selectors.tabs+" [role=tab]").evaluateAll((els:any[])=>els.map(el=>{
    const r=el.getBoundingClientRect(),s=el.ownerDocument.defaultView.getComputedStyle(el);
    return {name:el.innerText,top:r.top,height:r.height,x:r.x,end:r.right,bg:s.backgroundColor,selected:el.getAttribute("aria-selected")};
  }));
  const [left,right]=tabs;
  check(tabs.length===2 && left?.name==="Layers" && right?.name==="Add" && left.end<=right.x &&
    left.top===right.top && left.height===right.height && tabs.every(t=>(t.name===selected)===(t.bg===blue && t.selected==="true")),
    "Side panel",tabs);
}

async function rows(lake:Lake) {
  const {page}=lake;
  await rail(page,"Layers");
  await selectedCard(lake);
  const result = await page.locator("[data-outline-qid]").filter({visible:true}).evaluateAll((lines:any[])=>lines.map(line=>{
    const style=(el:any)=>line.ownerDocument.defaultView.getComputedStyle(el);
    const label=line.querySelector("[data-outline-row]"), icon=line.querySelector("[data-outline-handle]");
    const kind=label.querySelector("b"), words=line.querySelector("[data-outline-words]");
    const badge=line.querySelector("[data-outline-badge]");
    const r=line.getBoundingClientRect(),s=style(line);
    const cut = [words,label].some(e=>e && e.scrollWidth>e.clientWidth+1 && style(e).textOverflow==="ellipsis" &&
      ["hidden","clip"].includes(style(e).overflowX));
    const middle=(el:any)=>el.getBoundingClientRect().y + el.getBoundingClientRect().height/2;
    return {id:line.getAttribute("data-outline-qid"),kind:kind.innerText,words:words?.innerText,
      bg:s.backgroundColor,ink:style(kind).color,description:words&&style(words).color,cut,
      icon:icon?.innerText || icon?.querySelector("svg")?.tagName,
      leads:icon && icon.offsetWidth>0 && icon.getBoundingClientRect().right<=kind.getBoundingClientRect().left,
      radius:s.borderRadius, padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],
      aligned:[icon,kind,words,badge].filter(Boolean).every(el=>Math.abs(middle(el)-middle(line))<=2 && el.getClientRects().length===1),
      y:r.top,end:r.bottom,badge:badge && [badge.innerText,style(badge).color,style(badge).backgroundColor]};
  }));
  const card=result.find(r=>r.id==="card"), local=result.find(r=>r.id==="local");
  check(card?.kind==="Card" && card.words===cardName && card.bg===navy && card.ink===white &&
    card.description==="rgb(207, 224, 242)" && card.cut && local?.words==="Local" &&
    JSON.stringify(local.badge)===JSON.stringify(["when","rgb(91, 63, 214)","rgb(239, 234, 255)"]),
    "Look Card and when",result);
  check(["group","above","card","inside","columns","town","local","next"].every(id=>result.filter(t=>t.id===id).length===1)
    && result.every((r,i)=>r.icon && r.leads && r.aligned && r.radius==="6px" &&
      r.padding.join(" ")==="3px 5px 3px 5px" &&
      (!i || r.y>=result[i-1]!.end)), "Look Layers rows",result);
}

async function title({page}:Lake) {
  const name=page.locator(selectors.card+" [data-outline-words]");
  await page.locator(selectors.card).scrollIntoViewIfNeeded();
  const hit=await name.evaluate((el:any)=>{
    const r=el.getBoundingClientRect();
    return {x:r.x+4,y:r.y+r.height/2};
  });
  await page.mouse.move(hit.x,hit.y);
  const full=await name.evaluate((el:any)=>el.matches(":hover") && el.closest("[title]")?.title);
  check(typeof full==="string" && full.includes(cardName),"Card hover title",{full,hit});
}

async function outline(page:Page) {
  return page.locator("[data-outline-parts] [data-outline-row=part]").allTextContents();
}
async function openParts(lake:Lake) {
  const {page}=lake;
  lake.prior=await outline(page);
  const add=page.locator('[data-rail-tab="add"]');
  await add.click();
  await page.evaluate(stable);
  await add.click();
  await page.evaluate(stable);
}

async function quickAdd(page:Page) {
  return /\bQuick\s+add\b/i.test(await page.locator(selectors.list).innerText());
}

async function parts(lake:Lake) {
  const {page}=lake;
  await rail(page,"Add");
  const after=await outline(page);
  check(lake.prior?.length && JSON.stringify(lake.prior)===JSON.stringify(after),"Nothing added",{before:lake.prior,after});
  const extras=await page.locator(selectors.list)
    .locator('[data-part-where],input[type=search],input[type=text],input:not([type]),[role=searchbox],[role=tab]:not([data-rail-tab])')
    .filter({visible:true}).evaluateAll((els:any[])=>els.map(e=>e.outerHTML));
  const quick=await quickAdd(page);
  const repeated=twice(await actionNames(lake,"add-parts"));
  const tiles = await page.locator(selectors.tiles).filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>{
    const box=el.getBoundingClientRect(),p=el.parentElement;
    const group=els.filter(e=>e.parentElement===p);
    const peers=group.filter(e=>Math.abs(e.getBoundingClientRect().top-box.top)<1);
    return {name:el.innerText, radius:el.ownerDocument.defaultView.getComputedStyle(el).borderRadius,
      count:peers.length,expected:group.length%2 && group.at(-1)===el ? 1 : 2,
      clear:peers.length===1 || peers[0].getBoundingClientRect().right<=peers[1].getBoundingClientRect().left};
  }));
  check(!extras.length && !quick && !repeated.length && tiles.some(t=>t.count===2) &&
    tiles.every(t=>t.count===t.expected && t.radius==="7px" && t.clear),
    "Controls Parts open with unique tiles two across",{extras,quick,repeated,tiles});
}

function action(screen:Screen) {
  if (screen==="canvas-phone") return "[data-canvas-switch]";
  if (screen==="add-parts") return selectors.tiles;
  return "[data-studio-topbar] [data-studio-validation-chip], [data-studio-topbar] [data-preview-show], [data-studio-topbar] .studio-btn-save, [data-studio-topbar] #lg-section-save";
}
async function actionNames({page}:Lake,screen:Screen) {
  if (screen==="add-parts") return (await page.locator(selectors.tiles).filter({visible:true}).allInnerTexts()).map(t=>t.replace(/\s+/g," ").trim());
  return page.locator(action(screen)).filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>
    el.getAttribute("aria-label") || el.innerText.replace(/[✓▶\d]/g,"").trim()));
}

function areas(screen:Screen):Region[] {
  const rail = {root:selectors.tabs,tabs:["Layers","Add"]};
  if (screen==="canvas-phone") return [{root:selectors.sizes,fits:true},rail];
  const bar = {root:selectors.bar,content:"#lg-section-name",fits:true};
  const list = {root:selectors.list,content:"[data-outline-words]"};
  return [bar,list,rail];
}

async function panelOpen(page:Page, expected:string) {
  const shown=await page.locator(selectors.settings+" [data-insp-entry]").filter({visible:true})
    .evaluateAll((els:any[])=>els.map(e=>e.dataset.inspEntry));
  check(shown.includes(expected),"Side panel opens for selection",{expected,shown});
}

// Boxes, white buttons and the navy main button each have their own line.
async function borderFindings(page:Page, root:string):Promise<Finding[]> {
  return page.locator(root).evaluate((region:any, navy:string)=>{
    const fields='input:not([type=checkbox],[type=radio],[type=hidden],[type=button],[type=submit]),textarea,select';
    const controls='button,.btn,.builder-context,[data-part-id],.studio-back,'+fields;
    const wrong:Finding[]=[];
    for (const e of [region,...region.querySelectorAll(controls)]) {
      if (!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !e.offsetWidth || !e.offsetHeight) continue;
      if (!e.matches(controls+',.studio-canvas-switch,[data-studio-topbar]')) continue;
      const s=e.ownerDocument.defaultView.getComputedStyle(e);
      const main=e.matches("button,.btn") && s.backgroundColor===navy;
      const expected=e.matches(fields) ? "rgb(225, 230, 238)" : main ? navy : "rgb(228, 232, 239)";
      const required=e.matches('#lg-section-save,[data-part-id],.studio-canvas-switch,[data-studio-validation-chip],[data-preview-show]');
      const edges:Record<string,string>={};
      for (const side of ["Top","Right","Bottom","Left"]) {
        const color=s["border"+side+"Color"];
        const drawn=parseFloat(s["border"+side+"Width"])>0 && color!=="rgba(0, 0, 0, 0)";
        if (drawn ? color!==expected : required) edges[side]=drawn ? color : "missing";
      }
      if (Object.keys(edges).length) wrong.push({rule:"Look",says:JSON.stringify({
        control:e.getAttribute("aria-label") || e.id || e.innerText.trim(),expected,edges
      })});
    }
    return wrong;
  },navy);
}

async function lines({page}:Lake,screen:Screen) {
  const roots = screen==="canvas-phone" ? [selectors.sizes] : screen==="add-parts"
    ? [selectors.list] : [selectors.bar,selectors.list];
  const wrong = (await Promise.all(roots.map(root=>borderFindings(page,root)))).flat();
  check(!wrong.length,"Look lines",wrong);
}

async function appearance({page}:Lake, screen:Screen) {
  const style = (selector:string) => page.locator(selector).first().evaluate((el:any)=>{
    const s=el.ownerDocument.defaultView.getComputedStyle(el);
    return {bg:s.backgroundColor, color:s.color, weight:s.fontWeight, size:s.fontSize,
      padding:s.padding, radius:s.borderRadius, gap:s.columnGap, image:s.backgroundImage, grid:s.backgroundSize};
  });
  if (screen==="canvas-phone") {
    const desk=await style(selectors.canvas);
    const phone=await style('[data-canvas-switch="mobile"]');
    check(desk.bg==="rgb(237, 240, 244)" && desk.image.includes("rgb(212, 218, 228)") &&
      desk.grid==="14px 14px" && phone.bg===navy && phone.color===white,"Look canvas",{desk,phone});
    return;
  }
  const tab=await style('[data-rail-tab][aria-selected="true"]');
  check(tab.size==="11px" && tab.weight==="600" && tab.padding==="3px 8px" && tab.radius==="6px" && tab.bg===blue,
    "Look tabs",tab);
  if (screen==="add-parts") return;
  const top=await style(selectors.bar), name=await style("#lg-section-name"), status=await style("[data-studio-status]");
  const save=await style("#lg-section-save");
  check(top.bg===white && top.padding==="8px 12px" && top.gap==="8px" && name.weight==="400" && name.size==="11.5px" &&
    status.color==="rgb(31, 138, 91)" && status.bg==="rgb(227, 244, 236)" && status.radius==="999px" &&
    save.bg===navy && save.color===white && save.radius==="7px", "Look top bar",{top,name,status,save});
}

// Review cases. Reopen Layers before each independent attempt. Only the last
// case writes the fixture. The Text insertion is discarded without saving.
const addView:Surface = {kind:"parts",root:selectors.list,items:selectors.tiles};
const menuView:Surface = {kind:"menu",root:selectors.menu,items:"button,a,summary,label,[role=menuitem],legend,.builder-group"};
const toolView:Surface = {kind:"tools",root:tools,items:toolItems,phone:selectors.phone};

async function openAdd(page:Page) {
  const add=page.locator('[data-rail-tab="add"]');
  if (await add.getAttribute("aria-selected")!=="true") await add.click();
  await page.evaluate(stable);
  await rail(page,"Add");
}

async function groupStates(page:Page) {
  return page.locator(head).evaluateAll((heads:any[])=>heads.filter(h=>h.checkVisibility()).map(h=>({
    name:h.innerText.trim(),open:h.parentElement.open,
    tiles:[...h.parentElement.querySelectorAll("[data-part-id]")].filter(e=>e.checkVisibility())
      .map(e=>({id:e.dataset.partId,name:e.innerText.trim()}))
  })));
}

async function flipGroup(page:Page,index:number,open:boolean) {
  const before=await groupStates(page);
  await page.locator(head).filter({visible:true}).nth(index).click();
  await page.evaluate(stable);
  const after=await groupStates(page);
  const group=after[index];
  check(group && group.name===before[index]?.name && group.open===open && !!group.tiles.length===open,
    "Controls group press",{index,open,before,after});
}

// Measure the very same surface again. An unrelated red on the older
// version is not evidence of catching the fault planted here.
async function surfaceBreak(lake:Lake, view:Surface, rule:string, what:string, selector:string, css:string) {
  const {page,width}=lake;
  const target=page.locator(view.root).locator(selector).filter({visible:true}).first();
  const old=await review(page,view);
  check(await target.isVisible(),rule+" missing break target",{what,selector,old});
  const original=await target.evaluate((e:any,css:string)=>{
    const was=e.getAttribute("style");
    const style=e.ownerDocument.createElement("div").style;
    style.cssText=css;
    e.style.setProperty("transition","none","important");
    for (const key of style) e.style.setProperty(key,style.getPropertyValue(key),"important");
    return was as string|null;
  },css);
  try {
    await page.evaluate(stable);
    const after=await review(page,view);
    const caught=after.find(f=>!old.some(o=>o.rule===f.rule && o.says===f.says));
    check(caught,rule+" missed break",{what,old,after});
    noteBreak(rule,view.kind+" "+width+" "+what,caught.says);
  } finally {
    await target.evaluate((e:any,was)=>was===null ? e.removeAttribute("style") : e.setAttribute("style",was),original);
    await page.evaluate(stable);
  }
}

async function catalogue(lake:Lake) {
  const {page,width}=lake;
  await pickCard(lake);
  const rows=await layerKinds(page);
  await openAdd(page);
  await frameScreen(lake,"add-parts");
  const initial=await groupStates(page);
  const errors:unknown[]=[];
  if (!initial.length || !initial.some(g=>/^questions$/i.test(g.name)) ||
      width===390 && initial.filter(g=>g.open).map(g=>g.name.toLowerCase()).join()!=="questions")
    errors.push({rule:"Controls",initial});
  errors.push(...await review(page,addView));
  const grid=page.locator('#lg-add-parts-panel [data-part-group][open] .studio-part-tiles:visible:has(> [data-part-id]:nth-child(3))').first();
  for (const [axis,property] of [["horizontal","column-gap"],["vertical","row-gap"]] as const)
    errors.push(...await plant(page,grid,"Look","add-parts "+axis+" tile gap 9 px",{css:property+":9px"},
      async()=>(await review(page,addView)).filter(f=>f.says.startsWith("tile "+axis+" gap")).map(f=>f.says)));
  await longNameBreak(lake,addView).catch(e=>errors.push(String(e)));
  await surfaceBreak(lake,addView,"Phone and computer","first tile through the list edge",selectors.tiles,
    "position:relative;left:-83px").catch(e=>errors.push(String(e)));
  await surfaceBreak(lake,addView,"Look","square tile",selectors.tiles,
    "border-radius:0").catch(e=>errors.push(String(e)));
  const link=':is(a,button,[role=link],[role=button]):has-text("Page frame")';
  await surfaceBreak(lake,addView,"Look","pink ground on Page frame",link,
    "background:#ff0099").catch(e=>errors.push(String(e)));
  const height=await page.locator(addView.root).evaluate((el:any)=>el.scrollHeight as number);
  await surfaceBreak(lake,addView,"Layout","Page frame above the groups",link,
    "position:relative;top:-"+height+"px").catch(e=>errors.push(String(e)));

  const tiles:{id:string;name:string}[]=[];
  // Fold initially open groups first. Opening each by itself also works
  // with an accordion and exercises items hidden on first arrival.
  for (const [i,g] of initial.entries()) if (g.open)
    await flipGroup(page,i,false).catch(e=>errors.push(String(e)));
  await picture(page,"add-parts-empty");
  errors.push(...await judge(page,{root:selectors.list}));
  for (const [i,g] of initial.entries()) {
    try {
      if (!(await groupStates(page))[i]?.open) await flipGroup(page,i,true);
      const state=(await groupStates(page))[i]!;
      tiles.push(...state.tiles);
      await frameScreen(lake,"add-parts");
      await picture(page,"add-parts-"+g.name.toLowerCase().replace(/[^a-z0-9]+/g,"-"));
      errors.push(...await review(page,addView),...await borderFindings(page,selectors.list));
      await flipGroup(page,i,false);
    } catch (e) { errors.push({group:g.name,error:String(e)}); }
  }
  errors.push(...twice(tiles.map(t=>t.name)));
  for (const [qid,part] of Object.entries({group:"group",above:"text",card:"card",inside:"text",
    columns:"columns",picture:"picture",right:"text",town:"free-text",local:"text",next:"button"})) {
    const tile=tiles.find(t=>t.id==="part-"+part);
    if (!tile || rows[qid]!==tile.name) errors.push({rule:"Words",qid,layer:rows[qid],tile});
  }
  check(!errors.length,"Add groups",errors);
}

async function layerKinds(page:Page):Promise<Record<string,string>> {
  return page.locator("[data-outline-qid]").evaluateAll((els:any[])=>Object.fromEntries(els.map(e=>
    [e.dataset.outlineQid,e.querySelector("[data-outline-row] b")?.textContent.trim()])));
}

// The selected row has a bold kind and may also have the operator's
// description. Compare the visible kind, including CSS-painted names.
async function selectedName(page:Page,key:string) {
  const kind=(await layerKinds(page))[key];
  const labels=page.frameLocator(selectors.frame).locator(tagSelector+",[data-selection-chrome]");
  const sample=()=>labels.evaluateAll((els:any[])=>els.flatMap((el,i)=>{
    const w=el.ownerDocument.defaultView, r=el.getBoundingClientRect();
    if (!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !r.width || !r.height) return [];
    const ps=w.getComputedStyle(el,"::after");
    const after=ps.display==="none" || ps.visibility==="hidden" ? "" :
      ps.content.startsWith('"') ? ps.content.slice(1,-1) : ps.content.includes("attr(aria-label") ? el.getAttribute("aria-label") : "";
    const label=(el.innerText.trim() || after || "").trim();
    return label ? [{i,label,kind:label.split(/\s*·\s*|\n/)[0].trim(),generated:!el.innerText.trim()}] : [];
  }));
  const read=async()=>{
    const shown=await sample();
    const match=shown.length===1 && shown[0]!.kind===kind && !/shared with header/i.test(shown[0]!.label);
    return match && (key!=="heading" || kind==="Title") ? [] :
      ["Words selected kind differs from Layers "+JSON.stringify({key,kind,shown})];
  };
  // The first mobile scroll can replace both the drawing and the tag.
  // Wait for the same painted element across frames, then sample it again.
  const seen=await page.evaluateHandle(()=>({}));
  try {
    await page.waitForFunction(({seen,frame,tags})=>{
      const prev=seen as any, win=globalThis as any, doc=win.document.querySelector(frame)?.contentDocument;
      const tag=doc && [...doc.querySelectorAll(tags)].find((e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        e.getBoundingClientRect().width && (e.innerText?.trim() || e.getAttribute("aria-label")));
      if (!tag || doc.readyState!=="complete" || doc.fonts.status!=="loaded" || prev.tag!==tag) {
        Object.assign(prev,{tag,since:win.performance.now()});
        return false;
      }
      return win.performance.now()-prev.since>=300;
    },{seen,frame:selectors.frame,tags:tagSelector+",[data-selection-chrome]"},{timeout:3000}).catch(()=>{});
  } finally { await seen.dispose(); }
  const first=(await sample())[0];
  if (!first) return ["Words no painted tag for "+key+" "+JSON.stringify(await sample())];
  return plant(page,labels.nth(first.i),"Words","canvas-phone wrong name for "+key,
    first.generated ? {css:"display:none"} : {text:"Different part"},read);
}

async function moreMenu(lake:Lake) {
  const {page}=lake;
  await section(lake);
  await frameScreen(lake,"section-layers");
  const pop=page.locator(selectors.menu);
  await page.locator(selectors.more).click();
  try {
    await pop.waitFor();
    await page.evaluate(stable);
    await picture(page,"section-layers-menu");
    const issues:unknown[]=await review(page,menuView);
    issues.push(...await menuRows(page,pop,"section-layers top menu"));
    const nested=`:scope * > ${menuAction}`;
    const target=await pop.locator(nested).filter({visible:true}).count() ? nested : menuAction;
    await surfaceBreak(lake,menuView,"Look","menu action with thin padding",target,
      "padding:1px 3px").catch(e=>issues.push({rule:"Look",says:String(e)}));
    await longNameBreak(lake,menuView);
    await surfaceBreak(lake,menuView,"Controls","switch before label",switchInput,
      "position:relative;left:-250px");
    const height=await pop.evaluate((el:any)=>el.scrollHeight as number);
    await surfaceBreak(lake,menuView,"Layout","Archive above the other actions",
      ':is(a,button,summary,[role=menuitem],[role=button]):has-text("Archive")',
      "position:relative;top:-"+height+"px")
      .catch(e=>issues.push({rule:"Layout",says:String(e)}));
    const narrow=lake.width===390;
    await challenge(lake,"One place","menu "+lake.width+(narrow ? " repeated New tab" : " repeated action"),
      selectors.menu+(narrow ? " :is(a,button,[role=menuitem])" : " button"),narrow ? "duplicate-new-tab" : "duplicate",async()=>{
      const repeated=(await review(page,menuView)).filter(f=>f.rule==="One place");
      check(!repeated.length,"One place",repeated);
    });
    check(!issues.length,"More menu",issues);
  } finally {
    if (await pop.isVisible()) await page.locator(selectors.more).click();
  }
}

// Waiting for a response must not turn the old wording into a setup failure.
async function waitForUsage(page:Page) {
  await page.waitForFunction(`[...document.querySelectorAll("[data-studio-usage]")].some(e=>
    /^In \\d+ funnels?$/.test(e.textContent))`,undefined,{timeout:5000});
}

function usageControls(page:Page) {
  const list=page.locator("[data-studio-usage-list]");
  const chip=page.locator(selectors.bar+" [data-studio-usage]").filter({visible:true}).first();
  const more=page.locator(selectors.more);
  async function pressUsage() {
    if (!await chip.isVisible()) await more.click();
    await chip.click();
    await list.waitFor();
  }
  async function dismiss() {
    await page.keyboard.press("Escape");
    if (await page.locator(selectors.menu).isVisible()) await more.click();
  }
  return {list,chip,pressUsage,dismiss};
}

async function usageRace(lake:Lake) {
  const {page,stage,id}=lake;
  await frameScreen(lake,"section-layers");
  const {list,chip,pressUsage,dismiss}=usageControls(page);
  const path="/sections/"+id+"/usage";
  const body=await stage.send("GET",path);
  const pattern="**/api/admin/leadgen"+path+"*";
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const calls:string[]=[];
  await page.route(pattern,async route=>{
    const name=calls.length ? "Second lake" : "First lake";
    calls.push(name);
    const variants=body.usage.variants.map((v:Obj)=>({...v,quote_name:name,funnel_name:name}));
    if (calls.length===1) await held;
    await route.fulfill({json:{...body,usage:{...body.usage,variants}}});
  });
  try {
    const firstRequest=page.waitForRequest(pattern,{timeout:5000}).catch(()=>null);
    await pressUsage();
    const first=await firstRequest;
    check(first,"First usage request",calls);
    if (await chip.isVisible()) await chip.click();
    else await page.keyboard.press("Escape");
    await list.waitFor({state:"hidden",timeout:3000});
    await pressUsage();
    const second=list.getByText(/Second lake/).first();
    await second.waitFor({timeout:5000}).catch(()=>{});
    check(await second.isVisible(),"Second usage answer",{calls,list:await list.innerText()});
    // Release only after the second answer was painted. Await consumption of
    // the body (or cancellation by the editor), not a timer from the click.
    release();
    const reply=await first.response();
    if (reply) await reply.finished();
    await page.evaluate(stable);
    await picture(page,"section-layers-usage");
    const issues=await usageReview(page);
    const text=await list.innerText();
    check(calls.length===2 && await list.isVisible() && text.includes("Second lake") && !text.includes("First lake"),
      "Used in showed stale usage",{calls,text});
    check(!issues.length,"Used in list",issues);
  } finally {
    release();
    await page.unroute(pattern);
    await dismiss();
  }
}

async function shiftLine(page:Page,line:Locator,px:number,what:string,verify:()=>Promise<void>) {
  await verify();
  const original=await line.evaluate((el:any,px)=>{
    const was=el.getAttribute("style");
    el.style.setProperty("transition","none","important");
    el.style.setProperty("position","relative","important");
    el.style.setProperty("top",px+"px","important");
    return was as string|null;
  },px);
  try {
    await page.evaluate(stable);
    const red=await verify().then(()=>"",String);
    check(red,"Canvas missed moved line",{what,red});
    noteBreak("Canvas",what+" shifted "+px+"px",red);
  } finally {
    await line.evaluate((el:any,was)=>was===null ? el.removeAttribute("style") : el.setAttribute("style",was),original);
    await page.evaluate(stable);
  }
}

function stillDrawing(part:string,state:string,before:Box[],now:Box[]) {
  check(before.length>0 && before.length===now.length && before.every((r,i)=>
    (["x","y","width","height"] as const).every(k=>Math.abs(r[k]-now[i]![k])<=0.5)),
    "Canvas "+part+" moved",{state,before,now});
}

async function pickWithoutMotion(lake:Lake,part:"Card"|"Text"|"Button") {
  const {page,width}=lake;
  const id=({Card:"card",Text:"inside",Button:"next"} as const)[part];
  await section(lake);
  await frameScreen(lake,"canvas-phone");
  // The sun puts Continue below the fold. Scroll once, before taking any
  // measurements. A locator click would be free to scroll it again.
  if (part==="Button") {
    await page.locator(selectors.phone).evaluate((el:any)=>{el.scrollTop=el.scrollHeight;});
    await page.evaluate(stable);
  }
  const before=await marks(lake);
  const {card,inside,next}=before.positions;
  const words=before.ink.filter(m=>m.text==="Inside").at(2);
  check(card && inside && words && next && next.width && next.height,"Canvas Lake targets",before);
  const target=part==="Button" ? next : part==="Text" ? words : card;
  const x=target.x+target.width/2, y=part==="Card" ? (card.y+inside.y)/2 : target.y+target.height/2;
  const b=before.bounds;
  check(x>b.x && x<b.x+b.width && y>b.y && y<b.y+b.height,"Canvas visible target",{part,x,y,b,target});

  // Measure against the desk, not the phone itself. A toolbar that pushes
  // the entire phone down leaves the page's internal coordinates unchanged.
  const relative=(s:Snapshot)=>[s.pane,...Object.values(s.positions),...s.ink].map(r=>({
    ...r,x:r.x-s.desk.x,y:r.y-s.desk.y
  }));
  const verify=async(state:string)=>{
    const now=await marks(lake);
    stillDrawing(part,state,relative(before),relative(now));
    stillDrawing(part,state,[before.pane],[now.pane]);
  };
  const probe=page.frameLocator(selectors.frame).locator(`[data-question-id="${id}"]`);
  await shiftLine(page,probe,-20,`canvas-phone ${width} ${part}`,()=>verify("before press"));
  await page.mouse.click(x,y);
  const picked=page.locator(`[data-outline-qid="${id}"] > [data-outline-row][aria-pressed=true]`);
  await picked.waitFor({state:"attached",timeout:3000}).catch(()=>{});
  await ready(lake);
  check(await picked.count()===1,"Canvas picked "+part,
    await page.locator("[data-outline-row][aria-pressed=true]").allInnerTexts());
  await picture(page,"canvas-phone-picked-"+part.toLowerCase());
  const issues:unknown[]=[];
  await verify("picked").catch(e=>issues.push(String(e)));
  await outside(lake);
  await verify("pointer left").catch(e=>issues.push(String(e)));
  await pickedDesign(page,id,canvasSelectors).catch(e=>issues.push(String(e)));
  issues.push(...await selectedName(page,id),...await otherToolMenus(page,id));
  check(!issues.length,"Canvas "+part,issues);
}

async function choiceTools(lake:Lake) {
  const {stage,width,choice}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const trail={...lake,page};
  const question=page.frameLocator(selectors.frame).locator('[data-question-id="route"]');
  const answers=question.locator("[data-lg-choice]");
  const following=page.frameLocator(selectors.frame).getByText("End of trail",{exact:true});
  const wait=async()=>{
    await stableTrail(page,selectors.frame);
    await following.waitFor({timeout:6000});
    await page.evaluate(stable);
  };
  // Read both positions from the same painted answer in the current frame.
  // A question laid out with display:contents has no box of its own.
  async function position() {
    const {part,middle,phone,devices,drawing}=await answers.nth(1).evaluate((answer:any,s)=>{
      const doc=answer.ownerDocument, frame=doc.defaultView.frameElement;
      const outer=frame.ownerDocument, f=frame.getBoundingClientRect(), scale=f.width/frame.offsetWidth;
      const rect=(el:any):Box=>{
        let r=el.getBoundingClientRect();
        if (!r.width || !r.height) {
          const range=doc.createRange();
          range.selectNodeContents(el);
          r=range.getBoundingClientRect();
        }
        return {x:f.left+(r.left+frame.clientLeft)*scale,y:f.top+(r.top+frame.clientTop)*scale,
          width:r.width*scale,height:r.height*scale};
      };
      const part=answer.closest('[data-question-id="route"]');
      const card=answer.closest(".lg-question-card");
      const line=doc.createRange();
      line.selectNodeContents(doc.querySelector('[data-question-id="trail_end"]'));
      const canvas=outer.querySelector(s.canvas).getBoundingClientRect();
      const drawing=[card,...part.querySelectorAll("[data-lg-choice]"),line]
        .map(el=>{
          const r=rect(el);
          return {...r,x:r.x-canvas.x,y:r.y-canvas.y};
        });
      return {part:rect(part),middle:rect(answer),drawing,
        phone:outer.querySelector(s.phone).getBoundingClientRect().toJSON() as Box,
        devices:outer.querySelector(s.sizes).getBoundingClientRect().toJSON() as Box};
    },selectors);
    check([part,middle,phone,devices,...drawing].every(r=>r.width>0 && r.height>0),
      "Canvas choice rectangles",{part,middle,phone,devices,drawing});
    return {part,middle,phone,drawing,gap:phone.y-devices.y-devices.height};
  }
  try {
    await page.goto(editSection(choice));
    await waitForUsage(page);
    await wait();
    await page.locator(selectors.section).click();
    await page.locator(selectors.section+'[aria-pressed=true]').waitFor();
    await frameScreen(trail,"canvas-phone");
    await wait();
    const issues:unknown[]=[];
    const layer=await layerKinds(page);
    const unpicked=async()=>{
      const {gap}=await position();
      const row=await page.locator(tools).evaluateAll((els:any[])=>els.map(e=>e.getBoundingClientRect().height));
      const ghost=await page.frameLocator(selectors.frame).getByText(/^\+\s*Add choice$/i).filter({visible:true}).allInnerTexts();
      check(row.every(h=>!h) && !ghost.length && gap>=0 && gap<=24,"Canvas empty tools row",{row,gap,ghost});
    };
    await picture(page,"canvas-phone-choice-empty");
    await challenge(trail,"Canvas","canvas-phone "+width+" empty tools row",selectors.phone,
      "position:relative;top:40px;transition:none",unpicked).catch(e=>issues.push(String(e)));
    await page.evaluate(stable);
    const before=await position();
    const initialTools=await toolLayout(page);
    issues.push(...await phoneActions(page,selectors.frame,"unpicked"));
    const hover=await canvasPoint(answers.nth(1));
    await page.mouse.move(hover.x,hover.y);
    await page.evaluate(stable);
    issues.push(...await phoneActions(page,selectors.frame,"hover"));
    await outside(trail);
    const still=async(state:string,now:typeof before)=>{
      const current=await toolLayout(page);
      toolMovement(initialTools,current,width);
      const dy=current.phoneTop-initialTools.phoneTop;
      stillDrawing("Trail",state,before.drawing,now.drawing.map(b=>({...b,y:b.y-dy})));
    };
    await shiftLine(page,following,20,"canvas-phone "+width+" line below choice",
      async()=>still("before press",await position())).catch(e=>issues.push(String(e)));
    check(await answers.count()===3 && before.middle.y>=0 && before.middle.y+before.middle.height<=page.viewportSize()!.height,
      "Canvas three answers",{count:await answers.count(),before});
    await page.mouse.click(before.middle.x+before.middle.width/2,before.middle.y+before.middle.height/2);
    await page.locator(tools).locator(toolItems).filter({visible:true}).first().waitFor({timeout:6000}).catch(()=>{});
    await wait();
    const after=await position();
    const controls=page.locator(tools).locator(toolItems).filter({visible:true});
    const buttons=await controls.allInnerTexts();
    const picked=await page.locator('[data-outline-qid="route"] > [data-outline-row][aria-pressed=true]').count();
    if (!picked || !buttons.length) issues.push({rule:"Controls",picked,buttons});
    await still("picked",after).catch(e=>issues.push(String(e)));
    if (buttons.length) await checkTools(trail,initialTools,"choice",issues);
    // Only scroll after checking movement caused by the selection itself.
    if (buttons.length) {
      await controls.first().evaluate((el:any)=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
      await page.evaluate(stable);
    }
    await picture(page,"canvas-phone-choice");
    issues.push(...await phoneActions(page,selectors.frame,"selected"));
    await pickedDesign(page,"route",canvasSelectors).catch(e=>issues.push(String(e)));
    if (buttons.length) {
      issues.push(...await review(page,toolView));
      const first=await controls.first().boundingBox();
      const phone=await page.locator(selectors.phone).boundingBox();
      check(first && phone,"Canvas first tool",{buttons,first,phone});
      await surfaceBreak(trail,toolView,"Canvas","tool across frame",toolItems,
        "position:relative;left:"+(phone.x+10-first.x)+"px;top:"+(phone.y-first.y)+"px")
        .catch(e=>issues.push(String(e)));
      await surfaceBreak(trail,toolView,"Phone and computer","tool cut at window",toolItems,
        "position:relative;left:"+(-first.x-8)+"px").catch(e=>issues.push(String(e)));
      await surfaceBreak(trail,toolView,"Look","tool with narrow padding",toolItems,
        "padding:1px 2px").catch(e=>issues.push(String(e)));
      if (buttons.length>1) await surfaceBreak(trail,toolView,"Layout","tool on second row",toolItems,
        "position:relative;top:41px").catch(e=>issues.push(String(e)));
    }
    await panelOpen(page,"part-choice").catch(e=>issues.push(String(e)));
    await page.locator(selectors.section).click();
    await page.locator(selectors.section+'[aria-pressed=true]').waitFor();
    await frameScreen(trail,"canvas-phone");
    await wait();
    const left=await position();
    await picture(page,"canvas-phone-choice-left");
    await still("left",left).catch(e=>issues.push(String(e)));
    await openAdd(page);
    const choiceTile=page.locator(groups+' [data-part-id="part-choice"]');
    if (!await choiceTile.isVisible()) {
      const index=(await groupStates(page)).findIndex(g=>/^questions$/i.test(g.name));
      if (index>=0) await flipGroup(page,index,true);
    }
    const name=await choiceTile.allInnerTexts();
    if (!name.length || name[0]?.trim()!==layer.route) issues.push({rule:"Words",layer,name});
    check(!issues.length,"Choice tools",issues);
  } finally { await page.context().close(); }
}

async function findTile(page:Page,name:string,group?:string) {
  await openAdd(page);
  const states=await groupStates(page);
  const where=page.locator(groups).filter({visible:true});
  const index=group ? states.findIndex(g=>g.name.toLowerCase()===group.toLowerCase()) :
    await where.evaluateAll((els:any[],name)=>els.findIndex(e=>[...e.querySelectorAll("[data-part-id]")]
      .some(t=>t.textContent.trim()===name)),name);
  check(index>=0,"Add group",{name,group,states});
  if (!states[index]!.open) await flipGroup(page,index,true);
  const tiles=where.nth(index).locator("[data-part-id]").filter({visible:true});
  const labels=(await tiles.allInnerTexts()).map(t=>t.trim());
  check(labels.filter(t=>t===name).length===1,"Add tile",{group,name,labels});
  return tiles.nth(labels.indexOf(name));
}

async function pressTile(page:Page,name:string,group?:string) {
  const tile=await findTile(page,name,group);
  const count=(await outline(page)).length;
  await tile.click();
  if (name==="Text") {
    const drawn=await page.waitForFunction(textPlacement,{frame:selectors.frame,report:false},{timeout:3000}).catch(()=>null);
    if (!drawn) check(false,"Canvas New text between Card and Sun within 3 s",
      await page.evaluate(textPlacement,{frame:selectors.frame,report:true}));
  }
  await page.evaluate(stable);
  const layers=page.locator('[data-rail-tab="layers"]');
  if (await layers.getAttribute("aria-selected")!=="true") await layers.click();
  await page.evaluate(stable);
  const after=await outline(page);
  check(after.length===count+1,"One new part",{name,count,after});
}

async function refusalTile(lake:Lake,label:string) {
  const {page}=lake;
  const tile=await findTile(page,label);
  // Opening several groups to reach a tile can push the last one below
  // the fold. Leave only its own group open when judging the refusal.
  for (const [i,g] of (await groupStates(page)).entries()) {
    if (g.open && !g.tiles.some(t=>t.name===label)) await flipGroup(page,i,false);
  }
  await frameScreen(lake,"add-parts");
  return tile;
}

async function cardTile(lake:Lake) {
  const {page,id}=lake;
  await page.goto(editSection(id));
  await waitForUsage(page);
  await section(lake);
  return refusalTile(lake,"Card");
}

async function retryCard(lake:Lake,fault:"timeout"|"503") {
  const {stage,width,id}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const current={...lake,page};
  const usage="**/api/admin/leadgen/sections/"+id+"/usage*";
  const calls:string[]=[], issues:unknown[]=[];
  let retry=false, release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  try {
    const tile=await cardTile(current);
    const cards=page.frameLocator(selectors.frame).locator(".lg-card-panel");
    const before=await layerKinds(page);
    const list=page.locator(selectors.list);
    const dialog=page.locator(liveView.root);
    // A pointerdown can start the read before click. Hold even the 503
    // until click so one press cannot accidentally be two attempts.
    await page.route(usage,async route=>{
      calls.push(retry ? "retry" : fault);
      if (retry) return route.fallback();
      await held;
      if (fault==="503") await route.fulfill({status:503,json:{error:"Unavailable"}});
      else await route.abort().catch(()=>{});
    });
    if (fault==="timeout") await page.evaluate(`{
      const timeout=AbortSignal.timeout.bind(AbortSignal);
      window.restoreTimeout=()=>{AbortSignal.timeout=timeout};
      AbortSignal.timeout=ms=>timeout(Math.min(ms,400));
    }`);
    const started=page.waitForRequest(usage,{timeout:3000}).catch(()=>null);
    await tile.click();
    check(await started,"Card did not ask about live funnels",{fault,calls,add:await list.innerText()});
    if (fault==="503") {
      const refused=page.waitForResponse(usage,{timeout:3000}).catch(()=>null);
      release();
      check((await refused)?.status()===503,"Card usage refusal",calls);
    }
    const message=list.getByText(failedCheck,{exact:true}).filter({visible:true}).first();
    await message.waitFor({timeout:2500}).catch(()=>{});
    await frameScreen(current,"add-parts");
    await picture(page,"add-parts-refused-"+fault);
    const visibleMessage=async()=>{
      const seen=await message.evaluateAll((els:any[])=>els.map(el=>{
        const doc=el.ownerDocument,range=doc.createRange();
        range.selectNodeContents(el);
        const rects=[...range.getClientRects()].filter(r=>r.width && r.height);
        const clear=el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rects.length>0 &&
          rects.every(r=>[r.left+1,r.left+r.width/2,r.right-1].every(x=>el.contains(doc.elementFromPoint(x,r.top+r.height/2))));
        return {words:el.innerText,clear,rects,inCount:!!el.closest("[data-part-count]")};
      }));
      check(seen[0]?.clear && !seen[0].inCount && seen[0].words.trim().replace(/\s+/g," ")===failedCheck,
        "Phone and computer Card failure in Add",{fault,seen,add:await list.innerText()});
    };
    if (await message.isVisible()) {
      await message.evaluate((el:any)=>el.setAttribute("data-lake-message",""));
      await challenge(current,"Phone and computer","add-parts "+width+" "+fault+" message outside window",
        "[data-lake-message]","position:relative;top:-3000px;transition:none",visibleMessage).catch(e=>issues.push(String(e)));
    } else await visibleMessage().catch(e=>issues.push(String(e)));
    const failed=await layerKinds(page);
    if (!await tile.isVisible() || await dialog.isVisible() || JSON.stringify(before)!==JSON.stringify(failed) || await cards.count()!==1)
      issues.push({rule:"Card failure without insertion",fault,before,failed,add:await list.innerText()});
    issues.push(...await judge(page,{root:selectors.list}));

    // The timed-out request still has no reply. Only the next press can
    // get the real local admin answer, including the live confirmation.
    if (fault==="timeout") await page.evaluate("window.restoreTimeout()");
    retry=true;
    const answer=page.waitForResponse(usage,{timeout:3500}).catch(()=>null);
    await tile.click({timeout:3000});
    const response=await answer;
    const body=await response?.json().catch(()=>null);
    if (response?.ok() && body?.live_funnels>0) {
      await dialog.waitFor({timeout:3000}).catch(()=>{});
      if (await dialog.isVisible()) {
        await picture(page,"add-parts-card-confirm");
        const notice=await dialog.locator("#lg-add-card-notice").allInnerTexts();
        if (notice.length!==1 || notice[0]?.trim().replace(/\s+/g," ")!==liveNotice)
          issues.push({rule:"Words",notice});
        issues.push(...await judge(page,{root:liveView.root,fits:true}));
        await dialog.locator("[data-part-card-accept]").click();
      } else issues.push({rule:"Missing live Card confirmation",body});
    }
    await cards.nth(1).waitFor({timeout:3000}).catch(()=>{});
    const after=await layerKinds(page);
    const added=Object.keys(after).filter(key=>!(key in before));
    const drawn=await cards.count();
    check(!issues.length && response?.ok() && body?.live_funnels===1 && drawn===2 &&
      added.length===1 && after[added[0]!] === "Card" && Object.keys(before).every(key=>after[key]===before[key]),
      "Card after failed live check",{fault,calls,issues,body,drawn,before,after,add:await list.innerText(),errors:page.said});
  } finally {
    release();
    await page.context().close();
  }
}

async function placement(lake:Lake) {
  const {page}=lake;
  await pickCard(lake);
  await openAdd(page);
  await frameScreen(lake,"add-parts");
  const before=await page.locator(selectors.list).evaluate((list:any,head:string)=>{
    const first=list.querySelector(head).getBoundingClientRect();
    const text=list.ownerDocument.createTreeWalker(list,4);
    const words=[];
    while (text.nextNode()) {
      const n=text.currentNode;
      if (!n.data.trim() || n.parentElement.closest('[role=tablist]')) continue;
      const range=list.ownerDocument.createRange(); range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width && r.height && r.bottom<=first.top+1 &&
          r.top>=list.getBoundingClientRect().top-1) words.push({text:n.data.trim(),top:r.top,bottom:r.bottom});
    }
    return words as {text:string;top:number;bottom:number}[];
  },head);
  const hint=before.map(t=>t.text).join(" ").replace(/\s+/g," ");
  const placementBars=await page.locator(selectors.list+' [data-part-where]').filter({visible:true}).allInnerTexts();
  try {
    await pressTile(page,"Text");
    const siblings=await page.locator(selectors.card).evaluate((card:any)=>
      [...card.closest("li").parentElement.children].map(e=>{
        const row=e.querySelector("[data-outline-qid]");
        return {id:row?.dataset.outlineQid,kind:row?.querySelector("[data-outline-row] b")?.innerText};
      }));
    const i=siblings.findIndex(s=>s.id==="card");
    await frameScreen(lake,"section-layers");
    const verify=async()=>{
      const painted=await page.evaluate(textPlacement,{frame:selectors.frame,report:true});
      check(typeof painted==="object" && painted.ok,"Canvas unsaved Text placement",painted);
    };
    await verify();
    await picture(page,"section-layers-unsaved");
    await shiftLine(page,page.frameLocator(selectors.frame).getByText("New text",{exact:true}),-300,
      "section-layers "+lake.width+" New text above Card",verify);
    const findings=await judge(page,{root:selectors.list,content:"[data-outline-words]"});
    check(hint==="Adds after Card" && !placementBars.length &&
      Math.max(...before.map(t=>t.top))<Math.min(...before.map(t=>t.bottom)) &&
      i>=0 && siblings[i+1]?.kind==="Text" && siblings[i+2]?.id==="columns",
      "Adds after Card",{before,placementBars,siblings});
    check(!findings.length,"Unsaved Layers",findings);
  } finally {
    await page.reload();
    await ready(lake);
  }
}

async function bothSpacers(lake:Lake) {
  const {page,id,stage}=lake;
  await pickCard(lake);
  const gaps=page.frameLocator(selectors.frame).locator(".lg-spacer");
  const verify=async (count:number)=>{
    await gaps.nth(count-1).waitFor({timeout:5000}).catch(()=>{});
    const drawing=await gaps.evaluateAll((els:any[])=>els.map(el=>{
      const line=el.querySelector("span"), css=line && el.ownerDocument.defaultView.getComputedStyle(line);
      return {height:el.getBoundingClientRect().height,
        line:!!line && line.getBoundingClientRect().width>0 && parseFloat(css.borderTopWidth)>0};
    }));
    const rows=Object.values(await layerKinds(page)).filter(k=>k==="Spacer" || k==="Line");
    check(drawing.length===count && drawing.every(g=>g.height>0) && drawing.filter(g=>g.line).length===count-1 &&
      rows.length===count && rows.includes("Spacer") && (count===1 || rows.includes("Line")),
      "Plain gap and line",{drawing,rows,count});
  };
  await pressTile(page,"Spacer","Layout");
  await verify(1);
  await pressTile(page,"Line","Layout");
  await verify(2);
  await frameScreen(lake,"section-layers");
  await picture(page,"section-layers-layout-unsaved");
  await save(page);
  const feedback=await savedFeedback(page,"section-layers-layout");
  check(!feedback.length,"Layout after Save",feedback);
  await page.reload();
  await ready(lake);
  await verify(2);
  const saved:Obj[]=[];
  function scan(parts:Obj[]) {
    for (const part of parts) {
      if (part.type==="Spacer") saved.push(part);
      if (part.children) scan(part.children);
    }
  }
  scan(stored(stage,id).components);
  check(saved.length===2 && saved.filter(s=>s.props?.variant==="line").length===1,"Saved spacers",saved);
  await frameScreen(lake,"section-layers");
  await picture(page,"section-layers-layout-saved");
}

async function longNameBreak({page,width}:Lake,view:Surface) {
  const before=await review(page,view);
  const item=page.locator(view.root).locator(view.kind==="menu" ? "button:not([data-studio-usage])" : view.items)
    .filter({visible:true}).first();
  await item.evaluate((el:any)=>{
    const extra=el.ownerDocument.createElement("span");
    extra.id="lakeLongName";
    extra.textContent=" Too many extra words";
    extra.style.setProperty("display","inline","important");
    el.append(extra);
  });
  try {
    await page.evaluate(stable);
    const found=await review(page,view);
    const red=found.find(f=>!before.some(o=>o.rule===f.rule && o.says===f.says));
    check(red,"Words missed long name",found);
    noteBreak("Words",view.kind+" "+width+" added four words to one name",red.says);
  } finally {
    await page.evaluate("document.getElementById('lakeLongName')?.remove()");
  }
}

async function nameStates(lake:Lake) {
  const {page}=lake;
  await section(lake);
  const input=page.locator("#lg-section-name");
  const faults:unknown[]=[];
  try {
    for (const value of ["",cardName]) {
      await input.fill(value);
      await input.press("Tab");
      await frameScreen(lake,"section-layers");
      await picture(page,value ? "section-layers-typed" : "section-layers-empty");
      await layout(lake).catch(e=>faults.push(String(e)));
      for (const region of areas("section-layers")) faults.push(...await judge(page,region));
      if (!value) continue;
      const full=await input.inputValue();
      const field=await input.evaluate((e:any)=>({
        cut:e.scrollWidth>e.clientWidth+1,overflow:e.ownerDocument.defaultView.getComputedStyle(e).textOverflow
      }));
      if (full!==value) faults.push({rule:"Words",value,full});
      if (field.cut) {
        const opened=await menu(lake);
        if (field.overflow!=="ellipsis" || !opened.content.includes(value))
          faults.push({rule:"Phone and computer",field,menu:opened.content});
      }
    }
  } finally {
    await page.reload();
    await ready(lake);
  }
  check(!faults.length,"Section name states",faults);
}

async function refusedUsage(lake:Lake) {
  const {page,id}=lake;
  await frameScreen(lake,"section-layers");
  const {list,pressUsage,dismiss}=usageControls(page);
  const pattern="**/api/admin/leadgen/sections/"+id+"/usage*";
  await page.route(pattern,route=>route.fulfill({status:503,json:{error:"Usage unavailable"}}));
  try {
    const refused=page.waitForResponse(pattern,{timeout:5000}).catch(()=>null);
    await pressUsage();
    const response=await refused;
    await page.evaluate(stable);
    const content=await list.innerText();
    await picture(page,"section-layers-refused");
    const issues=await usageReview(page);
    check(response?.status()===503 && content.trim() && !/^loading/i.test(content) && !issues.length,
      "Refused usage list",{status:response?.status(),content,issues});
  } finally {
    await page.unroute(pattern);
    await dismiss();
  }
}

// Use a private editor for gestures that change the draft. No save.
async function trailGesture(lake:Lake, action:"drag"|"remove"|"key"|"question"|"answer") {
  const {stage,width,choice}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const trail={...lake,page};
  const frame=page.frameLocator(selectors.frame);
  const part=frame.locator('[data-question-id="route"]');
  const answers=part.locator("[data-lg-choice]");
  const pond=part.locator('[data-lg-choice="pond"]');
  const row=page.locator('[data-outline-qid="route"] > [data-outline-row]');
  const values=()=>answers.evaluateAll((els:any[])=>els.map(el=>String(el.dataset.lgChoice)));
  try {
    await page.goto(editSection(choice));
    await waitForUsage(page);
    await stableTrail(page,selectors.frame);
    await page.locator(selectors.section).click();
    await page.locator(selectors.section+'[aria-pressed=true]').waitFor({timeout:6000});
    await frameScreen(trail,"canvas-phone");
    await stableTrail(page,selectors.frame);
    const initialTools=await toolLayout(page);
    const trailDrawing=()=>part.evaluate((e:any)=>{
      const doc=e.ownerDocument, range=doc.createRange();
      range.selectNodeContents(doc.querySelector('[data-question-id="trail_end"]'));
      return [...e.querySelectorAll("[data-lg-choice]"),range].map(el=>el.getBoundingClientRect().toJSON() as Box);
    });
    const initialDrawing=await trailDrawing();
    if (action==="question") await row.click();
    else {
      const at=await canvasPoint(pond);
      await page.mouse.click(at.x,at.y);
    }
    await page.locator('[data-outline-qid="route"] > [data-outline-row][aria-pressed=true]').waitFor({timeout:6000});
    await frameScreen(trail,"canvas-phone");
    await stableTrail(page,selectors.frame);
    const before=await values();
    const selected=await part.locator(".studio-choice-selected").evaluateAll((els:any[])=>els.map(e=>e.dataset.lgChoice));
    check(before.join()==="hill,pond,wood" && selected.join()===(action==="question" ? "" : "pond"),
      "Canvas Trail selection",{action,before,selected});
    if (action==="drag") {
      const target=frame.locator('[data-width-handle="route"][data-handle-side="right"]:not([data-fr-hside="top"],[data-fr-hside="bottom"]),[data-field-resize-handle="route"][data-fr-wside="right"][data-fr-hside=""]')
        .filter({visible:true}).first();
      await target.waitFor({timeout:6000}).catch(()=>{});
      check(await target.isVisible(),"Canvas missing side handle",
        await frame.locator("[data-field-resize-handle]").evaluateAll((els:any[])=>els.map(e=>e.outerHTML)));
      const start=await canvasPoint(target);
      const w=await part.evaluate((e:any)=>Number(e.getBoundingClientRect().width));
      check(start && w>0,"Canvas width before drag",{start,w});
      const {x,y}=start;
      await page.mouse.move(x,y);
      await page.mouse.down();
      try { await page.mouse.move(x-56,y,{steps:10}); }
      finally { await page.mouse.up(); }
      const changed=await page.waitForFunction(({selector,w})=>{
        const el=(globalThis as any).document.querySelector(selector)?.contentDocument?.querySelector('[data-question-id="route"]');
        const now=el?.getBoundingClientRect().width;
        return now>0 && now<w-2;
      },{selector:selectors.frame,w},{timeout:6000}).catch(()=>null);
      await stableTrail(page,selectors.frame);
      const now=await part.evaluate((e:any)=>Number(e.getBoundingClientRect().width));
      check(changed && now>0 && now<w-2,"Canvas side drag did not narrow Choice",{w,now,start,errors:page.said});
      return;
    }
    if (action==="remove" || action==="key") {
      if (action==="key") await page.keyboard.press("Delete");
      else await page.locator(tools).getByText("Delete",{exact:true}).filter({visible:true}).click({timeout:3000});
      await pond.waitFor({state:"detached",timeout:4000}).catch(()=>{});
      await stableTrail(page,selectors.frame);
      const after=await values();
      check(after.join()==="hill,wood","Canvas Delete must remove only Pond",{before,after,errors:page.said});
      await picture(page,"canvas-phone-deleted-"+action);
      await page.locator(selectors.more).click();
      await page.locator(selectors.menu).getByText("Undo",{exact:true}).click({timeout:3000});
      await pond.waitFor({timeout:4000}).catch(()=>{});
      await stableTrail(page,selectors.frame);
      const restored=await values();
      check(restored.join()===before.join(),"Canvas Undo must restore Pond",{before,restored,errors:page.said});
      return;
    }
    const errors:unknown[]=[];
    try { stillDrawing("Trail",action,initialDrawing,await trailDrawing()); }
    catch (e) { errors.push(String(e)); }
    errors.push(...await readable(page,canvasSelectors,true));
    const bar=page.locator(tools);
    const items=bar.locator(toolItems).filter({visible:true});
    const add=items.filter({hasText:/^\s*\+\s*Add choice\s*$/i});
    await picture(page,"canvas-phone-trail-"+action);
    const placementCheck=async()=>{
      const buttons=await items.evaluateAll((els:any[])=>els.map(e=>{
        const r=e.getBoundingClientRect();
        return {label:e.innerText.trim(),spoken:e.getAttribute("aria-label") || e.title,
          x:r.left,y:r.top,right:r.right,bottom:r.bottom,mid:r.top+r.height/2};
      }));
      const last=buttons.at(-1), first=buttons[0], phone=await page.locator(selectors.phone).boundingBox();
      const inPhone=await frame.getByText(/^\+\s*Add choice$/i).filter({visible:true}).allInnerTexts();
      const devices=await page.locator(selectors.sizes).boundingBox();
      const canvas=await page.locator(selectors.canvas).boundingBox();
      const move=(i:number,way:string)=>[buttons[i]?.label,buttons[i]?.spoken].some(t=>
        t?.replace(/^[↑↓]\s*/,"").trim().toLowerCase()==="move "+way);
      const narrow=action==="question"
        ? buttons.length===3 && move(0,"up") && move(1,"down") && devices &&
          buttons.every(b=>b.y>=devices.y+devices.height-.5)
        : buttons.length===6;
      check(first && last && phone && !inPhone.length && await add.count()===1 && /^\+\s*Add choice$/i.test(last.label)
        && canvas && (width!==390 || narrow) && buttons.every(b=>b.bottom<=phone.y+.5 &&
          b.x>=Math.max(0,canvas.x-.5) && b.right<=Math.min(width,canvas.x+canvas.width+.5) &&
          b.y>=Math.max(0,canvas.y-.5) && Math.abs(b.mid-first.mid)<=2 && (b===last || b.right<=last.x+.5)),
        "Layout + Add choice last above Phone",{action,buttons,devices,canvas,phone,inPhone});
    };
    await placementCheck().catch(e=>errors.push(String(e)));
    if (await items.count()) {
      await checkTools(trail,initialTools,action,errors);
      errors.push(...await review(page,toolView),...await otherToolMenus(page,"trail-"+action));
    }
    if (await add.count()===1) {
      await add.evaluate((e:any)=>e.setAttribute("data-lake-add",""));
      await challenge(trail,"Layout","canvas-phone "+width+" "+action+" Add choice below toolbar",
        "[data-lake-add]","position:relative;top:1000px;transition:none",placementCheck).catch(e=>errors.push(String(e)));
      await add.click({timeout:6000});
      await answers.nth(3).waitFor({timeout:6000}).catch(()=>{});
      await stableTrail(page,selectors.frame);
      const after=await values();
      if (after.length!==4 || after.slice(0,3).join()!==before.join() || new Set(after).size!==4)
        errors.push({rule:"Add one choice",before,after,errors:page.said});
    }
    check(!errors.length,"Canvas choice tools",errors);
  } finally { await page.context().close(); }
}

// Check the actual line boxes before judge scrolls anything into view.
async function visibleRows(root:Locator) {
  return root.evaluate((root:any)=>{
    const doc=root.ownerDocument, win=doc.defaultView, range=doc.createRange();
    const rows:{text:string;rect:Bounds;cut:string[]}[]=[];
    type Bounds={left:number;right:number;top:number;bottom:number};
    const walk=doc.createTreeWalker(root,4);
    while (walk.nextNode()) {
      const n=walk.currentNode, e=n.parentElement;
      if (!n.data.trim() || e.closest("script,style,svg,option") ||
          win.getComputedStyle(e).visibility==="hidden") continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        const cut:string[]=[];
        if (r.left<-.5 || r.right>win.innerWidth+.5 || r.top<-.5 || r.bottom>win.innerHeight+.5) cut.push("window");
        for (let p=e;p;p=p.parentElement) {
          const css=win.getComputedStyle(p), b=p.getBoundingClientRect();
          if (css.display==="contents" || css.display==="inline") continue;
          const x=b.left+p.clientLeft, y=b.top+p.clientTop;
          if (css.overflowX!=="visible" && (r.left<x-1 || r.right>x+p.clientWidth+1) ||
              css.overflowY!=="visible" && (r.top<y-1 || r.bottom>y+p.clientHeight+1))
            cut.push(p.tagName+"."+p.className+" "+JSON.stringify(b));
        }
        for (const y of [r.top+1,r.top+r.height/2,r.bottom-1]) for (const x of [r.left+1,r.left+r.width/2,r.right-1]) {
          const hit=doc.elementFromPoint(x,y);
          if (!hit || hit!==e && !e.contains(hit) && !hit.contains(e)) cut.push(hit?.tagName ?? "outside");
        }
        rows.push({text:n.data.trim(),rect:r.toJSON(),cut});
      }
    }
    return rows;
  });
}

async function usageEdges(lake:Lake,list:Locator) {
  const verify=async()=>{
    const rows=await visibleRows(list);
    const menu=lake.page.locator(selectors.menu);
    const rest=await menu.isVisible() ? await menu.evaluate((el:any)=>{
      const doc=el.ownerDocument, usage=doc.querySelector("[data-studio-usage-list]");
      const box=usage.getBoundingClientRect();
      return [...el.querySelectorAll("button,a,summary,label,[role=menuitem]")].filter(e=>{
        if (usage.contains(e) || e.contains(usage) || !e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})) return false;
        const r=e.getBoundingClientRect();
        const across=Math.min(box.right,r.right)-Math.max(box.left,r.left);
        const down=Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top);
        return across>1 && down>1 && (down<r.height-1 || across<r.width-1);
      }).map(e=>({name:e.innerText,button:e.getBoundingClientRect().toJSON(),usage:box.toJSON()}));
    }) : [];
    check(rows.length && rows.every(row=>!row.cut.length) && !rest.length,
      "Phone and computer cut Used in row",{rows,rest});
  };
  await challenge(lake,"Phone and computer","section-layers "+lake.width+" Used in cuts first row in half",
    "[data-studio-usage-list]","height:7px;max-height:7px;min-height:0;padding:0;overflow:hidden;transition:none",verify);
}

async function refusal(lake:Lake,name:keyof typeof refusedTile) {
  if (name!=="blocked") {
    await section(lake);
    return refusedPart(lake,name);
  }
  // Give an otherwise eligible question a real destination. Keep this
  // section unlinked so Trail still exercises an ordinary choice question.
  const {stage,width}=lake;
  const id=await stage.section("Path", [{
    type:"ButtonAnswerGroup",question_id:"path",question_key:"path",internal_field:"path",
    answer_type:"enum",required:true,props:{label:"Pick a path",auto_advance:true,
      dyn:{after_answer:{then:"go_to",go_to:{"*":lake.id}}}},
    choices:["Short","Long"].map(label=>({label,value:label.toLowerCase(),analytics_id:"path_"+label.toLowerCase()}))
  }],{activity:"Sample",vertical:"Sample",continue_mode:"auto_advance"});
  const page=await stage.open(width,width===390 ? 844 : 900);
  try {
    await page.goto(editSection(id));
    const row='[data-outline-qid="path"] > [data-outline-row]';
    await page.frameLocator(selectors.frame).locator('[data-lg-choice="short"]').waitFor({timeout:6000});
    await page.locator(row).click();
    await page.locator(row+'[aria-pressed=true]').waitFor({timeout:6000});
    await refusedPart({...lake,id,page},name);
    await page.locator('[data-rail-tab="layers"]').click();
    await page.locator(row).click();
    const panel=page.locator('[data-insp-entry="part-choice"]:visible');
    await panel.locator('[data-insp-tab-btn="Content"]').click();
    const content=panel.locator('[data-insp-tab="Content"]:visible');
    const setting=content.locator('[data-insp-control="part-choice/action/after-an-answer"]');
    await setting.waitFor({state:"attached"});
    await openParents(setting);
    const choice=setting.getByRole("combobox",{name:"After an answer",exact:true,includeHidden:true});
    check(await page.locator(row+'[aria-pressed=true]').isVisible() &&
      await setting.getByText("After an answer",{exact:true}).isVisible() &&
      await panelChoice(choice)==="go_to",
      "After an answer must be visible in the selected question’s Content",await content.innerText());
  } finally { await page.context().close(); }
}

async function refusedPart(lake:Lake,name:keyof typeof refusedTile) {
  const {page,width}=lake;
  const before=await outline(page);
  const label=name==="blocked" ? "Answer toast" : name;
  const tile=await refusalTile(lake,label);
  // aria-disabled can suppress Locator.click. Use a real mouse on the tile,
  // just as an operator asking why it can't be added would.
  await tile.scrollIntoViewIfNeeded();
  const at=await tile.boundingBox();
  check(at,"Add missing tile",name);
  await page.mouse.click(at.x+at.width/2,at.y+at.height/2);
  const list=page.locator(selectors.list);
  const reason=list.getByText(refusedTile[name],{exact:true}).filter({visible:true});
  await reason.first().waitFor({timeout:1800}).catch(()=>{});
  await list.evaluate((e:any)=>{e.scrollTop=0;});
  await frameScreen(lake,"add-parts");
  await picture(page,"add-parts-refused-"+({"Pop-up":"popup","Answer toast":"toast",blocked:"blocked","Exit offer":"exit"})[name]);
  const verify=async()=>{
    const rows=await reason.count()===1 ? await visibleRows(reason) : [];
    // Each wrapped rectangle in visibleRows repeats the entire text node.
    const text=name==="blocked" && rows.length ? await reason.innerText() : rows.map(r=>r.text).join(" ");
    const fits=name==="blocked"
      ? new Set(rows.map(r=>Math.round(r.rect.top))).size<=2
      : Math.max(...rows.map(r=>r.rect.top))<Math.min(...rows.map(r=>r.rect.bottom));
    check(rows.length && text.trim().replace(/\s+/g," ")===refusedTile[name] &&
      rows.every(r=>!r.cut.length) && fits &&
      await reason.evaluate((e:any)=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})),
      name==="blocked" ? "Phone and computer expected at most two whole lines" : "Phone and computer expected one visible line",
      {name,expected:refusedTile[name],rows,add:await list.innerText()});
  };
  const issues:unknown[]=[];
  const words=async()=>{
    const text=await list.innerText();
    check(await reason.count()===1 && !/not available here\./i.test(text),"Words Add refusal",
      {name,expected:refusedTile[name],text});
  };
  if (await reason.count()===1) {
    await reason.evaluate((e:any)=>e.setAttribute("data-lake-refusal",""));
    await challenge(lake,"Words","add-parts "+width+" "+name+" vague refusal",
      "[data-lake-refusal]","generic-refusal",words).catch(e=>issues.push(String(e)));
    await challenge(lake,"Phone and computer","add-parts "+width+" "+name+" reason cut",
      "[data-lake-refusal]","position:relative;top:-3000px;transition:none",verify).catch(e=>issues.push(String(e)));
    if (name==="blocked") await challenge(lake,"Phone and computer","add-parts "+width+" blocked refusal exceeds two lines",
      "[data-lake-refusal]","display:block;max-width:104px;min-width:0;white-space:normal;transition:none",verify).catch(e=>issues.push(String(e)));
    await reason.evaluate((e:any)=>e.removeAttribute("data-lake-refusal"));
  } else await words().catch(e=>issues.push(String(e)));
  const after=await outline(page);
  if (await page.locator('[data-rail-tab="add"]').getAttribute("aria-selected")!=="true" ||
      !await tile.isVisible() || JSON.stringify(before)!==JSON.stringify(after))
    issues.push({rule:"Add stays open without insertion",before,after,add:await list.innerText()});
  // The shared Words check calls wrapped prose a hint. Only this refusal
  // has its own two-line allowance, checked for clipping and wrapping above.
  const blockedBox=name==="blocked" && await reason.count()===1 &&
    await reason.evaluate((el:any)=>el.matches("[data-card-usage-error][role=status]"));
  issues.push(...(await review(page,addView)).filter(f=>!(blockedBox && f.rule==="Words" &&
    f.says==="a hint on 2 lines: "+refusedTile.blocked.replace(/"[^"]*"|“[^”]*”/g,"…").slice(0,60))));
  check(!issues.length,"Add refusal "+name,issues);
}

async function earlyFailure(lake:Lake,timing:"during press"|"after Layers") {
  const {stage,width,id}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const pattern="**/api/admin/leadgen/sections/"+id+"/usage*";
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const calls:string[]=[];
  try {
    const tile=await cardTile({...lake,page});
    const list=page.locator(selectors.list), layers=page.locator('[data-rail-tab="layers"]');
    const before=await outline(page);
    await page.route(pattern,async route=>{
      calls.push(route.request().method());
      await held;
      await route.fulfill({status:503,json:{error:"Unavailable"}}).catch(()=>{});
    });
    await tile.scrollIntoViewIfNeeded();
    const at=await tile.boundingBox();
    check(at,"Card tile",await list.innerText());
    await page.mouse.move(at.x+at.width/2,at.y+at.height/2);
    await tile.evaluate((e:any)=>{
      const w=e.ownerDocument.defaultView;
      w.lakePress=[];
      for (const event of ["pointerdown","click"]) e.ownerDocument.addEventListener(event,(ev:any)=>{
        if (ev.target.closest('[data-part-id="part-card"]')) w.lakePress.push(event);
      },true);
    });
    const pending=page.waitForRequest(pattern,{timeout:3000}).catch(()=>null);
    const message=page.getByText(failedCheck,{exact:true}).filter({visible:true});
    await page.mouse.down();
    let pressed=true;
    try {
      if (timing==="after Layers") {
        await page.mouse.up(); pressed=false;
      }
      const request=await pending;
      check(request,"Card usage request missing",{timing,calls,add:await list.innerText()});
      if (timing==="after Layers") {
        await layers.click();
        await page.locator('[data-rail-tab="layers"][aria-selected=true]').waitFor({timeout:2000});
        await page.locator('[data-rail-tab="add"]').evaluate((e:any)=>{
          const w=e.ownerDocument.defaultView;
          w.lakeReopened=false;
          new w.MutationObserver((changes:any[])=>{
            if (e.getAttribute("aria-selected")==="true" || changes.some(c=>c.oldValue==="true"))
              w.lakeReopened=true;
          }).observe(e,{attributes:true,attributeOldValue:true,attributeFilter:["aria-selected"]});
        });
      }
      release();
      const response=await request.response();
      await response?.finished();
      await page.evaluate(stable);
      if (pressed) {
        check(response?.status()===503 && (await page.evaluate("window.lakePress.join()"))==="pointerdown",
          "503 between pointerdown and click",{timing,status:response?.status(),calls});
        await page.mouse.up(); pressed=false;
        await message.first().waitFor({timeout:2000}).catch(()=>{});
      }
    } finally { if (pressed) await page.mouse.up(); }
    await page.evaluate(stable);
    const presses=await page.evaluate("window.lakePress") as string[];
    const after=await outline(page);
    const messages=await message.allInnerTexts();
    const inLayers=await layers.getAttribute("aria-selected")==="true";
    const reopened=await page.evaluate("Boolean(window.lakeReopened)");
    const seen=messages.length===1 ? await visibleRows(message) : [];
    const inAdd=await list.getByText(failedCheck,{exact:true}).filter({visible:true}).count();
    const dialog=await page.locator(liveView.root).isVisible();
    // The refusal can move the tile between down and up. Chromium then
    // sends no click to that tile. Either way one GET must be the entire attempt.
    const events=presses.join();
    const addOpen=await page.locator('[data-rail-tab="add"]').getAttribute("aria-selected")==="true";
    check((events==="pointerdown,click" || timing==="during press" && events==="pointerdown") &&
      calls.length===1 && calls[0]==="GET" && !dialog &&
      JSON.stringify(before)===JSON.stringify(after) && (timing==="during press"
      ? addOpen && !inLayers && await tile.isVisible() && inAdd===1 && messages.length===1 && seen.length && seen.every(r=>!r.cut.length)
      : inLayers && !reopened && !await tile.isVisible() && await page.locator(selectors.section).isVisible()),
      "Card usage 503 "+timing,{presses,calls,messages,seen,inAdd,addOpen,inLayers,reopened,dialog,before,after,add:await list.innerText()});
  } finally {
    release();
    await page.context().close();
  }
}

async function checkTools(lake:Lake,before:Awaited<ReturnType<typeof toolLayout>>,state:string,issues:unknown[]) {
  const {page,width}=lake;
  const where="canvas-phone "+width+" "+state;
  const clear=async()=>{
    const {issues}=await toolLayout(page);
    check(!issues.length,"Phone and computer "+where,issues);
  };
  for (const selector of ['[data-canvas-switch="desktop"]',tools+" button"]) {
    await challenge(lake,"Phone and computer",where+" cover "+selector,selector,"cover",clear)
      .catch(e=>issues.push(String(e)));
  }
  await challenge(lake,"Canvas",where+" phone 13px past its row",selectors.phone,
    "position:relative;top:13px;transition:none",async()=>toolMovement(before,await toolLayout(page),width))
    .catch(e=>issues.push(String(e)));
  await surfaceBreak(lake,toolView,"Look",state+" tool padding",toolItems,"padding:1px 4px")
    .catch(e=>issues.push(String(e)));
}

async function pictureTools(lake:Lake) {
  const {stage,width,sun}=lake;
  const id=await stage.section("Path pictures", [{
    type:"ImageCardAnswerGrid",question_id:"route",question_key:"route",internal_field:"route",required:true,
    answer_type:"enum",props:{label:"Pick a view",auto_advance:true},
    choices:["Hill","Pond","Wood"].map(label=>({label,value:label.toLowerCase(),
      analytics_id:"view_"+label.toLowerCase(),imageMediaId:sun,image_alt:"Sun"}))
  }],{activity:"Sample",vertical:"Sample",continue_mode:"auto_advance"});
  const page=await stage.open(width,width===390 ? 844 : 900);
  const current={...lake,page,id};
  try {
    await page.goto(editSection(id));
    await stableTrail(page,selectors.frame);
    await page.locator(selectors.section).click();
    await frameScreen(current,"canvas-phone");
    const frame=page.frameLocator(selectors.frame);
    const pond=frame.locator('[data-lg-choice="pond"]');
    await page.waitForFunction((frame)=>{
      const img=(globalThis as any).document.querySelector(frame)?.contentDocument?.querySelector('[data-lg-choice="pond"] img');
      return img?.complete && img.naturalWidth>0;
    },selectors.frame,{timeout:6000});
    await stableTrail(page,selectors.frame);
    const before=await toolLayout(page);
    const issues:unknown[]=[];
    const target=await canvasPoint(pond);
    issues.push(...await phoneActions(page,selectors.frame,"picture unpicked"));
    await page.mouse.move(target.x,target.y);
    await page.evaluate(stable);
    issues.push(...await phoneActions(page,selectors.frame,"picture hover"));
    await page.mouse.click(target.x,target.y);
    await stableTrail(page,selectors.frame);
    issues.push(...await phoneActions(page,selectors.frame,"picture picked hover"));
    await frameScreen(current,"canvas-phone");
    await stableTrail(page,selectors.frame);
    await picture(page,"canvas-phone-picture-answer");
    if (width===1280) issues.push(...await otherToolMenus(page,"picture"));
    issues.push(...await phoneActions(page,selectors.frame,"picture picked"));
    if (!await pond.evaluate((e:any)=>e.matches(".studio-choice-selected")))
      issues.push({rule:"Controls picture answer",selected:await frame.locator(".studio-choice-selected").allInnerTexts()});
    await checkTools(current,before,"picture answer",issues);
    issues.push(...await review(page,toolView),...await pictureRow(page,selectors.phone));
    issues.push(...await plant(page,page.locator(tools+' [data-choice-act="image"]:visible').first(),"Look",
      "canvas-phone Image button moved two pixels right",{css:"position:relative;left:2px"},
      async()=>(await review(page,toolView)).filter(f=>f.says.startsWith("tool horizontal gap")).map(f=>f.says)));
    await surfaceBreak(current,toolView,"Look","picture answer tool padding",'[data-choice-act="image"]',
      "padding:2px 6px").catch(e=>issues.push(String(e)));
    for (const action of width===390 ? ["badge"] : ["badge","disabled"]) {
      await surfaceBreak(current,toolView,"Look",action+" tool at choice size",
        '[data-choice-act="'+action+'"]',"font-size:10.5px").catch(e=>issues.push(String(e)));
    }
    for (const action of moreChoices) {
      try {
        if (action!==moreChoices[0]) {
          await page.reload();
          await stableTrail(page,selectors.frame);
          await page.locator(selectors.section).click();
          await frameScreen(current,"canvas-phone");
          await stableTrail(page,selectors.frame);
          const at=await canvasPoint(pond);
          await page.mouse.click(at.x,at.y);
          await stableTrail(page,selectors.frame);
          await frameScreen(current,"canvas-phone");
        }
        await pictureAction(current,action);
      } catch (e) { issues.push({action,error:String(e),tools:await page.locator(tools).allInnerTexts()}); }
    }
    check(!issues.length,"Picture answer",issues);
  } finally { await page.context().close(); }
}

async function unavailableParts(lake:Lake) {
  const {stage,width,id}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const current={...lake,page};
  try {
    await cardTile(current);
    const list=page.locator(selectors.list);
    const tiles=await list.locator(groups+" [data-part-id]").evaluateAll((els:any[])=>els
      .filter(e=>e.matches('[aria-disabled=true],:disabled,[data-part-hint]:not([data-part-seed],[data-part-account])'))
      .map(e=>({label:e.textContent.trim(),hint:e.getAttribute("data-part-hint") || ""})));
    const faults:unknown[]=[];
    for (const {label,hint} of tiles) {
      const tile=await refusalTile(current,label);
      await tile.scrollIntoViewIfNeeded();
      const rect=await tile.boundingBox();
      check(rect,"Words missing Add tile",{label,hint});
      await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
      await page.evaluate(stable);
      const text=await list.innerText();
      if (/not available here\./i.test(text+" "+hint)) faults.push({label,hint,text});
    }
    const noGeneric=async()=>{
      const wrong=(await review(page,addView)).filter(f=>f.rule==="Words" && f.says.startsWith("unhelpful Add refusal"));
      check(!wrong.length,"Words",wrong);
    };
    await list.evaluate((e:any)=>{
      const wrong=e.ownerDocument.createElement("div");
      wrong.id="lakeVague";
      wrong.textContent="Choose a part.";
      e.prepend(wrong);
    });
    try {
      await challenge(current,"Words","add-parts "+width+" generic refusal",selectors.list+" #lakeVague",
        "generic-refusal",noGeneric).catch(e=>faults.push(String(e)));
    } finally { await page.locator("#lakeVague").evaluate((e:any)=>e.remove()); }
    check(!faults.length,"Words unavailable Add parts",faults);
  } finally { await page.context().close(); }
}

async function staleCard(lake:Lake,live:0|1,reopen:boolean) {
  const {stage,width,id}=lake;
  const page=await stage.open(width,width===390 ? 844 : 900);
  const path="/sections/"+id+"/usage", pattern="**/api/admin/leadgen"+path+"*";
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  try {
    const tile=await cardTile({...lake,page});
    const save=page.locator("#lg-section-save"), layers=page.locator('[data-rail-tab="layers"]');
    const initial=await outline(page);
    const usage=await stage.send("GET",path);
    const clean=await save.isDisabled();
    const calls:string[]=[];
    await page.route(pattern,async route=>{
      calls.push(route.request().method());
      await held;
      await route.fulfill({status:200,json:{...usage,live_funnels:live}}).catch(()=>{});
    });
    const pending=page.waitForRequest(pattern,{timeout:4000}).catch(()=>null);
    await tile.click();
    const request=await pending;
    check(request,"Card check missing",{calls,live,reopen});
    await layers.click();
    await page.locator('[data-rail-tab="layers"][aria-selected=true]').waitFor({timeout:3000});
    if (reopen) await openAdd(page);
    const observe=await page.evaluateHandle(({root})=>{
      const w=globalThis as any,d=w.document, seen:string[]=[];
      const button=d.querySelector("#lg-section-save");
      const dialog=d.querySelector(root);
      const watch=new w.MutationObserver((changes:any[])=>{
        if (!button.disabled && button.getAttribute("aria-disabled")!=="true") seen.push("Save on");
        if (dialog?.open || changes.some(c=>c.target===dialog && c.attributeName==="open")) seen.push("question");
      });
      watch.observe(d.body,{subtree:true,attributes:true,attributeFilter:["disabled","aria-disabled","open"]});
      return {seen,watch};
    },liveView);
    release();
    const reply=await request.response();
    await reply?.finished();
    await page.evaluate(stable);
    const seen=await observe.evaluate(o=>{o.watch.disconnect();return o.seen;});
    await observe.dispose();
    const after=await outline(page);
    const disabled=await save.isDisabled(), dialog=await page.locator(liveView.root).isVisible();
    const active=await page.locator('[data-rail-tab][aria-selected=true]').allInnerTexts();
    const cards=await page.frameLocator(selectors.frame).locator(".lg-card-panel").count();
    await picture(page,"add-parts-late-"+live+(reopen ? "-reopened" : "-layers"));
    check(clean && initial.length && reply?.status()===200 && (await reply.json()).live_funnels===live && calls.join()==="GET" &&
      active.join().trim()===(reopen ? "Add" : "Layers") && disabled && !dialog && !seen.length &&
      !page.asked.length && cards===1 && JSON.stringify(initial)===JSON.stringify(after),
      "Card after leaving Add",{live,reopen,status:reply?.status(),clean,calls,seen,active,initial,after,disabled,dialog,cards,asked:page.asked});
  } finally { release(); await page.context().close(); }
}

async function groupTools(lake:Lake) {
  const {stage,width}=lake;
  const id=await stage.section("Walk details",[
    text("start","Plan the walk"),
    {type:"QuestionGrid",question_id:"places",props:{},children:["Origin","Destination"].map(label=>({
      type:"FreeTextQuestion",question_id:label.toLowerCase(),question_key:label.toLowerCase(),
      internal_field:label.toLowerCase(),answer_type:"string",props:{label}
    }))},
    text("finish","End of walk"),go_on("walk_next")
  ],{activity:"Sample",vertical:"Sample"});
  const quote=await stage.send("POST","/quotes",{
    quote_name:"Walk details",funnel_name:"Walk details",activity:"Sample",verticals:["Sample"],status:"active"
  });
  const quoteId=quote.public_id ?? quote.quote.public_id, funnel=quote.funnels[0];
  await stage.pages(funnel.variants[0].public_id,[id]);
  const move="/dyn/looks-move/"+funnel.public_id;
  const {token}=await stage.send("GET",move+"/compare");
  await stage.send("POST",move,{token});
  stage.link("one",quoteId,"walk-details");
  const visitor=await stage.open(390,844);
  const expected=await (async()=>{
    try {
      await visitor.goto("https://one.test/lg/walk-details");
      await visitor.locator('#lg-funnel-root[data-lg-ready="1"] .lg-qgrid input').nth(1).waitFor({timeout:6000});
      await visitor.evaluate(stable);
      return (await groupDrawing(visitor,"",tagSelector)).drawing;
    } finally { await visitor.context().close(); }
  })();
  check(["Plan the walk","Origin","Destination","End of walk","Continue"].every(t=>expected.some(m=>m.text===t)),
    "Canvas visitor group text",expected);
  const page=await stage.open(width,width===390 ? 844 : 900);
  const current={...lake,id,page}, frame=page.frameLocator(selectors.frame);
  const questions=frame.locator('[data-question-id="places"] .lg-qgrid-q');
  const issues:unknown[]=[];
  try {
    await page.goto(editSection(id));
    await questions.nth(1).waitFor({timeout:6000});
    const add=page.locator(tools).getByRole("button",{name:"+ Add a question",exact:true});
    for (const [state,selector] of [
      ["unpicked",selectors.section],["picked",'[data-outline-qid="places"] > [data-outline-row]'],
      ["question",'[data-outline-qid="origin"] > [data-outline-row]']
    ] as const) {
      const row=page.locator(selector);
      if (state==="question" && !await row.isVisible()) await page.locator('[data-outline-qid="places"] [data-outline-toggle]').click();
      await row.click({timeout:4000});
      await page.locator(selector+'[aria-pressed=true]').waitFor({timeout:4000});
      await frameScreen(current,"canvas-phone");
      await questions.nth(1).waitFor({timeout:4000});
      await page.evaluate(stable);
      const screen="canvas-phone-group-"+state;
      await picture(page,screen);
      issues.push(...await otherToolMenus(page,"group-"+state));
      if (state==="question") await groupQuestionName(page,canvasSelectors,screen+" "+width)
        .catch(e=>issues.push(String(e)));
      const verify=async()=>{
        const {drawing,extras}=await groupDrawing(page,selectors.frame,tagSelector);
        check(!extras.length,"Canvas editor in group",{state,extras});
        compare("Canvas group "+state,expected,drawing);
      };
      const original=await verify().then(()=>"",String);
      if (original) issues.push(original);
      const ghost=await frame.locator('[data-question-id="places"]').evaluateHandle((e:any)=>{
        const b=e.ownerDocument.createElement("button");
        b.textContent="+ Add a question";
        b.style.cssText="display:block!important;position:relative!important;visibility:visible!important";
        e.ownerDocument.body.appendChild(b);
        b.setAttribute("data-studio-act","add-question");
        b.style.cssText+=";position:fixed!important;top:40px!important;left:12px!important;z-index:99999!important";
        return b;
      });
      try {
        await page.evaluate(stable);
        const red=await verify().then(()=>"",String);
        if (red && red!==original)
          noteBreak("Canvas",screen+" "+width+" Add a question in Phone",red);
        else issues.push({rule:"Canvas missed question tool",state,red});
      } finally { await ghost.evaluate((e:any)=>e.remove()); await ghost.dispose(); }
      if (state!=="unpicked")
        await shiftLine(page,frame.locator('[data-question-id="finish"]'),12,screen+" "+width,verify)
        .catch(e=>issues.push(String(e)));
      if (state==="unpicked" && await add.count()) issues.push("Controls group action with Section selected");
      if (state==="picked" && !await add.isVisible()) issues.push("Controls no + Add a question above Phone");
      if (await add.isVisible()) {
        const above=async()=>{
          const r=await add.boundingBox(), phone=await page.locator(selectors.phone).boundingBox();
          const layout=await toolLayout(page);
          check(phone && r && r.y+r.height<=phone.y && !layout.issues.length,
            "Layout group tools",{r,phone,layout});
        };
        await add.evaluate((el:any)=>el.setAttribute("data-lake-question",""));
        await challenge(current,"Layout",screen+" "+width+" group tool over Phone","[data-lake-question]",
          "position:relative;top:80px;transition:none",above).catch(e=>issues.push(String(e)));
        issues.push(...await review(page,toolView));
        await surfaceBreak(current,toolView,"Look","group tool padding","[data-lake-question]",
          "padding:2px").catch(e=>issues.push(String(e)));
      }
    }
    await page.locator('[data-outline-qid="places"] > [data-outline-row]').click();
    await frameScreen(current,"canvas-phone");
    if (await add.isVisible()) {
      const before=await questions.count();
      await add.click();
      await questions.nth(2).waitFor({timeout:5000}).catch(()=>{});
      const after=await questions.count(), layers=await outline(page);
      if (before!==2 || after!==3 || !await page.locator("#lg-section-save").isEnabled())
        issues.push({rule:"Add one question",before,after,layers,errors:page.said});
      await frameScreen(current,"canvas-phone");
      await picture(page,"canvas-phone-group-added");
    } else issues.push({rule:"Controls group tool missing",tools:await page.locator(tools).allInnerTexts()});
    check(!issues.length,"Canvas question group",issues);
  } finally { await page.context().close(); }
}

// Menus may cover the drawing. Measure them against the button that
// opened them, not against the origin of the window or the phone.
async function toolMenu(page:Page,trigger:Locator,menu:Locator,screen:string) {
  const rows=menu.locator(menuAction).filter({visible:true});
  await menu.waitFor();
  await page.evaluate(stable);
  await picture(page,screen);
  const read=async()=>{
    const button=await trigger.boundingBox();
    const style=await menu.evaluate((e:any)=>{
      const w=e.ownerDocument.defaultView, s=w.getComputedStyle(e);
      return {position:s.position,radius:s.borderRadius,border:s.borderColor,width:s.borderWidth,style:s.borderStyle,
        box:e.getBoundingClientRect().toJSON(),background:s.backgroundColor,shadow:s.boxShadow,viewport:[w.innerWidth,w.innerHeight]};
    });
    const entries=await rows.evaluateAll((els:any[])=>els.map(e=>{
      const words=e.ownerDocument.createRange();
      words.selectNodeContents(e);
      const lines=new Set([...words.getClientRects()].filter(r=>r.width && r.height).map(r=>Math.round(r.top+r.height/2)));
      return {name:e.innerText,lines:lines.size,...e.getBoundingClientRect().toJSON()};
    }).sort((a,b)=>a.top-b.top));
    const issues:string[]=[], b=style.box;
    const gap=button && b.top-button.y-button.height;
    const inside=b.left>=0 && b.right<=style.viewport[0] && b.top>=0 && b.bottom<=style.viewport[1];
    if (!button || gap===null || gap<3 || gap>8 || style.position==="fixed" ||
        (Math.abs(b.right-button.x-button.width)>2 && !inside))
      issues.push("Layout tool menu detached "+JSON.stringify({button,gap,style}));
    if (style.radius!=="8px" || style.border!=="rgb(214, 221, 232)" || style.width!=="1px" ||
        style.style!=="solid" || style.background!=="rgb(255, 255, 255)" || style.shadow==="none")
      issues.push("Look tool menu "+JSON.stringify(style));
    if (!inside || !entries.length || entries.some((e,i)=>e.lines>1 || e.left<b.left-1 || e.right>b.right+1 ||
        e.top<b.top-1 || e.bottom>b.bottom+1 || i>0 && e.top<entries[i-1].bottom-0.5))
      issues.push("Phone and computer tool menu needs whole rows "+JSON.stringify({b,entries}));
    return issues;
  };
  const issues=await menuSpacing(page,rows,screen);
  issues.push(...await menuRows(page,menu,screen));
  issues.push(...await plant(page,menu,"Layout",screen+" detached from trigger",{css:"translate:0 42px"},read));
  issues.push(...await plant(page,menu,"Look",screen+" wrong corner",{css:"border-radius:17px"},read));
  issues.push(...await plant(page,menu,"Look",screen+" wrong border",{css:"border-color:black"},read));
  issues.push(...await plant(page,rows.last(),"Phone and computer",screen+" row over previous row",
    {css:"translate:0 -20px"},read));
  return [...new Set(issues)];
}

async function otherToolMenus(page:Page,state:string) {
  const bar=page.locator(tools);
  const triggers=bar.locator(toolItems).filter({visible:true,hasText:/^\s*(?:⋯|…|\.\.\.)\s*$/});
  const issues:unknown[]=[];
  for (let i=0,n=await triggers.count();i<n;i++) {
    const trigger=triggers.nth(i);
    await trigger.click();
    const menu=bar.locator(".builder-pop:visible,[role=menu]:visible,[data-studio-more-panel]:visible").first();
    try {
      issues.push(...await toolMenu(page,trigger,menu,"canvas-phone-menu-"+state+"-"+i));
      await menu.evaluate((e:any)=>e.setAttribute("data-lake-tool-pop",""));
      issues.push(...await menuJudge(page,{root:"[data-lake-tool-pop]",fits:true}));
      await menu.evaluate((e:any)=>e.removeAttribute("data-lake-tool-pop"));
    } finally { if (await menu.isVisible()) await trigger.click(); }
  }
  return issues;
}

async function pictureAction({page,width}:Lake,action:string) {
  const bar=page.locator(tools);
  const visible=bar.locator(toolItems).filter({visible:true});
  const issues:unknown[]=[];
  if (width===390) {
    const more=visible.filter({hasText:/^\s*⋯\s*$/});
    check(await more.count()===1,"Controls picture menu",await visible.allInnerTexts());
    await more.click();
    await page.evaluate(stable);
    const actions=visible.filter({hasText:/^\s*(?:Disable|Copy|\+ Add choice)\s*$/});
    const menu=actions.first().locator("..");
    const words=await menu.locator(toolItems).filter({visible:true}).allInnerTexts();
    check(words.map(s=>s.trim()).filter(w=>w!=="⋯").join("|")===moreChoices.join("|"),"Controls picture menu rows",words);
    if (action===moreChoices[0]) {
      issues.push(...await toolMenu(page,more,menu,"canvas-phone-picture-tools"));
      await menu.evaluate((el:any)=>el.setAttribute("data-lake-picture-menu",""));
      issues.push(...await menuJudge(page,{root:"[data-lake-picture-menu]"}));
      const rows=await visibleRows(menu);
      if (rows.some(r=>r.cut.length)) issues.push({rule:"Phone and computer",rows});
    }
  }
  const button=bar.getByText(action,{exact:true}).filter({visible:true});
  check(await button.count()===1,"Controls missing "+action,await visible.allInnerTexts());
  if (width===1280 && action===moreChoices[0]) {
    // The desktop equivalent of the narrow menu is the expanded tool row.
    await button.focus();
    await picture(page,"canvas-phone-picture-tools");
  }
  await button.click();
  const answers=page.frameLocator(selectors.frame).locator('[data-question-id="route"] [data-lg-choice]');
  const disabled=action==="Disable";
  const changed=disabled
    ? page.frameLocator(selectors.frame).locator('[data-lg-choice="pond"]:is(:disabled,[aria-disabled=true])')
    : answers.nth(3);
  await changed.waitFor({timeout:4000}).catch(()=>{});
  await stableTrail(page,selectors.frame);
  const values=await answers.evaluateAll((els:any[])=>els.map(e=>({
    value:String(e.dataset.lgChoice),name:e.innerText.trim(),image:e.querySelector("img")?.getAttribute("src"),
    disabled:e.matches(":disabled,[aria-disabled=true]")
  })));
  const ids=values.map(v=>v.value);
  const correct=disabled ? ids.join()==="hill,pond,wood" && values.map(v=>v.disabled).join()==="false,true,false" :
    new Set(ids).size===4 && ids.length===4 && (action==="Copy"
      ? ids[0]==="hill" && ids[1]==="pond" && ids[3]==="wood" && values[2]?.name.includes("Pond") &&
        !!values[2]?.image && values[2].image===values[1]?.image
      : ids.slice(0,3).join()==="hill,pond,wood" && !values[3]?.name.includes("Pond"));
  if (!correct) issues.push({rule:"Controls picture "+action,values,errors:page.said});
  check(!issues.length,"Picture "+action,issues);
}

async function privateEditor(lake:Lake,id:string) {
  const page=await lake.stage.open(lake.width,lake.width===390 ? 844 : 900);
  page.setDefaultTimeout(5000);
  return {...lake,id,page};
}

async function olderFrameWithoutLogo(lake:Lake) {
  const {stage,width}=lake, screen="canvas-phone-older-no-logo";
  const id=await stage.section("Older frame",[
    {type:"QuestionHeadline",question_id:"q_head",bind:"section_headline"},
    {type:"ProgressBar",question_id:"q_oldbar",props:{mode:"percent",percent:40}},
    {type:"ButtonAnswerGroup",question_id:"q_car",internal_field:"car",answer_type:"enum",
      choices:[{label:"Yes",value:"yes",analytics_id:"yes"},{label:"No",value:"no",analytics_id:"no"}]}
  ],{activity:"Sample",vertical:"Sample"});
  const quote=await stage.send("POST","/quotes",{quote_name:"Older",funnel_name:"Older",activity:"Sample",
    verticals:["Sample"],status:"active"});
  const funnel=quote.funnels[0], path="/funnels/"+funnel.public_id;
  await markOlderEngine(stage.db as never,funnel.public_id);
  await stage.send("PUT",path+"/frame",{frame_config_json:{header:{enabled:true},progress:{style:"bar"}}});
  await stage.pages(funnel.variants[0].public_id,[id]);
  // Without a site the renderer emits the missing-logo note alone. A site
  // with no logo exercises the settings link as well.
  stage.link("bare",quote.public_id,"bare");
  check((await stage.send("GET",path+"/engine")).dyn_engine===false,"Older frame",path);
  const {page}=await privateEditor(lake,id);
  try {
    await page.addInitScript(funnel=>{
      const win=globalThis as any;
      if (win===win.top) win.localStorage.setItem("lg-studio-preview-pick",JSON.stringify({funnel,site:"bare"}));
    },funnel.public_id);
    await page.goto(editSection(id,quote.public_id));
    const frame=page.frameLocator(selectors.frame);
    const track=frame.locator('[data-question-id="frame_progress"] .lg-progress-track');
    await page.waitForFunction('document.querySelector("[data-preview-site]")?.value==="bare"');
    await track.waitFor({timeout:30_000});
    await frame.locator('[data-question-id="q_oldbar"] .lg-progress-track').waitFor();
    await frame.locator('[data-question-id="q_car"]').waitFor();
    const read=()=>track.evaluate((bar:any)=>{
      const doc=bar.ownerDocument, faults:string[]=[];
      for (const hint of doc.querySelectorAll(".lg-frame-logo-fallback,[data-admin-preview-hint],.lg-frame-logo-fallback-link,.lg-header-inner>div:has(>.lg-frame-logo-fallback)")) {
        if (hint.getClientRects().length) faults.push("Canvas logo hint occupies space: "+hint.className);
      }
      if (/No logo|Open Site settings/i.test(doc.body.innerText)) faults.push("Canvas shows site settings");
      for (const id of ["frame_progress","q_oldbar"]) {
        const part=doc.querySelector('[data-question-id="'+id+'"] .lg-progress-track');
        const r=part?.getBoundingClientRect();
        if (!part?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !r.width || !r.height) {
          faults.push("Canvas progress missing "+id);
          continue;
        }
        for (let x=r.left+2;x<r.right-2;x++) {
          const front=doc.elementFromPoint(x,r.top+r.height/2);
          if (!part.contains(front)) {
            faults.push("Canvas "+id+" covered at "+x+" by "+front?.className);
            break;
          }
        }
      }
      return faults;
    });
    await page.evaluate(stable);
    const issues=await read();
    await page.locator('[data-outline-qid="q_oldbar"] > [data-outline-row]').click();
    await page.locator(selectors.settings).getByRole("button",{name:"Move there",exact:true}).waitFor();
    await page.evaluate(stable);
    const before=await read();
    issues.push(...before);
    await picture(page,screen);
    // A painted placeholder, its link and a separate obstruction must each be detected.
    for (const kind of ["fallback","link","cover"]) {
      const probe=await track.evaluateHandle((bar:any,kind)=>{
        const doc=bar.ownerDocument, el=doc.createElement("div"), r=bar.getBoundingClientRect();
        if (kind==="fallback") el.className="lg-frame-logo-fallback";
        if (kind==="link") el.setAttribute("data-admin-preview-hint","1");
        el.style.cssText="display:block!important;position:fixed;z-index:2147483647;pointer-events:auto;background:white;width:20px;height:12px;left:"+
          (r.left+r.width/2)+"px;top:"+(kind==="cover" ? r.top+r.height/2-6 : r.bottom+10)+"px";
        doc.body.appendChild(el);
        return el;
      },kind);
      try {
        const red=(await read()).find(f=>!before.includes(f));
        if (red) noteBreak("Canvas",screen+" "+width+" "+kind,red);
        else issues.push("Missed canvas "+kind);
      } finally { await probe.evaluate((el:any)=>el.remove()); await probe.dispose(); }
    }
    check(!issues.length,"Older frame without a logo",issues);
  } finally { await page.context().close(); }
}

const sampleSection=(stage:Stage,name:string)=>stage.section(name,[text("note","Lake shore"),go_on()],
  {activity:"Sample",vertical:"Sample"});

async function usageCount(lake:Lake,scenario:0|1|2|"parent"|"refresh") {
  const {stage,width}=lake;
  const count=scenario==="refresh" ? 2 : scenario==="parent" ? 1 : scenario;
  const id=scenario===1 ? lake.id : await sampleSection(stage,"Usage "+scenario);
  const names=scenario==="parent" ? ["Paths parent"] : count===1 ? ["Lake walk"] : count===2 ? ["East path","West path"] : [];
  let attachSecond:(()=>Promise<Obj>)|undefined;
  if (count===2 || scenario==="parent") {
    // Two distinct funnels under ONE parent distinguish counting the funnels
    // from changing the noun on the old counter.
    const q=await stage.send("POST","/quotes",{quote_name:"Paths "+scenario,funnel_name:"East path",activity:"Sample",
      verticals:["Sample"],status:"active"});
    const path="/quotes/"+(q.public_id ?? q.quote.public_id);
    const second=await stage.send("POST",path+"/funnels",{funnel_name:"West path"});
    const shared=scenario==="parent" ? id : await sampleSection(stage,"Path start "+scenario);
    if (!(await stage.send("GET",path+"/shared-page")).shared_page) await stage.send("POST",path+"/shared-page",{});
    await stage.send("PUT",path+"/shared-page",{slots:[{kind:"fixed",section_id:shared}]});
    if (scenario!=="parent") {
      await stage.pages(q.funnels[0].variants[0].public_id,[id]);
      if (scenario==="refresh") attachSecond=()=>stage.pages(second.variants[0].public_id,[id]);
      else await stage.pages(second.variants[0].public_id,[id]);
    }
  }
  const current=await privateEditor(lake,id);
  const {page}=current, {list,chip,pressUsage}=usageControls(page);
  const screen="section-layers-usage-"+scenario;
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await frameScreen(current,"section-layers");
    const issues:unknown[]=[];
    const menu=page.locator(selectors.menu);
    if (width===390) await page.locator(selectors.more).click();
    await page.evaluate(stable);
    const where=width===390 ? menu : page.locator(selectors.bar);
    if (await where.locator("[data-studio-usage]").filter({visible:true}).count()!==1) issues.push({rule:"Layout usage chip",content:await where.innerText()});
    await picture(page,screen);
    issues.push(...await usageWords(page,chip,attachSecond ? 1 : count));
    if (attachSecond) await attachSecond();
    issues.push(...await menuJudge(page,{root:width===390 ? selectors.menu : selectors.bar,content:"#lg-section-name"},
      attachSecond ? 1 : count));
    await pressUsage();
    await list.getByText(names.length ? new RegExp(names.at(-1)!) : /not used|no (?:funnel|quote)/i)
      .first().waitFor({timeout:4000}).catch(()=>{});
    await page.evaluate(stable);
    const detail=await list.innerText();
    await picture(page,screen+"-list");
    if (names.some(name=>!detail.includes(name))) issues.push({rule:"Words missing funnel",names,detail});
    const more=list.locator(menuAction).filter({hasText:/^\s*Usage & locks\s*›\s*$/,visible:true});
    issues.push(...await menuSpacing(page,more,screen+" Usage & locks ›"));
    if (width===1280 && (!count || await list.locator("b + button:visible").count())) {
      const gap=async()=>{
        const heading=await list.locator("b").filter({hasText:/^No locks$/i}).boundingBox();
        const button=await more.boundingBox();
        if (heading && button && heading.y<button.y+button.height && button.y<heading.y+heading.height &&
            Math.abs(button.x-heading.x-heading.width-6)<.1) return [];
        return ["Look expected 6 px between No locks and Usage & locks "+JSON.stringify({heading,button})];
      };
      issues.push(...await plant(page,more,"Look",screen+" remove space after No locks",
        {css:"position:relative;left:-6px"},gap));
    }
    issues.push(...await usageReview(page));
    issues.push(...await usageWords(page,chip,count,list));
    // The count must follow the list's fresh read, including when the
    // trigger is hidden again by closing the mobile menu.
    await page.keyboard.press("Escape");
    if (!await chip.isVisible()) await page.locator(selectors.more).click();
    await page.evaluate(stable);
    issues.push(...await usageWords(page,chip,count));
    check(!issues.length,"Usage in "+scenario+" funnels",issues);
  } finally { await page.context().close(); }
}

async function createAccount(lake:Lake,start:"Section"|"Card"|"inside Card") {
  const current=await privateEditor(lake,lake.id);
  const {page}=current;
  const screen="add-parts-account-"+start.toLowerCase().replace(" ","-");
  try {
    await page.goto(editSection(lake.id));
    await waitForUsage(page);
    if (start==="Section") await section(current);
    else await pickCard(current);
    if (start==="inside Card") {
      const inside=page.locator(selectors.settings).locator("button").filter({hasText:/Add a part inside/i})
        .or(page.locator(selectors.settings+' button[aria-label="Add a part inside"]')).first();
      await inside.waitFor({state:"attached"});
      const folds=inside.locator("xpath=ancestor::details[not(@open)]");
      for (let i=0;i<6 && await folds.count();i++) await folds.first().locator("xpath=./summary").click();
      await inside.click();
      await page.locator('[data-rail-tab="add"][aria-selected=true]').waitFor();
    }
    const tile=await findTile(page,"Create account");
    await frameScreen(current,"add-parts");
    await tile.hover();
    await page.evaluate(stable);
    await picture(page,screen);
    const issues:unknown[]=await accountHint(page,selectors.list,screen);
    issues.push(...await judge(page,{root:selectors.list}));
    const roots=()=>page.locator('[data-outline-qid="next"]').evaluate((row:any)=>
      [...row.closest("li").parentElement.children].map(el=>el.querySelector("[data-outline-qid]")?.dataset.outlineQid as string)
        .filter(Boolean));
    const before=await roots();
    await tile.click();
    const frame=page.frameLocator(selectors.frame);
    await frame.getByText(/Confirm password/i).first().waitFor({timeout:4000}).catch(()=>{});
    await page.locator('[data-rail-tab="layers"]').click();
    await page.evaluate(stable);
    const after=await roots();
    const group=frame.locator('[data-question-id="'+after.at(-1)+'"]');
    const words=await group.evaluateAll((els:any[])=>els.flatMap(el=>
      [el.innerText,...[...el.querySelectorAll("input")].map(field=>field.placeholder)] as string[]));
    if (before.at(-1)!=="next" || after.length!==before.length+1 || after.slice(0,-1).join()!==before.join() ||
        !["Email","Password","Confirm password"].every(label=>words.join(" ").includes(label)))
      issues.push({rule:"Layout account must follow Continue",before,after,words,outline:await outline(page)});
    issues.push(...await wholeLayerRows(page,screen));
    await picture(page,screen+"-added");
    check(!issues.length,"Create account "+start,issues);
  } finally { await page.context().close(); }
}

const sectionPath=(id:string)=>"/api/admin/leadgen/sections/"+id;
const nameField="#lg-section-name", saveButton="#lg-section-save";
function savedName(stage:Stage,id:string) {
  return (stage.db.prepare("SELECT section_name AS name FROM leadgen_sections WHERE public_id=?").get(id) as Obj).name as string;
}

async function enterName(page:Page,name:string) {
  const field=page.locator(nameField);
  await field.fill(name);
  await field.press("Tab");
  await page.evaluate(stable);
}

async function statePicture(page:Page,screen:string) {
  await page.locator(selectors.bar).evaluate((e:any)=>e.scrollIntoView({block:"start",behavior:"instant"}));
  await page.evaluate(stable);
  await picture(page,screen);
  const issues:Finding[]=[];
  for (const region of areas("section-layers")) issues.push(...await menuJudge(page,region));
  return issues;
}

// Read the unassisted reload before statePicture or the design judge can
// scroll it. Reopening a part may scroll Layers and the scaled canvas only.
async function savedFeedback(page:Page,screen:string,expectedPart?:string) {
  const read=()=>page.evaluate(({selectors,expectedPart})=>{
    const win=globalThis as any, doc=win.document, errors:string[]=[];
    const scroll={body:doc.body.scrollTop,root:doc.documentElement.scrollTop,window:win.scrollY};
    if (Object.values(scroll).some(y=>y!==0)) errors.push("Save scrolled the page "+JSON.stringify(scroll));
    const visible=(el:any)=>el?.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && el.getBoundingClientRect().height>0;
    const status=doc.querySelector("[data-section-feedback] [data-insp-save-status]");
    const r=status?.getBoundingClientRect();
    if (!visible(status) || status.innerText.trim()!=="Saved." || r.top<0 || r.bottom>win.innerHeight ||
        r.left<0 || r.right>win.innerWidth || !status.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
      errors.push("Saved. out of sight "+JSON.stringify(r));

    const row=doc.querySelector("[data-outline-qid][data-outline-selected]");
    const id=expectedPart || new URL(win.location.href).searchParams.get("q") || row?.dataset.outlineQid;
    if (!id) return errors;
    const inside=(name:string,box:any,top:number,bottom:number)=>{
      const start=box.getBoundingClientRect().top+box.clientTop, end=start+box.clientHeight;
      if (top<start-1 || bottom>end+1)
        errors.push(name+" outside its pane "+JSON.stringify({id,top,bottom,start,end}));
    };
    if (!visible(row) || row.dataset.outlineQid!==id) errors.push("Missing selected Layers row "+id);
    else {
      const rect=row.getBoundingClientRect();
      inside("Layers row",row.closest("[data-outline-parts]"),rect.top,rect.bottom);
      inside("Layers row",row.closest(selectors.list),rect.top,rect.bottom);
    }
    const frame=doc.querySelector(selectors.frame);
    const part=frame.contentDocument?.querySelector(".studio-selected-node[data-question-id]");
    // A conditional Local that is still hidden has only a Layers row.
    if (!visible(part) && row?.querySelector("[data-outline-badge]")?.innerText.trim()==="when" && !expectedPart) return errors;
    if (!visible(part) || part.dataset.questionId!==id) errors.push("Missing selected drawing "+id);
    else {
      const f=frame.getBoundingClientRect(), scale=f.width/frame.offsetWidth, p=part.getBoundingClientRect();
      inside("Drawing",doc.querySelector(selectors.phone),f.top+p.top*scale,f.top+p.bottom*scale);
      if (!part.contains(frame.contentDocument.elementFromPoint(p.left+p.width/2,p.top+p.height/2)))
        errors.push("Picked part covered in drawing "+id);
    }
    return errors;
  },{selectors,expectedPart});
  const issues=await read();
  await page.waitForTimeout(1000);
  issues.push(...(await read()).map(error=>"After 1 s: "+error));
  const picked=await page.evaluate(()=>{
    const doc=(globalThis as any).document;
    const row=doc.querySelector("[data-outline-qid][data-outline-selected]");
    const part=doc.querySelector("#lg-studio-canvas-frame")?.contentDocument?.querySelector(".studio-selected-node[data-question-id]");
    return part ? row?.dataset.outlineQid as string|undefined : undefined;
  });
  const id=expectedPart ?? picked;
  if (id) issues.push(...await savedPart(page,id,screen));
  return [...issues,...await feedbackLine(page,"Saved.",screen)];
}

// Include intercepted requests. Stop at navigation so the new document's
// opening GET cannot count as a recovery read.
type RecoveryStep = "stored" | "unchanged" | "changed" |
  {retry:number|undefined} | {body:Obj;status:number|undefined};

function watchPatch(page:Page,path:string) {
  type Call={method:string;url:string;raw:string|null;guard?:string;status?:number;tag?:string;answeredAt?:number};
  const requests=new Map<object,Call>();
  let active=true;
  page.on("request",req=>{
    if (requests.size && req.isNavigationRequest() && req.frame()===page.mainFrame()) active=false;
    if (!active || new URL(req.url()).pathname!==path || (!requests.size && req.method()!=="PATCH")) return;
    requests.set(req,{method:req.method(),url:req.url(),raw:req.postData(),guard:req.headers()["if-match"]});
  });
  page.on("response",reply=>{
    const call=requests.get(reply.request());
    if (call) { call.answeredAt=requests.size; call.status=reply.status(); call.tag=reply.headers().etag; }
  });
  return (...steps:RecoveryStep[])=>{
    const calls=[...requests.values()], first=calls[0];
    check(first?.raw && first.guard && calls.length===steps.length+1,"Exact recovery sequence",{steps,calls});
    let pending=first, revision=first.guard;
    for (const [i,step] of steps.entries()) {
      const call=calls[i+1]!;
      if (typeof step==="string") {
        check(call.method==="GET" && new URL(call.url).searchParams.get("look_view")==="1" &&
          call.answeredAt===i+2 && call.status===200 && call.tag && (call.tag===pending.guard)===(step==="unchanged"),
          "Read the current section and revision before retry",{i,steps,calls});
        // Only a read confirming the pending values may advance the draft.
        if (step==="stored") revision=call.tag;
        continue;
      }
      const retry="retry" in step, status=retry ? step.retry : step.status;
      check(call.method==="PATCH" && call.raw && call.status===status && (status!==200 || call.tag) &&
        (retry ? call.raw===pending.raw && call.guard===pending.guard :
          call.guard===revision && isDeepStrictEqual(JSON.parse(call.raw),step.body)),
        "Retry the unconfirmed bytes and guard or send only the outstanding edit",{i,steps,calls});
      if (retry && status===200 && steps[i-1]==="changed")
        check(call.tag===calls[i]?.tag,"A normalized no-op must not advance the read revision",{i,steps,calls});
      if (call.status===200) revision=call.tag!;
      pending=call;
    }
    return revision;
  };
}

async function lostTextConflict(lake:Lake,change:"same part"|"another part"|"Text inside Card") {
  const {stage}=lake, own="Morning walk", draft="Morning walk by the lake", theirs="Evening walk";
  const id=await stage.section("Two windows "+change,[text("note","Lake shore"),text("other","Town square"),
    {type:"CardPanel",question_id:"card",props:{padding:"m"},children:[text("first","Inside")]},go_on()],
    {activity:"Sample",vertical:"Sample"});
  const {page}=await privateEditor(lake,id), path=sectionPath(id);
  const screen="section-layers-lost-text-"+change.toLowerCase().replaceAll(" ","-");
  const verifyRecovery=watchPatch(page,path), save=page.locator(saveButton);
  const requests:Obj[]=[], issues:unknown[]=[];
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await page.locator('[data-outline-qid="note"] > [data-outline-row]').click();
    const field=page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
    await field.fill(own);
    await field.press("Tab");
    let committed=0;
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()!=="PATCH") return route.fallback();
      requests.push(req.postDataJSON());
      if (requests.length>1) return route.fallback();
      const first=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
      committed=first.status;
      return route.abort("failed");
    });
    await save.click();
    const lost="Save not confirmed. Try again.";
    await page.getByText(lost,{exact:true}).first().waitFor();
    issues.push(...await refusalWords(page,lost,screen),...await feedbackLine(page,lost,screen));
    const changed=stored(stage,id);
    check(committed===200 && changed.components[0].props.text===own,"First text stored before lost reply",changed);
    if (change==="Text inside Card") changed.components[2].children.push(text("added",theirs));
    else changed.components[change==="same part" ? 0 : 1].props.text=theirs;
    const other=await stage.ask(path,{method:"GET"}), tag=other.headers.get("etag");
    check(tag,"Other window has current tag",other.status);
    const written=await stage.ask(path,{method:"PATCH",headers:{"if-match":tag,"content-type":"application/json"},
      body:JSON.stringify({content_json:changed})});
    const before=stored(stage,id);
    check(written.status===200 && isDeepStrictEqual(before,changed),"Other window stored its edit",{before,changed});
    await field.fill(draft);
    await field.press("Tab");
    await save.click();
    // T366.1 After 2–3: only a competing edit of this text conflicts.
    // A newer draft still needs its own guarded PATCH beside a different part.
    if (change !== "same part") {
      await page.getByText("Saved.", {exact:true}).first().waitFor();
      const both = structuredClone(before);
      both.components[0].props.text = draft;
      check(requests.length === 2 && isDeepStrictEqual(stored(stage,id), both),
        "Save just the later draft beside the other edit", requests);
      verifyRecovery("stored", {body: {content_json: JSON.stringify(both)}, status: 200});
      await page.reload();
      await waitForUsage(page);
      check(isDeepStrictEqual(stored(stage,id), both) && !issues.length, "Both changes on reload", issues);
      return;
    }
    await page.getByText(conflictLine,{exact:true}).first().waitFor();
    issues.push(...await refusalWords(page,conflictLine,screen),...await feedbackLine(page,conflictLine,screen),
      ...await statePicture(page,screen));
    verifyRecovery("changed");
    const after=stored(stage,id);
    check(requests.length===1 && isDeepStrictEqual(after,before) && await field.inputValue()===draft &&
      await save.isEnabled() && !await page.getByText("Saved.",{exact:true}).first().isVisible() && !issues.length,
      "Conflict preserves the stored tree and local text without replay",{requests,before,after,issues});
  } finally { await page.context().close(); }
}

async function savedContainer(lake:Lake,kind:"Card"|"Group"|"Question group") {
  const {stage}=lake, card=kind==="Card", questions=kind==="Question group";
  const screen="canvas-phone-reopened-"+kind.toLowerCase().replace(" ","-");
  const target={type:card ? "CardPanel" : questions ? "QuestionGrid" : "Stack",question_id:"picked",
    props:card ? {padding:"s"} : {},children:questions ? ["Origin","Destination"].map(label=>({
      type:"FreeTextQuestion",question_id:label.toLowerCase(),question_key:label.toLowerCase(),
      internal_field:label.toLowerCase(),answer_type:"string",props:{label}
    })) : [text("inside","A walk by the lake")]};
  const id=await stage.section("Reopen "+kind,[
    {type:"ImageBlock",question_id:"sun",props:{source:"media",logoMediaId:lake.sun,alt:"Sun"}},target,go_on()
  ],{activity:"Sample",vertical:"Sample"});
  // A placed section on the newer engine exercises the real look plan and
  // its kept_presets projection for the original inner spacing.
  const quote=await stage.send("POST","/quotes",{quote_name:"Reopen "+kind,funnel_name:"Reopen "+kind,
    activity:"Sample",verticals:["Sample"],status:"active"});
  const funnel=quote.funnels[0], move="/dyn/looks-move/"+funnel.public_id;
  await stage.pages(funnel.variants[0].public_id,[id]);
  const {token}=await stage.send("GET",move+"/compare");
  await stage.send("POST",move,{token});
  const {page}=await privateEditor(lake,id), issues:unknown[]=[];
  const row=page.locator('[data-outline-qid="picked"] > [data-outline-row]');
  const frame=page.frameLocator(selectors.frame), drawing=frame.locator('[data-question-id="picked"]').first();
  try {
    await page.goto(editSection(id,quote.public_id ?? quote.quote.public_id));
    await waitForUsage(page);
    await drawing.waitFor();
    const image=frame.locator('img[alt="Sun"]').first();
    await image.evaluate((img:any)=>img.decode());
    // Let the first paint of the reopened document run before the picture
    // above the selection acquires its natural height.
    let reopening=false;
    page.on("framenavigated",f=>{if (f===page.mainFrame()) reopening=true;});
    await page.route(url=>url.pathname.includes("/media/") || url.pathname.startsWith("/r2/"),async route=>{
      if (reopening && route.request().resourceType()==="image") await new Promise(r=>setTimeout(r,300)); // not the page's own clock: the page may be closed by then
      await route.fallback();
    });
    await page.evaluate(stable);
    check(await drawing.evaluate((el:any)=>el.getBoundingClientRect().top>900),"Pick a part below the tall picture",kind);
    for (const value of card ? [3,16] : [0]) {
      await row.click();
      if (card) {
        const panel=page.locator(selectors.settings);
        await panel.locator('[data-insp-entry="part-card"]:visible [data-insp-tab-btn="Style"]').first().click();
        await page.evaluate(stable);
        await page.waitForFunction("![...document.querySelectorAll('.studio-cell-inspector [data-here-role], .studio-cell-inspector [data-look-status]')].some(e=>e.checkVisibility() && (e.disabled || /^Loading/.test(e.textContent)))");
        const control=panel.locator('[data-look-key="box.pad.top"],[data-insp-control="part-card/style/top-padding"]');
        const field=control.locator('input[type=number]:visible').first();
        if (!await field.isVisible()) {
          const spacing=panel.locator('details[data-part-fold="Spacing"]:not([open]) > summary:visible,'+
            '[data-look-tab]:has([data-look-key="box.pad.top"]) [data-look-tab-toggle]:visible').first();
          await spacing.click();
        }
        await field.fill(String(value));
        await field.press("Tab");
      } else await enterName(page,"Saved "+kind);
      await page.evaluate(stable);
      const name=screen+(card ? "-"+value : "");
      const response=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===sectionPath(id));
      const [answer]=await Promise.all([response,page.locator(saveButton).click()]);
      await page.locator("[data-section-feedback] [data-insp-save-status]").filter({hasText:/^Saved\.$/}).waitFor();
      issues.push(...await savedFeedback(page,name,"picked"));
      // T337 keeps the editor open. Exercise the cold reopen and delayed image as before.
      await page.reload();
      await waitForUsage(page);
      await image.evaluate((img:any)=>img.decode());
      reopening=false;
      await page.evaluate(stable);
      const part=stored(stage,id).components.find((p:Obj)=>p.question_id==="picked");
      const padding=part?.look?.info_card?.["box.pad.top"];
      check(answer.status()===200 && answer.headers().etag && part?.type===target.type &&
        (card ? value===3 ? padding===3 : padding===16 || padding==null : savedName(stage,id)==="Saved "+kind),
        "Stored selected part after Save",{kind,value,part,status:answer.status()});
      if (card) {
        const top=()=>drawing.evaluate((el:any)=>el.ownerDocument.defaultView.getComputedStyle(
          el.matches(".lg-card-panel") ? el : el.querySelector(".lg-card-panel") ?? el).paddingTop);
        // The canvas draws the stored look a moment after the reload.
        let pixels=await top(); for (let i=0;i<20 && pixels!==value+"px";i++) { await page.waitForTimeout(150); pixels=await top(); }
        check(pixels===value+"px","Card top padding after reload",{value,pixels,part});
      }
      issues.push(...await savedPart(page,"picked",name,true,kind==="Group"),...await statePicture(page,name));
    }
    check(!issues.length,"Reopened "+kind,issues);
  } finally { await page.context().close(); }
}

async function retryTimerRemoval(lake:Lake) {
  const {stage}=lake, id=await sampleSection(stage,"Timed walk"), path=sectionPath(id);
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-timer-removal", save=page.locator(saveButton);
  const timer=()=>creationColumns(stage,id).continue_timing_json;
  const requests:{body:Obj;guard?:string}[]=[], issues:unknown[]=[];
  const sequence:string[]=[];
  const verifyRecovery=watchPatch(page,path);
  let committed=0, revision:string|null=null;
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    check(timer()===null,"Starts without a timer",timer());
    await changeCreationField(page,"continue_timing",false);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()==="GET" && requests.length>0 && requests.length<3) sequence.push("read");
      if (req.method()!=="PATCH") return route.fallback();
      sequence.push("write");
      requests.push({body:req.postDataJSON(),guard:req.headers()["if-match"]});
      if (requests.length===1) {
        // Lose only the answer. The next press must confirm the timer before clearing it.
        const reply=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
        committed=reply.status;
        revision=reply.headers.get("etag");
        await reply.arrayBuffer();
        return route.abort("failed");
      }
      if (requests.length===2) return route.fulfill({status:422,json:{error:serverWords}});
      return route.fallback();
    });
    const refused=async(message:string,phase:string)=>{
      await save.click();
      await page.getByText(message,{exact:true}).filter({visible:true}).first().waitFor();
      issues.push(...await refusalWords(page,message,phase),...await feedbackLine(page,message,phase),
        ...await statePicture(page,phase));
      check(await save.isEnabled() && !await page.getByText("Saved.",{exact:true}).first().isVisible(),
        "Timer edit remains available for retry",{phase,requests,issues});
    };
    await refused("Save not confirmed. Try again.",screen+"-lost");
    check(committed===200 && revision && requests[0]?.body.continue_timing?.mode==="timer" &&
      isDeepStrictEqual(timer(),requests[0].body.continue_timing),"Lost reply after storing timer",{committed,requests,timer:timer()});
    await changeCreationField(page,"continue_timing",true);
    await refused("Not saved. Try again.",screen+"-refused");
    const reset={continue_timing:null};
    check(verifyRecovery("stored",{body:reset,status:422})===revision && sequence.join()==="write,read,write" &&
      requests[1]?.guard===revision && isDeepStrictEqual(timer(),requests[0].body.continue_timing),
      "Refused reset must leave the recovered timer stored",
      {sequence,requests,timer:timer(),issues});

    await Promise.all([page.waitForEvent("load"),save.click()]);
    await waitForUsage(page);
    issues.push(...await savedFeedback(page,screen),...await statePicture(page,screen));
    const writes=page.sent.filter(r=>r.path===path && r.method==="PATCH");
    verifyRecovery("stored",{body:reset,status:422},{body:reset,status:200});
    check(sequence.join()==="write,read,write,write" && requests[2]?.body.continue_timing===null &&
      requests[2].guard===revision && writes.length===1 && writes[0]?.status===200 && timer()===null && !issues.length,
      "Saved. requires a second explicit timer reset and no timer in storage",
      {timer:timer(),issues,sequence,revision,requests,writes});
  } finally { await page.context().close(); }
}

async function saveFault(lake:Lake,fault:typeof saveFaults[number]) {
  const reversed=fault==="lost-reverted";
  const lost=fault.startsWith("lost");
  const {stage}=lake;
  const original=reversed ? "Lake path" : "Shore "+fault, changed=reversed ? "Meadow path" : "Path "+fault;
  const id=reversed ? await stage.section(original,[
    {type:"QuestionHeadline",question_id:"heading",bind:"section_headline"},text("note","Lake shore"),go_on()
  ],{activity:"Sample",vertical:"Sample"}) : await sampleSection(stage,original);
  const path=sectionPath(id), guards:(string|undefined)[]=[];
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-save-"+fault;
  const bodyRefusal=fault==="422-html" || fault==="422-broken-body";
  const expected=bodyRefusal || fault==="422" || fault==="409" ? "Not saved. Try again." : "Save not confirmed. Try again.";
  const issues:unknown[]=[], attempts:string[]=[], committed:number[]=[];
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  let handled!:()=>void;
  const storedReply=new Promise<void>(resolve=>{handled=resolve;});
  const uncertain=expected==="Save not confirmed. Try again.";
  const verifyRecovery=watchPatch(page,path), refusedRepeat=fault==="repeat-422";
  const interrupted=fault==="lost-repeat" || fault==="repeat-500" || refusedRepeat;
  const recovery:RecoveryStep[]=[];
  try {
    if (fault==="422-broken-body") await page.addInitScript(breakRefusalBody);
    await page.goto(editSection(id));
    await waitForUsage(page);
    if (fault==="missing-content") {
      await page.locator('[data-outline-qid="note"] > [data-outline-row]').click();
      await pressTile(page,"Spacer","Layout");
    }
    await enterName(page,changed);
    // Record real writes, including a committed request with a lost reply.
    // Confirming a stored write must not update the row twice.
    stage.db.exec(`CREATE TEMP TABLE IF NOT EXISTS lake_names (section_id TEXT, name TEXT);
      CREATE TEMP TRIGGER IF NOT EXISTS lake_updates AFTER UPDATE OF section_name ON leadgen_sections
      BEGIN INSERT INTO lake_names VALUES (NEW.public_id,NEW.section_name); END;`);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (bodyRefusal && req.method()==="GET" && attempts.length===1)
        issues.push("A refused PATCH must not trigger an uncertain-save read");
      if (req.method()!=="PATCH") return route.fallback();
      attempts.push(req.postData() ?? "");
      guards.push(req.headers()["if-match"]);
      if (interrupted && attempts.length===2) {
        if (fault==="lost-repeat") return route.abort("failed");
        return route.fulfill({status:refusedRepeat ? 422 : 500,json:{error:serverWords}});
      }
      if (attempts.length>1) return route.fallback();
      if (lost) {
        // The real handler finishes and commits before the transport fails.
        const reply=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
        committed.push(reply.status);
        handled();
        await hold;
        return route.abort("failed").catch(()=>{});
      }
      if (fault==="id-only") return route.fulfill({status:200,json:{public_id:id}});
      if (fault.startsWith("missing-") || fault==="wrong-id" || fault==="unreadable-content") {
        // Vary one part of a plausible acknowledgement without committing.
        // A truncated success must leave the next PATCH possible.
        const record=await stage.send("GET","/sections/"+id);
        record.section_name=changed;
        if (fault==="missing-id") delete record.public_id;
        if (fault==="wrong-id") record.public_id=lake.id;
        if (fault==="missing-content") delete record.content_json;
        if (fault==="unreadable-content") record.content_json="{broken";
        const headers:Record<string,string>={};
        if (fault!=="missing-revision") {
          const other=await stage.ask(sectionPath(lake.id),{method:"GET"});
          headers.ETag=other.headers.get("etag")!;
        } else {
          delete record.look_view_revision;
          delete record.revision;
        }
        return route.fulfill({status:200,json:record,headers});
      }
      if (fault==="no-answer" || interrupted) return route.abort("failed");
      if (bodyRefusal) return route.fulfill(refusals[fault]);
      if (fault==="non-json") return route.fulfill({status:200,contentType:"text/plain",body:serverWords});
      return route.fulfill({status:Number(fault),json:{error:serverWords}});
    });
    const patch=(req:{method():string;url():string})=>req.method()==="PATCH" && new URL(req.url()).pathname===path;
    const first=page.waitForRequest(patch,{timeout:4500}).catch(()=>null);
    await page.locator(saveButton).click();
    check(await first,"Save never sent",{fault,attempts,body:await page.locator("body").innerText()});
    if (lost) {
      try {
        await Promise.race([storedReply,exactWait(page, 5000)]);
        check(committed[0] && committed[0]<300 && savedName(stage,id)===changed,
          "Save did not reach storage",{committed,attempts,stored:savedName(stage,id)});
      } finally { release(); }
    }
    issues.push(...await refusalWords(page,expected,screen),...await feedbackLine(page,expected,screen));
    issues.push(...await statePicture(page,screen));
    if (fault==="422-broken-body") await verifyBrokenBody(page,"PATCH");
    const draft=await page.locator(nameField).inputValue();
    if (fault==="missing-content") {
      const kinds=await layerKinds(page);
      if (!JSON.parse(attempts[0]!).content_json || !Object.values(kinds).includes("Spacer"))
        issues.push({rule:"Save missing content must keep unsaved Spacer",kinds,attempts:[...attempts]});
    }
    const retry=page.locator(saveButton);
    const enabled=await retry.isEnabled();
    const storedBeforeRetry=savedName(stage,id);
    const dirty=await page.locator('[data-studio-dirty-indicator][data-dirty=true]').count();
    const feedback=await page.locator("[data-insp-save-status],#lg-section-error").filter({visible:true}).allInnerTexts();
    if (attempts.length!==1 || draft!==changed || !enabled || !dirty || storedBeforeRetry!==(lost ? changed : original) ||
        /nothing unsaved|no unsaved changes|changed in another window/i.test(feedback.join(" ")))
      issues.push({rule:"Save keeps draft for retry",draft,enabled,storedBeforeRetry,dirty,feedback,attempts:[...attempts]});
    const title="A different view";
    const competing=fault==="lost-changed" || fault==="lost-other-window";
    if (enabled && reversed) {
      // Revert the committed rename and change a different column. Diffing
      // against the original baseline would silently lose the reversal.
      await enterName(page,original);
      await page.locator('[data-outline-qid="heading"] > [data-outline-row]').click();
      const headline=page.locator('[data-insp-control="part-headline/content/headline"] textarea:visible').first();
      await headline.fill(title);
      await headline.press("Tab");
    }
    if (enabled && competing) {
      if (fault==="lost-changed") await stage.send("PATCH","/sections/"+id,{section_name:"Evening lake"});
      else {
        const other=(await privateEditor(lake,id)).page;
        try {
          await other.goto(editSection(id));
          await waitForUsage(other);
          await enterName(other,"Evening lake");
          await Promise.all([other.waitForEvent("load"),other.locator(saveButton).click()]);
          issues.push(...await savedFeedback(other,screen+"-other"));
          check(savedName(stage,id)==="Evening lake","Competing window save",other.sent.filter(w=>w.path===path));
        } finally { await other.context().close(); }
      }
    }
    const wanted=reversed ? original : interrupted ? "Second path" : changed;
    if (enabled && interrupted) {
      await enterName(page,wanted);
      const status=fault==="lost-repeat" ? undefined : refusedRepeat ? 422 : 500;
      const failure=status===undefined ? page.waitForEvent("requestfailed",{predicate:patch}) :
        page.waitForResponse(r=>patch(r.request()) && r.status()===status);
      await retry.click();
      await failure;
      const state=screen+"-failed-replay", message=refusedRepeat ? "Not saved. Try again." : expected;
      await page.getByText(message,{exact:true}).first().waitFor();
      await page.evaluate(stable);
      // A committed rename needs only the newer name. An offline rename
      // must first be sent again, still guarded by the opening revision.
      if (lost) recovery.push("stored",{body:{section_name:wanted},status});
      else recovery.push("unchanged",{retry:status});
      verifyRecovery(...recovery);
      issues.push(...await refusalWords(page,message,state),...await feedbackLine(page,message,state),...await statePicture(page,state));
      const held=await page.locator(nameField).inputValue();
      if (attempts.length!==2 || held!==wanted || !await retry.isEnabled() ||
          !await page.locator('[data-studio-dirty-indicator][data-dirty=true]').count() ||
          savedName(stage,id)!==(lost ? changed : original))
        issues.push({rule:"Failed replay keeps the draft",attempts:[...attempts],held});
    }
    if (enabled && competing) {
      await retry.click();
      issues.push(...await refusalWords(page,conflictLine,screen+"-retry"),...await feedbackLine(page,conflictLine,screen+"-retry"));
      issues.push(...await statePicture(page,screen+"-retry"));
      const current=await page.locator(nameField).inputValue();
      // T366.1 After 3: the read itself establishes the name conflict.
      verifyRecovery("changed");
      if (attempts.length!==1 || current!==changed || savedName(stage,id)!=="Evening lake" ||
          !await retry.isEnabled() || await page.getByText("Saved.",{exact:true}).first().isVisible())
        issues.push({rule:"Conflict stops after the read",attempts,current,stored:savedName(stage,id)});
    } else if (enabled && await retry.isEnabled()) {
      const loaded=page.waitForEvent("load",{timeout:5500}).then(()=>true,()=>false);
      await retry.click();
      const reloaded=await loaded;
      if (reloaded) await waitForUsage(page);
      // The guarded resend uses ?look_view=1. The following edit does not.
      const writes=page.sent.filter(s=>s.path.split("?")[0]===path && s.method==="PATCH");
      const successful=writes.filter(w=>w.status>=200 && w.status<300);
      const saved=page.getByText("Saved.",{exact:true}).filter({visible:true}).first();
      await saved.waitFor({timeout:1300}).catch(()=>{});
      const savedWord=await saved.isVisible(), name=await page.locator(nameField).inputValue();
      const updates=stage.db.prepare("SELECT name FROM lake_names WHERE section_id=? ORDER BY rowid").all(id) as Obj[];
      if (fault==="missing-content") {
        const parts:Obj[]=stored(stage,id).components;
        if (parts.filter(p=>p.type==="Spacer").length!==1)
          issues.push({rule:"Retry missing content stores one Spacer",parts});
      }
      const correction=!refusedRepeat && wanted!==changed;
      const body=reversed ? {section_name:wanted,headline_text:title} : {section_name:wanted};
      if (!uncertain || refusedRepeat) {
        // A definite refusal clears the pending request. No recovery GET.
        recovery.push({body,status:200});
      } else if (fault==="lost-repeat") {
        // The second press lost the correction before it reached storage.
        recovery.push("unchanged",{retry:200});
      } else {
        if (lost) recovery.push("stored");
        else recovery.push("unchanged",{retry:200});
        if (correction) recovery.push({body,status:200});
      }
      verifyRecovery(...recovery);
      // Intercepted commits reach SQLite directly, outside page.sent.
      const finalBody=successful.at(-1)?.body ?? attempts[0]!;
      const sent=JSON.parse(finalBody);
      const expectedNames=correction ? [changed,wanted] : [wanted];
      const names=updates.map(row=>row.name);
      if ((bodyRefusal || refusedRepeat) && (!guards[0] || guards.at(-1)!==guards[0]))
        issues.push({rule:"Ordinary retry keeps the original revision",guards});
      if (!isDeepStrictEqual(names,expectedNames) || savedName(stage,id)!==wanted || name!==wanted || !savedWord ||
          (lost && /changed in another window/i.test(await page.locator("body").innerText())) ||
          writes.length!==expectedNames.length-committed.length || successful.length!==writes.length ||
          attempts.length!==writes.length+(interrupted ? 2 : 1) || sent?.section_name!==wanted ||
          (correction && !isDeepStrictEqual(sent,body)) ||
          (reversed && (sent?.headline_text!==title || !guards[0] || guards[0]===guards.at(-1))))
        issues.push({rule:"Save confirms before correcting",attempts,guards,committed,writes,updates,stored:savedName(stage,id),name,
          savedWord,reloaded,body:await page.locator("body").innerText()});
      if (savedWord) issues.push(...await savedFeedback(page,screen+"-retry"));
      issues.push(...await statePicture(page,screen+"-retry"));
      if (savedWord) {
        if (reversed) {
          const record=await stage.send("GET","/sections/"+id);
          await page.reload();
          await waitForUsage(page);
          const shown=await page.locator(nameField).inputValue();
          await page.locator('[data-outline-qid="heading"] > [data-outline-row]').click();
          const heading=await page.locator('[data-insp-control="part-headline/content/headline"] textarea:visible').first().inputValue();
          if (record.section_name!==original || record.headline_text!==title || shown!==original || heading!==title)
            issues.push({rule:"Reversal and new title survive reload",stored:[record.section_name,record.headline_text],shown,heading});
        }
        await enterName(page,wanted+" again");
        if (await saved.isVisible()) issues.push("Words Saved. remains after another edit");
      }
    } else if (enabled) issues.push("Save disabled after the failed replay");
    check(!issues.length,"Save "+fault,issues);
  } finally { release(); await page.context().close(); }
}

async function otherFault(lake:Lake,fault:"archive"|"first usage"|"list usage") {
  const {page,id}=await privateEditor(lake,lake.id);
  const archive=fault==="archive", first=fault==="first usage";
  const screen="section-layers-"+fault.replace(" ","-");
  const pattern="**"+sectionPath(id)+(archive ? "" : "/usage*");
  const {list,chip,pressUsage}=usageControls(page);
  const issues:unknown[]=[];
  let calls=0;
  const intercept=()=>page.route(pattern,route=>{
    if (route.request().method()!==(archive ? "PATCH" : "GET") || ++calls>1) return route.fallback();
    return route.fulfill({status:archive ? 422 : 500,json:{error:serverWords}});
  });
  try {
    if (first) await intercept();
    const failure=()=>page.waitForResponse(r=>r.status()>=400 && new URL(r.url()).pathname===sectionPath(id)+(archive ? "" : "/usage"),
      {timeout:6000}).catch(()=>null);
    let failed=first ? failure() : null;
    await page.goto(editSection(id));
    if (!first) {
      await waitForUsage(page);
      await intercept();
      if (archive) {
        const prompt=await archivePrompt(page,false,screen,issues);
        // T118 sends the PATCH only after the confirmation window's Archive.
        failed=failure();
        await prompt.getByRole("button",{name:"Archive",exact:true}).click();
      } else {
        failed=failure();
        await pressUsage();
      }
    }
    const response=await failed;
    check(response && calls,"Missing "+fault+" request",{calls,body:await page.locator("body").innerText()});
    await response.finished();
    await page.evaluate(stable);
    const retry=page.locator(menuAction).filter({hasText:/^\s*Retry\s*$/,visible:true}).first();
    const expected=archive ? "Not archived. Try again." : "Usage not loaded. Try again.";
    if (first || archive) {
      issues.push(...await refusalWords(page,expected,screen),...await feedbackLine(page,expected,screen));
      issues.push(...await statePicture(page,screen+"-line"));
    }
    if (first && !await retry.isVisible()) {
      if (!await chip.isVisible()) await page.locator(selectors.more).click();
      if (!await retry.isVisible() && await chip.isVisible() && !await list.isVisible()) await chip.click();
    }
    if (!first && !archive) issues.push(...await refusalWords(page,expected,screen));
    await picture(page,screen);
    if (archive) {
      issues.push(...await menuJudge(page,{root:selectors.bar,content:nameField}));
      const status=await page.locator("[data-studio-status]").innerText();
      if (!/^active$/i.test(status)) issues.push({rule:"Archive refused",status});
    } else {
      if (await list.isVisible()) {
        issues.push(...await usageReview(page));
        const row=list.locator(menuAction).filter({hasText:/^\s*Retry\s*$/,visible:true});
        issues.push(...await menuSpacing(page,row,screen+" Retry"));
      } else if (!first || !await retry.isVisible()) {
        issues.push({rule:"Controls missing Retry",content:await page.locator("body").innerText()});
      }
      if (await retry.isVisible()) {
        const ok=page.waitForResponse(r=>r.ok() && new URL(r.url()).pathname===sectionPath(id)+"/usage",
          {timeout:4000}).catch(()=>null);
        await retry.click();
        const retried=await ok;
        if (retried) await retried.finished();
        await waitForUsage(page).catch(()=>{});
        const count=await page.locator("[data-studio-usage]").allTextContents();
        if (!count.some(text=>/^In 1 funnel$/.test(text.trim()))) issues.push({rule:"Words retry usage count",count});
        if (!await list.isVisible() && retried) await pressUsage();
        await list.getByText(/Lake walk/).first().waitFor({timeout:3500}).catch(()=>{});
        const text=await list.allInnerTexts();
        if (!retried || !await list.isVisible() || !text.join().includes("Lake walk") ||
            /Usage not loaded|ServerPrivate/.test(await page.locator("body").innerText()))
          issues.push({rule:"Usage retry",text,calls,body:await page.locator("body").innerText()});
        await picture(page,screen+"-retry");
        if (await list.isVisible()) {
          const link=list.locator(menuAction).filter({hasText:/^\s*Usage & locks\s*›\s*$/,visible:true});
          issues.push(...await menuSpacing(page,link,screen+" Usage & locks ›"));
        }
      }
    }
    check(!issues.length,"Words "+fault,issues);
  } finally { await page.context().close(); }
}

// Exercise actual stale revisions separately from an unrecognised 409.
// Both windows edit the name only. Hold a real reply to test another edit
// made while the first write is in flight.
async function saveState(lake:Lake,state:"local"|"conflict"|"typing") {
  const {stage}=lake, id=await sampleSection(stage,"Shore "+state);
  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id), screen="section-layers-save-"+state;
  const issues:unknown[]=[];
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const name="Morning "+state;
    await enterName(page,state==="local" ? "" : name);
    const save=page.locator(saveButton);
    if (state==="local") {
      const field=page.locator(nameField);
      const mark=()=>field.evaluate((e:any)=>{
        const s=e.ownerDocument.defaultView.getComputedStyle(e);
        return {focused:e===e.ownerDocument.activeElement,visible:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}),
          invalid:e.getAttribute("aria-invalid")==="true",
          border:s.borderColor,outline:s.outlineColor,shadow:s.boxShadow,background:s.backgroundColor};
      });
      const original=await mark();
      if (await save.isEnabled()) await save.click();
      const expected="Section name missing. Enter a name.";
      await page.getByText(expected,{exact:true}).first().waitFor({timeout:2000}).catch(()=>{});
      const read=async()=>{
        const now=await mark();
        const red=(s:string)=>/rgb\(192, 57, 43\)/.test(s);
        const marked=now.invalid || red(now.border) || red(now.outline) || red(now.shadow) ||
          now.border!==original.border && now.background!==original.background;
        return now.visible && now.focused && marked && !page.sent.some(s=>s.path===path && s.method==="PATCH")
          ? [] : ["Controls empty name must be marked and focused without PATCH "+JSON.stringify({original,now,writes:page.sent.filter(s=>s.path===path)})];
      };
      issues.push(...await plant(page,field,"Controls",screen+" hide focused name",{css:"opacity:0"},read));
      issues.push(...await refusalWords(page,expected,screen),...await feedbackLine(page,expected,screen));
    } else if (state==="conflict") {
      const other=(await privateEditor(lake,id)).page;
      try {
        await other.goto(editSection(id));
        await waitForUsage(other);
        await enterName(other,"Evening walk");
        await Promise.all([other.waitForEvent("load"),other.locator(saveButton).click()]);
        issues.push(...await savedFeedback(other,screen+"-other"));
        check(savedName(stage,id)==="Evening walk","Second window save",other.sent.filter(s=>s.path===path));
      } finally { await other.context().close(); }
      const failed=page.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==="PATCH");
      await save.click();
      const res=await failed;
      await res.finished();
      issues.push(...await refusalWords(page,conflictLine,screen),...await feedbackLine(page,conflictLine,screen));
      if (![409,412].includes(res.status()) || savedName(stage,id)!=="Evening walk" || await page.locator(nameField).inputValue()!==name)
        issues.push({rule:"Conflict keeps both edits",status:res.status(),stored:savedName(stage,id),draft:await page.locator(nameField).inputValue()});
    } else {
      let received!:()=>void;
      const handled=new Promise<void>(resolve=>{received=resolve;});
      stage.hook.beforeReply=async write=>{
        if (write.method==="PATCH" && write.path===path) { received(); await pending; }
      };
      const sent=page.waitForRequest(r=>r.method()==="PATCH" && new URL(r.url()).pathname===path);
      await save.click();
      await sent;
      await Promise.race([handled,exactWait(page, 5000)]);
      check(savedName(stage,id)===name,"Save pending reply",page.sent.filter(s=>s.path===path));
      const newer="Afternoon walk";
      const field=page.locator(nameField);
      const editable=await field.isEditable();
      if (editable) await enterName(page,newer);
      issues.push(...await statePicture(page,screen+"-waiting"));
      const loaded=page.waitForEvent("load",{timeout:3500}).then(()=>true,()=>false);
      release();
      if (await loaded) {
        await waitForUsage(page);
        issues.push(...await savedFeedback(page,screen));
      }
      const read=async()=>{
        const draft=await field.inputValue(), stored=savedName(stage,id), enabled=await save.isEnabled();
        const visible=await save.isVisible();
        // A read-only field cannot accept an in-flight edit. It must reopen
        // with the stored value and be editable again after the reply.
        const current=editable
          ? draft===newer && enabled && !/nothing unsaved|no unsaved changes/i.test(await page.locator("body").innerText())
          : draft===name && await field.isEditable();
        return stored===name && visible && current
          ? [] : ["Save lost newer edit "+JSON.stringify({draft,stored,enabled,visible,editable})];
      };
      issues.push(...await plant(page,save,"Controls",screen+" hidden Save",{css:"display:none"},read));
    }
    issues.push(...await statePicture(page,screen));
    check(!issues.length,"Save "+state,issues);
  } finally {
    release();
    delete stage.hook.beforeReply;
    await page.context().close();
  }
}

// Seed the retired preference before a real load. Selection must determine
// both the displayed placement and the new Text's position in Layers.
async function storedPlacement(lake:Lake,stale:"end"|"before"|"inside") {
  const current=await privateEditor(lake,lake.id);
  const {page,width}=current;
  const issues:unknown[]=[];
  try {
    await page.goto(editSection(lake.id));
    await waitForUsage(page);
    for (const selected of ["Card","Section"]) {
      const screen="add-parts-stored-"+stale+"-"+selected.toLowerCase();
      await page.evaluate(value=>(globalThis as any).localStorage.setItem("lg-studio-new-part-lands",value),stale);
      await page.reload();
      await waitForUsage(page);
      if (selected==="Card") await pickCard(current);
      else await section(current);
      const tile=await findTile(page,"Text");
      await frameScreen(current,"add-parts");
      await tile.hover();
      await page.evaluate(stable);
      await picture(page,screen);
      const list=page.locator(selectors.list);
      const hint=list.getByText(/^Adds\b/i).filter({visible:true});
      const expected=selected==="Card" ? "Adds after Card" : "Adds at the end";
      const read=async()=>{
        const words=await hint.allInnerTexts();
        return words.length===1 && words[0]!.trim()===expected && !await list.locator("[data-part-where]").filter({visible:true}).count()
          ? [] : ["Words placement "+JSON.stringify({stale,expected,words,content:await list.innerText()})];
      };
      issues.push(...await plant(page,hint.first(),"Words",screen+" wrong hint",{text:"Adds before Card"},read));
      issues.push(...await judge(page,{root:selectors.list}));
      await tile.click();
      const text=page.frameLocator(selectors.frame).getByText("New text",{exact:true});
      await text.waitFor({timeout:4000}).catch(()=>{});
      const layers=page.locator('[data-rail-tab="layers"]');
      if (await layers.getAttribute("aria-selected")!=="true") await layers.click();
      await page.evaluate(stable);
      const anchor=selected==="Card" ? "card" : "next";
      const following=await page.locator('[data-outline-qid="'+anchor+'"]').evaluate((e:any)=>{
        const item=e.closest("li");
        return [...item.parentElement.children].slice([...item.parentElement.children].indexOf(item)+1).map(el=>{
          const row=el.querySelector("[data-outline-qid]");
          return {id:row?.dataset.outlineQid,kind:row?.querySelector("[data-outline-row] b")?.innerText,
            words:row?.querySelector("[data-outline-words]")?.innerText};
        });
      });
      if (following[0]?.kind!=="Text" || following[0]?.words!=="New text" ||
          (selected==="Card" ? following[1]?.id!=="columns" : following.length!==1))
        issues.push({rule:"Layout inserted at stored place",stale,selected,following,layers:await outline(page)});
      const checkPosition=async()=>{
        const result=await text.evaluate((e:any,selected)=>{
          const d=e.ownerDocument, box=(id:string)=>d.querySelector('[data-question-id="'+id+'"]').getBoundingClientRect();
          const start=box(selected==="Card" ? "card" : "next").bottom;
          const end=selected==="Card" ? box("picture").top : null;
          return {start,end,rect:e.getBoundingClientRect().toJSON()};
        },selected);
        check(result.rect.top>=result.start-.5 && (result.end===null || result.rect.bottom<=result.end+.5),
          "Canvas insertion "+selected,{stale,result});
      };
      if (await text.isVisible())
        await shiftLine(page,text,-500,"canvas-phone "+width+" "+screen+" Text before selection",checkPosition)
          .catch(e=>issues.push(String(e)));
      else issues.push({rule:"Canvas missing new Text",stale,selected});
      await picture(page,screen+"-inserted");
    }
    check(!issues.length,"Stored placement "+stale,issues);
  } finally { await page.context().close(); }
}

async function fieldlessChecks(lake:Lake) {
  const {stage}=lake, id=await sampleSection(stage,"Lake checks"), path=sectionPath(id)+"/check-save";
  const {page}=await privateEditor(lake,id);
  const chip=page.locator("[data-studio-validation-chip]");
  const screen="section-layers-background-check", issues:unknown[]=[];
  try {
    // The publish check shares this chip. Give it no findings of its own.
    await page.route("**/dyn/check/section/"+id+"?*",route=>route.fulfill({json:{findings:[]}}));
    await page.goto(editSection(id));
    await waitForUsage(page);
    await chip.filter({hasText:"Checks ✓"}).waitFor();
    const read=()=>page.evaluate(()=>{
      const doc=(globalThis as any).document, faults:string[]=[];
      const frame=doc.querySelector("#lg-studio-canvas-frame");
      for (const d of [doc,frame?.contentDocument].filter(Boolean)) {
        const words=[d.body.innerText,...[...d.querySelectorAll("[title],[aria-label]")].map(e=>e.title+" "+e.getAttribute("aria-label"))];
        if (words.some(text=>text.includes("ServerPrivate"))) faults.push("Server words exposed by background check");
      }
      const general=doc.querySelector("[data-outline-general]");
      if (doc.querySelector(".studio-cell-library")?.innerText.includes("Not Found") ||
          general?.innerText.trim() || general?.getClientRects().length ||
          doc.querySelector("[data-outline-issue],[data-outline-error]:not([hidden])"))
        faults.push("Fieldless response marked Layers");
      return faults;
    });
    const menu=page.locator("[data-studio-check-panel]");
    const generic="Checks not loaded. Press Check again.", reason="Not Found";
    for (const [status,label,error] of [
      [422,"422",serverWords],[500,"500",serverWords],[422,"empty",""],
      [422,"long-word","ServerPrivate".padEnd(65,"x")],
      [422,"long-line","ServerPrivate one two three four five six seven eight nine ten eleven twelve"],
      [422,"short",reason],[200,"200",""]
    ] as const) {
      if (status!==200) await page.route("**"+path,route=>route.fulfill({status,json:{error}}),{times:1});
      const response=page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===path);
      await enterName(page,"Lake checks "+label);
      const reply=await response;
      check(reply.status()===status && (status!==200 || (await reply.json()).ok===true),
        "Background check response",{status,actual:reply.status()});
      const short=error===reason, title=status===200 ? "No issues" : short ? "1 issue" : generic;
      await reply.finished();
      await chip.and(page.locator(':not([title="Checking…"])')).waitFor();

      await page.evaluate(stable);
      const result=await chip.evaluate((el:any)=>({text:el.innerText.trim(),title:el.title,count:el.dataset.issueCount}));
      if (result.title!==title || result.count!==(short ? "1" : "0") ||
          result.text!==(status===200 ? "Checks ✓" : short ? "Checks (1)" : "Checks"))
        issues.push({rule:"Background check state",label,result,title});
      issues.push(...await read());
      await chip.click();
      await menu.waitFor();
      const findings=await menu.locator("[data-check-rows] [data-check-said]:visible").allInnerTexts();
      const state=await menu.locator("[data-check-status]").innerText();
      if (short ? findings.length!==1 || findings[0]!==reason : findings.includes(reason) ||
          (status!==200 && state.trim()!==generic))
        issues.push({rule:"Checks shows one short reason or the failed check",label,findings,state});
      issues.push(...await read());
      await picture(page,screen+"-"+label);
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
    }
    const words=page.locator('[data-outline-qid="note"] [data-outline-words]').first();
    issues.push(...await plant(page,words,"Words",screen+" server error in Layers",{text:serverWords},read));
    check(!issues.length,"Fieldless checks and recovery",issues);
  } finally { await page.context().close(); }
}

async function namedProblems(lake:Lake,fault:"fields"|"problems"|"warning"|"finding") {
  const {stage}=lake, original="Lake "+fault, changed="Meadow "+fault;
  const id=await sampleSection(stage,original), path=sectionPath(id);
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-save-"+fault;
  const hint="Review the caption", elsewhere="Choose a destination";
  const field="content.components[0].props.text";
  const problem={path:field,scope:"component",severity:fault==="warning" ? "warning" : "error",
    message:"ServerPrivateProblem".padEnd(200,"p")};
  const issues:unknown[]=[];
  try {
    // Only this section's blocker from the refused save counts on the chip.
    if (fault==="finding") await page.route("**/dyn/check/section/"+id+"?*",route=>route.fulfill({json:{findings:[
      {section:id,level:"warning",rule:"caption",key:"lake-hint",message:hint},
      {section:lake.id,quote:"another",quote_name:"Other funnel",level:"block",rule:"destination",key:"lake-other",message:elsewhere}
    ]}}));
    await page.goto(editSection(id));
    await waitForUsage(page);
    await enterName(page,changed);
    // A success can reload. Retain any visible leak from the old document,
    // and stop recording before planting the deliberate leak below.
    await page.evaluate(()=>{
      const win=globalThis as any;
      const watch=new win.MutationObserver(()=>{
        const text=win.document.body.innerText;
        if (text.includes("ServerPrivate")) win.sessionStorage.setItem("lakeProblemLeak",text);
      });
      watch.observe(win.document.body,{subtree:true,childList:true,characterData:true});
      win.lakeWatch=watch;
    });
    await page.route("**"+path,async route=>{
      const request=route.request();
      if (request.method()!=="PATCH") return route.fallback();
      if (fault==="warning") {
        // Preserve the real record and revision. Only the warning is added.
        const reply=await stage.ask(path,{method:"PATCH",headers:request.headers(),body:request.postData()});
        const body=await reply.json() as Obj;
        return route.fulfill({status:reply.status,headers:{"ETag":reply.headers.get("etag") ?? ""},
          json:{...body,problems:[problem]}});
      }
      const detail=fault==="finding" ? {fields:{[field]:"This label is too long"}} : fault==="fields" ? {fields:{[field]:"ServerPrivateField".padEnd(200,"f")}} : {problems:[problem]};
      return route.fulfill({status:422,json:{error:serverWords,...detail}});
    });
    const reply=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===path);
    const loaded=fault==="warning" ? page.waitForEvent("load",{timeout:4500}).then(()=>true,()=>false) : null;
    await page.locator(saveButton).click();
    const result=await reply;
    await result.finished();
    if (loaded && await loaded) await waitForUsage(page);
    await page.evaluate(stable);
    const leaked=await page.evaluate(()=>{
      const win=globalThis as any;
      win.lakeWatch?.disconnect();
      return win.sessionStorage.getItem("lakeProblemLeak");
    });
    if (leaked) issues.push({rule:"Words server response before reload",leaked});
    const success=fault==="warning";
    const expected=success ? "Saved." : "Not saved. Check the marked part.";
    if (success) issues.push(...await savedFeedback(page,screen));
    else issues.push(...await refusalWords(page,expected,screen),...await feedbackLine(page,expected,screen));
    const layers=page.locator('[data-outline-qid="note"]');
    const leak=async()=>{
      const text=await page.evaluate(()=>{
        const doc=(globalThis as any).document, frame=doc.querySelector("#lg-studio-canvas-frame");
        return [doc,frame?.contentDocument].filter(Boolean).flatMap(d=>[d.body.innerText,
          ...[...d.querySelectorAll("[title],[aria-label]")].filter(e=>e.checkVisibility()).map(e=>[e.title,e.getAttribute("aria-label")].join(" "))])
          .filter(t=>/ServerPrivate/.test(t));
      });
      return text.length ? ["Words server message exposed "+JSON.stringify(text)] : [];
    };
    issues.push(...await plant(page,layers.locator("[data-outline-words]").first(),"Words",screen+" raw problem in Layers",
      {text:problem.message},leak));
    if (!success) {
      const mark=layers.locator("[data-outline-issue],[aria-invalid=true],[data-outline-error]").filter({visible:true});
      const marked=async()=>await mark.count() ? [] : ["Controls missing mark on Text "+await layers.evaluate((e:any)=>e.outerHTML)];
      issues.push(...await plant(page,mark.first(),"Controls",screen+" missing field mark",{css:"display:none"},marked));
    }
    const stored=savedName(stage,id), draft=await page.locator(nameField).inputValue();
    if (result.status()!==(success ? 200 : 422) || stored!==(success ? changed : original) || draft!==changed ||
        !success && !await page.locator(saveButton).isEnabled())
      issues.push({rule:"Save named problem",stored,draft,status:result.status()});
    issues.push(...await statePicture(page,screen));
    if (fault==="finding") {
      const chip=page.locator("[data-studio-validation-chip]");
      await chip.click();
      const rows=page.locator("[data-check-rows] > *").filter({visible:true});
      await page.locator("[data-check-rows] > li[data-level=warning]").filter({hasText:hint}).waitFor();
      await page.locator("[data-check-rows] [data-check-fold] li[data-level=block]").filter({hasText:elsewhere}).waitFor({state:"attached"});
      const measure=async()=>{
        const words=await rows.allInnerTexts(), count=await chip.innerText();
        return words.filter(t=>t.includes("This label is too long")).length===1 && /^Checks\s*\(1\)$/.test(count.trim())
          && await chip.getAttribute("data-issue-count")==="1"
          ? [] : ["Words refused finding in Checks "+JSON.stringify({words,count})];
      };
      const row=rows.filter({hasText:"This label is too long"}).first();
      await row.waitFor({timeout:1500}).catch(()=>{});
      issues.push(...await plant(page,row,"Words",screen+" generic finding in Checks",{text:"Not saved. Try again."},measure));
      issues.push(...await plant(page,chip,"Words",screen+" counts hints and other screens",{text:"Checks (3)"},measure));
      await picture(page,screen+"-checks");
    }
    check(!issues.length,"Save "+fault,issues);
  } finally { await page.context().close(); }
}

async function normalizedSave(lake:Lake,edit:"name"|"part"|"same ETag") {
  const {stage}=lake, id=await sampleSection(stage,"Shore "+edit);
  const {page}=await privateEditor(lake,id);
  const part=edit==="part", value=part ? "Along the shore" : edit==="name" ? "Meadow" : "Still water";
  const screen="section-layers-save-"+edit.replace(" ","-");
  const path=sectionPath(id);
  const selectText=async()=>{
    await page.locator('[data-outline-qid="note"] > [data-outline-row]').click();
    return page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
  };
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    if (part) {
      const field=await selectText();
      await field.fill(value+" ");
      await field.press("Tab");
    } else await enterName(page,value+(edit==="name" ? " " : ""));
    if (edit==="same ETag") {
      // Isolate the equality check. Only the returned validator changes.
      await page.route("**"+path,async route=>{
        const req=route.request();
        if (req.method()!=="PATCH") return route.fallback();
        const reply=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
        await route.fulfill({status:reply.status,headers:{...Object.fromEntries(reply.headers),etag:req.headers()["if-match"]!},
          body:Buffer.from(await reply.arrayBuffer())});
      });
    }
    const response=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===path);
    const loaded=page.waitForEvent("load").then(()=>true,()=>false);
    const beforeY=lake.width===390 && edit==="name" ? await page.evaluate<number>("window.scrollY") : undefined;
    await page.locator(saveButton).click();
    const reply=await response, payload=reply.request().postDataJSON();
    const content=payload.content_json ?? payload.content;
    const sent=part ? (typeof content==="string" ? JSON.parse(content) : content)?.components[0].props.text : payload.section_name;
    if (await loaded) await waitForUsage(page);
    // Sample the successful Save before statePicture moves the viewport.
    if (beforeY!==undefined) {
      await page.evaluate(stable);
      const afterY=await page.evaluate<number>("window.scrollY");
      check(afterY===beforeY,"Save moved the page at 390",{beforeY,afterY});
    }
    const issues:unknown[]=await savedFeedback(page,screen);
    issues.push(...await statePicture(page,screen));
    const saved=part ? stored(stage,id).components[0].props.text : savedName(stage,id);
    const shown=await (part ? await selectText() : page.locator(nameField)).inputValue();
    const tag=reply.headers().etag;
    if (reply.status()!==200 || !tag || edit==="same ETag" && tag!==reply.request().headers()["if-match"] ||
        sent!==value || saved!==value || shown!==value || !await page.locator(saveButton).isDisabled())
      issues.push({rule:"Save cleans, stores and shows the same text",status:reply.status(),tag,sent,saved,shown,value});
    check(!issues.length,"Save "+edit,issues);
  } finally { await page.context().close(); }
}

async function mediumAfterExact(lake:Lake) {
  const {stage}=lake;
  const id=await stage.section("Answer sizes",[
    {type:"QuestionHeadline",question_id:"heading",bind:"section_headline"},
    {type:"MultiChoiceCardGroup",question_id:"paths",question_key:"paths",internal_field:"paths",
      answer_type:"array",required:false,props:{label:"Pick some paths"},
      choices:["Hill","Lake"].map(label=>({label,value:label.toLowerCase(),analytics_id:label.toLowerCase()}))},
    go_on()
  ],{activity:"Sample",vertical:"Sample"});
  // The real handler writes through to look only on a placed, newer-engine section.
  const quote=await stage.send("POST","/quotes",{quote_name:"Answer sizes",funnel_name:"Answer sizes",
    activity:"Sample",verticals:["Sample"],status:"active"});
  const funnel=quote.funnels[0], move="/dyn/looks-move/"+funnel.public_id;
  await stage.pages(funnel.variants[0].public_id,[id]);
  const {token}=await stage.send("GET",move+"/compare");
  await stage.send("POST",move,{token});
  const part=(content:Obj|string):Obj=>(typeof content==="string" ? JSON.parse(content) : content)
    .components.find((node:Obj)=>node.question_id==="paths");
  const initial=stored(stage,id);
  part(initial).props.choice_text={size_px:17};
  await stage.send("PATCH","/sections/"+id,{content_json:initial});
  const sizes=(node:Obj)=>[node.props?.choice_text?.size_px,node.look?.answer_text?.["text.size"]];
  check(sizes(part(stored(stage,id))).includes(17),"Exact size must start stored",stored(stage,id));

  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id), headline="Choose a lakeside path";
  const style=page.locator('[data-insp-entry="part-multi-select"]:visible');
  const tab=style.locator('[data-insp-tab="Style"]:visible');
  const steps=tab.locator('[data-look-preset="part-multi-select/style/answer-text-size"] [data-look-control="chips"]');
  const exact=tab.locator('[data-look-key="text.size"] input[type=number]:visible');
  const showSize=async()=>{
    await page.locator('[data-outline-qid="paths"] > [data-outline-row]').click();
    await style.locator('[data-insp-tab-btn="Style"]').click();
    await panelChoice(tab.locator("select[data-here-role]:enabled"),"answer_text");
    await steps.waitFor({state:"attached"});
    await openParents(steps);
    await steps.waitFor();
    await exact.waitFor();
    const picked=await steps.locator('button[aria-pressed=true]').allInnerTexts();
    return {picked,exact:await exact.inputValue()};
  };
  const saveEdit=async(label:string)=>{
    const save=page.locator(saveButton);
    const status=page.locator("[data-insp-save-status]").filter({hasText:/^Saved\.$/});
    await status.waitFor({state:"hidden"});
    const response=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===path);
    // Arm the load listener as soon as the PATCH answers, even if click is still resolving.
    const reload=label==="Medium" ? response.then(()=>page.waitForEvent("load",{timeout:20_000})) : undefined;
    await save.click();
    const all=page.locator("[data-insp-save-all]");
    if (await Promise.race([all.waitFor().then(()=>true,()=>false),response.then(()=>false)])) await all.click();
    const reply=await response;
    await status.or(page.locator("#lg-section-error:visible")).first().waitFor();
    check(reply.status()===200 && !!reply.headers().etag && await status.isVisible() && await save.isDisabled(),
      label+" must say Saved.",{status:reply.status(),feedback:await page.locator("[data-section-feedback]").innerText()});
    await reload;
    return reply.request().postDataJSON() as Obj;
  };
  const cleared=(content:Obj|string)=>{
    const node=part(content);
    return node && sizes(node).every(size=>size==null || size==="");
  };
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const before=await showSize();
    check(before.exact==="17" && !before.picked.length,"Exact size before Medium",before);
    await steps.getByRole("button",{name:"Medium",exact:true}).click();
    // Inspect the editor's own baseline at acknowledgement. A later read
    // from storage alone could mask a stale size in the open document.
    await page.evaluate(()=>{
      const win=globalThis as any, studio=win.__LG_INSPECTOR__.studio;
      studio.on("saved",()=>{win.sessionStorage.lakeMedium=JSON.stringify(studio.draftSection().content);});
    });
    const medium=await saveEdit("Medium");
    await waitForUsage(page);
    await page.evaluate(stable);
    const draft=await page.evaluate(()=>(globalThis as any).sessionStorage.getItem("lakeMedium"));
    check(medium.content_json && draft && cleared(draft) && cleared(stored(stage,id)),
      "Medium clears the open and stored exact size",{medium,draft,stored:stored(stage,id)});
    await page.locator('[data-outline-qid="heading"] > [data-outline-row]').click();
    const panel=page.locator('[data-insp-entry="part-headline"]:visible');
    await panel.locator('[data-insp-tab-btn="Content"]').click();
    const field=panel.locator('[data-insp-control="part-headline/content/headline"] textarea:visible').first();
    await field.fill(headline);
    await field.press("Tab");
    const sent=await saveEdit("Headline");
    const record=await stage.send("GET","/sections/"+id);
    check(sent.headline_text===headline && record.headline_text===headline &&
      (!("content_json" in sent) || cleared(sent.content_json)) && cleared(stored(stage,id)),
      "Headline save must not restore 17 px",{sent,stored:stored(stage,id)});
    await page.reload();
    await waitForUsage(page);
    const after=await showSize();
    check(after.exact==="" && isDeepStrictEqual(after.picked,["Medium"]),"Medium alone after reload",after);
  } finally { await page.context().close(); }
}

const createPath="/api/admin/leadgen/sections";
const byName=(stage:Stage,name:string)=>stage.db.prepare(
  "SELECT public_id,headline_text FROM leadgen_sections WHERE section_name=?").all(name) as Obj[];

const refusals={
  "422-html":{status:422,contentType:"text/html",body:"<!doctype html><body>"+serverWords+"</body>"},
  "422-broken-body":{status:422,headers:{"x-lake-break-body":"1"},contentType:"application/json",body:'{"error":"'}
};

// route.abort loses the headers too. Keep the HTTP response and fail the
// native stream after its first chunk, so both the clone and original fail.
function breakRefusalBody() {
  const win=globalThis as any, fetch=win.fetch.bind(win);
  win.fetch=async (...args:any[])=>{
    const reply=await fetch(...args);
    if (!reply.headers.has("x-lake-break-body")) return reply;
    const stream=new win.ReadableStream({
      start(controller:any) { controller.enqueue(new win.TextEncoder().encode('{"error":"')); },
      pull(controller:any) {
        win.lakeBodyCut={status:reply.status,method:args[1]?.method ?? args[0].method};
        controller.error(new TypeError("Connection lost after headers"));
      }
    });
    return new win.Response(stream,{status:reply.status,headers:reply.headers});
  };
}

async function verifyBrokenBody(page:Page,method:"PATCH"|"POST") {
  const cut=await page.evaluate(()=>(globalThis as any).lakeBodyCut);
  check(cut?.status===422 && cut.method===method,"422 body must fail during the "+method+" read",cut);
}

async function createRefusal(lake:Lake,fault:keyof typeof refusals) {
  const {stage}=lake, {page}=await privateEditor(lake,"new");
  const name=fault==="422-html" ? "Lake before sunset" : "Lake after sunset";
  const title="On the shore", screen="section-layers-create-"+fault;
  const issues:unknown[]=[], posts:Obj[]=[];
  try {
    if (fault==="422-broken-body") await page.addInitScript(breakRefusalBody);
    const heading=await fillNewSection(page,name,title);
    await page.route(url=>url.pathname===createPath || !!posts[0] && url.pathname===sectionPath(posts[0].public_id),async route=>{
      const request=route.request();
      if (request.method()==="GET" && posts.length===1)
        issues.push("A refused creation must not trigger a lost-creation read");
      if (request.method()==="POST" && new URL(request.url()).pathname===createPath) {
        posts.push(request.postDataJSON());
        if (posts.length===1) return route.fulfill(refusals[fault]);
      }
      return route.fallback();
    });
    const save=page.locator(saveButton), message="Not saved. Try again.";
    await save.click();
    issues.push(...await refusalWords(page,message,screen),...await feedbackLine(page,message,screen),
      ...await statePicture(page,screen));
    if (fault==="422-broken-body") await verifyBrokenBody(page,"POST");
    const first=posts[0];
    check(posts.length===1 && first?.public_id && !byName(stage,name).length &&
      await page.locator(nameField).inputValue()===name && await heading.inputValue()===title &&
      await page.locator('[data-studio-dirty-indicator][data-dirty=true]').count() && await save.isEnabled(),
      fault+" refusal keeps the new draft editable",{posts,issues});
    issues.push(...await confirmedCreation(page,screen+"-retry"));
    const rows=byName(stage,name), writes=page.sent.filter(w=>w.method==="POST" && w.path===createPath);
    if (posts.slice(1).length!==1 || posts[1]?.public_id!==first.public_id || writes.length!==1 || writes[0]?.status!==201 ||
        rows.length!==1 || rows[0]?.public_id!==first.public_id || rows[0]?.headline_text!==title)
      issues.push({rule:"Retry creates exactly one section with the original draft",posts,writes,rows});
    check(!issues.length,"Creation after "+fault,issues);
  } finally { await page.context().close(); }
}

async function createRequests(stage:Stage,mode:"repeat"|"simultaneous"|"invalid") {
  const name="Lake id "+mode;
  const good=mintPublicId("section");
  const public_id=mode==="invalid" ? good.slice(0,-1)+"!" : good;
  const post=async(headline_text:string)=>{
    const body={public_id,section_name:name,headline_text,activity:"Sample",vertical:"Sample",status:"active",
      continue_mode:"button",content_json:{components:[text("note","Lake shore"),go_on()]}};
    const response=await stage.ask(createPath,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
    return {status:response.status,tag:response.headers.get("etag"),record:await response.json() as Obj};
  };
  if (mode==="invalid") {
    const result=await post("North");
    const rows=byName(stage,name);
    check([400,422].includes(result.status) && !rows.length,"Malformed section id must not create a section",{result,rows});
    return;
  }
  const results:Awaited<ReturnType<typeof post>>[]=[];
  if (mode==="simultaneous") {
    // Neither request can observe the other's insertion during a pre-read.
    let arrivals=0, release!:()=>void;
    const both=new Promise<void>(resolve=>{release=resolve;});
    stage.hook.gate=async({sql})=>{
      if (!/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+leadgen_sections\b/i.test(sql)) return;
      if (++arrivals===2) release();
      await both;
    };
    try {
      const concurrent=()=>post("North").finally(release);
      results.push(...await Promise.all([concurrent(),concurrent()]));
      check(arrivals===2,"Both creates must reach the insert",{arrivals,results});
    } finally { release(); stage.hook.gate=null; }
  } else {
    results.push(await post("North"),await post("South"));
  }
  const rows=byName(stage,name);
  const statuses=results.map(r=>r.status);
  const current=await stage.ask(sectionPath(public_id),{method:"GET"});
  const tag=current.headers.get("etag");
  check((mode==="simultaneous" ? [...statuses].sort().join()==="200,201" : statuses.join()==="201,200") &&
    current.status===200 && !!tag && results.every(r=>r.tag===tag) &&
    results.every(r=>r.record.public_id===public_id && r.record.headline_text==="North" &&
      r.record.content_json?.components?.[0]?.props?.text==="Lake shore") &&
    rows.length===1 && rows[0]!.public_id===public_id && rows[0]!.headline_text==="North",
    "Same id returns the original section and revision exactly once",{public_id,results,rows,tag});
}

async function fillNewSection(page:Page,name:string,title:string,query="") {
  await page.goto(SECTIONS+"/new"+query);
  const heading=page.locator("#lg-section-headline");
  if (!await heading.isVisible()) await page.locator(selectors.section).first().click();
  if (!await heading.isVisible()) await page.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Content"]').click();
  await enterName(page,name);
  await panelChoice(page.locator("#lg-section-activity"),"Sample");
  await panelChoice(page.locator("#lg-section-vertical"),"Sample");
  await heading.fill(title);
  await heading.press("Tab");
  return heading;
}

type CreationLoss="committed"|"offline"|"edited"|"slow"|"missing-etag"|"twice"|"live"|
  "read-offline"|"read-503"|"read-incomplete"|"different-record"|"patch-lost";
type CreationStep={raw?:string|null;op:"POST"|"PATCH"|"read"|"usage";id:string;sent?:Obj;match?:string;status?:number;tag?:string|null;lost?:boolean};

// Observe only this document's section requests. A GET caused by a successful
// redirect must never serve as evidence that Save read the section first.
async function creationTraffic(page:Page,stage:Stage,mode:CreationLoss|"plain") {
  const steps:CreationStep[]=[];
  let id="", active=true, readFault=mode.startsWith("read-"), lostPatch=mode==="patch-lost";
  let release!:()=>void, reached!:()=>void, pending:Promise<void>|undefined;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const inserting=new Promise<void>(resolve=>{reached=resolve;});
  page.on("request",req=>{
    if (req.isNavigationRequest() && req.frame()===page.mainFrame()) active=false;
  });
  await page.route(url=>url.pathname===createPath || !!id &&
    (url.pathname===sectionPath(id) || url.pathname===sectionPath(id)+"/usage"),async route=>{
    const req=route.request(), url=new URL(req.url()), method=req.method();
    if (!active || url.pathname===createPath && method!=="POST") return route.fallback();
    const first=!id;
    const sent=method==="GET" ? undefined : JSON.parse(req.postData()!);
    if (first) id=sent.public_id;
    const op=method==="GET" ? url.pathname.endsWith("/usage") ? "usage" : "read" : method;
    if (op!=="read" && op!=="usage" && op!=="POST" && op!=="PATCH") return route.fallback();
    const step:CreationStep={raw:req.postData(),op,id:op==="POST" ? sent.public_id : id,sent,match:req.headers()["if-match"]};
    steps.push(step);
    const cut=()=>{step.lost=true;return route.abort("failed");};
    if (first && (mode==="offline" || mode==="twice" || mode==="different-record")) return cut();
    if (op==="read" && readFault) {
      readFault=false;
      if (mode==="read-offline") return cut();
      step.status=mode==="read-503" ? 503 : 200;
      return route.fulfill({status:step.status,json:step.status===503 ? {error:serverWords} : {public_id:id}});
    }
    const send=async(body=req.postData())=>{
      const reply=await stage.ask(url.pathname+url.search,{method,headers:req.headers(),body});
      step.status=reply.status;
      step.tag=reply.headers.get("etag");
      return reply;
    };
    if (first && mode==="slow") {
      stage.hook.gate=async({sql})=>{
        if (!/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+leadgen_sections\b/i.test(sql)) return;
        stage.hook.gate=null;
        reached();
        await hold;
      };
      pending=send().then(async r=>{await r.arrayBuffer();});
      await Promise.race([inserting,pending]);
      return cut();
    }
    if (op==="POST" && mode==="different-record") {
      // Another insert wins between the 404 and the repeated create.
      // Its response supplies a real stored baseline and revision.
      const prior=await send(JSON.stringify({...sent,headline_text:"Earlier title"}));
      await prior.arrayBuffer();
    }
    const reply=await send();
    const body=Buffer.from(await reply.arrayBuffer()), headers=Object.fromEntries(reply.headers);
    if (op==="POST") {
      if (mode==="slow") {release();await pending;}
      if (first && mode==="missing-etag") delete headers.etag;
      else if ((first && mode!=="plain") || (mode==="twice" && !first)) return cut();
    }
    if (op==="PATCH" && lostPatch) {lostPatch=false;return cut();}
    await route.fulfill({status:reply.status,headers,body});
  });
  return {steps,close:async()=>{release();stage.hook.gate=null;await pending;}};
}

function recoveredCreation(steps:CreationStep[],changed:boolean) {
  const [creation,read]=steps;
  const usage=steps.find(s=>s.op==="usage");
  const writes=steps.slice(1).filter(s=>s.op==="POST" || s.op==="PATCH");
  const patch=writes[0];
  check(creation?.op==="POST" && read?.op==="read" && read.id===creation.id && read.status===200 &&
    !!read.tag && usage?.status===200 && steps.indexOf(usage)>1 &&
    (changed ? writes.length===1 && patch?.op==="PATCH" && steps.indexOf(patch)>steps.indexOf(usage) &&
      patch.status===200 && patch.match===read.tag : writes.length===0),
    "Read the stored id and usage before saving only the changed draft",steps);
  return patch?.sent;
}

async function lostCreation(lake:Lake,mode:CreationLoss) {
  const {stage}=lake, {page}=await privateEditor(lake,"new");
  const title="Along the lake", failedRead=mode.startsWith("read-");
  const changed=mode==="edited" || mode==="live" || failedRead || mode==="patch-lost";
  const finalTitle=changed ? "Around the lake" : title;
  const name="Inlet "+mode, screen="section-layers-create-"+mode;
  const missing=mode==="offline" || mode==="twice" || mode==="slow" || mode==="different-record";
  const save=page.locator(saveButton), issues:unknown[]=[];
  let traffic:Awaited<ReturnType<typeof creationTraffic>>|undefined;
  try {
    if (mode==="committed") await page.clock.setFixedTime(new Date(Date.now()+3600_000));
    const heading=await fillNewSection(page,name,title);
    traffic=await creationTraffic(page,stage,mode);
    const {steps}=traffic;
    const unsure=async(phase:string,expected:string)=>{
      const message="Save not confirmed. Try again.";
      await save.click();
      await page.getByText(message,{exact:true}).first().waitFor();
      await save.and(page.locator(":enabled")).waitFor();
      issues.push(...await statePicture(page,phase),...await feedbackLine(page,message,phase),...await refusalWords(page,message,phase));
      check(await page.locator(nameField).inputValue()===name && await heading.inputValue()===expected &&
        await save.isEnabled(),"Create keeps the editable draft",{steps,expected,issues});
    };
    await unsure(screen,title);
    const first=byName(stage,name);
    check(first.length===(missing ? 0 : 1) && (missing || steps[0]?.status===201 &&
      first[0]?.public_id===steps[0]?.id && first[0]?.headline_text===title),
      "State before recovering creation",{first,steps});
    if (mode==="different-record") {
      // T366.2 After 1: a competing title wins even between the 404 and POST.
      await save.click();
      await page.getByText(conflictLine,{exact:true}).first().waitFor();
      const [,read,created]=steps, rows=byName(stage,name);
      check(read?.op==="read" && read.status===404 && created?.op==="POST" && created.status===200 &&
        created.id===steps[0]!.id && created.tag && rows.length===1 && rows[0].headline_text==="Earlier title" &&
        await heading.inputValue()===title && !steps.some(s=>s.op==="PATCH") && !issues.length,
        "Keep the typed title without overwriting the winner",{steps,rows,issues});
      await page.reload();
      await waitForUsage(page);
      check(await heading.inputValue()==="Earlier title","Reload the winner",steps);
      return;
    }
    if (changed) {
      await heading.fill(finalTitle);
      await heading.press("Tab");
    }
    if (mode==="live") {
      const q=await stage.send("POST","/quotes",{quote_name:"Inlet walk",funnel_name:"Inlet route",activity:"Sample",
        verticals:["Sample"],status:"active"});
      const funnel=q.funnels[0], move="/dyn/looks-move/"+funnel.public_id;
      await stage.pages(funnel.variants[0].public_id,[steps[0]!.id]);
      const {token}=await stage.send("GET",move+"/compare");
      await stage.send("POST",move,{token});
      stage.link("inlet",q.public_id ?? q.quote.public_id,"inlet");
      await save.click();
      const all=page.locator("[data-insp-save-all]");
      await all.waitFor({timeout:4000}).catch(()=>{});
      await picture(page,screen+"-question");
      const rows=byName(stage,name);
      check(await all.isVisible() && rows[0]?.headline_text===title && steps[1]?.op==="read" &&
        steps.some(s=>s.op==="usage" && s.status===200) && !steps.slice(1).some(s=>s.op==="POST" || s.op==="PATCH"),
        "Live creation must ask before any write",{steps,rows,body:await page.locator("body").innerText()});
      issues.push(...await liveMessage(page,"Inlet route",screen));
      issues.push(...await confirmedCreation(page,screen+"-all",all));
    } else {
      if (mode==="twice" || failedRead || mode==="patch-lost") {
        await unsure(screen+"-again",finalTitle);
        const rows=byName(stage,name);
        check(rows.length===1 && rows[0]?.public_id===steps[0]?.id && rows[0]?.headline_text===(mode==="patch-lost" ? finalTitle : title),
          "Stored section after second uncertain answer",{steps,rows});
        if (failedRead) check(steps[1]?.op==="read" && !steps.slice(1).some(s=>s.op==="POST" || s.op==="PATCH"),
          "Failed recovery read must not write",steps);
      }
      issues.push(...await confirmedCreation(page,screen+"-retry"));
    }
    const all=byName(stage,name), id=steps[0]?.id;
    check(id && isPublicId("section",id) && all.length===1 && all[0]?.public_id===id &&
      all[0]?.headline_text===finalTitle && page.url().includes("/sections/"+id+"/edit") &&
      await heading.inputValue()===finalTitle && !await save.isEnabled(),
      "One stored section with the final title",{all,steps,url:page.url(),issues});
    if (missing) {
      const [,read,created]=steps;
      check(read?.op==="read" && read.status===404 && created?.op==="POST" && created.id===id &&
        created.status===201 && created.tag && created.sent?.headline_text===title &&
        (mode!=="slow" || steps[0]?.status===200),"Only a 404 permits creating the same id again",steps);
      if (mode==="twice") {
        check(created.lost,"Second creation reply cut after storage",steps);
        recoveredCreation(steps.slice(2),false);
      }
    } else {
      const recovered=failedRead ? [steps[0]!,...steps.slice(2)] : steps;
      const patch=recovered.findIndex(s=>s.op==="PATCH");
      const sent=recoveredCreation(mode==="patch-lost" ? recovered.slice(0,patch+1) : recovered,changed);
      if (sent && sent.headline_text!==finalTitle) issues.push({rule:"Correct the stored headline",steps});
      if (mode==="patch-lost") {
        const first=recovered[patch], rest=recovered.slice(patch+1).filter(s=>s.op!=="usage"), read=rest[0];
        check(first?.lost && first.match && first.raw && first.tag && first.match!==first.tag &&
          rest.length===1 && read?.op==="read" && read.id===first.id && read.status===200 && read.tag===first.tag,
          "Read the committed correction once without writing again",steps);
      }
    }
    check(!issues.length,"Lost creation",issues);
  } finally {
    await traffic?.close();
    await page.context().close();
  }
}

async function newlyLive(lake:Lake,source:"Used in"|"Add") {
  const add=source==="Add";
  const route=add ? "Hill route" : "Shore route", prefix=add ? "Hill" : "Shore";
  const slug=prefix.toLowerCase(), original="New "+slug;
  const {stage}=lake, id=await sampleSection(stage,original);
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-live-refresh"+(add ? "-add" : "");
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const initial=await page.locator("[data-studio-usage]").allTextContents();
    check(initial.some(t=>/^In 0 funnels$/.test(t.trim())),"Initially unused",initial);
    const q=await stage.send("POST","/quotes",{quote_name:prefix+" walk",funnel_name:route,activity:"Sample",
      verticals:["Sample"],status:"active"});
    const funnel=q.funnels[0];
    await stage.pages(funnel.variants[0].public_id,[id]);
    const move="/dyn/looks-move/"+funnel.public_id;
    const {token}=await stage.send("GET",move+"/compare");
    await stage.send("POST",move,{token});
    stage.link(slug,q.public_id ?? q.quote.public_id,slug);
    const issues:unknown[]=[];
    if (add) {
      const before=await layerKinds(page);
      await page.locator(selectors.section).first().click();
      const fresh=page.waitForResponse(r=>r.request().method()==="GET" && new URL(r.url()).pathname===sectionPath(id)+"/usage")
        .catch(()=>null);
      const tile=await refusalTile({...lake,page,id},"Card");
      await tile.click();
      const result=await fresh;
      check(result && result.ok(),"Card needs fresh usage",{status:result?.status(),add:await page.locator(selectors.list).innerText()});
      const usage=await result.json() as Obj;
      const dialog=page.locator(liveView.root);
      await dialog.waitFor();
      check(usage.live_funnels===1 && (await dialog.innerText()).includes(liveNotice),"Add sees one live funnel",{usage,dialog:await dialog.innerText()});
      await picture(page,"add-parts-live-refresh");
      const accept=dialog.locator("[data-part-card-accept]");
      issues.push(...await plant(page,accept,"Controls","live Card missing confirmation",{css:"display:none"},
        async()=>await accept.isVisible() ? [] : ["Controls no button to confirm adding Card"]));
      await accept.click();
      await page.locator('[data-rail-tab="layers"]').click();
      await page.evaluate(stable);
      const after=await layerKinds(page);
      const inserted=Object.keys(after).filter(key=>!(key in before));
      check(inserted.length===1 && after[inserted[0]!] === "Card","Card must be added before Save",{before,after});
    } else {
      const {pressUsage,list,dismiss}=usageControls(page);
      await pressUsage();
      await list.getByText(/Shore route/i).first().waitFor();
      const detail=await list.innerText();
      check(/Shore route/i.test(detail) && /\blive\b/i.test(detail) && !/not live/i.test(detail),"Usage refreshed to live",detail);
      await picture(page,screen+"-list");
      await dismiss();
      await enterName(page,"New inlet");
    }
    await page.locator(saveButton).click();
    const all=page.locator("[data-insp-save-all]");
    await all.waitFor({timeout:3000}).catch(()=>{});
    const measure=async()=>{
      const actions=await page.locator("[data-insp-save-all]:visible,[data-insp-edit-copy]:visible").allInnerTexts();
      return ["Save for all","Edit a copy"].every(a=>actions.includes(a)) ? [] : ["Controls missing live confirmation "+JSON.stringify(actions)];
    };
    if (await all.isVisible()) await all.scrollIntoViewIfNeeded();
    await page.evaluate(stable);
    await picture(page,screen);
    issues.push(...await plant(page,all,"Controls",screen+" missing Save for all",{css:"display:none"},measure));
    if (await all.isVisible()) issues.push(...await liveMessage(page,route,screen));
    const writes=page.sent.filter(w=>w.path===sectionPath(id) && w.method==="PATCH");
    if (writes.length || savedName(stage,id)!==original) issues.push({rule:"Save without confirmation",writes});
    check(!issues.length,"Live after refresh",issues);
  } finally { await page.context().close(); }
}

async function archivePrompt(page:Tab,dirty:boolean,screen:string,issues:unknown[]) {
  await page.locator(selectors.more).click();
  await page.locator("#lg-section-archive").click();
  const title=page.getByText("Archive this section?",{exact:true}).filter({visible:true}).first();
  await title.waitFor({timeout:2000}).catch(()=>{});
  check(!page.asked.length && await title.isVisible(),"Controls Archive requires a CMS window",
    {native:page.asked,shown:await page.locator("body").innerText()});
  const container=title.locator("xpath=ancestor-or-self::*[.//button[normalize-space(.)='Cancel'] and .//button[normalize-space(.)='Archive']][1]");
  await container.evaluate((el:any)=>{
    for (const old of el.ownerDocument.querySelectorAll("[data-lake-prompt]")) old.removeAttribute("data-lake-prompt");
    el.setAttribute("data-lake-prompt","");
  });
  const box=page.locator("[data-lake-prompt]");
  const region={root:"[data-lake-prompt]",fits:true};
  const measure=async()=>{
    const message=(await box.innerText()).replace(/\s+/g," ").trim();
    const expected="Archive this section?"+(dirty ? " Unsaved changes are lost." : "");
    const actions=await box.getByRole("button").allInnerTexts();
    return message.replace(/\s*Cancel\s*Archive$/,"")===expected && actions.join("|")==="Cancel|Archive"
      ? [] : ["Words Archive "+JSON.stringify({expected,message,actions})];
  };
  await picture(page,screen+"-confirm");
  issues.push(...await judge(page,region));
  issues.push(...await plant(page,title,"Words",screen+" wrong Archive prompt",{text:"Remove?"},measure));
  const cancel=box.getByRole("button",{name:"Cancel",exact:true});
  issues.push(...await plant(page,cancel,"Controls",screen+" missing Cancel",{css:"display:none"},measure));
  issues.push(...await plant(page,cancel,"Look",screen+" pink Cancel",{css:"color:#ff0099"},
    async()=>(await judge(page,region)).map(f=>f.rule+" "+f.says)));
  return box;
}

async function slowArchive(lake:Lake,result:"refused"|"offline"|"archived") {
  const {stage}=lake, original="Lake "+result, draft="Evening "+result;
  const id=await sampleSection(stage,original), path=sectionPath(id);
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-archive-"+result, issues:unknown[]=[];
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  let calls=0, reads=0, committed=0;
  const status=()=> (stage.db.prepare("SELECT status FROM leadgen_sections WHERE public_id=?").get(id) as Obj).status;
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await enterName(page,draft);
    const field=page.locator(nameField);
    const pos=await field.boundingBox();
    check(pos,"Archive name position",pos);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()==="GET" && calls) reads++;
      if (req.method()!=="PATCH") return route.fallback();
      ++calls;
      await hold;
      if (result==="refused") return route.fulfill({status:422,json:{error:serverWords}});
      if (result==="archived") {
        const reply=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
        committed=reply.status;
        await reply.arrayBuffer();
      }
      return route.abort("failed").catch(()=>{});
    });
    const cancel=await archivePrompt(page,true,screen+"-cancel",issues);
    await cancel.getByRole("button",{name:"Cancel",exact:true}).click();
    await cancel.waitFor({state:"hidden"});
    check(calls===0 && await field.inputValue()===draft && status()==="active","Cancel preserves edits",{calls,status:status()});
    if (await page.locator(selectors.menu).isVisible()) await page.locator(selectors.more).click();
    const prompt=await archivePrompt(page,true,screen,issues);
    const action=prompt.getByRole("button",{name:"Archive",exact:true});
    const button=await action.boundingBox();
    check(button,"Archive button position",button);
    const started=page.waitForRequest(req=>req.method()==="PATCH" && new URL(req.url()).pathname===path);
    await action.click();
    await started;
    await page.evaluate(stable);
    await picture(page,screen+"-waiting");
    // A real second press and actual typing, without bypassing a modal or
    // forcing a write to a disabled field.
    await page.mouse.click(button.x+button.width/2,button.y+button.height/2);
    await page.mouse.click(pos.x+pos.width/2,pos.y+pos.height/2);
    await page.keyboard.type("extra");
    await page.evaluate(stable);
    if (await field.inputValue()!==draft || await action.isVisible() && await action.isEnabled() || page.asked.length)
      issues.push({rule:"Controls unlocked while archiving",name:await field.inputValue(),native:page.asked});
    release();
    if (result==="archived") {
      await page.waitForURL(url=>url.pathname==="/admin/leadgen/sections", {waitUntil:"load",timeout:5000}).catch(()=>{});
      if (status()!=="archived" || committed!==200 || new URL(page.url()).pathname!=="/admin/leadgen/sections")
        issues.push({rule:"Archive recovered after missing answer",status:status(),committed,url:page.url()});
    } else {
      const message="Not archived. Try again.";
      await page.getByText(message,{exact:true}).first().waitFor();
      issues.push(...await statePicture(page,screen),...await refusalWords(page,message,screen),...await feedbackLine(page,message,screen));
      if (status()!=="active" || savedName(stage,id)!==original || await field.inputValue()!==draft ||
          !await field.isEditable() || !await page.locator(saveButton).isEnabled())
        issues.push({rule:"Archive failure lost draft",name:await field.inputValue(),status:status()});
      await field.focus();
      await field.evaluate((e:any)=>e.setSelectionRange(e.value.length,e.value.length));
      await page.keyboard.type(" walk");
      await field.press("Tab");
      if (await field.inputValue()!==draft+" walk") issues.push({rule:"Cannot edit after refusal",name:await field.inputValue()});
    }
    if (Number(calls)!==1 || result!=="refused" && !reads || page.asked.length)
      issues.push({rule:"One Archive, reread on no answer",calls,reads,native:page.asked});
    check(!issues.length,"Slow Archive "+result,issues);
  } finally { release(); await page.context().close(); }
}

async function markedLayerRows(lake:Lake) {
  const {stage}=lake, screen="section-layers-marked-long";
  const id=await stage.section("Marked parts",[
    ...Array.from({length:15},(_,i)=>text("line"+(i+1),"Shore "+(i+1))),go_on("next")
  ],{activity:"Sample",vertical:"Sample"});
  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id);
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await enterName(page,"Marked lake");
    const problems=[2,7].map(index=>({path:"content.components["+index+"].props.text",scope:"component",
      severity:"error",message:"This label is too long"}));
    await page.route("**"+path,route=>route.request().method()==="PATCH"
      ? route.fulfill({status:422,json:{error:serverWords,problems}}) : route.fallback());
    const response=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===path);
    await page.locator(saveButton).click();
    const reply=await response;
    await reply.finished();
    const expected="Not saved. Check the marked part.";
    const issues:unknown[]=await refusalWords(page,expected,screen);
    issues.push(...await feedbackLine(page,expected,screen));
    const rows=page.locator("[data-outline-parts] [data-outline-qid]");
    const read=async()=>{
      const parts=await rows.evaluateAll((els:any[])=>els.map(e=>({id:e.dataset.outlineQid,
        marked:[...e.querySelectorAll("[data-outline-issue],[aria-invalid=true],[data-outline-error]")].some(mark=>
          mark.checkVisibility() && mark.getBoundingClientRect().height)})));
      return parts.length===16 && parts.filter(p=>p.marked).map(p=>p.id).join()==="line3,line8"
        ? [] : ["Controls marks on the third and eighth parts "+JSON.stringify(parts)];
    };
    issues.push(...await plant(page,rows.nth(2).locator("[data-outline-issue],[aria-invalid=true],[data-outline-error]").first(),
      "Controls",screen+" missing third part mark",{css:"display:none"},read));
    issues.push(...await wholeLayerRows(page,screen,true),...await statePicture(page,screen));
    check(reply.status()===422 && !issues.length,"Marked Layers rows",{status:reply.status(),issues});
  } finally { await page.context().close(); }
}

async function wholeLayerRows(page:Page,screen:string,marked=false) {
  const list=page.locator(selectors.list+" [data-outline-parts]").filter({visible:true}).first();
  await list.evaluate((el:any)=>{
    for (let a=el;a;a=a.parentElement) {
      a.scrollTop=0;
      if (a.matches(".studio-cell-library")) break;
    }
  });
  await page.evaluate(stable);
  const measure=()=>list.evaluate((el:any,marked)=>{
    const win=el.ownerDocument.defaultView;
    const broken:string[]=[];
    let bottom=Infinity, top=-Infinity;
    for (let a=el;a;a=a.parentElement) {
      const b=a.getBoundingClientRect();
      if (win.getComputedStyle(a).overflowY!=="visible" || a.matches(".studio-cell-library")) {
        top=Math.max(top,b.top+a.clientTop);
        bottom=Math.min(bottom,b.top+a.clientTop+a.clientHeight);
      }
      if (a.matches(".studio-cell-library")) break;
    }
    const rows=[...el.querySelectorAll("[data-outline-row]")].filter(e=>e.checkVisibility() && e.getBoundingClientRect().height)
      .map(e=>({row:e.innerText,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom}));
    const visible=rows.filter(r=>r.top<bottom-.1 && r.bottom>top+.1);
    const cut=visible.filter(r=>r.top<top-.5 || r.bottom>bottom+.5);
    if (!visible.length || cut.length) broken.push("Phone and computer partial Layers row "+JSON.stringify({top,bottom,cut,rows:visible.length}));
    // The clickable label alone omits the issue beneath it.
    const full=[...el.querySelectorAll("[data-outline-row]")].filter(e=>e.checkVisibility() && e.getBoundingClientRect().height)
      .map(e=>{
        const line=e.closest(".studio-outline-line") ?? e, r=line.getBoundingClientRect();
        return {row:line.innerText,top:r.top,bottom:r.bottom};
      });
    const shown=full.filter(r=>r.top<bottom-.1 && r.bottom>top+.1);
    if (shown.some(r=>r.top<top-.5 || r.bottom>bottom+.5))
      broken.push("Phone and computer partial marked row "+JSON.stringify({top,bottom,shown}));
    if (marked && win.innerWidth===390 && full.length) {
      const fit=full.filter(r=>r.bottom-full[0]!.top<=299.5);
      if (!fit.length || shown.length!==fit.length || Math.abs(bottom-fit.at(-1)!.bottom)>1)
        broken.push("Phone and computer expected whole rows fitting 299 px "+JSON.stringify({top,bottom,fit,shown}));
    }
    return broken;
  },marked);
  // Clip the second painted row halfway through, independently of the
  // height of the surrounding rail and of whether it normally scrolls.
  const height=await list.evaluate((el:any)=>{
    const line=[...el.querySelectorAll("[data-outline-row]")].filter(e=>e.checkVisibility() && e.getBoundingClientRect().height)[1].getBoundingClientRect();
    return line.top+line.height/2-el.getBoundingClientRect().top;
  });
  return plant(page,list,"Phone and computer",screen+" clipped Layers row",
    {css:"box-sizing:border-box;min-height:0;height:"+height+"px;max-height:"+height+"px;overflow:hidden"},measure);
}

// The acknowledgement has the right id, ETag and all the submitted keys.
// Its one extra property is exactly the rule the operator removed.
async function removedCondition(lake:Lake,moved=false) {
  const {stage}=lake;
  const id=await stage.section(moved ? "Town card" : "Town notice",[
    {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
    ...(moved ? [{type:"CardPanel",question_id:"card",props:{padding:"m"},children:[text("first","Inside")]}] : []),
    {...text("local","Local"),conditional:{when:"town",op:"eq",value:"Bath"}},go_on()
  ],{activity:"Sample",vertical:"Sample"});
  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id), screen="section-layers-save-removed-rule"+(moved ? "-moved" : "");
  const tree=(content:Obj|string):Obj=>typeof content==="string" ? JSON.parse(content) : content;
  const local=(content:Obj|string,inside=false)=>{
    const roots:Obj[]=tree(content).components;
    const parts:Obj[]=inside ? roots.find(c=>c.question_id==="card")?.children ?? [] : roots;
    return parts.find(c=>c.question_id==="local");
  };
  const drafts:(Obj|undefined)[]=[];
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const row=page.locator('[data-outline-qid="local"]');
    const when=row.locator("[data-outline-badge]").filter({hasText:/when/i});
    await when.waitFor();
    await row.locator("[data-outline-row]").first().click();
    const settings=page.locator(selectors.settings);
    await settings.locator('[data-insp-tab-btn="Show when"]:visible').first().click();
    await settings.locator("button:visible").filter({hasText:/^\s*Remove(?: rule| condition)?\s*$/i}).first().click();
    await when.waitFor({state:"hidden"});
    if (moved) {
      await row.evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
      await page.evaluate(stable);
      const more=row.locator(".studio-outline-tools > details > summary:visible");
      await more.click();
      await page.locator("select[data-outline-move-into]:visible").waitFor();
      await page.locator('select[data-outline-move-into]:visible').selectOption("card");
      await page.locator('[data-outline-qid="card"] + ul [data-outline-qid="local"]').waitFor({state:"attached"});
      await page.evaluate(stable);
    }
    const stale=await stage.ask(path,{method:"GET"}), record=await stale.json() as Obj;
    check(stale.ok && stale.headers.has("etag") && local(record.content_json)?.conditional?.value==="Bath","Original condition",record);
    const verifyRecovery=watchPatch(page,path);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()!=="PATCH") return route.fallback();
      const data=req.postDataJSON();
      const content=tree(data.content_json ?? data.content);
      drafts.push(local(content,moved));
      if (drafts.length>1) return route.fallback();
      // Abort before storage. The recovery read must still show Bath,
      // so the exact guarded removal is needed again.
      return route.abort("failed");
    });
    const save=page.locator(saveButton);
    const lost=page.waitForEvent("requestfailed",{predicate:r=>r.method()==="PATCH" && new URL(r.url()).pathname===path});
    await save.click();
    await lost;
    const message="Save not confirmed. Try again.";
    await page.getByText(/^(Saved\.|Save not confirmed\. Try again\.)$/).filter({visible:true}).first().waitFor({timeout:3500}).catch(()=>{});
    const issues:unknown[]=await statePicture(page,screen);
    issues.push(...await refusalWords(page,message,screen),...await feedbackLine(page,message,screen));
    const storedRule=local(stored(stage,id))?.conditional;
    if (storedRule?.value!=="Bath" || await when.isVisible() || !await save.isEnabled() ||
        await page.getByText("Saved.",{exact:true}).first().isVisible())
      issues.push({rule:"Unconfirmed removal must stay unsaved",storedRule,when:await when.isVisible(),enabled:await save.isEnabled()});
    if (await save.isEnabled()) {
      const loaded=page.waitForEvent("load").catch(()=>null);
      await save.click();
      await loaded;
      await waitForUsage(page);
      issues.push(...await savedFeedback(page,screen+"-retry","local"),...await statePicture(page,screen+"-retry"));
      const selected=row.locator("[data-outline-row]").first();
      if (await selected.getAttribute("aria-pressed")!=="true") await selected.click();
      await frameScreen({...lake,page,id},"canvas-phone");
      await page.frameLocator(selectors.frame).locator('[data-question-id="local"]').waitFor();
      await page.evaluate(stable);
      const canvas="canvas-phone-local-retry"+(moved ? "-moved" : "");
      const names=await localName(page,canvasSelectors,canvas+" "+lake.width);
      // Only this fixture puts Local directly between Town and Continue.
      // When both edges are occupied T200 slides the name into the first
      // gap, one pixel below the input and one pixel to the right of Local.
      const fallback=names.findIndex(error=>error.startsWith("Canvas expected upper left fallback corner "));
      if (!moved && fallback>=0) {
        const gap=await page.frameLocator(selectors.frame).locator('[data-question-id="local"]').evaluate((part:any)=>{
          const doc=part.ownerDocument, range=doc.createRange(), words=doc.createTreeWalker(part,4);
          while (words.nextNode() && words.currentNode.data.trim()!=="Local") {}
          if (words.currentNode===part) return null;
          range.selectNodeContents(words.currentNode);
          const input=doc.querySelector('[data-question-id="town"] input, input[data-question-id="town"]');
          const tag=doc.querySelector('[data-canvas-name][data-name-visible][aria-label="Text"]') ??
            doc.querySelector('[data-selection-wrap] [data-canvas-name][data-name-visible]');
          if (!input || !tag) return null;
          const box=tag.getBoundingClientRect();
          return {x:box.left-range.getBoundingClientRect().right,y:box.top-input.getBoundingClientRect().bottom};
        });
        if (gap && Math.abs(gap.x-1)<.1 && Math.abs(gap.y-1)<.1) names.splice(fallback,1);
        else names.push("Canvas expected Text in the gap beside Local "+JSON.stringify(gap));
      }
      issues.push(...names);
      await picture(page,canvas);
    }
    const now=local(stored(stage,id),moved);
    verifyRecovery("unchanged",{retry:200});
    if (!now || "conditional" in now || drafts.length!==2 || drafts.some(d=>!d || "conditional" in d))
      issues.push({rule:"Both saves send Local without the condition and the replay stores it",drafts,now});
    check(!issues.length,"Removed condition",issues);
  } finally { await page.context().close(); }
}

async function renameNote(page:Page,name:string) {
  const row=page.locator('[data-outline-qid="note"] > [data-outline-row]');
  await row.dblclick();
  const field=page.locator("[data-outline-name-editor] input");
  await field.fill(name);
  await field.press("Enter");
  await row.filter({hasText:name}).waitFor();
  return row;
}

async function renameConflict(lake:Lake) {
  const {stage}=lake, id=await sampleSection(stage,"Outline conflict");
  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id), screen="section-layers-save-rename-conflict";
  const name="Morning path", other="Another shore";
  let raced=false;
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const row=await renameNote(page,name);
    // Win the race after If-Match passed but before the guarded UPDATE.
    // Both saves go through the real router. No error code is invented here.
    stage.hook.gate=async q=>{
      if (q.method!=="PATCH" || q.path!==path || !/UPDATE\s+leadgen_sections\s+SET\s+content_json\s*=/i.test(q.sql)) return;
      stage.hook.gate=null;
      await stage.send("PATCH","/sections/"+id,{content_json:{components:[text("note",other),go_on()]}});
      raced=true;
    };
    const reply=page.waitForResponse(r=>r.request().method()==="PATCH" && new URL(r.url()).pathname===path);
    await page.locator(saveButton).click();
    const failed=await reply, body=await failed.json() as Obj;
    const issues:unknown[]=await refusalWords(page,conflictLine,screen);
    issues.push(...await statePicture(page,screen),...await feedbackLine(page,conflictLine,screen));
    const saved=stored(stage,id).components[0].props;
    const code=body.code ?? body.error_code;
    const words=await page.locator("body").innerText();
    if (!raced || failed.status()<400 || failed.status()>=500 || typeof code!=="string" || !code || words.includes(code) ||
        body.error && words.includes(body.error) || !await page.locator(saveButton).isEnabled() ||
        saved.text!==other || saved.dyn?.name===name || !(await row.innerText()).includes(name))
      issues.push({rule:"Concurrent rename must keep the draft and the other write",raced,status:failed.status(),body,saved,words});
    if (code && await page.locator(saveButton).isEnabled()) {
      // The same code wins on another status. The unrelated 409 is covered
      // separately by saveFault.
      const status=failed.status()===422 ? 409 : 422;
      await page.route("**"+path,async route=>route.request().method()==="PATCH"
        ? route.fulfill({status,json:{...body,error:serverWords}}) : route.fallback());
      const [response]=await Promise.all([page.waitForResponse(r=>r.status()===status && new URL(r.url()).pathname===path),page.locator(saveButton).click()]);
      await response.finished();
      await page.evaluate(stable);
      issues.push(...await refusalWords(page,conflictLine,screen+"-"+status),...await feedbackLine(page,conflictLine,screen+"-"+status));
    }
    check(!issues.length,"Outline rename conflict",issues);
  } finally { stage.hook.gate=null; await page.context().close(); }
}

// The live count stays in the notice until Save opens the question window.
async function liveLook(page:Page,screen:string,prompt?:Locator) {
  const notice=prompt ?? page.locator("[data-insp-live-notice]:visible");
  const read=()=>notice.evaluate((box:any)=>{
    const css=(e:any)=>e.ownerDocument.defaultView.getComputedStyle(e);
    const errors:string[]=[], s=css(box), label=css(box.querySelector("[data-insp-live-text]"));
    const navy="rgb(27, 58, 92)", white="rgb(255, 255, 255)", amber="rgb(138, 90, 0)";
    // T343.1 asks in T229.1's white dialog. The idle notice is still amber.
    const dialog=box.matches("dialog.studio-confirm");
    if (s.backgroundColor!==(dialog ? white : "rgb(251, 241, 220)") || s.borderRadius!==(dialog ? "9px" : "8px") ||
        s.fontSize!=="11.5px" || label.fontSize!=="11.5px" || s.color!==(dialog ? "rgb(26, 31, 54)" : amber) ||
        label.color!==(dialog ? "rgb(42, 93, 147)" : amber) || dialog && label.fontWeight!=="600")
      errors.push("Live notice "+JSON.stringify([s.backgroundColor,s.borderRadius,s.fontSize,s.color,label.color,label.fontSize]));
    for (const button of box.querySelectorAll("button:not([data-insp-live-text])")) {
      if (!button.checkVisibility() || !button.getBoundingClientRect().height) continue;
      const b=css(button), primary=button.matches("[data-insp-save-all]");
      if (b.fontSize!=="11.5px" || b.fontWeight!=="600" || b.borderRadius!=="7px" || b.padding!=="5px 12px" ||
          b.borderColor!==(primary && !dialog ? navy : "rgb(228, 232, 239)") || b.borderWidth!=="1px" || b.borderStyle!=="solid" ||
          b.backgroundColor!==(primary ? navy : white) || b.color!==(primary ? white : navy))
        errors.push("Live button "+JSON.stringify([button.innerText,b.font,b.border,b.padding,b.borderRadius,b.backgroundColor,b.color]));
    }
    return errors;
  });
  const issues=await plant(page,notice,"Look",screen+" live notice",{css:"border-radius:2px;background:#fff"},read);
  const primary=notice.locator("[data-insp-save-all]:visible");
  if (await primary.isVisible()) {
    issues.push(...await plant(page,primary,"Look",screen+" wrong Save for all line",
      {css:prompt ? "border-color:#1B3A5C" : "border-color:#E4E8EF"},read));
    // Let the restored border finish its transition before measuring again.
    await primary.evaluate(async (b:any)=>{ await Promise.allSettled(b.getAnimations().map((a:any)=>a.finished)); });
  }
  const button=notice.locator("button:not([data-insp-live-text]):visible").first();
  if (await button.isVisible())
    issues.push(...await plant(page,button,"Look",screen+" live button",{css:"padding:4px 7px"},read));
  return issues;
}

async function liveMessage(page:Page,funnel:string,screen:string) {
  // T343.1 puts the names behind the count, above the three dialog actions.
  const prompt=page.getByRole("dialog",{name:"Save for every funnel?",exact:true});
  const count=prompt.locator("[data-insp-live-text]");
  const cancel=prompt.locator("[data-insp-save-cancel]");
  await count.click();
  const read=()=>prompt.evaluate((box:any,funnel)=>{
    const doc=box.ownerDocument, win=doc.defaultView;
    const rect=box.querySelector("[data-insp-save-cancel]").getBoundingClientRect();
    const bounds=box.getBoundingClientRect();
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height;
    const errors:string[]=[];
    const count=box.querySelector("[data-insp-live-text]");
    const names=[...count.nextElementSibling.children].filter(visible);
    const label=names[0];
    if (count.getAttribute("aria-expanded")!=="true" || names.length!==1 || label?.innerText.trim()!==funnel)
      errors.push("Words missing affected funnel "+JSON.stringify({funnel,text:box.innerText}));
    const lines:any[]=[];
    if (label) {
      const line=label.closest("[role=status],[role=alert],[data-insp-save-status],p") ?? label;
      const nodes=doc.createTreeWalker(line,4);
      const range=doc.createRange();
      while (nodes.nextNode()) {
        const n=nodes.currentNode, el=n.parentElement;
        if (!n.data.trim() || !visible(el) || el.closest("button,script,style,option,select")) continue;
        range.selectNodeContents(n);
        lines.push(...[...range.getClientRects()].filter(b=>b.width && b.height));
        for (let i=0;i<n.length;i++) {
          if (!n.data[i].trim()) continue;
          range.setStart(n,i); range.setEnd(n,i+1);
          const r=range.getBoundingClientRect(), hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          if (r.left<0 || r.right>win.innerWidth || r.top<0 || r.bottom>win.innerHeight || !hit ||
              !(hit===el || el.contains(hit) || hit.contains(el)) ||
              Math.min(r.bottom,rect.bottom)>Math.max(r.top,rect.top) && Math.min(r.right,rect.right)>Math.max(r.left,rect.left)) {
            errors.push("Phone and computer covered live message "+JSON.stringify({word:n.data,at:i,r,rect,hit:hit?.tagName}));
            break;
          }
        }
      }
      if (!lines.length || lines.some(l=>l.bottom>rect.top+.1 || l.top<count.getBoundingClientRect().bottom-.1 ||
          l.left<bounds.left || l.right>bounds.right))
        errors.push("Phone and computer live confirmation must leave the line above it clear "+JSON.stringify({rect,lines}));
    }
    const target=lines[0] ?? rect;
    return {errors,move:[target.left-rect.left,target.top-rect.top]};
  },funnel);
  const rows=()=>prompt.evaluate((box:any)=>{
    const win=box.ownerDocument.defaultView, r=box.getBoundingClientRect();
    const rect=(e:any)=>e.getBoundingClientRect().toJSON();
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).height;
    const buttons=[...box.querySelectorAll("button")].filter(visible);
    const label=box.querySelector("[data-insp-live-text]");
    const actions=buttons.filter(b=>b!==label).map(b=>({word:b.innerText.trim(),...rect(b)})).sort((a,b)=>a.left-b.left);
    const errors:string[]=[];
    const top=actions[0]?.top;
    if (actions.map(a=>a.word).join("|")!=="Cancel|Edit a copy|Save for all" ||
        actions.some((a,i)=>Math.abs(a.top-top)>=1 || a.left<Math.max(0,r.left)-1 || a.right>Math.min(win.innerWidth,r.right)+1 ||
          a.bottom>Math.min(win.innerHeight,r.bottom)+1 || i>0 && actions[i-1].right>a.left))
      errors.push("Phone and computer live Save needs one ordered row "+JSON.stringify({actions,r}));
    const caption=label && visible(label) && {text:label.innerText.trim(),...rect(label)};
    const before=win.getComputedStyle(box,"::before");
    const questions=[...box.querySelectorAll("*")].filter(e=>visible(e) && e.innerText?.trim().endsWith("?"));
    const first=questions.at(-1);
    const question=first ? {text:first.innerText, ...rect(first)} : {text:before.content, bottom:r.top};
    if (caption?.text!=="Used in 1 live funnel" || caption.bottom>top+1 || question.text!=="Save for every funnel?" ||
        question.bottom>caption.top+1 || (!first && (before.display==="none" || before.visibility==="hidden" ||
          caption.top-r.top<parseFloat(before.fontSize))))
      errors.push("Layout live Save question then usage then actions "+JSON.stringify({question,caption,actions,r}));
    return errors;
  });
  const {move}=await read();
  const issues=await plant(page,cancel,"Phone and computer",screen+" action over funnel name",
    {css:"translate:"+move[0]+"px "+move[1]+"px"},async()=>(await read()).errors);
  issues.push(...await plant(page,prompt.locator("[data-insp-save-cancel]"),"Phone and computer",screen+" Cancel on another line",
    {css:"position:relative;top:36px"},rows));
  issues.push(...await plant(page,prompt.locator("[data-insp-live-text]"),"Layout",screen+" live count on the button row",
    {css:"position:relative;top:75px"},rows));
  return [...issues,...await liveLook(page,screen,prompt)];
}

async function mappingOffer(stage:Stage,name:string,key="town") {
  const offer=await stage.send("POST","/offers",{offer_name:name,activity:"quote_funnel",vertical:"finance",
    placements:["default"],offer_type:"cpl",conversion_tracking_method:"s2s_postback",calls_provider_api:false,
    bid_source:"static",cap_enabled:false});
  const target="data."+key;
  await stage.send("POST","/offers/"+offer.id+"/payload-schemas",{schema_json:{version:1,root:{type:"object",children:[
    {path:target,name:key,type:"string",source:"answer",internal_field:key,required:true}
  ]}}});
  return {offer,target};
}

// The inspector keeps its select as the value owner even when a joined
// bar replaces it. The buttons follow the option order.
async function panelChoice(list:Locator,pick?:string|{label:string}) {
  const bar=list.locator("xpath=following-sibling::*[1][@data-choice-bar]");
  await list.or(bar).filter({visible:true}).first().waitFor();
  const option=await list.evaluate((el:any,pick)=>{
    const at=pick===undefined ? el.selectedIndex : [...el.options].findIndex(o=>
      typeof pick==="string" ? o.value===pick : o.label===pick.label);
    const item=el.options[at];
    return item && {at,value:String(item.value),label:String(item.label).trim()};
  },pick);
  check(option,"Panel option is present",{pick,options:await list.allTextContents()});
  if (await bar.isVisible()) {
    const button=bar.getByRole("button").nth(option.at);
    check((await button.innerText()).trim()===option.label,"Visible choice matches its option",option);
    if (pick!==undefined) await button.click();
    else check(await button.getAttribute("aria-pressed")==="true","Selected choice on the bar",option);
  } else if (pick!==undefined) await list.selectOption({value:option.value});
  check(await list.inputValue()===option.value,"Panel keeps the selected value",option);
  return option.value;
}

async function mappingPicker(page:Page,offer:Obj,key="town") {
  await page.locator('[data-outline-qid="'+key+'"] > [data-outline-row]').click();
  const entry=key==="town" ? "part-free-text" : "part-car";
  const section=page.locator('[data-insp-entry="'+entry+'"]:visible').first();
  await section.waitFor();
  const action=section.locator('[data-insp-tab-btn="Action"]:visible').first();
  if (await action.isVisible()) await action.click();
  const picker=section.locator('select[data-inspector-quickmap="'+offer.id+'"][data-quickmap-key="'+key+'"]').first();
  const control=section.locator('[data-insp-control$="/where-the-answer-goes"]').first();
  for (const at of [control,picker]) {
    if (at===picker) await picker.waitFor({state:"attached"});
    const folds=at.locator("xpath=ancestor::details[not(@open)]");
    for (let i=0;i<6 && await folds.count();i++) await folds.first().locator("xpath=./summary").click();
  }
  await panelChoice(picker);
  return picker;
}

// The ordinary stage has no vehicle snapshot. Supply a tiny local make
// list so the question and its Send as control use the real vehicle path.
async function vehicleName(lake:Lake) {
  const {stage}=lake, key="vehicle_make", screen="section-layers-vehicle-name";
  const {offer,target}=await mappingOffer(stage,"Car make",key);
  const media=stage.env.MEDIA, snapshot="2026-10-05";
  const files=new Map<string,Obj>([
    ["vehicles/live.json",{snapshot}],
    ["vehicles/"+snapshot+"/makes.json",{snapshot,makes:[
      {make_id:448,name:"Hill",slug:"hill"},{make_id:474,name:"Valley",slug:"valley"}
    ]}]
  ]);
  resetVehicleStoreMemo();
  stage.env.MEDIA={...media,get:async (path:string)=>files.has(path) ?
    {text:async()=>JSON.stringify(files.get(path)),httpEtag:'"lake"'} : null} as unknown as typeof media;
  let page:Tab|undefined;
  try {
    const id=await stage.section("Car make",[
      {type:"ButtonAnswerGroup",question_id:key,question_key:key,internal_field:key,answer_type:"enum",
        choices:["Hill","Valley"].map(label=>({label,value:label.toLowerCase(),analytics_id:label.toLowerCase()})),
        props:{choice_source:"vehicle",vehicle_asks:"make",vehicle_featured_makes:[448,474]}},go_on()
    ],{answer_maps:[{question_id:key,offer_id:offer.id,offer_payload_field_path:target,provider_expected_type:"string",send_as:"id"}]});
    const path=sectionPath(id);
    const read=async()=>(await stage.send("GET","/sections/"+id)).answer_maps as Obj[];
    const before=await read();
    check(before.length===1 && before[0]?.send_as==="id","Vehicle starts at ID",before);
    const current=await privateEditor(lake,id);
    page=current.page;
    await page.goto(editSection(id));
    await waitForUsage(page);
    const open=async()=>{
      const picker=await mappingPicker(current.page,offer,key);
      check(await picker.inputValue()===target,"Vehicle field",await picker.innerText());
      const buttons=current.page.locator('[data-quickmap-sendas][data-quickmap-offer="'+offer.id+'"]');
      const folds=buttons.first().locator("xpath=ancestor::details[not(@open)]");
      for (let i=0;i<6 && await folds.count();i++) await folds.first().locator("xpath=./summary").click();
      return buttons;
    };
    const buttons=await open();
    const choice=(value:string)=>buttons.and(current.page.locator('[data-quickmap-sendas="'+value+'"]:visible')).first();
    check(await choice("id").getAttribute("aria-pressed")==="true","ID is picked",await buttons.allInnerTexts());
    await choice("name").click();
    await page.evaluate(stable);
    const replies:{status:number;sent:Obj;received:Obj}[]=[];
    stage.hook.beforeReply=async(write,reply)=>{
      if (write.path!==path || write.method!=="PATCH") return;
      replies.push({status:reply.status,sent:JSON.parse(write.body),received:await reply.json() as Obj});
    };
    const loaded=page.waitForEvent("load").then(()=>true,()=>false);
    await page.locator(saveButton).click();
    const reloaded=await loaded;
    if (reloaded) await waitForUsage(page);
    const issues:unknown[]=await savedFeedback(page,screen);
    issues.push(...await statePicture(page,screen));
    const after=await read();
    const sent=replies[0]?.sent.answer_maps, returned=replies[0]?.received.answer_maps;
    const same=(maps:Obj[])=>maps?.length===1 && maps[0]?.question_id===key && maps[0].offer_id===offer.id &&
      maps[0].offer_payload_field_path===target;
    if (replies.length!==1 || replies[0]?.status!==200 || !same(sent) || ![undefined,null,""].includes(sent[0].send_as) ||
        !same(returned) || returned[0].send_as!==null || !same(after) || after[0]!.send_as!==null ||
        !await page.locator(saveButton).isDisabled() || (await page.locator("body").innerText()).includes("Save not confirmed"))
      issues.push({rule:"Vehicle Name must be confirmed with the same mapping",replies,before,after});
    if (reloaded) {
      await open();
      if (await choice("name").getAttribute("aria-pressed")!=="true")
        issues.push({rule:"Name remains selected on reload",buttons:await buttons.allInnerTexts()});
    }
    check(!issues.length,"Vehicle mapping ID to Name",issues);
  } finally {
    delete stage.hook.beforeReply;
    stage.env.MEDIA=media;
    resetVehicleStoreMemo();
    await page?.context().close();
  }
}

async function mappingRecovery(lake:Lake,kind:"content-conflict"|"content-only-conflict"|"rename-conflict"|"rename-only-conflict"|"rename"|"mapping"|"name-only-conflict"|"saves-to") {
  const {stage}=lake, conflict=kind.endsWith("-conflict"), only=kind.includes("-only-"), rename=kind.startsWith("rename");
  const ownMap=kind==="mapping", savesTo=kind==="saves-to", draftName=kind==="name-only-conflict", target="data.town";
  const mine=ownMap || savesTo || (conflict && !draftName) ? (await mappingOffer(stage,"Inlet "+kind)).offer : null;
  const theirs=conflict ? (await mappingOffer(stage,"Cove "+kind)).offer : null;
  const id=await stage.section("Town "+kind,[
    text("note","Lake shore"),
    {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
    go_on()
  ],savesTo ? {answer_maps:[{question_id:"town",offer_id:mine!.id,offer_payload_field_path:target,provider_expected_type:"string"}]} : {});
  const {page}=await privateEditor(lake,id);
  const path=sectionPath(id), screen=kind==="content-conflict" ? "section-layers-lost-mapping" : "section-layers-lost-"+kind;
  const writes:Obj[]=[], issues:unknown[]=[];
  const snapshot=async()=>{
    const section=await stage.send("GET","/sections/"+id);
    return {offers:section.available_offers,maps:section.answer_maps,content:stored(stage,id)};
  };
  const initial=await snapshot();
  const mapped=(maps:Obj[],offer:Obj)=>maps.length===1 && maps[0]!==undefined && maps[0].offer_id===offer.id &&
    maps[0].offer_payload_field_path===target && maps[0].question_id==="town";
  const select=async(tab:Page,offer:Obj)=>{
    const picker=await mappingPicker(tab,offer);
    check(await picker.inputValue()==="","Empty Town mapping",await picker.innerText());
    await panelChoice(picker,target);
    await tab.evaluate(stable);
    return picker;
  };
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const name="Lake edge";
    if (rename) await renameNote(page,name);
    else if (savesTo) {
      await page.locator('[data-outline-qid="town"] > [data-outline-row]').click();
      const field=page.locator('[data-insp-entry="part-free-text"]:visible [data-insp-control$="/save-the-answer-as"] input').first();
      await field.waitFor({state:"attached"});
      await openParents(field);
      await field.fill("city");
      await field.press("Tab");
    }
    else if (ownMap) await select(page,mine!);
    else {
      await page.locator('[data-outline-qid="note"] > [data-outline-row]').click();
      const field=page.locator('[data-insp-control="part-text/content/text"] :is(textarea,input):visible').first();
      await field.fill("Into the hills");
      await field.press("Tab");
    }
    await page.evaluate(stable);
    let committed=0;
    const verifyRecovery=watchPatch(page,path);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()!=="PATCH") return route.fallback();
      writes.push(req.postDataJSON());
      if (writes.length>1) return route.fallback();
      const reply=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
      committed=reply.status;
      await route.abort("failed");
    });
    const save=page.locator(saveButton);
    const lost=page.waitForEvent("requestfailed",{predicate:r=>r.method()==="PATCH" && new URL(r.url()).pathname===path});
    await save.click();
    await lost;
    const message="Save not confirmed. Try again.";
    issues.push(...await refusalWords(page,message,screen),...await feedbackLine(page,message,screen));
    const first=await snapshot();
    if (savesTo) {
      check(committed===200 && writes[0]?.content_json && !("answer_maps" in writes[0]) &&
        initial.maps[0].internal_field==="town" && first.maps[0].internal_field==="city","Server renamed Town's mapping",{initial,first,writes});
      await enterName(page,name);
      await Promise.all([page.waitForEvent("load"),save.click()]);
      await waitForUsage(page);
      verifyRecovery("stored",{body:{section_name:name},status:200});
      issues.push(...await savedFeedback(page,screen+"-retry"));
      check(writes.length===2 && isDeepStrictEqual(writes[1],{section_name:name}) && savedName(stage,id)===name &&
        isDeepStrictEqual(first,await snapshot()) && !issues.length,"Name follows confirmed Saves to rename",{writes,issues});
      return;
    }
    const note=first.content.components[0].props;
    const expected=ownMap ? mapped(writes[0]?.answer_maps ?? [],mine!) && mapped(first.maps,mine!) :
      writes[0]?.content_json && !("answer_maps" in writes[0]) && !first.maps.length &&
      JSON.stringify(first.offers)===JSON.stringify(initial.offers) &&
      (rename ? note.dyn?.name===name && note.text==="Lake shore" : note.text==="Into the hills");
    check(committed===200 && expected,"Lost "+kind+" reached storage",{committed,initial,first,writes});
    issues.push(...await statePicture(page,screen+"-uncertain"));
    if (!conflict) {
      const loaded=page.waitForEvent("load").then(()=>true,()=>false);
      await save.click();
      if (await loaded) await waitForUsage(page);
      issues.push(...await savedFeedback(page,screen),...await statePicture(page,screen));
      const after=await snapshot();
      // T366.1 After 1: stored mapping metadata does not require a second write.
      if (ownMap) {
        check(!isDeepStrictEqual(writes[0]?.answer_maps,first.maps),"Mapping read includes stored metadata",first);
      }
      verifyRecovery("stored");
      if (writes.length!==1 || JSON.stringify(first)!==JSON.stringify(after) ||
          !await save.isDisabled() || (await page.locator("body").innerText()).includes(conflictLine))
        issues.push({rule:"Confirm own "+kind+" without another change",writes,first,after});
      check(!issues.length,"Lost "+kind,issues);
      return;
    }
    if (draftName) await enterName(page,name);
    const picker=draftName ? page.locator(nameField) : await select(page,mine!);
    const other=(await privateEditor(lake,id)).page;
    try {
      await other.goto(editSection(id));
      await waitForUsage(other);
      // A mapping alone leaves the original content intact. The read confirms
      // it but must never lend the other window's revision to our draft.
      if (!only) await renameNote(other,"Another window");
      await select(other,theirs!);
      await Promise.all([other.waitForEvent("load"),other.locator(saveButton).click()]);
      await waitForUsage(other);
      issues.push(...await savedFeedback(other,screen+"-other"));
    } finally { await other.context().close(); }
    const before=await snapshot();
    const expectedTree=structuredClone(first.content);
    if (!only) expectedTree.components[0].props.dyn={...note.dyn,name:"Another window"};
    check(mapped(before.maps,theirs!) && isDeepStrictEqual(before.content,expectedTree),
      "Second window changes only the mapping and outline name",{first,before});
    await save.click();
    issues.push(...await refusalWords(page,conflictLine,screen),...await feedbackLine(page,conflictLine,screen));
    issues.push(...await statePicture(page,screen));
    const after=await snapshot();
    const draft=await picker.inputValue({timeout:1500}).catch(()=>null);
    const dirty=await page.locator('[data-studio-dirty-indicator][data-dirty=true]').count();
    // T366.1 After 3: the conflict is determined by reading, without a replay.
    verifyRecovery(only ? "stored" : "changed");
    if (writes.length!==1 || JSON.stringify(before)!==JSON.stringify(after) || draft!==(draftName ? name : target) || !dirty ||
        !await save.isEnabled() || await page.getByText("Saved.",{exact:true}).first().isVisible())
      issues.push({rule:"Mapping conflict must preserve both drafts and stop recovery",writes,before,after,draft,dirty});
    if (only && await save.isEnabled()) { // the next press is refused the same way
      await save.click();
      issues.push(...await refusalWords(page,conflictLine,screen));
      const last=await snapshot();
      verifyRecovery("stored");
      if (writes.length!==1 || JSON.stringify(before)!==JSON.stringify(last)) issues.push({rule:"A further Save must not write either",writes,before,last});
    }
    check(!issues.length,"Lost "+kind+" and competing mapping",issues);
  } finally { await page.context().close(); }
}

// Create an ordinary mapping from the question's picker. Nothing is
// pre-mapped and neither the PATCH nor its acknowledgement is rewritten.
async function offerMapping(lake:Lake) {
  const {stage}=lake;
  const {offer,target}=await mappingOffer(stage,"Lake offer");
  const id=await stage.section("Lake mapping",[
    {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
    go_on()
  ]);
  const {page}=await privateEditor(lake,id);
  const screen="section-layers-save-offer-map", path=sectionPath(id);
  const replies:{status:number;sent:Obj;received:Obj}[]=[];
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const picker=await mappingPicker(page,offer);
    check(await picker.inputValue()==="","Mapping must start empty",await picker.innerText());
    await panelChoice(picker,target);
    await page.evaluate(stable);
    stage.hook.beforeReply=async(write,reply)=>{
      if (write.path!==path || write.method!=="PATCH") return;
      replies.push({status:reply.status,sent:JSON.parse(write.body),received:await reply.json() as Obj});
    };
    const loaded=page.waitForEvent("load").then(()=>true,()=>false);
    await page.locator(saveButton).click();
    if (await loaded) await waitForUsage(page);
    const issues:unknown[]=await savedFeedback(page,screen);
    issues.push(...await statePicture(page,screen));
    const storedRows=stage.db.prepare(`SELECT question_id, offer_id, offer_payload_field_path, send_as
      FROM leadgen_section_answer_maps WHERE section_id=(SELECT id FROM leadgen_sections WHERE public_id=?)`).all(id) as Obj[];
    const sent=replies[0]?.sent.answer_maps, returned=replies[0]?.received.answer_maps;
    const matches=(rows:Obj[]|undefined)=>rows?.length===1 && rows[0]?.question_id==="town" &&
      rows[0].offer_id===offer.id && rows[0].offer_payload_field_path===target;
    if (replies.length!==1 || replies[0]?.status!==200 || !matches(sent) || "send_as" in sent[0] ||
        !matches(returned) || returned[0].send_as!==null || !matches(storedRows) || storedRows[0]?.send_as!==null ||
        !await page.locator(saveButton).isDisabled() || (await page.locator("body").innerText()).includes("Save not confirmed"))
      issues.push({rule:"Save one offer mapping with server default send_as null",replies,storedRows});
    check(!issues.length,"Mapping Save",issues);
  } finally { delete stage.hook.beforeReply; await page.context().close(); }
}

// Leave the surface which started the request. The attempted Save must
// still explain a failure and offer Retry in the bar, with the edit intact.
async function saveDuringUsage(lake:Lake,source:"Add"|"Used in") {
  const {stage}=lake, add=source==="Add";
  const original=add ? "Lake before Card" : "Lake before list", draft=original+" edit";
  const id=await sampleSection(stage,original), path=sectionPath(id);
  const current=await privateEditor(lake,id), {page}=current;
  const screen="section-layers-save-usage-"+(add ? "card" : "list");
  const pattern="**"+path+"/usage*";
  const message="Usage not loaded. Try again.";
  const save=page.locator(saveButton);
  let release!:()=>void, retrying=false;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await enterName(page,draft);
    const {pressUsage,dismiss,list}=usageControls(page);
    const tile=add ? await refusalTile(current,"Card") : null;
    await page.route(pattern,async route=>{
      if (retrying) return route.fallback();
      await hold;
      await route.fulfill({status:503,json:{error:serverWords}}).catch(()=>{});
    });
    const pending=page.waitForRequest(pattern).catch(()=>null);
    if (tile) await tile.click();
    else await pressUsage();
    const request=await pending;
    check(request,"Refresh must start before Save",{source,body:await page.locator("body").innerText()});
    if (add) await page.locator('[data-rail-tab="layers"]').click();
    else {
      await dismiss();
      await list.waitFor({state:"hidden"});
    }
    const writes=()=>page.sent.filter(w=>w.path===path && w.method==="PATCH");
    await save.click();
    await page.evaluate(stable);
    check(!writes().length,"Save wrote during usage refresh",writes());
    release();
    const response=await request.response();
    await response?.finished();
    const issues:unknown[]=await refusalWords(page,message,screen);
    issues.push(...await statePicture(page,screen),...await feedbackLine(page,message,screen));
    const retry=page.locator(menuAction).filter({visible:true,hasText:/^\s*Retry\s*$/});
    const measure=async()=>{
      if (await retry.count()!==1) return ["Controls missing unique usage Retry "+await page.locator("body").innerText()];
      const button=await retry.boundingBox(), layers=await page.locator(selectors.list).boundingBox();
      const bar=await save.boundingBox();
      return button && bar && layers && button.y>=bar.y+bar.height-1 && button.y+button.height<=layers.y+1 &&
        await retry.isEnabled() ? [] : ["Controls Retry outside feedback line "+JSON.stringify({button,bar,layers})];
    };
    issues.push(...await plant(page,retry.first(),"Controls",screen+" missing Retry",{css:"display:none"},measure));
    const name=await page.locator(nameField).inputValue();
    if (response?.status()!==503 || writes().length || savedName(stage,id)!==original || name!==draft ||
        await page.locator(liveView.root).isVisible() || Object.values(await layerKinds(page)).includes("Card"))
      issues.push({rule:"Failed usage must leave the draft unsaved and unchanged",source,status:response?.status(),name,writes:writes()});
    if (await retry.count()===1 && await retry.isEnabled()) {
      retrying=true;
      const success=page.waitForResponse(r=>r.ok() && new URL(r.url()).pathname===path+"/usage").catch(()=>null);
      await retry.click();
      const refreshed=await success;
      await refreshed?.finished();
      await page.evaluate(stable);
      const text=await page.locator("body").innerText();
      if (!refreshed || text.includes(message) || text.includes("ServerPrivate") || await page.locator(nameField).inputValue()!==draft)
        issues.push({rule:"Usage Retry must clear the refusal and keep the edit",status:refreshed?.status(),text});
      await picture(page,screen+"-retry");
    }
    check(!issues.length,"Save during usage from "+source,issues);
  } finally { release(); await page.context().close(); }
}

// Observe the very first drawing before goto resolves. The initial srcdoc
// and the server repaint can have different page roots. Neither the white
// iframe nor the document body's minimum height proves the page fills it.
function watchCanvasFill({frame,phone,ground}:{frame:string;phone:string;ground:string}) {
  const w=globalThis as any;
  if (w!==w.top) return;
  const samples:Record<string,{first:Obj;later?:Obj}>={};
  const read=()=>{
    const pane=w.document.querySelector(phone), f=w.document.querySelector(frame);
    const doc=f?.contentDocument, root=doc?.querySelector(ground);
    if (!pane || !root || !f.offsetWidth || !pane.clientHeight || !root.checkVisibility() ||
        !root.querySelector('[data-question-id="note"]') || !root.querySelector('[data-question-id="next"]')) return;
    const device=pane.dataset.device;
    if (!device || device!==f.dataset.canvasFrameViewport) return;
    const r=f.getBoundingClientRect(), scale=r.width/f.offsetWidth;
    const page=root.getBoundingClientRect(), port=pane.getBoundingClientRect();
    if (!scale || !page.height || !page.width) return;
    const style=doc.defaultView.getComputedStyle(root);
    const top=port.top+pane.clientTop;
    return {
      device,height:w.innerHeight,at:w.performance.now(),long:!!root.querySelector('[data-question-id="tall"]'),
      root:root.id || root.className,color:style.backgroundColor,image:style.backgroundImage,
      scale,screen:pane.clientHeight,page:page.height,
      bottom:r.top-top+(f.clientTop+page.bottom)*scale,frameBottom:r.bottom-top,
    };
  };
  w.lakeFill={read,samples};
  const tick=()=>{
    const value=read();
    if (value && !value.long) {
      const key=value.device+"-"+value.height, sample=samples[key];
      if (!sample) samples[key]={first:value};
      else if (!sample.later && value.at-sample.first.at>=2000) sample.later=value;
    }
    w.requestAnimationFrame(tick);
  };
  w.requestAnimationFrame(tick);
}

async function canvasFill(lake:Lake) {
  const {stage,width}=lake;
  const short:[Obj,Obj]=[text("note","Lake shore"),go_on("next")];
  const settings={activity:"Sample",vertical:"Sample"};
  const small=await stage.section("Short shore",short,settings);
  const tall=await stage.section("Long shore",[short[0],{
    type:"Stack",question_id:"tall",children:Array.from({length:5},(_,i)=>({
      type:"ImageBlock",question_id:"sun"+i,props:{source:"media",logoMediaId:lake.sun,alt:"Sun"}
    }))
  },short[1]],settings);
  const ground="#lg-studio-canvas-render > :is(.lg-preview,#lg-funnel-root)";
  const issues:string[]=[];
  for (const device of ["mobile","desktop"] as const) {
    const {page}=await privateEditor(lake,small);
    const label=device==="mobile" ? "phone" : "desktop";
    const screen="canvas-phone-fill-"+label;
    const frame=page.frameLocator(selectors.frame);
    const open=async(id:string)=>{
      await page.goto(editSection(id));
      const button=page.locator('[data-canvas-switch="'+device+'"]');
      if (await button.getAttribute("aria-pressed")!=="true") await button.click();
      await page.locator(selectors.phone+'[data-device="'+device+'"]').waitFor();
    };
    const measure=(value:Obj|undefined,phase:string)=>{
      if (!value || value.device!==device || value.long || value.screen<=0 ||
          Math.min(value.bottom,value.frameBottom)<value.screen-1 ||
          (value.color==="rgba(0, 0, 0, 0)" && value.image==="none"))
        return ["Canvas page ground short "+JSON.stringify({device,phase,value})];
      return [];
    };
    const observe=async(height:number,phase:string)=>{
      const key=device+"-"+height;
      await page.waitForFunction(k=>(globalThis as any).lakeFill.samples[k]?.later,key,{timeout:7000});
      const pair=await page.evaluate(k=>(globalThis as any).lakeFill.samples[k],key);
      issues.push(...measure(pair.first,phase+" first"),...measure(pair.later,phase+" after 2 s"));
      await page.locator(selectors.phone).scrollIntoViewIfNeeded();
      if (phase==="after-delete") await picture(page,screen+"-"+phase);
      else if (height===(width===390 ? 844 : 900)) await picture(page,screen);
    };
    try {
      await page.addInitScript(watchCanvasFill,{frame:selectors.frame,phone:selectors.phone,ground});
      await open(small);
      for (const height of width===390 ? [844,900,1000,800] : [900,1000,800]) {
        if (page.viewportSize()!.height!==height) await page.setViewportSize({width,height});
        await observe(height,"height-"+height);
      }
      const live=async()=>measure(await page.evaluate(()=>(globalThis as any).lakeFill.read()),"current");
      issues.push(...await plant(page,frame.locator(ground),"Canvas",screen+" page shrunk inside white frame",
        {css:"transform-origin:top;transform:scaleY(.1)"},live));

      await open(tall);
      await page.waitForFunction(({frame,phone})=>{
        const doc=(globalThis as any).document, pane=doc.querySelector(phone);
        const images=doc.querySelector(frame)?.contentDocument?.querySelectorAll('[data-question-id="tall"] img');
        return images?.length>=5 && [...images].every(img=>img.complete && img.naturalWidth) &&
          pane.scrollHeight>pane.clientHeight+1;
      },{frame:selectors.frame,phone:selectors.phone});
      const pane=page.locator(selectors.phone);
      await pane.evaluate((el:any)=>{el.scrollTop=el.scrollHeight;});
      await page.evaluate(stable);
      const scroll=await pane.evaluate((el:any)=>({top:el.scrollTop,height:el.scrollHeight,screen:el.clientHeight}));
      if (scroll.top<=0) issues.push("Canvas long page cannot scroll "+JSON.stringify(scroll));
      await pane.scrollIntoViewIfNeeded();
      await picture(page,screen+"-long");
      await pane.evaluate((el:any)=>{el.scrollTop=0;});
      const row=page.locator('[data-outline-qid="tall"] > [data-outline-row]');
      await row.click();
      await row.and(page.locator('[aria-pressed="true"]')).waitFor();
      await row.press("Delete");
      await row.waitFor({state:"detached"});
      await frame.locator('[data-question-id="tall"]').waitFor({state:"detached"});
      await observe(800,"after-delete");
      issues.push(...await live());
    } finally { await page.context().close(); }
  }
  check(!issues.length,"Canvas page background",issues);
}

async function liveSeparator(lake:Lake) {
  const {page}=await privateEditor(lake,lake.id);
  const screen="section-layers-live-separator", pattern="**"+sectionPath(lake.id)+"/usage*";
  const notice=page.locator("[data-insp-live-notice]");
  const label=notice.locator("[data-insp-live-text]"), copy=notice.locator("[data-insp-edit-copy]");
  const read=async(loaded:boolean)=>{
    const state=await notice.evaluate((el:any)=>{
      const win=el.ownerDocument.defaultView;
      const visible=(node:any)=>node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        node.getBoundingClientRect().height>0;
      const generated:string[]=[];
      for (const node of [el,...el.querySelectorAll("*")]) {
        if (!visible(node)) continue;
        for (const side of ["::before","::after"]) {
          const style=win.getComputedStyle(node,side);
          if (style.display!=="none" && style.visibility==="visible" && style.opacity!=="0" && style.content.includes("·"))
            generated.push(style.content);
        }
      }
      const button=el.querySelector("[data-insp-edit-copy]");
      const text=visible(el) ? el.innerText : "";
      return {text,generated,dots:([text,...generated].join("").match(/·/g) || []).length,
        copy:visible(button) ? button.innerText.trim() : ""};
    });
    return state.dots===(loaded ? 1 : 0) && state.copy===(loaded ? "Edit a copy" : "") &&
      (!loaded || state.text.includes("Used in 1 live funnel")) ? [] :
      ["Words live separator and Edit a copy must appear together "+JSON.stringify({loaded,state})];
  };
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  try {
    await page.goto(editSection(lake.id));
    await waitForUsage(page);
    await copy.waitFor();
    const issues=[...await read(true),...await liveLook(page,screen)];
    const {pressUsage,dismiss,list}=usageControls(page);
    await page.route(pattern,async route=>{ await held; await route.fallback(); });
    const pending=page.waitForRequest(pattern);
    await pressUsage();
    const request=await pending;
    await dismiss();
    await list.waitFor({state:"hidden"});
    await page.evaluate(stable);
    if (await notice.isVisible()) await notice.scrollIntoViewIfNeeded();
    await picture(page,screen+"-waiting");
    issues.push(...await read(false));
    if (await notice.isVisible()) issues.push(...await liveLook(page,screen+"-waiting"));
    if (await label.isVisible())
      issues.push(...await plant(page,label,"Words",screen+" stranded dot",{text:"Used in 1 live funnel ·"},()=>read(false)));
    release();
    const response=await request.response();
    check(response?.ok(),"Live usage refresh",response?.status());
    await copy.waitFor();
    await notice.scrollIntoViewIfNeeded();
    await picture(page,screen+"-ready");
    issues.push(...await liveLook(page,screen+"-refreshed"));
    issues.push(...await plant(page,copy,"Words",screen+" missing Edit a copy",{css:"display:none"},()=>read(true)));
    check(!issues.length,"Live separator",issues);
  } finally { release(); await page.context().close(); }
}

type CreationField="plain"|"display_mode"|"continue_timing"|"subheadline_text";
async function changeCreationField(page:Page,field:CreationField,reset:boolean) {
  const panel=page.locator('[data-insp-entry="section-settings"]:visible').first();
  const tab=field==="continue_timing" ? "Timing" : "Content";
  if (!await panel.isVisible()) await page.locator(selectors.section).first().click();
  const button=panel.locator('[data-insp-tab-btn="'+tab+'"]');
  if (await button.isVisible() && await button.getAttribute("aria-selected")!=="true") await button.click();
  const reveal=async(control:Locator)=>{
    await control.waitFor({state:"attached"});
    const folded=control.locator("xpath=ancestor::details[not(@open)]");
    for (let i=0;i<6 && await folded.count();i++) await folded.first().locator("xpath=./summary").click();
  };
  if (field==="display_mode") {
    const row=panel.locator('[data-insp-control="screen-settings/look/show-as"]').first();
    await reveal(row);
    const choice=reset ? "A screen" : "A pop-up";
    await row.getByRole("button",{name:choice,exact:true}).click();
  } else if (field==="continue_timing") {
    // Move on keeps its radios when the labels fit. Otherwise the
    // visible list dispatches a click to the corresponding radio.
    const row=panel.locator('[data-insp-control$="/when-to-move-on"]').first();
    const radio=row.locator('[data-l4="move-on"][value="'+(reset?"tap":"timer")+'"]').first();
    await reveal(radio);
    const label=radio.locator("xpath=parent::label");
    const list=row.locator("select").first();
    if (await label.isVisible()) await label.click();
    else {
      const words=await list.evaluate((el:any,rx)=>[...el.options].map(o=>o.label).find(w=>new RegExp(rx,"i").test(w)),reset?"^tap$":"^after time$");
      check(words,"Timing list",await list.innerText());
      await panelChoice(list,{label:words});
    }
    check(await radio.isChecked(),"Timing choice",await panel.innerText());
  } else if (field==="subheadline_text") {
    const sub=page.locator("#lg-section-subheadline");
    await reveal(sub);
    await sub.fill(reset ? "" : "First light");
    await sub.press("Tab");
  }
  await page.evaluate(stable);
}

// Compare the actual stored columns with the pre-change creation defaults.
// SQL NULL is how an ordinary screen and an empty set of overrides are stored.
function creationColumns(stage:Stage,id:string):Obj {
  const row=stage.db.prepare(`SELECT section_name,headline_text,subheadline_text,activity,vertical,
    display_mode,continue_timing_json,dyn_json,status,design_overrides_json,content_json,
    continue_mode,address_validation_enabled,image_json FROM leadgen_sections WHERE public_id=?`).get(id) as Obj;
  return {...row,content_json:JSON.parse(row.content_json),continue_timing_json:JSON.parse(row.continue_timing_json ?? "null")};
}
async function confirmedCreation(page:Page,screen:string,button=page.locator(saveButton),expectedPart?:string) {
  const loaded=page.waitForEvent("load").then(()=>true,()=>false);
  await button.click();
  if (await loaded) await waitForUsage(page);
  const issues:unknown[]=await savedFeedback(page,screen,expectedPart);
  issues.push(...await statePicture(page,screen));
  if (!await page.locator(saveButton).isDisabled() || await page.getByText("Save not confirmed. Try again.",{exact:true}).isVisible())
    issues.push({rule:"Creation still unsaved",text:await page.locator("body").innerText()});
  return issues;
}

async function creationDefaults(lake:Lake,field:CreationField) {
  const {stage}=lake, {page}=await privateEditor(lake,"new");
  const plain=field==="plain", name="Shore "+field.replaceAll("_"," "), title="Along the shore";
  const screen="section-layers-create-reset-"+field.replaceAll("_","-"), issues:unknown[]=[];
  const defaults={section_name:name,headline_text:title,subheadline_text:null,activity:"Sample",vertical:"Sample",
    display_mode:"screen",continue_timing:null,dyn:{},continue_mode:"button",address_validation_enabled:false,
    design_overrides:null,answer_maps:[],selected_offers:[]};
  const baseline={section_name:name,headline_text:title,subheadline_text:null,activity:"Sample",vertical:"Sample",
    display_mode:null,continue_timing_json:null,dyn_json:null,status:"active",design_overrides_json:null,
    content_json:{components:[
      {type:"QuestionHeadline",question_id:"q_bound_headline",bind:"section_headline"},
      {type:"Subheadline",question_id:"q_bound_subheadline",bind:"section_subheadline"}
    ]},continue_mode:"button",address_validation_enabled:0,image_json:null};
  try {
    await fillNewSection(page,name,title);
    if (!plain) await changeCreationField(page,field,false);
    const {steps}=await creationTraffic(page,stage,plain ? "plain" : "committed");
    if (!plain) {
      const failed=page.waitForEvent("requestfailed",{predicate:r=>r.method()==="POST" && new URL(r.url()).pathname===createPath});
      await page.locator(saveButton).click();
      await failed;
      const message="Save not confirmed. Try again.";
      await page.getByText(message,{exact:true}).first().waitFor();
      issues.push(...await statePicture(page,screen+"-lost"),...await feedbackLine(page,message,screen+"-lost"));
      const first=steps[0]!;
      check(first.status===201,"First creation stored before losing reply",steps);
      const original=creationColumns(stage,first.id);
      const changed=field==="display_mode" ? original.display_mode==="popup" :
        field==="continue_timing" ? original.continue_timing_json?.mode==="timer" : original.subheadline_text==="First light";
      check(changed && await page.locator(saveButton).isEnabled(),"Initial creation value",{field,original,steps});
      await changeCreationField(page,field,true);
    }
    issues.push(...await confirmedCreation(page,screen));
    const create=steps[0], id=create?.id, sent=create?.sent;
    check(id && sent && create.status===201 && create.tag,"Create request",steps);
    const stored=creationColumns(stage,id), rows=byName(stage,name);
    const missing=Object.entries(defaults).filter(([key,v])=>!(key in sent) || key!==field && !isDeepStrictEqual(sent[key],v));
    if (missing.length || !sent.content_json || rows.length!==1 || rows[0]?.public_id!==id ||
        !page.url().includes("/sections/"+id+"/edit") || !isDeepStrictEqual(stored,baseline))
      issues.push({rule:"Complete creation with unchanged default storage",field,missing,steps,rows,baseline,stored});
    if (plain) {
      if (steps.some(s=>s.op==="PATCH")) issues.push({rule:"Plain creation needs no correction",steps});
    } else {
      const patch=recoveredCreation(steps,true);
      if (patch?.[field]!==defaults[field]) issues.push({rule:"Restore the cleared field with the read revision",field,steps});
    }
    check(!issues.length,"New section "+field,issues);
  } finally { await page.context().close(); }
}

// Keep the newly created editor alive by continuing to type after the
// handler commits. A reload between these presses would mask a missing ETag.
async function creationGuard(lake:Lake,mode:"lost"|"conflict"|"usage") {
  const {stage}=lake, {page}=await privateEditor(lake,"new");
  const screen="section-layers-create-guard-"+mode, issues:unknown[]=[];
  const name="New path "+mode, draft="New shore "+mode, otherName="Other shore";
  let release!:()=>void, received!:(value:{id:string;status:number;tag:string|null})=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const ready=new Promise<{id:string;status:number;tag:string|null}>(resolve=>{received=resolve;});
  try {
    await fillNewSection(page,name,"On the lake","?inspector=2&from=lake");
    const query=new URL(page.url()).search;
    const historySize=await page.evaluate(()=>(globalThis as any).history.length);
    const save=page.locator(saveButton), field=page.locator(nameField);
    if (mode==="usage") {
      const more=page.locator(selectors.more);
      await more.click();
      const status=(await page.locator("[data-studio-status]").innerText()).trim();
      const usage=await page.locator(selectors.bar+" [data-studio-usage]:visible").count();
      const archive=page.locator("#lg-section-archive");
      if (!/^new$/i.test(status) || usage || await archive.isVisible() && await archive.isEnabled())
        issues.push({rule:"Unsaved section must still be New",status,usage,menu:await page.locator(selectors.menu).innerText()});
      await picture(page,screen+"-new");
      await more.click();
    }
    stage.hook.beforeReply=async(write,response)=>{
      if (write.path!==createPath || write.method!=="POST") return;
      const record=await response.json() as Obj;
      received({id:record.public_id,status:response.status,tag:response.headers.get("etag")});
      await held;
    };
    const delivered=page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===createPath,
      {timeout:12000}).catch(()=>null);
    await save.click();
    const first=await Promise.race([ready,delivered.then(()=>null)]);
    check(first && first.status===201 && first.id && savedName(stage,first.id)===name,"New section before response",{first,writes:page.sent});
    const {id}=first, path=sectionPath(id);
    if (mode==="usage") await page.route(url=>url.pathname===path+"/usage",
      route=>route.fulfill({status:503,json:{error:serverWords}}),{times:1});
    const current=await stage.ask(path,{method:"GET"});
    const tag=current.headers.get("etag");
    if (current.status!==200 || !tag || first.tag!==tag) issues.push({rule:"201 carries GET revision",first,tag});
    await enterName(page,draft);
    issues.push(...await statePicture(page,screen+"-pending"));
    // Changing the edit URL in place is fine. Reloading would fetch a fresh revision.
    await page.evaluate(()=>{(globalThis as any).lakeCreationDraft=true;});
    const reloaded=()=>page.evaluate(()=>!(globalThis as any).lakeCreationDraft);
    release();
    const response=await delivered;
    await response?.finished();
    delete stage.hook.beforeReply;
    await page.waitForFunction(selector=>{
      const win=globalThis as any;
      return !win.document.body.inert && win.document.querySelector(selector)?.disabled===false;
    },saveButton);
    let navigated=await reloaded();
    const checkAddress=async()=>{
      const {href,size}=await page.evaluate(()=>{
        const win=globalThis as any;
        return {href:win.location.href as string,size:win.history.length as number};
      });
      const address=new URL(href);
      return address.pathname===new URL(editSection(id)).pathname && address.search===query && size===historySize
        ? [] : ["Saved section must replace the New address and keep its query "+
            JSON.stringify({id,query,href,historySize,size})];
    };
    const addressIssues=await checkAddress();
    issues.push(...addressIssues);
    if (mode==="usage" && !addressIssues.length) {
      const original=page.url();
      const replace=(href:string)=>page.evaluate(url=>{
        const win=globalThis as any;
        win.history.replaceState(win.history.state,"",url);
      },href);
      try {
        await replace(editSection(id));
        const [red]=await checkAddress();
        if (red) noteBreak("Controls",screen+" "+lake.width+" drop the section query",red);
        else issues.push("Controls missed missing query on the saved section");
      } finally { await replace(original); }
    }
    check(!navigated && await field.inputValue()===draft && savedName(stage,id)===name,
      "Typing survives the creation response",{first,navigated,draft:await field.inputValue(),stored:savedName(stage,id)});
    if (mode==="usage") {
      await createdControls(page,stage,id,screen,draft,issues);
      const storedAddress=page.url();
      check(!await reloaded() && savedName(stage,id)===name && await field.inputValue()===draft &&
        await save.isEnabled() && !page.sent.some(w=>w.method==="PATCH" && w.path===path) && !issues.length,
        "Created section controls preserve pending edit",{issues,writes:page.sent,stored:savedName(stage,id),draft:await field.inputValue()});
      await page.reload();
      await waitForUsage(page);
      check(new URL(page.url()).pathname===new URL(editSection(id)).pathname &&
        new URL(page.url()).search===query && await field.inputValue()===name && await save.isDisabled(),
        "Reload opens the saved section",{storedAddress,url:page.url(),name,shown:await field.inputValue()});
      return;
    }
    if (mode==="conflict") {
      const other=(await privateEditor(lake,id)).page;
      try {
        await other.goto(editSection(id));
        await waitForUsage(other);
        await enterName(other,otherName);
        await Promise.all([other.waitForEvent("load"),other.locator(saveButton).click()]);
        await waitForUsage(other);
        issues.push(...await savedFeedback(other,screen+"-other"));
        check(savedName(stage,id)===otherName,"Another window changed the same column",other.sent.filter(w=>w.path===path));
      } finally { await other.context().close(); }
    }
    const attempts:Obj[]=[];
    const verifyRecovery=watchPatch(page,path);
    await page.route(url=>url.pathname===path,async route=>{
      const req=route.request();
      if (req.method()!=="PATCH") return route.fallback();
      const result=await stage.ask(path,{method:"PATCH",headers:req.headers(),body:req.postData()});
      const body=Buffer.from(await result.arrayBuffer());
      attempts.push({match:req.headers()["if-match"],sent:req.postDataJSON(),status:result.status});
      if (mode==="lost" && attempts.length===1) return route.abort("failed");
      await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body});
    });
    const expected=mode==="lost" ? "Save not confirmed. Try again." : conflictLine;
    await save.click();
    await page.getByText(expected,{exact:true}).first().waitFor({timeout:3500}).catch(()=>{});
    const stored=savedName(stage,id), typed=await field.inputValue();
    navigated=await reloaded();
    if (attempts.length!==1 || !tag || attempts[0]?.match!==tag || attempts[0]?.sent.section_name!==draft ||
        (mode==="lost" ? attempts[0]?.status!==200 || stored!==draft :
          ![409,412].includes(attempts[0]?.status) || stored!==otherName) ||
        typed!==draft || !await save.isEnabled() || navigated)
      issues.push({rule:"First PATCH guarded by creation revision",attempts,first,tag,typed,stored,navigated});
    issues.push(...await statePicture(page,screen),...await refusalWords(page,expected,screen),...await feedbackLine(page,expected,screen));
    if (mode==="lost" && await save.isEnabled()) {
      issues.push(...await confirmedCreation(page,screen+"-retry"));
      verifyRecovery("stored");
      const matches=byName(stage,draft);
      if (attempts.slice().length!==1 || matches.length!==1 || matches[0]?.public_id!==id ||
          !page.url().includes("/sections/"+id+"/edit") || await field.inputValue()!==draft)
        issues.push({rule:"Recover the committed PATCH on the first retry",attempts,matches,url:page.url()});
    }
    const records=[name,draft,otherName].flatMap(label=>byName(stage,label));
    if (records.length!==1 || records[0]?.public_id!==id) issues.push({rule:"Create once",records});
    check(!issues.length,"New section revision "+mode,issues);
  } finally {
    release();
    delete stage.hook.beforeReply;
    await page.context().close();
  }
}

async function narrowBadge(lake:Lake) {
  // The field has its own 140 px width. A custom height makes the size
  // badge available even where the older width picker starts at 200 px.
  const id=await lake.stage.section("Narrow field",[
    {type:"Stack",question_id:"group",props:{gap_px:40},children:[
      text("above","Travel plans"),
      {type:"FreeTextQuestion",question_id:"origin",internal_field:"origin",answer_type:"string",
        props:{label:"Origin"},look:{input:{"size.width":"140px"}},
        design_overrides:{size:{height:{custom_px:56}}}},
      text("west","Air"),text("east","Air")
    ]},go_on()
  ],{activity:"Sample",vertical:"Sample"});
  const {page}=await privateEditor(lake,id);
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    await page.locator(selectors.section).first().click();
    await page.frameLocator(selectors.frame).locator('[data-question-id="east"]').waitFor();
    // Opening the canvas can replace the first drawing. Arrange the
    // neighbours only after the field survives a full preview debounce.
    await page.waitForFunction(selector=>{
      const win=globalThis as any, doc=win.document.querySelector(selector)?.contentDocument;
      const field=doc?.querySelector('input[data-question-id="origin"]');
      if (!field || doc.fonts.status!=="loaded") return false;
      if (win.lakeField!==field) {
        win.lakeField=field;
        win.lakeFieldSince=win.performance.now();
      }
      return win.performance.now()-win.lakeFieldSince>=450;
    },selectors.frame);
    const issues=await customBadge(page,canvasSelectors);
    await picture(page,"canvas-phone-custom-badge");
    check(!issues.length,"Canvas narrow custom width",issues);
  } finally { await page.context().close(); }
}

async function topNameTitle(lake:Lake) {
  const {page}=await privateEditor(lake,lake.id);
  const input=page.locator(nameField), errors:string[]=[];
  try {
    await page.goto(editSection(lake.id));
    await waitForUsage(page);
    for (const [name,cut] of [[cardName+" on a quiet morning past the old station beside the river",true],["I",false]] as const) {
      await enterName(page,name);
      await input.hover();
      await page.evaluate(stable);
      const screen="section-layers-title-"+(cut ? "clipped" : "whole");
      const read=async()=>{
        const field=await input.evaluate((e:any)=>({value:e.value,title:e.title,width:e.clientWidth,
          scroll:e.scrollWidth,overflow:e.ownerDocument.defaultView.getComputedStyle(e).textOverflow}));
        return field.value===name && (field.scroll>field.width)===cut && (!cut || field.overflow==="ellipsis") &&
          field.title===(cut ? name : "Section*") ? [] : ["Words section name hover "+JSON.stringify({name,cut,field})];
      };
      errors.push(...await read());
      await picture(page,screen);
      const title=await input.getAttribute("title");
      try {
        await input.evaluate((e:any)=>{e.title="Missing name";});
        const [red]=await read();
        if (red) noteBreak("Words",screen+" "+lake.width+" wrong hover title",red);
        else errors.push("Words missed wrong section title");
      } finally {
        await input.evaluate((e:any,title)=>title===null ? e.removeAttribute("title") : e.setAttribute("title",title),title);
      }
      if (cut) {
        const opened=await menu({page});
        if (!opened.content.includes(name)) errors.push("Words clipped name missing in menu "+JSON.stringify(opened));
      }
    }
    check(!errors.length,"Name on top",errors);
  } finally { await page.context().close(); }
}

async function createdControls(page:Tab,stage:Stage,id:string,screen:string,draft:string,issues:unknown[]) {
  const message="Usage not loaded. Try again.";
  const status=page.locator("[data-studio-status]");
  const storedStatus=creationColumns(stage,id).status;
  const failure=page.locator("[data-usage-failure]");
  const retry=failure.getByRole("button",{name:"Retry",exact:true}).filter({visible:true});
  await failure.waitFor({timeout:3500}).catch(()=>{});
  issues.push(...await statePicture(page,screen+"-failure"),...await feedbackLine(page,message,screen),
    ...await refusalWords(page,message,screen));
  const statusCheck=async()=>{
    const labels=await status.filter({visible:true}).allInnerTexts();
    return labels.length===1 && labels[0]?.trim().toLowerCase()===storedStatus ? [] :
      ["Words expected stored status "+JSON.stringify({labels,storedStatus})];
  };
  issues.push(...await plant(page,status,"Words",screen+" stale New status",{text:"New"},statusCheck));
  const retryCheck=async()=>await retry.count()===1 && await retry.isEnabled() ? [] : ["Controls missing usage Retry"];
  issues.push(...await plant(page,retry.first(),"Controls",screen+" no usage Retry",{css:"display:none"},retryCheck));
  if (await retry.count()===1 && await retry.isEnabled()) {
    const refreshed=page.waitForResponse(r=>r.ok() && new URL(r.url()).pathname===sectionPath(id)+"/usage").catch(()=>null);
    await retry.click();
    const reply=await refreshed;
    await reply?.finished();
    if (!reply) issues.push("Controls Retry did not load this section's usage");
    await waitForUsage(page);
    await page.evaluate(stable);
    if (await retry.count() || await failure.isVisible() || await page.getByText(message,{exact:true}).first().isVisible())
      issues.push("Words usage failure remained after Retry");
  }
  const {list,chip,pressUsage,dismiss}=usageControls(page);
  const more=page.locator(selectors.more);
  if (!await chip.isVisible()) await more.click();
  if (await chip.isVisible()) {
    issues.push(...await usageWords(page,chip,0));
    await pressUsage();
    await list.getByText(/Not used in a funnel yet/i).first().waitFor();
    issues.push(...await usageReview(page),...await usageWords(page,chip,0,list));
    await picture(page,screen+"-list");
    await dismiss();
  } else {
    issues.push("Controls newly created section has no usage chip");
    if (await page.locator(selectors.menu).isVisible()) await more.click();
  }
  await more.click();
  const archive=page.locator("#lg-section-archive");
  const enabled=async()=>await archive.isVisible() && await archive.isEnabled() ? [] : ["Controls Archive unavailable"];
  issues.push(...await plant(page,archive,"Controls",screen+" hidden Archive",{css:"display:none"},enabled));
  await picture(page,screen+"-menu");
  const canArchive=!(await enabled()).length;
  await more.click();
  if (canArchive) {
    const box=await archivePrompt(page,true,screen,issues);
    await box.getByRole("button",{name:"Cancel",exact:true}).click();
    await box.waitFor({state:"hidden"});
  }
  issues.push(...await statusCheck(),...await statePicture(page,screen+"-ready"));
  if (await page.locator(nameField).inputValue()!==draft) issues.push("Controls usage or Archive lost the draft");
}

// Start before the input event. Keep sampling through the preview debounce
// and for a full second after the action, including transient clamps.
async function scrollThroughRedraws(lake:Lake,device:"mobile"|"desktop") {
  const {stage,width}=lake;
  const screen="canvas-phone-scroll-"+device;
  const id=await stage.section("Long path "+device,[
    {type:"Stack",question_id:"tall",children:Array.from({length:4},(_,i)=>({
      type:"ImageBlock",question_id:"sun"+i,props:{source:"media",logoMediaId:lake.sun,alt:"Sun"}
    }))},text("note","Lake shore"),go_on("next")
  ],{activity:"Sample",vertical:"Sample"});
  const {page}=await privateEditor(lake,id);
  const pane=page.locator(selectors.phone);
  const issues:unknown[]=[];
  const monitor=async(phase:string,action:()=>Promise<unknown>,broken=false)=>{
    await pane.evaluate((e:any)=>{e.scrollTop=e.scrollHeight;});
    await page.evaluate(stable);
    const trace=await page.evaluateHandle(({phone,frame,broken,undo})=>{
      const win=globalThis as any, doc=win.document, port=doc.querySelector(phone);
      const read=()=>[port.scrollTop,port.scrollLeft,win.scrollY,win.scrollX];
      const initial=read(), max=port.scrollHeight-port.clientHeight;
      let count=0, stop=Infinity, fault:any;
      let lowest={top:initial[0],frame:0};
      const done=new Promise<any>(finish=>{
        const sample=(now:number)=>{
          count++;
          const current=read();
          if (undo && current[0]<lowest.top) lowest={top:current[0],frame:count};
          if (!fault && current.some((v,i)=>(!undo || i!==0) && Math.abs(v-initial[i])>1))
            fault={current,count,max:port.scrollHeight-port.clientHeight};
          if (now<stop) return win.requestAnimationFrame(sample);
          if (undo && !fault) {
            // Only the settled end can justify a clamp. A one-frame shrink
            // must still fail even if the scroll position recovers.
            const end=port.scrollHeight-port.clientHeight, target=Math.min(initial[0],end);
            if (lowest.top<target-1 || Math.abs(current[0]-target)>1)
              fault={current,lowest,end,target};
          }
          finish({initial,max,count,fault});
        };
        win.requestAnimationFrame(sample);
      });
      if (broken) {
        const iframe=doc.querySelector(frame), ground=iframe.parentElement;
        const originals=[iframe,ground].map(el=>el.style.cssText);
        for (const el of [iframe,ground]) {
          el.style.setProperty("transition","none","important");
          el.style.setProperty("min-height","0","important");
          el.style.setProperty("height","80px","important");
          el.style.setProperty("overflow","clip","important");
        }
        win.requestAnimationFrame(()=>{
          [iframe,ground].forEach((el,i)=>{el.style.cssText=originals[i];});
          port.scrollTop=initial[0];
        });
      }
      return ()=>{stop=win.performance.now()+(broken ? 35 : 1000);return done;};
    },{phone:selectors.phone,frame:selectors.frame,broken,undo:phase==="Undo" || broken});
    try {
      await action();
    } finally {
      const result=await trace.evaluate(end=>end());
      await trace.dispose();
      check(result.initial[0]>1 && Math.abs(result.initial[0]-result.max)<=1 && result.count>1,
        "Canvas must start at the end of a scrolling page",{device,phase,result});
      const message="Canvas scroll changed "+JSON.stringify({device,phase,width,...result});
      if (!broken && result.fault) issues.push(message);
      if (broken && result.fault) noteBreak("Canvas",screen+" "+width+" height 80 px for one frame",message);
      if (broken && !result.fault) issues.push("Canvas missed one-frame shrink "+JSON.stringify(result));
    }
  };
  try {
    await page.goto(editSection(id));
    await waitForUsage(page);
    const toggle=page.locator('[data-canvas-switch="'+device+'"]');
    if (await toggle.getAttribute("aria-pressed")!=="true") await toggle.click();
    await page.locator(selectors.phone+'[data-device="'+device+'"]').waitFor();
    await page.waitForFunction(({phone,frame})=>{
      const win=globalThis as any, doc=win.document, port=doc.querySelector(phone);
      const images=doc.querySelector(frame)?.contentDocument?.querySelectorAll('[data-question-id="tall"] img');
      if (images?.length!==4 || ![...images].every(img=>img.complete && img.naturalWidth && img.offsetHeight) ||
          port.scrollHeight<=port.clientHeight+50) {
        win.lakePictures=null;
        return false;
      }
      const geometry=JSON.stringify([port.scrollHeight,...[...images].map(img=>img.getBoundingClientRect().toJSON())]);
      const last=win.lakePictures;
      if (!last || geometry!==last.geometry || [...images].some((img,i)=>img!==last.nodes[i])) {
        win.lakePictures={geometry,nodes:[...images],since:win.performance.now()};
        return false;
      }
      return win.performance.now()-last.since>=500;
    },{phone:selectors.phone,frame:selectors.frame});
    const center=async(locator:Locator)=>{
      await locator.evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
      await page.evaluate(stable);
    };
    await center(pane);
    await monitor("break",async()=>{},true);
    const last=page.frameLocator(selectors.frame).locator('[data-question-id="next"]').first();
    await monitor("pick",async()=>{
      const target=await last.boundingBox(), port=await pane.boundingBox();
      check(target && port && target.y+target.height/2<port.y+port.height && target.y>=port.y,
        "Canvas Continue in view",{target,port});
      await page.mouse.click(target.x+target.width/2,target.y+target.height/2);
    });
    await page.locator('[data-outline-qid="next"] > [data-outline-row][aria-pressed=true]').waitFor();
    await picture(page,screen+"-picked");
    const field=page.locator('[data-insp-control="part-button/content/label"] :is(input,textarea):visible').first();
    await center(field);
    await field.click();
    await field.evaluate((el:any)=>el.setSelectionRange(el.value.length,el.value.length));
    await monitor("type",()=>page.keyboard.type("s"));
    check(await field.inputValue()==="Continues" && (await last.textContent())?.includes("Continues"),
      "Canvas changed button label",{input:await field.inputValue(),drawing:await last.innerText()});
    const up=page.locator(tools+' [data-studio-act="move-up"]:visible');
    const order=()=>page.locator('[data-outline-qid="next"],[data-outline-qid="note"]').evaluateAll((rows:any[])=>rows.map(r=>r.dataset.outlineQid).join());
    check(await order()==="note,next","Canvas last part",await order());
    await center(up);
    const deviceGap=async()=>{
      const first=await up.boundingBox(), bar=await page.locator(selectors.sizes).boundingBox();
      if (first && bar && first.y<bar.y+bar.height && bar.y<first.y+first.height &&
          Math.abs(first.x-bar.x-bar.width-8)<.1) return [];
      return ["Look expected 8 px between device switch and tools "+JSON.stringify({bar,first})];
    };
    issues.push(...await plant(page,up,"Look",screen+" move first tool toward device switch",
      {css:"position:relative;left:-3px"},deviceGap));
    await monitor("Move up",()=>up.click());
    if (await order()!=="next,note") issues.push({rule:"Move up",order:await order()});
    await page.locator(selectors.more).click();
    const undo=page.locator(selectors.menu).getByText("Undo",{exact:true});
    await undo.waitFor();
    await page.evaluate(stable);
    await monitor("Undo",()=>undo.click());
    if (await order()!=="note,next" || !(await last.textContent())?.includes("Continues"))
      issues.push({rule:"Undo must restore the edited button last",order:await order(),label:await last.innerText()});
    await center(pane);
    await picture(page,screen+"-undo");
    check(!issues.length,"Canvas scroll "+device,issues);
  } finally { await page.context().close(); }
}

async function replayParts(lake:Lake,change:"condition"|"border"|"add-condition"|"add-border"|"unchanged") {
  const {stage}=lake, {page}=await privateEditor(lake,"new");
  const screen="section-layers-create-part-"+change, name="Lake replay "+change;
  const card=change.endsWith("border"), addSetting=change.startsWith("add-");
  const changed=change!=="unchanged", initial=!addSetting, finalOn=addSetting || !changed;
  const issues:unknown[]=[];
  const save=page.locator(saveButton);
  const entry=(kind:string)=>page.locator('[data-insp-entry="part-'+kind+'"]:visible').first();
  const add=async(kind:string)=>{
    await page.locator(selectors.section).first().click();
    await openAdd(page);
    const tile=page.locator(groups+' [data-part-id="part-'+kind+'"]').first();
    const group=tile.locator("xpath=ancestor::details[@data-part-group][1]");
    if (await group.getAttribute("open")===null) await group.locator("summary").first().click();
    await tile.click();
    await entry(kind).waitFor();
    const layers=page.locator('[data-rail-tab="layers"]');
    if (await layers.getAttribute("aria-selected")!=="true") await layers.click();
    const content=entry(kind).locator('[data-insp-tab-btn="Content"]');
    if (await content.isVisible() && await content.getAttribute("aria-selected")!=="true") await content.click();
    const row=page.locator("[data-outline-qid] > [data-outline-row][aria-pressed=true]");
    await row.waitFor();
    const key=await row.locator("..").getAttribute("data-outline-qid");
    check(key,"Selected inserted part",{kind,layers:await layerKinds(page)});
    return key;
  };
  const fill=async(control:string,value:string)=>{
    const field=page.locator('[data-insp-control="'+control+'"] :is(input,textarea):visible').first();
    await field.fill(value);
    await field.press("Tab");
    await page.evaluate(stable);
    check(await field.inputValue()===value,"New part text",{control,value,actual:await field.inputValue()});
  };
  const border=entry("card").locator('[data-insp-control="part-card/style/border"]').first();
  const openBorder=async()=>{
    if (!await border.isVisible()) await entry("card").locator('[data-insp-tab-btn="Style"]').click();
    const folds=border.locator("xpath=ancestor::details[not(@open)]");
    for (let i=0;i<4 && await folds.count();i++) await folds.first().locator("xpath=./summary").click();
    await border.waitFor();
  };
  const setBorder=async(label:string)=>{
    await openBorder();
    const list=border.locator("select").first();
    if (await list.count()) await panelChoice(list,{label});
    else await border.locator('[data-insp-option="'+label+'"]:visible').click();
    await page.evaluate(stable);
  };
  const addCondition=async()=>{
    await entry("text").locator('[data-insp-tab-btn="Show when"]').click();
    const rules=entry("text").locator('[data-insp-tab="Show when"]:visible');
    await rules.getByRole("button",{name:"+ Condition",exact:true}).click();
    await panelChoice(rules.getByLabel("Depends on field",{exact:true}),{label:"Town"});
    await panelChoice(rules.getByLabel("Condition operator",{exact:true}),{label:"is"});
    const value=rules.getByLabel("Condition value",{exact:true}).filter({visible:true});
    await value.fill("Bath");
    await value.press("Tab");
  };
  try {
    await fillNewSection(page,name,"Near the lake");
    let key:string;
    if (card) {
      key=await add("card");
      if (initial) await setBorder("Brand");
    } else {
      await add("free-text");
      await fill("part-free-text/content/question-label","Town");
      await fill("part-free-text/action/save-the-answer-as","town");
      key=await add("text");
      await fill("part-text/content/text","Local");
      if (initial) await addCondition();
    }
    const row=page.locator('[data-outline-qid="'+key+'"]');
    const when=row.locator("[data-outline-badge]").filter({hasText:/when/i});
    if (!card && initial) await when.waitFor();
    const part=(raw:Obj|string)=>((typeof raw==="string" ? JSON.parse(raw) : raw).components as Obj[])
      .find(p=>p.question_id===key);
    const matches=(node:Obj|undefined,on:boolean)=>{
      if (!node) return false;
      if (card) return node.type==="CardPanel" && (on ? node.props?.dyn?.card_border==="brand" : node.props?.dyn?.card_border==null);
      const rule=node.conditional?.conditions?.[0] ?? node.conditional;
      return node.props?.text==="Local" && (on ? rule?.when==="town" && rule.op==="eq" && rule.value==="Bath" : node.conditional==null);
    };
    const {steps}=await creationTraffic(page,stage,"committed");
    await save.click();
    const message="Save not confirmed. Try again.";
    await page.getByText(message,{exact:true}).first().waitFor({timeout:4000}).catch(()=>{});
    const id=steps[0]?.id;
    check(id && steps[0]?.status===201 && matches(part(steps[0].sent!.content_json),initial) &&
      matches(part(stored(stage,id)),initial),"First creation before the reply is lost",
      {steps,visible:await page.locator("body").innerText()});
    issues.push(...await statePicture(page,screen+"-lost"),...await feedbackLine(page,message,screen+"-lost"));
    if (changed) {
      await row.locator("[data-outline-row]").first().click();
      if (card) await setBorder(addSetting ? "Brand" : "Card colour");
      else if (addSetting) {
        await addCondition();
        await when.waitFor();
      } else {
        await entry("text").locator('[data-insp-tab-btn="Show when"]').click();
        await entry("text").getByRole("button",{name:/^Remove(?: rule| condition)?$/i}).first().click();
        await when.waitFor({state:"hidden"});
      }
    }
    issues.push(...await confirmedCreation(page,screen,save,change==="condition" ? key : undefined));
    const rows=byName(stage,name), final=part(stored(stage,id));
    const patch=recoveredCreation(steps,changed);
    if (rows.length!==1 || rows[0]?.public_id!==id || !matches(final,finalOn) ||
        !page.url().includes("/sections/"+id+"/edit") ||
        changed && (!patch?.content_json || !matches(part(patch.content_json),finalOn)))
      issues.push({rule:"Save current part with the read revision",rows,steps,final,url:page.url()});
    await page.reload();
    await waitForUsage(page);
    await row.waitFor();
    await row.locator("[data-outline-row]").first().click();
    if (card) {
      await openBorder();
      const picked=await border.locator('[aria-pressed=true],option:checked').evaluateAll((els:any[])=>els.map(el=>
        el.getAttribute("data-insp-option") || el.textContent || "") as string[]);
      if (!picked.some(label=>label.trim()===(finalOn ? "Brand" : "Card colour"))) issues.push({rule:"Card border after reload",picked});
    } else if (await when.isVisible()!==finalOn) issues.push({rule:"Local after reload",row:await row.innerText()});
    const reloaded=part(stored(stage,id));
    if (!matches(reloaded,finalOn)) issues.push({rule:"Stored part after reload",reloaded});
    issues.push(...await statePicture(page,screen+"-reloaded"));
    check(!issues.length,"Lost creation "+change,issues);
  } finally { await page.context().close(); }
}
