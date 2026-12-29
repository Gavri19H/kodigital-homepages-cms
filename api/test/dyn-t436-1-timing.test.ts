import { afterAll, describe, expect, it } from "vitest";
import { API, button, editSection, go, openStage, seen, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { judge, labels, twice, picture, breakIt, noteBreak, type Region, type Finding } from "./helpers/cms-design";

const top = "[data-studio-topbar]", layers = ".studio-cell-library", panel = ".studio-cell-inspector";
const phone = "#lg-studio-canvas-frame", canvas = ".studio-cell-canvas";
const N = JSON.stringify;
const at = (p: Page | Locator, selector: string) => p.locator(selector).filter({ visible: true }).first();
const inspector = (p: Page) => at(p, panel);
const frames = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const js = <T>(p: Page, script: string) => p.evaluate(script) as Promise<T>;
const titleTiming = (p: Page) => at(inspector(p), '[data-part-start="title"]');
const parts = (p: Page) => inspector(p).locator("summary").filter({ visible: true, hasText: /^\s*Parts\s*$/i }).first();
const heads = (p: Page) => inspector(p).locator("[data-timing-part] > [role=button]").filter({ visible: true });
const order = ["Title", "Text", "Address", "Choice", "Button"];
const ids = ["title", "body", "address", "choice", "meadow", "harbour", "orchard", "valley", "card", "next"];
type Check = (ok: boolean, what: string, got: unknown) => void;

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
const longText = "Water runs down from the hills to the lake all year";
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
  await at(p, "[data-insp-save-status]:text-is('Saved.')").waitFor({ timeout: 10000 });
  await p.waitForLoadState("load");
  await at(p, "[data-outline-current-section]").waitFor();
  await frames(p);
}
async function mapCity(p: Page) {
  await at(p, '[data-outline-qid="address"] > [data-outline-row]').click();
  const entry = at(p, panel + ' [data-insp-entry="part-address"]');
  await entry.waitFor();
  const row = entry.locator('[data-inspector-map-offer][data-inspector-map-key="home_city"]').filter({ has: p.locator("span").filter({ hasText: /^Alpha$/ }) });
  for (const target of [entry.locator('[data-insp-control$="/where-the-answer-goes"]'), row]) {
    for (let i = 0; i < 6; i++) {
      const fold = at(target.first(), "xpath=ancestor::details[not(@open)]/summary");
      if (!await fold.isVisible()) break;
      await fold.click();
      await frames(p);
    }
  }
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
async function sequence(p: Page) {
  await button(inspector(p), "One after another").click();
  await settle(p);
}
async function stored(p: Page) {
  await sequence(p);
  await save(p);
  await timing(p);
}
async function choose(p: Page, name: string, keyboard = false) {
  const row = heads(p).filter({ hasText: new RegExp("\\b" + name + "\\b", "i") }).first();
  const plain = inspector(p).getByText(new RegExp("^"+name+"\\s*·")).filter({visible:true}).first();
  if (await row.isVisible()) {
    if (keyboard) {
      await row.focus();
      await p.keyboard.press("Enter");
    } else await row.click();
  } else if (await plain.isVisible()) {
    if (keyboard) { await plain.focus(); await p.keyboard.press("Enter") }
    else await plain.click();
  }
  await settle(p);
}

// The panel may contain two independently scrolling lists. Only their viewports,
// never their offscreen children, count towards its height.
// T226.3 shows Starts as a list or a choice bar according to the available width.
const timingFields = 'select[data-timing-starts]:has(option:checked),[data-timing-starts] + [data-choice-bar] button[aria-pressed=true],[data-timing-wait] input';
const panelJS = `
  const root=document.querySelector("${panel}"), rect=e=>e.getBoundingClientRect(),
    visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>1 && rect(e).height>1,
    all=(s,where=root)=>[...where.querySelectorAll(s)].filter(visible),
    own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim(),
    clean=e=>(e.innerText??"").replace(/\\s+/g," ").trim(),
    scrolling=e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1,
    rows=all("[data-timing-part] > [role=button]"),
    summary=all("summary").find(e=>/^Parts$/i.test(clean(e))),
    fold=summary?.closest("details"),
    moves=all("button",fold||root).filter(e=>/↓/.test(clean(e)));
  function moveRow(b){
    let a=b.parentElement;
    while(a!==root&&!/[a-z]/i.test(clean(a)))a=a.parentElement;
    return a;
  }
  function listOf(items){
    for(let a=items[0]?.parentElement;a&&a!==root;a=a.parentElement)
      if(a.contains(items.at(-1))&&scrolling(a))return a;
  }
  function whole(e,bounds){
    const r=rect(e);
    return r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1;
  }
`;
const region: Region = {
  root: panel, tabs: ["Content", "Timing", "Show when"], tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true
};
const barItems = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
async function layout(p: Page) {
  return js<Finding[]>(p, `(()=>{
    ${panelJS}
    const out=[],fail=(what,data)=>out.push({rule:"Layout",says:what+" "+JSON.stringify(data)});
    const bar=document.querySelector("${top}"), items=${N(barItems)}.map(s=>all(s,bar)[0]);
    const boxes=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
    if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))
      fail("Back, name, status, Checks, menu, Preview and Save in one row",items.map(e=>e&&[clean(e),rect(e)]));
    if(boxes.some((r,i)=>!r.width||!r.height||i&&
      (innerWidth===390?r.top<boxes[i-1].bottom-1:r.left<boxes[i-1].right-1))||
      innerWidth===1280&&(Math.abs(boxes[0].width-230)>1||Math.abs(boxes[2].width-270)>1))
      fail("Layers, canvas and settings",boxes);
    const frame=rect(document.querySelector("${phone}"));
    const devices=all('*',document.body).filter(e=>/^(Phone|Desktop)$/.test(own(e)));
    const picked=devices.filter(e=>[e,e.parentElement].some(x=>
      getComputedStyle(x).backgroundColor==="rgb(27, 58, 92)"||x.matches('[aria-pressed=true],[aria-selected=true]'))).map(own);
    if(frame.width<=0||frame.width>=frame.height||picked.includes("Desktop"))
      fail("opens on Phone",{frame,picked});
    return out;
  })()`);
}
async function canvasCheck(p: Page) {
  return js<Finding[]>(p, `(()=>{
    const frame=document.querySelector("${phone}"),d=frame?.contentDocument,out=[];
    const bad=says=>out.push({rule:"Canvas",says});
    if(!d?.body.innerText.includes("Lake")||!d.body.innerText.includes("Water")){bad("missing Lake or Water "+d?.body.innerText);return out;}
    const range=d.createRange(), walker=d.createTreeWalker(d.body,4);
    const names=[...d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility()&&e.innerText.trim());
    for(const name of names){
      if(!name.matches(":hover")&&!name.closest("[aria-selected=true]"))out.push({rule:"Canvas",says:"idle name "+name.innerText});
      const b=name.getBoundingClientRect();
      walker.currentNode=d.body;
      for(let n;n=walker.nextNode();){
        if(name.contains(n)||!n.data.trim()||!n.parentElement.checkVisibility())continue;
        range.selectNodeContents(n);
        for(const r of range.getClientRects())if(Math.min(b.right,r.right)-Math.max(b.left,r.left)>=1&&Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>=1)
          bad("name "+name.innerText+" covers "+n.data.trim());
      }
    }
    return out;
  })()`);
}
async function once(p: Page) {
  const controls = await js<string[]>(p, `(()=>{
    ${panelJS}
    return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean);
  })()`);
  return [...twice(await labels(p, panel)), ...twice(controls)];
}

import * as part from "./helpers/dyn-t226-page";
import { world436, watch } from "./helpers/dyn-t436-stage";
import { design as panelDesign, SECTION } from "./helpers/dyn-t436-design";
const widths=[390,1280] as const;
const short=(e:unknown)=>String(e).replace(/\s+/g," ").slice(0,650);
const full=async(p:Page)=>{
 if(!await p.locator("[data-builder-studio][data-timing-view]").count())await at(p,"[data-timing-open]").click();
 await settle(p);
};
const asEd=(p:Page)=>{const ed=p as unknown as part.Ed;ed.busy??=new Set();return ed};
for(const [i,width] of widths.entries())describe("piece "+(42+i),()=>{
 const open=async()=>{
   const s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
   try{
     const url=await lake(s,true,longText),p=await s.open(width,width===390?844:900);
     p.setDefaultTimeout(6000);p.setDefaultNavigationTimeout(15000);
     await go(p,url);await mapCity(p);await timing(p);
     return {s,p}
   }catch(e){await s.close();throw e}
 };
 let shared:ReturnType<typeof open>|undefined;
 afterAll(async()=>{if(shared)await shared.then(({s})=>s.close(),()=>{})},60000);
 function row(key:string,action:string,body:(p:Page)=>Promise<void>){
   it(key+" "+action+" "+width,async()=>{
     try{const {p}=await(shared??=open());await body(p)}
     catch(e){throw Error(action+" — "+short(e))}
   },90000)
 }
 row("T436.4-17 S0:BUTTON-WAIT-TWO-PLACES","Button Content links to Timing, only Timing edits the wait",async p=>{
   await at(p,'[data-outline-qid="next"] [data-outline-row]').click();
   await at(inspector(p),'[data-insp-tab-btn="Content"]').click();await settle(p);
   const link=inspector(p).locator('button,a,[role=button]').filter({visible:true,hasText:/Timing/}).first();
   expect(await link.isVisible(),"Button Content needs a Timing link, saw "+await seen(inspector(p))).toBe(true);
   expect(await inspector(p).locator('[data-insp-control$="/can-be-tapped"],[data-insp-control$="/wait-after-the-button-appears"]').filter({visible:true}).count()).toBe(0);
   await link.click();await settle(p);
   expect(await at(inspector(p),'[data-insp-tab-btn="Timing"]').getAttribute("aria-selected")).toBe("true");
   expect(await seen(inspector(p))).toContain("Can be tapped");
 });
 row("T436.4-26 S0:PARTS-ARROW-FOCUS","Space on Valley down then up preserves the same keyboard target",async p=>{
   await timing(p);
   const summary=parts(p);
   if(!await summary.evaluate((e:any)=>e.closest("details").open))await summary.click();
   for(const arrow of ["↓","↑"]){
     const key=async()=>js<number>(p,"(()=>{"+panelJS+"return moves.findIndex(b=>/Valley/.test(clean(moveRow(b))))})()");
     const before=await key();expect(before,"Parts should name Valley").toBeGreaterThanOrEqual(0);
     const b=inspector(p).locator("button").filter({visible:true,hasText:arrow}).nth(before);
     await b.focus();await p.keyboard.press("Space");await settle(p);
     const after=await key();
     expect.soft(after,"Valley moved one row").toBe(before+(arrow==="↓"?1:-1));
     expect.soft(await js(p,"(()=>{"+panelJS+"const b=document.activeElement;return [clean(b),moves.some(x=>/Valley/.test(clean(moveRow(x)))&&moveRow(x).contains(b))]})()"),"active button and part").toEqual([arrow,true]);
   }
 });
 row("T436.4-23 S0:ON-SCROLL-TRACK-GOES","On scroll keeps the track space",async p=>{
   await timing(p);await choose(p,"Title");
   const y=()=>js<number>(p,"(()=>{"+panelJS+"const r=all('[data-part-start]')[0],b=all('[data-timing-starts],select,button',r)[0];return rect(b).top-rect(r.closest('[data-timing-part]')||r.parentElement).top})()");
   await part.choose(asEd(p),"With screen");const before=await y();
   await part.choose(asEd(p),"On scroll");await settle(p);
   expect(Math.abs(await y()-before),"Starts boxes should move at most one pixel").toBeLessThanOrEqual(1);
 });
 row("T436.4-22 S0:TIMING-FULL-VIEW","Open full timing, prototype layout, scale, Starts bar and exit line",async p=>{
   await full(p);await choose(p,"Title");
   await picture(p,"full-timing");
   const state=await js<Obj>(p,"(()=>{"+panelJS+`
     const strip=all('[data-timing-track]')[0]?.parentElement.parentElement;
     const bounds=rect(strip),words=clean(root),scale=all("*",root).filter(x=>/^\\d+(?:\\.\\d+)?\\s*s$/.test(own(x))&&rect(x).top>=rect(rows.at(-1)).bottom-1);
     return {before:words.split("Screen timeline")[0],ticks:scale.map(own),bars:rows.length,
       beside:innerWidth<1280||bounds.right<=rect(document.querySelector(".studio-cell-canvas")).left+1,
       marker:all("*",root).some(x=>{const s=getComputedStyle(x),b=rect(x);return b.height>bounds.height*.6&&b.width<=4&&[s.borderLeftColor,s.backgroundColor].some(c=>/^rgb\\(2\\d\\d, [0-9]{1,2},/.test(c))})}
   })()`);
   expect.soft(state.before).not.toMatch(/Parts appear|\bParts\b/);
   expect.soft(state.bars).toBeGreaterThanOrEqual(10);
   expect.soft(state.beside,"timeline left of canvas").toBe(true);
   expect.soft(state.ticks.length,"graduated scale under bars").toBeGreaterThanOrEqual(2);
   expect.soft(await part.readRow(asEd(p))).toMatchObject({kind:"bar",names:["With screen","After previous","At time","On scroll"]});
   const findings=[...await judge(p,region),...await once(p),...await canvasCheck(p)];
   expect.soft(findings.map(f=>f.rule+" "+f.says).join(" | ")).toBe("");
 });
 row("T436.4-21 P04:R4-15","Drag Text right, Save and reload the new start",async p=>{
   await full(p);
   const track=at(p,'[data-timing-part="body"] [data-timing-track]');
   const box=await track.boundingBox(),bar=await track.locator("i").first().boundingBox();
   if(!box||!bar)throw Error("Text needs a visible timing bar");
   const start=bar.x+bar.width/2,dy=bar.y+bar.height/2;
   await p.mouse.move(start,dy);await p.mouse.down();await p.mouse.move(start+box.width*.3,dy,{steps:12});await p.mouse.up();await settle(p);
   const read=async()=>{await choose(p,"Text");const r=await part.readRow(asEd(p));return [r.picked,Number(r.value)] as const};
   const changed=await read();
   expect(changed[0],"drag sets an absolute start").toBe("At time");
   expect(changed[1],"dragging right increases start").toBeGreaterThan(0);
   await part.save(asEd(p));await p.reload();await timing(p);await full(p);expect(await read()).toEqual(changed);
 });
 row("T436.4-21 P04:R4-15","Move on after time draws a labelled vertical marker",async p=>{
   await full(p);
   const option=inspector(p).getByText(/^(After time|After a time|After a delay)$/i).filter({visible:true}).first();
   if(await option.isVisible())await option.click();
   else await at(inspector(p),'select:has(option:text-matches("after.*time|after.*delay","i"))').evaluate((e:any)=>{e.selectedIndex=[...e.options].findIndex(x=>/after.*time|after.*delay/i.test(x.text));e.dispatchEvent(new Event("change",{bubbles:true}))});
   await settle(p);
   expect(await seen(inspector(p)),"exit at labelled seconds").toMatch(/moves on\s*\d+(?:\.\d+)?\s*s/i);
   const line=await js<boolean>(p,"(()=>{"+panelJS+`
     const first=rect(all('[data-timing-track]')[0]),last=rect(all('[data-timing-track]').at(-1));
     return all("*").some(x=>{const b=rect(x),s=getComputedStyle(x);return b.top<=first.top+2&&b.bottom>=last.bottom-2&&b.width<5&&b.left>=first.left&&b.left<=first.right&&[s.borderLeftColor,s.backgroundColor].some(c=>/^rgb\\(2\\d\\d, [0-9]{1,2},/.test(c))})
   })()`);
   expect(line,"red line across every track").toBe(true);
 });
});

for(const [i,width] of widths.entries())describe("piece "+(44+i),()=>{
 it("T436.4-19 S0:CHECKS-WAIT-OR-AT refuse Desktop Reset on older wait "+width,async()=>{
   const w=await part.world(["part-button"],false,[],{button:{"motion.in.delay_ms":1500,"motion.in.delay_ms@desktop":2000}});
   try{
     const one=w.parts.get("part-button")!,p=await part.openEditor(w.s,one,width);
     await part.animation(p,one.q);await part.timing(p);
     await part.vis(p,"[data-timing-desktop]").first().click();await part.quiet(p);
     let refused=0;
     await p.route("**/looks/plan*",async route=>{
       const r=route.request(),d=r.method()==="POST"?r.postDataJSON():null;
       if(d?.part?.questionId===one.q&&Object.keys(d.changes??{}).some(k=>k.startsWith("motion.in.delay_ms"))){
         refused++;return route.fulfill({status:422,json:{code:"unknown",error:"zebra"}})
       }await route.fallback()
     });
     await part.vis(p,"[data-timing-wait]").first().locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reset']][1]").locator("button",{hasText:/^\s*Reset\s*$/}).last().click();
     await part.quiet(p);
     expect(refused,"Desktop Reset must be refused").toBeGreaterThan(0);
     const name=(await part.readRow(p)).name;expect(name).toBe("At");
     for(let n=0;n<3&&!await p.locator("[data-check-rows]").first().isVisible();n++){await p.locator("[data-studio-validation-chip]").filter({visible:true}).first().click();await p.waitForTimeout(600)}
     const says=await p.locator("[data-check-rows]").first().innerText();
     expect(says.replace(/\s+/g," ")).toContain("Button · "+name);
     expect(says).not.toContain("zebra");
   }finally{await w.close()}
 },90000);
 it("T436.4-20 S0:TIMING-ONE-AFTER-WAIT inherited Wait and explicit At zero in both captions "+width,async()=>{
   const w=await part.world(["part-button"],false,[],{button:{"motion.in.start":"show","motion.in.delay_ms":1500}});
   try{
     const one=w.parts.get("part-button")!,p=await part.openEditor(w.s,one,width);
     await part.animation(p,one.q);await part.timing(p);
     const display=async(re:RegExp)=>{
       const row=await part.readRow(p);const text=await p.locator('[data-timing-part="'+one.q+'"]').first().innerText();
       expect.soft(text.replace(/\s+/g," "),"timing caption").toMatch(re);
       await part.animation(p,one.q);
       expect.soft((await part.readLine(p)).texts.join(" "),"blue line").toMatch(re);
       await part.timing(p);return row
     };
     await display(/At(?: time)?\s*1\.5/i);
     await sequence(p as unknown as Page);await part.quiet(p);
     await display(/after previous.*1\.5/i);
     await part.choose(p,"At time");await part.type(p,"0");await display(/At time/i);
     const bad:string[]=[];await panelDesign(p,bad,"panel-timing-starts",SECTION,true);
     if(bad.length)throw Error(bad.join(" | "));
   }finally{await w.close()}
 },90000);
 for(const [entry,kind,key] of [["part-choice","gap","T436.4-24 S0:TIMELINE-ITEM-GAP"],["part-contact","contact","T436.4-25 S0:CONTACT-TIMELINE-SHORT"]] as const){
   it(key+" compare last child to bar end "+width,async()=>{
     const w=await world436(kind);
     try{
       const one=await w.part(entry),p=await part.openEditor(w.s,one,width);
       await timing(p as unknown as Page);
       const row=p.locator('[data-timing-part="'+one.q+'"]').first();
       const range=(await row.innerText()).match(/([\d.]+)\s*s to ([\d.]+)\s*s/);
       expect(range,"timeline needs a start and end").toBeTruthy();
       const v=await watch(w,one,width);
       expect(v.there,"visitor part present").toBe(true);
       expect(v.finish,"last visible item after title").toBeGreaterThan(0);
       expect(Math.abs(Number(range![2])-v.finish),"bar end should match last item "+v.finish).toBeLessThan(.11);
       if(kind==="contact")expect(Number(range![2])).toBeCloseTo(1.78,2);
       else expect(Number(range![2])-Number(range![1])).toBeGreaterThan(.4);
     }finally{await w.close()}
   },90000)
 }
});

