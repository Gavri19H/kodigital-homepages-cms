import { describe, it } from "vitest";
import { EVENTS_ENTRIES, FINISH_ENTRIES } from "../src/admin/leadgen/inspector/spec/std/M08";
import { row, each, same } from "./helpers/dyn-t469-check";
import { stage, use, reveal, control, choose, visible, own, type Study, type Surface } from "./helpers/dyn-t469-stage";
import { type Obj, type Tab, text, go_on } from "./helpers/t41-stage";
import { answers, line } from "./helpers/dyn-t247-pieces";

const sample=(c:Obj)=>{c.props??={};c.props.dyn={};};
const choice=(v:Surface,value="option_1")=>visible(v,`[data-lg-choice="${value}"]`);
async function typeEmail(v:Surface,email="test@example.org"){
  const el=visible(v,'input[type=email]');
  await el.fill(email);await el.blur();
}
async function destinations({s,p,quote,f,select}:Study){
  const variant=(await s.send("GET","/quotes/"+quote)).funnels.find((r:Obj)=>r.public_id===f.funnel).variants[0].public_id;
  const section=(label:string)=>s.section(label,[text("target",label),go_on("go")],{activity:"Sample",vertical:"Sample"});
  const next=await section("Default next"),screen=await section("Chosen screen");
  await s.pages(variant,[f.id,next,screen]);
  const popup=(s.db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name=?").get("All parts: part-popup") as Obj).public_id;
  await s.send("PATCH","/sections/"+popup,{headline_text:"Chosen pop-up"});
  await s.send("PUT","/dyn/l7/settings?quote="+quote,{rules:[{id:"part-popup",popup,trigger:{kind:"leave"},where:[f.id],shape:"sheet_card",panel:"button_primary_bg"}]});
  await p.reload();await select();
  return {screen,popup};
}
const shown=async(v:Surface,words:string)=>v.getByText(words,{exact:true}).filter({visible:true}).first().waitFor();

describe("piece 7",()=>{
  const open=stage("email choice");
  row(12,"Then go to, per answer, wait, pop-up and only after",width=>each(["typed","screen","wait","popup"],async mode=>{
    await use(open(mode==="typed"?"email":"choice",width,sample),async t=>{
      const {p,persist,visit}=t,{screen,popup}=await destinations(t);
      const action=(slug:string)=>control(p,slug,"Action");
      if(mode==="typed")await (await action("then-go-to")).locator("select").selectOption(screen);
      if(mode==="screen")await (await action("next-screen-per-answer")).locator('[data-m06-key="option_1"]').selectOption(screen);
      if(mode==="wait")await (await action("wait-before-moving-on")).locator("select").selectOption("1000");
      if(mode==="popup"){
        await (await action("pop-up-to-open")).locator("select").selectOption(popup);
        await (await action("only-after-these-answers")).locator('[data-m06-answer="option_1"]').click();
      }
      const a=(await persist()).props.dyn.after_answer;
      if(mode==="popup"){
        same("Only after", [a.then,a.popup,a.popup_for],["popup",popup,["option_1"]]);
        const no=await visit();await choice(no,"option_2").click();
        same("other answer pop-up",await no.getByText("Chosen pop-up").isVisible(),false);
      }else if(mode==="wait")same("wait",[a.then,a.delay_ms],["move_after",1000]);
      else same("Then go to",a.go_to[mode==="typed"?"*":"option_1"],screen);
      const v=await visit(),start=Date.now();
      if(mode==="typed")await typeEmail(v);else await choice(v).click();
      await shown(v,mode==="popup"?"Chosen pop-up":mode==="wait"?"Default next":"Chosen screen");
      if(mode==="wait")same("one second delay "+(Date.now()-start),Date.now()-start>=950,true);
    });
  }));
  row(13,"per-answer and valid messages",width=>each(["choice","email"],async kind=>{
    await use(open(kind,width,c=>{
      sample(c);if(kind==="choice")c.props.dyn.after_answer={then:"message_stay",messages:{}};
    }),async({p,persist,visit})=>{
      const message="Thanks for your "+kind;
      const edit=()=>reveal(p,"[data-m07-message]","Action");
      const input=await edit();await input.fill(message);await input.blur();
      const config=(await persist()).props.dyn.after_answer;
      same("stored message",(kind==="choice"?config.messages.option_1:config.message_valid).text,message);
      same("reopened message",await (await edit()).inputValue(),message);
      const v=await visit();
      if(kind==="choice")await choice(v).click();else await typeEmail(v);
      await shown(v,message);
    });
  }),[375,390,1280]);
  for(const width of [390,641,768,900,1024,1280])it("T469.1-13 P10:R8-080 message Save recovery "+width,()=>use(open("email",width,sample),async({s,p,f,read})=>{
    const mine=(m:string,path:string)=>m==="PATCH"&&path.endsWith(f.path);
    const monitor=await answers(s,p,mine);
    await p.reload();
    await p.locator(`[data-outline-qid="${f.q}"] [data-outline-row]`).first().evaluate((e:any)=>e.click());
    const input=await reveal(p,"[data-m07-message]","Action"),value="Your answer is ready. ".repeat(13)+"Thank you.";
    await input.fill(value);await p.keyboard.press("Shift+Tab");await p.keyboard.press("Tab");
    same("Tab to message",await input.evaluate((e:any)=>e===e.ownerDocument.activeElement),true);
    const save=p.locator("#lg-section-save");
    for(const mode of ["refused","lost"] as const){
      monitor.way=mode;await save.click();
      await line(p,mode==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.").first().waitFor();
      same(mode+" keeps typed text",await input.inputValue(),value);
      same("no raw server error",(await p.locator("body").innerText()).includes("x".repeat(50)),false);
    }
    await save.click();await line(p,"Saved.").first().waitFor();
    same("confirm without repeat",monitor.asked.map(a=>a.status),[422,200]);
    same("stored after lost reply",read()[1]!.props.dyn.after_answer.message_valid.text,value);
    same("long message fits",await p.evaluate("document.documentElement.scrollWidth<=innerWidth"),true);
  }));
});

describe("piece 8",()=>{
  const open=stage("email choice");
  row(14,"wrong, valid and staggered answer animation",width=>each(["email","choice"],async kind=>{
    await use(open(kind,width,c=>{sample(c);c.required=true;}),async({p,persist,visit})=>{
      const animation=(slug:string)=>control(p,slug,"Animation");
      if(kind==="email"){
        await choose(await animation("when-the-answer-is-wrong"),"Shake");
        await choose(await animation("when-the-answer-is-valid"),"Tick appears");
      }else{
        await choose(await animation("answers-come-in"),"One after another");
        const gap=(await animation("gap-between-answers")).locator("input").first();
        await gap.fill("0.6");await gap.blur();
      }
      const dyn=(await persist()).props.dyn;
      same("saved motion",kind==="email"?[dyn.motion.wrong,dyn.motion.valid]:[dyn.limit.reveal,dyn.limit.gap_s],
        kind==="email"?["shake","tick_appears"]:["one_by_one",0.6]);
      for(const reduced of [false,true]){
        const v=await visit(reduced);
        await v.addInitScript(()=>{
          const win=globalThis as any, seen=new Set(), records:any[]=win.samples=[];
          function record(){
            for(const a of win.document.getAnimations()){
              const target=a.effect.target,t=a.effect.getComputedTiming().progress;
              if(seen.has(a)||t==null||t<0.15||t>0.85)continue;
              const css=win.getComputedStyle(target);
              const name=a.animationName??(a.effect.getKeyframes().some((k:any)=>k.translate)?"shake":"");
              if(!["shake","lg-l2-valid-in","lg-dyn-enter"].includes(name))continue;
              if(name==="lg-dyn-enter"&&!target.closest("[data-lg-reveal]"))continue;
              seen.add(a); records.push({name,css:css.animationName,translate:css.translate,opacity:css.opacity,transform:css.transform,time:a.startTime});
            }
            win.requestAnimationFrame(record);
          }
          record();
        });
        await v.reload();await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
        if(kind==="email"){
          await typeEmail(v,"nope");await v.getByRole("button",{name:/Continue|Next/}).first().click();
          if(!reduced)await v.waitForFunction("samples.some(x=>x.name==='shake')");
          await typeEmail(v);await visible(v,"[data-l2-valid-tick]").waitFor();
        }else await choice(v,"option_2").waitFor();
        if(!reduced)await v.waitForFunction("samples.length>=2");
        const samples=await v.evaluate("samples") as Obj[];
        if(reduced){same("reduce motion",samples,[]);continue;}
        same("animation names "+JSON.stringify(samples),samples.map(x=>x.name),kind==="email"?["shake","lg-l2-valid-in"]:["lg-dyn-enter","lg-dyn-enter"]);
        for(const x of samples) same("computed mid-frame "+JSON.stringify(x),x.name==="shake"?x.translate!=="none":x.css.includes(x.name)&&(Number(x.opacity)<1||x.transform!=="none"),true);
        if(kind==="choice")same("600ms stagger "+JSON.stringify(samples),Math.abs(samples[1]!.time-samples[0]!.time-600)<120,true);
      }
    });
  }));
});

const names=(entries:readonly string[])=>entries.map(x=>x.slice(5));
for(let i=0;i<3;i++)describe("piece "+(9+i),()=>{
  const set=names(FINISH_ENTRIES).slice(i*3,i*3+3);
  const open=stage(set.join(" "));
  row(17,"finish to screen and pop-up "+set.join(", "),width=>each(set,async kind=>{
    await use(open(kind,width),async t=>{
      const ids=await destinations(t);
      for(const mode of ["screen","popup"] as const){
        const name=mode==="screen"?"Go to a chosen screen":"Open a pop-up";
        const field=await control(t.p,"when-it-finishes","Action");
        await field.getByRole("button",{name,exact:true}).click();
        await field.locator("[data-m08-dest]").selectOption(ids[mode]);
        await t.persist();
        same("Finish "+name,(await t.f.read()).dyn.finish_then,{part:t.f.q,then:mode,[mode]:ids[mode]});
        same("Finish reloaded",await (await reveal(t.p,"[data-m08-dest]","Action")).inputValue(),ids[mode]);
        const v=await t.visit();
        await visible(v,own(t.f.q)).scrollIntoViewIfNeeded();
        await shown(v,mode==="screen"?"Chosen screen":"Chosen pop-up");
      }
    });
  }));
});

describe("piece 12",()=>{
  const set=names(EVENTS_ENTRIES),open=stage(set.join(" "));
  row(16,"open each Event plan and observe the visitor event",width=>each(set,async kind=>{
    await use(open(kind,width),async({p,f,quote,visit,select})=>{
      for(const url of [f.edit,f.edit.split("?")[0]!]){
        if(url!==f.edit){await p.goto(url);await select();}
        const plan=await reveal(p,"[data-m08-plan-link]","Action");
        const href="/admin/leadgen/quotes/"+quote+"/edit?screen=scr-event-plan#tab=dyn-connectors";
        same(kind+" plan",await plan.getAttribute("href"),href);

        await plan.click();
        await p.waitForURL("**/edit?screen=scr-event-plan#tab=dyn-connectors");
        same("plan opened",p.url().endsWith(href),true);

      }
      const v=await visit();
      await visible(v,own(f.q)).scrollIntoViewIfNeeded();
      await v.getByRole("button",{name:/Continue|Next/}).first().click();
      const events=v.sent.filter(r=>r.method==="POST"&&/event/.test(r.path));
      same("visitor event for "+f.funnel+" "+JSON.stringify(events).slice(0,180),events.some(r=>r.body?.includes(f.funnel)||r.body?.includes(f.id)),true);
    });
  }));
});
