import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { it } from "vitest";
import { editor, text, visitor, type Page } from "./helpers/t41-stage";
import { phone, world, type Obj } from "./helpers/dyn-t226-page";
import { byName, line, settle, stands } from "./helpers/dyn-t247-pieces";
import { Row, carrier, setup, special, windowPart, type View, type Box } from "./helpers/dyn-t309-table";

const slugs = ["", "pull-up-over-the-part-above", "fine-tune-position-up-to-48-px-each-way",
  "side-by-side-with-the-next-part", "space-above-and-below-overrides-the-section-gap"];
const names = ["", "Overlap above", "Adjust position", "Beside next part", "Vertical space"];
const fields = [/^$/, /^pull_up$/, /^nudge(_[xy])?$/, /^(row|mobile|side_by_side|beside_next)$/, /^(space_above_below|space|place\.above|place\.below)$/];
const codes: Record<string,string> = { None:"none", "Extra small":"xs", Small:"s", Medium:"md", Large:"lg", "Extra large":"xl" };
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|","/").replace(/\s+/g," ").trim();
const near = (a:number,b:number) => Math.abs(a-b)<1;
const bottom = (b:Box) => b.y+b.h;
const beside = (a:Box,b:Box) => b.x >= a.x+a.w-1 && Math.min(bottom(a),bottom(b))>Math.max(a.y,b.y);
const dir = process.env.DESIGN_PICS || "hand309";

function stored(data:Obj, task:number) {
  const out:Obj = {};
  function scan(node:Obj,path:string) {
    for(const [k,v] of Object.entries(node)) {
      if(fields[task]!.test(k)) out[path+k]=v;
      else if(v && typeof v==="object") scan(v as Obj,path+k+".");
    }
  }
  scan(data,"");
  return out;
}

async function walk(part:string, tasks:number[], width:number, variant:string) {
  let task=tasks[0]!, page:Page|undefined, shot=false;
  const screen=[part,variant].join("-");
  const failures:string[]=[];
  const log=(pressed:string, happened:unknown, errors:string[])=>{
    const line=["HAND","T309."+task,screen,width,pressed,
      "panel canvas store visitor "+JSON.stringify(happened)+(errors.length?" ERROR "+errors.join(", "):"")].map(clean).join("|");
    process.stdout.write(line+"\n");
    if(errors.length) failures.push(line);
  };
  const picture=async()=>{
    if(shot || !page) return;
    mkdirSync(dir,{recursive:true});
    await page.screenshot({path:join(dir,screen+"-"+width+".png"),timeout:3000});
    shot=true;
  };
  const popup=windowPart(part), account=part==="create-account", toast=part==="answer-toast";
  const last=variant==="last", legacy=variant==="saved", mobile=width===390;
  const absent=part==="choice" || part==="button";
  const both=special.includes(part);
  try {
    const w=await world([carrier(part)]);
    try {
      const p=await editor(w.s,width);
      page=p;
      await p.setViewportSize({width,height:mobile?844:900});
      const f=await setup(w,part);
      const r=new Row(w,part,{ task:"T309."+task, name:names[task]!, slug:slugs[task]!, parts:[part],
        run:async()=>{}, prepare(_,body){
          const cs=body.content_json.components, c=cs[1];
          if(toast) ((c.props??={}).dyn??={}).answer_toast={position:"inline"};
          for(const owner of [body.dyn?.create_account,body.dyn?.popup_part,body.dyn?.exit_offer]){
            if(owner) for(const k of ["side_by_side","nudge","pull_up","space","space_above_below"]) delete owner[k];
          }
          if(legacy) ((c.props??={}).dyn??={}).spacing={space_above_below:"l"};
          if(!popup && !last){
            const next=text("hand_next","Orchard notes");
            if(account) cs.push(next);
            else cs.splice(2,0,next);
          }
          if(task===3 && !both) delete c.layout;
        }},f,p);
      await r.start(false);
      p.setDefaultTimeout(2400);
      p.setDefaultNavigationTimeout(7000);
      const entry=p.locator('[data-insp-entry="part-'+part+'"]:visible').first();
      const select=()=>r.control.locator("select:visible").first();
      let actions:string[]=[];
      async function open(){
        await p.locator("[data-outline-current-section]").first().waitFor({state:"attached",timeout:5000});
        await settle(p);
        const device=p.locator('[data-canvas-switch="'+(mobile?"mobile":"desktop")+'"]:visible').first();
        if(await device.isVisible() && await device.getAttribute("aria-pressed")!=="true"){
          actions.push(mobile?"Phone":"Desktop");
          await device.click();
          await settle(p);
        }
        if(!await entry.isVisible()){
          const layers=p.locator('[data-rail-tab="layers"]:visible').first();
          const view=p.locator('[data-outline-view="part-'+part+'"]:visible').first();
          const row=p.locator('[data-outline-qid="'+f.q+'"] [data-outline-row]').first();
          if((mobile || !await row.isVisible()) && await layers.isVisible()){
            actions.push("Layers");
            await layers.click();
            await settle(p);
          }
          actions.push("choose "+part);
          await (await view.isVisible()?view:row).click();
          await settle(p);
          if(!await entry.isVisible() && await view.isVisible()){
            actions.push("open "+part);
            await view.click();
          }
        }
        const style=entry.locator('[data-insp-tab-btn="Style"]').first();
        if(await style.getAttribute("aria-selected")!=="true"){
          actions.push("Style");
          await style.click();
          await settle(p);
        }
        const target=entry.locator('[data-insp-control="'+r.controlId+'"]').first();
        for(let i=0;i<5 && !await r.control.count();i++){
          const fold=target.locator("xpath=ancestor::details[not(@open)]/summary").filter({visible:true}).first();
          const fallback=entry.locator("details:not([open]) > summary:visible").filter({hasText:task===4?/^\s*Spacing\b/:/^\s*More\b/}).last();
          const next=await fold.isVisible()?fold:fallback;
          if(!await next.isVisible()) break;
          actions.push(await next.innerText());
          await next.click();
          await settle(p);
        }
        if(task!==1 || !absent) await r.control.first().waitFor();
      }

      async function panel(){
        if(task===1 && absent) return {words:await entry.innerText(),picked:"", count:await entry.locator('[data-insp-control$="/'+slugs[1]+'"]').filter({visible:true}).count()};
        const words=clean(await r.control.innerText());
        const list=select();
        const picked=await list.isVisible()?await list.locator("option:checked").allTextContents():
          await r.control.locator("button[aria-pressed=true],button[aria-checked=true],button.active,button.btn-primary,button.is-active").filter({visible:true}).allInnerTexts();
        return {words,picked:clean(picked.join(", ")),count:await r.control.count(),
          disabled:last?await (await byName(r.control,"Yes")).isDisabled():undefined};
      }
      async function choose(label:string){
        const list=select();
        if(await list.isVisible()){
          const options=await list.locator("option").allTextContents();
          if(!options.some(x=>clean(x)===label)) throw Error("options "+options.join(", "));
          actions.push("type "+label);
          await list.pressSequentially(label,{delay:20});
          await p.keyboard.press("Tab");
          actions.push("Tab");
        } else {
          actions.push("press "+label);
          const button=await byName(r.control,label);
          if(await button.isDisabled()) actions.push("disabled");
          else await button.click();
        }
        await settle(p);
      }
      async function save(unchanged:boolean){
        actions.push("Save");
        const n=r.replies.asked.length;
        if(unchanged && await r.saveButton.isDisabled()){
          actions.push("press disabled Save");
          await r.saveButton.click({force:true});
          await settle(p);
          return {disabled:true,status:r.replies.asked.slice(n).map(x=>x.status)};
        }
        const loaded=p.waitForEvent("domcontentloaded",{timeout:8000}).then(()=>true,()=>false);
        await r.saveButton.click();
        const all=p.locator("[data-insp-save-all]:visible").first();
        for(let i=0;i<60 && n===r.replies.asked.length;i++){
          if(await all.isVisible()){
            actions.push("Save for all");
            await all.click();
            break;
          }
          await p.waitForTimeout(40);
        }
        if(!await loaded) throw Error("editor did not reload after Save");
        const error=await stands(line(p,"Saved."),8000);
        if(error) throw Error(error);
        await settle(p);
        return {disabled:false,status:r.replies.asked.slice(n).map(x=>x.status)};
      }
      async function canvas(){
        await p.waitForTimeout(220);
        const frame=await (await p.locator(phone).elementHandle())!.contentFrame();
        if(!frame) throw Error("canvas iframe missing");
        const inner=await frame.evaluate("innerWidth") as number;
        if((inner>=900)===mobile) throw Error("canvas innerWidth "+inner);
        return r.measure(frame,"canvas "+width);
      }
      async function lastBoxes(){
        const guest=await visitor(w.s,f.slug,width,{still:true});
        try {
          const css='[data-question-id="'+f.q+'"],[data-lg-dyn-id="'+f.q+'"]';
          return {canvas:await p.frameLocator(phone).locator(css).first().boundingBox(),
            visitor:await guest.locator(css).first().boundingBox({timeout:2500})};
        } finally { await guest.context().close(); }
      }
      for(const id of tasks){
        task=id;
        Object.assign(r.setting,{task:"T309."+task,name:names[task],slug:slugs[task]});
        actions=["open "+part+" "+names[task]];
        try {
          await open();
          const base=await f.read();
          const initial=stored(base,task);
          const first=await panel();
          if(last){
            const boxes=await lastBoxes();
            await picture();
            log(actions.join(" then "),{panel:first,...boxes,store:initial},
              first.disabled && first.words.includes("Needs a part below") && boxes.canvas && boxes.visitor?[]:["last form availability"]);
            continue;
          }
          const [start,guest]=await Promise.all([canvas(),r.visit(width)]);
          if(task===1 && absent){
            log(actions.join(" then "),{panel:first,canvas:start.part,store:initial,visitor:guest.part},
              first.count || first.words.includes("Overlap above")?["overlap offered"]:[]);
            continue;
          }

          const gaps=(v:View)=>popup?v.padding:[v.part.y-bottom(v.above),v.below.y-bottom(account?v.inside.at(-2)!:v.part)];
          const offset=(v:View)=>[v.part.x-(popup?0:v.above.x),v.part.y-(popup?0:v.above.y)];
          const boxes=(v:View)=>popup?v.inside.slice(0,3):v.slots;
          const summary=(v:View)=>({xy:offset(v),gaps:gaps(v),front:v.front,
            ...(task===3?{boxes:boxes(v)}:{})});
          const at=(v:View,o:View)=>offset(v).map((x,i)=>x-offset(o)[i]!);
          let x=0,y=0;
          let previous=[start,guest];
          const home=task===1?"None":task===2?"Reset":task===3?"No":legacy?"Large":"Section gap";
          function matches(s:Awaited<ReturnType<typeof panel>>,label:string){
            if(task!==2) return s.picked===label;
            return s.words.includes(x||y?x+"px across, "+y+"px down · "+(both?"Phones too":"Desktop only"):"Not moved.");
          }
          const initialErrors:string[]=[];
          if(!matches(first,home)) initialErrors.push("initial selection "+home);
          if(task===3 && first.words.includes("Keep on phones")===both) initialErrors.push("phone option availability");
          function spaceMatches(values:Obj,label:string){
            const keys=Object.keys(values);
            const pair=keys.length===2 && keys.some(k=>k.endsWith("place.above") &&
              keys.includes(k.replace(/above$/,"below")));
            const allowed=label==="Large"?["l","lg"]:label==="Small"?["s","sm"]:[codes[label]];
            return (keys.length===1 || pair) && Object.values(values).every(v=>allowed.includes(v) && v===values[keys[0]!]);
          }
          if(legacy && !spaceMatches(initial,"Large")) initialErrors.push("saved Large missing");
          log(actions.join(" then "),{panel:first,canvas:summary(start),store:initial,visitor:summary(guest)},initialErrors);
          let saved=initial, published=guest;
          async function step(label:string,persist=true,unchanged=false){
            actions=["choose "+names[id]+" "+label];
            const errors:string[]=[];
            const result:Obj={};
            const check=(ok:boolean,why:string)=>{if(!ok) errors.push(why);};
            const record=(e:unknown)=>{errors.push(clean(e));};
            try {
              const capped=label==="←" && x===-48;
              if(!unchanged) await choose(label);
              if(label==="←") x=Math.max(-48,x-4);
              if(label==="→") x+=4;
              if(label==="↓") y+=4;
              if(label==="↑") y-=4;
              if(label==="Reset") x=y=0;
              const live=await panel();
              result.panel=live;
              check(matches(live,label),"live choice");
              if(!shot && (task!==2 || y!==0)){
                await r.control.first().scrollIntoViewIfNeeded();
                await picture().catch(record);
              }
              const before=await canvas().catch(record);
              if(before) result.canvas=summary(before);
              const validate=(v:View,origin:View,prev:View,where:string)=>{
                const delta=at(v,origin);
                const same=delta.every(d=>near(d,0));
                if(task===2){
                  const move=!mobile || both;
                  check(near(delta[0]!,move?x:0)&&near(delta[1]!,move?y:0),where+" movement");
                } else if(label===home){
                  check(same && gaps(v).every((g,i)=>near(g,gaps(origin)[i]!)),where+" original placement");
                  if(task===3) check(boxes(v).every((b,i)=>{
                    const old=boxes(origin)[i];
                    return !!old && near(old.x,b.x) && near(old.y,b.y) && near(old.w,b.w);
                  }),where+" restored neighbours");
                } else if(task===1){
                  check(at(v,prev)[1]! < -0.5 && v.front,where+" lift and front");
                } else if(task===3){
                  const pair=boxes(v);
                  const row=!mobile || label==="Keep on phones";
                  check(pair.length===(popup?3:2) && pair.slice(1).every((b,i)=>
                    row?beside(pair[i]!,b):b.y>=bottom(pair[i]!)-1),where+" arrangement");
                } else {
                  const values=gaps(v);
                  check(values.length===2 && values.every((g,i)=>label==="None"?g<gaps(prev)[i]!-0.5:g>gaps(prev)[i]!+0.5),where+" both spaces");
                }
              };
              if(before) validate(before,start,previous[0]!,"live canvas");
              if(!persist || capped){
                result.stillSaved=stored(await f.read(),task);
                result.lastVisitor=summary(published);
                check(isDeepStrictEqual(result.stillSaved,saved),"draft changed store");
                return;
              }
              const {disabled,status}=await save(unchanged);
              result.save=status;
              check(disabled?status.length===0:status.length===1 && status[0]===200,"Save response");
              actions.push("reload editor");
              await p.reload({waitUntil:"domcontentloaded"});
              await open();
              const reloaded=await panel();
              result.reloaded=reloaded;
              check(matches(reloaded,label),"reloaded choice");
              const data=await f.read();
              saved=stored(data,task);
              result.store=saved;
              const vals:any[]=Object.values(saved);
              if(unchanged) check(isDeepStrictEqual(base,data),"unchanged Save altered section");
              else if(label===home) check(isDeepStrictEqual(saved,initial),"stored reset");
              else if(task===1) check(vals.some(v=>(v?.step??v)===(label==="Small"?"sm":codes[label])),"stored lift");
              else if(task===4) check(spaceMatches(saved,label),"single stored space");
              else if(task===2){
                const axis=(key:string)=>Object.entries(saved).find(([k])=>k.endsWith("nudge_"+key))?.[1]
                  ?? vals.find(v=>typeof v==="object")?.[key] ?? 0;
                check(axis("x")===x && axis("y")===y,"stored axes");
              } else {
                const layout=(key:string)=>[1,2].map(i=>saved["content_json.components."+i+".layout."+key]);
                const rows=layout("row");
                check(both?vals.includes(true):rows.length>=2 && rows[0]===rows[1] && !!rows[0] &&
                  layout("mobile").every(v=>(v==="keep")===(label==="Keep on phones")),"stored neighbours");
              }
              actions.push("view visitor page"+(toast?" click 1 m":popup?" move mouse outside":""));
              const [after,visit]=await Promise.all([canvas().catch(record),r.visit(width).catch(record)]);
              if(after){
                result.reloadedCanvas=summary(after);
                validate(after,start,previous[0]!,"reloaded canvas");
                if(before) check(at(after,before).every(d=>near(d,0)),"canvas changed on reload");
                previous[0]=after;
              }
              if(visit){
                result.visitor=summary(visit);
                validate(visit,guest,previous[1]!,"visitor");
                if(after && task===1) check(near(at(after,start)[1]!,at(visit,guest)[1]!),"unequal lift");
                if(after && task===4) check(gaps(after).every((g,i)=>near(g,gaps(visit)[i]!)),"unequal gaps");
                previous[1]=published=visit;
              }
            } catch(e){
              record(e);
              result.visible=await entry.allInnerTexts().catch(record);
              result.store=stored(await f.read(),task);
            } finally { log(actions.join(" then "),result,errors); }
          }
          if(legacy) await step("Large",true,true);
          else if(task===1) for(const label of ["Small","Medium","Large","None"]) await step(label);
          else if(task===2){
            for(const key of ["→","→","↓","↑","Reset"]) await step(key);
            for(let i=1;i<=13;i++) await step("←",i===12);
            await step("Reset");
          } else if(task===3){
            await step("Yes");
            if(!both || first.words.includes("Keep on phones")) await step("Keep on phones");
            await step("No");
          } else for(const label of ["None","Extra small","Small","Extra large","Section gap"]) await step(label);
        } catch(e){
          log(actions.join(" then "),{inspector:await entry.allInnerTexts(),store:stored(await f.read(),task)},[clean(e)]);
        }
      }
    } finally {
      try { await picture(); } finally { await w.close(); }
    }
  } catch(e){log("open or finish "+part,{error:clean(e)},[clean(e)]);}
  if(failures.length) throw Error(failures.join("\n"));
}

for(const width of [390,1280]){
  const run=(part:string,variant:string,...tasks:number[])=>it(
    ["HAND T309",part,variant,width].join(" "),()=>walk(part,tasks,width,variant),300_000);
  for(const part of special){
    run(part,"placement",1,4);
    run(part,"arrows",2);
    run(part,"beside",3);
  }
  run("create-account","last",3);
  run("card","beside",3);
  run("button","arrows",1,2);
  run("choice","saved",1,4);
  run("columns","placement",1,4);
  run("grid","placement",1,4);
  run("group","placement",1,4);
  run("reviews","placement",1,4);
}

