import { describe } from "vitest";
import type { Page, Locator } from "playwright";
import { check, scenario, widths, look, Report } from "./helpers/dyn-t443-cases";
import { field, modal, saved, tab, panel, visible, settle, words } from "./helpers/dyn-t356";
import { box as price, choose, create, win } from "./helpers/dyn-t265-lead";
import { atDesk, own, box, fill, press, nap, offer } from "./helpers/dyn-t312";
import { choice, nameBox, saveAt, opener, pressSave, waitFor, read } from "./helpers/dyn-t303s";
import { openOffer, BOX, cursor, LINK, pick } from "./helpers/dyn-t299";

const longName="Life insurance leads for the long autumn campaign, second partner, evening hours and weekends, all states";
const fixed={calls_provider_api:0,bid_source:"static",static_bid_value:12.5,static_bid_currency:"USD",static_order:1,status:"active",
  static_logo_url:null,clickout_meta_conversion:1,clickout_meta_dataset_id:"1234567890",clickout_meta_event_name:"Lead",clickout_meta_value:7.5,
  banner_url_template:"https://partner.example/c?cid={click_id}",static_fallback_banner_url:"https://partner.example/backup"};
async function reveal(l:Locator){
  for(const fold of await l.locator("xpath=ancestor::details[not(@open)]").all()) await fold.locator(":scope > summary").click({timeout:2000});
  await settle(l.page());
}
async function openFolds(root:Locator){
  for(let i=0;i<20;i++){
    const f=visible(root,"details:not([open]) > summary").first();
    if(!await f.count()) break;
    await f.click({timeout:2000});
  }
  await settle(root.page());
}
async function nearby(l:Locator){
  return l.evaluate((e:any)=>{
    for(let parent=e.parentElement, i=0;parent && i<4;i++,parent=parent.parentElement){
      const msg=[...parent.querySelectorAll('[role=alert],.form-error,[data-insp-error],.field-error')].find((a:any)=>a.checkVisibility()&&a.innerText.trim());
      if(msg) return msg.innerText.trim() as string;
      if(parent.querySelectorAll("input:not([type=hidden]),select,textarea").length>1)break;
    }
    return "";
  });
}
async function compact(root:Locator){
  const size=await root.evaluate((e:any)=>[e.scrollHeight,e.ownerDocument.defaultView.innerHeight,e.scrollWidth,e.clientWidth]);
  check(size[0]!<=size[1]! && size[2]!<=size[3]!+1,"common settings fit the window",size);
}
async function labels(root:Locator){
  const bad=(await words(root)).filter(t=>/^(LABEL|SUMMARY|LEGEND|H[1-6])$/.test(t.tag) &&
    (t.name.replace(/\s*\*$/,"").split(/\s+/).length>3||t.clipped));
  check(!bad.length,"whole names of at most three words",bad.map(t=>t.name));
}

// A group shares one real open. Each case reports only its own failures.
function group(width:390|1280, title:string, cases:Record<number,string>, body:(get:(n:number)=>Report)=>Promise<void>){
  describe(title,()=>{
    const reports=new Map<number,Report>();
    const get=(n:number)=>{if(!reports.has(n))reports.set(n,new Report());return reports.get(n)!};
    let running:Promise<void>|undefined;
    for(const [num,action] of Object.entries(cases)){
      const n=Number(num);
      scenario(n,width,action,async()=>{
        running??=body(get);
        await running;
        check(reports.has(n),"case reached",action);
        get(n).finish();
      });
    }
  });
}
for(const width of widths){
  group(width,width===390?"piece 11":"piece 12",{2:"Compare Fixed-price order",3:"Check Create and offer tabs",11:"Refuse price, then ask partner"},async get=>{
    await modal(width,async(p,w)=>{
      const root=win(p);
      // T265 fresh, using the stored names for labels that this order shortens.
      await p.goto(new URL("/admin/leadgen/offers/new",p.url()).href);
      await root.waitFor();
      await get(2).try("Create an Offer",async()=>{
        const name=await root.locator('label[for="lg-offer-static-order"]').innerText();
        check(name.trim()==="Fixed-price order","Fixed-price order",name);
      });
      await get(11).try("fill required controls",async()=>{
        for(const [key,value] of Object.entries({offer_name:longName,activity:"quote_funnel",vertical:"life",conversion_tracking_method:"s2s_postback",offer_type:"cpl"})){
          const f=root.locator('[name="'+key+'"],#lg-offer-'+key.replace(/^offer_/,"").replaceAll("_","-")).first();
          if(await f.evaluate((e:any)=>e.tagName==="SELECT"))await f.selectOption(value);else await f.fill(value);
        }
        await root.locator("[data-placement-input]").first().fill("pl-first");
        await choose(p,"none");
      });
      await look(get(3),root,"window");
      await get(3).try("Create an Offer",async()=>{
        await compact(root); await labels(root);
        const size=await root.getByText("Create an Offer",{exact:true}).first().evaluate((e:any)=>parseFloat((globalThis as any).getComputedStyle(e).fontSize));
        check(size<=16,"dialog heading at most 16px",size);
      });
      await get(11).try("Create Offer with -5",async()=>{
        await price(p).fill("-5"); await create(p).click(); await settle(p);
        const alerts=visible(root,"[role=alert]").filter({hasText:/price|above 0/i});
        const n=await alerts.count(), local=await nearby(price(p));
        await choose(p,"asks"); await settle(p);
        const after=await root.innerText();
        check(n===1 && !!local && !await price(p).isVisible() && !/highlighted field|above 0|enter a price/i.test(after),
          "one alert, then no price refusal or summary",[n,local,after.slice(0,240)]);
      });
    });
    await saved(width,async p=>{
      await tab(p,"Card");
      await get(2).try("Card",async()=>{
        await openFolds(panel(p));
        check(await panel(p).getByText("Fixed-price order",{exact:true}).count()===1,"one Fixed-price order",await panel(p).innerText());
      });
      for(const name of ["Partner","Card","What it sends","Test","Request","Who gets it"]){
        await get(3).try(name,async()=>{
          await tab(p,name);const root=panel(p);
          if(name==="Partner")await nameBox(p).fill(longName);
          if(name==="Card")for(const f of await visible(root,"details[open]>summary").all())await f.click();
          await get(3).try(name+" fit",()=>compact(root));
          await openFolds(root);
          await look(get(3),root,name);
          const tiny=await visible(root,"pre,code").evaluateAll(es=>es.filter(e=>parseFloat((globalThis as any).getComputedStyle(e).fontSize)<14||/mono/i.test((globalThis as any).getComputedStyle(e).fontFamily)).map(e=>e.textContent?.slice(0,40)));
          check(!tiny.length,"examples and replies in house text",tiny);
          await labels(root);
        });
      }
    });
  });
  describe(width===390?"piece 13":"piece 14",()=>{
    scenario(1,width,"Save Daily cap with Day ends at blank",r=>saved(width,async p=>{
      await tab(p,"Who gets it"); const root=panel(p);
      if(!await root.getByLabel("Daily cap",{exact:true}).first().isChecked())await root.getByText("Daily cap",{exact:true}).last().click();
      await field(root,"Cap").fill("37");await root.getByText("Clicks",{exact:true}).first().click();
      const zone=visible(root,"select").filter({has:p.locator('option[value*="/"],option[value="UTC"]')}).first();
      await zone.selectOption(""); await saveAt(p).click();
      await waitFor(async()=>!!await nearby(zone),3000);
      const msg=await nearby(zone);
      check(/time ?zone/i.test(msg)&&!msg.includes("_")&&/^[^.!?]+[.!]$/.test(msg),"one time zone sentence beside Day ends at",msg);
      await look(r,root,"cap-refusal");
    }));
    scenario(14,width,"Add region rule, choose Block",r=>saved(width,async p=>{
      await tab(p,"Who gets it"); const root=panel(p);
      await root.getByRole("button",{name:/Add region rule/i}).click();
      const sel=visible(root,'[data-rule-field="action"]').last();
      await sel.selectOption({label:"Block these regions"}); await settle(p);
      const result=await sel.evaluate((e:any)=>{
        const s=(globalThis as any).getComputedStyle(e), c=e.ownerDocument.createElement("canvas").getContext("2d");c.font=s.font;
        return {free:e.clientWidth-parseFloat(s.paddingLeft)-Math.max(20,parseFloat(s.paddingRight)),need:c.measureText(e.selectedOptions[0].text).width};
      });
      await look(r,root,"block");
      check(result.free>=result.need,"Block fits before the arrow",result);
    }));
    scenario(8,width,"Save missing price and region, EUR, Purchase, then correct",async r=>{
      await atDesk(width,fixed,async d=>{
        await fill(d,"Fixed price (bid)","");
        await tab(d.p,"Who gets it");await panel(d.p).getByRole("button",{name:/Add region rule/i}).click();
        const row=visible(panel(d.p),"[data-region-rule]").last();
        await row.locator('[data-rule-field="action"]').selectOption({label:"Block these regions"});
        await press(d,"Save");
        await r.try("first Save",async()=>{
          const a=await nearby(await box(d,"Fixed price (bid)"));await tab(d.p,"Who gets it");
          const b=await row.locator('.form-error,[role=alert],[aria-invalid=true]').count();
          check(a&&b,"both fields marked on first Save",[a,b]);
        });
      });
      await r.try("EUR without rate",()=>atDesk(width,fixed,async d=>{
        const c=await box(d,"Price currency");await c.selectOption("EUR");await press(d,"Save");
        const msg=await nearby(await box(d,"Price currency"));check(/currency|rate|EUR/i.test(msg),"missing rate at currency",msg);
      }));
      await r.try("Purchase paid by lead",()=>atDesk(width,{...fixed,offer_type:"cpl",clickout_meta_event_name:"Purchase"},async d=>{
        await fill(d,"Fixed value","");await press(d,"Save");const f=await box(d,"Fixed value");
        const hint=await f.locator("../..").innerText();
        check(!/empty\s*=|bid\s*×/i.test(hint)&&!!await nearby(f),"price refusal without optional hint",hint);
      }));
      await r.try("successful Save",()=>atDesk(width,fixed,async d=>{
        await fill(d,"Fixed price (bid)","19");await press(d,"Save");
        const focused=await d.p.evaluate("document.activeElement.tagName");
        check(Number(offer(d.w).static_bid_value)===19&&!["BODY","HTML"].includes(String(focused)),"saved with focus retained",focused);
      }));
    });
    scenario(6,width,"Partner, add a second placement and save",r=>atDesk(width,null,async d=>{
      const p=d.p;await tab(p,"Partner");await openFolds(panel(p));
      const rows=visible(panel(p),".lg-placement-row"), n=await rows.count();
      const add=panel(p).getByRole("button",{name:/Add placement/i});
      check(await add.isVisible(),"Add placement under rows",await panel(p).innerText());
      const before=await rows.last().boundingBox(), pos=await add.boundingBox();
      check(before&&pos&&pos.y>=before.y+before.height,"Add placement below last row",[before,pos]);
      await add.click();const last=rows.last();
      check(await rows.count()===n+1 && await last.getByText("Remove",{exact:true}).isVisible(),"one new row with Remove",await rows.count());
      await last.getByLabel("Placement id").fill("second");await last.getByLabel(/Label/i).fill("Second placement");
      await last.getByLabel("Default").check();await look(r,panel(p),"placements");await press(d,"Save");await d.go();
      await tab(p,"Partner");await openFolds(panel(p));
      check(await rows.count()===n+1 && await last.getByLabel("Placement id").inputValue()==="second" && await last.getByLabel("Default").isChecked(),
        "second default placement after reload",await rows.allInnerTexts());
    }));
    scenario(7,width,"Open every Request group with no token",r=>atDesk(width,null,async d=>{
      await tab(d.p,"Request");const root=panel(d.p);await openFolds(root);
      const text=await root.innerText(), names=text.split("\n").map(x=>x.trim());
      for(const name of ["Headers","API token"])await r.try(name,async()=>check(names.filter(x=>x===name).length===1,"one "+name,names));
      check(!/remove the saved token|api_token|client_mode|request_headers/i.test(text)&&!await root.locator("#lg-token-clear").isVisible(),
        "plain hints and no clear for absent token",text);
    }));
  });
  describe(width===390?"piece 15":"piece 16",()=>{
    scenario(5,width,"Card, choose Logo, open Media library",r=>saved(width,async p=>{
      await tab(p,"Card");await openFolds(panel(p));
      const root=panel(p), choose=visible(root,"button").filter({hasText:/^Choose.*(?:Media library|…)/i}).first();
      await r.try("picture box",async()=>{
        const f=root.locator("[data-media-field]").filter({has:p.locator("[data-media-choose]")}).first();
        check(await f.count()&&await f.locator("[data-media-thumb]").count()&&await f.locator("[data-media-clear]").count(),
          "T127 Choose, thumbnail and Clear",await root.innerText());
      });
      await choose.click();const dialog=p.getByRole("dialog").filter({visible:true}).last();await dialog.waitFor();
      await look(r,dialog,"media");
      const text=await dialog.innerText();
      check(!/Upload & use|Could not load the Media library/i.test(text)&&await dialog.locator("img").count()>0,"house Upload and seeded image",text);
    }));
    scenario(9,width,"Type X, pick UTM source, Undo twice",async()=>{
      const o=await openOffer(width);
      try{
        await cursor(o,LINK.length);await o.page.keyboard.type("X");await pick(o,"UTM source");
        const history=[await BOX(o).inputValue()];
        for(let i=0;i<2;i++){await o.page.keyboard.press("ControlOrMeta+z");history.push(await BOX(o).inputValue())}
        check(history.join("|")===[LINK+"X{utm_source}",LINK+"X",LINK].join("|"),"pick removed then typing removed",history);
      } finally {await o.l.close()}
    });
    scenario(10,width,"Test with a missing promo reply value",r=>atDesk(width,{...fixed,calls_provider_api:1,banner_url_template:"https://partner.example/{response:promo}"},async d=>{
      const p=d.p;await tab(p,"Test");
      await p.route("**/offers/*/test",route=>route.fulfill({json:{environment:"staging",method:"POST",endpoint:"https://sample.example/test",
        response:{status:200,body:{target:"https://sample.example"},latency_ms:15},request:{payload:{},headers:{}},response_field_paths:["target"],test_status_saved:true}}));
      await panel(p).getByRole("button",{name:"Send a test"}).click();
      await waitFor(async()=>!!await visible(panel(p),".form-error,[role=alert]").count(),3000);
      const msg=(await visible(panel(p),".form-error,[role=alert]").allInnerTexts()).join(" ").trim();
      check(msg.split(/\s+/).length<=12&&!/[{}§]|macro|runtime|carrier/i.test(msg)&&/pick|choose|add|check|change|remove|replace|use|try|send/i.test(msg),
        "actionable missing value warning in twelve plain words",msg);
    }));
    scenario(19,width,"Pick into a locked Click link during and after failed load",r=>atDesk(width,null,async d=>{
      const p=d.p;
      let unlock!:()=>void,held=false;const pending=new Promise<void>(resolve=>{unlock=resolve});
      await p.route(u=>u.pathname.endsWith("/offers/"+d.w.id),async route=>{
        if(route.request().method()!=="GET")return route.fallback();
        held=true;await pending;await route.abort();
      });
      await p.reload({waitUntil:"domcontentloaded"});
      const input=p.locator('[data-insp-control="scr-lead-offer/card/click-link"] [data-insp-input]').first();
      try{
        check(await waitFor(()=>held,3000),"loading offer held",held);
        for(const stage of ["loading","failed"]){
          if(stage==="failed"){unlock();await nap(500)}
          for(const name of ["Card","Test"])await r.try(stage+" "+name,async()=>{
            await tab(p,name);const old=await input.inputValue();
            check(await input.isDisabled(),"locked Click link",old);
            if(name==="Card"){
              const toggle=visible(panel(p),"button").filter({hasText:/^\s*\+\s*Value/}).first();
              if(await toggle.isEnabled())await toggle.click();
            }
            const chip=visible(panel(p),"[data-visit-macro],[data-response-macro]").first();
            if(await chip.count()&&await chip.isEnabled())await chip.click();
            await settle(p);
            check(await input.inputValue()===old&&!/Inserted .*click link/i.test(await p.locator("body").innerText()),"no edit or Inserted",await input.inputValue());
          });
        }
      }finally{unlock()}
    }));
  });
  describe(width===390?"piece 17":"piece 18",()=>{
    scenario(4,width,"Rename, Save, menu dialogs, Tab and Archive",r=>atDesk(width,fixed,async d=>{
      const p=d.p;await tab(p,"Partner");const name="Pond loans";
      await nameBox(p).fill(name);await press(d,"Save");
      check(offer(d.w).offer_name===name,"new name stored",offer(d.w).offer_name);
      for(const w of width===390?[320,390,641,768,900,1024,390]:[1280]){
        await p.setViewportSize({width:w,height:w<641?844:900});await settle(p);
        await r.try("Saved at "+w,async()=>{
          const msg=visible(p,".offer-head *").filter({hasText:/^\s*Saved\.\s*$/}).last();
          const a=await msg.count()?await msg.boundingBox():null,b=await opener(p).boundingBox();
          check(!a||!b||a.x+a.width+4<=b.x||b.x+b.width+4<=a.x||a.y+a.height+4<=b.y||b.y+b.height+4<=a.y,
            "space before menu",[a,b]);
        });
      }
      await r.try("unchanged feedback",async()=>{
        const note=p.getByText(/Nothing has been changed/i).first();
        if(await note.count()){
          const size=await note.evaluate((e:any)=>(globalThis as any).getComputedStyle(e).fontSize);
          check(parseFloat(size)>=14,"unchanged message at least 14px",size);
        }
      });
      await look(r,p.locator(".offer-head").first(),"header");
      const asked:string[]=[];p.removeAllListeners("dialog");
      p.on("dialog",dialog=>{asked.push(dialog.message());void dialog.dismiss()});
      for(const action of ["Duplicate","Delete","Archive"])await r.try(action+" name",async()=>{
        if(!await p.locator(".offer-head .builder-pop:visible").count())await opener(p).click();
        asked.length=0;
        await visible(p,".offer-head .builder-pop button,.offer-head .builder-pop a,.offer-head [role=menuitem]").filter({hasText:new RegExp("^"+action)}).first().click({timeout:2000});
        await nap(300);
        const dialog=visible(p,"[role=dialog],dialog");
        const text=[...asked,...await dialog.allInnerTexts(),...await dialog.locator("input").evaluateAll(es=>es.map(e=>(e as any).value))].join(" ");
        await p.keyboard.press("Escape");check(text.includes(name),"dialog names "+name,text);
      });
      await r.try("Tab past Archive",async()=>{
        const entry=visible(p,".offer-head .builder-pop button,.offer-head [role=menuitem]").filter({hasText:/Archive/}).last();
        if(!await entry.count())await opener(p).click();
        await entry.focus();await p.keyboard.press("Tab");check(!await entry.isVisible(),"menu dismissed","still open");
      });
      await p.keyboard.press("Escape");await tab(p,"Partner");await nameBox(p).fill(name+" draft");await settle(p);
      await r.try("new draft",async()=>{
        const head=await read(p);
        check(head.head.includes("DOT")&&!/\bSaved\./.test(await p.locator(".offer-head").innerText()),"dirty dot without Saved",head.head);
      });
      p.removeAllListeners("dialog");p.on("dialog",a=>{void (a.type()==="beforeunload"?a.dismiss():a.accept())});
      await opener(p).click();await visible(p,".offer-head .builder-pop button,.offer-head [role=menuitem]").filter({hasText:/^\s*Archive\s*$/}).last().click();
      await waitFor(()=>offer(d.w).status==="archived");await p.keyboard.press("Escape");await tab(p,"Partner");
      const active=await choice(p,"Archived").evaluate((e:any)=>e.checked??e.control?.checked??e.querySelector("input")?.checked??e.getAttribute("aria-checked")==="true");
      check(active&&offer(d.w).status==="archived"&&await nameBox(p).inputValue()===name+" draft","Archived below, draft retained",[active,offer(d.w).status]);
    }));
  });
}
