// T309 inline fixture, including its real after-answer and unit switch. T334's
// Choice and Toast are two inspector views of that same question.
import { afterAll, beforeAll, describe } from "vitest";
import { Row, setup, type View } from "./helpers/dyn-t309-table";
import { world, type World, type Obj } from "./helpers/dyn-t226-page";
import { editor, tab, text, visitor } from "./helpers/t41-stage";
import { expose, pick } from "./helpers/dyn-t334-page";
import { settle } from "./helpers/dyn-t247-pieces";
import { record, screen, widths } from "./helpers/dyn-t425-report";

const toast = "answer-toast";
const before = (v: View) => v.part.y - v.above.y - v.above.h;
const after = (v: View) => v.below.y - v.part.y - v.part.h;
const geometry = (v: View) => [before(v), after(v), v.part.x - v.above.x, v.part.w,
  v.below.x - v.part.x - v.part.w, v.below.y - v.part.y, v.below.w];
const paired = ({part:a, below:b}: View) => a.x + a.w <= b.x + 1 &&
  Math.min(a.y+a.h,b.y+b.h) > Math.max(a.y,b.y) && b.w > 0;

for (const [index,width] of widths.entries()) describe("piece " + (index + 1), () => {
  let w: World, f: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    w = await world(["part-answer-toast"]);
    f = await setup(w, toast);
  }, 90000);
  afterAll(async () => { await w?.close(); }, 30000);
  const inspect = (options: Obj, run: (r: Row, issue: (id:number, seen:unknown, expected:string)=>void)=>Promise<void>) =>
    screen(width, async log => {
      const p = await editor(w.s,width);
      const r = new Row(w, toast, {
        task:"T425", name:"Answer toast", slug:"position", parts:[toast], keepToastPosition:true,
        prepare(_,body) {
          const parts = body.content_json.components;
          parts[1].props.dyn.answer_toast = { position:"inline", ...options };
          parts.splice(2,0,text("sentence","Here is the text after the answer."));
        }, run: async () => {}
      }, f,p);
      try {
        await r.start();
        await run(r, (id,seen,expected) => record(log,id,"1 m with " + JSON.stringify(options),seen,expected));
      } finally { await p.context().close(); }
    });

  screen(width,async log=>{
    const counts:number[]=[];
    for(const layout of ["row","grid"]) {
      const body=structuredClone(f.clean);
      const question=body.content_json.components[1];
      delete question.props.dyn.choice_units;
      delete question.props.dyn.after_answer;
      question.choices=[1,2,3,4].map(n=>({label:String(n),value:"option_"+n,analytics_id:"option_"+n}));
      question.look={answer_list:{"place.layout":layout,"place.layout@phone":layout}};
      await w.s.send("PATCH",f.path,body);
      const v=await visitor(w.s,f.slug,width,{still:true});
      try {
        const positions=await Promise.all(["1","2","3","4"].map(async label=>{
          const choice=v.locator(".lg-card-grid:visible,.lg-answer-group:visible").getByText(label,{exact:true}).first();
          const box=await choice.boundingBox({timeout:3500});
          if(!box)throw Error(layout+" → "+label+" absent → expected four visible answers");
          return box.y;
        }));
        counts.push(positions.filter(y=>Math.abs(y-positions[0]!)<2).length);
      } finally { await v.context().close(); }
    }
    if(counts[0]===counts[1])record(log,11,"Row then Grid, answers in first line",counts,"different layouts");
  })(11,"T425.1-11 P06:CRA-132 answer tracks");

  const readout = inspect({look:"outline", corners:"square"}, async (r,issue) => {
    const p = r.p;
    const labels = async (part:string) => {
      const out: string[] = [];
      for (const key of [part===toast ? "style/look" : "message-look","corners"]) {
        const control = p.locator(`[data-insp-entry="part-${part}"] [data-insp-control$="/${key}"]`).first();
        if (!await control.count()) { out.push(""); continue; }
        await expose(p, control);
        out.push(await control.evaluate((el:any) => {
          const selected = [...el.querySelectorAll("option:checked,[aria-pressed=true],[aria-checked=true]")].map((e:any)=>e.innerText ?? e.textContent);
          const copy = el.cloneNode(true);
          copy.querySelectorAll("select,button,[role=radio]").forEach((e:any)=>e.remove());
          return [copy.textContent,...selected].join(" ").trim();
        }));
      }
      return out;
    };
    const local = await labels(toast);
    await pick(p,"part-choice",f.q);
    await tab(p,"Content"); await settle(p);
    const defaults = await labels("choice");
    for (const i of [0,1]) {
      if (!local[i] || (defaults[i] && (!/theme|default|funnel/i.test(defaults[i]!) ||
          !/this|override|only|local|question/i.test(local[i]!))))
        issue(18,{local,defaults},"one editor or distinguish theme defaults from this question on both settings");
    }
    const v = await visitor(w.s,f.slug,width);
    try {
      await v.getByText("1 m",{exact:true}).filter({visible:true}).first().click();
      const box = v.locator("[data-r6-toast]:visible").first();
      await box.waitFor({timeout:3500});
      const style = await box.evaluate((e:any) => {
        const c=e.ownerDocument.defaultView.getComputedStyle(e);
        return [c.borderTopWidth,c.borderRadius,c.backgroundColor];
      });
      if (!/outline/i.test(defaults[0]!) || !/this|override|question|answer toast|local/i.test(defaults[0]!) ||
        !/square/i.test(defaults[1]!) || !parseFloat(style[0]!) || style[1]!=="4px")
        issue(19,{defaults,style},"Choice shows Outline and Square from this answer toast, as drawn");
    } finally { await v.context().close(); }
  });
  readout(18,"T425.2-18 S0:ANSWER-MESSAGE-TWO-PLACES");
  readout(19,"T425.2-19 S0:CHOICE-TOAST-SHOWS-THEME");

  inspect({},async (r,issue) => {
    const [a,b] = await Promise.all([r.canvas(width),r.visit(width)]);
    const gap = width===390 ? 12 : 18;
    if ([a,b].some(v=>Math.abs(before(v)-gap)>1))
      issue(20,[before(a),before(b)],gap+"px above in canvas and visitor");
  })(20,"T425.2-20 S0:TOAST-GAP-CANVAS");

  inspect({beside_next:true, leave:"fade_out", stays_s:0.8}, async (r,issue) => {
    const v = await visitor(w.s,r.f.slug,width);
    try {
      v.setDefaultTimeout(3500);
      const next = v.locator('[data-question-id="sentence"],[data-lg-dyn-id="sentence"]').first();
      const size = () => next.evaluate((e:any)=>[e.getBoundingClientRect().width,e.ownerDocument.defaultView.getComputedStyle(e).maxWidth] as const);
      const original = await size();
      await v.getByText("1 m",{exact:true}).filter({visible:true}).first().click();
      const shown = v.locator("[data-r6-toast]:visible");
      await shown.first().waitFor();
      const during = await size();
      const second = v.getByText("2 m",{exact:true}).filter({visible:true}).first();
      await v.waitForFunction(()=>[...(globalThis as any).document.querySelectorAll("[data-r6-toast]")].some((el:any)=>el.getAnimations().some((a:any)=>a.animationName?.includes("fade_out"))));
      await second.evaluate((e:any)=>e.click());
      await shown.filter({hasText:"2 m"}).first().waitFor();
      await shown.first().waitFor({state:"hidden"});
      const restored = await size();
      if (during[0]>=original[0] || Math.abs(original[0]-restored[0])>1 || restored[1]!==original[1])
        issue(21,{original,during,restored},"2 m during Fade out then Text returns to its original width");
    } finally { await v.context().close(); }
  })(21,"T425.2-21 S0:TOAST-FADE-NARROW");

  inspect({beside_next:true,width:"full"}, async (r,issue) => {
    const [a,b] = await Promise.all([r.canvas(width),r.visit(width)]);
    if (![a,b].every(paired)) issue(22,[geometry(a),geometry(b)],"Full width shares one row with Text on both pages");
  })(22,"T425.2-22 S0:TOAST-FULL-BESIDE");

  inspect({pull_up:"lg",space:"none"}, async (r,issue) => {
    const [a,b] = await Promise.all([r.canvas(width),r.visit(width)]);
    if ([a,b].some(v=>before(v)>=0 || Math.abs(after(v))>1))
      issue(23,[geometry(a),geometry(b)],"overlap above and zero gap below");
  })(23,"T425.2-23 S0:TOAST-OVERLAP-NO-SPACE");

  inspect({position:"top"}, async (r,issue) => {
    const v = await visitor(w.s,r.f.slug,width);
    try {
      await v.getByText("1 m",{exact:true}).filter({visible:true}).first().click();
      const message = v.locator("[data-r6-toast]:visible").first();
      await message.waitFor({timeout:3500}); await settle(v);
      const bar = await v.locator(".lg-frame-progress:visible,.lg-progress:visible,[role=progressbar]:visible").first().boundingBox({timeout:3500});
      const box = await message.boundingBox();
      if (!bar || !box || (box.x<bar.x+bar.width && bar.x<box.x+box.width && box.y<bar.y+bar.height && bar.y<box.y+box.height))
        issue(24,{box,bar},"top message clear of visible progress");
    } finally { await v.context().close(); }
  })(24,"T425.2-24 S0:TOP-MESSAGE-COVERS-PROGRESS");

  screen(width,async log => {
    for (const extra of [{pull_up:"lg"},{space:"xl"}]) {
      const p = await editor(w.s,width);
      try {
        const r = new Row(w,toast,{task:"T425",name:"Beside",slug:"position",parts:[toast],keepToastPosition:true,
          prepare(_,body) {
            const parts=body.content_json.components;
            parts[1].props.dyn.answer_toast={position:"inline",beside_next:true,...extra};
            parts.splice(2,0,text("sentence","Here is the text after the answer."));
          },run:async()=>{}},f,p);
        await r.start();
        const [a,b]=await Promise.all([r.canvas(width),r.visit(width)]);
        const x=geometry(a), y=geometry(b);
        if (!paired(a) || !paired(b) || x.some((n,i)=>Math.abs(n-y[i]!)>1))
          record(log,25,"1 m beside Text "+JSON.stringify(extra),{x,y},"same toast and Text offsets and widths");
      } catch(e) { record(log,25,JSON.stringify(extra),String(e),"both drawings"); }
      finally { await p.context().close(); }
    }
  })(25,"T425.2-25 S0:TOAST-BESIDE-CANVAS");
});
