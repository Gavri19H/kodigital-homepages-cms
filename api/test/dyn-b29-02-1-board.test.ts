import { describe, it, expect } from "vitest";


const browser = describe.skipIf(process.env.B29_BROWSER !== "1");
const widths = [390,1280];

it("Settings keeps April when a second editor saves May from an old form", {timeout:400000}, async () => {
  const { createDb, addSite, call, page }=await import("./helpers/x06-a2-sqlite");
  const db = createDb();
  try {
    addSite(db,"east","East","finance");
    const html = await page(db,"/admin/settings?site_id=east");
    const version = Number(html.match(/data-settings-version="(\d+)"/)?.[1] ?? 1);
    const save = (tagline:string) => call(db,"PATCH","/api/admin/settings",{
      site_id:"east", settings_version:version, updates:{ tagline, site_name:"Spring" }
    });
    expect((await save("April")).status).toBe(200);
    expect((await save("May")).status).toBe(409);
    expect(await page(db,"/admin/settings?site_id=east")).toContain('value="April"');
    expect(html).toContain('data-settings-version="'+version+'"');
  } finally { db.close(); }
});

import {readFileSync} from "node:fs";

it("Classic frame fields match the frozen editor",{timeout:400000},async()=>{
  const {QUOTE_EDITOR_SCRIPT}=await import("../src/admin/leadgen/quotes-tabs/funnel");
  const fields=(s:string)=>s.match(/var FRAME_FIELD_OF = .+;/)?.[0];
  expect(fields(QUOTE_EDITOR_SCRIPT)).toEqual(fields(readFileSync("test/fixtures/p3a-presplit/editor-full.html","utf8")));
});

import {runInNewContext} from "node:vm";
import {miniDocument} from "./helpers/mini-dom";
import {connectionScript} from "../src/admin/leadgen/inspector/widgets/r6/p16-bindings";
import {module as library} from "../src/admin/leadgen/studio/library-box";
import {kebabMenuScript} from "../src/admin/templates/layout";


const source=(file:string)=>readFileSync("src/admin/leadgen/"+file+".ts","utf8");
it("Connection failures say Could not save the connection",async()=>{
  let press!:Function;
  const output={textContent:""},setting={value:"April"};
  const form={elements:{setting},addEventListener:(_:string,fn:Function)=>press=fn,querySelector:()=>output};
  runInNewContext(connectionScript("'/url'","'April'","'tag'","'key'"),{document:{getElementById:()=>form},fetch:async()=>Response.json({error:"private"},{status:500})});
  setting.value="May";await press({preventDefault(){}});
  expect(output.textContent).toBe("Could not save the connection.");
  expect(source("../../public/leadgen/dynamic/r6-p16/mapping")).not.toContain("textContent = error.message");
});
it("A menu with only 10 pixels below opens above its button",()=>{
  const menu:any={style:{},parentNode:null,getBoundingClientRect:()=>({bottom:890,left:15,height:100})};
  const toggle={getBoundingClientRect:()=>({top:760,bottom:790,right:200}),setAttribute(){}};
  const script=kebabMenuScript.slice(kebabMenuScript.indexOf("function openKebab(")).split("\n  }")[0]+"\n  }";
  runInNewContext(script+";openKebab(toggle,menu)",{document:{body:null},window:{innerHeight:800,innerWidth:390},location:{search:""},menu,toggle});
  expect(menu.style.top).toBe("660px");
});
it("Logo colours include Primary color, hex and the shared picker",{timeout:400000},async()=>{
  const {settingsPage}=await import("../src/admin/templates/settings");
  const html=settingsPage([{id:"east",name:"East"}],{},"east");
  expect(html).toContain("Primary color");
  expect(html).toContain('data-pick-colour data-brand-key="tw-brand" value="#1ba8c8"');
  expect(html).toContain("Choose colour");
});
it("Settings uses Clear site and scrolls to the selected tab",{timeout:400000},async()=>{
  const {settingsPage}=await import("../src/admin/templates/settings");
  const html=settingsPage([{id:"east"}],{},"east");
  expect(html).toContain(">Clear site<");
  expect(html).toContain("revealTab(this)");
});
it("Keyboard users can search and place a library section",()=>{
  expect(library.script).toContain("search.focus()");
  expect(library.script).toContain("keydown");
  expect(library.script).toContain("ArrowDown");
});
it("A section name stays inside its library button",()=>{
  expect(library.css).toMatch(/data-library-sections\] button[^{]*\{[^}]*white-space:normal/);
});
it("Test link is selectable and read only",()=>{
  const script=source("inspector/quote-offer-screens");
  const result=script.slice(script.indexOf("function otherSites"),script.indexOf("function prepareTestLinks"));
  expect(result).toContain("readOnly = true");
  expect(result).toContain("disabled = false");
});
it("Undo supplies the restored words to inline text editing",()=>{
  const script=source("ui-section-studio"),start=script.indexOf("function onCanvasDblClick");
  const code=script.slice(start,script.indexOf("startInlineEdit(host",start));
  expect(code).toContain("ref.node.props");
});
browser.each(widths)("Canvas %i",width=>{
  it("Undo then double-click edits Welcome and keeps it after Save",async()=>{
  const {stage:gift}=await import("./helpers/dyn-t215-rig");
    const t=await gift(width);
    try{
      await t.load();
      const canvas=t.p.frameLocator("#lg-studio-canvas-frame");
      const line=canvas.locator('[data-question-id="t_line"]');
      await line.dblclick();await t.p.keyboard.press("ControlOrMeta+a");await t.p.keyboard.insertText("Gone");await t.p.keyboard.press("Enter");
      await expect.poll(()=>line.innerText()).toContain("Gone");
      await t.p.locator('[data-studio-act="undo"]:visible').first().click();
      await line.dblclick();
      expect(await canvas.locator('[contenteditable=true]').innerText()).toContain("Welcome");
      await t.p.keyboard.press("Enter");
      await t.p.getByRole("button",{name:"Save",exact:true}).first().click();
      await expect.poll(async()=>JSON.stringify((await t.s.send("GET","/sections/"+t.first)).content_json)).not.toContain("Gone");
    }finally{await t.s.close();}
  },90000);
});

it("A refusal scrolls into sight for Edit a copy and new lead offers",()=>{
  for(const [file,fn] of [["ui-section-studio","function feedback("],["ui-offers","function setTopError("]]){
    const text=source(file), start=text.indexOf(fn);
    expect(text.slice(start,start+520)).toContain("scrollIntoView");
  }
});
it("Test failed and Test Passed cannot share an offer row",()=>{
  const script=source("ui-offers");
  expect(script.slice(script.indexOf("function renderOfferRow"),script.indexOf("function renderOfferRow")+3000)).toContain("test_failed");
});

browser.each(widths)("Save feedback %i",width=>{
  it("New lead offer shows its refusal immediately",async()=>{
    const {openStage,EDITOR}=await import("./helpers/t39-stage");
    const s=await openStage({seedOffers:false});
    try {
      const p=await s.open(width,width===390?844:900);
      await p.goto(EDITOR+"/admin/leadgen/offers/new");
      await p.locator("#lg-offer-modal-save").click();
      const line=p.locator("#lg-offer-modal-error");
      await line.waitFor();
      expect(await line.evaluate(e=>e.getBoundingClientRect().top>=0&&e.getBoundingClientRect().bottom<=innerHeight)).toBe(true);
    } finally {await s.close();}
  },90000);
  it("Edit a copy shows an unanswered Save beside the open prompt",async()=>{
    const {startEditor}=await import("./helpers/dyn-t452-copy");
    const s=await startEditor();
    try {
      const {page:p}=await s.open(width);
      await p.route("**/api/admin/leadgen/**",r=>r.request().method()==="POST"?r.abort():r.fallback());
      await p.locator("[data-insp-edit-copy]").click();
      const box=p.locator("dialog:visible,[role=dialog]:visible,[role=alertdialog]:visible").first();
      await box.getByRole("button",{name:"Copy",exact:true}).click();
      const line=p.locator("[data-insp-save-status]");
      await expect.poll(()=>line.innerText()).toContain("Save not confirmed");
      expect(await line.evaluate(e=>e.getBoundingClientRect().top>=0&&e.getBoundingClientRect().bottom<=innerHeight)).toBe(true);
    } finally {await s.stop();}
  },90000);
});
