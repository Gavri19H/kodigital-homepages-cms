import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {sections,content,show} from "./helpers/dyn-t352-pieces";
import {line,settle,pressAndHear,stands,dot} from "./helpers/dyn-t247-pieces";
import {editor,type Obj} from "./helpers/t41-stage";
import {world,phone,panel} from "./helpers/dyn-t226-page";
import {Row,setup} from "./helpers/dyn-t309-table";
import {setting,remove,arrange} from "./helpers/dyn-t331-pieces";
import {check,design,focused,long,named,press} from "./helpers/dyn-t452-screen";
import {labels,noteBreak,twice} from "./helpers/cms-design";
import type {Locator,Page} from "playwright";
import {EDITOR} from "./helpers/t39-stage";

const bar="[data-studio-topbar]", dirty="[data-studio-dirty-indicator]";
const status=(p:Page)=>p.locator("#lg-section-error:visible,[role=alert]:visible,[data-insp-save-status]:visible,.form-success:visible").allInnerTexts().then(xs=>xs.join(" "));
const shown=(l:Locator)=>l.evaluateAll((es:any[])=>es.some(e=>{
  const w=e.ownerDocument.defaultView,b=e.getBoundingClientRect(),c=w.getComputedStyle(e);
  if(!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||parseFloat(c.fontSize)<11 ||
     b.left<0 || b.right>w.innerWidth+1 || b.top<0 || b.bottom>w.innerHeight+1 || b.width<25 || b.height<10) return false;
  for(let a=e.parentElement;a;a=a.parentElement){
    const r=a.getBoundingClientRect();
    if(w.getComputedStyle(a).overflowX!=="visible" && (b.left<r.left-1||b.right>r.right+1)) return false;
  }
  return true;
}));
const nameChange=async(p:Page,value=long)=>{await named(p).fill(value);await named(p).press("Tab");await settle(p);};
const stored=(r:Row)=>r.w.s.send("GET",r.section);
const saved=async(r:Row)=> {
  const n=r.replies.asked.length;
  const error=await pressAndHear(r.p,r.saveButton,r.mine,line(r.p,"Saved."));
  check("Save → Saved. once, no dirty mark",[error,r.replies.asked.length-n,await dot(r.p,false)],["",1,""]);
};
async function retry(r:Row) {
  const p=r.p;
  r.replies.way="lost";
  const reads:string[]=[];
  p.on("request",req=>{if(new URL(req.url()).pathname.endsWith(r.section)) reads.push(req.method());});
  await pressAndHear(p,r.saveButton,r.mine,line(p,"Save not confirmed. Try again."));
  return async()=>{
    const sent=r.replies.asked.length;
    if(await r.saveButton.isEnabled() && !await line(p,"Saved.").count()){
      await r.saveButton.click();
      const all=press(p,"Save for all");
      if(await all.isVisible()) await all.click();
      await stands(line(p,"Saved."));
    }
    check("Lost reply → read first",reads.slice(reads.indexOf("PATCH")+1)[0],"GET");
    check("Save again → no duplicate",r.replies.asked.length,sent);
    check("Recover → clean",[await status(p).then(x=>/changed in another|not confirmed|not saved/i.test(x)),await dot(p,false)],[false,""]);
  };
}
for (const [i,width] of [390,1280].entries()) {
  describe("piece "+(8+i),()=>{
    const section=sections(width);
    let active=false, undone="", words=false, visible=false, savedVisible=false, old="";
    let failure="";
    it("T452.1-2 S0:SAVE-RELOAD-LOSES-KEYBOARD "+width+"px",async()=>{
      try {
        await section("save","HE",async r=>{
          const p=r.p;
          old=await named(p).inputValue();
          await nameChange(p);
          await dot(p,true);
          const mark=p.locator(dirty);
          words=await mark.evaluate((e:any)=>/unsaved changes/i.test(e.innerText) && parseFloat(e.ownerDocument.defaultView.getComputedStyle(e).fontSize)>=11 && e.clientWidth>20);
          visible=await shown(mark);
          await design(p,"unsaved",bar).catch(e=>check("Unsaved design",String(e),"measured"));
          await r.saveButton.focus();
          await saved(r);
          active=await focused(r.saveButton);
          savedVisible=await shown(line(p,"Saved."));
          check("Save section name → stored",(await stored(r)).section_name,long);
          await p.keyboard.press("Control+z");
          await settle(p);
          undone=await named(p).inputValue();
        });
      } catch(e){failure=String(e).split("\n")[0]!;}
      check("Save → focus Save",[failure,active],["",true]);
    },90000);
    it("T452.1-3 S0:UNDO-RIGHT-AFTER-SAVE "+width+"px",()=>check("Save, Ctrl+Z → old name",[failure,undone],["",old]));
    it("T452.1-9 S0:UNSAVED-DOT "+width+"px",()=>check("Edit → readable Unsaved changes",[failure,words],["",true]));
    it("T452.1-10 S0:SAVED-OUT-OF-SIGHT-390 "+width+"px",()=>check("Edit then Save → both messages in view",[failure,visible,savedVisible],["",true,true]));
  });
  describe("piece "+(10+i),()=>{
    const section=sections(width);
    it("T452.1-4 S0:CANVAS-TYPING-LEAVE-SILENT "+width+"px",()=>section("inline","HE",async r=>{
      const p=r.p, title=p.frameLocator(phone).getByText("Sample headline",{exact:true}).first();
      await title.dblclick();
      await p.keyboard.type("X");
      await settle(p);
      const mark=await dot(p,true);
      check("Double-click title and type X → Save enabled and dirty",[await r.saveButton.isEnabled(),mark],[true,""]);
      let asked=false;
      p.removeAllListeners("dialog");
      p.on("dialog",async d=>{asked=d.type()==="beforeunload";await d.dismiss();});
      await p.reload({timeout:3000,waitUntil:"commit"}).catch(()=>{});
      check("Reload during typing → confirm leave",asked,true);
    }),60000);
    it("T452.1-13 S0:UNDO-ON-SWITCH-SILENT "+width+"px",()=>section("switch","HE",async r=>{
      await content(r);
      const box=show(r), on=()=>box.evaluate((e:any)=>e.matches("input")?e.checked:e.getAttribute("aria-checked")==="true");
      const was=await on();
      await box.click(); await settle(r.p);
      check("Show → switched",await on(),!was);
      await box.focus();
      await r.p.keyboard.press("Control+z");await settle(r.p);
      await content(r);
      check("Ctrl+Z on Show → original",await on(),was);
    }),60000);
    it("T452.1-7 S0:SECTION-LOST-THEN-EMPTY "+width+"px",()=>section("empty","HE",async r=>{
      const p=r.p;
      await nameChange(p,"Lost title");
      const done=await retry(r);
      await content(r);
      const title=p.locator("#lg-section-headline");
      await title.fill("");await title.blur();
      await r.saveButton.click();
      if(await press(p,"Save for all").isVisible()) await press(p,"Save for all").click();
      await stands(line(p,"Enter a title."));
      check("Lost answer, clear title, Save → marked with cursor",[await title.getAttribute("aria-invalid"),await focused(title)],["true",true]);
      await title.fill("Sample headline");await title.blur();
      await done();
    }),90000);
  });
  describe("piece "+(12+i),()=>{
    const section=sections(width);
    it("T452.1-11 S0:SAVED-AFTER-LOST-ANSWER refusal and double press "+width+"px",()=>section("refusal","HE",async r=>{
      const p=r.p, original=(await stored(r)).section_name;
      await nameChange(p);
      r.replies.way="refused";
      await pressAndHear(p,r.saveButton,r.mine,line(p,"Not saved. Try again."));
      check("Refuse → recoverable message, no server text",[await line(p,"Not saved. Try again.").count(),(await status(p)).includes("xxxxxxxx")],[1,false]);
      check("Refuse → keeps typed Name and old store",[await named(p).inputValue(),(await stored(r)).section_name],[long,original]);
      await design(p,"refused-save",bar,false);
      await r.saveButton.dblclick();
      const all=press(p,"Save for all");
      if(await all.isVisible()) await all.click();
      await stands(line(p,"Saved."));
      check("Save twice → single retry",[r.replies.asked.length,(await stored(r)).section_name],[2,long]);
    }),90000);
    it("T452.1-11 S0:SAVED-AFTER-LOST-ANSWER "+width+"px",()=>section("revert","HE",async r=>{
      const p=r.p, old=await named(p).inputValue();
      const button=r.body.content_json.components.find((x:Obj)=>x.type==="ContinueButton");
      await p.locator('[data-outline-qid="'+button.question_id+'"] [data-outline-row]').first().click();
      await p.locator('[data-insp-entry=part-button] [data-insp-tab-btn=Content]:visible').first().click();
      const field=p.locator('[data-insp-control="part-button/content/label"] [data-insp-input]:visible').first();
      await field.fill("Review and proceed");await field.blur();
      await nameChange(p,"Temporary name");
      await retry(r);
      check("Cut response after commit → Name stored",(await stored(r)).section_name,"Temporary name");
      await nameChange(p,old);
      await r.saveButton.click();
      if(await press(p,"Save for all").isVisible()) await press(p,"Save for all").click();
      await stands(line(p,"Saved."));
      const data=await stored(r), text=await status(p);
      if(!/name/i.test(text)||await line(p,"Saved.").count()){
        check("Restore Name and Save → Name and Label agree", [data.section_name,data.content_json.components.find((x:Obj)=>x.type==="ContinueButton")?.props?.label,await named(p).inputValue()],[old,"Review and proceed",old]);
      }
    }),90000);
    it("T452.1-12 S0:ROW-LEAVE-LOST-ANSWER-TWICE "+width+"px",async()=>{
      const w=await world(["part-email"]);
      try{
        const f=await setup(w,"email"),p=await editor(w.s,width);
        const r=new Row(w,"email",{...setting,prepare:(_,body)=>arrange(body,"middle")},f,p);
        await r.start();
        await remove(r);
        await (await retry(r))();
        const cs=(await stored(r)).content_json.components;
        check("Leave middle → stored outside row",cs.find((x:Obj)=>x.question_id===f.q).layout?.row,undefined);
        check("Lost middle Save → once",r.replies.asked.length,1);
      } finally {await w.close();}
    },90000);
  });
}

import {animation,choose,openEditor,readRow,reload,save as storeChanges,timing} from "./helpers/dyn-t226-page";
import {API} from "./helpers/t39-stage";
for(const [i,width] of [390,1280].entries()){
  describe("piece "+(14+i),()=>{
    const section=sections(width);
    const fresh=async(r:Row)=>{
      const p=r.p;
      await p.goto(EDITOR+"/admin/leadgen/sections/new",{waitUntil:"domcontentloaded"});
      await named(p).waitFor();
      await nameChange(p);
      await content(r);
      const activity=p.locator("#lg-section-activity"), vertical=p.locator("#lg-section-vertical");
      const title=p.locator("#lg-section-headline");
      if(await title.isVisible()) await title.fill("New protection plan");
      return {p,activity,vertical};
    };
    const fill=async(box:Locator)=>{
      const option=box.locator("option:not([value='']):not([disabled])").first();
      await option.waitFor({state:"attached"});
      await box.selectOption((await option.getAttribute("value"))!);
      await box.blur();
    };
    it("T452.1-5 S0:NEW-SECTION-LINE-STAYS "+width+"px",()=>section("new","HE",async r=>{
      const {p,activity,vertical}=await fresh(r);
      await r.saveButton.click();
      const line1=line(p,"Not saved. Check the marked part.");
      await line1.first().waitFor();
      await fill(activity); await fill(vertical); await settle(p);
      check("Fill last missing field → summary gone",await line1.count(),0);
      await design(p,"new-section",bar);
    }),60000);
    it("T452.1-6 S0:REFUSED-MARK-LATE "+width+"px",()=>section("late","HE",async r=>{
      const {p,activity,vertical}=await fresh(r);
      const invalid=(b:Locator)=>b.evaluate((e:any)=>e.getAttribute("aria-invalid")==="true"||e.classList.contains("studio-control-invalid"));
      const path=API+"/sections";
      let arrive!:()=>void,release!:()=>void;
      const received=new Promise<void>(resolve=>{arrive=resolve;}),held=new Promise<void>(resolve=>{release=resolve;});
      await p.route(u=>u.pathname===path,async route=>{
        const req=route.request();
        if(req.method()!=="POST") return route.fallback();
        const resp=await r.w.s.ask(path,{method:"POST",body:req.postData(),headers:await req.allHeaders()});
        arrive();await held;
        await route.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:await resp.text()});
      });
      await r.saveButton.click();
      await expect.poll(async()=>Promise.race([received.then(()=>true),settle(p).then(()=>false)])).toBe(true);
      try {await fill(activity);} finally {release();}
      await stands(line(p,"Not saved. Check the marked part."));
      check("Late refusal → mark only empty vertical",[await invalid(activity),await invalid(vertical)],[false,true]);
      await activity.selectOption("");
      await r.saveButton.click();await stands(line(p,"Choose an activity."));
      await fill(activity);await settle(p);
      check("Correct first of two missing → second stays marked",[await invalid(activity),await invalid(vertical)],[false,true]);
      await design(p,"refused-fields",panel);
      // A second Show beside Title must still fail even though Subtitle has its own Show.
      const toggle=show(r).locator("..");
      await toggle.evaluate((label:any)=>{
        const copy=label.cloneNode(true);
        copy.id="t452-second-show";
        label.after(copy);
      });
      try {
        const duplicate=twice(await labels(p,panel)).find(f=>f.says==="title show stands there 2 times");
        check("Duplicate Title Show → One place",duplicate?.rule,"One place");
        if(duplicate) noteBreak(duplicate.rule,"Duplicate Title Show "+width,duplicate.says);
      } finally {await p.locator("#t452-second-show").evaluate((label:any)=>label.remove());}
    }),60000);
  });
  describe("piece "+(16+i),()=>{
    it("T452.1-8 S0:SAVE-SILENT-UNSAVED "+width+"px",async()=>{
      const w=await world(["part-email"]);
      try {
        const one=w.parts.get("part-email")!,p=await openEditor(w.s,one,width);
        const starts=async()=>{await animation(p,one.q);await timing(p);};
        await starts();await choose(p,"After previous");await storeChanges(p);await reload(p);
        await starts();
        check("Reopen → After previous",(await readRow(p)).picked,"After previous");
        await choose(p,"With screen");
        const path=new URL(one.edit).pathname.split("/sections/")[1]!.split("/")[0];
        const mine=(m:string,u:string)=>m==="PATCH"&&u.endsWith("/sections/"+path);
        let n=0;
        p.on("request",r=>{if(mine(r.method(),new URL(r.url()).pathname)) n++;});
        const error=await pressAndHear(p,p.locator("#lg-section-save"),mine,line(p,"Saved."));
        check("Starts → With screen → Save for all → Saved. once, clean",[error,n,await dot(p,false)],["",1,""]);
        await reload(p);await starts();
        check("Reopen → With screen",(await readRow(p)).picked,"With screen");
      } finally {await w.close();}
    },100000);
  });
}

for(const [i,width] of [390,1280].entries()) describe("piece "+(21+i),()=>{
  it("T452.1-1 S0:REFUSAL-NAMES-NOTHING "+width+"px",async()=>{
    const w=await world(["part-defaults"]);
    try {
      const f=await setup(w,"popup"),p=await editor(w.s,width);
      const r=new Row(w,"popup",{...setting,prepare:undefined},f,p);
      await r.start(false);
      const view=p.locator('[data-outline-view="part-popup"]').first();
      await view.click();
      const entry=p.locator('[data-insp-entry="part-popup"]:visible').first();
      const shape=entry.locator('[data-insp-control$="/shape"]').first();
      if(!await shape.isVisible()) await entry.locator('[data-insp-tab-btn=Style]').click();
      const choices=shape.getByRole("combobox",{name:"Shape",exact:true});
      await choices.selectOption({label:"Dim behind card"});
      check("Shape → Dim behind card",await choices.locator("option:checked").innerText(),"Dim behind card");
      const quote=new URL(f.edit).searchParams.get("quote_id");
      const path="/dyn/l7/settings?quote="+quote;
      await w.s.send("PUT",path,{rules:[{id:"part-popup",popup:f.id,trigger:{kind:"leave"},where:[w.parts.get("part-defaults")!.edit.split("/sections/")[1]!.split("/")[0]],shape:"sheet",panel:"button_primary_bg"}]});
      await r.saveButton.click();
      const all=press(p,"Save for all");
      if(await all.isVisible()) await all.click();
      await expect.poll(()=>status(p)).toMatch(/changed|save again|reload/i);
      // T453.2-20 uses the same conflict sentence for every setting. Check both values independently.
      check("Save after another window → only the conflict and recovery",await status(p),
        "Changed in another window. Copy your change, reload, then save again.");
      const rule=(await w.s.send("GET",path)).rules.find((item:Obj)=>item.id==="part-popup");
      check("Conflicting Shape → card draft stays dirty, other window's sheet stays stored",
        [await choices.locator("option:checked").innerText(),await dot(p,true),rule?.shape],
        ["Dim behind card","","sheet"]);
      await design(p,"conflicting-owner",bar);
    } finally {await w.close();}
  },90000);
  it("T452.1-8 S0:SAVE-SILENT-UNSAVED cycle Height "+width+"px",async()=>{
    const w=await world(["part-cycle"]);
    try {
      const f=await setup(w,"cycle"),p=await editor(w.s,width);
      const r=new Row(w,"cycle",{...setting,slug:"height",prepare:undefined},f,p);
      await r.start();
      const picked=()=>r.control.getByRole("button",{pressed:true}).allInnerTexts();
      const storedHeight=async()=>(await stored(r)).content_json.components.find((c:Obj)=>c.question_id===f.q).design_overrides?.size?.height;
      check("Default Height",await picked(),["Auto"]);
      for(const [label,value] of [["Large","large"],["Auto",undefined]] as const){
        await r.press(label);
        check("Height → "+label,await picked(),[label]);
        await saved(r);
        check("Stored Height → "+label,await storedHeight(),value);
        await r.reload();
        check("Reopen → "+label,await picked(),[label]);
      }
    } finally {await w.close();}
  },100000);
});
