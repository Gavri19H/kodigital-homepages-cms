import { inRow, inWindow, nameBox, picture, settle, LONG } from "./helpers/dyn-t249";
import { cancel, newRule, pick, pickOffer, pickType, setMore, WINDOW } from "./helpers/dyn-t289";
import { fillNew, setSwitch } from "./helpers/dyn-t301";
import { conditionsOf, designTold, EIGHT, MORE, plantAll, put } from "./helpers/dyn-t302";
import { alerts, fresh, idle, press, shared, verify, type Trial } from "./helpers/dyn-t445-cases";

const entry = ({p}: Trial) => p.locator(".lg-rb-chip-entry:visible").last();
const del = ({p}: Trial) => inWindow(p,"Delete").isVisible();
const field = {field:"utm_source",op:"eq",value:"winter"};
const second = {...field,field:"utm_campaign",value:"spring"};
const old = {
  "Old calendar": [{field:"date_et",op:"eq",value:20241345}],
  "Old any": [field,second],
  "Old order": [{...field,or_group:"g7"}, second, {...field,value:"fall",or_group:"g7"}],
  "Old single": [{...field,or_group:"g8"}],
};

shared(1, row => {
  for (const count of [0,1]) row(3, "Save rule with unnamed condition " + (count+1), async t => {
    await fresh(t,"Custom " + count);
    if (count) await put(t.p,{...field,values:["winter"]});
    await put(t.p,{field:"__lgcustom__"});
    const before = t.h.writes().length;
    await press(t);
    const line = await alerts(t), sent = t.h.writes().slice(before);
    verify(!sent.length && /name/i.test(line) && new RegExp("condition\\s*#?"+(count+1),"i").test(line)
      && await t.p.locator('[aria-label="Custom field name"]:visible').count() === 1,
      {line,sent},"no request, condition "+(count+1)+" still there and named in the refusal");
    await t.p.locator('[aria-label="Custom field name"]:visible').fill("outside_field");
    await t.p.locator(".lg-rb-value:visible").last().fill("yes");
    await press(t); await idle(t);
    const stored = conditionsOf(t.w,"Custom "+count);
    verify(stored.includes("outside_field") && (!count || stored.includes("winter")),stored,"both completed conditions stored");
  });

  row(25,"Save rule with spring still in New value",async t=>{
    await fresh(t,"Pending list");
    await put(t.p,{field:"utm_source",op:"in"});
    await entry(t).fill("winter"); await entry(t).press("Enter");
    await entry(t).fill("spring");
    const from = t.h.log.length;
    await press(t); await idle(t);
    if (!t.h.writes(from).length) {
      const line = await alerts(t);
      verify(/value|add|spring/i.test(line) && await entry(t).inputValue()==="spring",line,"explain how to add spring and keep it");
      await entry(t).press("Enter"); await press(t); await idle(t);
    }
    const got = conditionsOf(t.w,"Pending list");
    verify(got.includes('"values":["winter","spring"]'),got,"winter and spring once");
    await t.h.edit("Pending list");
    const shown = await t.p.locator(WINDOW).innerText();
    verify(shown.includes("spring") && shown.includes("winter"),shown,"both values on reopen");
  });

  row(7,"New rule, Season list, then Edit",async t=>{
    await newRule(t.p);
    const creating = await del(t);
    await put(t.p,{field:"season",op:"in"});
    const label = await entry(t).evaluate((e:HTMLInputElement)=>Array.from(e.labels ?? [],l=>l.innerText).join(" ") ||
      (e.getAttribute("aria-labelledby")||"").split(" ").map(id=>e.ownerDocument.getElementById(id)?.innerText).join(" "));
    await cancel(t.p); await t.h.edit("Winter");
    const editing = await del(t);
    verify(!creating && editing && label.trim(),{creating,editing,label},"Delete only on Edit and a visible caption for the extra value");
  });

  row(15,"Edit, Tab both ways, Cancel",async ({p,h})=>{
    const button = inRow(p,"Winter","Edit");
    await button.focus(); await button.press("Enter");
    await nameBox(p).waitFor();
    const window = p.locator(WINDOW);
    await nameBox(p).focus();
    for (const key of ["Shift+Tab","Tab"]) {
      const count = await window.locator("button:visible,input:visible,summary:visible,select:visible,a:visible").count();
      for (let i=0;i<count+2;i++) {
        await p.keyboard.press(key);
        verify(await window.locator(":focus").count(),await p.evaluate("document.activeElement.outerHTML.slice(0,120)"),key+" inside Edit rule");
      }
    }
    await cancel(p);
    verify(await button.evaluate(e=>e===e.ownerDocument.activeElement),"focus elsewhere","focus on Winter Edit");
  });

  row(17,"Redirect after, clear Seconds, Save rule",async t=>{
    const {p,w}=t;
    await fresh(t,"Hints"); await pickType(p,"Redirect to offer");
    await pick(p,"When to redirect","After the offer"); await pickOffer(p,w.offers.long);
    const description = (id:string)=>p.locator("#lg-frr-"+id).evaluate(e=>(e.getAttribute("aria-describedby")||"").split(" ").map(i=>e.ownerDocument.getElementById(i)?.textContent).join(" "));
    const hints = await Promise.all(["priority","seconds","redirect-pct"].map(description));
    const seconds = p.locator("#lg-frr-seconds");
    await seconds.fill(""); await press(t);
    const invalid = await seconds.getAttribute("aria-invalid"), why = await description("seconds");
    verify(["Lowest first","2 to 30","Empty: none"].every((s,i)=>hints[i]?.includes(s)) && invalid==="true" && /seconds/i.test(why),
      {hints,invalid,why},"each hint associated and Seconds marked invalid with its refusal");
    await seconds.fill("5");
    verify(await seconds.getAttribute("aria-invalid")!=="true","still marked","correct Seconds clears invalid");
  });

  for (const remove of ["switch","box"]) row(6,"Pick Example B then clear "+remove,async t=>{
    await fillNew(t.h,t.w); await setSwitch(t.p,true); await pickOffer(t.p,t.w.offers.short);
    if(remove==="switch") await setSwitch(t.p,false);
    else await t.p.locator("#lg-frr-redirect-url").fill("");
    const from = t.h.log.length;
    await press(t);
    const line = await alerts(t), sent = t.h.writes(from);
    verify(!sent.length && /address|url/i.test(line) && /offer|Example B/i.test(line)
      && await t.p.locator("#lg-frr-offer").inputValue()===String(t.w.offers.short),
      {line,sent},"local offer address warning, same offer selected, no request");
  });
});

shared(2,row=>{
  for(const [name,groups] of Object.entries(old)) {
    const date = name==="Old calendar";
    row(date?4:11,"Edit "+name+", Save rule and reopen",async t=>{
      const {p,h,w}=t;
      await h.edit(name);
      const want = JSON.stringify({groups});
      if(!date) {
        await press(t); await idle(t);
        verify(conditionsOf(w,name)===want && !await p.locator(WINDOW).isVisible(),[conditionsOf(w,name),await alerts(t)],"unchanged "+want);
        await h.edit(name);
      }
      await nameBox(p).fill(name+" renamed");
      if(date) { await pickType(p,"Disqualification"); await setMore(p,true); await pick(p,"Status","Disabled"); }
      await press(t); await idle(t);
      const stored = w.rules().find(r=>r.rule_name===name+" renamed");
      verify(stored?.conditions_json===want && (!date || stored?.status==="disabled" && stored.rule_type==="disqualification"),
        [stored?.conditions_json,await alerts(t)],"metadata saved with original "+want);
      await h.edit(name+" renamed");
      verify(await nameBox(p).inputValue()===name+" renamed",await nameBox(p).inputValue(),"stored rename");
    });
  }
}, async w=>{
  for (const [name,groups] of Object.entries(old)) {
    const id = await w.make(name,"eligibility",4);
    w.s.db.prepare("UPDATE leadgen_funnel_rules SET conditions_json=?, match_mode=? WHERE public_id=?")
      .run(JSON.stringify({groups}),name==="Old any"?"any":"all",id);
  }
});

// T302 measures the eight window rules. No canvas, part panel or funnel tabs in this dialog.
shared(3,row=>{
  for(const edit of [false,true]) row(7,(edit?"Edit":"New")+" longest window design",async t=>{
    const {p,h,width}=t;
    if(edit) await h.edit(LONG); else { await fresh(t,LONG); await put(p,{...field,values:["winter"]}); }
    await p.mouse.move(2,2); await p.evaluate("document.activeElement?.blur()"); await settle(p);
    const screen = edit?"offer-rule-edit":"offer-rule-new";
    await picture(p,"T445-"+screen);
    const issues = await designTold(p,screen,false,width);
    verify(!issues.length,issues,"T302 window measurements");
  });
  row(7,"Plant all T302 window faults",async ({p,width})=>{
    await newRule(p); await put(p,{...field,values:["winter"]});
    const missed=await plantAll(p,"offer-rule-new",width,[...EIGHT,...MORE]);
    verify(!missed.length,missed,"each planted fault detected");
  });
});
