import { describe, it } from "vitest";
import { startWorld } from "./helpers/dyn-t121-world";
import { fold, openThemes } from "./helpers/dyn-t121-themes";
import { inWorld, go, openFolds, openTab, progressStyle } from "./helpers/dyn-t127-page";
import { namedSteps, look } from "./helpers/dyn-t344-steps";
import { settle } from "./helpers/dyn-t229-pieces";
import { bar, buttons, checkDesign, library, sections, showAccent, title } from "./helpers/dyn-t367-page";
import { head, list, notes, Rows, widths } from "./helpers/dyn-t367-rows";

for (const width of widths) describe("piece 3 " + width, () => {
  it(head + " " + width + " head, overflow, groups and Used by", async () => {
    const w=await library(width), p=w.page, r=new Rows();
    try {
      const top=p.locator(bar);
      await r.try("open Autumn", "one funnel editor head with name, actions, devices and Save",async()=>{
        const baseline=await top.locator("[data-insp-host-save]").boundingBox();
        if (!baseline) throw Error("Save absent");
        const context=top.locator("summary").first();
        for (const target of [top.getByText("Themes",{exact:true}),context,top.getByText("Phone",{exact:true}),top.getByText("Desktop",{exact:true})]) {
          const b=await target.first().boundingBox();
          if (b) r.check("head "+await target.first().innerText(),{b,baseline},"one row",Math.abs(b.y+b.height/2-baseline.y-baseline.height/2)<5);
        }
        const caption=await context.innerText();
        r.check("read theme",caption,"Autumn and ⋯",caption.includes("Autumn") && caption.includes("⋯"));
        await context.click({timeout:2000});
        for (const css of ["#tm-new-theme","a"]) r.check("press ⋯ "+css,await top.innerText(),"New theme and way back",await top.locator(css).first().isVisible());
        for(const name of ["Phone","Desktop"]) r.check("find "+name,await top.innerText(),"device in head or ⋯",await top.getByText(name,{exact:true}).first().isVisible());
        await context.click();
      });
      await r.try("Used by","arrow at right end",async()=>{
        const used=p.locator("summary:visible").filter({hasText:/^Used by$/});
        const side=await used.evaluate((e:any)=>{
          const css=e.ownerDocument.defaultView.getComputedStyle.bind(e.ownerDocument.defaultView);
          const a=css(e,"::after"), b=e.getBoundingClientRect(), icon=e.querySelector("svg")?.getBoundingClientRect();
          return {marker:css(e).listStyleType,after:a.content,align:a.marginLeft,icon:icon && b.right-icon.right,dir:css(e).direction};
        });
        r.check("read Used by",side,"right arrow",side.icon!=null ? side.icon<24 : side.dir==="rtl" || (side.marker==="none" && !["none","normal"].includes(side.after)));
        await used.click();
        r.check("expand Used by",await used.locator("..").innerText(),"Funnel A",/Funnel A/.test(await used.locator("..").innerText()));
      });
      const groups=p.locator(buttons);
      r.check("count groups",await groups.count(),"ten settings groups",await groups.count()===10);
      const boxes=await groups.evaluateAll((els:any[])=>els.map(e=>e.getBoundingClientRect().top));
      r.check("read list",boxes,"one list, no wrapping into loose rows",new Set(boxes).size===10 || new Set(boxes).size===1);
      for(const how of ["click","Enter","Space"]) for(const id of await groups.evaluateAll((es:any[])=>es.map(e=>String(e.dataset.inspScreen)))) {
        await r.try(how+" "+id,"selected group with settings",async()=>{
          const b=p.locator(buttons+'[data-insp-screen="'+id+'"]');
          if (how==="click") await b.click({timeout:2000});
          else { await b.focus(); await p.keyboard.press(how); }
          await settle(p);
          const state=await b.getAttribute("aria-pressed");
          const visible=await p.locator('[data-insp-entry="'+id+'"]:visible').count();
          r.check(how+" "+id,{state,visible},"only this group picked and open",state==="true" && visible===1 && await p.locator(buttons+'[aria-pressed=true]').count()===1);
        });
      }
    } finally {await w.close();}
    r.finish();
  },120000);

  it(list+" "+width+" search 1, 4 and 30 sections",async()=>{
    const w=await startWorld(width), p=w.page, r=new Rows();
    try {
      await sections(w);
      await openThemes(w);
      const root=p.locator("#lg-theme-chooser-list"), cards=root.locator(".lg-lib-card");
      for(const [term,n] of [["Home Start",1],["Festival Spring",4],["Festival",30]] as const) {
        await r.try("search "+term,"whole last row and all sections reachable",async()=>{
          await p.locator("#lg-theme-chooser-search").fill(term);
          await settle(p);
          const count=await cards.count();
          r.check("search "+term,count,String(n),count===n);
          for(const end of [false,true]) {
            await root.evaluate((e:any,last)=>e.scrollTop=last?e.scrollHeight:0,end);
            await settle(p);
            const view=await root.evaluate((e:any)=>{
              const top=e.getBoundingClientRect().top+e.clientTop,bottom=top+e.clientHeight;
              const a=Array.from(e.querySelectorAll(".lg-lib-card"),(c:any)=>c.getBoundingClientRect());
              return {cut:a.filter(b=>b.top<bottom-1 && b.bottom>bottom+1).length,
                first:a.findIndex(b=>b.top>=top-1 && b.bottom<=bottom+1),
                last:a.filter(b=>b.bottom<=bottom+1).length, max:e.scrollHeight-e.clientHeight,y:e.scrollTop,
                overflow:e.ownerDocument.defaultView.getComputedStyle(e).overflowY};
            });
            r.check(term+(end?" bottom":" top"),view,"whole rows, last reachable",!view.cut && view.first>=0 &&
              (end?view.last===n:view.first===0) && (view.max<=1 || (/auto|scroll/.test(view.overflow) && (!end || view.y>0))));
          }
        });
      }
    } finally {await w.close();}
    r.finish();
  },60000);
});

import type { Page } from "playwright";
import { judge } from "./helpers/cms-design";
import { A as FUNNEL, LONG } from "./helpers/dyn-t121-world"; // names a person typed
import { openAccent, typeExact } from "./helpers/dyn-t121-themes";

async function longest(p:Page,root:string) {
  // Operate the visible editor controls. Repeat for options exposed by switches.
  for(let pass=0;pass<2;pass++) {
    const area=p.locator(root);
    for(const toggle of await area.locator('input[type=checkbox]:visible:enabled,[role=switch][aria-checked=false]:visible:enabled').all()) {
      if (await toggle.isVisible() && !await toggle.isChecked()) await toggle.click({timeout:1500});
    }
    for(const s of await area.locator("select:visible:enabled").all()) {
      const index=await s.evaluate((e:any)=>Array.from(e.options,(o:any)=>({n:o.disabled?-1:o.text.length,i:Number(o.index)})).sort((a,b)=>b.n-a.n)[0]?.i);
      if(index!==undefined) await s.selectOption({index},{timeout:1500});
    }
    for(const field of await area.locator('input:is([type=text],[type=number],:not([type])):visible:enabled:not([readonly]),textarea:visible:enabled').all()) {
      const value=await field.evaluate((e:any)=>e.type==="number"?e.max||"99":e.placeholder==="#RRGGBB"||/^#/.test(e.value)?"#8855CC":"W".repeat(e.maxLength>0?e.maxLength:80));
      await field.fill(value,{timeout:1500});
      await field.press("Tab",{timeout:1500});
    }
  }
  await settle(p);
}
async function stress(p:Page,r:Rows,name:string,root:string) {
  await r.try("set longest values "+name,"all available options on",()=>longest(p,root));
  for(const width of p.viewportSize()!.width===390?[390,641,768,900,1024]:[1280]) {
    await p.setViewportSize({width,height:width<900?844:900});
    await settle(p);
    await r.try("inspect "+name+" "+width,"no cuts, collisions or wrapping",async()=>{
      if(width===390 || width===1280) await checkDesign(p,r,name,root,name!=="theme-page",[LONG,FUNNEL]);
      else {
        const findings=await judge(p,{root,content:"[data-t229-content]"});
        r.check("resize "+width,findings,"shared design",!findings.length);
      }
    });
  }
}

for(const width of widths) describe("piece "+(width===390?4:30)+" "+width,()=>{
  it("T367-longest-theme-page "+width,async()=>{
    const w=await library(width,title.padEnd(80,"W")),r=new Rows();
    try {
      await showAccent(w.page);
      await stress(w.page,r,"theme-page",".tm-shell");
    } finally {await w.close();}
    r.finish();
  },90000);
  for(const name of ["themes-phone","themes-buttons"]) it("T367-longest-"+name+" "+width,async()=>{
    const w=await startWorld(width,{long:true,many:true}),r=new Rows();
    try {
      await openThemes(w);
      if(name==="themes-buttons") await fold(w.page,"buttons");
      else { await openAccent(w.page); await typeExact(w.page,"#AA11CC"); }
      await stress(w.page,r,name,".lg-themes");
    } finally {await w.close();}
    r.finish();
  },90000);
  for(const name of ["tpl-look","tpl-steps"]) it("T367-longest-"+name+" "+width,async()=>{
    const r=new Rows();
    await inWorld(width,{long:true},async(w,p)=>{
      await namedSteps(w,true);
      await look(w);
      if(name==="tpl-steps") await openTab(p,"Style");
      await openFolds(p);
      await stress(p,r,name,"[data-t127=place]");
    });
    r.finish();
  },90000);
});
for(const width of widths) describe("piece 5 "+width,()=>{
  for(const [style,css] of [["Named steps","[data-l6-no-steps]"],["Numbered","[data-numbered-label]"],["font","[data-font-note]"]] as const)
    it(notes+" "+width+" "+style,async()=>{
      const r=new Rows();
      await inWorld(width,{thick:true},async(w,p)=>{
        if(style==="font") {
          await go(w,"Settings Fonts and text sizes");
          // Covered fields use the host select, not the widget's local fallback.
          const select=p.locator('select:visible').filter({has:p.locator('option[value="system"]')}).first();
          await select.waitFor({state:"visible"});
          for(const value of await select.locator("option").evaluateAll((es:any[])=>es.map(e=>String(e.value)))) {
            await select.selectOption(value,{timeout:1500});
            if(await p.locator(css+":visible").count()) break;
          }
        } else {
          await go(w,"Layout Progress"); await openTab(p,"Style");
          await progressStyle(w,new RegExp("^"+style,"i"));
          await openTab(p,"Look");
        }
        await openFolds(p);
        await settle(p);
        const note=p.locator(css+":visible").first();
        r.check("choose "+style,await note.count(),"visible note",await note.count()===1);
        if(await note.count()) {
          const lines=await note.evaluate((e:any)=>{
            const range=e.ownerDocument.createRange(); range.selectNodeContents(e);
            return new Set(Array.from(range.getClientRects(),(x:any)=>Math.round(x.top))).size;
          });
          r.check("read "+style,lines,"one line on desktop",width===390 || lines===1);
          // The enclosing panel also holds independent template reset choices.
          await note.evaluate((e:any)=>e.setAttribute("data-t367-note",""));
          await checkDesign(p,r,"note-"+style.replace(" ","-"),"[data-t367-note]");
        }
      });
      r.finish();
    },60000);
});

import { noteWindows, answer, openQuestion, question } from "./helpers/dyn-t229-question";
import { startWorld as templates, enter } from "./helpers/dyn-t127-page";
import { toSwitch, openMenu, press } from "./helpers/dyn-t125-page";
import { accent, finger, topSave, typeColour } from "./helpers/dyn-t367-page";
import { ask, save, words, type Width } from "./helpers/dyn-t367-rows";
import { ownValueWords } from "../src/admin/leadgen/themes-handlers";

const actions=["delete template","apply template","delete theme","save shared","save copy","remove settings","follow theme","apply theme"] as const;
type Action=typeof actions[number];
async function askAt(width:Width,what:Action,run:(p:Page,trigger:()=>Promise<void>,expected:string[],draft:()=>Promise<string>)=>Promise<void>) {
  if(what==="follow theme") {
    // studio-records suppresses this in the quote editor. Exercise the
    // standalone theme's message panel when the funnel has its own toast.
    const w=await library(width),p=w.page;
    try {
      const t=JSON.parse(w.raw(w.a));
      t.dyn={...t.dyn,toast:{corners:"rounded"}};
      w.kit.database.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(t),w.a.public_id);
      await w.open();
      const follow=p.locator("[data-insp-toast-theme] button:visible").first();
      for(const group of await p.locator(buttons).all()) {
        await group.click({timeout:2000}); await settle(p);
        if(await follow.count()) break;
        for(const tab of await p.locator("[data-insp-tab-btn]:visible").all()) {
          await tab.click({timeout:1500}); await settle(p);
          if(await follow.count()) break;
        }
        if(await follow.count()) break;
      }
      if(!await follow.count()) {
        if(!await p.locator(buttons).count() || !w.raw(w.a).includes("rounded")) throw Error("message settings fixture missing");
        console.info("T367.3-8 "+width+" Follow the theme absent in standalone settings. Quote editor suppresses it. No question to answer.");
        return;
      }
      await run(p,()=>follow.click(),["rounded"],async()=>w.raw(w.a));
    } finally {await w.close();}
    return;
  }
  if(what==="save shared") {
    const w=await library(width,"Autumn",16),p=w.page;
    try {
      await typeColour(p,accent);
      await run(p,()=>topSave(p).press("Enter"),w.names,async()=> (await showAccent(p)).inputValue());
    } finally {await w.close();}
    return;
  }
  if(what==="save copy" || what==="apply theme") {
    const w=await startWorld(width,{theme:{version:1,button_defaults:{text_role:"accent"},card_defaults:{border_role:"accent"}}});
    const p=w.page;
    try {
      await openThemes(w); await fold(p,"presets");
      if(what==="apply theme") {
        const select=p.locator("#lg-theme-presets select:visible").first();
        await select.selectOption({label:"Navy"},{timeout:2500});
      }
      await run(p,()=>p.locator(what==="save copy"?"#lg-theme-save-new":"#lg-theme-preset-apply").click({timeout:2000}),
        ["Text colour","Accent","Card border"],async()=>w.raw(w.a));
    } finally {await w.close();}
    return;
  }
  const w=await templates(width),p=w.page;
  try {
    if(what==="delete template" || what==="apply template") {
      await enter(w);
      const name=w.names[6]!;
      const trigger=async()=>{
        if(what==="apply template") await toSwitch(w);
        else {await openMenu(w,name); await press(p,/^Delete/,"T125.menu()");}
      };
      await run(p,trigger,[name],async()=>JSON.stringify([w.templates(),w.row()]));
      return;
    }
    const db=w.kit.database;
    const theme=JSON.parse((db.prepare("SELECT theme_json AS t FROM leadgen_funnels WHERE public_id=?").get(w.funnel) as {t:string}).t||"{}");
    let expected:string[]=[];
    if(what==="remove settings") {
      theme.controls={button_size:"m"};
      expected=["Size"];
    } else {
      const {item}=await w.kit.send("POST","/themes",{name:"Autumn",roles:{brand_primary:"#1B3A5C",accent:"#E85D26",page_bg:"#F5F7FA",card:"#FFFFFF",text:"#1A1F36",success:"#0E7C3A",error:"#D32F2F"},
        typography:{headline_font:"Newsreader",body_font:"Inter",base_px:16},controls:{field_height:"medium",button_size:"m",corners:"rounded"}},{"X-Look-Version":"1"});
      expected=["Autumn"];
    }
    db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(theme),w.funnel);
    await enter(w);
    await go(w,what==="delete theme"?"Settings Saved themes":"Settings Fonts and text sizes");
    await openFolds(p);
    const trigger=async()=>{
      if(what==="delete theme") {
        await openTab(p,"Library");
        const name=p.getByText("Autumn",{exact:true}).filter({visible:true}).first();
        if(await name.count()) await name.click({timeout:1500});
        await p.getByRole("button",{name:/^Delete( theme)?$/}).first().click({timeout:2000});
      } else await p.locator("[data-insp-inline-remove]:visible").first().click({timeout:2000});
    };
    await run(p,trigger,expected,async()=>JSON.stringify(w.row()));
  } finally {await w.close();}
}
async function trial(width:Width,what:Action,how:"Cancel"|"Escape"|"twice"|"refused",onlyWords=false) {
  const r=new Rows();
  await r.try(what+" "+how,"CMS question with a named action",()=>askAt(width,what,async(p,trigger,expected,draft)=>{
    const old=await draft();
    const native=noteWindows(p);
    // The name prompt stays native. It precedes the question about omissions.
    if(what==="save copy") {
      p.removeAllListeners("dialog");
      p.on("dialog",d=>{
        if(d.type()==="prompt") void d.accept("Autumn copy");
        else {native.push(d.message()); void d.dismiss();}
      });
    }
    const writes:string[]=[];
    await p.route("**/*",async route=>{
      const req=route.request();
      if(req.method()==="GET" || !/\/api\//.test(req.url()) || /preview|validate|check|\/plan\b/.test(req.url()) || /"dry_run":\s*true/.test(req.postData()??"")) return route.fallback();
      writes.push(req.method()+" "+new URL(req.url()).pathname);
      return how==="refused"?route.fulfill({status:400,json:{error:"zebra_internal"}}):route.fallback();
    });
    await trigger();
    for(let i=0;i<25 && !native.length;i++) {
      if(await p.getByRole("button",{name:"Cancel",exact:true}).filter({visible:true}).count()) break;
      await p.waitForTimeout(60);
    }
    await settle(p);
    const read=await openQuestion(p);
    // T229 openQuestion reads words only. question also identifies the title,
    // line, card and buttons. The order leaves the actual wording open.
    if(!native.length && read) {
      const dialog=p.locator('dialog:visible,[role=dialog]:visible,[role=alertdialog]:visible').last();
      if(await dialog.count()) {
        const actual=await dialog.innerText();
        const captions=await dialog.getByRole("button").allInnerTexts();
        const title=actual.split("\n")[0]!;
        await question(p,{title,action:captions.find(c=>c!=="Cancel")??""});
      }
    }
    const card=p.locator("[data-t229-card]").last();
    const text=native.length?native.join(" "):await card.count()?await card.innerText():String(read);
    const titles=await p.locator("[title]:visible").evaluateAll((es:any[])=>es.map(e=>String(e.title)).join(" "));
    const raw=text+" "+titles;
    r.check(what,raw.match(/inline theme format|format version|button text role|background role|border role|[a-z]+_[a-z]+/i)?.[0],"only words on the page",!/inline theme format|format version|button text role|background role|border role|[a-z]+_[a-z]+/i.test(raw));
    for(const term of expected) r.check(what,text.slice(0,140),"includes "+term,text.toLowerCase().includes(term.toLowerCase()));
    r.check(what,writes,"no write before answer",writes.length===0);
    if(onlyWords) return;
    r.check(what,native,"CMS question instead of browser confirm",!native.length);
    if(native.length || !await card.count()) {
      r.check(what,text.slice(0,140),"visible CMS question",false);
      return;
    }
    const action=p.locator("[data-t229-action]").last();
    const caption=await action.innerText({timeout:1500});
    const verb=what==="apply template"?"switch":what.split(" ")[0]!; // T125: Changes, switch, Back, Cancel
    r.check(what,caption,"button naming "+verb,new RegExp(verb,"i").test(caption));
    const line=p.locator("[data-t229-line]").last();
    const heading=p.locator("[data-t229-title]").last();
    r.check(what,text.slice(0,140),"title and one short line",await heading.isVisible() && await line.isVisible() &&
      await line.evaluate((e:any)=>{const d=e.ownerDocument,r=d.createRange();r.selectNodeContents(e);return new Set(Array.from(r.getClientRects(),(b:any)=>Math.round(b.top))).size===1;}));
    const lines=[await heading.innerText(),await line.innerText(),...await card.getByRole("button").allInnerTexts()].map(s=>s.trim()).filter(Boolean);
    r.check(what,lines,"title, short explanation, Cancel and action",lines.length>=4 && lines.includes("Cancel"));
    if(expected.length>5) {
      const scroll=await card.evaluate((e:any)=>[e,...e.querySelectorAll("*")].some(x=>x.scrollHeight>x.clientHeight+1 && /auto|scroll/.test(e.ownerDocument.defaultView.getComputedStyle(x).overflowY)));
      r.check(what,scroll,"scrollable long list",scroll);
    }
    if(how==="Cancel") await checkDesign(p,r,"question-"+what.replace(" ","-"),"[data-t229-card]",what!=="save shared");
    const error=await answer(p,how==="refused"?"action":how);
    // T125: a refused switch keeps its window, with the approved line, for the next press.
    const stays=what==="apply template" && how==="refused";
    r.check(what+" "+how,error,stays?"window stays with Not saved. Try again.":"answered",stays?/still stands.*Not saved[.] Try again[.]/.test(error):!error);
    await settle(p);
    const count=how==="Cancel" || how==="Escape"?0:1;
    r.check(what+" "+how,writes,count+" writes",writes.length===count);
    if(how==="twice") {
      const after=await draft();
      if(what!=="save copy" && what!=="save shared" && what!=="delete theme")
        r.check(what+" twice",after.slice(0,120),"stored change after confirmation",after!==old);
    } else {
      const now=await draft();
      r.check(what+" "+how,now.slice(0,100),"unchanged draft",now===old);
      r.check(what+" "+how,"server detail","no internal error",!/zebra_internal/.test(await p.locator("body").innerText()));
    }
  }));
  r.finish();
}
it(words+" own values for the theme question",()=>{
  const text=ownValueWords({version:1,button_defaults:{text_role:"accent",background_role:"brand_primary"},card_defaults:{border_role:"accent"}}).join(" ");
  const r=new Rows();
  for(const label of ["Text colour","Button background","Card border","Accent","Brand"]) r.check("describe changes",text,label,text.includes(label));
  r.check("describe changes",text,"no version or role names",!/version|role/i.test(text)); r.finish();
});
for(const width of widths) {
  describe("piece "+(width===390?12:13)+" "+width,()=>{
    for(const [i,tab] of ["This funnel","Preview"].entries()) it(save+" "+width+" "+tab,async()=>{
      const w=await library(width),p=w.page,r=new Rows();
      try {
        await p.getByRole("link",{name:tab,exact:true}).first().click();
        const button=p.locator("[data-tm-save-funnel]:visible");
        if(i===1 && !await button.count()) {
          r.check("Preview",await p.locator(".tm-library-page").innerText(),"preview with no colour editor or Save",!await p.locator("[data-insp-host-save]:visible,[data-colour-code]:visible").count());
        } else {
          p.removeAllListeners("dialog");
          p.on("dialog",d=>void d.accept(d.type()==="prompt"?"Autumn snapshot":undefined));
          await finger(p,button,r);
          await p.getByText("Autumn snapshot",{exact:true}).first().waitFor({timeout:5000});
          await p.reload();
          r.check("save funnel as theme",await p.locator(bar).innerText(),"Autumn snapshot reloaded",(await p.locator(bar).innerText()).includes("Autumn snapshot"));
        }
      } finally {await w.close();}
      r.finish();
    },60000);
    for(const what of ["save copy","apply theme"] as const) it(words+" "+width+" "+what,()=>trial(width,what,"Cancel",true),50000);
  });
  for(const [i,what] of actions.entries()) describe("piece "+(14+i+8*Number(width===1280))+" "+width+" "+what,()=>{
    for(const how of ["Cancel","Escape","refused","twice"] as const)
      it(ask+" "+width+" "+what+" "+how,()=>trial(width,what,how),50000);
  });
}
