import { it } from "vitest";
import type { Page, Locator } from "playwright";
import { spring, saveAt, saveCell, openStart, showGrid } from "./helpers/dyn-t142-page";
import { addField, chips, plus } from "./dyn-t211-page";
import { openPlace } from "./helpers/quote-tabs";
import { startWorld as cedar, enter, go } from "./helpers/dyn-t127-page";
import { editSection, openStage, EDITOR as stageEditor } from "./helpers/t39-stage";
import { openWorld as offerWorld, LINE, look, where } from "./helpers/dyn-t253";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { typeOver } from "./helpers/dyn-t03-rows";
import * as launch from "./helpers/dyn-t260";
import { save as saveSite, set as setSite, UNSURE } from "./helpers/dyn-t234-rig";
import * as once from "./helpers/dyn-t267";
import { questions, reloadAccept } from "./helpers/dyn-t271";
import { openWorld as products, saveButton, look as rateLook } from "./helpers/dyn-t244-offer";
import * as numbers from "./helpers/dyn-t275-number";
import { enter as routing, isOpen } from "./helpers/dyn-t128-page";
import { world as auctionWorld, here, row, lineCount, inRow, inWindow, type Here } from "./helpers/dyn-t249";
import { newRule } from "./helpers/dyn-t257";
import { FOURTH, redirect, addFaults, listFaults, seen, short, storeFaults } from "./helpers/dyn-t285";
import { confirmRuleDelete } from "./helpers/s0-studio-question";
import * as words from "./helpers/dyn-t305";
import { SETTINGS, TOOLS } from "./helpers/dyn-t290";

type Width = 390 | 1280;
type Reading = { save: unknown; panel: any; store: any; canvas: any; visitor: any; ERROR?: string };
type Step<W> = [string, string, (world: W, r: Reading) => Promise<void>];
const clean = (x: unknown) => String(x instanceof Error ? x.message : x).replace(/\s+/g, " ").replaceAll("|", "/").trim();
const visible = (root: Page | Locator, css: string) => root.locator(css).filter({visible:true}).first();
const btn = (root: Page | Locator, name: string | RegExp) => root.getByRole("button", {name, exact:true}).first();
function check(ok: unknown, reason: string) {
  if (!ok) throw Error(reason);
}
async function until<T>(read: () => Promise<T>, ready: (value:T) => boolean, what:string) {
  const end = Date.now() + 15000;
  for (;;) {
    const value = await read();
    if (ready(value)) return value;
    if (Date.now() >= end) throw Error(what + " was not seen, last reading " + JSON.stringify(value)?.slice(0,250));
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}
function hand<W extends {close: () => Promise<unknown>}>(task:string, name:string,
  start:(width:Width) => Promise<W>, steps:Step<W>[]) {
  for (const width of [390,1280] as const) it(task+" "+width+" "+name, async () => {
    let world:W | undefined;
    const errors:string[]=[];
    try {
      for (const [screen, action, run] of steps) {
        const r:Reading = {save:null,panel:null,store:null,canvas:null,visitor:null};
        try {
          world ??= await start(width);
          await run(world,r);
        } catch (e) {
          r.ERROR = "Could not finish step. " + clean(e).slice(0,430);
          errors.push(action+" — "+r.ERROR);
        }
        const prefix = ["HAND",task,screen,width,action].join("|")+"|";
        const line = () => prefix+JSON.stringify(r).replaceAll("|","\\u007c");
        for (const limit of [390,170,85]) {
          if (line().length < 2950) break;
          for (const k of ["panel","store","canvas","visitor","save"] as const) {
            const value = JSON.stringify(r[k]);
            if (value?.length > limit) r[k] = clean(r[k] instanceof Object ? value : r[k]).slice(0,limit-10)+"…";
          }
        }
        process.stdout.write(line()+"\n");
      }
    } finally { await world?.close(); }
    if (errors.length) throw Error(errors.join("\n").slice(0,1600));
  },150_000);
}
function watch(p:Page) { p.setDefaultTimeout(15000); p.setDefaultNavigationTimeout(15000); }
async function submit(p:Page, button:Locator, path:RegExp, r:Pick<Reading,"save">, method="PUT") {
  const [response] = await Promise.all([
    p.waitForResponse(x => x.request().method()===method && path.test(new URL(x.url()).pathname)),
    button.click()
  ]);
  r.save = response.status();
  await response.finished();
  if (!response.ok() && response.status()!==412) throw Error("Save returned HTTP "+response.status());
  return response;
}

async function values(width:Width) {
  const w = await spring(width);
  watch(w.p);
  w.p.removeAllListeners("dialog");
  w.p.on("dialog",d=>void d.accept().catch(()=>{}));
  return w;
}
async function stepVariable(p:Page) {
  await p.reload();
  await openPlace(p,"templates");
  await visible(p,'[data-tplbox-pick="progress"]').click();
  const panel=visible(p,'[data-insp-entry="theme-progress"]');
  const style=panel.locator('[data-insp-tab-btn="Style"]');
  if (await style.isVisible() && await style.getAttribute("aria-selected")!=="true") await style.click();
  await panel.locator('[data-insp-control="theme-progress/style/style"] select[data-progress-list]')
    .selectOption({label:"Named steps"});
  const step=visible(panel,"details.lg-progress-step");
  if (await step.getAttribute("open")===null) await step.locator(":scope > summary").click();
  return plus(step).first();
}
const picker = (p:Page) => visible(p,"#lg-dyn-var-picker");
async function inspectValues(add:Locator,r:Reading) {
  const p = add.page(), win = picker(p), search = win.getByLabel("Search values");
  await add.click();
  await win.locator("[data-dyn-var-list] button").first().waitFor();
  await search.focus();
  const appearance = await win.evaluate(root => {
    const {getComputedStyle,innerWidth,innerHeight}=globalThis as any;
    const style = (e:Element) => {
      const s = getComputedStyle(e);
      return [s.fontFamily.split(",")[0],s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.borderColor,s.borderRadius,s.padding];
    };
    const at = (s:string) => root.querySelector(s)!;
    const b = root.getBoundingClientRect(), list = at("[data-dyn-var-list]");
    return {title:at("h2").textContent, spoken:root.getAttribute("aria-label"), heading:style(at("h2")),
      window:style(root), fits:b.left>=0 && b.right<=innerWidth+1 && b.top>=0 && b.bottom<=innerHeight+1,
      row:style(at("fieldset button")),group:style(at("legend")),close:style(at("[data-dyn-var-close]")),
      search:style(at("input")),ring:getComputedStyle(at("input")).boxShadow,
      scroll:[getComputedStyle(list).overflowY,list.scrollHeight,list.clientHeight],
      eventNames:list.textContent?.includes("Event total time")};
  });
  r.panel = appearance;
  await win.locator("fieldset button").last().scrollIntoViewIfNeeded();
  r.panel.scrolled=await win.evaluate(e=>[e.scrollTop,e.querySelector("[data-dyn-var-list]")!.scrollTop]);
  await search.fill("zzz");
  const empty = win.getByText("No value found.",{exact:true});
  r.panel.empty = await empty.innerText();
  await btn(win,"Close").click();
  check(appearance.title==="Insert a value" && appearance.spoken===appearance.title && appearance.fits &&
    appearance.heading[1]==="13px" && appearance.window[6]==="9px" && appearance.row[6]==="7px","Picker title, size or fit changed");
}
hand("T211.1","Insert a value",values,[
  ["Event plan","Open Start, add field, press Variable and search zzz",async ({p},r) => {
    await inspectValues(await addField(p),r);
  }],
  ["Event plan","Reopen Variable with the list delayed and disconnected, then Close and try again",async ({p},r)=>{
    await p.reload(); await showGrid(p);
    const add=await addField(p), win=picker(p);
    const gate=await launch.hold(p,q=>/\/dyn\/variables\?/.test(q.url()));
    try {
      await add.click();
      await launch.isHeld(gate,"Loading values",15000);
      r.panel={waiting:await win.getByText("Loading…",{exact:true}).innerText()};
    } finally { await gate.drop(); }
    r.panel.alert=await win.getByRole("alert").innerText();
    r.panel.failedRows=await win.locator("fieldset button").count();
    await btn(win,"Close").click();
    await add.click();
    r.panel.reopened=await win.locator("fieldset button").first().innerText();
    await btn(win,"Close").click();
    check(r.panel.alert==="Values not loaded. Close, then open again." && !r.panel.failedRows,"Wrong failure or stale rows");
  }],
  ["Templates","Open Progress, choose Named steps, press Variable and search zzz",async ({p},r) => {
    await inspectValues(await stepVariable(p),r);
    check(!r.panel.eventNames,"Event names appeared in Templates");
  }]
]);
hand("T211.2","Short value names",values,[
  ["Event plan","Add spent and search event total, facebook click and device type",async ({p},r) => {
    await (await addField(p)).click();
    const win = picker(p), rows = win.locator("[data-dyn-var-list] button");
    await rows.first().waitFor();
    r.panel = {};
    for (const term of ["event total","facebook click","device type"]) {
      await win.getByLabel("Search values").fill(term);
      r.panel[term] = await rows.allInnerTexts();
    }
    const names=Object.values(r.panel).flat().map(value=>String(value).split(" · ")[0]).sort();
    check(names.join()==="Device type,Event total answered,Event total time,Facebook click ID,Facebook click cookie",
      "Short name searches returned different rows");
  }],
  ["Event plan","Pick Device type, Save cell, Save and reopen Start",async ({p,stored},r) => {
    if (!await picker(p).isVisible()) {
      await p.reload(); await showGrid(p); await (await addField(p)).click();
    }
    await picker(p).locator('[data-dyn-var-id="ready:device_type"]').click();
    await saveCell(p);
    await submit(p,saveAt(p,"Save"),/\/connectors$/,r);
    await visible(p,"[data-l11-status]").filter({hasText:/^Saved\.?$/i}).waitFor();
    await p.reload(); await showGrid(p); await openStart(p);
    r.store = (await stored()).plan.flatMap(row=>row.cells).find(c=>c.event==="Start")?.fields;
    r.panel = {"Mark below Variable":await until(()=>chips(p),v=>v.some(m=>m.text==="Device type"),"Stored variable mark")};
    const mark = r.panel["Mark below Variable"][0];
    check(mark.whole && mark.text==="Device type" && mark.font==="10.5px" &&
      JSON.stringify(r.store).includes("ready:device_type"),"Device type binding or label changed");
  }],
  ["Templates","Open Named steps, expand the first step and read Variable names",async ({p},r)=>{
    await (await stepVariable(p)).click();
    const win=picker(p);
    await win.locator("fieldset button").first().waitFor();
    const rows=await win.locator("fieldset button").allInnerTexts();
    r.panel={groups:await win.locator("legend").allInnerTexts(),shortNames:rows.filter(x=>/^(Device type|Facebook click|Event total)/.test(x))};
    await btn(win,"Close").click();
    check(r.panel.shortNames.length===3 && !rows.some(x=>x.startsWith("Event total")),"Event names or short names differ in Templates");
  }]
]);

async function fold(p:Page, name:RegExp, r:Reading) {
  watch(p);
  const head = p.locator("details > summary:visible").filter({hasText:name}).first();
  const parent = head.locator("..");
  await head.waitFor();
  const state = () => head.evaluate(el => {
    const {getComputedStyle}=globalThis as any;
    const d = el.parentElement!, s = getComputedStyle(el), sign = getComputedStyle(el,"::after");
    return {name:el.textContent,open:d.hasAttribute("open"),sign:sign.content,signSize:sign.fontSize,
      line:getComputedStyle(d).borderTop,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,
      padding:s.padding,height:d.getBoundingClientRect().height};
  });
  const saves = () => p.getByRole("button",{name:/^Save\b/}).evaluateAll(els=>els.map(e=>[e.textContent,e.matches(":disabled")]));
  if ((await state()).open) await head.click();
  const sent:string[] = [];
  const record = (req:import("playwright").Request) => {
    if (/POST|PUT|PATCH|DELETE/.test(req.method()) && !/preview|check-save|validate-payload/.test(req.url()))
      sent.push(req.method()+" "+new URL(req.url()).pathname);
  };
  p.on("request", record);
  try {
    const closed = await state(), before = await saves();
    r.panel = {closed,before,sent};
    for (const how of ["click","Enter"]) {
      const press = () => how==="click" ? head.click() : head.press("Enter");
      await press();
      const opened = await until(state,v=>v.open,"Open fold");
      r.panel[how] = {sign:opened.sign, contents:clean(await parent.innerText()).slice(0,140)};
      await press();
      await until(state,v=>!v.open,"Closed fold");
    }
    r.panel.after = await saves();
    check(closed.sign.includes("▸") && r.panel.click.sign.includes("▾") && r.panel.Enter.sign.includes("▾") &&
      closed.size==="11.5px" && closed.height>=33 && closed.height<=35 && closed.line.includes("228, 232, 239") &&
      !sent.length && JSON.stringify(before)===JSON.stringify(r.panel.after),"Fold style, network or Save state changed");
  } finally { p.off("request",record); }
}
hand("T232.1","Shared folds",cedar,[
  ["Page frame background","Toggle Size and place by click and Enter",async (w,r)=>{
    watch(w.page); await enter(w); await go(w,"Layout Background");
    await fold(w.page,/^Size and place$/,r);
  }],
  ["Section timing","Choose Details in Layers and toggle Parts by click and Enter",async (w,r)=>{
    const p=w.page;
    await p.goto(editSection(w.ids.Details!,w.quote));
    await visible(p,"[data-outline-current-section]").click();
    await p.locator(".studio-cell-inspector [data-insp-tab-btn]:visible").filter({hasText:/^Timing$/}).click();
    await fold(p,/^Parts$/,r);
  }]
]);

async function offers(width:Width) {
  const w = await offerWorld();
  async function open() {
    const p = await w.kit.open(width,width===390?844:900);
    watch(p);
    await p.goto(EDITOR+"/admin/leadgen/offers/"+w.id+"/edit");
    return p;
  }
  try {
    const p = await open(), other = await open();
    return {p,other,stored:w.stored,close:w.close};
  } catch(e) { await w.close(); throw e; }
}
const version = /\/payload-schemas$/;
const lower = (p:Page) => btn(p,"Save a new version");
const labelBox = (p:Page) => visible(p,'[data-pb-field="label"]');
async function fieldLabel(p:Page, field:string, words?:string) {
  const node = visible(p,'[data-pb-select="'+field+'"]');
  if (!await node.isVisible()) await visible(p,'[data-insp-tab-btn="What it sends"]').click();
  await node.click();
  const box = labelBox(p);
  if (words!==undefined) {
    await typeOver(p,box,words);
    await box.blur();
  }
  return box.inputValue();
}
async function competing(p:Page,other:Page,r:Reading) {
  await fieldLabel(p,"zip","Here");
  await fieldLabel(other,"city","There");
  const saved = await submit(other,lower(other),version,r,"POST");
  check(saved.status()===201,"City label save failed");
}
async function conflict(p:Page,top:boolean,r:Reading) {
  const statuses:number[] = [];
  const record = (res:import("playwright").Response) => {
    if (/\/offers\/[^/]+(\/payload-schemas)?$/.test(new URL(res.url()).pathname) && res.request().method()!=="GET")
      statuses.push(res.status());
  };
  p.on("response",record);
  try {
    await submit(p,top?visible(p,"[data-insp-host-save]"):lower(p),version,r,"POST");
    r.save = statuses;
    await p.getByText(LINE,{exact:true}).first().waitFor();
    const l=await look(p);
    const position = where(l,top?"a":"b");
    r.panel = {warning:LINE, copies:l.count, alert:l.alert, position, typed:await labelBox(p).inputValue()};
    check(statuses.join()===(top?"412,200,412":"412") && l.count===1 && l.alert && position.side!=="elsewhere" &&
      r.panel.typed==="Here","Save responses, warning placement or retained label changed");
  } finally { p.off("response",record); }
}
hand("T253.1","Two offer windows",offers,[
  ["What it sends","Type Here for zip, save There for city in another window, then Save a new version here",async ({p,other,stored},r)=>{
    await competing(p,other,r);
    const before = stored();
    try { await conflict(p,false,r); }
    finally { r.store = stored(); }
    check(before.city==="There" && JSON.stringify(before)===JSON.stringify(r.store),"The other version was overwritten");
  }],
  ["Lead offer","Retry Save on top with the same zip label",async ({p,stored},r)=>{
    try { await conflict(p,true,r); }
    finally { r.store = stored(); }
    check(r.store.city==="There" && !r.store.zip && r.store.newest===r.store.inUse,"Wrong active version after refusal");
  }],
  ["What it sends","Reload, type Here again, Save a new version and reload both fields",async ({p,stored},r)=>{
    await p.reload();
    await fieldLabel(p,"zip","Here");
    await submit(p,lower(p),version,r,"POST");
    await p.reload();
    r.store=stored();
    r.panel={zip:await fieldLabel(p,"zip"),city:await fieldLabel(p,"city"),"Warnings after reload":await p.getByText(LINE).count()};
    check(r.save===201 && r.panel.zip==="Here" && r.panel.city==="There" && !r.panel["Warnings after reload"] &&
      r.store.newest===r.store.inUse && r.store.count===3,"Both labels should survive reload in one active version");
  }]
]);

async function activation(width:Width) {
  const t=await launch.startTrial("Launch status",width);
  watch(t.r.page);
  return {t,close:t.r.close};
}
async function statusPress(t:launch.Trial,r:Reading,state:launch.State,warning?:string) {
  await launch.toStatus(t);
  const one=await launch.press(t,state);
  const writes=launch.writesOf(t,one);
  r.save=writes.map(s=>[s.path,s.status]);
  r.store=launch.store(t.r);
  r.panel={marked:await launch.marked(t.r.page),"Message above tabs":(await launch.readOver(t.r.page)).texts,questions:launch.askedOf(t,one)};
  check(!one.failed && r.panel["Message above tabs"].join() === (warning??"") &&
    (warning===UNSURE ? !r.panel.marked.includes("Draft") : r.panel.marked.join()===(warning?"Active":state)),
    one.failed || "Wrong status or message above tabs");
  return writes;
}
hand("T260.1","Launch status",activation,[
  ["Activation status","Switch West on at west1, Save, Publish anyway and press Archived while saving",async ({t},r)=>{
    const p=t.r.page;
    await setSite(p,"West",{on:true,address:"west1"});
    const gate=await launch.hold(p,q=>launch.isWrite(q)&&q.url().endsWith("/activation/west"));
    const saving=saveSite(t.r,"West",{once:true});
    saving.catch(()=>{});
    try {
      await launch.isHeld(gate,"West save",15000);
      const writes=await statusPress(t,r,"Archived",launch.busy("Archived"));
      check(!writes.length && !r.panel.questions.length,"Busy press sent a request or asked a question");
    } finally {
      await gate.letGo();
      r.save={status:r.save,west:(await saving).map(s=>s.status)};
      r.store=launch.store(t.r);
    }
  }],
  ["Activation status","Press Active after West finishes saving",async ({t},r)=>{
    const writes=await statusPress(t,r,"Active");
    check(!writes.length && !r.panel.questions.length && r.store.West.on,"Active should clear the warning without writing");
  }],
  ["Activation status","Press Draft and confirm with the first reply cut",async ({t},r)=>{
    await t.r.cutNext();
    const writes=await statusPress(t,r,"Draft",UNSURE);
    r.panel.cut=await t.r.wasCut();
    check(writes.length===1 && r.panel.cut && !r.store.East.on,"East switch off was not stored before losing the answer");
  }],
  ["Activation status","Press Draft again, confirm and reload Status",async ({t},r)=>{
    const previous=t.r.sent.at(-1);
    const writes=await statusPress(t,r,"Draft");
    await t.r.reload(); await launch.toStatus(t);
    r.panel.reloaded=await launch.marked(t.r.page);
    r.store=launch.store(t.r);
    check(previous && writes[0]?.body===previous.body && writes[0]?.path===previous.path &&
      !r.store.East.on && !r.store.West.on && r.store.East.address==="join" && r.store.West.address==="west1" &&
      r.panel.reloaded.join()==="Draft","Draft retry, addresses or status after reload changed");
  }]
]);

hand("T267.1","Keep unsaved offer fields",async width=>{
  const w=await offerWorld();
  try {
    const h=await w.here(width);
    const other=await w.kit.open(width,width===390?844:900);
    watch(h.p); watch(other);
    await other.goto(EDITOR+"/admin/leadgen/offers/"+w.id+"/edit");
    return {w,h,p:h.p,other,stored:w.stored,close:w.close};
  } catch(e) { await w.close(); throw e; }
},[
  ["Lead offer","Save competing city, press Save on top, reload and choose Stay",async ({p,other,stored},r)=>{
    const asked=once.questions(p);
    await competing(p,other,r);
    await conflict(p,true,r);
    const stay=await once.reloadStay(p,asked);
    r.panel.afterReload={...stay,label:await labelBox(p).inputValue(),warning:await p.getByText(LINE,{exact:true}).isVisible()};
    r.store=stored();
    check(!stay.gone && stay.asked.join()==="beforeunload" && r.panel.afterReload.label==="Here" &&
      r.panel.afterReload.warning,"Expected one leave question with label and warning retained");
  }],
  ["What it sends","Reload and leave, type Here, press Save a new version twice during one save, then reload",async ({w,h,p,stored},r)=>{
    const accepted=await reloadAccept(p,questions(p));
    check(accepted.gone && accepted.asked.join()==="beforeunload","Expected one leave question before returning");
    await h.zip();
    const initial=stored();
    const {state,presses}=await once.intoHeld(w,h,"a");
    try {
      const errors=await once.whileHeld(h,state);
      for(let i=0;i<presses;i++){
        await once.pressAt(p,state.hold.story);
        errors.push(...await once.whileHeld(h,state));
      }
      await once.letGo(h,state);
      errors.push(...await once.afterwards(w,h,state));
      r.save=state.hold.posts.map(x=>x.status);
      r.panel={button:"Save a new version",before:state.box,story:state.hold.story,typed:await h.kept()};
      check(!errors.length,errors.join(", "));
      const leaving=questions(p);
      leaving.answer="accept";
      await h.reload();
      r.store=stored();
      r.panel.reloaded=await h.kept();
      check(!leaving.seen.length && !state.hold.late() && state.hold.posts.length===1 &&
        r.save[0]===201 && r.store.count===initial.count+1 && r.store.newest===r.store.inUse &&
        r.panel.reloaded==="Here","Unexpected leave prompt, version count or reloaded label");
    } finally { state.hold.release(); }
  }]
]);

async function currency(width:Width) {
  const w=await products(width);
  try {
    watch(w.page);
    await numbers.showRates(w.page);
    if (await numbers.rateBox(w.page).count()) await numbers.typeKeys(w.page,numbers.rateBox(w.page),"1.5");
    else await numbers.newRate(w.page,"DE","EUR","1.5");
    await submit(w.page,saveButton(w.page),/\/dyn\/l8\/offers\//,{save:null});
    check(await numbers.rateStored(w)===1.5,"Starting rate was not saved");
    await w.reload();
    await numbers.showRates(w.page);
    w.sent.length=0;
    return w;
  } catch(e) { await w.close(); throw e; }
}
hand("T275.1","Currency rate",currency,[
  ["Payment currency display","Type 1,299 in Rate and press Save",async (w,r)=>{
    const p=w.page, rate=numbers.rateBox(p), warning="Rate: type 1.299 or 1299.";
    await numbers.typeKeys(p,rate,"1,299");
    await saveButton(p).click();
    await until(()=>numbers.redLines(p),lines=>w.sent.length>0 || lines.filter(t=>t===warning).length===2,"Both Rate warnings");
    r.panel={warning, ...await rateLook(p,rate,warning)};
    r.save={requests:w.sent.length}; r.store=await numbers.rateStored(w);
    check(!w.sent.length && r.store===1.5 && r.panel.under && r.panel.atSave && r.panel.focus &&
      r.panel.value==="1,299","Ambiguous Rate must stop at the box and Save");
  }],
  ["Payment currency display","Replace Rate with 0,8, Tab, Save and reload Payment",async (w,r)=>{
    const p=w.page, rate=numbers.rateBox(p), from=w.sent.length;
    await numbers.typeKeys(p,rate,"0,8"); await rate.press("Tab");
    r.panel={"Rate after Tab":await rate.inputValue()};
    await submit(p,saveButton(p),/\/dyn\/l8\/offers\//,r);
    await w.reload(); await numbers.showRates(p);
    r.panel.afterReload=await rate.inputValue();
    r.panel.redLines=await numbers.redLines(p);
    r.store=await numbers.rateStored(w);
    check(w.sent.length===from+1 && r.store===0.8 && r.panel["Rate after Tab"]==="0.8" && r.panel.afterReload==="0.8" &&
      !r.panel.redLines.length,"Rate should round trip as 0.8 with one Save");
  }]
]);
const routingValues=(w:Parameters<typeof numbers.ruleStored>[0]) => ({
  multiplier:numbers.ruleStored(w,"multiplier"),redirect:numbers.ruleStored(w,"percent")
});
hand("T275.2","Routing decimals",numbers.ruleWorld,[
  ["Routing rules","Edit More actions, type FB multiplier 1,299 and press Save rule",async (w,r)=>{
    const p=w.page, warning="FB multiplier: type 1.299 or 1299.";
    watch(p);
    const from=w.writes.length;
    await numbers.typeKeys(p,await numbers.mark(p,"multiplier"),"1,299");
    await btn(p,"Save rule").click();
    const lines=await until(()=>numbers.redLines(p),v=>v.includes(warning)||w.writes.length>from,"Multiplier refusal");
    r.panel={lines,...await numbers.under(p,warning),open:await isOpen(p)};
    r.save={requests:w.writes.length-from}; r.store=routingValues(w);
    check(w.writes.length===from && r.panel.open && r.panel.focus && r.panel.gap!=null &&
      r.panel.value==="1,299" && r.store.multiplier===1.5,"Ambiguous multiplier escaped the box");
  }],
  ["Routing rules","Correct FB multiplier, type Redirect % 1,299 and press Save rule",async (w,r)=>{
    const p=w.page, warning="Redirect %: type 1.299 or 1299.", from=w.writes.length;
    if (!await isOpen(p)) await numbers.edit(w);
    await numbers.typeKeys(p,await numbers.mark(p,"multiplier"),"0,8");
    await numbers.typeKeys(p,await numbers.mark(p,"percent"),"1,299");
    await btn(p,"Save rule").click();
    const lines=await until(()=>numbers.redLines(p),v=>v.includes(warning)||w.writes.length>from,"Redirect refusal");
    r.panel={lines,...await numbers.under(p,warning),open:await isOpen(p)};
    r.save={requests:w.writes.length-from}; r.store=routingValues(w);
    check(w.writes.length===from && r.panel.open && r.panel.focus && r.panel.gap!=null &&
      r.panel.value==="1,299" && r.store.redirect===20,"Ambiguous percentage escaped the box");
  }],
  ["Routing rules","Type FB multiplier 0,8 and Redirect % 12,5, Save rule, reload and Edit",async (w,r)=>{
    const p=w.page, from=w.writes.length;
    if (!await isOpen(p)) await numbers.edit(w);
    await numbers.typeKeys(p,await numbers.mark(p,"multiplier"),"0,8");
    await numbers.typeKeys(p,await numbers.mark(p,"percent"),"12,5");
    const both=(s:string)=>/×\s?0\.8/.test(s) && /12\.5\s?%/.test(s);
    const sentence=await visible(p,"[data-qr-sentence]").innerText();
    r.panel={sentence};
    await submit(p,btn(p,"Save rule"),/\/routing-rules\//,r,"PATCH");
    r.store=routingValues(w);
    await until(()=>isOpen(p),v=>!v,"Rule editor closing");
    await routing(w); await numbers.edit(w);
    r.panel.multiplier=await (await numbers.mark(p,"multiplier")).inputValue();
    r.panel.redirect=await (await numbers.mark(p,"percent")).inputValue();
    check(both(sentence) && w.writes.length===from+1 && r.store.multiplier===0.8 && r.store.redirect===12.5 &&
      r.panel.multiplier==="0.8" && r.panel.redirect==="12.5","Rule sentence, stored decimals or reopened fields disagree");
  }]
]);

async function auction(width:Width) {
  const w=await auctionWorld({full:true});
  try {
    const h=await here(w,width);
    watch(h.p);
    await h.load();
    return {h,width,close:w.close};
  } catch(e) { await w.close(); throw e; }
}
const rulesInStore=(h:Here)=>h.w.rules().filter(x=>!x.deleted_at&&!/deleted|archived/.test(x.status))
  .map(x=>[x.rule_name,x.rule_type,x.status,x.priority]);
const rulesOnPage=async (p:Page)=>(await seen(p)).map(short);
async function rowChange(h:Here,r:Reading,name:string,action:string,method:string) {
  const {p}=h, from=h.log.length;
  await inRow(p,name,action).click();
  if (action==="Delete") await confirmRuleDelete(p,name);
  await until(async()=>h.writes(from),a=>a.some(x=>x.status>0),action+" response");
  r.store=rulesInStore(h);
  await h.load();
  r.panel={afterReload:await rulesOnPage(p)};
  const writes=h.writes(from);
  r.save=writes.map(x=>[x.method,x.status]);
  const faults=await storeFaults(p,h.w,"after "+action);
  check(writes.length===1 && writes[0]?.method===method && Math.floor(writes[0].status/100)===2 && !faults.length,
    faults.join(", ") || "Expected one successful "+method);
}
hand("T285.1","Offer rule layout",auction,[
  ["Auction Offer rules","Pick variant A and read the names, status and buttons",async ({h,width},r)=>{
    r.panel={rows:await rulesOnPage(h.p),buttons:await h.p.locator("[data-frr-row]:visible button").allInnerTexts()};
    r.store=rulesInStore(h);
    const faults=await listFaults(h.p,width);
    check(!faults.length,faults.join(", "));
  }],
  ["Auction Offer rules","Press New rule below the list then Cancel",async ({h},r)=>{
    const p=h.p, from=h.log.length, faults=await addFaults(p);
    await newRule(p);
    const title=await visible(p,"#lg-frr-modal-title").innerText();
    await inWindow(p,"Cancel").click();
    await visible(p,"#lg-frr-modal-title").waitFor({state:"hidden"});
    r.panel={title,afterCancel:await rulesOnPage(p)};
    r.store=rulesInStore(h);
    check(title==="New rule" && !h.writes(from).length && r.panel.afterCancel.length===3 && !faults.length,
      faults.join(", ") || "Cancel changed the list or left the editor open");
  }],
  ["Auction Offer rules","Disable No renters and reload the rules",async ({h},r)=>{
    await rowChange(h,r,"No renters","Disable","PATCH");
    check(h.w.one(h.w.renters)?.status==="disabled","No renters should be disabled");
  }],
  ["Auction Offer rules","Duplicate Winter and reload the rules",async ({h},r)=>{
    await rowChange(h,r,"Winter","Duplicate","POST");
    check(await row(h.p,"Winter (copy)").isVisible(),"Winter copy missing after reload");
  }]
]);

async function facebook(width:Width) {
  const s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
  try {
    const offer=await s.send("POST","/offers",{offer_name:"Winter loan",provider:"Winter",activity:"quote_funnel",
      vertical:"finance",placements:["default"],offer_type:"cpl",conversion_tracking_method:"s2s_postback",
      calls_provider_api:false,bid_source:"static",static_bid_value:12.5,cap_enabled:false,
      banner_url_template:"https://loan.example/go",status:"active"});
    const path="/offers/"+offer.public_id;
    await s.send("PATCH",path,{clickout_meta_conversion:true,clickout_meta_dataset_id:"1234567890",
      clickout_meta_event_name:"Lead",clickout_meta_value_multiplier:1,clickout_meta_value:7.5});
    const stored=async()=>{
      const record=await s.send("GET",path);
      return Object.fromEntries(Object.entries(record.offer??record).filter(([key])=>key.startsWith("clickout_meta_")||key==="static_bid_value"));
    };
    const p=await s.open(width,width===390?844:900);
    watch(p);
    const writes:string[]=[];
    p.on("request",q=>{ if (q.method()==="PATCH" && new URL(q.url()).pathname.endsWith(path)) writes.push(q.method()); });
    await p.goto(stageEditor+"/admin/leadgen"+path+"/edit");
    return {p,width,stored,initial:await stored(),writes,close:()=>s.close()};
  } catch(e) { await s.close(); throw e; }
}
async function clickFold(p:Page) {
  const summary=p.locator('[data-insp-tab="Partner"] details > summary').filter({hasText:"Facebook click event"}).first();
  if (!await summary.isVisible()) await visible(p,'[data-insp-tab-btn="Partner"]').click();
  const root=summary.locator("..");
  if (await root.getAttribute("open")===null) await summary.click();
  const fixed=visible(root,'[data-insp-control$="/fixed-value-per-click"] input');
  await until(()=>fixed.inputValue(),Boolean,"Filled Fixed value");
  return {root,fixed};
}
hand("T294.1","Facebook click event",facebook,[
  ["Lead offer Partner","Open Facebook click event and read the switch and boxes",async ({p,width,stored},r)=>{
    const {root}=await clickFold(p);
    const labels=await root.locator(".form-label:visible").allInnerTexts();
    const boxes=await root.locator("input:visible,select:visible").evaluateAll(els=>els.map((e:any)=>{
      const s=(globalThis as any).getComputedStyle(e);
      return {value:e.type==="checkbox"?e.checked:e.value,width:Math.round(e.getBoundingClientRect().width),size:s.fontSize,radius:s.borderRadius};
    }));
    r.panel={labels,boxes,switches:await root.getByRole("switch").count()};
    r.store=await stored();
    const full=width===390?334:540;
    check(labels.join()==="Send on click,Dataset ID,Facebook event,Value multiplier,Fixed value,Test event code,Facebook status" &&
      r.panel.switches===1 && boxes[0]?.value===true && boxes.length===6 &&
      boxes.slice(1).every((box,i)=>Math.abs(box.width-([2,3].includes(i)?full/2:full))<=1 && box.radius==="7px"),
      "Partner labels, switch or box widths differ");
  }],
  ["Facebook click event","Type Fixed value 1,299 and press Save",async ({p,stored,writes},r)=>{
    const {root,fixed}=await clickFold(p), from=writes.length;
    await numbers.typeKeys(p,fixed,"1,299"); await saveButton(p).click();
    const message=root.getByText("Fixed value: enter a price like 1299.00.",{exact:true}).first();
    r.panel={typed:await fixed.inputValue(),refusal:await message.innerText()};
    r.store=await stored(); r.save={requests:writes.length-from};
    check(writes.length===from && r.store.clickout_meta_value===7.5 && r.panel.typed==="1,299","Ambiguous click value was changed or sent");
  }],
  ["Facebook click event","Replace Fixed value with 8.25, Save and reload Partner",async ({p,stored,writes,initial},r)=>{
    const {fixed}=await clickFold(p), from=writes.length;
    await numbers.typeKeys(p,fixed,"8.25");
    await submit(p,saveButton(p),/\/offers\/lgo_\w+\/?$/,r,"PATCH");
    await p.reload();
    const again=await clickFold(p);
    r.panel={fixedValue:await again.fixed.inputValue(),fold:clean(await again.root.innerText())};
    r.store=await stored();
    check(writes.length===from+1 && Number(r.panel.fixedValue)===8.25 && r.store.clickout_meta_value===8.25 &&
      Object.keys(initial).every(k=>k==="clickout_meta_value" || initial[k]===r.store[k]),"Fixed value or other click settings changed unexpectedly");
  }]
]);

async function variants(width:Width,kind:"split"|"actions"|"redirect") {
  const w=await auctionWorld({full:true});
  try {
    const versions=kind==="split"?await words.second(w):null;
    if (kind==="redirect") await redirect(w);
    const o=await words.page(w,width);
    watch(o.p);
    return {...o,versions,close:w.close};
  } catch(e) { await w.close(); throw e; }
}
const links=(p:Page)=>p.locator('a[href*="p16-settings="]:visible,a[href*="/dyn/r6-p16/scr-funnel-offer-rules?"]:visible')
  .evaluateAll(els=>els.map(e=>({name:e.textContent,href:e.getAttribute("href")})));
async function hint(p:Page,text:string) {
  const message=await p.getByText(text,{exact:true}).first().innerText();
  const remaining=await links(p);
  check(!remaining.length,"Variant links remained above the list");
  return message;
}
async function split(p:Page,quote:string,id:string,name:string) {
  const settings=p.getByRole("link",{name:SETTINGS,exact:true});
  await until(()=>links(p),v=>v.length===2 && v.every(x=>x.href?.includes(id)),"Two links for selected variant");
  const line=clean(await settings.locator("..").innerText());
  const faults=await words.topFaults(p,quote,id,name);
  check(!faults.length,faults.join(", "));
  return {line,variant:await p.locator("#lg-frr-variant").inputValue(),links:await links(p)};
}
hand("T305.1","Variant hints and links",width=>variants(width,"split"),[
  ["Offer rules selectors","Pick the quote, choose Fresh start and clear the quote",async (o,r)=>{
    await o.visit();
    await o.choose("quote",o.h.w.quote);
    r.panel={quoteOnly:await hint(o.p,words.HINTS.one)};
    await o.choose("funnel",{label:"Fresh start"});
    r.panel.funnelOnly=await hint(o.p,words.HINTS.two);
    await o.choose("quote","");
    r.panel.none=await hint(o.p,words.HINTS.none);
  }],
  ["Offer rules selectors","Pick B with Evening split then switch to A",async (o,r)=>{
    await o.byHand("B");
    r.panel={B:await split(o.p,o.h.w.quote,o.versions!.b,words.EVENING)};
    await o.choose("variant",{label:"A"});
    r.panel.A=await split(o.p,o.h.w.quote,o.versions!.a,"No split selected");
  }],
  ["Funnel rules","Open the link to B and press Funnel tools then Funnel rules",async (o,r)=>{
    const {p,versions,h}=o;
    await o.visit("&quote="+h.w.quote+"&version="+versions!.b);
    r.panel=await split(p,h.w.quote,versions!.b,words.EVENING);
    await p.getByRole("link",{name:TOOLS,exact:true}).click();
    await p.waitForURL(u=>u.pathname.endsWith("/dyn/r6-p16/scr-funnel-offer-rules"));
    await p.getByText(words.ONLY,{exact:true}).first().waitFor();
    r.panel.opened=p.url();
    r.panel.rules=await p.locator("tbody tr:visible").allInnerTexts();
    check(!await p.getByText("Winter",{exact:true}).isVisible(),"Variant A rule appeared on B");
  }]
]);

async function rejected(o:words.Open,r:Reading,action:"Disable"|"Duplicate") {
  const {p,h,net}=o, refused=action==="Disable", message=refused?words.REFUSED:words.UNSURE;
  await o.byHand();
  const before=rulesInStore(h), from=h.log.length;
  net.way=refused?"refused":"dropped";
  try {
    await inRow(p,"Winter",action).click();
    const warning=p.getByText(message,{exact:true}).filter({visible:true});
    await warning.first().waitFor();
    r.panel={warning:await warning.allInnerTexts(),rows:await rulesOnPage(p)};
    r.store=rulesInStore(h);
    const responses=h.writes(from).map(x=>[x.method,x.status] as const);
    r.save=responses;
    const faults=await storeFaults(p,h.w,"after "+action);
    check(r.panel.warning.length===1 && !(await words.foreign(p)).length && !faults.length &&
      responses.length===1 && responses[0]?.[1]===(refused?422:-1) && JSON.stringify(r.store)===JSON.stringify(before),
      faults.join(", ") || "Refusal, list or stored rules changed");
  } finally { net.way="right"; }
}
hand("T305.2","Offer rule actions",width=>variants(width,"actions"),[
  ["Offer rule deletion","Press Delete for Winter in the row and editor, Cancel both questions",async (o,r)=>{
    await o.byHand();
    const {p,h}=o, from=h.log.length;
    r.panel={questions:[]};
    for (const place of ["row","editor"]) {
      if (place==="editor") await h.edit("Winter");
      await (place==="row"?inRow(p,"Winter","Delete"):inWindow(p,"Delete")).click();
      const dialog=p.getByRole("dialog",{name:"Delete “Winter”?",exact:true});
      r.panel.questions.push(clean(await dialog.innerText()));
      await btn(dialog,"Cancel").click();
      await dialog.waitFor({state:"hidden"});
      if (place==="editor" && await inWindow(p,"Cancel").isVisible()) await inWindow(p,"Cancel").click();
    }
    r.panel.rows=await rulesOnPage(p); r.store=rulesInStore(h);
    check(!h.writes(from).length && await row(p,"Winter").isVisible() && r.store.length===3,"Cancel changed the rules");
  }],
  ["Offer rule list","Press Disable for Winter with the save refused",(o,r)=>rejected(o,r,"Disable")],
  ["Offer rule list","Press Duplicate for Winter with the connection lost",(o,r)=>rejected(o,r,"Duplicate")],
  ["Offer rule list","Disable No renters, delete Winter, confirm Delete and reload",async (o,r)=>{
    const {h,p}=o;
    await o.byHand();
    const from=h.log.length;
    await inRow(p,"No renters","Disable").click();
    await inRow(p,"No renters","Enable").waitFor();
    await inRow(p,"Winter","Delete").click();
    await confirmRuleDelete(p,"Winter");
    await row(p,"Winter").waitFor({state:"hidden"});
    const responses=h.writes(from).map(x=>[x.method,x.status] as const);
    r.save=responses;
    await h.load();
    r.panel={afterReload:await rulesOnPage(p)}; r.store=rulesInStore(h);
    check(responses.length===2 && responses.every(x=>x[1]>=200 && x[1]<300) &&
      h.w.one(h.w.renters)?.status==="disabled" && !r.store.some((x:string[])=>x[0]==="Winter") &&
      !(await storeFaults(p,h.w,"after reload")).length,"Disable or Delete failed to persist");
  }]
]);

const retry=(p:Page)=>visible(p,"[data-look-retry]");
async function missingLinks(o:words.Open,r:Reading) {
  const {p}=o;
  await retry(p).waitFor();
  r.panel={alert:clean(await retry(p).locator("..").innerText()),copies:await p.locator("[data-look-retry]:visible").count(),
    rules:await rulesOnPage(p),links:await links(p)};
  r.store=rulesInStore(o.h);
  check(r.panel.alert==="Not loaded. Retry" && r.panel.copies===1 && r.panel.rules.length===4 &&
    !r.panel.links.length && !(await words.foreign(p)).length,"Single retry warning or rule list missing");
}
hand("T305.3","Redirect and retry",width=>variants(width,"redirect"),[
  ["Offer rule redirect","Pick variant A and inspect Straight to the loan",async (o,r)=>{
    await o.byHand();
    const item=o.p.locator("[data-frr-row]:visible").filter({hasText:FOURTH}), note=item.getByText(words.NEVER,{exact:true});
    r.panel={warning:await note.innerText(),lines:await lineCount(note),disable:await btn(item,"Disable").isVisible(),
      copies:await o.p.getByText(words.NEVER,{exact:true}).count()};
    r.store=rulesInStore(o.h);
    check(r.panel.lines===1 && r.panel.disable && r.panel.copies===1,"Redirect note or Disable out of place");
  }],
  ["Offer rule links","Reopen variant A with Split unavailable and press Retry",async (o,r)=>{
    o.net.top="server";
    await o.byHand();
    await missingLinks(o,r);
    const first=r.panel.alert, count=o.net.failed.length;
    await retry(o.p).click();
    await until(async()=>o.net.failed.length,v=>v>count,"Failed retry");
    await missingLinks(o,r); r.panel.first=first;
  }],
  ["Offer rule links","Press Retry with the links available again",async (o,r)=>{
    o.net.top="";
    await retry(o.p).click();
    await o.p.getByRole("link",{name:TOOLS,exact:true}).waitFor();
    const id=await o.p.locator("#lg-frr-variant").inputValue();
    r.panel={links:await links(o.p),retry:await retry(o.p).isVisible(),rules:await rulesOnPage(o.p)};
    r.store=rulesInStore(o.h);
    check(!r.panel.retry && r.panel.rules.length===4 && r.panel.links.length===2 &&
      r.panel.links.every((a:any)=>a.href.includes(id)),"Retry did not restore the selected variant links");
  }]
]);
