import { describe, expect } from "vitest";
import { trial, edit, panel, type Room, funnelTheme, inspect,
  design, sample } from "./helpers/dyn-t350-page";
import { check, answers, settle } from "./helpers/dyn-t229-pieces";
import { visitor, tab, go_on } from "./helpers/t41-stage";
import { type Obj, type Tab } from "./helpers/t39-stage";
const visit = (r: Room) => visitor(r.s, "cover", r.width, { still: true });
const button = ".lg-continue:visible";
// The preservation cases start with the same saved funnel look as row 1.
async function storedOutline(r: Room) {
  await r.s.send("PUT", "/funnels/" + r.east.public_id + "/theme", {
    theme_json: { theme_id: r.theme, button_style: { fill: "outline" }, engine: "dyn" }
  });
  expect(funnelTheme(r)).toMatchObject({ theme_id: r.theme, button_style: { fill: "outline" } });
}
async function replace(r: Room, components: Obj[], extra: Obj = {}) {
  await r.s.send("PATCH", "/sections/" + r.sections.second, { content_json: { components }, ...extra });
}
import { part } from "./helpers/dyn-look-p05-draw";
import { option } from "./helpers/dyn-t429-stage";
const groupId="T429.1-7 P06:R7-382", lockId="T429.2-16 P08:R7-038", appId="T429.2-19 P06:R7-022";
const entries = [[groupId,"part-choice","Group title"],[lockId,"part-legal","Lock icon"],[appId,"part-get-app","Icon position"]] as const;
const groups=["With Meat","Without meat","With fish","WITHOUT ALLERGENS"];
async function seed(r:Room) {
  const node=part(r.entry,1);
  node.question_id="second";
  const parts=[node];
  if(r.entry==="part-choice") {
    node.type="ButtonAnswerGroup";
    node.props={...node.props,dyn:{choice_look:{subtitles:true}}};
    node.choices=groups.map((_,i)=>({label:"Menu "+i,subtitle:"Ingredients "+i,value:"food"+i,analytics_id:"food"+i}));
  } else if(r.entry==="part-legal") {
    const yes=go_on("accept","Yes"),no=go_on("decline","No");
    no.props.dyn={button_look:{look:"text_link"}};
    parts.unshift(yes,no);
  } else {
    node.props={badge_look:"button_look",buttons_shown:"both"};
    await storedOutline(r);
  }
  await replace(r,parts);
}
async function change(r:Room,p:Tab,label:string) {
  if(r.entry!=="part-get-app") await tab(p,"Content");
  const side=p.locator(panel);
  if(r.entry==="part-choice") {
    const fields=side.getByLabel(label,{exact:true});
    check(await fields.count()===4,"Answers → expected a Group title on each answer",await side.innerText());
    for(const [i,title] of groups.entries()) {
      await fields.nth(i).fill(title);
      await fields.nth(i).blur();
    }
  } else if(r.entry==="part-legal") {
    const lock=side.getByText(label,{exact:true});
    check(await lock.count(),"Legal → expected Lock icon",await side.innerText());
    await lock.first().click();
  } else {
    check(await side.getByText(label,{exact:true}).count(),"Get the app → expected Icon position",await side.innerText());
    await option(p,"part-get-app/style/icon-position","Right");
  }
  await settle(p);
}
async function press(p:Tab,twice=false) {
  const save=p.locator("#lg-section-save");
  await save.click();
  const confirm=p.locator("[data-insp-save-all]:visible").first();
  if(await confirm.count()) await confirm.click();
  if(twice) await save.evaluate((b:any)=>b.click()).catch(()=>{});
  await settle(p);
}
async function read(r:Room) {
  return (await r.s.send("GET","/sections/"+r.sections.second)).content_json.components as Obj[];
}
async function observe(r:Room) {
  const v=await visit(r);
  if(r.entry==="part-choice") {
    const rows=await v.locator("[data-lg-choice]").evaluateAll(els=>els.map(e=>{
      const t=e.querySelector(".lg-card-title,.lg-btn-label,strong,b")??e;
      return [e.textContent,Number((globalThis as any).getComputedStyle(t).fontWeight)];
    }));
    check(rows.length===4,"Group titles expected four selectable answers",rows);
    for(const [i,title] of groups.entries()) {
      const h=v.getByText(title,{exact:true});
      check(await h.count()===1,"Save → expected heading "+title,await v.locator("body").innerText());
      const pos=await h.evaluate(e=>[!!e.closest("button,a,[data-lg-choice],[role=radio],[tabindex='0']"),
        Array.from(e.ownerDocument.querySelectorAll("[data-lg-choice]")).filter(b=>!!(b.compareDocumentPosition(e)&4)).length]);
      expect.soft(pos,"expected inert "+title+" before option "+i).toEqual([false,i]);
      expect.soft(rows[i]?.[1],"bold Menu "+i).toBeGreaterThanOrEqual(600);
      const sub=v.getByText("Ingredients "+i,{exact:true});
      expect.soft(await sub.evaluate(e=>(globalThis as any).getComputedStyle(e).color),"grey sub-line").toMatch(/^rgb\((\d+), \1, \1\)$/);
    }
  } else if(r.entry==="part-legal") {
    const yes=v.locator(button).filter({hasText:/^\s*Yes\s*$/i}),no=v.locator(button).filter({hasText:/^\s*No\s*$/i});
    const [a,b]=await Promise.all([yes.boundingBox(),no.boundingBox()]);
    check(a&&b&&a.y+a.height<=b.y,"Yes expected above No",[a,b]);
    await inspect(yes,"Yes","filled");
    const x=await sample(no);
    check(x.fill==="rgba(0, 0, 0, 0)" && await no.locator(".lg-btn-label").evaluate(e=>(globalThis as any).getComputedStyle(e).textDecorationLine.includes("underline")),"No expected underlined text link",x);
    const locks=v.locator(".lg-legal svg:visible,[data-question-id=second] svg:visible");
    check(await locks.count()===1,"Lock icon expected once beside legal text",await locks.count());
  } else {
    const stores=v.locator("[data-lg-get-app-store]:visible");
    const seen=await stores.evaluateAll(els=>els.map(e=>{
      const icon=e.querySelector(".lg-get-app-icon svg"),copy=e.querySelector(".lg-get-app-copy");
      return [e.getAttribute("data-lg-get-app-store"),e.getBoundingClientRect().top,
        icon&&copy&&icon.getBoundingClientRect().left>=copy.getBoundingClientRect().right-1];
    }));
    check(seen.length===2&&seen[0]![1]===seen[1]![1]&&seen.every(a=>a[2]),"Both stores expected side by side, icons right",seen);
    for(const i of [0,1]) await inspect(stores.nth(i),"Store "+i,"outline");
    const region=v.locator("[data-question-id=second],[data-lg-dyn-id=second]").first();
    const band=await region.evaluate(e=>Array.from(e.querySelectorAll("*")).some(n=>{
      const [red,green,blue]=((globalThis as any).getComputedStyle(n).backgroundColor.match(/\d+/g)??[]).map(Number);
      return /@|email/i.test(n.textContent??"")&&green!>red!&&green!>=blue!&&blue!>175;
    }));
    expect.soft(band,"Get the app expected mint email band").toBe(true);
    const times=await region.evaluate(e=>Array.from(e.querySelectorAll("*")).flatMap(n=>{
      const s=(globalThis as any).getComputedStyle(n);
      return [s.animationDelay,s.transitionDelay].map(t=>Math.round(parseFloat(t)*1000));
    }));
    expect.soft(times,"step fills expected at 140, 400 and 700 ms").toEqual(expect.arrayContaining([140,400,700]));
  }
}
describe("piece 6",()=>{
 for(const width of [390,1280]) {
  trial("T429.2-15 order:189 saved shadow wins "+width,"part-button",width,async r=>{
    const nodes=["legacy","saved"].map(id=>{
      const b=go_on(id,id);
      b.props.dyn={button_style:{shadow:"soft"}};
      if(id==="saved") b.look={button:{"box.shadow.x":3,"box.shadow.y":7,"box.shadow.blur":11,"box.shadow.spread":2,"box.shadow.colour":"#123456"}};
      return b;
    });
    await replace(r,nodes);
    const v=await visit(r);
    const seen=await v.locator(button).evaluateAll(els=>els.map(e=>[(e as any).style.getPropertyPriority("box-shadow"),(globalThis as any).getComputedStyle(e).boxShadow]));
    check(seen.length===2 && seen[0]?.[1]?.includes("0px 3px 12px") && !seen[1]?.[0] && seen[1]?.[1]?.includes("3px 7px 11px 2px"),"Save shadow expected legacy soft then stored 3/7/11/2",seen);
  });
  trial("T429.2-17 S0:CHECKS-OUTLINE-AS-FILLED Checks "+width,"part-button",width,async r=>{
    for(const fill of ["fill","outline"]) {
      await r.s.send("PUT","/funnels/"+r.east.public_id+"/theme",{theme_json:{engine:"dyn",button_style:{fill},
        palette:{button_primary_text:"#FFFFFF",button_primary_bg:"#111111",brand_primary:"#111111",text_muted:"#FFFFFF",page_background:"#FFFFFF",card_background:"#FFFFFF"},
        button_defaults:{text_role:"text_muted"}}});
      const v=await visit(r);
      const x=await sample(v.locator(button));
      expect.soft(x.ink,"explicit white button ink").toBe("rgb(255, 255, 255)");
      const result=await r.s.send("GET","/dyn/check/section/"+r.sections.second+"?scope=quotes");
      const rows=result.findings.filter((f:Obj)=>f.rule==="text_readable" && f.theme_context?.includes("East"));
      check(rows.length,"Checks expected East verdict",result.findings);
      const warning=rows.some((f:Obj)=>f.level==="warning"&&/button/i.test(f.message));
      expect.soft(warning,fill+" Checks saw "+JSON.stringify(rows)+" expected warning only for exposed white on white "+JSON.stringify(x)).toBe(fill==="outline");
      await v.context().close();
    }
  });
  trial("T429.2-18 S0:OUTLINE-LABEL-BOX-CLEAR label and hover "+width,"part-button",width,async r=>{
    const nodes=["#1B3A5C","#1B3A5C04","#1B3A5C00"].map((colour,i)=>{
      const b=go_on("label"+i,"Label "+i);
      b.look={button_text:{"box.fill.colour":colour,...(i===0?{"state.hover.fill":"#1B3A5C00"}:{})}};
      return b;
    });
    await replace(r,nodes);
    await storedOutline(r);
    const v=await visit(r);
    for(const i of [0,1,2]) await inspect(v.locator(button).nth(i),"Outline label "+i+" expected contrast ≥4.5","unchanged");
  });
 }
});
for(const [idx,[id,entry,label]] of entries.entries()) describe("piece "+(7+idx),()=>{
 for(const width of [390,1280]) {
  trial(id+" "+label+" Save reload visitor "+width,entry,width,async r=>{
    await seed(r);
    const before=await read(r);
    const p=await edit(r,"second");
    await change(r,p,label);
    const side=p.locator(panel),frame=p.locator("#lg-studio-canvas-frame"),test=design(p,label);
    await test.shell(p.locator("[data-outline-current-section]:visible").first(),frame,side,
      side.locator("[data-insp-tab-btn]:visible"),side.getByText(label,{exact:true}).first());
    await test.measure({root:panel,fits:true},side.locator("[data-insp-control]:visible"),"data-insp-control");
    await press(p);
    await expect.poll(()=>read(r),{timeout:8000}).not.toEqual(before);
    await p.reload();
    const saved=await read(r);
    // A real copied section and a fork of the source variant must both retain the authored fields.
    const copy=await r.s.section("Copied "+label,structuredClone(saved));
    const copied=(await r.s.send("GET","/sections/"+copy)).content_json.components;
    expect.soft(copied,"copied parts expected saved "+label).toEqual(saved);
    await observe(r);
    const source=r.east.variants[0].public_id;
    const fork=await r.s.send("POST","/variants/"+source+"/fork",{});
    const version=fork.variant?.public_id??fork.public_id??fork.item?.public_id;
    check(version && version!==source,"Fork expected new A/B version",Object.keys(fork));
    const pages=await r.s.send("GET","/variants/"+version);
    const data=JSON.stringify(pages);
    check(data.includes(r.sections.second)||data.includes(JSON.stringify(saved)), "A/B expected retained section "+label,data.slice(0,220));
    expect.soft(await read(r),"source after fork").toEqual(saved);
  });
  for(const way of ["refused","lost","twice","stale"] as const) trial(id+" "+way+" "+width,entry,width,async r=>{
    await seed(r);
    let a!:Awaited<ReturnType<typeof answers>>;
    const p=await edit(r,"second",async page=>{
      a=await answers(r.s,page,(m,path)=>m==="PATCH"&&path.endsWith("/sections/"+r.sections.second));
    });
    const before=await read(r);
    await change(r,p,label);
    if(way==="stale") {
      const other=await edit(r,"second");
      await r.s.send("PATCH","/sections/"+r.sections.second,{headline_text:"Other window"});
      await other.reload();
    }
    a.way=way==="refused"||way==="lost"?way:"right";
    await press(p,way==="twice");
    if(way==="refused") {
      expect.soft(await read(r),"server refused expected unchanged").toEqual(before);
      expect.soft(await p.locator("body").innerText()).toContain("Not saved. Try again.");
      await press(p);
    }
    if(way==="lost"&&await p.locator("#lg-section-save").isEnabled()) await press(p);
    if(way==="stale") {
      const now=await r.s.send("GET","/sections/"+r.sections.second);
      expect(now.headline_text,"stale save must keep other edit").toBe("Other window");
      if(a.asked.some(x=>x.status===409||x.status===412)) {
        expect(await p.locator("#lg-section-save").isEnabled()).toBe(true);
        return;
      }
    }
    await expect.poll(()=>read(r),{timeout:8000}).not.toEqual(before);
    expect(a.asked.filter(x=>x.status>=200&&x.status<300).length,"Save expected one accepted write").toBe(1);
    await observe(r);
  });
 }
});
