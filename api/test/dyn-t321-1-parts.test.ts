import { describe, it, afterAll } from "vitest";
import type { Tab } from "./helpers/t39-stage";
import { area, lab, sweepParts, views, unfoldAll, inventory, show, nodeFor, next, ready, selectPart } from "./helpers/dyn-t239";
import { openAt, settle } from "./helpers/dyn-t239-pieces";
import { editSection } from "./helpers/t39-stage";
import { report, title, widths } from "./helpers/dyn-t321-cases";
import { readPanel, type Findings } from "./helpers/dyn-t321-panel";
import { world, go, headline, GONE } from "./dyn-t230-page";

// T239 groups neighbouring parts on one page. Read every tab once and assert each
// contract separately, including when the runner selects just one case by name.
let piece = 0;
for (const width of widths) for (let i=0; i<sweepParts.length; i+=8) {
  const group = sweepParts.slice(i,i+8);
  describe("piece "+(++piece),()=>{
    const room = lab();
    const checks = [2,3,4,9,11];
    if (group.some(x=>views.includes(x))) checks.push(10);
    if (group.includes("part-button")) checks.push(6);
    if (group.includes("part-card")) checks.push(12);
    if (group.includes("part-text")) checks.push(13);
    if (group.some(x=>["part-card","part-choice","part-picture-answers","Section"].includes(x))) checks.push(1,5);
    let previous: Tab | undefined;
    afterAll(async()=>{await previous?.context().close()});
    for (const part of group) {
      let reading: Promise<Findings> | undefined;
      async function read() {
        const issues:Findings = new Map(checks.map(n=>[n,[]]));
        try {
          previous = await room.pick(width,part,undefined,previous);
          await readPanel(previous,part,issues);
          if(part==="part-choice") {
            await show(previous,"Style");await unfoldAll(previous);
            const caption=area(previous).locator('[data-insp-control$="/exact-card-height"] .form-label:visible');
            if(!(await caption.allInnerTexts()).some(x=>x.trim()==="Card height"))
              issues.get(11)!.push("expected Card height on the custom number");
          }
          if(["part-ring-loader","part-line-chart","part-scale","part-rating","part-addon-offer"].includes(part)) {
            const options=area(previous).locator("option");
            const long=await options.evaluateAll(list=>list.flatMap(o=>{
              const item:any=o;
              if(!/ready:/.test(item.value) && item.text!=="Blend start and end") return [];
              return item.label.trim().split(/\s+/).length>3?[item.label]:[];
            }));
            for(const word of long) issues.get(9)!.push("expected ≤3 words, saw "+word);
          }
        } catch(e) {
          await previous?.context().close().catch(()=>{});
          previous = undefined;
          for (const failures of issues.values()) failures.push("expected readable tabs, saw "+String(e).split("\n")[0]);
        }
        return issues;
      }
      for (const n of checks) {
        if (n===10 && !views.includes(part) || n===6 && part!=="part-button" ||
            n===12 && part!=="part-card" || n===13 && part!=="part-text" ||
            (n===1 || n===5) && !["part-card","part-choice","part-picture-answers","Section"].includes(part)) continue;
        it(title(n,part,width),async()=>{
          const seen = await (reading ??= read());
          report("Picked "+part+" and opened all tabs",seen.get(n)!);
        },60000);
      }
    }
  });
}

for (const width of widths) describe("piece "+(++piece),()=>{
  const room=lab();
  for (const key of ["screen","popup"] as const) {
    it(title(8,"Button deleted "+key,width),async()=>{
      const w = await world(width,{headline:"Tell us about you",straight:true,pick:"go",
        parts:[headline({bind:"section_headline"}),go({button_action:{do:key==="screen"?"go_to":"popup_open",[key]:GONE}})]});
      try {
        await unfoldAll(w.p);
        const note=area(w.p).locator("[data-l4-list-note]").filter({visible:true}).first();
        await note.filter({hasText:/no longer exists|Deleted\./i}).waitFor();
        const seen=await note.innerText();
        const titles=await area(w.p).locator("[title]").evaluateAll((els:any[])=>els.map(x=>x.title as string));
        const cut=(await inventory(w.p)).some(x=>x.word.includes("Deleted.") && x.cut);
        report("Pressed Button Action",seen.trim()==="Deleted. Choose another." && !cut && titles.some(t=>t.includes(GONE))?[]:
          ["saw "+seen+" titles "+titles.join(", ")+" expected one line Deleted. Choose another. and title "+GONE]);
      } finally { await w.close(); }
    },60000);
  }
  it(title(8,"Progress bar Older types",width),async()=>{
    const w=await world(width,{headline:"Tell us about you",straight:true,pick:"bar",
      parts:[headline({bind:"section_headline"}),go(),{type:"ProgressBar",question_id:"bar",props:{mode:"percent"}}]});
    try {
      await unfoldAll(w.p);
      const box=area(w.p).locator('[data-insp-control$="/older-types-and-what-each-holds"]');
      const pairs = await box.evaluate((e:any)=>{
        const rows=[...e.querySelectorAll("tr,li,dt,[role=row],div")].filter(x=>x.offsetHeight && x.children.length===2 && !x.querySelector("tr,li,div"));
        return {text:e.innerText,headers:!!e.querySelector("thead,th[scope=col]"),pairs:rows.map(x=>{
          const [a,b]=[...x.children].map(c=>c.getBoundingClientRect());
          return a.right<=b.left+1 && Math.abs(a.top-b.top)<3;
        })};
      });
      report("Picked Progress bar",pairs.text.includes("Older types") && !pairs.headers && pairs.pairs.length>1 && pairs.pairs.every(Boolean)?[]:
        ["expected Older types name left, value right, saw "+JSON.stringify(pairs)]);
    } finally {await w.close()}
  },60000);
  it(title(7,"no timers",width),async()=>{
    const timer=nodeFor("part-timer");
    const id=await room.s.section("Timer",[timer,next()],{activity:"Sample",vertical:"Sample"});
    const p=await openAt(room.s,editSection(id,room.ids.quote),width,ready,async page=>{
      await page.route("**/dyn/l1/variables?*",async route=>{
        const url=new URL(route.request().url());
        const response=await room.s.ask(url.pathname+url.search,{method:"GET"});
        if(!response.ok) throw Error("Read timers: "+response.status);
        const data=await response.json() as {settings:Record<string,unknown>};
        await route.fulfill({json:{...data,settings:{...data.settings,timers:[]}}});
      });
    });
    try {
      await selectPart(p,"part-timer",timer.question_id);
      await show(p,"Content"); await unfoldAll(p);
      const box=area(p).locator('[data-insp-control$="/timer-from-funnel-values"] select[data-insp-input]');
      // A stored timer ID adds a second (unavailable) option. Short lists become a bar.
      await area(p).getByText("Add one in Logic › Variables.",{exact:true}).waitFor();
      await box.locator("option").filter({hasText:/Pick a timer|No timers|Could not load/}).first().waitFor({state:"attached"});
      const choices=await box.locator("option").allTextContents();
      const note=area(p).getByText("Add one in Logic › Variables.",{exact:true}).filter({visible:true});
      const link=area(p).locator("a[data-insp-timer-values]:visible").first();
      const place=(await link.innerText()).trim();
      report("New timer",place==="Logic › Variables"?[]:["expected Logic › Variables, saw "+place]);
      report("Picked Timer",choices.includes("Pick a timer") && (await box.isVisible() || await area(p).getByText("Pick a timer",{exact:true}).filter({visible:true}).count()>0) && await note.count()===1?[]:
        ["expected Pick a timer and separate Add one in Logic › Variables. saw "+choices+" "+await area(p).innerText()]);
    } finally { await p.context().close(); }
  },60000);

  for (const id of [14,15]) it(title(id,"Choice More and Answer message",width),async()=>{
    const c=nodeFor("part-choice");
    if(id===15) c.props.dyn.after_answer={then:"message_move",delay_ms:1700,messages:{[c.choices[0].value]:{text:"Thank you"}}};
    c.choices.forEach((x:{analytics_id?:string},i:number)=>{x.analytics_id ||= "answer_"+(i+1)});
    const sec=await room.s.section("Older answers",[c,next()],{activity:"Sample",vertical:"Sample"});
    // The editor opens the section from the HTML. Seed the older record before that read.
    if(id===14) room.s.db.prepare(`UPDATE leadgen_sections
      SET content_json=json_set(content_json,'$.components[0].choices',json(?)) WHERE public_id=?`)
      .run(JSON.stringify(c.choices.map(({analytics_id,...answer}:Record<string,unknown>)=>answer)),sec);
    const p=await openAt(room.s,editSection(sec,room.ids.quote),width,ready);
    try {
      await selectPart(p,"part-choice",c.question_id);
      await show(p,"Content"); await unfoldAll(p); await settle(p);
      if (id===14) {
        const boxes=await area(p).locator("[data-choice-field=analytics_id]").filter({visible:true})
          .evaluateAll((xs:any[])=>xs.map(x=>({value:x.value,placeholder:x.placeholder})));
        report("Opened older answers’ More",boxes.length && boxes.every(x=>!x.value && !/auto/i.test(x.placeholder))?[]:
          ["expected empty Analytics IDs without an automatic label promise, saw "+JSON.stringify(boxes)]);
      } else {
        const m=area(p).locator('[data-m07="per-answer"]').filter({visible:true}).first();
        const boxes=await m.locator("[data-m07-message]").filter({visible:true}).evaluateAll((xs:any[])=>xs.map(x=>String(x.placeholder)));
        const words=await m.innerText();
        const above=await m.evaluate((e:any)=>e.innerText.split(e.querySelector("[data-m07-answer]")?.innerText || "\n")[0]);
        report("Opened Answer message",boxes.length===c.choices.length && boxes.every(x=>x==="Optional") &&
          (words.match(/Nice,\s*\{first name\}!/gi)||[]).length===1 && /Nice,/i.test(above)?[]:
          ["expected one example above Optional boxes, saw "+words+" "+JSON.stringify(boxes)]);
      }
    } finally {await p.context().close()}
  },60000);
});
