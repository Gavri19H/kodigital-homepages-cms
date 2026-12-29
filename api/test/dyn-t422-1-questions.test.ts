import { groupLook } from "./helpers/dyn-t422-settings";
import { canvas, type Frame, type Tab } from "./helpers/t41-stage";
import { bodyOf } from "./helpers/dyn-t337-save";
import { design, piece, type Panel } from "./helpers/dyn-t422-panel";
import { calendar, current, field, group, limits, media, readLimit, setLimit, skip, yesDefault, yesPath } from "./helpers/dyn-t422-settings";
import { check, record, type Issues } from "./helpers/dyn-t422-cases";
import { resolveDateBound } from "../src/public/leadgen/components/content-schema";

async function icons(r:Panel,out:Issues) {
  const path="content/icon-on-each-answer";
  const none=async()=>{
    const selected=await current(r,path);
    const details=await r.root.locator("[data-binary-fields]:visible").allInnerTexts();
    check(out,"Open Answer icons with None",[selected,details],"None with no detail boxes",selected==="None"&&!details.length);
  };
  await none();
  await r.chooseAt(path,"Emoji");
  const rows=await media(r);
  const input=await rows.first().locator("[data-binary-emoji]").boundingBox();
  const legend=await rows.last().locator("legend").boundingBox();
  const gap=input&&legend?legend.y-input.y-input.height:-1;
  check(out,"Select Emoji and read gap to No",gap,"9 px and two Emoji inputs",Math.abs(gap-9)<=1 && await rows.locator("[data-binary-emoji]:visible").count()===2);
  await design(r.p,"answer-icons",out);
  await r.chooseAt(path,"None");
  await none();
}
async function alignment(r:Panel,out:Issues) {
  const row=await field(r,"style/alignment");
  const text=await row.innerText();
  check(out,"Read Style beside Centre",text,"Part alignment",/\bPart alignment\b/i.test(text));
}
async function paint(p:Frame|Tab) {
  const yes=p.locator("button,label,[role=radio]").filter({hasText:/^\s*Yes\s*$/,visible:true}).first();
  return yes.evaluate((e:any)=>{
    const s=e.ownerDocument.defaultView.getComputedStyle(e);
    const bg=s.backgroundColor, border=parseFloat(s.borderTopWidth)>0 && s.borderTopStyle!=="none" && s.borderTopColor!==bg;
    const blank=["rgba(0, 0, 0, 0)","rgb(255, 255, 255)","transparent"].includes(bg);
    return {bg,edge:s.borderTop,shadow:s.boxShadow,look:blank?(border||s.boxShadow!=="none"?"Outline":"Text link"):"Filled"};
  });
}
async function fill(r:Panel,out:Issues) {
  const label=await current(r,yesPath);
  const test=async(at:string,p:Frame|Tab)=>{
    const draw=await paint(p);
    check(out,"Read Yes Look against "+at,[label,draw],draw.look,label===draw.look);
  };
  await record(out,"Draw canvas",async()=>test("canvas",await canvas(r.p,r.size)));
  await record(out,"Visit Yes / No",async()=>r.visitPublic(p=>test("visitor",p)));
}
piece(6,"yes-no",yesDefault,[[12,fill],[11,alignment],[1,icons]]);

async function relative(r:Panel,out:Issues) {
  const read=async(min:string,max:string)=>{
    for(const [key,want] of [["min",min],["max",max]] as const) {
      const seen=await readLimit(r,key);
      check(out,"Open "+key,seen,want,seen.split(" ").includes(want));
    }
  };
  await read("-1200m","-216m");
  await design(r.p,"stored-date",out);
  // Make Save available without touching either limit.
  await r.chooseAt("style/look","Calendar on the page");
  const sent=await r.hit(), c=bodyOf(await r.f.read());
  check(out,"Save untouched bounds",[sent,c.props.min,c.props.max],"one stored calendar with -1200m and -216m",
    c.props.dyn?.date_look?.look==="calendar_on_page" && c.props.min==="-1200m" && c.props.max==="-216m");
  await r.reload();await read("-1200m","-216m");
  await r.visitPublic(async v=>{
    // presets.ts renders only literal ISO attributes. config-dto resolves relative limits.
    const config=JSON.parse(await v.locator("#lg-config").textContent()??"{}");
    const bounds=config.sections.flatMap((section:any)=>section.components)
      .find((part:any)=>part.question_id===c.question_id)?.client_validation;
    const today=new Date().toISOString().slice(0,10);
    for(const k of ["min","max"] as const){
      const want=resolveDateBound(c.props[k],today),got=bounds?.[k];
      check(out,"Visit stored "+k,got,String(want),got===want);
    }
  });
  await setLimit(r,"max","+1m"); await setLimit(r,"min","-37w"); await r.hit();
  await r.reload();await read("-37w","+1m");
  for(const key of ["min","max"]) {
    await setLimit(r,key,"abc");
    const box=r.root.locator('[data-inspector-vprop="'+key+'"]:visible');
    const seen=await box.evaluate((e:any)=>{
      const b=e.getBoundingClientRect(),note=e.parentElement.querySelector("[role=alert]");
      return {gap:b.top-e.previousElementSibling.getBoundingClientRect().bottom,
        red:e.ownerDocument.defaultView.getComputedStyle(e).borderTopColor,
        reason:note && note.getBoundingClientRect().top>=b.bottom && note.innerText};
    });
    check(out,"Type abc in "+key,seen,"3 px or more, red box with reason below",
      seen.gap>=3 && seen.red==="rgb(192, 57, 43)" && /[+-][0-9]+[dwm]/.test(seen.reason));
    await setLimit(r,key,key==="min"?"-37w":"+1m");
    check(out,"Correct "+key,await box.getAttribute("aria-invalid"),"error cleared",
      !await r.root.locator("[data-bound-error]:visible").count());
  }
}
piece(7,"date",limits.prepare,[[10,relative]]);
async function event(r:Panel,out:Issues) {
  await calendar.set(r,true);
  await design(r.p,"calendar",out);
  await r.hit();
  const stored=bodyOf(await r.f.read());
  check(out,"Save 4 months",stored.props.dyn?.date_look,"inline calendar, 4 months and skip",calendar.kept(stored));
  await r.reload();
  check(out,"Reopen calendar",await current(r,"style/look"),"calendar with 4 months",await calendar.shown(r));
  await r.visitPublic(async v=>{
    const date=resolveDateBound("+4m",new Date().toISOString().slice(0,10));
    const days=v.locator(".l1-date-days button:visible");
    const selected=await days.evaluateAll((es:any[])=>es.filter(e=>e.ariaPressed==="true").map(e=>e.ariaLabel));
    const input=v.locator("input[type=date]").first();
    const value=await input.inputValue();
    check(out,"Open event month",[selected,value],String(date),await days.count()>=28 && selected.join()===date && value===date);
    const step=v.getByText(skip,{exact:true}).filter({visible:true});
    await step.click();
    check(out,"Press "+skip,await input.inputValue(),"no date",await input.inputValue()==="");
    const day=days.nth(2); await day.click();
    check(out,"Pick another date",await input.inputValue(),"the selected day",await input.inputValue()===await day.getAttribute("aria-label"));
  });
}
piece(8,"date",undefined,[[8,event]]);

async function drawnGroup(r:Panel,out:Issues,look:string,line:boolean) {
  await r.visitPublic(async v=>{
    const at=v.locator("[data-l1-group-look]").first();
    const got=await at.getAttribute("data-l1-group-look");
    check(out,"Visit "+look,got,look,got===look);
    if(r.part==="contact") {
      const draw=await at.evaluate((e:any)=>{
        const i=e.querySelector("input:not([type=hidden])"), s=e.ownerDocument.defaultView.getComputedStyle(i);
        return {inside:!!e.querySelector(".l1-contact-inside"),under:i.classList.contains("l1-contact-underline") && s.borderBottomWidth==="1px"&&s.borderTopWidth==="0px"};
      });
      check(out,"Draw contact "+look,draw,look,draw.inside===(look==="labels_inside") && draw.under===(look==="underline"));
      return;
    }
    const q=at.locator(".lg-qgrid-q:visible");
    const [a,b]=await q.evaluateAll((es:any[])=>es.map(e=>{
      const s=e.ownerDocument.defaultView.getComputedStyle(e), box=e.getBoundingClientRect();
      const label=e.querySelector(".lg-label")?.getBoundingClientRect(),input=e.querySelector("button,label.lg-btn,[data-lg-question]")?.getBoundingClientRect();
      return {x:box.left,y:box.top,edge:parseFloat(s.borderTopWidth)+parseFloat(s.borderLeftWidth),left:label&&input&&label.right<=input.left+1};
    }));
    const pair=look==="two_per_row" && await at.evaluate((e:any)=>e.clientWidth>=28*parseFloat(e.ownerDocument.defaultView.getComputedStyle(e.ownerDocument.documentElement).fontSize));
    check(out,"Draw group "+look,[a,b],pair?"two side by side":"stacked questions",!!a && !!b && (pair?Math.abs(a.y-b.y)<2&&a.x<b.x:a.y<b.y));
    check(out,"Draw separator",[a,b],line?"line before second only":"no line",!!a && !!b && !a.edge && (line?b.edge===1:!b.edge));
    if(look!=="two_per_row")check(out,"Read label position",a,look,!!a && a.left===(look==="label_left_right"));
  });
}
for(const contact of [false,true]){
  const g=group(contact);
  piece(contact?10:9,g.part,g.prepare,[[7,async(r,out)=>{
    const styles=contact?[["Labels inside","labels_inside"],["Labels above","label_above"],["Underline","underline"]]:
      [["Label above","label_above"],["Label left, answer right","label_left_right"],["2 per row","two_per_row"]];
    for(const [i,[name,key]] of styles.entries()) await record(out,"Pick "+name,async()=>{
      if(i===1){await r.chooseAt("style/look",name!);await r.hit();}
      if(i===2){await g.set(r,true);await r.hit();}
      const seen=await current(r,"style/look");
      const stored=groupLook(bodyOf(await r.f.read()));
      check(out,"Reload "+name,[seen,stored],name!,stored===key && (seen===name||seen===name!.split(",")[0]));
      await drawnGroup(r,out,key!,!contact&&i===2);
    });
  }]]);
}
