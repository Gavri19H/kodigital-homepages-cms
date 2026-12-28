import { afterSave } from "./helpers/hand-save-navigation";
import { it, vi } from "vitest";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { EDITOR, openStage, type Locator, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";
import { next, words } from "./helpers/t37-set-up";
import { operator } from "./helpers/t37-operator";
import { openPlace } from "./helpers/quote-tabs";

type Width = 390 | 1280;
type Task = "T37.1" | "T37.2" | "T37.3" | "T37.4";
type Quote = { id:string; funnel:string; variant:string };
type Line = { kind:string; text:string };
const clean = (v:unknown) => String(v instanceof Error ? v.message : v)
  .replaceAll("|","/").replace(/\s+/g," ").trim();
const subtitle = (s:string) => s.slice(0,160);
const visible = (l:Locator) => l.filter({visible:true}).first();
const wait = (ms:number) => new Promise(r=>setTimeout(r,ms));
const base = EDITOR+"/admin/leadgen";
const height = (w:Width) => w===390 ? 844 : 960;

function report(task:Task,screen:string,width:Width,action:string,result:Obj){
  const prefix=["HAND",task,screen,width,action].map(clean).join("|")+"|";
  const json=()=>clean(JSON.stringify(result));
  // Preserve complete readings whenever possible, including all seven Walk-fit headings.
  for(const key of ["store","panel","visitor","canvas","save","ERROR"]){
    if(prefix.length+json().length<3000)break;
    const str=clean(JSON.stringify(result[key]??null));
    if(str.length>360)result[key]=str.replace(/["\\]/g,"'").slice(0,350)+"…";
  }
  process.stdout.write(prefix+json()+"\n");
}

async function unfold(l:Locator) {
  await l.waitFor({state:"attached"});
  const closed=l.locator("xpath=ancestor::details[not(@open)]");
  for(let i=0;i<7 && await closed.count();i++) await closed.first().locator(":scope > summary").click();
}
async function choose(l:Locator,label:string) {
  await unfold(l);
  if(await l.isVisible()) await l.selectOption({label});
  else await l.locator("xpath=following-sibling::*[@data-choice-bar][1]").getByRole("button",{name:label,exact:true}).click();
  await wait(125);
}
async function picked(l:Locator) {
  await unfold(l);
  if(await l.isVisible()) return l.evaluate((e:any)=>e.selectedOptions[0]?.label);
  return l.locator("xpath=following-sibling::*[@data-choice-bar][1]").locator("[aria-pressed=true]:visible").innerText();
}

// The canvas forbids scripts. Take two equal, nonempty samples from outside,
// reacquiring both the frame and its document on every attempt.
async function drawing(p:Page,where:"canvas"|"play"|"visitor",qid?:string) {
  let previous="", last:Obj|undefined;
  const deadline=Date.now()+15_000;
  for(let i=0;Date.now()<deadline;i++){
    await wait(160);
    const frames=where==="visitor" ? [p.mainFrame()] : where==="play" ?
      p.frames().filter(f=>f.parentFrame()?.parentFrame()===p.mainFrame()) :
      [await p.locator("#lg-studio-canvas-frame").elementHandle({timeout:120}).then(e=>e?.contentFrame()).catch(()=>null)];
    let sample:Obj|undefined;
    for(const frame of frames){
      if(!frame) continue;
      const got=await frame.evaluate(String.raw`(()=>{
        const d=document, id=${JSON.stringify(qid??"")}, seen=e=>e.checkVisibility({checkOpacity:true})&&e.getBoundingClientRect().width>0,
          text=e=>(e?.innerText||"").replace(/\s+/g," ").trim(),
          marked=[...d.querySelectorAll("[data-question-id],[data-lg-dyn-id]")].filter(seen),
          key=e=>e.getAttribute("data-question-id")||e.getAttribute("data-lg-dyn-id"),
          part=marked.find(e=>key(e)===id), root=d.querySelector("#lg-funnel-root")||d.body;
        if(!root||!text(root))return null;
        const out={text:text(d.body).slice(0,215),width:innerWidth};
        if(id && part) {
          const b=part.getBoundingClientRect(), cs=getComputedStyle(part);
          out.part=text(part).slice(0,105);
          out.px=[Math.round(b.y),Math.round(b.height),cs.marginTop,cs.marginBottom];
          out.size=cs.fontSize;
          if(out.part.includes("How old are you?")){
            out.boxes=marked.slice(0,6).map(e=>[key(e),Math.round(e.getBoundingClientRect().y),Math.round(e.getBoundingClientRect().height)]);
          }
        }
        if(id && !part) out.missing=id;
        return out;
      })()`).catch(()=>null) as Obj|null;
      if(got && (!sample || got.part)) sample=got;
    }
    if(!sample){previous="";continue;}
    last=sample;
    // The progress counter changes on every frame. Wait for the heading itself.
    const now=JSON.stringify(sample.part ? {...sample,text:undefined} : sample);
    if(now===previous && (!sample.missing || i>=8))return sample;
    previous=now;
  }
  throw Error(where+" did not settle: "+JSON.stringify(last));
}

function hand(s:Stage,p:Tab,task:Task,width:Width){
  const db=s.db, op=operator(p,EDITOR);
  const loc=(sel:string)=>visible(p.locator(sel));
  const one=(sql:string,...args:unknown[])=>db.prepare(sql).get(...args);
  const many=(sql:string,...args:unknown[])=>db.prepare(sql).all(...args) as Obj[];
  const num=(q:Quote)=>s.rowId("leadgen_quotes",q.id);
  const flow=(q:Quote)=>JSON.parse(one("SELECT json FROM leadgen_dyn_quote_settings WHERE area='flow' AND quote_id=?",num(q))?.json??"{}");
  let result:Obj, errors:string[], failures=0, lines:Line[]=[];
  const check=(ok:unknown,why:string)=>{if(!ok)errors.push(why);};
  async function attempt<T>(where:string,fn:()=>Promise<T>){
    try{return await fn();}catch(e){errors.push(where+" "+subtitle(clean(e)));return undefined;}
  }
  async function step(screen:string,action:string,run:(out:Obj)=>Promise<void>){
    const start=p.sent.length;
    errors=[]; lines=[];
    result={save:"read only",panel:{},store:null,canvas:null,visitor:null};
    await attempt("step",()=>run(result));
    const writes=p.sent.slice(start).filter(r=>!/(preview|check|render|compare)(\?|$)/.test(r.path));
    if(writes.length) result.save=writes.map(r=>[r.method,r.path.split("?")[0]!.split("/").slice(-2).join("/"),r.status]);
    else if(result.save==="awaiting save") result.save="not completed";
    if(errors.length){failures++;result.ERROR=errors.join(" / ").slice(0,520);}
    report(task,screen,width,action,result);
  }
  async function go(path:string){
    await p.goto(base+path,{waitUntil:"load",timeout:15_000});
    await settle();
  }
  async function settle(){
    await p.waitForLoadState("networkidle",{timeout:1800}).catch(()=>{});
    await wait(180);
  }
  const board=(q:Quote,v=q.variant)=>go("/quotes/"+q.id+"/edit?funnel="+q.funnel+"&variant="+v);
  async function screen(q:Quote,id:string){
    await go("/sections/"+id+"/edit?quote_id="+q.id);
    await p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    const device=loc('[data-canvas-switch="'+(width===390?"mobile":"desktop")+'"]');
    if(await device.isVisible() && await device.getAttribute("aria-pressed")!=="true")await device.click();
    await wait(350);
  }
  async function tab(name:string){
    const b=loc('[data-insp-tab-btn="'+name+'"]');
    if(await b.getAttribute("aria-selected")!=="true")await b.click();
    await wait(160);
  }
  async function layers(){
    const b=loc("[data-rail-tab=layers]");
    if(await b.isVisible() && await b.getAttribute("aria-selected")!=="true")await b.click();
  }
  async function part(id:string){
    await layers();
    await loc('[data-outline-qid="'+id+'"] [data-outline-row]').click();
    await wait(260);
  }
  async function add(id:string){
    await layers();
    const ids=await p.locator("[data-outline-qid]:visible").evaluateAll(rows=>rows.map(r=>r.getAttribute("data-outline-qid")!));
    const selector='[data-part-id="part-'+id+'"]';
    const piece=loc(selector);
    const fold=p.locator("details[data-part-group]:visible").filter({has:p.locator(selector)}).first();
    const end=Date.now()+15_000;
    while(!await piece.isVisible() && !await fold.isVisible()){
      if(Date.now()>=end)throw Error("Add did not show "+id);
      await loc('[data-rail-tab="add"]').click();
      await wait(250);
    }
    if(!await piece.isVisible() && !await fold.evaluate((e:any)=>e.open))await fold.locator(":scope > summary").click();
    await piece.click();
    // The new part can be the second Spacer. Select the new Layers row by ID.
    await layers();
    const exclude=ids.map(qid=>':not([data-outline-qid="'+qid+'"])').join("");
    const added=loc("[data-outline-qid]"+exclude+" [data-outline-row]");
    await added.click();
    await loc('[data-insp-entry="part-'+id+'"]').waitFor();
    await tab("Content");
    if(id==="checkout")await p.locator("#l9-source:visible").waitFor();
  }
  async function save(press:()=>Promise<unknown>,path:RegExp){
    result.save="awaiting save";
    const from=p.sent.length;
    await press();
    for(const end=Date.now()+15_000;Date.now()<end;){
      const writes=p.sent.slice(from).filter(r=>path.test(r.path));
      if(writes.length && writes.every(r=>r.status)){
        await settle();
        if(writes.some(r=>r.status>=400))throw Error("Save refused "+await alerts());
        return;
      }
      await wait(110);
    }
    result.save="no completed save";
    throw Error("No completed save for "+path+" "+await alerts());
  }
  const alerts=async()=>clean((await p.locator("#lg-section-error:visible,[role=alert]:visible,[role=status]:visible").allInnerTexts()).join(" ")).slice(0,360);
  async function pressSave(){
    await loc("#lg-section-save").click();
    const all=loc("[data-insp-save-all]");
    if(await all.waitFor({timeout:650}).then(()=>true,()=>false))await all.click();
  }
  // Show when writes the flow in place. The section PUT reopens the editor.
  const saveScreen=(flowPath?:RegExp)=>flowPath
    ? save(pressSave,flowPath)
    : afterSave(p,()=>save(pressSave,/\/sections\/lgs_\w+$/));
  async function launch(q:Quote,focus:RegExp){
    await board(q);
    await openPlace(p,"activation");
    await tab("Status");
    await wait(230);
    const open=op.button(/^Open check/);
    if(await open.isVisible())await open.click();
    const rows=loc("#lg-preflight-panel [data-check-rows]");
    await rows.waitFor();
    for(const fold of await rows.locator('[data-level=warning] > details:not([open]) > summary').all())await fold.click();
    const all:Line[]=[];
    for(const said of await rows.locator("li[data-level]:visible > [data-check-said]:visible").all()){
      const row=said.locator("..");
      let text=clean(await said.innerText());
      if(task==="T37.2" && /lander/i.test(text)){
        const info=row.locator("[data-lander-info]:visible").first();
        if(await info.isVisible()){
          await info.click();
          const target=await info.getAttribute("aria-controls");
          const detail=target ? loc('[id="'+target+'"]') :
            loc('dialog[open], [role=dialog], [role=tooltip], [popover]:popover-open, [data-lander-detail]');
          const inline=row.locator(".lg-problem-msg:visible, [role=note]:visible").first();
          text+=" "+clean(await detail.or(inline).first().innerText());
          await p.keyboard.press("Escape");
        }else result.panel.landerInfo="No visible lander info button";
      }
      all.push({kind:await row.getAttribute("data-level")??"",text});
    }
    check(!await rows.locator("[data-check-unavailable]:visible").count()&&!all.some(f=>/check didn't run/i.test(f.text)),"check incomplete");
    lines=all.filter(f=>focus.test(f.text));
    result.panel.launch={state:await loc("#lg-preflight-panel").getAttribute("data-preflight-state"),total:all.length,findings:lines};
    return lines;
  }
  function finding(pattern:RegExp,needed:boolean,details:RegExp[]=[],kind="warning"){
    const mine=lines.filter(f=>pattern.test(f.text));
    check(mine.length===(needed?1:0),pattern.source+" expected "+Number(needed)+" got "+mine.length);
    if(needed && mine.length){
      if(kind)check(mine[0]!.kind===kind,"expected "+kind);
      for(const re of details)check(re.test(mine[0]!.text),"missing "+re.source);
    }
  }
  async function visitor(site:string,run:(v:Tab)=>Promise<Obj>){
    const v=await s.open(width,height(width));
    try{
      v.setDefaultTimeout(15_000);
      const url=site.startsWith("https://")?site:"https://"+site+".test/lg";
      const response=await v.goto(url,{timeout:15_000});
      if(!response?.ok())throw Error("visitor "+response?.status()+" "+url);
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
      await wait(380);
      try{return await run(v);}
      catch(e){
        errors.push("visitor "+subtitle(clean(e)));
        return await drawing(v,"visitor");
      }
    }finally{await v.context().close();}
  }
  async function play(qid?:string){
    await layers();
    await loc("[data-outline-current-section]").click();
    await tab("Timing");
    await loc("[data-timing-open]").click();
    await loc("[data-timing-play]").click();
    const status=loc("[data-play-status]");
    for(const end=Date.now()+15_000;Date.now()<end;){
      if(await status.isVisible()){
        if(await status.getAttribute("role")==="alert")throw Error(await status.innerText());
        if(/Playing/.test(await status.innerText()))break;
      }
      await wait(120);
    }
    return {mode:"draft Play",...await drawing(p,"play",qid)};
  }
  // Launch abbreviates some messages. Record the screen's visible wording separately,
  // without adding a second occurrence to the Launch count.
  async function screenChecks(focus:RegExp){
    const chip=loc("[data-studio-validation-chip]");
    if(!await chip.isVisible())return;
    await chip.click();
    try{
      const drawer=loc("[data-studio-check-panel]");
      await drawer.waitFor();
      const folds=drawer.locator("[data-check-fold] > details:not([open]) > summary:visible");
      for(let i=0;i<8 && await folds.count();i++)await folds.first().click();
      const texts=await drawer.locator("li[data-level] > [data-check-said]:visible").allInnerTexts();
      result.panel.screenChecks=texts.map(clean).filter(t=>focus.test(t)&&!lines.some(f=>t===f.text));
    }finally{await p.keyboard.press("Escape");}
  }
  async function inspect(q:Quote,id:string,focus:RegExp,verify:()=>void,store:()=>Obj,
    panel:()=>Promise<unknown>,visit:(()=>Promise<Obj>)|null,qid?:string){
    result.store=await attempt("store",async()=>store())??null;
    await attempt("launch",async()=>{await launch(q,focus);verify();});
    if(await attempt("editor reload",async()=>{await screen(q,id);return true;})){
      result.panel.screen=await attempt("panel",panel);
      result.canvas=await attempt("canvas",()=>drawing(p,"canvas",qid))??null;
      if(lines.some(f=>/Opening lander never shows|no payment keys/i.test(f.text)))
        await attempt("screen checks",()=>screenChecks(focus));
      if(!visit)result.visitor=await attempt("Play",()=>play(qid))??null;
    }
    if(visit)result.visitor=await attempt("visitor",visit)??null;
  }
  return {s,p,width,op,loc,one,many,num,flow,step,check,attempt,go,settle,board,screen,tab,part,layers,add,
    save,pressSave,saveScreen,alerts,launch,finding,visitor,play,inspect,failed:()=>failures};
}
type Hand=ReturnType<typeof hand>;

const plain=(s:Stage,name:string)=>s.section(name,[words("This is "+name),next]);
async function start(s:Stage,name:string,shared:string,own:string[],draft=false){
  const made=await s.send("POST","/quotes",{quote_name:name+" quote",funnel_name:name,activity:"quote_funnel",
    verticals:["finance"],status:draft?"draft":"active"});
  const id=made.public_id??made.quote.public_id, f=made.funnels[0];
  const there=await s.send("GET","/quotes/"+id+"/shared-page");
  await s.send(there.shared_page?"PUT":"POST","/quotes/"+id+"/shared-page",{sections:[{section_id:s.rowId("leadgen_sections",shared)}]});
  await fillFunnel(s,f,own);
  return {id,funnel:f.public_id,variant:f.variants[0].public_id} as Quote;
}
async function fillFunnel(s:Stage,f:Obj,own:string[]){
  await s.send("PUT","/variants/"+f.variants[0].public_id,{pages:own.map(section_id=>({
    name:s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(section_id).section_name,
    slots:[{kind:"fixed",section_id}]
  }))});
  await s.send("PUT","/funnels/"+f.public_id+"/frame",{frame_config_json:{version:1,template:"centered",
    progress:{style:"bar"},section_slot:{continue_placement:"below_unit"},back:{style:"text",position:"in_card",label:"Back",history_fallback:false}}});
  if(!(await s.send("GET","/funnels/"+f.public_id+"/engine")).dyn_engine){
    const path="/dyn/looks-move/"+f.public_id;
    await s.send("POST",path,{token:(await s.send("GET",path+"/compare")).token});
  }
}
async function tap(v:Page,name:string){
  await v.locator("button:visible,a:visible,[role=button]:visible").filter({hasText:new RegExp("^\\s*"+name+"\\s*$")}).last().click();
  await wait(500);
}

async function jumps(h:Hand){
  const {s,p,step,check,attempt,board,screen,part,tab,loc,save,saveScreen,op}=h;
  const first=await plain(s,"Welcome"), middle=await plain(s,"Middle"), last=await plain(s,"Last");
  const goal=await s.section("Goal",[
    {type:"ButtonAnswerGroup",question_id:"q_goal",question_key:"goal",internal_field:"goal",answer_type:"enum",
      required:true,props:{label:"Goal",auto_advance:false},choices:["Gain","Lose"].map(label=>({label,value:label.toLowerCase(),analytics_id:label.toLowerCase()}))},
    next,{type:"ContinueButton",question_id:"b_jump",props:{label:"Jump"}}]);
  const q=await start(s,"Main",first,[goal,middle,last]);
  const gain=await s.send("POST","/quotes/"+q.id+"/funnels",{funnel_name:"Gain"});
  await fillFunnel(s,gain,[await plain(s,"Gain page")]);
  s.link("one",q.id,null);

  const action=p.locator('[data-insp-entry="part-button"]:visible [data-l4=action]').first();
  const dest=p.locator('[data-insp-entry="part-button"]:visible [data-l4=screen]').first();
  const route=p.locator("[data-qr-card]:visible").filter({hasText:"Gain"}).first();
  async function routing(on:boolean){
    await board(q);
    if(!on || await route.isVisible()){
      await route.locator("[data-qr-open]").click();
      const toggle=loc("[data-qr-toggle]");
      if(await toggle.isChecked()!==on)await save(()=>toggle.click(),/routing-rules/);
    }else{
      await loc("[data-qr-new]").click();
      await loc("[data-qr-modal-name]").fill("Gain");
      await op.button("+ Condition").click();
      await loc("#lg-qr-modal .lg-rb-field").selectOption("goal");
      await loc("#lg-qr-modal .lg-rb-op").selectOption("eq");
      const value=loc("#lg-qr-modal .lg-rb-value");
      if(await value.evaluate((e:any)=>e.tagName)==="SELECT")await value.selectOption({label:"Gain"});
      else await value.fill("gain");
      await loc("[data-qr-action=target_funnel] [data-qr-action-toggle]").click();
      await loc("[data-qr-target-funnel]").selectOption({label:"Gain"});
      await save(()=>loc("[data-qr-save]").click(),/routing-rules/);
    }
  }
  const lastPanel=async()=>{await loc("[data-outline-current-section]").click();await tab("Show when");};
  async function read(which:number,out:Obj){
    await attempt("routing panel",async()=>{
      await board(q);
      out.panel.routing=clean(await route.innerText());
      check(out.panel.routing.includes(which===2?"Off":"On"),"wrong routing switch");
    });
    const jump=/Goal.*(routing|other funnel)/i, skip=/Goal.*Last.*(skip|hid)/i;
    await h.inspect(q,which===2?last:goal,/Goal|routing|skip it/i,()=>{
      h.finding(jump,which===1,[/other funnel/i,/straight|jump/i,/Continue/]);
      h.finding(skip,which===2);
    },()=>{
      const button=s.stored(goal).find(c=>c.question_id==="b_jump");
      const routing=h.one("SELECT rule_name,status,conditions_json,target_funnel_id FROM leadgen_quote_routing_rules WHERE quote_id=?",h.num(q));
      const when=h.flow(q).screens?.find((x:Obj)=>x.section===last)?.show_when;
      check(JSON.stringify(button).includes(last),"Jump destination absent");
      check(routing?.target_funnel_id===s.rowId("leadgen_funnels",gain.public_id),"wrong routing target");
      check(routing?.status===(which===2?"disabled":"active")&&routing.conditions_json.includes("gain"),"stored routing condition or status");
      if(which>1)check(JSON.stringify(when??{}).includes("lose"),"Last has no Lose rule");
      if(which===3)check(JSON.stringify(button).includes("lose"),"Jump has no Lose rule");
      return {button,routing,when};
    },async()=>{
      if(which===2){
        await lastPanel();
        return Promise.all(["field","op","value"].map(k=>picked(loc("[name=rule_"+k+"]"))));
      }
      await part("b_jump");
      if(which===3){
        await tab("Show when");
        return [await picked(loc("[data-inspector-cond=when]")),await picked(loc("[data-inspector-cond=value-enum]"))];
      }
      if(!await action.isVisible() && await loc("[data-insp-tab-btn=Action]").isVisible())await tab("Action");
      return [await picked(action),await picked(dest)];
    },()=>h.visitor("one",async v=>{
      await tap(v,"Continue");
      const answer=async(word:string)=>{await visible(v.getByText(word,{exact:true})).click();await wait(330);};
      await answer("Gain");
      if(which===3){
        const hidden=!await visible(v.getByText("Jump",{exact:true})).isVisible();
        await answer("Lose");
        const shown=await visible(v.getByText("Jump",{exact:true})).isVisible();
        check(hidden&&shown,"Jump visibility for Gain and Lose");
        return {hiddenOnGain:hidden,shownOnLose:shown,...await drawing(v,"visitor")};
      }
      const paths:string[]=[];
      v.on("request",r=>{if(r.method()!=="GET" || /rout|checkpoint/i.test(r.url()))paths.push(new URL(r.url()).pathname);});
      const presses=[];
      for(let i=0;i<which;i++){
        await tap(v,"Jump");
        const seen=await drawing(v,"visitor");
        presses.push(seen.text);
        check(which===1?/This is Last/.test(seen.text)&&!/Gain page/.test(seen.text):
          /Jump/.test(seen.text)&&/That screen is unavailable\./.test(seen.text)&&!/This is Last/.test(seen.text),"Jump press "+(i+1));
      }
      check(paths.every(path=>/\/track$/.test(path)),"unexpected request on Jump");
      return {presses,paths};
    }));
  }
  await step("Goal","Jump to Last, Save, new Gain rule On, Save rule, visitor Gain then Jump",async out=>{
    await attempt("Jump",async()=>{
      await screen(q,goal);await part("b_jump");
      if(!await action.isVisible() && await loc("[data-insp-tab-btn=Action]").isVisible())await tab("Action");
      await choose(action,"Go to a chosen screen");await choose(dest,"Last");await saveScreen();
    });
    await attempt("Gain",()=>routing(true));
    await read(1,out);
  });
  await step("Last","Gain rule Off, Show when Goal is Lose, Save, visitor Gain then Jump twice",async out=>{
    await attempt("Off",()=>routing(false));
    await attempt("Last",async()=>{
      await screen(q,last);await lastPanel();
      await loc("[data-l12-show-add]").click();
      for(const [k,v] of [["field","Goal"],["op","is"],["value","Lose"]] as const)await choose(loc("[name=rule_"+k+"]"),v);
      await saveScreen(/l12\/flow/);
    });
    await read(2,out);
  });
  await step("Goal","Gain rule On, Jump Show when Goal is Lose, Save, visitor Gain then Lose",async out=>{
    await attempt("On",()=>routing(true));
    await attempt("Jump condition",async()=>{
      await screen(q,goal);await part("b_jump");await tab("Show when");
      await loc("[data-rules-add-condition]").click();
      await choose(loc("[data-inspector-cond=when]"),"Goal");
      await choose(loc("[data-inspector-cond=value-enum]"),"Lose");
      await saveScreen();
    });
    await read(3,out);
  });
}

async function switches(h:Hand){
  const {s,p,step,check,attempt,loc,board,tab,save,settle}=h;
  const first=await plain(s,"First"), plans=await plain(s,"Plans");
  const q=await start(s,"Fresh start",first,[plans]);
  const split=(await s.send("POST","/auctions",{auction_name:"Leads split",quote_id:h.num(q),status:"active"})).public_id;
  s.link("one",q.id,null);
  const popup=loc("#lg-lander-popup"), enabled=loc("#lg-lander-enabled"), headline=loc("#lg-lander-headline");
  async function lander(edit?:number){
    await board(q);await tab("Settings");
    const fold=loc("[data-fs-fold=lander]");
    if(await fold.getAttribute("open")===null)await fold.locator("summary").click();
    if(edit!==undefined){
      if(edit===1){await headline.fill("Welcome");await popup.setChecked(false);}
      await enabled.setChecked(edit!==0);
      if(edit===2)await popup.setChecked(true);
      await save(()=>loc("[data-funnel-settings-save]").click(),/\/(variants|funnels)\//);
    }else return {show:await enabled.isChecked(),popup:await popup.isChecked(),headline:await headline.inputValue()};
  }
  const modal="#lg-frr-modal ";
  async function rules(edit?:"on"|"off"){
    await h.go("/auction/"+split+"/edit");
    await loc('[data-insp-screen="scr-funnel-offer-rules"]').click();
    await loc("#lg-frr-quote").selectOption(q.id);await settle();
    await loc("#lg-frr-funnel").selectOption({label:"Fresh start"});await settle();
    await loc("#lg-frr-variant").selectOption({label:"A"});await settle();
    const member=p.locator("[data-rule-public-id]:visible").filter({hasText:"Members"}).first();
    if(!edit)return clean(await member.innerText());
    if(edit==="on"){
      await loc("[data-lg-frr-new]").click();
      await loc("#lg-frr-name").fill("Members");
      await loc("#lg-frr-type").selectOption({label:"Eligibility"});
      await loc("#lg-frr-priority").fill("1");
      await h.op.button("Match all").click();
      await p.locator("#lg-frr-cond-mount").getByRole("button",{name:/^\+ (Add )?condition$/i}).click();
      await loc(modal+".lg-rb-field").selectOption({label:"Email is already a customer"});
      await loc(modal+".lg-rb-op").selectOption("eq");
      const type=loc(modal+".lg-rb-vtype");
      if(await type.isVisible())await type.selectOption({label:"Yes/no"});
      await loc(modal+".lg-rb-value").selectOption({label:"Yes"});
    }else{
      await member.locator("[data-frr-edit]").click();
      await unfold(p.locator("[data-lg-frr-more] button").filter({hasText:"Disabled"}).first());
      await h.op.button("Disabled").click();
    }
    await save(()=>loc("[data-lg-frr-save]").click(),/rules/);
  }
  const progress=visible(p.getByRole("switch",{name:/^Remember progress/}));
  const days=loc('[data-insp-control="fn-visits/progress/keep-progress-for"] input');
  async function visits(section:string){
    await board(q);await openPlace(p,"dyn-flow");
    await loc('[data-insp-screen="fn-visits"]').click();
    await tab(section);await wait(250);
  }
  const links="Links to a screen";
  const saveVisits=()=>save(()=>loc("[data-l12-save]").click(),/l12\/flow/);
  const focus=/lander|Members|Remember progress/i;
  async function read(row:number,out:Obj){
    let url="";
    if(row<=2 || row===4)out.panel.lander=await attempt("lander panel",async()=>{
      const shown=await lander();
      check(shown?.show===(row!==4)&&shown.headline==="Welcome"&&(row===4||shown.popup===(row===2)),"lander panel after reload");
      return shown;
    });
    if(row===3 || row===4)out.panel.members=await attempt("Members panel",async()=>{
      const shown=await rules();
      check(shown?.includes("Eligibility")&&shown.includes(row===3?"Active":"Disabled"),"Members after reload");
      return shown;
    });
    if(row>=4)await attempt("visits panel",async()=>{
      await visits("Progress");
      const on=await progress.isChecked();
      out.panel.progress={on,days:on?await days.inputValue():null};
      check(on===(row===5) && (!on || out.panel.progress.days==="30"),"Remember progress panel");
      await tab(links);
      url=await loc("[data-l12-link] [data-l12-site-links] input").inputValue();
      out.panel.link={url,screen:await picked(loc("[data-l12-link] select[name=section]")),
        audience:await loc('[aria-label=Audience] [aria-pressed=true]').innerText()};
      check(out.panel.link.screen==="Plans" && /Returning visitors/.test(out.panel.link.audience),"link panel");
    });
    await h.inspect(q,row>=4?plans:first,focus,()=>{
      h.finding(/lander/i,row===1,[/Fresh start/,/v(ersion|ariant) A/i,/Show lander as a pop-up on dynamic pages/i]);
      h.finding(/Members/,row===3,[/Eligibility/i,/Email is already a customer/,/never match/i]);
      h.finding(/Remember progress/i,row===4,[/Plans/,/anyone/i]);
    },()=>{
      const lander=h.one("SELECT lander_enabled,lander_headline,lander_cta_json FROM leadgen_funnel_variants WHERE public_id=?",q.variant);
      const member=h.one("SELECT rule_name,rule_type,status,priority,match_mode,conditions_json FROM leadgen_funnel_rules WHERE variant_id=? AND rule_name='Members'",s.rowId("leadgen_funnel_variants",q.variant));
      const flow=h.flow(q);
      check(Boolean(lander.lander_enabled)===(row<4)&&lander.lander_headline==="Welcome","stored lander");
      if(row<4)check((JSON.parse(lander.lander_cta_json||"{}")?.dynamic_popup===true)===(row>1),"stored popup");
      if(row>=3)check(member?.status===(row===3?"active":"disabled"),"Members status");
      if(row>=4){
        check(flow.links?.some((l:Obj)=>l.section===plans&&l.who==="returning"),"missing returning link");
        check(row===5?flow.remember?.days===30:!flow.remember,"stored progress");
      }
      return {lander,member,links:flow.links,remember:flow.remember};
    },async()=>clean(await loc("[data-outline-current-section]").innerText()),async()=>{
      if(row>=4 && !url.startsWith("https://one.test/lg?lg_screen="))throw Error("no saved Plans address");
      return h.visitor(url||"one",async v=>{
        const drawn=await drawing(v,"visitor");
        const welcome=visible(v.getByText("Welcome",{exact:true}));
        const onTop=await welcome.isVisible() && await welcome.evaluate((e:any)=>{
          const b=e.getBoundingClientRect(),top=e.ownerDocument.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          return !!top && (e.contains(top)||top.contains(e));
        });
        check(onTop===(row===2||row===3),"Welcome overlay");
        check(/This is First/.test(drawn.text)&&/Continue/.test(drawn.text)&&!/This is Plans/.test(drawn.text),"expected First and Continue");
        return {...drawn,welcomeOnTop:onTop};
      });
    });
  }
  for(const row of [1,2]){
    await step("First",row===1?"Opening lander, Headline Welcome, Show it, Save, Launch checks, lander info":"As a pop-up, Save, open as new visitor",async out=>{
      await attempt("settings",()=>lander(row));await read(row,out);
    });
  }
  await step("First","Members, Eligibility, Match all, Email is already a customer is Yes, Save rule",async out=>{
    await attempt("Members",()=>rules("on"));await read(3,out);
  });
  await step("Plans","Members Disabled, Save rule, lander Off, Save, Add a link for Returning visitors, Save settings, open link",async out=>{
    await attempt("disable",()=>rules("off"));
    await attempt("after disable",async()=>{out.panel.afterDisable=await h.launch(q,focus);h.finding(/Members/,false);});
    await attempt("lander off",()=>lander(0));
    await attempt("link",async()=>{
      await visits(links);
      await loc("[data-l12-add]").click();
      await loc("[data-l12-link] select[name=section]").selectOption({label:"Plans"});
      await p.getByRole("group",{name:"Audience"}).getByRole("button",{name:"Returning visitors"}).click();
      await saveVisits();
    });
    await read(4,out);
  });
  await step("Plans","Remember progress, Keep progress for 30 days, Save settings",async out=>{
    await attempt("remember",async()=>{
      await visits("Progress");
      if(!await progress.isChecked())await progress.click();
      await days.fill("30");await days.press("Tab");await saveVisits();
    });
    await read(5,out);
  });
}

async function checkout(h:Hand){
  const {s,p,step,attempt,check,loc,screen,part,tab,save,saveScreen}=h;
  const card:string[]=[];
  vi.mocked(globalThis.fetch).mockImplementation(async(input:any,init?:any)=>{
    const url=new URL(String(input?.url??input)), method=init?.method??input?.method??"GET";
    card.push(method+" "+url.origin+url.pathname);
    if(method!=="GET")return Response.json({error:{message:"No charges in this stand-in"}},{status:400});
    if(url.pathname.endsWith("/v1/prices/price_four_weeks"))return Response.json({
      id:"price_four_weeks",object:"price",active:true,livemode:false,currency:"usd",type:"recurring",
      unit_amount:900,unit_amount_decimal:"900",recurring:{interval:"week",interval_count:4},product:"prod_four_weeks",metadata:{}});
    return Response.json({object:"list",has_more:false,data:[]});
  });
  async function make(name:string){
    const email=await s.section("Email",[{type:"EmailInputQuestion",question_id:"q_email",question_key:"email",
      internal_field:"email",answer_type:"string",required:true,props:{label:"Email"}},next]);
    const plans=await plain(s,"Plans"),thanks=await plain(s,"Thanks");
    return {q:await start(s,name,email,[plans,thanks],true),plans,thanks};
  }
  const current=await make("Checkout"), older=await make("Older copy");
  // Only this separate starting record predates source validation. Neither draft has a live site.
  s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({
    components:[...s.stored(older.plans),{type:"Checkout",question_id:"old_checkout",props:{
      mode:"buy",show:{plans:true,summary:false,payment:true,guarantee:false},after_payment:{after_payment_go:older.thanks}
    }}]}),older.plans);
  const club=(await s.send("POST","/dyn/l8/offers",{name:"Club",provider:"stripe",mode:"test",status:"active",settings:DEFAULT_OFFER_SETTINGS,
    products:[{name:"Four weeks",kind:"subscription",addon:false,regular_cents:900,interval:{unit:"week",count:4},
      app_plan_id:"four_weeks",provider_ref:"price_four_weeks",labels:[]}],price_lists:[],codes:{from_link:false,items:[]}})).id;
  const split=(await s.send("POST","/auctions",{auction_name:"Plans split",quote_id:h.num(current.q),status:"active"})).public_id;
  await s.send("PUT","/dyn/l8/auctions/"+split+"/members",{members:[{offer:club,share:100}]});

  const stored=(id=current.plans)=>s.stored(id).find(c=>c.type==="Checkout");
  const source=p.locator("#l9-source:visible");
  const after=p.getByLabel("After payment",{exact:true}).filter({visible:true}).first();
  async function afterPayment(){
    if(!await after.isVisible())await h.op.more("After");
    await after.waitFor();
  }
  async function fields(hasAfter:boolean){
    await tab("Content");
    await source.waitFor();
    const offer=await picked(source), show:Obj={};
    // The inspector can render switches instead of the backing l9 checkboxes.
    const switches=p.locator('[data-insp-entry="part-checkout"]:visible [data-checkout-show]');
    for(const [k,label] of Object.entries({plans:"Plans",summary:"Order summary",payment:"Payment",guarantee:"Guarantee"})){
      const input=visible(p.locator("#l9-show-"+k+":visible").or(switches.getByRole("switch",{name:label,exact:true})));
      await input.waitFor();
      show[k]=await input.isChecked();
    }
    if(hasAfter)await afterPayment();
    return {offer,show,after:hasAfter?await picked(after):undefined};
  }
  const offerPage=async()=>{
    await h.go("/dyn/l8/offers/"+club);await tab("Keys and test");
    await loc('[data-p17-option="Test"]').click();await wait(300);
  };
  const splitPage=()=>h.go("/dyn/l8/auctions/"+split);
  const missing=/Club.*\bkeys?\b|\bkeys?\b.*Club/i;
  const none=/no active offer.*Plans split/i;
  const focus=/Club|Plans split|Offer from|payment keys/i;
  async function read(row:number,out:Obj){
    const {q,plans,thanks}=row===7?older:current;
    const id=stored(plans)?.question_id;
    await h.inspect(q,plans,focus,()=>{
      h.finding(missing,row===3||row===4,row===4?[/split|sent/i,/cannot pay/i]:[],row===3?"block":"");
      if(row===3)check(out.panel.launch.state==="blocked","publishing not blocked");
      h.finding(none,row===6,[/cannot buy/i]);
      h.finding(/Offer from/i,row===7,[/pick/i]);
    },()=>{
      const props=stored(plans)?.props;
      const keys=h.many("SELECT key_name FROM leadgen_dyn_vault WHERE owner_kind='product_offer' AND owner_id=? ORDER BY key_name",club).map(r=>r.key_name);
      const members=h.many("SELECT o.public_id AS offer,m.share FROM leadgen_dyn_auction_members m JOIN leadgen_dyn_product_offers o ON o.id=m.product_offer_id WHERE m.auction_id=?",s.rowId("leadgen_auctions",split));
      if(row===2)check(!props,"invalid Checkout persisted");
      else if(row===7)check(!!props && !props.source,"older copy");
      else{
        check(row===3?props?.source?.offer===club:props?.source?.auction===split,"wrong source");
        check(props?.after_payment?.after_payment_go===thanks,"missing Thanks");
        check(row<5?!keys.length:keys.length===2,"stored Test keys");
        check(row===6?!members.length:members.length===1&&members[0]!.share===100,"split members");
      }
      check(card.every(r=>r.startsWith("GET ")),"unexpected payment request");
      return {source:props?.source??null,show:props?.show,after:props?.after_payment,checkout:!!props,keys,members,requests:card};
    },async()=>{
      if(!id){
        const shown=await p.locator("[data-outline-row]:visible").filter({hasText:"Checkout"}).count();
        check(!shown&&row===2,"Checkout missing or not discarded");return {checkouts:shown};
      }
      await part(id);
      const panel=await fields(row>=3&&row!==7);
      if(row>=3&&row!==7)check(panel.after==="Thanks" && panel.offer.includes(row===3?"Club":"Plans split"),"Checkout panel");
      return panel;
    },null,id);
  }

  await step("Plans","Add Checkout, Layers, Checkout, read Show, Save without Offer from",async out=>{
    const before=JSON.stringify(s.stored(current.plans));
    await attempt("add",async()=>{
      await screen(current.q,current.plans);await h.add("checkout");
      await source.waitFor({state:"attached"});
    });
    await attempt("defaults",async()=>{
      const initial=out.panel.before=await fields(false), a=initial.show;
      check(initial.offer==="Choose an offer or auction" && a.plans&&!a.summary&&a.payment&&!a.guarantee,"unsafe defaults");
    });
    await attempt("refusal",async()=>{
      const at=p.sent.length;
      await h.pressSave();await h.settle();
      await loc("[data-studio-validation-chip]").click();
      await p.getByRole("button",{name:"Check again"}).waitFor();
      out.panel.refusal=clean(await p.locator("body").innerText().then(text=>
        text.split("\n").filter(line=>/choose .*auction or product offer/i.test(line)).join(" ")||text));
      out.save=out.panel.refusal?"refused locally":"no response";
      check(/choose .*auction or product offer/i.test(out.panel.refusal),"missing refusal");
      check(!p.sent.slice(at).some(r=>r.path.endsWith("/sections/"+current.plans)&&r.status<400),"Save accepted");
      check(before===JSON.stringify(s.stored(current.plans)),"Plans changed");
    });
    await read(2,out);
  });
  for(const row of [3,4]){
    const name=row===3?"Offer · Club":"Auction · Plans split";
    await step("Plans","Layers, Checkout, Offer from "+name+", After payment Thanks, Save",async out=>{
      await attempt("source",async()=>{
        await screen(current.q,current.plans);
        const existing=stored();
        if(existing){await part(existing.question_id);await tab("Content");}else await h.add("checkout");
        await choose(source,name);
        await wait(330);await afterPayment();
        if(await picked(after)!=="Thanks")await choose(after,"Thanks");
        await saveScreen();
      });
      await read(row,out);
    });
  }
  await step("Club","Keys and test, Test, Stripe secret and publishable keys, Save key for each",async out=>{
    for(const [name,prefix] of [["secret","sk"],["publishable","pk"]] as const){
      await attempt(name,async()=>{
        await offerPage();
        const entry=loc('[data-l8-key="test_stripe_'+name+'_key"]');
        await entry.locator("input").fill([prefix,"test","StandIn000000000000000000"].join("_"));
        await save(()=>entry.locator("[data-l8-action=save-key]").click(),/\/vault\/.*_key$/);
        await offerPage();
        const status=await entry.locator("[data-l8-key-status]").innerText();
        out.panel[name]=status;check(/ends in 0000/i.test(status),"Test "+name+" not set");
      });
    }
    await read(5,out);
  });
  await step("Plans split","Remove Club, confirm Remove",async out=>{
    await attempt("remove",async()=>{
      await splitPage();
      await loc('[data-l8-member="'+club+'"] [data-l8-remove-member]').click();
      const yes=p.getByRole("button",{name:"Remove",exact:true}).filter({visible:true}).last();
      await save(()=>yes.click(),/members/);
      await splitPage();
      await p.locator("#l8-members-form").waitFor();
      await p.locator("#l8-members").waitFor({state:"attached"});
      out.panel.members=await p.locator("#l8-members [data-l8-member]:visible").allInnerTexts();
    });
    await read(6,out);
  });
  await step("Older Plans","Open the older Checkout without an offer, Launch checks",out=>read(7,out));
}

type LayoutRun = "spacing" | "walk" | "body" | "order";
async function layout(h:Hand,run:LayoutRun="spacing"){
  const {s,p,step,check,attempt,screen,part,loc,board,tab,save,saveScreen}=h;
  const age=await s.section("Age",run==="order"?[{type:"TextBlock",question_id:"age_title",props:{role:"heading",text:"How old are you?"}},next]:[next]),plans=await plain(s,"Plans"),end=await plain(s,"End");
  const q=await start(s,"Main",await plain(s,"Welcome"),[age,plans,end]);
  const body=await s.section("Age as body",[next]);
  const intro=await s.section("Start",[{type:"QuestionHeadline",question_id:"title",props:{text:"Start here"}},next]);
  const other=await start(s,"Other",await plain(s,"Hello"),[intro]);
  s.link("one",q.id,null);s.link("two",other.id,null);
  const question="How old are you?",space="space-above-and-below-overrides-the-section-gap";
  const textPart=(id:string)=>s.stored(id).find(c=>c.type==="TextBlock");
  const field=loc('[data-insp-control="part-text/content/text"] :is(textarea,input)');
  const layerIds=()=>p.locator("[data-outline-qid]:visible").evaluateAll(nodes=>nodes.map(e=>e.getAttribute("data-outline-qid")!));

  // Style presets may be a list or a row of buttons depending on the available width.
  async function option(slug:string,value?:string){
    const entry=p.locator('.studio-cell-inspector [data-insp-entry^="part-"]:visible').first();
    await entry.waitFor();
    if(slug===space){
      const id="part-text/style/more-placement/"+space;
      await unfold(p.locator('[data-insp-entry="part-text"]:visible [data-insp-control="'+id+'"]'));
      const vertical=p.locator('[data-insp-control="'+id+'"] select:visible, [data-look-preset="'+id+'"] select:visible');
      if(value)await vertical.selectOption({label:value});
      return picked(vertical);
    }
    const preset=entry.locator('[data-look-preset$="/'+slug+'"]').first();
    const row=await preset.count()?preset:entry.locator('[data-insp-control$="/'+slug+'"]').first();
    await unfold(row);
    const list=visible(row.locator("select"));
    if(value){
      if(await list.isVisible())await list.selectOption({label:value});
      else{
        const chip=visible(row.locator('[data-insp-option="'+value+'"]').or(row.getByRole("button",{name:value,exact:true})));
        await chip.click();
      }
      await wait(250);
    }
    if(await list.isVisible())return picked(list);
    return clean((await row.locator('button:is([aria-pressed=true],[aria-checked=true],[aria-selected=true]):visible:not([data-look-desktop])').allInnerTexts()).join(" "));
  }
  async function position(before:string[],index:number){
    await h.layers();
    const now=await layerIds(),id=now.find(x=>!before.includes(x));
    if(!id)throw Error("new layer missing "+now.join(","));
    const row=loc('[data-outline-qid="'+id+'"] [data-outline-row]');
    for(let n=0;n<now.length;n++){
      const at=(await layerIds()).indexOf(id);
      if(at===index)return;
      await row.press(at>index?"Alt+ArrowUp":"Alt+ArrowDown");
      await wait(230);
    }
    throw Error("layer order "+(await layerIds()).join(","));
  }
  async function write(owner:Quote,id:string,kind:string){
    await screen(owner,id);
    await h.layers();
    const before=await layerIds();
    await h.add("text");
    await option("content/role",kind);
    await field.fill(question);await field.press("Tab");await wait(220);
    await position(before,0);
    if(kind==="Heading"){await tab("Style");await option(space,"Large");}
    await saveScreen();
  }
  async function spacer(above:boolean){
    await screen(q,age);
    await h.layers();
    const before=await layerIds(),at=before.indexOf(textPart(age)?.question_id);
    if(at<0)throw Error("Age text missing");
    await h.add("spacer");
    await option("content/kind","Empty space");
    await tab("Style");await option("style/height","Medium");
    await position(before,at+(above?0:1));
    await saveScreen();
  }
  async function questionPanel(id:string,style=true){
    await part(textPart(id)!.question_id);
    await tab("Content");
    const text=await field.inputValue(),kind=await option("content/role");
    if(!style)return {text,kind};
    await tab("Style");
    return {text,kind,vertical:await option(space)};
  }
  const spaceLine=/Age.*Spacer|Age.*space.*add/i,orderLine=/Plans.*before.*Age|Age.*before.*Plans/i;
  const onAge=()=>h.visitor("one",async v=>{
    await tap(v,"Continue");
    const drawn=await drawing(v,"visitor",textPart(age)?.question_id);
    check(drawn.text.includes(question),"Age not drawn");return drawn;
  });
  async function spacing(row:number){
    await h.inspect(q,age,/Age|space.*add/i,()=>h.finding(spaceLine,row<3,[/both spaces add up/i]),()=>{
      const parts=s.stored(age),at=parts.findIndex(c=>c.type==="TextBlock"),t=parts[at];
      check(t?.props.role==="heading"&&t.props.text===question,"Heading missing");
      check(parts[at-1]?.type==="Spacer" && (row===1 || parts[at+1]?.type==="Spacer"),"wrong spacer position");
      return {order:parts.map(c=>c.type),spacers:parts.filter(c=>c.type==="Spacer").map(c=>c.props??{}),
        role:t?.props.role,spacing:t?.props.dyn?.spacing,look:t?.look};
    },async()=>{
      const panel=await questionPanel(age);
      check(panel.text===question&&panel.kind.includes("Heading"),"heading panel after reload");
      check(panel.vertical===(row===3?"Section gap":"Large"),"Vertical space after reload");
      return panel;
    },onAge,textPart(age)?.question_id);
  }
  if(run==="spacing"){
    await step("Age","Add Text Heading, Vertical space Large, Save, add Spacer, Layers, Medium above, Save",async out=>{
      await attempt("heading",()=>write(q,age,"Heading"));
      await attempt("before spacer",async()=>{
        await screen(q,age);out.panel.before=await questionPanel(age);
        await h.launch(q,spaceLine);h.finding(spaceLine,false);
      });
      await attempt("above",()=>spacer(true));await spacing(1);
    });
    await step("Age","Add Spacer, Layers, Medium below the heading, Save",async()=>{
      await attempt("below",()=>spacer(false));await spacing(2);
    });
    await step("Age","Text, Style, Vertical space Section gap, Save",async()=>{
      await attempt("gap",async()=>{
        await screen(q,age);await part(textPart(age)!.question_id);await tab("Style");
        await option(space,"Section gap");await saveScreen();
      });
      await spacing(3);
    });
    return;
  }
  if(run==="walk"){
    await step("Walk-fit","Launch checks, open WF 01 and WF 08 through 13, read each Heading, Play",async out=>{
      const wf=h.one("SELECT q.public_id id,f.public_id funnel,v.public_id variant FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE q.quote_name LIKE 'Walk-fit style%' ORDER BY v.id LIMIT 1") as Quote;
      await attempt("Walk-fit",async()=>{await h.launch(wf,/question headline/i);h.finding(/question headline/i,false);});
      out.store={};out.canvas={};out.visitor={mode:"draft Play"};out.panel.headings={};
      for(const n of ["01","08","09","10","11","12","13"]){
        await attempt("WF "+n,async()=>{
          const id=h.one("SELECT public_id FROM leadgen_sections WHERE section_name LIKE ?","WF "+n+" %").public_id;
          const heading=s.stored(id).find(c=>c.type==="TextBlock"&&c.props?.role==="heading")!;
          const expected=clean(heading.props.text);
          out.store[n]=expected;
          await screen(wf,id);
          await attempt(n+" panel",async()=>{
            await part(heading.question_id);await tab("Content");
            out.panel.headings[n]=await option("content/role");
            check(clean(await field.inputValue())===expected,n+" panel text");
          });
          for(const where of ["canvas","visitor"] as const)await attempt(n+" "+where,async()=>{
            const seen:Obj=where==="visitor"?await h.play(heading.question_id):await drawing(p,"canvas",heading.question_id);
            const text=seen.part || (seen.text.includes(expected)?expected:seen.text.slice(0,90));
            out[where][n]=text;
            check(text.includes(expected),n+" heading missing in "+where);
          });
        });
      }
    });
    return;
  }
  const col=(f:Quote)=>loc('[data-funnel-col][data-funnel-public-id="'+f.funnel+'"]');
  const pageSave=/\/variants\/lgn_\w+$/;
  const order=(version:string)=>h.many("SELECT s.section_name name FROM leadgen_funnel_variant_sections x JOIN leadgen_sections s ON s.id=x.section_id JOIN leadgen_funnel_pages pg ON pg.id=x.page_id WHERE x.variant_id=? ORDER BY pg.position,x.position",s.rowId("leadgen_funnel_variants",version)).map(r=>r.name);
  const boardOrder=(owner:Quote)=>col(owner).locator("[data-page-card] .lg-sc-name:visible").allInnerTexts();
  if(run==="body"){
    await step("Age as body","Add Text Body, Save, other funnel + Page, + Section, Age as body",async out=>{
      await attempt("Body",()=>write(other,body,"Body"));
      await attempt("place",async()=>{
        await board(other);
        await save(()=>col(other).locator("[data-add-page]").click(),pageSave);
        await board(other);
        await col(other).locator("[data-add-section]").last().click();
        await save(()=>p.getByRole("menuitem",{name:"Age as body",exact:true}).click(),pageSave);
        await board(other);out.panel.pages=await boardOrder(other);
      });
      await h.inspect(other,body,/question headline/i,()=>h.finding(/question headline/i,true,[/Age as body|\b2\b/]),()=>{
        const pages=order(other.variant),text=textPart(body)?.props;
        check(pages[1]==="Age as body"&&(text?.role??"body")==="body","Body page not placed");
        return {pages,text};
      },()=>questionPanel(body,false),()=>h.visitor("two",async v=>{
        await tap(v,"Continue");await tap(v,"Continue");
        const drawn=await drawing(v,"visitor",textPart(body)?.question_id);
        check(drawn.text.includes(question),"Body not drawn");return drawn;
      }),textPart(body)?.question_id);
    });
    return;
  }

  const versions=()=>h.many("SELECT public_id id,variant_label label,status,traffic_allocation_bp bp FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY variant_label",s.rowId("leadgen_funnels",q.funnel));
  const arm=(letter:string)=>versions().find(v=>v.label===letter)?.id;
  async function experiment(button:string,path:RegExp){
    await board(q);await openPlace(p,"ab");await wait(220);
    await afterSave(p,()=>save(()=>loc(button).click(),path));
    await wait(320);
  }
  async function moved(stage:string,out:Obj){
    const v=versions();
    out.panel.boards={};
    for(const version of v)await attempt("board "+version.label,async()=>{
      await board(q,version.id);
      out.panel.boards[version.label]={shown:await col(q).getAttribute("data-funnel-active-variant"),pages:await boardOrder(q)};
    });
    await h.inspect(q,plans,/before.*after|page order/i,()=>h.finding(orderLine,stage==="A",[/Plans.*before.*Age.*\bA\b.*after.*\bB\b/i,/move.*(other variant|B).*too/i]),()=>{
      check(v.length===2 && v.every(x=>x.status==="active"&&x.bp===5000),"need two active 50% versions");
      return v.map(x=>{
        const pages=order(x.id);
        const moved=stage==="A"&&x.label==="A";
        check(pages.join(",")===(moved?"Plans,Age,End":"Age,Plans,End"),"order in "+x.label);
        return {...x,pages};
      });
    },async()=>clean(await loc("[data-outline-current-section]").innerText()),()=>h.visitor("one",async v=>{
      const pages=[];
      for(let i=0;i<2;i++){await tap(v,"Continue");pages.push((await drawing(v,"visitor")).text);}
      check(pages.some(x=>x.includes("This is Plans"))&&pages.some(x=>x.includes(question)),"visitor order missing pages");
      if(stage!=="A")check(pages[0]!.includes(question),"wrong first page after Welcome");
      return {pages};
    }));
  }
  await step("Main","Launch A/B, Create A/B test, Start A/B test, Add variant 50%",async out=>{
    await attempt("create",()=>experiment("#lg-create-experiment",/experiments$/));
    await attempt("start",()=>experiment("[data-start-experiment]",/\/start$/));
    await attempt("add B",()=>experiment("#lg-add-variant",/\/fork$/));
    await moved("new",out);
  });
  for(const direction of ["up","down"] as const)await step("Plans in version A","Open A, Plans page options, Move "+direction,async out=>{
    const letter="A";
    await attempt("move "+letter,async()=>{
      const id=arm(letter);
      if(!id)throw Error("no version "+letter);
      await board(q,id);
      const column=col(q),shown=await column.getAttribute("data-funnel-active-variant");
      // A variant query can change the A/B tab while Screens still edits the primary version.
      if(shown!==id)throw Error("Screens edits "+(versions().find(v=>v.id===shown)?.label??shown)+" even on "+letter+"; did not move the wrong page");
      const page=column.locator("[data-page-card]").filter({has:p.locator(".lg-sc-name").filter({hasText:/^\s*Plans\s*$/})});
      await page.hover();
      await page.locator("[data-page-kebab]").click();
      await save(()=>loc('[data-menu-action="page-'+direction+'"]').click(),pageSave);
    });
    await moved(direction==="up"?"A":"restored",out);
  });
}

const routes:Record<Task,typeof jumps>={"T37.1":jumps,"T37.2":switches,"T37.3":checkout,"T37.4":layout};
async function walk(task:Task,width:Width,run?:LayoutRun){
  let s:Stage|undefined, failed=0;
  try{
    s=await openStage({seedOffers:task==="T37.4",usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    const p=await s.open(width,height(width));
    p.setDefaultTimeout(15_000);p.setDefaultNavigationTimeout(15_000);
    p.removeAllListeners("dialog");
    p.on("dialog",d=>{d.accept(d.type()==="prompt"?"50":undefined).catch(()=>{});});
    const h=hand(s,p,task,width);
    if(run)await layout(h,run);
    else await routes[task](h);
    failed=h.failed();
  }catch(e){
    report(task,"Funnel editor",width,"Open starting content",{save:null,panel:null,store:null,canvas:null,visitor:null,ERROR:clean(e).slice(0,450)});
    failed++;
  }finally{await s?.close();}
  if(failed)throw Error(task+" "+width+" had "+failed+" failed HAND steps");
}
for(const width of [390,1280] as const)for(const task of Object.keys(routes) as Task[]){
  if(task==="T37.4"){
    for(const run of ["spacing","walk","body","order"] as const)
      it("HAND T37 "+width+" "+task+" "+run,()=>walk(task,width,run),150_000);
  }else it("HAND T37 "+width+" "+task,()=>walk(task,width),150_000);
}
