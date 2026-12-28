import { SHORT as ROW_CONFLICT } from "./helpers/dyn-t342-a";
import { it } from "vitest";
import { API, button, editSection, openStage, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Width = 390 | 1280;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any; ERROR?: string };
type Step = (pressed: string, act: (r: Reading) => Promise<void>, screen?: string) => Promise<void>;
type Run = (width: Width, step: Step) => Promise<void>;
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|","/").replace(/\s+/g," ").trim();
const N = JSON.stringify;
function check(ok: unknown, reason: string) { if (!ok) throw Error(reason); }
function hand(task: string, screen: string, run: Run) {
  for (const width of [390,1280] as const) it(task+" "+width+" "+screen, async () => {
    const errors: string[] = [];
    const step: Step = async (pressed, act, place=screen) => {
      const r: Reading = { save:null, panel:null, store:null, canvas:null, visitor:null };
      try { await act(r); }
      catch (e) {
        r.ERROR = "Could not finish step. "+clean(e).slice(0,440);
        errors.push(pressed+" "+r.ERROR);
      }
      const prefix = ["HAND",task,place,width,pressed].map(clean).join("|")+"|";
      const line = () => prefix+N(r).replaceAll("|","\\u007c");
      for (const k of ["panel","store","canvas","visitor","save"] as const) {
        if(r[k]===undefined)r[k]=null;
        if (line().length < 2940) break;
        if (N(r[k]).length>450) r[k]=clean(N(r[k])).slice(0,420)+"…";
      }
      if(line().length>=2940)for(const k of ["panel","store","canvas","visitor","save"] as const){
        if(r[k]!=null)r[k]=clean(N(r[k])).slice(0,175);
      }
      process.stdout.write(line()+"\n");
    };
    try { await run(width,step); }
    catch(e) { await step("Open the editor",async()=>{throw e;}); }
    if (errors.length) throw Error(errors.join("\n").slice(0,1800));
  },150_000);
}
function waits<T extends Page>(p:T) {
  p.setDefaultTimeout(15_000);
  p.setDefaultNavigationTimeout(15_000);
  return p;
}
async function until<T>(read:()=>Promise<T>, ready:(v:T)=>boolean, name:string) {
  const end=Date.now()+15000;
  let last:unknown;
  do {
    try { const v=await read(); if(ready(v)) return v; last=v; }
    catch(e) { last=clean(e); }
    await new Promise(resolve=>setTimeout(resolve,120));
  } while(Date.now()<end);
  throw Error(name+" did not appear "+N(last)?.slice(0,220));
}
const panel=".studio-cell-inspector";
const at = (p: Page | Locator, selector: string) => p.locator(selector).filter({ visible: true }).first();
const inspector = (p: Page) => at(p, panel);
const frames = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const titleTiming = (p: Page) => at(inspector(p), '[data-part-start="title"]');
const parts = (p: Page) => inspector(p).locator("summary").filter({ visible: true, hasText: /^\s*Parts\s*$/i }).first();
const heads = (p: Page) => inspector(p).locator("[data-timing-part] > [role=button]").filter({ visible: true });
// T147's Lake and its City mapping. Store the extra parts and Shadow before opening Ten.
async function makeOffer(s: Stage, label: string, key: string) {
  const offer = await s.send("POST", "/offers", {
    offer_name: label, activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["default"], calls_provider_api: false,
    bid_source: "static", cap_enabled: false
  });
  await s.send("POST", "/offers/" + offer.id + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [{ path: "data." + key, name: key, type: "string", required: false, source: "answer", internal_field: key }] } },
  });
  const active = s.db.prepare("SELECT status,active_payload_schema_id FROM leadgen_offers WHERE id=?").get(offer.id);
  if (active.status !== "active" || !active.active_payload_schema_id) throw Error(label + " schema " + N(active));
  return Number(offer.id);
}
const card: Obj = {
  type: "CardPanel", question_id: "card",
  children: [{ type: "TextBlock", question_id: "inner", props: { role: "body", text: "Meadow" } }]
};
const shadowCard: Obj = {
  ...card,
  look: { info_card: { "box.shadow.x": 0, "box.shadow.y": 4, "box.shadow.blur": 8, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C0F" } },
  props: { shadow: "md" }
};
async function lake(s: Stage, ten: boolean, text: string) {
    await makeOffer(s, "Alpha", "city");
    await makeOffer(s, "Beta", "travel");
    const id = await s.section("Lake", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TextBlock", question_id: "body", props: { role: "body", text }, look: { body_text: { "place.above": "md", "place.below": "md" } } },
      { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "home", internal_field: "home", answer_type: "object", required: false, props: { label: "Home", fields: [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }] } },
      {
        type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel", answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }))
      },
      ...ten ? [...["Meadow", "Harbour", "Orchard", "Valley"].map(text => ({
        type: "TextBlock", question_id: text.toLowerCase(), props: { role: "body", text }
      })), card] : [],
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(id, q.public_id ?? q.quote.public_id);
    if (ten) {
      const path = API + "/sections/" + id;
      const now = await s.ask(path + "?look_view=1", { method: "GET" });
      const content = JSON.parse(s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id).content_json);
      content.components.splice(-2, 1, shadowCard);
      const res = await s.ask(path, { method: "PATCH", headers: { "content-type": "application/json", "if-match": now.headers.get("etag")! }, body: N({ content_json: content }) });
      if (!res.ok) throw Error("Shadow " + res.status + " " + await res.text());
    }
    return url;
}
async function save(p: Page) {
  await at(p, "#lg-section-save").click();
  const saved=at(p,"[data-insp-save-status]:text-is('Saved.')");
  const all=at(p,"[data-insp-save-all]");
  await saved.or(all).first().waitFor();
  if(await all.isVisible())await all.click();
  await saved.waitFor();
  await p.waitForLoadState("load");
  await at(p, "[data-outline-current-section]").waitFor();
  await frames(p);
}
async function mapCity(p: Page) {
  await at(p, '[data-outline-qid="address"] > [data-outline-row]').click();
  const entry = at(p, panel + ' [data-insp-entry="part-address"]');
  await entry.waitFor();
  const content=at(entry,'[data-insp-tab-btn="Content"]');
  if(await content.getAttribute("aria-selected")!=="true")await content.click();
  const after=at(entry,'details[data-insp-group$="/after"]');
  if(await after.isVisible()&&await after.getAttribute("open")===null)await after.locator("summary").first().click();
  const row = entry.locator('[data-inspector-map-offer][data-inspector-map-key="home_city"]').filter({ has: p.locator("span").filter({ hasText: /^Alpha$/ }) });
  for (const target of [entry.locator('[data-insp-control$="/where-the-answer-goes"]'), row]) {
    for (let i = 0; i < 6; i++) {
      const fold = at(target.first(), "xpath=ancestor::details[not(@open)]/summary");
      if (!await fold.isVisible()) break;
      await fold.click();
      await frames(p);
    }
  }
  await row.first().waitFor();
  const list = at(row, "select[data-inspector-quickmap]");
  if (await list.isVisible()) await list.selectOption("data.city");
  else await button(row, /city/i).click();
  await frames(p);
  await save(p);
  await p.reload();
}
async function timing(p: Page) {
  await at(p, "[data-outline-current-section]").click();
  const tab = at(p, panel + ' [data-insp-tab-btn="Timing"]');
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
  await button(inspector(p), "One after another").waitFor();
  await settle(p);
}
async function settle(p: Page) {
  await frames(p);
  await p.evaluate("document.fonts.ready.then(()=>true)");
  if (p.viewportSize()!.width === 390)
    await inspector(p).evaluate((e: any) => e.scrollIntoView({ block: "start", behavior: "instant" }));
  await frames(p);
}

function storedSection(s:Stage,id:string) {
  const row=s.db.prepare("SELECT content_json,dyn_json FROM leadgen_sections WHERE public_id=?").get(id);
  return {...JSON.parse(row.content_json),dyn:JSON.parse(row.dyn_json??"{}")};
}
async function timeline(p:Page,ten=false) {
  await settle(p);
  return inspector(p).evaluate((root:any,ten:boolean)=>{
    // Ten includes a nested card child whose timing row is hidden.
    const rows=[...root.querySelectorAll("[data-timing-part]")].filter(x=>!ten||x.checkVisibility()&&x.getBoundingClientRect().width>1);
    const link=root.querySelector("[data-timing-open]").getBoundingClientRect();
    const list=root.querySelector('[data-insp-tab="Timing"] ol:has(li[draggable])');
    const win=root.ownerDocument.defaultView;
    const strip=rows[0]?.parentElement;
    const fold=[...root.querySelectorAll("summary")].find(x=>x.checkVisibility()&&x.innerText.trim()==="Parts");
    return {
      mode:root.querySelector("[data-reveal-parts] [aria-pressed=true]")?.innerText,
      rows:rows.map(x=>{
        const track=x.querySelector("[data-timing-track]")?.getBoundingClientRect();
        const bar=x.querySelector("i")?.getBoundingClientRect();
        return [x.children[0].innerText,x.children[1].innerText,bar&&track?.width?
          [Math.round(1000*(bar.left-track.left)/track.width)/10,Math.round(1000*bar.width/track.width)/10]:null];
      }),
      open:rows.filter(x=>x.hasAttribute("aria-current")).map(x=>[x.getAttribute("data-timing-part"),x.querySelector("[data-choice-bar] [aria-pressed=true]")?.innerText,x.querySelector("[data-timing-wait] input")?.value,x.querySelector("[role=alert]")?.innerText]),
      controls:root.querySelectorAll("[data-part-start]").length,
      linkFits:link.width>0&&link.top>=0&&link.bottom<=win.innerHeight+1&&link.left>=0&&link.right<=win.innerWidth+1,
      strip:strip&&[strip.clientHeight,strip.scrollHeight,rows.filter(x=>x.getBoundingClientRect().bottom<=strip.getBoundingClientRect().bottom+1&&x.getBoundingClientRect().top>=strip.getBoundingClientRect().top-1).length],
      parts:fold?.parentElement.open?"Parts fold is open":"Parts fold is closed",
      order:list?.clientHeight?[list.clientHeight,list.scrollHeight,...[...list.children].map(x=>x.innerText.replace(/[↑↓\s]+/g," ").trim())]:null
    };
  },ten);
}
function lakeTiming(ten:boolean):Run {
  return async(width,step)=>{
    const s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
    try {
      const url=await lake(s,ten,"Water");
      const p=waits(await s.open(width,width===390?844:900));
      await p.goto(url);
      await mapCity(p);
      await timing(p);
      const pick=async(name:string,key=false)=>{
        const row=heads(p).filter({hasText:name}).first();
        if(key) await row.press("Enter"); else await row.click();
        await at(inspector(p),"[aria-current=true] [data-part-start]").waitFor();
        await settle(p);
      };
      const commit=async(r:Reading,after?:()=>Promise<void>)=>{
        r.panel={...r.panel,before:await timeline(p,ten)};
        await save(p);
        r.save="Section says Saved.";
        const c=storedSection(s,url.split("/sections/")[1]!.split("/")[0]!);
        r.store={reveal:c.dyn?.reveal??null,parts:c.components.map((x:Obj)=>x.question_id),title:c.components[0].look??null};
        await p.reload();
        await timing(p);
        if(after)await after();
        const now=await timeline(p,ten);
        r.panel.reload=now;
        if(ten && after && now.parts==="Parts fold is open"){
          await at(inspector(p),"[data-timing-open]").scrollIntoViewIfNeeded();
          await frames(p);
          r.panel.linkFits=(await timeline(p,ten)).linkFits;
        }
        check((r.panel.linkFits??now.linkFits)&&now.rows.length===(ten?10:5)&&now.rows.every(x=>x[2]),"Timeline rows or full timing link missing");
        if(!ten){
          const stride=r.store.reveal?(r.store.reveal.gap_s??0.4)+0.4:0;
          const scale=Math.max(1,Math.ceil(4*stride+0.4));
          for(const [i,row] of now.rows.entries()){
            const low=i*stride,high=low+(stride?0.4:0);
            const [start,end]=row[1].split(" s to ").map(parseFloat);
            const [left,span]=row[2];
            check(Math.abs(start-low)<0.001&&Math.abs(end-high)<0.001&&Math.abs(left-100*low/scale)<1.5&&
              (!stride||Math.abs(left+span-100*high/scale)<1.5),"Wrong time or bar position for "+row[0]);
          }
        }
      };
      await step("Press One after another and Save",async r=>{
        await button(inspector(p),"One after another").click();
        await commit(r);
        check(r.panel.reload.mode==="One after another"&&N(r.panel.before.rows)===N(r.panel.reload.rows),"Timeline changed after reload");
      });
      if(!ten){
        await step("Choose one second gap, click Address and press Enter on Choice",async r=>{
          await at(inspector(p),'[data-insp-control$="/gap-between-parts"] select').selectOption({label:"1 s"});
          await pick("Address");
          r.panel={address:await timeline(p,ten)};
          await pick("Choice",true);
          await commit(r);
          check(r.panel.address.open[0]?.[0]==="address"&&r.panel.before.open[0]?.[0]==="choice"&&r.panel.before.controls===1,"Only the chosen row should open");
        });
        await step("Press All at once and Save",async r=>{
          await button(inspector(p),"All at once").click();
          await commit(r);
          check(r.panel.reload.rows.every((row:string[])=>row[1]==="0 s to 0 s"),"Rows did not return to zero");
        });
      } else {
        await step("Open Title, type Wait 1.4 on Desktop, Retry and Save",async r=>{
          await pick("Title");
          const {open,linkFits,strip}=await timeline(p,ten);
          r.panel={picked:{open,linkFits,strip}};
          await at(titleTiming(p),"[data-timing-desktop]:enabled").click();
          const field=at(titleTiming(p),'[data-look-editing="motion.in.delay_ms@desktop"] input');
          await p.route("**/looks/plan",async route=>{
            const req=route.request();
            const data=req.method()==="POST"&&req.postDataJSON();
            if(data?.part?.questionId==="title"&&Object.keys(data.changes??{}).length){
              await p.unroute("**/looks/plan");
              return route.fulfill({status:422,json:{code:"unknown",error:"Refused"}});
            }
            await route.fallback();
          });
          await field.fill("1.4"); await p.keyboard.press("Tab");
          const retry=button(inspector(p),"Retry");
          await retry.waitFor();
          const refused=await timeline(p,ten);
          r.panel.refused={open:refused.open,linkFits:refused.linkFits,strip:refused.strip,message:await at(inspector(p),"[data-timing-alert]").innerText()};
          await retry.click(); await retry.waitFor({state:"hidden"});
          await commit(r,()=>pick("Title"));
          check(r.panel.refused.linkFits&&r.panel.picked.linkFits,"Open full timing was clipped");
        });
        await step("Open Parts and move Valley down one row",async r=>{
          await p.reload(); await timing(p);
          r.panel={closed:(await timeline(p,ten)).parts};
          await parts(p).click();
          await settle(p);
          const valley=inspector(p).locator("li:visible").filter({hasText:"Valley"}).last();
          const down=valley.locator("button").filter({hasText:"↓",visible:true});
          await down.scrollIntoViewIfNeeded();
          await down.click();
          await settle(p);
          await commit(r,async()=>{
            const fold=parts(p);
            if(!await fold.evaluate((e:any)=>e.closest("details").open))await fold.click();
            await settle(p);
          });
          check(r.store.parts.indexOf("card")===7&&r.panel.reload.order?.[10]?.includes("Valley"),"Card must precede Valley");
        });
      }
    } finally {await s.close();}
  };
}
hand("T157.1","Section timing bars",lakeTiming(false));
hand("T157.2","Section timing and Parts",lakeTiming(true));

import { EDITOR, next, words } from "./helpers/t39-stage";
import { WINTER } from "./helpers/dyn-t128-page";
import { LINE } from "./helpers/dyn-t228";
const visible=(p:Page|Locator,css:string)=>p.locator(css).filter({visible:true});
async function writeStatus(p:Page,path:RegExp,act:()=>Promise<unknown>) {
  const [res]=await Promise.all([p.waitForResponse(r=>path.test(r.url())&&/POST|PATCH|DELETE|PUT/.test(r.request().method()),{timeout:15000}),act()]);
  return res.status();
}
async function conflict(p:Page,scope:Locator) {
  await p.getByText(LINE,{exact:true}).first().waitFor();
  await frames(p);
  return {message:LINE,count:(await p.locator("body").innerText()).split(LINE).length-1,
    local:await scope.getByText(LINE,{exact:true}).count(),alerts:await visible(p,"[role=alert]").allInnerTexts()};
}
const qr=(p:Page)=>at(p,"[data-qr-card]");
async function qrMenu(p:Page) {
  if(!await at(qr(p),"[data-qr-edit]").isVisible()) await at(qr(p),"[data-qr-open]").click();
}
async function qrEdit(p:Page,key:"name"|"priority",value:string) {
  await qrMenu(p); await at(qr(p),"[data-qr-edit]").click();
  await at(p,"[data-qr-modal-"+key+"]").fill(value);
}
const qrSave=(p:Page)=>at(p,"[data-qr-save]").click();
const toggleRule=async(p:Page)=>{await qrMenu(p);await at(qr(p),"[data-qr-toggle]").click();};
const sections=["Welcome","Details","Family budget","Finish","Extra","Spare"];
const shared='[data-sec-chip][data-chip-scope="shared"] .lg-sc-name';
function screens(first:boolean):Run {
  return async(width,step)=>{
    const s=await openStage({runtimeAssets:true,seedOffers:false,hasTouch:width===390,usVisitor:true});
    try {
    const ids: Record<string,string> = {};
    for (const [i, name] of sections.entries())
      ids[name] = await s.section(name, [words(name,i+1), next(i+1)], {activity:"Insurance", vertical:"Home"});
    const q = await s.send("POST", "/quotes", {quote_name:"Cover", funnel_name:"East", status:"draft", activity:"Insurance", verticals:["Home"]});
    const base = "/quotes/" + q.public_id, path = base + "/shared-page";
    if (!(await s.send("GET", path)).shared_page) await s.send("POST", path, {});
    const slots = (...names:string[]) => names.map(n => ({kind:"fixed", section_id:ids[n]}));
    await s.send("PUT", path, {slots:slots("Welcome")});
    await s.pages(q.funnels[0].variants[0].public_id, [ids.Details!, ids["Family budget"]!]);
    const west = await s.send("POST", base + "/funnels", {funnel_name:"West"});
    await s.pages(west.variants[0].public_id, [ids.Finish!]);
    const rule = await s.send("POST", base + "/routing-rules", {rule_name:WINTER, priority:1, feed_name:"winter",
      conditions_json:{groups:[{field:"utm_source", op:"eq", value:"facebook"}]}});
      const url=EDITOR+"/admin/leadgen"+base+"/edit";
      const windowPage=async()=>waits(await s.open(width,width===390?844:900));
      const [p,b]=await Promise.all([windowPage(),windowPage()]);
      async function load(page:Page,tab=false){
        if(page.url()==="about:blank")await page.goto(url);else await page.reload();
        await at(page,"[data-funnel-col]").waitFor();
        if(tab){
          await visible(page,'[data-insp-entry="fn-board"] [data-insp-tab-btn]').filter({hasText:/^\s*First page\s*$/}).first().click();
          await at(page,shared).waitFor();
        }else await qr(page).waitFor();
      }
      const read=()=>{
        const x=s.db.prepare("SELECT rule_name,priority,status,feed_name FROM leadgen_quote_routing_rules WHERE public_id=?").get(rule.public_id);
        return x??null;
      };
      const route=/\/routing-rules\//;
      async function other(key:"name"|"priority",value:string) {
        await load(b); await qrEdit(b,key,value);
        const status=await writeStatus(b,route,()=>qrSave(b));
        await b.locator("#lg-qr-modal").waitFor({state:"hidden"});
        check(status<300,"Other window could not save");
      }
      async function refused(r:Reading,act:()=>Promise<unknown>,edit=false){
        r.save=[]; r.panel=[];
        for(let i=0;i<2;i++){
          r.save.push(await writeStatus(p,route,act));
          r.store=read();
          const warning=await conflict(p,edit?p.locator("#lg-qr-modal"):qr(p));
          r.panel.push({warning,card:await qr(p).innerText(),draft:edit?await at(p,"#lg-qr-name").inputValue():null,
            priority:edit?await at(p,"#lg-qr-priority").inputValue():null});
          check(r.save[i]===412&&warning.count===1&&warning.local===1,"Expected one local conflict");
        }
      }
      if(!first){
        await step("Edit Winter two while another window saves Priority 5, press Save rule twice",async r=>{
          await load(p); await qrEdit(p,"name","Winter two"); await other("priority","5");
          await refused(r,()=>qrSave(p),true);
          check(r.store.priority===5&&r.store.rule_name===WINTER&&r.panel[1].draft==="Winter two","Priority or draft lost");
          await button(p,"Cancel").click();
        });
        await step("Reload and save Winter two, switch off elsewhere and confirm Delete here",async r=>{
          await load(p); await qrEdit(p,"name","Winter two");
          r.save=[await writeStatus(p,route,()=>qrSave(p))];
          await qr(p).getByText("Winter two",{exact:true}).waitFor();
          await load(b); await writeStatus(b,route,()=>toggleRule(b));
          await at(b,"[data-qr-status]").filter({hasText:"Off"}).waitFor();
          await qrMenu(p);await at(p,"[data-qr-delete]").click();
          r.save.push(await writeStatus(p,route,()=>button(at(p,"dialog"),"Delete").click()));
          r.store=read();
          r.panel={warning:await conflict(p,qr(p))};
          await load(p);r.panel.reload=await qr(p).innerText();
          check(r.save[1]===412&&r.store.status==="disabled"&&r.store.rule_name==="Winter two","Stale delete changed the rule");
        });
        await step("Enable Winter, rename elsewhere to Winter three, switch off twice then reload and switch off",async r=>{
          await load(p);
          if((await at(p,"[data-qr-status]").innerText()).trim()==="Off"){
            await writeStatus(p,route,()=>toggleRule(p)); await load(p);
          }
          await other("name","Winter three");
          await refused(r,()=>toggleRule(p));
          await qrMenu(p);r.panel.push({enabled:await at(qr(p),"[data-qr-toggle]").isChecked(),stored:read()});
          await load(p);r.save.push(await writeStatus(p,route,()=>toggleRule(p)));
          await load(p);r.store=read();r.panel.push({reload:await qr(p).innerText()});
          check(r.panel[2].enabled&&r.store.status==="disabled"&&r.store.rule_name==="Winter three","Wrong Enabled after conflict");
        });
      }else{
        await step("Set Priority 3, rename to Snow elsewhere, retry and save after reload",async r=>{
          await load(p);await qrEdit(p,"priority","3");await other("name","Snow");
          await refused(r,()=>qrSave(p),true);
          r.panel.push({stored:read()});
          await button(p,"Cancel").click();await load(p);await qrEdit(p,"priority","3");
          r.save.push(await writeStatus(p,route,()=>qrSave(p)));
          await load(p);r.panel.push({reload:await qr(p).innerText()});r.store=read();
          check(r.store.rule_name==="Snow"&&r.store.priority===3&&r.panel[1].priority==="3","Priority draft or Snow lost");
        });
        const add=async(page:Page,name:string)=>{
          const number=at(page,"[data-shared-page-card] .lg-page-num");
          if(width===390)await number.tap();else await number.hover();
          await at(page,"[data-add-shared-section]").click();
          return writeStatus(page,/shared-page/,()=>at(page,".lg-section-list-menu").getByText(name,{exact:true}).first().click());
        };
        const stored=async()=> (await s.send("GET",path)).shared_page.slots.map((slot:Obj)=>sections.find(n=>ids[n]===slot.candidates[0].section_id));
        await step("Add Spare elsewhere and choose Extra twice on the stale first page",async r=>{
          await load(p,true); await load(b,true);await add(b,"Spare");
          r.panel=[];r.save=[];
          for(let i=0;i<2;i++){
            r.save.push(await add(p,"Extra"));r.store=await stored();
            const warning=await conflict(p,p.locator("body"));
            r.panel.push({warning,above:await p.getByText(LINE,{exact:true}).first().evaluate((e:any)=>e.getBoundingClientRect().bottom<=e.ownerDocument.querySelector("[data-funnel-col]").getBoundingClientRect().top+1)});
            check(r.save[i]===412&&warning.count===1&&r.store.join()==="Welcome,Spare","Stale first page overwrite");
          }
        });
        await step("Reload First page and add Extra",async r=>{
          await load(p,true); r.save=await add(p,"Extra");r.store=await stored();
          await load(p,true);
          r.panel={sections:await visible(p,shared).allInnerTexts(),warnings:await p.getByText(LINE).count()};
          check(r.panel.sections.join()==="Welcome,Spare,Extra"&&!r.panel.warnings,"Wrong shared page order");
        });
      }
    } finally {await s.close();}
  };
}
hand("T228.1","Routing rules in two windows",screens(false));
hand("T228.2","Screens and shared first page",screens(true));

import * as offers from "./helpers/dyn-t249";
type Replies=Awaited<ReturnType<typeof offers.answers>>;
async function auctionWindow(w:offers.World,width:Width,gate?:(p:Parameters<typeof offers.answers>[1])=>Promise<void>) {
  const h=await offers.here(w,width,gate);
  waits(h.p);
  return h;
}
const ruleRows=(p:Page)=>visible(p,"[data-frr-row]").allInnerTexts();
const auctionSave=(p:Page)=>offers.inWindow(p,"Save rule").click();
hand("T249.1","Auction offer rules",async(width,step)=>{
  const w=await offers.world();
  try {
    let gate!:Replies;
    const h=await auctionWindow(w,width,async p=>{gate=await offers.answers(w.s,p,(m,path)=>m==="PATCH"&&/\/rules\//.test(path));});
    const other=await auctionWindow(w,width),p=h.p;
    const read=()=>w.rules().map(offers.short);
    const patch=(p:Page,act:()=>Promise<unknown>)=>writeStatus(p,/\/rules\//,act);
    async function priority(n:number){
      await other.load();await other.edit("Winter");
      await at(other.p,"#lg-frr-priority").fill(String(n));
      await patch(other.p,()=>auctionSave(other.p));
      await offers.nameBox(other.p).waitFor({state:"hidden"});
    }
    for(const edit of [true,false])await step(edit?"Type Winter two, save Priority 5 elsewhere and press Save rule twice":
      "Change Priority elsewhere, press Disable twice then reload and disable",async r=>{
      await h.load();
      if(edit){await h.edit("Winter");await offers.nameBox(p).fill("Winter two");}
      await priority(edit?5:6);
      r.save=[]; r.panel=[];
      const conflict=edit?LINE:ROW_CONFLICT;
      const disable=()=>offers.inRow(p,"Winter","Disable").click();
      for(let i=0;i<2;i++){
        r.save.push(await patch(p,edit?()=>auctionSave(p):disable));
        r.store=read();
        if(edit)await p.getByText(LINE,{exact:true}).first().waitFor();
        else {
          const notice=await until(()=>offers.look(p,conflict),o=>o.count===1&&o.hits===1&&o.under&&!o.inWindow&&!o.between.length&&o.gap<=24,"Conflict directly under Winter");
          check(notice.text===conflict,"Wrong row conflict text");
        }
        const o=await offers.look(p,conflict);
        r.panel.push({line:o.text,count:o.count,under:o.under,dialog:o.inWindow,draft:o.name,rows:await ruleRows(p)});
        check(r.save[i]===412&&o.count===1&&o.inWindow===edit&&o.under&&(!edit||o.name==="Winter two"),"Wrong conflict notice or draft");
      }
      if(edit)await offers.inWindow(p,"Cancel").click();
      await h.load();
      if(!edit){
        r.save.push(await patch(p,disable));
        await h.load();r.store=read();
      }
      r.panel.push({reload:await ruleRows(p),warnings:(await offers.look(p,LINE)).count});
      check(w.one(w.winter)?.priority===(edit?5:6)&&N(w.one(w.renters))===w.first.renters,"Other rule or priority changed");
    });
    await step("Save Winter two with lost reply, type Winter three and save again",async r=>{
      await h.load();await h.edit("Winter");await offers.nameBox(p).fill("Winter two");
      const from=gate.asked.length;gate.way="lost";
      await auctionSave(p);
      await p.getByText(offers.LOST,{exact:true}).first().waitFor();
      r.panel={message:offers.LOST,draft:await offers.nameBox(p).inputValue()};
      r.store=[read()];
      await offers.nameBox(p).fill("Winter three");await auctionSave(p);
      await offers.nameBox(p).waitFor({state:"hidden"});
      const writes=gate.asked.slice(from);
      r.save=writes.map(x=>[x.way,x.status,JSON.parse(x.body).rule_name]);
      r.store.push(read());await h.load();r.panel.reload=await ruleRows(p);
      check(writes.length===3&&writes[0]?.body===writes[1]?.body&&w.one(w.winter)?.rule_name==="Winter three","Lost edit was not replayed once");
    });
  } finally {await w.close();}
});

import { Spot, TYPED } from "./helpers/dyn-t259";
import { QUESTION } from "./helpers/dyn-t254";
import { tab as shopTab } from "./helpers/dyn-t242-offer";
hand("T259.1","Leaving a product editor",async(width,step)=>{
  for (const [place,press,screen] of [
    ["NEW","Type Spring and Plan A at 24.99, reload, stay and Save offer","New product offer"],
    ["SPLIT","Type Share 60, leave by Auctions, stay and Save shares","Product split shares"],
    ["RULE","Add country US, reload, stay and Add rule","Product split rules"],
    ["KEY","Type test key, go Back, stay and Save key","Keys and test"]
  ] as const) await step(press,async r=>{
    const x=new Spot(place,width);
    try {
      await x.open();waits(x.page);
      await x.type();
      if(place==="NEW")await x.product();
      const before=await x.holds();
      const stay=await x.leave(place==="SPLIT"?"arrow":place==="KEY"?"back":"reload","stay");
      const mask=(v:Record<string,string>)=>place==="KEY"?{keyEnds:v.key?.slice(-4)}:v;
      r.panel={before:mask(before),stay};
      check(!stay.gone,"Draft vanished on leaving");
      const after=await x.holds();
      r.panel.after=mask(after);
      if(place==="KEY"){
        const saved=x.keyLine().locator("summary").filter({hasText:/^Set · ends in 1234$/});
        check(await saved.count()===0,"Key already marked saved");
        await x.button("Save key").click();
        await saved.waitFor({state:"visible"});
        r.panel.confirmation=await saved.innerText();
      }else await x.save();
      r.save=x.sent;
      r.store=await x.kept();
      const reload=await x.leave("reload","stay");
      r.panel.reload=reload;
      if(reload.gone){
        if(place==="RULE"){
          await x.rules();
          const rows=visible(x.page,"[data-l8-rule]");
          await rows.first().waitFor();
          r.panel.rules=await rows.allInnerTexts();
          r.store=(await x.api("GET","/dyn/l8/auctions/"+x.auction+"/members") as Obj).rules;
        }else if(place==="KEY"){
          if(!await x.keyLine().isVisible())await shopTab(x.page,"Keys and test").click();
          r.store=await x.keyLine().innerText();
        }else{
          await x.box().waitFor(); r.panel.saved=await x.holds();
        }
      }
      check(stay.asked.join()===QUESTION&&N(before)===N(after)&&Object.entries(TYPED[place]).every(([k,v])=>after[k]===v)&&reload.gone&&!reload.asked.length,"Wrong leave warning or changed draft");
    } finally {await x.close();}
  },screen);
});

import { type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
// T266's contrast, letter clearance, clipped edges and painted knob readings.
const NAVY = "rgb(27, 58, 92)", WHITE = "rgb(255, 255, 255)";
const ringContent = (red: string): Obj => ({ components: [
  { type: "ButtonAnswerGroup", question_id: "q_which", question_key: "which", internal_field: "which", answer_type: "enum", required: true, props: { label: "Which one", auto_advance: false },
    choices: [{ label: "Red one", value: "red", analytics_id: "which_red" }, { label: "Green one", value: "green", analytics_id: "which_green" }] },
  { ...words(red, 1), conditional: { when: "which", op: "eq", value: "red" } }, words("For all", 2), next()] });
interface Ring { skip: boolean; words: string; kind: string; bad: string[]; moved: string[]; says: string; w: number; off: number; color: string; ground: string; self: boolean; row: boolean; rowRing: boolean; rowHigh: number; isSwitch: boolean; track: { x: number; y: number; w: number; h: number } }
/** Puts the reader into the page: `find` lists the controls the keyboard reaches, `one` gives a control the focus and measures its ring. */
const install = (p: Tab) => p.evaluate("globalThis.__name ??= f => f").then(() => p.evaluate(() => {
      // the ring's reader: contrast, ground, edge, cut, letters
      const G:any=globalThis,D=G.document,rgb=(c:string)=>(c.match(/[\d.]+/g)||[]).map(Number),lum=(c:number[])=>{ const f=c.slice(0,3).map(v=>{ v/=255; return v<=.03928?v/12.92:((v+.055)/1.055)**2.4 }); return .2126*f[0]!+.7152*f[1]!+.0722*f[2]! },con=(a:number[],b:number[])=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05) };
      const ground=(e:any):number[]=>{ for(let p=e;p;p=p.parentElement){ const c=rgb(G.getComputedStyle(p).backgroundColor); if(c.length===3||c[3]!>.5) return c } return [255,255,255] };
      const look=(e:any)=>{ let h=e; for(let p=e,i=0;p&&i<4;p=p.parentElement,i++){ const s=G.getComputedStyle(p); if(s.outlineStyle!=="none"&&parseFloat(s.outlineWidth)>=1){ h=p; break } }
        const s=G.getComputedStyle(h),w=s.outlineStyle==="none"?0:parseFloat(s.outlineWidth),off=parseFloat(s.outlineOffset),r=h.getBoundingClientRect(),o={l:r.left-off-w,t:r.top-off-w,r:r.right+off+w,b:r.bottom+off+w},i={l:o.l+w,t:o.t+w,r:o.r-w,b:o.b-w},bad:string[]=[];
        const at=ground(off<0?h:h.parentElement),c=con(rgb(s.outlineColor),at); if(w<1) bad.push("none"); else if(c<3) bad.push("faint "+c.toFixed(1)+" on "+at);
        if(w&&off<0&&-off-w<1&&con(rgb(s.outlineColor),ground(h.parentElement))<3) bad.push("lost at the edge"); if(w){ for(let p=h.parentElement;p&&p!==D.documentElement;p=p.parentElement){ const q=G.getComputedStyle(p); if(q.overflowX==="visible"&&q.overflowY==="visible") { if(q.position==="fixed") break; continue } const b=p.getBoundingClientRect(),d=Math.max(b.left-o.l,b.top-o.t,o.r-b.right,o.b-b.bottom); if(d>.6){ const side=d===b.left-o.l?"left":d===b.top-o.t?"top":d===o.r-b.right?"right":"bottom"; (G as any).__box=[p,side]; bad.push("cut "+d.toFixed(1)+" "+side+" by "+p.tagName.toLowerCase()+[...p.attributes].filter((z:any)=>/^data-|^class$|^id$/.test(z.name)).slice(0,3).map((z:any)=>"["+z.name+"="+z.value.slice(0,28)+"]").join("")); break } }
          const W=D.createTreeWalker(h,4); let worst=0,wt=""; for(let t=W.nextNode();t;t=W.nextNode()){ if(!t.data.trim()||!t.parentElement.checkVisibility({opacityProperty:true,visibilityProperty:true})||t.parentElement.closest("option,select,textarea")) continue; const f=parseFloat(G.getComputedStyle(t.parentElement).fontSize),g=D.createRange(); g.selectNodeContents(t); for(const x of g.getClientRects()){ if(x.width<2) continue; let l=Math.max(x.left,r.left),R=Math.min(x.right,r.right); const T=x.top+.2*f,B=x.bottom-.05*f; for(let p=t.parentElement;p&&p!==h;p=p.parentElement) if(G.getComputedStyle(p).overflowX!=="visible"){ const b=p.getBoundingClientRect(); l=Math.max(l,b.left); R=Math.min(R,b.right) } if(R<=l||B<=r.top||T>=r.bottom) continue; const d=Math.min(1e3,Math.max(Math.min(i.l,R)-Math.max(l,o.l),Math.min(R,o.r)-Math.max(i.r,l),Math.min(i.t,B)-Math.max(T,o.t),Math.min(B,o.b)-Math.max(i.b,T))); if(d>worst){ worst=d; wt=t.data.trim().slice(0,14) } } } if(worst>.6) bad.push("letters "+worst.toFixed(1)+" "+wt) }
        return {h,r,o,w,off,color:s.outlineColor,at,bad,s:"off "+off+" w "+w+" "+s.outlineColor+" on "+at+" "+c.toFixed(1)} };
      const ALL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[contenteditable=true],[data-outline-row]", two = () => new Promise(d => G.requestAnimationFrame(() => G.requestAnimationFrame(d)));
      const can = (e: any) => !e.matches(":disabled,[aria-disabled=true]") && (e.tabIndex >= 0 || e.matches("[data-outline-row],[role=tab],[role=radio]")) && e.checkVisibility() && !e.closest("[inert],[aria-label^='Section canvas']"); // the canvas isn't asked
      const line = (e: any) => e.closest("[data-outline-qid]"), clean = (t: any) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 44);
      const called = (e: any) => clean(e.getAttribute("aria-label")) || clean(e.matches("input,select,textarea") ? e.labels?.[0]?.textContent : e.innerText) || clean(e.placeholder || e.title || e.name || e.id || e.className);
      const box = (e: any) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
      /** The control, what stands round it, and the neighbours of both: none of them may move. */
      const around = (e: any) => { const out = new Set<any>([e]); for (let q = e, i = 0; q.parentElement && i < 4; q = q.parentElement, i++) { out.add(q); if (i < 3) for (const s of [...q.parentElement.children].slice(0, 40)) out.add(s); } return [...out]; };
      const has = (e: any) => { const s = G.getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1; };
      const one = async (e: any) => {
        e.scrollIntoViewIfNeeded(true); let moved: string[] = [];
        const home = e.closest("[data-t266=menu],#lg-qr-modal,[data-builder],main") ?? D.body, sink = [...home.querySelectorAll(ALL)].find((x: any) => x !== e && can(x) && (!line(e) || line(x) !== line(e)));
        // a second try from a quiet place: leaving a box may write a line under it, and that isn't the ring's doing
        for (let n = 0; n < 2; n++) { if (n || D.activeElement === e) { sink?.focus({ preventScroll: true }); await two(); }
          const set = around(e), was = set.map(box); e.focus({ preventScroll: true }); await two();
          if(e.matches("[data-create-quote]")){
            await Promise.all(e.getAnimations().filter((a:any)=>a.transitionProperty?.startsWith("outline")).map((a:any)=>a.finished));
            await two();
          }
          moved = set.flatMap((x, i) => { const a = was[i]!, b = box(x); return a[2]! * a[3]! && b[2]! * b[3]! && a.some((v, k) => Math.abs(v - b[k]!) > .5) ? [`${x.tagName.toLowerCase()} ${clean(x.textContent).slice(0, 16)} ${a.map(v => v.toFixed(1))} to ${b.map(v => v.toFixed(1))}`] : []; }); if (!moved.length) break; }
        
        const m: any = look(e), h = m.h, bad = [...m.bad], r = e.getBoundingClientRect(), row = line(e), c = rgb(m.color), a = G.getComputedStyle(e, "::after"), aw = parseFloat(a.width), ah = parseFloat(a.height), drawn = e.matches("button") && a.content !== "none" && aw > 12;
        if (m.w && Math.abs(m.w - 2) > .1) bad.push(`${m.w} px wide, not 2`);
        if (m.w && c.length > 3 && con(c.slice(0, 3).map((v, i) => v * c[3]! + m.at[i] * (1 - c[3]!)), m.at) < 3) bad.push("faint, half seen through");
        if (m.w && h !== e && !(row && h === row && e.matches("[data-outline-row]")) && [...h.querySelectorAll(ALL)].some((x: any) => x !== e && can(x))) bad.push(`round another box than its own: ${h.tagName.toLowerCase()} ${clean(h.className)}`);
        let clear = 1; for (let q = h; q; q = q.parentElement) clear *= parseFloat(G.getComputedStyle(q).opacity); if (m.w && clear < .9) bad.push(`its element is only ${clear.toFixed(2)} seen`);
        if (m.w && (m.r.width < 8 || m.r.height < 8)) bad.push(`round a speck of ${m.r.width.toFixed(1)} x ${m.r.height.toFixed(1)}`);
        if (m.w && (m.o.l < -.6 || m.o.r > G.innerWidth + .6)) bad.push(`cut by the window: ${m.o.l.toFixed(1)} to ${m.o.r.toFixed(1)} of ${G.innerWidth}`);
        if (D.activeElement === e && !e.matches(":focus-visible")) bad.push("SET-UP: the focus isn't one of the keyboard");
        if (row && e.matches("[data-outline-row]") && m.w && h !== row) bad.push("a name in Layers, and the ring isn't round its row");
        return { skip: D.activeElement !== e, words: called(e), kind: e.tagName.toLowerCase() + (e.getAttribute("role") ? " " + e.getAttribute("role") : e.matches("input") ? " " + e.type : ""), bad, moved: moved.length ? [`moves: ${moved.slice(0, 2).join("; ")}`] : [], says: `${m.s}, ${h === e ? "round itself" : h === row ? "round the row" : "round " + h.tagName.toLowerCase()} ${m.r.width.toFixed(0)} x ${m.r.height.toFixed(1)}`,
          w: m.w, off: m.off, color: m.color, ground: `rgb(${m.at.slice(0, 3).join(", ")})`, self: h === e, row: !!row && h === row, rowRing: !!row && has(row), rowHigh: row ? row.getBoundingClientRect().height : 0, isSwitch: e.matches("[role=switch]") || e.matches("input[type=checkbox]") && r.width > 1.4 * r.height,
          track: drawn ? { x: r.right - parseFloat(G.getComputedStyle(e).paddingRight) - aw, y: r.top + r.height / 2 - ah / 2, w: aw, h: ah } : { x: r.left, y: r.top, w: r.width, h: r.height } };
      };
      let list: any[] = [];
      G.__t266 = { one, at: (i: number) => one(list[i]),
        all: async (root: string) => { const R = D.querySelector(root), out: any[] = []; if (!R) return out; list = [...R.querySelectorAll(ALL)].filter((e: any) => can(e) && !e.hasAttribute("data-t266-read"));
          for (const e of list) { if (!e.isConnected) { out.push({ skip: true, words: "taken away by the page", kind: "", bad: [], moved: [], says: "" }); continue; } out.push(await one(e)); e.setAttribute("data-t266-read", ""); } return out; } };
}));
const one = (it: Locator) => it.evaluate((e: any) => (globalThis as any).__t266.one(e)) as Promise<Ring>;
/** The switch as it is painted, along its middle: w light, d navy, g between. The knob is a light piece with the track beside it. */
async function knob(p: Tab, r: Ring): Promise<{ bad: string[]; drawn: string }> {
  const t = r.track, clip = { x: Math.max(0, Math.round(t.x)), y: Math.floor(t.y + t.h / 2), width: Math.max(2, Math.round(t.w)), height: 2 }, shot = (await p.screenshot({ clip })).toString("base64");
  const drawn = await p.evaluate(async (b64: string) => { const G = globalThis as any, img = await G.createImageBitmap(new Blob([Uint8Array.from(atob(b64), x => x.charCodeAt(0))])), c = new G.OffscreenCanvas(img.width, 1).getContext("2d"); c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, 1).data; let out = ""; for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 2 + d[i + 1] * 7 + d[i + 2]) / 10; out += v > 240 ? "w" : v < 90 ? "d" : "g"; } return out; }, shot);
  const run = Math.max(0, ...(drawn.match(/w+/g) ?? []).map(x => x.length)), rest = drawn.replace(/w/g, "").length; return { bad: run >= 6 && rest >= 5 ? [] : [`the knob isn't seen: ${drawn}`], drawn };
}
const switchSays = async (p: Tab, r: Ring) => { const k = await knob(p, r); r.says += `, painted ${k.drawn}`;
  return [...r.color === NAVY && r.w ? [] : [`the switch's ring is ${r.w ? r.color : "none"}, not navy`], ...Math.abs(r.off - 2) < .1 ? [] : [`the switch's ring is ${r.off} px away, not 2`], ...r.ground === WHITE ? [] : [`between ring and switch: ${r.ground}, not white`], ...k.bad]; };
const whiteInside = (r: Ring) => [...r.color === WHITE && r.w ? [] : [`the ring is ${r.w ? r.color : "none"}, not white`], ...r.ground === NAVY ? [] : [`it lies on ${r.ground}, not navy`], ...Math.abs(-r.off - r.w - 1) < .1 ? [] : [`${(-r.off - r.w).toFixed(1)} px of navy outside it, not 1`]];
const high = (r: Ring) => Math.abs(r.rowHigh - 23) <= .5 ? [] : [`the row is ${r.rowHigh} px high, not 23`];
type Want = (p: Tab, r: Ring) => Promise<string[]> | string[];
const onItself: Want = (_p, r) => [...whiteInside(r), ...r.self ? [] : ["the ring isn't round the button itself"]];
const onRow: Want = (_p, r) => [...whiteInside(r), ...r.row ? [] : ["the ring isn't round the whole row"], ...high(r)];
const onDots: Want = (_p, r) => [...r.color === WHITE && r.w ? [] : [`the ring is ${r.w ? r.color : "none"}, not white`], ...r.self ? [] : ["the ring isn't round the dots alone"], ...r.rowRing ? ["a ring round the row while the dots have the focus"] : [], ...high(r)];

hand("T266.1","Keyboard focus rings",async(width,step)=>{
  const s=await openStage({runtimeAssets:true});
  try {
    const get=(sql:string)=>String(s.db.prepare(sql).get().public_id);
    const id=get("SELECT public_id FROM leadgen_sections WHERE section_name='Walk 13 height'");
    const quote=get("SELECT public_id FROM leadgen_quotes WHERE id=16");
    const funnel=get("SELECT public_id FROM leadgen_funnels WHERE quote_id=16 ORDER BY id");
    s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(N(ringContent("Only red")),id);
    async function visit(url:string,ready:string){
      const p=waits(await s.open(width,width===390?844:900));
      await p.goto(url);await at(p,ready).waitFor();await install(p);return p;
    }
    async function measure(p:Tab,r:Reading,label:string,target:Locator,want:Want){
      await target.waitFor();await p.keyboard.press("Tab");await frames(p);
      const a=await one(target),faults=[...a.bad,...a.moved,...await want(p,a)];
      r.panel={...r.panel,[label]:{ring:a.says,wholeRow:a.row,alsoRow:a.rowRing,height:a.rowHigh,problems:faults}};
      check(!a.skip&&!faults.length,label+" focus "+faults.join(", "));
    }
    async function sample(p:Tab,r:Reading,root:string){
      await p.keyboard.press("Tab");
      const rings=await p.evaluate(`globalThis.__t266.all(${N(root)})`) as Ring[];
      const drawn=rings.filter(x=>!x.skip);
      const bad=drawn.filter(x=>x.bad.length||x.moved.length);
      r.panel={...r.panel,[root]:{controls:drawn.length,problems:bad.map(x=>[x.words,x.bad,x.moved]).slice(0,5)}};
      return drawn.length;
    }
    await step("Tab to New funnel and inspect its ring",async r=>{
      const p=await visit(EDITOR+"/admin/leadgen/quotes","[data-create-quote]");
      await measure(p,r,"New funnel",at(p,"[data-create-quote]"),onItself);
      await sample(p,r,await p.locator("[data-builder]").count()?"[data-builder]":"main");
    },"List of funnels");
    await step("Tab through Screens, open New rule and focus Match all",async r=>{
      const p=await visit(EDITOR+"/admin/leadgen/quotes/"+quote+"/edit?funnel="+funnel,'.lg-qgroup[data-qgroup="Screens"]');
      await openPlace(p,"builder",{timeout:15000});
      await at(p,"[data-qr-new]").waitFor();
      await sample(p,r,"[data-builder]");
      await at(p,"[data-qr-new]").click();
      await measure(p,r,"Match all",at(p,'[data-qr-match="all"]'),onItself);
      await sample(p,r,"#lg-qr-modal");
    },"Screens and New rule");
    const section=()=>visit(editSection(id,quote),"[data-studio-topbar]");
    await step("Pick Choice in Layers, focus its name then its dots",async r=>{
      const p=await section(),row=at(p,'[data-outline-qid="q_which"] > [data-outline-row]');
      const layers=async()=>{if(!await row.isVisible())await button(p,"Layers").click();await row.waitFor();};
      await p.locator('[data-outline-qid="q_which"]').first().waitFor({state:"attached"});
      await layers();await row.click();await frames(p);
      await sample(p,r,"[data-builder]");await layers();
      await measure(p,r,"Choice name",row,onRow);
      await measure(p,r,"Part actions",at(p,'.studio-outline-tools summary[aria-label="Part actions"]'),onDots);
    },"Section layers and actions");
    await step("Open More actions and focus Page frame",async r=>{
      const p=await section();
      await at(p,'[data-studio-topbar] summary[title="More actions"]').click();
      const frame=at(p,"[data-preview-frame]");
      await measure(p,r,"Page frame",frame,switchSays);
      r.panel.checked=await frame.isChecked();
      await sample(p,r,"details[open]:has([data-preview-frame])");
    },"Section preview menu");
  } finally {await s.close();}
});

import * as late from "./helpers/dyn-t274";
import * as pendingRule from "./helpers/dyn-t262";
hand("T274.1","New offer rule saves",async(width,step)=>{
  for(const [end,press] of [
    ["well","Save Spring, type Spring two before the reply and save again"],
    ["lost","Save Spring, lose the reply and double click Save rule"],
    ["none","Cancel before the failed save, duplicate No renters then disable Winter"]
  ] as const)await step(press,async r=>{
    const w=await offers.world();
    let release=()=>{};
    try {
      const o=await pendingRule.open(w,width),p=waits(o.p),gate=await late.net(o);
      release=()=>gate.go();
      const red=p.getByText(pendingRule.RED,{exact:true}).filter({visible:true}).first();
      const draft=offers.nameBox(p);
      await at(p,"[data-lg-frr-new]").click();await draft.fill("Spring");
      gate.hold=true;gate.end=end;await auctionSave(p);
      await until(async()=>gate.held,Boolean,"Pending new rule");
      if(end==="well")await draft.fill("Spring two");
      if(end==="none")await offers.inWindow(p,"Cancel").click();
      gate.go();
      if(end==="well"){
        await at(p,"#lg-frr-modal-title").filter({hasText:"Edit rule"}).waitFor();
        await offers.row(p,"Spring").waitFor();
        r.panel={title:await at(p,"#lg-frr-modal-title").innerText(),draft:await draft.inputValue(),rows:await ruleRows(p),red:await red.isVisible()};
        await auctionSave(p);
      }else{
        await red.waitFor();
        r.panel={message:await red.innerText(),draft:await draft.isVisible()?await draft.inputValue():null,stored:pendingRule.stored(w)};
        if(end==="lost"){
          await offers.inWindow(p,"Save rule").scrollIntoViewIfNeeded();
          await late.twice(o,gate);
        }else{
          await offers.inRow(p,"No renters","Duplicate").click();
          await visible(p,"[data-frr-row]").nth(2).waitFor();
          r.panel.afterDuplicate=await red.isVisible();
          await offers.inRow(p,"Winter","Disable").click();
          await offers.inRow(p,"Winter","Enable").waitFor();
        }
      }
      await draft.waitFor({state:"hidden"});
      if(end!=="none")await offers.row(p,end==="lost"?"Spring":"Spring two").waitFor();
      r.panel.final={rows:await ruleRows(p),red:await red.isVisible()};
      r.save=pendingRule.asked(o.h);r.store=pendingRule.stored(w);
      await o.h.load(); r.panel.reload=await ruleRows(p);
      const names=pendingRule.kept(w).map(x=>x.rule_name).filter(n=>n.startsWith("Spring"));
      check(names.join()===(end==="none"?"":end==="well"?"Spring two":"Spring")&&!r.panel.final.red,"Unexpected Spring copies or remaining warning");
      if(end!=="none")check(o.h.writes().map(x=>x.method).join()===(end==="lost"?"POST":"POST,PATCH"),"Unexpected number of writes");
    } finally {release();await w.close();}
  });
});

import * as sites from "./helpers/dyn-t234-rig";
import * as launch from "./helpers/dyn-t284";
import { turnOff, draft } from "./helpers/dyn-t246-steps";
hand("T284.1","Funnel name and Settings",async(width,step)=>{
  const rig=await sites.startRig(width),p=waits(rig.page);
  try {
    const read=async(name:string)=>{
      await launch.rest(p);
      const bar=await launch.run84(p,`return bar84(${N(name)})`);
      const title=await at(p,"#lg-quote-title").getAttribute("title");
      await launch.openMenu(p);
      const menu=await launch.run84(p,`return menu84(${N(name)})`);
      const heading=await at(p,"[data-quote-settings-title]").innerText();
      await launch.closeMenu(p);
      return {title,heading,bar:bar.seen,menu:menu.seen,issues:[...bar.F,...menu.F].map(x=>x.says)};
    };
    await step("Open Settings under Sites, Live funnel and Status",async r=>{
      r.panel={};
      for(const name of ["Sites","Live funnel","Status"]){
        check(await sites.tab(p,name),"Missing tab "+name);
        r.panel[name]=await read(launch.FIRST);
      }
      check(Object.values(r.panel).every((v:any)=>v.title===launch.FIRST&&!v.issues.length),"Funnel name or controls cut off");
    });
    await step("Rename funnel to Walk challenge for women over sixty and Save",async r=>{
      await rig.reload();await launch.typeName(p,launch.LONG);
      const start=rig.w.writes.length;
      await at(p,"#lg-variant-save").click();
      const title=at(p,"#lg-quote-title");
      await title.filter({hasText:launch.LONG}).waitFor();
      r.panel={immediateTitle:await title.getAttribute("title"),saved:await read(launch.LONG)};
      r.store=rig.w.kit.database.prepare("SELECT quote_name FROM leadgen_quotes WHERE public_id=?").get(rig.w.id).quote_name;
      r.save={writes:rig.w.writes.slice(start).map(x=>x.method),confirmed:r.store===launch.LONG};
      await rig.reload();r.panel.reload=await read(launch.LONG);
      check(r.save.confirmed&&r.panel.immediateTitle===launch.LONG&&!r.panel.reload.issues.length&&!r.panel.saved.issues.length,"Renamed title or menu incomplete");
    });
  } finally {await rig.close();}
});
hand("T284.2","Sites and Deactivate",async(width,step)=>{
  const rig=await sites.startRig(width),p=waits(rig.page);
  const t:launch.Trial={r:rig,place:"Sites",width,heard:0,faults:[],base:{}};
  const read=async(site:sites.Site)=>{
    await launch.openNow(p,site);
    const v=await launch.run84(p,`return row84("${site}")`);
    return {buttons:v.count?"Save and Deactivate visible":"Only Save is visible",switch:v.on,deactivate:v.count,gap:v.d?.gap,beside:v.beside,save:v.save,stored:rig.stored(site).on};
  };
  const status=()=>rig.sent.filter(x=>x.method!=="GET").map(x=>x.status);
  try {
    for(const on of [true,false])await step(on?"Turn West on at w1, cancel then Save and Publish anyway":"Switch West off and Save the site",async r=>{
      await rig.reload();
      r.panel={initial:await read("West")};
      await sites.set(p,"West",on?{on,address:"w1"}:{on});
      if(on)await launch.cancelled(p,"West");
      r.panel.edited=await read("West");
      await launch.heldSave(t,"West",async()=>{r.panel.pending=await read("West");});
      r.save=status();r.store=rig.stored("West");r.panel.answered=await read("West");
      await rig.reload();r.panel.reload=await read("West");
      const a=r.panel;
      check(a.edited.deactivate===+!on&&a.pending.deactivate===+!on&&a.answered.deactivate===+on&&a.reload.deactivate===+on&&r.store.on===on&&!t.faults.length,"Deactivate did not follow confirmed state");
    });
    await step("Lose the West On reply, switch Off and Save again",async r=>{
      await rig.reload();await sites.set(p,"West",{on:true,address:"w1"});
      rig.loseNext();
      const lost=await sites.save(rig,"West",{once:true});
      r.panel={uncertain:await read("West")};
      await sites.set(p,"West",{on:false});
      const off=await sites.save(rig,"West");
      r.save=[...lost,...off].map(s=>s.status);r.store=rig.stored("West");
      r.panel.answered=await read("West");await rig.reload();r.panel.reload=await read("West");
      check(r.panel.uncertain.deactivate===1&&r.panel.uncertain.beside.includes(sites.UNSURE)&&!r.panel.reload.deactivate&&!r.store.on,"Unconfirmed site Save lost its recovery action");
    });
    await step("Deactivate East, confirm Turn off, save On again then choose Draft",async r=>{
      await rig.reload();r.panel={initial:await read("East")};
      await turnOff(rig,"East");r.panel.off=await read("East");
      await sites.set(p,"East",{on:true});await sites.save(rig,"East");r.panel.on=await read("East");
      await draft(rig);await sites.toSites(p);r.panel.draft=await read("East");
      r.store=rig.stored("East");r.save=status();await rig.reload();r.panel.reload=await read("East");
      check(r.panel.initial.deactivate&&!r.panel.off.deactivate&&r.panel.on.deactivate&&!r.panel.draft.deactivate,"Deactivate disagrees with Draft or Turn off");
    });
  } finally {await rig.close();}
});
import { saveButton } from "./helpers/dyn-t244-offer";
import { typeIn } from "./helpers/dyn-t277";
import { openLead, cardBox, reload, stored, write, type Lead } from "./helpers/dyn-t270";
const NAMES = ["Fixed price (bid)", "Price currency", "Fixed-price order", "Click link", "Link values", "Backup click link"] as const;
const SAID = "Fixed price (bid): enter a price like 1299.00.";
const q = (value: unknown) => JSON.stringify(value);

interface Box { left: number; right: number; top: number; bottom: number }
interface Name extends Box { words: string; size: number; caps: boolean; before: number | null }
interface Row { drawn: boolean; name: Name | null; aloud: string; at: Box; size: number; radius: string; line: string; value: string }
interface Press extends Box { words: string; size: number; radius: string; colors: string; cut: boolean }
interface CardTab { names: Name[]; rows: Row[]; link: Name | null; buttons: Press[]; values: Press[]; others: string[]; window: number; sideways: string[]; from: number; to: number }

const TOOLS = String.raw`
const near = v => Math.round(v * 10) / 10, clean = s => s.replace(/\s+/g, ' ').trim(), css = e => getComputedStyle(e);
const drawn = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
const host = e => { while (css(e).display === 'contents') e = e.parentElement; return e; };
const mark = (e, n) => { document.querySelectorAll('[data-t292=' + n + ']').forEach(o => { if (o !== e) o.removeAttribute('data-t292'); }); e?.setAttribute('data-t292', n); };
const by = n => document.querySelector('[data-t292=' + n + ']');
const ALERT = '[role=alert], .form-error', HARD = 'select, option, textarea, script, style, svg, [aria-hidden=true]', SKIP = HARD + ', ' + ALERT;
const shape = (s, e) => { const t = css(e).textTransform; return t === 'uppercase' ? s.toUpperCase() : t === 'lowercase' ? s.toLowerCase() : t === 'capitalize' ? s.replace(/(^|\s)\S/g, c => c.toUpperCase()) : s; };
const texts = (root, skip = SKIP) => { const out = [], w = document.createTreeWalker(root, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || e.closest(skip) || !drawn(host(e))) continue;
    const g = document.createRange(); g.selectNodeContents(n); const rects = [...g.getClientRects()].filter(r => r.width > 0); if (rects.length) out.push({ e, words: shape(n.data, e), rects }); }
  return out; };
const words = root => clean(texts(root).map(t => t.words).join(' ')).replace(/^[▸▾▶▼›⌄]\s*/, '');
const lineBox = t => { const lh = parseFloat(css(t.e).lineHeight), a = t.rects[0], z = t.rects.at(-1), more = r => Number.isFinite(lh) ? (lh - r.height) / 2 : 0;
  return { left: Math.min(...t.rects.map(r => r.left)), right: Math.max(...t.rects.map(r => r.right)), top: a.top - more(a), bottom: z.bottom + more(z) }; };
const plain = r => ({ left: near(r.left), right: near(r.right), top: near(r.top), bottom: near(r.bottom) });
const own = (e, control, skip) => { const c = css(e); if ((!control || !e.contains(control)) && !/^(inline|contents)$/.test(c.display)) return plain(e.getBoundingClientRect());
  const all = texts(e, skip).map(lineBox); return plain({ left: Math.min(...all.map(r => r.left)), right: Math.max(...all.map(r => r.right)), top: Math.min(...all.map(r => r.top)), bottom: Math.max(...all.map(r => r.bottom)) }); };
const after = (a, b) => !!(a.compareDocumentPosition(b) & 4);
const isBox = e => !['checkbox', 'radio', 'hidden', 'file'].includes(e.type) && drawn(e);
const theFold = () => { const old = by('fold'); if (old && drawn(old)) return old; const FOLD = /^Card the visitor sees/i, price = document.querySelector('[data-t292-price]');
  let d = [...document.querySelectorAll('summary')].filter(e => drawn(e) && FOLD.test(words(e))).at(-1)?.closest('details') ?? null;
  if (!d && price) { d = [...document.querySelectorAll('body *')].filter(e => drawn(e) && FOLD.test(words(e))).at(-1) ?? null; while (d && !d.parentElement.contains(price)) d = d.parentElement; }
  if (d) mark(d, 'fold'); return d; };
const parts = () => { const d = theFold(), price = document.querySelector('[data-t292-price]'); if (!d || !price) throw new Error('SET-UP: no ' + (d ? 'price box' : 'fold') + ' on Card');
  let root = d.parentElement; while (!root.contains(price)) root = root.parentElement;
  const inTab = e => root.contains(e) && !e.contains(d) && !d.contains(e) && after(e, d);
  let boxes = [0, 1, 2, 3, 4].map(i => by('box' + i)); if (!boxes.every(Boolean)) { boxes = [...root.querySelectorAll('input, select, textarea')].filter(e => inTab(e) && isBox(e)); boxes.forEach((e, i) => mark(e, 'box' + i)); }
  const pressable = [...root.querySelectorAll('button, [role=button]')].filter(e => inTab(e) && drawn(e) && boxes[3] && after(boxes[3], e) && (!boxes[4] || after(e, boxes[4])));
  let buttons = [by('btn0'), by('btn1')]; if (!buttons.every(Boolean)) { const c = pressable.filter(e => e.hasAttribute('aria-controls')); buttons = (c.length >= 2 ? c : pressable).slice(0, 2); buttons.forEach((e, i) => mark(e, 'btn' + i)); }
  const values = pressable.filter(e => !buttons.includes(e)); document.querySelectorAll('[data-t292^=val]').forEach(e => { if (!values.includes(e)) e.removeAttribute('data-t292'); }); values.forEach((e, i) => e.setAttribute('data-t292', 'val' + i));
  const group = t => t.e.closest('.form-label') ?? t.e.closest('label, legend, h1, h2, h3, h4, h5, h6, .card-title') ?? t.e;
  const found = [...new Set(texts(root).filter(t => inTab(t.e) && !t.e.closest('button, [role=button]')).map(group))].map(e => ({ e, words: words(e) })).filter(n => n.words);
  const sentence = w => /[.!?]$/.test(w) || w.split(' ').length > 8, names = found.filter(n => !sentence(n.words)), others = found.filter(n => sentence(n.words));
  const alerts = [...root.querySelectorAll(ALERT)].filter(e => inTab(e) && drawn(host(e)) && texts(e, HARD).length);
  let tab = price; while (tab.parentElement && !tab.parentElement.contains(d)) tab = tab.parentElement; if (tab !== price && (!boxes[4] || tab.contains(boxes[4]))) mark(tab, 'tab'); else mark(root, 'tab');
  return { d, root, boxes, buttons, values, names, others, alerts }; };
const measureName = (n, p) => { const t = texts(n.e), c = css(t[0].e), control = p.boxes.find(b => n.e.contains(b));
  const ends = [...p.boxes, ...p.buttons, ...p.values].filter(e => drawn(e) && after(e, n.e) && !n.e.contains(e)).map(e => e.getBoundingClientRect().bottom);
  for (const o of [...p.names, ...p.others]) if (o.e !== n.e && after(o.e, n.e) && !o.e.contains(n.e)) ends.push(own(o.e, p.boxes.find(b => o.e.contains(b))).bottom);
  for (const a of p.alerts) if (after(a, n.e)) ends.push(own(a, null, HARD).bottom);
  return { words: n.words, size: parseFloat(c.fontSize), caps: t.some(x => css(x.e).textTransform !== 'none' || css(x.e).fontVariantCaps !== 'normal') || /[a-z]/i.test(n.words) && n.words === n.words.toUpperCase(), ...own(n.e, control), before: ends.length ? near(Math.max(...ends)) : null }; };
const read = () => { const p = parts(), { root, boxes, buttons, values, names } = p, controls = [...boxes, ...buttons].filter(Boolean);
  const over = (c, n) => { const prior = controls.filter(o => o !== c && after(o, c)).at(-1) && controls.filter(o => o !== c && after(o, c)).sort((a, b) => after(a, b) ? -1 : 1).at(-1);
    const hit = names.filter(x => after(x.e, c) && (!prior || after(prior, x.e))).at(-1); if (hit) mark(hit.e, n); return hit ? measureName(hit, p) : null; };
  const pressed = e => { const r = e.getBoundingClientRect(), g = css(e), t = texts(e); return { words: clean(t.map(x => x.words).join(' ')), size: t[0] ? parseFloat(css(t[0].e).fontSize) : 0, radius: g.borderRadius, colors: g.color + ' on ' + g.backgroundColor + ' line ' + g.borderTopColor,
    cut: !t.length || e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 || t.some(x => x.rects.some(o => o.left < r.left - 1 || o.right > r.right + 1)), ...plain(r) }; };
  const rows = boxes.map((c, i) => { const g = css(c), by2 = c.getAttribute('aria-labelledby');
    return { drawn: drawn(c), name: over(c, 'name' + i), aloud: clean(c.getAttribute('aria-label') || (by2 ? by2.split(/\s+/).map(n => document.getElementById(n)?.textContent ?? '').join(' ') : '') || [...(c.labels ?? [])].map(x => x.textContent).join(' + ')),
      at: plain(c.getBoundingClientRect()), size: parseFloat(g.fontSize), radius: g.borderRadius, line: g.borderColor, value: c.value }; });
  const sideways = []; for (let e = root; e; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && (e === document.documentElement || /auto|scroll/.test(css(e).overflowX))) sideways.push(e.tagName + '.' + String(e.className).slice(0, 40) + ' ' + e.scrollWidth + ' in ' + e.clientWidth);
  const all = names.map(n => measureName(n, p)).sort((a, b) => Math.abs(a.top - b.top) > 3 ? a.top - b.top : a.left - b.left);
  return { names: all, rows, link: buttons[0] ? over(buttons[0], 'nameV') : null, buttons: buttons.filter(e => e && drawn(e)).map(pressed), values: values.map(pressed), others: p.others.map(o => o.words), window: innerWidth, sideways,
    from: all[0]?.top ?? 0, to: boxes[4] ? near(boxes[4].getBoundingClientRect().bottom) : 0 }; };
`;
const inPage = <T>(l: Lead, code: string) => l.page.evaluate(`(() => { ${TOOLS} ${code} })()`) as Promise<T>;
const leadAt = (l: Lead, which: string) => l.page.locator(`[data-t292="${which}"]`);
async function measure(l: Lead): Promise<CardTab> {
  if (!await l.page.locator("[data-t292-price]").count()) await cardBox(l.page).evaluate((e: any) => e.setAttribute("data-t292-price", ""));
  return inPage<CardTab>(l, "return read();");
}
interface Said extends Box { words: string; under: boolean }
/** Every place in sight where the refusal of the price stands; the one under its box is marked. */
async function refusals(l: Lead): Promise<Said[]> {
  await measure(l);
  return inPage<Said[]>(l, String.raw`const { root, d, boxes } = parts(), b = boxes[0].getBoundingClientRect(), next = by('name1')?.getBoundingClientRect().top ?? boxes[1].getBoundingClientRect().top, say = e => clean(e.innerText ?? ''), fits = e => /^\W*Fixed price.*enter a price like 1299\.00\.$/.test(say(e));
    const hits = [...document.querySelectorAll('body *')].filter(e => fits(e) && drawn(host(e)) && ![...e.children].some(fits)), below = e => { const r = e.getBoundingClientRect(); return root.contains(e) && !d.contains(e) && r.top >= b.bottom - 1 && r.bottom <= next + 1 && r.left < b.right && r.right > b.left; };
    const one = hits.find(below); if (one) mark(one, 'said'); return hits.map(e => ({ words: say(e), under: below(e), ...plain(e.getBoundingClientRect()) }));`);
}
async function flat(l: Lead): Promise<Record<string, unknown>> {
  const all = await l.page.evaluate(`fetch("/api/admin/leadgen/offers/${l.id}").then(r => r.json())`), out: Record<string, unknown> = {};
  const walk = (v: unknown, path: string): void => { if (typeof v === "string" && /^\s*[{[]/.test(v)) try { return walk(JSON.parse(v), path); } catch { /* plain words */ } if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}/${k}`); else out[path] = v; };
  walk(all, "");
  return Object.fromEntries(Object.entries(out).filter(([k]) => !/updated|modified|revision/.test(k)));
}
function changed(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => q(a[k]) !== q(b[k])).map(k => `${k}: ${q(a[k])} became ${q(b[k])}`).slice(0, 12);
}
const OURS = /\/static_(bid_value|order)$/;
const without = (all: Record<string, unknown>) => Object.fromEntries(Object.entries(all).filter(([k]) => !OURS.test(k)));
const orderOf = (all: Record<string, unknown>) => Object.entries(all).find(([k]) => k.endsWith("/static_order"))?.[1];

hand("T292.1","Lead offer Card tab",async(width,step)=>{
  const l=await openLead(width),p=waits(l.page);
  try {
    await write(l,{static_order:1,static_bid_currency:"USD",banner_url_template:"https://partner.example.com/c?cid={click_id}"});
    await reload(l);
    const before=await flat(l);
    const store=async()=>{
      const now=await flat(l);
      return {price:(await stored(l)).price,order:orderOf(now),otherChanges:changed(without(before),without(now))};
    };
    await step("Read Card and open plus Value",async r=>{
      const t=await until(()=>measure(l),v=>v.rows.length===5&&v.buttons.length===2,"Card tab");
      const names=t.names.map(x=>x.words);
      r.panel={names,spoken:t.rows[2]?.aloud,labelStyles:t.names.map(x=>[x.size,x.caps,x.before===null?null:x.top-x.before]),
        boxes:t.rows.map(x=>[x.at.right-x.at.left,x.size,x.radius,x.name&&x.at.top-x.name.bottom]),
        buttons:t.buttons.map(x=>[x.words,x.top,x.bottom-x.top,x.radius,x.size])};
      await leadAt(l,"btn0").click();
      const list=await until(()=>measure(l),v=>v.values.length>0,"List of link values");
      const bad=list.values.filter((x,i)=>{
        const prev=list.values[i-1];
        return x.cut||Math.abs(x.size-10.5)>1||Math.abs(x.bottom-x.top-21)>1||Math.abs(parseFloat(x.radius)-7)>1||
          x.right>t.rows[0]!.at.right+1||(prev&&Math.abs(prev.top-x.top)<1&&Math.abs(x.left-prev.right-4)>1);
      });
      r.panel.values={count:list.values.length,first:list.values[0],outsideLimits:bad.map(x=>x.words)};
      await leadAt(l,"btn0").click();
      check(N(names)===N(NAMES)&&r.panel.spoken===NAMES[2]&&list.values.length===34&&!bad.length,"Unexpected Card labels or value geometry");
    });
    await step("Type order 3 and price 1,299 then Save",async r=>{
      await measure(l);const from=l.sent.length;
      await typeIn(p,leadAt(l,"box2"),"3");await typeIn(p,leadAt(l,"box0"),"1,299");
      await saveButton(p).first().click();
      r.panel=await until(()=>refusals(l),a=>a.length>0,"Price refusal");
      r.store=await store();r.save={writes:l.sent.length-from};
      check(r.panel.some((a:Said)=>a.under&&a.words===SAID)&&!r.save.writes&&!changed(before,await flat(l)).length,"Bad price was sent or misplaced refusal");
    });
    await step("Replace price with 8.25 and Save",async r=>{
      await measure(l);
      if(await leadAt(l,"box2").inputValue()!=="3")await typeIn(p,leadAt(l,"box2"),"3");
      await typeIn(p,leadAt(l,"box0"),"8.25");
      r.save=await writeStatus(p,/\/offers\//,()=>saveButton(p).first().click());
      await reload(l);r.store=await store();
      r.panel={afterReload:(await measure(l)).rows.map(x=>[x.name?.words,x.value])};
      check(r.store.price===8.25&&Number(r.store.order)===3&&!r.store.otherChanges.length&&Number(r.panel.afterReload[0][1])===8.25&&Number(r.panel.afterReload[2][1])===3,"Price or order did not round trip");
    });
  } finally {await l.close();}
});

import * as style from "./helpers/dyn-t304-rows";
type Paint={width:number;height:number;size:number;weight:number;font:string;line:number;viewport:number;minHeight:string[];maxWidth:string[]};
// Poll from the host. No injected wait script can run inside the section frame.
async function textPaint(page:Page,width:Width,canvas:boolean) {
  const mode=width===390?"mobile":"desktop";
  if(canvas){
    const switcher=at(page,'[data-canvas-switch="'+mode+'"]');
    if(await switcher.isVisible()&&await switcher.getAttribute("aria-pressed")!=="true")await switcher.click();
  }
  let last="";
  const script=`(() => {
    const e=[...document.querySelectorAll("body *")].find(x=>x.checkVisibility()&&x.offsetWidth&&
      [...x.childNodes].some(n=>n.nodeType===3&&n.data.trim()===${N(style.WORDS)}));
    if(!e||document.fonts.status==="loading")return null;
    const s=getComputedStyle(e), boxes=[];
    for(let b=e;b&&b.textContent.trim()===${N(style.WORDS)};b=b.parentElement)
      if(getComputedStyle(b).display!=="inline")boxes.push(b);
    if(!boxes.length)return null;
    return {viewport:innerWidth,width:Math.min(...boxes.map(x=>x.offsetWidth)),height:Math.max(...boxes.map(x=>x.offsetHeight)),
      size:parseFloat(s.fontSize),weight:Number(s.fontWeight),font:s.fontFamily.split(",")[0].replace(/["']/g,"").trim(),
      line:parseFloat(s.lineHeight)||0,minHeight:boxes.map(x=>getComputedStyle(x).minHeight),maxWidth:boxes.map(x=>getComputedStyle(x).maxWidth)};
  })()`;
  return until(async()=>{
    const target=canvas?await (await page.locator("#lg-studio-canvas-frame").elementHandle({timeout:15000}))?.contentFrame():page;
    return target?await target.evaluate(script) as Paint|null:null;
  },v=>{
    if(!v||!v.width||!v.height||(v.viewport<768)!==(width===390)){last="";return false;}
    const match=last===N(v);last=N(v);return match;
  },canvas?"Two matching canvas readings":"Two matching visitor readings") as Promise<Paint>;
}
async function readGuest(stage:Stage,width:Width){
  const v=waits(await stage.open(width,width===390?844:900));
  try {
    await v.goto("https://one.test/lg/winter-text");
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await button(v,"Continue").click();
    return await textPaint(v,width,false);
  } finally {await v.context().close();}
}
function textStyle(task:number):Run {
  const names=task===1?["Size"]:task===2?["Weight","Font"]:["Line height","Minimum height","Maximum width"];
  const initial:style.Given=task===1?{old:{size:"large"},look:{"text.size":20}}:
    task===2?{old:{weight:"bold",font:"system_sans"},look:{"text.weight":300,"text.font":"Poppins"}}:{};
  return async(width,step)=>{
    const w=await style.world(width,initial),p=waits(w.page);
    try {
      const quote=new URL(p.url()).searchParams.get("quote_id")??w.stage.db.prepare("SELECT public_id FROM leadgen_quotes WHERE quote_name='Winter' ORDER BY id DESC").get().public_id;
      w.stage.link("one",quote,"winter-text");
      const store=()=>Object.fromEntries(names.map(name=>[name,style.stored(w.part(),name)]));
      const current=async(name:string)=>until(()=>style.row(p,name),v=>v.controls>0,name+" control");
      const panelState=async(choices=false)=>{
        const rows:Obj={};
        for(const name of names){
          const a=await current(name);
          rows[name]={value:style.says(a),controls:a.controls,labels:a.times,boxes:a.boxes,desktop:a.computer,
            ...(a.refused?{refusal:a.refused}:{}),...(choices?{choices:a.choices}:{})};
        }
        return rows;
      };
      async function pick(name:string,choice:string,value?:string) {
        const before=await current(name);
        if(before.picked!==choice)await style.pick(p,name,choice);
        if(value!==undefined){
          await until(()=>style.row(p,name),a=>a.boxes===1,name+" numeric box");
          await style.type(p,name,value);
        }
        await until(()=>style.row(p,name),a=>style.says(a)===(value===undefined?choice:choice+" "+value),name+" "+choice);
      }
      async function commit(r:Reading,values:string[],desktop?:string[]){
        r.panel={...r.panel,edited:await panelState()};
        r.save=await style.save(w);
        r.store=store();
        await style.reload(w);
        r.panel.reload=await panelState();
        if(desktop){
          for(const name of names)await style.place(p,name,"computer");
          r.panel.computer=await panelState();
          for(const name of names)await style.place(p,name,"phone");
        }
        const errors:string[]=[];
        await Promise.all([textPaint(p,width,true).then(v=>r.canvas=v).catch(e=>errors.push(clean(e))),
          readGuest(w.stage,width).then(v=>r.visitor=v).catch(e=>errors.push(clean(e)))]);
        for(const [i,name] of names.entries()){
          const row=r.panel.reload[name];
          if(row.controls!==1||row.labels!==1||row.value!==values[i]||desktop&&r.panel.computer[name].value!==desktop[i])
            errors.push(name+" did not return as saved");
        }
        if(r.canvas&&r.visitor){
          for(const key of ["size","weight","font","line"])if(r.canvas[key]!==r.visitor[key])errors.push("Visitor differs on "+key);
        }
        check(r.save===200&&!errors.length,errors.join(", ")||"Save failed");
      }
      if(task===1){
        await step("Pick Small, Undo to 20 px, pick Small again and Save",async r=>{
          r.panel={initial:await panelState(true)};
          await pick("Size","Small");
          r.panel.small=await textPaint(p,width,true);
          await style.undo(p);
          await until(()=>current("Size"),a=>style.says(a)==="px 20","Undo to 20 px");
          r.panel.undo=await panelState();await pick("Size","Small");
          await commit(r,["Small"]);
          check(r.panel.initial.Size.value==="px 20"&&r.panel.reload.Size.boxes===0,"Size should have one active choice");
        });
        await step("Pick Large then px, type 5 and Save",async r=>{
          const before=N(w.part()),start=w.wire.asked.length;
          await pick("Size","Large");await pick("Size","px","5");
          await at(p,"#lg-section-save").click();
          const refusal=await until(()=>current("Size"),a=>!!a.refused,"Size refusal");
          r.save={refused:refusal.refused,writes:w.wire.asked.slice(start).map(a=>a.status)};
          r.panel=await panelState();r.store=store();
          r.canvas=await textPaint(p,width,true);
          r.visitor=await readGuest(w.stage,width);
          check(N(w.part())===before&&!r.save.writes.includes(200),"Refused size was stored");
        });
        await step("Choose Large and Save again",async r=>{
          await pick("Size","Large");await commit(r,["Large"]);
          check(r.store.Size.old==="large"&&r.store.Size.look===null,"Two sizes still stored");
        });
        await step("Reset Size to Role and Save",async r=>{
          await style.reset(p,"Size");
          await until(()=>current("Size"),a=>style.says(a)==="Role","Role after Reset");
          await commit(r,["Role"]);
          check(!r.panel.reload.Size.boxes,"Exact size box still open");
        });
      }else if(task===2){
        await step("Open Font and save System sans",async r=>{
          r.panel={initial:await panelState(true)};
          await pick("Font","System sans");await commit(r,["Light","System sans"]);
          check(N(r.panel.initial.Weight.choices)===N(style.WEIGHTS)&&!r.panel.initial.Weight.boxes,"Unexpected weight list");
        });
        await step("Pick phone Bold and Inter, desktop Black and Roboto, Save and reopen both lists",async r=>{
          await pick("Font","Inter");await pick("Weight","Bold");
          await style.place(p,"Weight","computer");await pick("Weight","Black");
          await style.place(p,"Font","computer");await pick("Font","Roboto");
          await commit(r,["Bold","Inter"],["Black","Roboto"]);
          check(r.canvas.font===(width===390?"Inter":"Roboto")&&r.canvas.weight===(width===390?700:900),"Wrong device font or weight");
        });
        await step("Clear desktop overrides, choose Role and Theme and Save",async r=>{
          for(const name of names){
          await style.place(p,name,"computer");
          const planned=p.waitForResponse(res=>res.request().method()==="POST"&&new URL(res.url()).pathname.endsWith("/looks/plan"));
          await style.reset(p,name);
          await (await planned).finished();
          await frames(p);
        }
        const resetStatus=await style.save(w);
        check(resetStatus===200,"Desktop reset was not saved");
        await style.reload(w);
        for(const name of names){
          check(style.stored(w.part(),name).computer===null,name+" desktop override remained");
          await style.place(p,name,"phone");
        }
        await style.pick(p,"Weight","Role");
        await style.pick(p,"Font","Theme");
        await commit(r,["Role","Theme"]);
        });
      }else{
        await step("Choose Large height and Medium width, type 40 px line height and Save",async r=>{
          r.panel={initial:await panelState(true)};
          await pick("Minimum height","Large");await pick("Maximum width","Medium");await pick("Line height","px","40");
          await commit(r,["px 40","Large","Medium"]);
          check(names.map(n=>r.panel.initial[n].value).join()==="Not set,Auto,Full"&&Math.abs(r.canvas.line-40)<1,"Defaults or pixel line height changed");
        });
        await step("Change Line height to times 1.8 and Save",async r=>{
          await pick("Line height","×","1.8");await commit(r,["× 1.8","Large","Medium"]);
          check(Math.abs(r.canvas.line-r.canvas.size*1.8)<1,"Line height multiplier missing");
        });
        await step("Type line height 1.5, minimum height 70 px and maximum width 200 px then Save",async r=>{
          await pick("Line height","×","1.5");await pick("Minimum height","px","70");await pick("Maximum width","px","200");
          await commit(r,["× 1.5","px 70","px 200"]);
          for(const view of [r.canvas,r.visitor])check(Math.abs(view.width-200)<2&&view.height>=69&&Math.abs(view.line-view.size*1.5)<1,"Saved dimensions not drawn");
        });
      }
    } finally {await w.close();}
  };
}
hand("T304.1","Text size in Style",textStyle(1));
hand("T304.2","Text weight and font",textStyle(2));
hand("T304.3","Line height and text dimensions",textStyle(3));
