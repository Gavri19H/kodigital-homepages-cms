// @ts-nocheck -- same browser context and DOM measurements as T215.
import { describe, it, expect, afterAll } from "vitest";
import { editSection, openStage } from "./helpers/t39-stage";
import { stage, shown, overlay, pageIn, press, pressGift, look, stands } from "./helpers/dyn-t215-rig";
import { still, checkBar } from "./helpers/dyn-t427-bar";

const button = (id, label, action?) => ({ type:"ContinueButton", question_id:id, props:{label, ...(action && {dyn:{button_action:action}})} });
const go = button("b_go", "Continue");
const line = text => ({type:"TextBlock",question_id:"t_line",props:{role:"body",text}});
const open = (id, label, popup) => button(id, label, {do:"popup_open",popup});
const content = (...components) => ({content_json:JSON.stringify({components})});
const update = (s,id,...parts) => s.send("PATCH","/sections/"+id,content(...parts));
const verify = (pressed, seen, wanted) => {
  if (JSON.stringify(seen) !== JSON.stringify(wanted)) throw Error(pressed+" → "+JSON.stringify(seen)+", expected "+JSON.stringify(wanted));
};
const T = 150_000;
for (const [i,width] of [390,1280].entries()) describe("piece " + (2+i), () => {
  let long;
  afterAll(async () => { await (await long)?.s.close(); },60000);
  const plain = () => long ??= (async () => {
    const m = await stage(width,"plain");
    await m.load(); await m.preview(); return m;
  })();

  it("T427.1-6 S0:PREVIEW-BAR-SIZES Theme and Close "+width, async () => {
    const {p} = await plain();
    const dims = await overlay(p).evaluate(d => {
      const t = d.querySelector("select"), x = d.querySelector("[data-overlay-close]");
      return [t.offsetHeight, x.offsetWidth, x.offsetHeight];
    });
    const problems = await checkBar(p,width);
    if (dims.some(n => n < 28)) problems.push("Theme height, Close box "+dims+" expected at least 28px");
    verify("Preview bar",problems,[]);
  },T);
  it("T427.1-3 S0:PREVIEW-SMALL-LOOKS Tab, close column and final pixels "+width, async () => {
    const {p} = await plain(), bad = [];
    const d = overlay(p);
    const offset = await d.evaluate(e => e.querySelector("[data-overlay-close]").getBoundingClientRect().right -
      e.querySelector(".studio-pv-bar").getBoundingClientRect().right);
    if (Math.abs(offset) > .5) bad.push("Close off by "+offset+"px");
    for(let n=0;n<14;n++){
      await p.keyboard.press("Tab");
      const stop = await d.evaluate(e => {
        const a = document.activeElement;
        return a===e || !e.contains(a) || a.matches("iframe") ? a.tagName : "";
      });
      if(stop) bad.push("Tab on "+stop);
    }
    for (const k of [0,1]) {
      const at = pageIn(p,k);
      await at.getByText("Line 45",{exact:true}).waitFor();
      const v = await still(p,at);
      if(v.content>v.size[1]) bad.push("page "+k+" clipped "+(v.content-v.size[1])+"px");
    }
    verify("Preview long plain screen",bad,[]);
  },T);
  it("T427.1-3 S0:PREVIEW-SMALL-LOOKS bottom sheet "+width,async () => {
    const m = await stage(width,"above");
    try {
      await m.load(); await m.make(); await m.preview();
      for(const k of [0,1]){
        const at=pageIn(m.p,k);
        await pressGift(m.p,at);
        const v=await still(m.p,at);
        const gap=await at.locator("[data-t215-panel]").evaluate(e=>window.innerHeight-e.getBoundingClientRect().bottom);
        if(v.shape!=="sheet" || gap>0) throw Error("Gift → "+v.shape+" gap "+gap+"px, expected sheet flush to bottom");
      }
    } finally {await m.s.close();}
  },T);

  it("T427.1-4 S0:PREVIEW-POPUP-NO-QUOTE "+width, async () => {
    const s=await openStage({seedOffers:false,runtimeAssets:true});
    try {
      s.site("one");
      const help=await s.section("Help",[line("Library help"),go],{display_mode:"popup"});
      const first=await s.section("Welcome",[line("Welcome"),go,open("b_gift","Gift",help)]);
      const p=await s.open(width,900); p.setDefaultTimeout(10000);
      await p.goto(editSection(first));
      await p.locator("[data-outline-qid]").first().waitFor({state:"attached"});
      await shown(p.locator("[data-studio-topbar] [data-preview-show]").or(p.locator("[data-studio-topbar]").getByRole("button",{name:/Preview$/}))).first().click();
      await stands(p,"Welcome");
      const at=pageIn(p,i);
      await press(p,at,"Gift");
      await shown(at.getByText("Library help",{exact:true})).first().waitFor().catch(()=>{});
      const v=await look(at);
      verify("Gift with no quote",[v.pops,v.words.includes("Library help")],[1,true]);
    } finally {await s.close();}
  },T);

  it("T427.1-5 S0:POPUP-FROM-POPUP nested and cyclic "+width,async () => {
    const m=await stage(width), {s,p,first,help,f}=m;
    try {
      const two=await s.section("Prize",[line("Second prize"),go,open("return_help","Return",help)],{display_mode:"popup"});
      await update(s,help,line("Help"),go,open("second","More",two));
      await update(s,first,line("Welcome"),go,open("b_gift","Gift",help));
      await m.setRules(f.id,[...await m.rules(f.id),{id:"r2",popup:two,trigger:{kind:"manual"},where:[first],once:true,shape:"sheet"}]);
      await m.load(); await m.preview();
      const at=pageIn(p,i);
      await press(p,at,"Gift");
      await press(p,at,"More");
      await shown(at.getByText("Second prize",{exact:true})).first().waitFor().catch(()=>{});
      const v=await look(at);
      verify("Gift then More",[v.words.includes("Second prize"),v.shape.includes("sheet")],[true,true]);
    } finally {await s.close();}
  },T);

  for (const route of ["8 skip past hidden","8 back after skip"]) {
    it("T427.1-"+route+" S0:PREVIEW-SKIP "+width,async()=>{
      const m=await stage(width),{s,p,f}=m;
      try {
        await update(s,m.first,line("Welcome"),go,button("b_skip","Skip",{do:"skip"}));
        const hidden=route==="8 skip past hidden";
        const onward=hidden?"Third screen words":"Second screen words";
        if(hidden){
          const middle=[line("Hidden words"),go].map(part=>({...part,props:{...part.props,dyn:{hidden:true}}}));
          await update(s,m.next,...middle);
          const last=await s.section("Last",[line(onward),go]);
          await s.pages(f.variant,[m.next,last]);
        }else await update(s,m.next,line(onward),go);
        s.link("one",f.id,"gift");
        const visitor=await s.open(width,i?800:844);
        await visitor.goto("https://one.test/lg/gift");
        await m.load();await m.preview();
        const walk=async (page,at,where)=>{
          const seen=[];
          const screen=async (action,want)=>{
            let visible;
            await expect.poll(async()=>{
              const {words}=await look(at);
              visible=["Welcome","Hidden words",onward].filter(w=>words.includes(w));
              return visible;
            },{timeout:8000,message:where+" after "+action}).toEqual([want]);
            seen.push(visible);
          };
          await screen("open","Welcome");
          for(const action of hidden?["Skip"]:["Skip","Back","Skip"]){
            const button=shown(at.getByRole("button",{name:action,exact:true})).first();
            await button.waitFor();
            await press(page,at,action);
            await screen(action,action==="Back"?"Welcome":onward);
          }
          return seen;
        };
        const expected=await walk(visitor,visitor,"Visitor");
        verify(route,await walk(p,pageIn(p,i),"Preview"),expected);
      } finally {await s.close();}
    },T);
  }

  for (const placement of ["below_unit","inside_unit"]) {
    let current;
    afterAll(async () => {await (await current)?.s.close();},60000);
    const sample = () => current ??= (async () => {
      const m=await stage(width),{s,p,f}=m;
      await update(s,m.first,line("Welcome"),go,button("b_skip","Skip",{do:"skip"}));
      await s.send("PUT","/funnels/"+f.funnel+"/frame",{frame_config_json:{version:1,template:"centered",section_slot:{card:"card",continue_placement:placement}}});
      s.link("one",f.id,"gift");
      const visitor=await s.open(width,i?800:844);
      await visitor.goto("https://one.test/lg/gift");
      await m.load(); await m.preview();
      const at=pageIn(p,i);
      const read=async page=>{
        const pos=async label=>shown(page.getByRole("button",{name:label,exact:true})).first().evaluate(e=>[!!e.closest(".lg-question-card"),e.getBoundingClientRect().top]);
        const [skip,a]=await pos("Skip"),[next,b]=await pos("Continue");
        return {skip,next,first:a<b?"Skip":"Continue"};
      };
      return {s,p,at,expected:await read(visitor),drawn:await read(at)};
    })();
    it("T427.1-7 S0:PREVIEW-SKIP-PLACE "+placement+" "+width,async()=>{
      const {drawn,expected}=await sample();
      verify("Preview "+placement,drawn,expected);
    },T);
    it("T427.1-8 S0:PREVIEW-SKIP "+placement+" "+width,async()=>{
      const {p,at,drawn,expected}=await sample();
      const words=async()=>[await overlay(p).innerText(),(await look(at)).words];
      const before=await words();
      await press(p,at,"Skip");
      const after=await words();
      verify("Skip "+placement,[drawn.first,JSON.stringify(before)!==JSON.stringify(after)],[expected.first,true]);
    },T);
  }
});
