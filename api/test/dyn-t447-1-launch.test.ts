// T234 Sites, T296 review, T342 Fix and T284 Draft, all in the normal editor.
import { describe, it } from "vitest";
import { judge, labels, picture, twice } from "./helpers/cms-design";
import { open, save, see, set, shown, startRig, tab, toSites, words, type Rig, type Site } from "./helpers/dyn-t234-rig";
import { draft, turnOff } from "./helpers/dyn-t246-steps";
import { browserWords } from "./helpers/dyn-t260";
import { askDesign, pressAsk, pressSave, view } from "./helpers/dyn-t280";
import { rest, run84, trial, typeName, LONG } from "./helpers/dyn-t284";
import { auctionRow, broken, goodAuction, landed, launch, pressFix, publish, read, repair } from "./helpers/dyn-t342-a-launch";

const key = ["","","","SITE-BRAND-AFTER-RELOAD","SITE-TYPED-LOST-BY-FIX","PUBLISH-QUESTION-OUTDATED","DEACTIVATE-AFTER-404","LAUNCH-OLDER-TESTS"];
const name = (i:number,what:string,width:number)=>`T447.${i===7?3:2}-${i} S0:${key[i]} ${what} ${width}`;
const widths=[390,1280], N=JSON.stringify;
function need(ok:unknown, press:string, seen:unknown, want:string) {
  if(!ok) throw new Error(press+" — saw "+N(seen)?.slice(0,750)+", expected "+want);
}
function row(r:Rig,site:Site) {return r.page.locator('details[data-site-id="'+site.toLowerCase()+'"]');}
function testSite(i:number,what:string,go:(r:Rig,w:number)=>Promise<void>) {
  for(const w of widths) it(name(i,what,w),async()=>{
    const r=await startRig(w);
    try {await go(r,w);}
    catch(e){throw new Error(what+" — "+String(e).replace(/\s+/g," ").slice(0,1100));}
    finally {await r.close();}
  },90000);
}
const writes=(r:Rig,site:Site)=>r.sent.filter(s=>s.path.split("?")[0]!.endsWith("/activation/"+site.toLowerCase()));
const address="member-cover-for-families-with-two-or-more-children-winter-2027-a";
const id="G-ABC1234567";
async function siteDesign(r:Rig,width:number,site:Site,screen:string){
  const p=r.page, o={width,tabs:true,open:site,four:true};
  await rest(p);
  await picture(p,"t447-"+screen);
  await run84(p,`marks(${N(o)})`);
  const root="[data-t234d-root]", content='a[href^="https://"], [data-t234d-own], [data-t234d-strip]';
  const faults=[...await judge(p,{root,content,fits:true}),...twice(await labels(p,root))];
  need(!faults.length,screen+" Sites",faults,"one list with the approved layout and labels");
}
describe("piece 3",()=>{
  testSite(3,"first On then compare branding before and after reload",async(r,w)=>{
    const p=r.page;
    await set(p,"West",{on:true,address,id});
    const got=await save(r,"West",{once:true});
    need(r.stored("West").on,"confirm first West Save",got,"West live");
    const values=async()=>{
      await open(p,"West");
      const brand=row(r,"West").locator("[data-branding-site]");
      if(await brand.count()) await brand.locator("[data-branding-status]").waitFor({state:"hidden"});
      return brand.locator("[data-branding-value]:visible").evaluateAll(es=>Object.fromEntries(es.map(e=>[e.getAttribute("data-branding-value"),e.textContent])));
    };
    const first=await values();
    await r.reload(); const stored=await values();
    need(["site_name","favicon_url","brand_color","logo_url"].every(k=>stored[k] && first[k]===stored[k]),"West Save before reload",first,"the four reloaded values "+N(stored));
    await siteDesign(r,w,"West","branding");
  });
  testSite(7,"one Sites list routes Analytics ID and Address to East alone",async(r,w)=>{
    const p=r.page,west=r.stored("West");
    await open(p,"East");
    const tabs=await p.getByText("Per site",{exact:true}).filter({visible:true}).count();
    const analytics=row(r,"East").getByLabel("Analytics ID",{exact:true});
    need(!tabs && await analytics.isVisible(),"Launch › Activation › Sites › East",await words(p),"Analytics ID beside Address, no Per site");
    await set(p,"East",{address:"kept-way"}); await analytics.fill(id);
    const t={r,width:w,place:"East",heard:0,faults:[]};
    await pressSave(t); await pressAsk(t,"publish",true);
    const requests=writes(r,"East");
    need(requests.length===1 && requests[0]?.method==="PUT" && requests[0].body.includes(id) && !writes(r,"West").length,"East Publish anyway twice",r.sent,"one East activation PUT with Analytics ID");
    await r.reload(); const got=await shown(p,"East");
    need(got.on && got.id===id && got.address==="kept-way" && N(west)===N(r.stored("West")),"reload Sites",got,"only East changed, ID and Address kept");
    await siteDesign(r,w,"East","analytics");
  });
  for(const w of widths) it(name(6,"Sites with long title",w),()=>trial("long Sites",w,async t=>{
    const p=t.r.page;
    await open(p,"East"); await set(p,"East",{address,id});
    await typeName(p,LONG); await rest(p);
    need(!await p.getByRole("button",{name:"Save settings",exact:true}).filter({visible:true}).count(),"type title above Sites",await words(p),"no Settings Save above Sites");
    await siteDesign(t.r,w,"East","longest");
  }),60000);
});
describe("piece 4",()=>{
  for(const w of widths) it(name(4,"refused publish › Fix › auction Save › Launch",w),()=>launch("launch-check","West through Fix",w,async (t:any)=>{
    const pick=await goodAuction(t,"First pick"), v=await broken(t,false);
    need(!await publish(t),"West On west1 Save",t.r.sent,"auction refusal");
    const item=auctionRow(await read(t.p));
    need(item,"Status",await words(t.p),"auction Fix ›");
    await picture(t.p,"t447-auction");
    await pressFix(t.p,item);
    need(await landed(t,"Fix",v),"Fix",t.wrong,"affected version");
    need(await repair(t,v,pick),"pick auction and Save",t.wrong,"repaired auction");
    await toSites(t.p); await open(t.p,"West");
    const got=await shown(t.p,"West"), stored=t.r.stored("West"), text=await row(t.r,"West").innerText();
    need(got.on && got.address==="west1" && ((stored.on && stored.address==="west1") || /not saved|unsaved|save (?:again|to)|changed|not stored/i.test(text)),"Launch after Fix and Save",{got,stored,text},"West On west1 stored or visibly unsaved");
    if(!stored.on) await save(t.r,"West");
    await t.r.reload();
    need(t.r.stored("West").on && (await shown(t.p,"West")).address==="west1","West Save and reload",t.r.stored("West"),"On west1");
  }),100000);
  for(const revert of [true,false]) testSite(5,revert?"restore Address and Save":"change Address under question then Publish anyway",async(r,width)=>{
    const p=r.page,t={r,width,place:"East",heard:0,faults:[]};
    await set(p,"East",{address}); await pressSave(t);
    const review=await view(t);
    need(review.lines.some(l=>l.words.includes(address)),"East Save",review.lines,"question about the new address");
    await picture(p,"t447-review");
    const faults=askDesign(review,["Address: https://east.example/lg/"+address],await browserWords(p));
    await set(p,"East",{address:revert?"join":"third"});
    if(revert) await row(r,"East").locator("[data-save-activation]").click();
    else if(await tab(p,"Live funnel") && (await view(t)).card) await pressAsk(t,"publish");
    await rest(p);
    const stale=!!(await view(t)).card;
    need(!stale && !writes(r,"East").length,"edit Address then "+(revert?"row Save":"confirm old question"),{stale,sent:r.sent},"old question gone and no write");
    await open(p,"East");
    if(!revert){
      const message="The site settings changed. Save again to review them.";
      const line=row(r,"East").getByText(message,{exact:true});
      need(await line.isVisible() && await p.getByText(message,{exact:true}).filter({visible:true}).count()===1,"confirm changed address",await words(p),"one "+message+" beside East Save");
      await siteDesign(r,width,"East","changed");
    }
    need(!faults.length,"long address review",faults,"approved review");
  });
});
describe("piece 5",()=>{
  const live=async(r:Rig,action:string)=>{
    await toSites(r.page); await open(r.page,"West");
    const d=row(r,"West").getByRole("button",{name:"Deactivate",exact:true});
    need(await d.isVisible() && await d.isEnabled(),action,await words(r.page),"West Deactivate visible and enabled");
  };
  testSite(6,"lost On › Draft › DELETE 404 › delayed On",async(r,w)=>{
    await set(r.page,"West",{on:true,address:"w1"}); r.loseNext();
    const lost=await save(r,"West",{once:true});
    need(lost.some(s=>s.status===-1) && !r.stored("West").on,"West Save",lost,"On unconfirmed and not yet stored");
    const off=await draft(r);
    need(off.some(s=>s.method==="DELETE" && s.path.endsWith("/west") && s.status===404),"Draft",off,"DELETE West answered 404");
    // Deliver the delayed activation through the real server after the negative read.
    await r.send("West",{on:true,address:"w1"});
    await live(r,"Draft, DELETE 404, then West arrives");
    await siteDesign(r,w,"West","uncertain");
    await turnOff(r,"West");
    need(!r.stored("West").on,"Deactivate West",r.stored("West"),"West off");
  });
  testSite(6,"another window switches West on before Draft",async r=>{
    await r.send("West",{on:true,address:"elsewhere"});
    await draft(r);
    need(r.stored("West").on,"Draft after concurrent On",r.sent,"other window's West still live");
    await live(r,"Draft found another live site");
  });
  testSite(6,"412 then Turn off restores focus",async r=>{
    await set(r.page,"West",{on:true,address:"w1"});
    await r.send("West",{on:true,address:"other"});
    const sent=await save(r,"West",{once:true});
    need(sent.some(s=>s.status===412),"West Save against newer site",sent,"412");
    await live(r,"412");
    await turnOff(r,"West");
    need(await see(r.page,'document.activeElement===T234.button("West","Save")'),"Turn off after 412",await see(r.page,"document.activeElement.outerHTML"),"focus on West Save");
  });
});
describe("piece 6",()=>{
  for(const kind of ["refused","no answer","stored answer lost","other window"] as const)
    testSite(3,"first West Save — "+kind,async r=>{
      const p=r.page;
      await set(p,"West",{on:true,address:"first",id});
      const cut=kind==="stored answer lost";
      if(cut) await r.cutNext();
      if(kind==="refused") await r.refuse(true,400);
      if(kind==="no answer") r.loseNext();
      if(kind==="other window") await r.send("West",{on:true,address:"elsewhere"});
      const sent=await save(r,"West",{once:true,cut});
      if(kind==="refused") await r.refuse(false);
      if(cut) await r.wasCut();
      await open(p,"West");
      const text=await row(r,"West").innerText(),got=await shown(p,"West");
      if(kind==="other window"){
        need(sent.some(s=>s.status===412) && r.stored("West").address==="elsewhere" && /another window/.test(text),"Save over other window",{sent,text},"412 and newer site kept");
        return;
      }
      need(got.address==="first" && got.on && got.id===id,"West Save "+kind,got,"typed On, Address and Analytics ID");
      if(!cut){
        const message=kind==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.";
        need(text.includes(message) && !text.includes("Refused with") && !r.stored("West").on,"West Save "+kind,text,message+" without server detail");
        await save(r,"West",{once:true});
      } else {
        await row(r,"West").locator("[data-save-activation]").click(); await rest(p);
        need(writes(r,"West").length===1 && !/not confirmed/i.test(await row(r,"West").innerText()),"retry stored Save",r.sent,"one activation only and no warning");
      }
      await r.reload();
      const now=await shown(p,"West");
      need(now.address==="first" && now.on && now.id===id,"retry and reload",now,"West stored exactly once");
    });
});
