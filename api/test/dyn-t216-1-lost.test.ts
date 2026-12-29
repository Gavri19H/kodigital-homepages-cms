import { judge } from "./helpers/t216-data-design";
import { beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { picture, twice, labels, breakIt, noteBreak, type Region, type Finding } from "./helpers/cms-design";
import { bounds, fresh, shown, plan, grid, nameBox, data, button, refused, LONG, list } from "./helpers/t216";
import type { Page, Locator } from "playwright";
import { join } from "node:path";
import { trial, check, LINE, words, dots, event, save, settings, frame, sight, changed, reload, type Trial } from "./helpers/t216";

async function stay({p}:Trial) {
  const questions:string[]=[];
  p.removeAllListeners("dialog");
  p.on("dialog",d=>{
    questions.push(d.type());
    void d.dismiss();
  });
  const url=p.url();
  await p.evaluate("history.back()");
  for(let i=0;i<40 && !questions.length && url===p.url();i++)await frame(p);
  await frame(p);
  return {url:p.url(),questions,stayed:url===p.url() && equal(questions,["beforeunload"])};
}

for(const width of [390,1280])describe(width+"px",()=>{
  for(const [top,answer] of [[false,"lost"],[false,"503"],[false,"half"],[true,"lost"]] as const) {
    const which=(top?"settings":"save")+"-"+answer;
    for(const row of [1,2])it("T216.1 row "+row+" "+which,async()=>{
      const screen="lost-"+which+"-"+row;
      await trial(width,screen,async s=>{
        const {p,puts,before}=s;
        const expected=changed(s,"Start","Begin");
        await s.rename("Start","Begin");
        check(puts.slice().length===0 && equal(await s.read(),before),"Save cell stored Begin",puts);
        await s.press(top,answer);
        const first=puts.at(0), stored=await s.read();
        check(puts.length===1 && first?.status===(answer==="503"?503:200) &&
          equal(stored.plan,answer==="503"?before.plan:expected) && (answer==="503"?first.changes===0:first.changes>0),
          "Unexpected first Save",{puts,stored,before});
        if(row===1){
          await picture(p,screen);
          const view=await sight(p,top,LINE);
          const body=await p.locator("body").innerText();
          const messages=await p.locator('[role=alert]:visible,[role=status]:visible,[data-l11-status]:visible').allInnerTexts();
          const dirty=await dots(p).evaluateAll(es=>es.map(e=>(globalThis as any).getComputedStyle(e).backgroundColor));
          const enabled=await save(p).isEnabled() && await settings(p).isEnabled();
          const count=await event(p,"Begin").count();
          const back=await stay(s);
          const after=[await event(p,"Begin").count(),await words(p,LINE).count()];
          check(view.whole && view.near && body.split(LINE).length===2 && !/\bSaved\b/i.test(body) &&
            messages.filter(t=>t.trim() && t.trim()!=="Unsaved changes").every(t=>t.trim()===LINE) && count===1 && enabled &&
            equal(dirty,["rgb(196, 122, 0)"]) && back.stayed && equal(after,[1,1]) && puts.length===1,
            "One unconfirmed line by pressed Save, both Saves whole and enabled, dirty Begin kept on Back",
            {whole:view.whole,near:view.near,gap:view.gap,messages,dirty,enabled,count,back,after,lines:body.split(LINE).length-1,view,body});
        } else {
          await s.press(top,"ok");
          await picture(p,screen);
          const second=puts.at(1),now=await s.read();
          const body=await p.locator("body").innerText();
          const saved=await words(p,top?"Saved.":"Saved").count(),dirty=await dots(p).count();
          const receipt=await bounds(words(p,top?"Saved.":"Saved"));
          const at=await bounds(top?settings(p):save(p));
          const near=receipt.length===1 && at.length===1 && receipt[0]!.whole &&
            Math.max(at[0]!.y-receipt[0]!.bottom,receipt[0]!.y-at[0]!.bottom)<=16;
          await reload(p);
          const names=await Promise.all(["Start","Begin","Red","Blue"].map(n=>event(p,n).count()));
          check(puts.slice().length===2 && second?.status===200 && first.match===before.tag && second.match===first.match &&
            second.body===first.body && (answer==="503"?second.changes>0:second.changes===0) &&
            !body.includes(LINE) && !dirty && saved===1 && near && equal(now.plan,expected) && equal(names,[0,1,1,1]),
            "Same bytes and original ETag, one database change, Saved and only Start replaced",
            {count:puts.length,near,match:first.match??null,tag:before.tag,retry:second?.match??null,same:first.body===second?.body,status:second?.status,changes:puts.map(w=>w.changes),samePlan:equal(now.plan,expected),dirty,saved,names,line:body.includes(LINE),receipt,at,before,now,body});
        }
      });
    },45000);
  }
});

const rules=["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule=typeof rules[number];
const tabsAt=".lg-qgroups > [role=tab]";
const head=(p:Page)=>shown(p,".lg-editor-head");
const field=(p:Page)=>shown(p,"[data-l11-editor]");
const add=(p:Page)=>shown(p,"[data-l11-add]");
const picker=(p:Page)=>shown(p,"[data-l11-picker]");

async function bar(p:Page):Promise<Finding[]> {
  const h=head(p);
  const controls=[
    h.getByRole("link",{name:/Back|Quotes|Funnels/i}).or(shown(h,'a[href="'+new URL(list).pathname+'"]')),
    h.getByRole("button",{name:/Preview/i}).or(shown(h,'[title*="Preview" i]')),
    button(h,/^Publish$/i),button(h,/^Save$/i)
  ];
  const boxes=await Promise.all(controls.map(bounds));
  const middle=boxes.flat().map(b=>b.y+b.height/2);
  const actions=boxes.every(b=>b.length===1 && b[0]!.whole) && Math.max(...middle)-Math.min(...middle)<4;
  return actions?[]:[{rule:"Funnel editor",says:"Back, Preview, Publish and Save in one row, saw "+JSON.stringify(boxes)}];
}

async function unique(p:Page,root:string):Promise<Finding[]> {
  const names=await labels(p,root);
  const keys=await shown(p,root+" :is(input:not([type=hidden]),textarea,select)[name]")
    .evaluateAll(es=>es.map((e:any)=>e.name));
  return [...twice(names),...twice(keys)];
}

async function fits(item:Locator):Promise<Finding[]> {
  const seen=await bounds(item);
  return seen.length===1 && seen[0]!.whole?[]:[{rule:"Minimal",says:"common control outside the window or covered "+JSON.stringify(seen)}];
}

async function plantChecks(p:Page,o:Region,common:Locator,where:string) {
  const misses:Finding[]=[];
  const root='document.querySelector("'+o.root+'")';
  for(const [rule,what,html] of [
    ["Words","a five word label","<label>Fill in this name here</label>"],
    ["Controls","a slider","<input type=range>"],
    ["Look","magenta ink","<span style='color:#ff00ff!important'>Wrong ink</span>"],
    ["Phone and computer","a cut button","<button style='display:block!important;overflow:hidden!important;width:4px!important;max-width:4px!important;white-space:nowrap!important;padding:0!important'>Clipped button</button>"]
  ] as const){
    const put=`(()=>{const e=document.createElement("div");e.id="t216-fault";e.style.cssText="position:fixed!important;top:2px!important;left:2px!important;z-index:99999!important;display:block!important";e.innerHTML=${JSON.stringify(html)};${root}.append(e)})()`;
    if(!await breakIt(p,o,rule,where+" "+what,put,'document.getElementById("t216-fault").remove()'))
      misses.push({rule,says:"missed "+what});
  }
  async function prove(rule:Rule,what:string,at:Locator,measure:()=>Promise<Finding[]>,duplicate=false) {
    const before=await measure();
    const node=await at.elementHandle();
    check(node,"Missing break target",what);
    const old=await node.getAttribute("style");
    try{
      await node.evaluate((e:any,dup)=>{
        if(dup)e.insertAdjacentHTML("beforeend",'<div id="t216-dup"><label>Repeat name</label><label>Repeat name</label></div>');
        else {
          e.style.setProperty("transition","none","important");
          e.style.setProperty("position","relative","important");
          e.style.setProperty("top","1200px","important");
        }
      },duplicate);
      await frame(p);
      const red=(await measure()).find(f=>f.rule===rule&&!before.some(b=>b.says===f.says));
      if(red)noteBreak(rule,where+" "+what,red.says);
      else misses.push({rule,says:"missed "+what});
    }finally{
      await node.evaluate((e:any,style)=>{
        e.querySelector("#t216-dup")?.remove();
        if(style===null)e.removeAttribute("style");else e.setAttribute("style",style);
      },old);
      await frame(p);
    }
  }
  await prove("One place","duplicated name",p.locator(o.root),()=>unique(p,o.root),true);
  await prove("Minimal","common action below window",common,()=>fits(common));
  await prove("Funnel editor","Publish off its row",button(head(p),"Publish"),()=>bar(p));
  return misses;
}

async function inspect(p:Page,screen:string,state:string,root:Locator,common:Locator) {
  const where=screen+(state?"-"+state:"");
  const found:Finding[]=[];
  await frame(p);
  await picture(p,where);
  await p.evaluate('document.querySelectorAll("[data-t216-root]").forEach(e=>e.removeAttribute("data-t216-root"))');
  await root.evaluate((r:any)=>{
    r.setAttribute("data-t216-root","");
    for(const e of r.querySelectorAll("th,button,span,a,strong")) {
      if(/^(Spring|Pine|Shop|Start|Begin|Red|Blue|Rose|W{40,60}|Visit \d+ \d+)$/.test(e.textContent.trim()))e.setAttribute("data-t216-name","");
    }
  });
  const region:Region={root:"[data-t216-root]",content:"[data-t216-name]",ownList:"[name=screens]",
    tables:screen==="data-grid",tabsAt,tabs:["Screens","Look","Logic","Data","Launch"]};
  found.push(...await judge(p,region),...await unique(p,region.root),...await fits(common));
  found.push(...await bar(p));
  if(screen==="data-grid"){
    const rows=await grid(p).evaluate((t:any)=>[...t.querySelectorAll("tr")].filter((r:any)=>r.checkVisibility()).map((r:any)=>r.cells.length));
    if(rows.length<2 || rows.some(n=>n!==3 && n!==1))found.push({rule:"Controls",says:"expected Moment and two connections per row "+JSON.stringify(rows)});
    const bad=await shown(grid(p),"button[data-t216-name]").evaluateAll(es=>es.map((e:any)=>{
      const s=(globalThis as any).getComputedStyle(e);
      return [e.innerText,s.fontWeight,s.padding];
    }).filter(a=>a[1]!=="400"||a[2]!=="3px 5px"));
    if(bad.length)found.push({rule:"Look",says:"Event weight and padding "+JSON.stringify(bad)});
  }
  if(screen==="top-data" && (state==="typed"||state==="lost"||state==="refused"||state==="saved")){
    const mark=await dots(p).evaluateAll(es=>es.map((e:any)=>(globalThis as any).getComputedStyle(e).backgroundColor));
    if(!equal(mark,state==="saved"?[]:["rgb(196, 122, 0)"]))
      found.push({rule:"Look",says:"orange dot should track unsaved changes, saw "+JSON.stringify(mark)});
  }
  if(screen==="data-connections" && state==="lost"){
    const line=await bounds(words(p,LINE)),action=await bounds(save(p));
    const a=action[0],b=line[0];
    if(!a||!b||line.length!==1||!b.whole||Math.max(b.y-a.bottom,a.y-b.bottom)>16||
      p.viewportSize()!.width===390&&b.bottom<=a.y)
      found.push({rule:"Phone and computer",says:"One whole line near Save "+JSON.stringify({line,action})});
  }
  if(screen==="data-plan-save" || screen==="data-plan-settings"){
    const top=screen==="data-plan-settings";
    if(!top){
      const a=await save(p).boundingBox(),t=await grid(p).locator("..").boundingBox();
      if(!a||!t||a.y<t.y+t.height || a.x<p.viewportSize()!.width/2)
        found.push({rule:"Minimal",says:"Save under card at right "+JSON.stringify({a,t})});
    }
    const message=state==="lost"?LINE:state==="refused"?refused:state==="long"?LONG:"";
    if(message){
      const view=await sight(p,top,message);
      if(!view.whole || !view.near || (await p.locator("body").innerText()).split(message).length!==2)found.push({rule:"Phone and computer",says:"line and Saves "+JSON.stringify(view)});
      if(state==="refused"){
        const element=await words(p,message).elementHandle();
        check(element,"No standing line for break",view);
        const style=await element.getAttribute("style");
        try{
          if(!top && p.viewportSize()!.width===390 && view.near){
            const saveBox=view.lower[0]!;
            await element.evaluate((e:any,{right,y})=>{
              e.style.setProperty("transition","none","important");
              e.style.setProperty("position","relative","important");
              const box=e.getBoundingClientRect();
              e.style.setProperty("left",right-box.right+"px","important");
              e.style.setProperty("top",y-box.bottom-5+"px","important");
            },saveBox);
            await frame(p);
            const moved=await sight(p,false,message);
            const short=moved.line[0];
            if(moved.whole && short?.lines===1 && short.bottom<=moved.lower[0]!.y &&
              moved.gap!==undefined && moved.gap>=3 && moved.gap<=16 && !moved.near)
              noteBreak("Phone and computer",where+" 390 short refusal above Save",
                "short line "+moved.gap+"px above Save, expected beside or below");
            else found.push({rule:"Phone and computer",says:"failed to isolate short line above Save "+JSON.stringify(moved)});
            await element.evaluate((e:any,v)=>v===null?e.removeAttribute("style"):e.setAttribute("style",v),style);
          }
          await element.evaluate((e:any)=>{
            e.style.setProperty("transition","none","important");
            e.style.setProperty("position","relative","important");
            e.style.setProperty("top","1200px","important");
          });
          await frame(p);
          const broken=await sight(p,top,message);
          if(view.near && !broken.near)noteBreak("Phone and computer",where+" "+p.viewportSize()!.width+" line far below button",
            "refusal gap "+broken.gap+"px, expected 3 to 16");
          else if(view.near)found.push({rule:"Phone and computer",says:"missed displaced line "+JSON.stringify(broken)});
        } finally {
          await element.evaluate((e:any,v)=>v===null?e.removeAttribute("style"):e.setAttribute("style",v),style);
          await frame(p);
        }
      }
      const line=view.line[0];
      if(line && (line.ink!=="rgb(192, 57, 43)" || line.size!=="11.5px" || line.weight!=="600" ||
        line.ground!=="rgba(0, 0, 0, 0)" || !/^["']?Inter\b/.test(line.font)))
        found.push({rule:"Look",says:"refusal "+JSON.stringify(line)});
    }
  }
  if(!state)found.push(...await plantChecks(p,region,common,where+" "+p.viewportSize()!.width));
  return found.map(f=>({...f,says:where+" "+f.says}));
}

type See=(screen:string,root:Locator,common:Locator,state?:string)=>Promise<void>;
for(const width of [390,1280])describe(width+"px",()=>{
  function group(screens:string[],open:(s:Trial,see:See)=>Promise<void>,empty=false){
    describe(screens.join(" / "),()=>{
      const results=new Map<string,Finding[]>();
      beforeAll(async()=>{
        const s=await fresh(width,empty);
        try{
          await open(s,async(screen,root,common,state="")=>{
            const found=await inspect(s.p,screen,state,root,common);
            results.set(screen,[...results.get(screen)??[],...found]);
          });
        } finally{await s.close();}
      },100000);
      for(const screen of screens)for(const rule of rules){
        it("Design "+rule+" "+screen+" "+width,()=>{
          const bad=results.get(screen)?.filter(f=>f.rule===rule);
          check(bad?.length===0,rule+" "+screen+" "+width,bad??"unmeasured");
        });
      }
    });
  }
  group(["data-connections","top-data"],async(s,see)=>{
    const {p}=s;
    await p.evaluate("document.fonts.ready");
    // Used screen only. Preserve the list as rendered even when its font
    // check fails, and keep the finding separate from the editor checks.
    try { await picture(p,"funnel-list"); }
    catch(error) {
      if(!String(error).includes("Inter is named and not loaded"))throw error;
      console.warn("Look funnel-list",width,String(error));
      if(process.env.DESIGN_PICS)await p.screenshot({path:join(process.env.DESIGN_PICS,"funnel-list-"+width+".png")});
    }
    await s.enter();
    await picture(p,"screens-funnel");
    await data(p);
    await add(p).waitFor();
    await see("data-connections",plan(p),add(p),"empty");
    await see("top-data",head(p),button(head(p),"Save"),"empty");
    await add(p).click();
    await picker(p).waitFor();
    await picture(p,"connections-add");
    await see("data-connections",picker(p),button(picker(p),"Amplitude"),"menu");
    await button(picker(p),"Amplitude").click();
    await field(p).locator("input[name=name]").fill("Pine");
    await picture(p,"data-amplitude");
    await button(field(p),"Done").click();
    await field(p).waitFor({state:"hidden"});
    await add(p).click();
    await button(picker(p),"Google Ads").click();
    await field(p).locator("input[name=name]").fill("Shop");
    await field(p).locator("input[name=tag_id]").fill("AW-123456");
    await picture(p,"data-ads");
    await button(field(p),"Done").click();
    await field(p).waitFor({state:"hidden"});
    await see("data-connections",plan(p),add(p));
    await see("top-data",head(p),button(head(p),"Save"));
    await see("data-connections",plan(p),save(p),"typed");
    await see("top-data",head(p),button(head(p),"Save"),"typed");
    await s.press(false,"404");
    await see("data-connections",plan(p),save(p),"refused");
    await see("top-data",head(p),button(head(p),"Save"),"refused");
    await s.press(false,"lost");
    await see("data-connections",plan(p),save(p),"lost");
    await see("top-data",head(p),button(head(p),"Save"),"lost");
    await s.press(false,"ok");
    await see("data-connections",plan(p),save(p),"saved");
    await see("top-data",head(p),button(head(p),"Save"),"saved");
  },true);
  group(["data-grid","data-plan-save","data-plan-settings"],async(s,see)=>{
    const {p}=s;
    await s.openPlan();
    const footer=save(p).locator("..");
    const upper=settings(p).locator("../..");
    await see("data-grid",plan(p),save(p));
    await event(p,"Start").click();
    await nameBox(p).waitFor();
    await picture(p,"data-plan-field");
    await nameBox(p).fill("Begin");
    await button(p,"Save cell").click();
    await event(p,"Begin").waitFor();
    await settings(p).waitFor();
    await see("data-grid",plan(p),save(p),"typed");
    await see("data-plan-save",footer,save(p));
    await see("data-plan-settings",upper,settings(p));
    for(const top of [false,true]){
      const name=top?"data-plan-settings":"data-plan-save";
      const root=top?upper:footer,action=top?settings(p):save(p);
      await s.press(top,"404");
      await see(name,root,action,"refused");
      await see("data-grid",plan(p),save(p),top?"settings-refused":"refused");
      const line=await words(p,refused).elementHandle();
      check(line,"No refusal",await p.locator("body").innerText());
      await line.evaluate((e:any,t)=>{e.textContent=t;},LONG);
      await see(name,root,action,"long");
      await line.evaluate((e:any,t)=>{e.textContent=t;},refused);
      await s.press(top,"lost");
      await see(name,root,action,"lost");
      await see("data-grid",plan(p),save(p),top?"settings-lost":"lost");
      await s.press(top,"ok");
      await see("data-grid",plan(p),save(p),top?"settings-saved":"saved");
      if(await action.count())await see(name,root,action,"saved");
      if(!top)await s.rename("Begin","Start");
    }
    const {stage,id}=s;
    const old=await stage.open(width,width===390?844:900);
    await old.goto(p.url().split("#")[0]+"?inspector=1#tab=dyn-connectors");
    await grid(old).waitFor({timeout:5000});
    const ids=await shown(grid(old),"tbody tr").evaluateAll(es=>es.map(e=>e.getAttribute("data-l11-moment")||e.getAttribute("data-moment")).filter(Boolean));
    await old.context().close();
    check(ids.length>=28,"Missing stored moment identifiers",ids);
    const pine=s.before.plan.flatMap(r=>r.cells).find(c=>c.event==="Start")!;
    for(const many of [false,true]){
      const rows=many?ids.slice(0,28).map((moment,i)=>({moment,cells:Array.from({length:3},(_,j)=>({
        key:crypto.randomUUID(),connector_id:pine.connector_id,op:"event",event:i+j===0?"W".repeat(60):"Visit "+i+" "+j,
        fields:[{name:"Colour",source:{const:"Gold"}}],rules:{},
      }))})):[];
      stage.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=json_set(json,'$.plan',json(?)) WHERE area='connectors' AND quote_id=?")
        .run(JSON.stringify(rows),stage.rowId("leadgen_quotes",id));
      await reload(p);
      const state=many?"many":"empty";
      await see("data-grid",plan(p),save(p),state);
      await see("data-plan-save",save(p).locator(".."),save(p),state);
      if(many){
        await s.rename("Visit 0 1","Begin");
        await see("data-plan-settings",settings(p).locator("../.."),settings(p),state);
      }
    }

  });
});
