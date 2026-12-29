import { expect, it } from "vitest";
import { all, special, table, windowPart, shard, ONLY, withRows, interactions, type Setting, type Row, type Scene, type Box } from "./helpers/dyn-t309-table";
import { byName, check, line, pressAndHear, settle } from "./helpers/dyn-t247-pieces";
import { type Obj } from "./helpers/dyn-t226-page";

const lifts = "card group columns grid slides foldout sticky contact reviews loading-steps ring-loader line-chart bars-chart cycle scale rating timer in-page-progress scratch plan-stages story get-app".split(" ").concat(special);
const adjusts = all.filter(k=>!["headline","subheadline","text","table","cycle"].includes(k));
if (shard.index===0) it("T309.1 59 parts (26 + 33), T309.2 54 parts", () => {
  expect([all.length,new Set(all).size,new Set(lifts).size,all.filter(k=>!lifts.includes(k)).length,adjusts.length]).toEqual([59,59,26,33,54]);
});

function compare(base: Scene, now: Scene, label: string, test: (where:string, a:Box, b:Box)=>boolean) {
  for (const [where,v] of Object.entries(now)) {
    const a = base[where]!;
    check(test(where,a.part,v.part), where+" wanted "+label, {before:a,after:v});
  }
}
const near = (n:number,m:number) => Math.abs(n-m)<1;
const same = (a:Box,b:Box) => near(a.x,b.x)&&near(a.y,b.y)&&near(a.w,b.w)&&near(a.h,b.h);
function restored(base:Scene, now:Scene) {
  compare(base,now,"original place and neighbour gaps",(k,a,b)=>near(a.x,b.x)&&near(a.y,b.y)&&near(a.w,b.w)&&
    same(base[k]!.above,now[k]!.above)&&near(base[k]!.below.y-a.h,now[k]!.below.y-b.h)&&near(base[k]!.below.x,now[k]!.below.x));
}
function store(data:Obj, key:RegExp) {
  const out:Obj={};
  function walk(o:Obj,path:string) {
    for (const [k,v] of Object.entries(o)) {
      if (key.test(k)) out[path+k]=v;
      else if(v&&typeof v==="object") walk(v as Obj,path+k+".");
    }
  }
  walk(data,"");
  return out;
}
const picked = async (r:Row) => r.control.locator('button[aria-pressed=true],button[aria-checked=true],button.active,button.btn-primary,button.is-active').filter({visible:true}).allInnerTexts();
const overlapKey = /pull_?up|overlap/i;
async function failedSaves(r:Row) {
  const {replies,p} = r;
  replies.way = "refused";
  const refused = await pressAndHear(p,r.saveButton,r.mine,p.locator('#lg-section-error,[role=alert]').filter({visible:true}).first());
  check(!refused && !await line(p,"Saved.").count() && !Object.keys(store(await r.f.read(),overlapKey)).length,
    "a refusal leaves the store alone",refused);
  replies.way = "lost";
  const lost = await pressAndHear(p,r.saveButton,r.mine,line(p,"Save not confirmed. Try again."));
  check(!lost && Object.keys(store(await r.f.read(),overlapKey)).length===1,"stored despite lost answer",lost);
  check(replies.asked.length===2,"one attempt each",replies.asked);
}

async function overlap(r:Row) {
  if (!lifts.includes(r.part)) {
    const present = await r.control.allInnerTexts();
    const visitors = async ():Promise<Scene> => {
      const [a,b] = await Promise.all([r.visit(390),r.visit(1280)]);
      return {"visitor 390":a,"visitor 1280":b};
    };
    const before = await visitors();
    const old = structuredClone(r.f.clean);
    ((old.content_json.components[1].props ??= {}).dyn ??= {}).pull_up = {step:"md"};
    // Same visitor URL with and without a pre-existing value, before any control is pressed.
    r.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(old.content_json),r.f.id);
    check(Object.keys(store(await r.f.read(),overlapKey)).length===1,"one old overlap",await r.f.read());
    restored(before,await visitors());
    check(!present.length,"Overlap above absent",present);
    return;
  }
  const first = await r.scene();
  let previous = first;
  for (const choice of ["Small","Medium","Large","None"] as const) {
    await r.press(choice);
    const confirmStored = choice==="Small" && r.part==="card";
    if (confirmStored) await failedSaves(r);
    const reload = choice==="Large"||choice==="None";
    const values = store(await r.save(!reload, confirmStored),overlapKey);
    const tokens = Object.values(values).map(v=>v.step??v);
    const step = {Small:"sm",Medium:"md",Large:"lg",None:""}[choice];
    check(step ? tokens.length===1 && tokens[0]===step : !tokens.length, choice+" stored once or cleared",values);
    if (reload) await r.reload();
    const got = await picked(r);
    check(got.length===1&&got[0]===choice,"picked "+choice,got);
    const now = await r.scene(choice==="Large" && r.part==="columns");
    if(choice==="None") restored(first,now);
    else compare(previous,now,choice+" higher and in front",(k,a,b)=>{
      const v=now[k]!;
      if (windowPart(r.part)) return b.y<a.y-1 && v.inside.every((box,i)=>{
        const old=previous[k]!.inside[i];
        return old && near(box.y-old.y,b.y-a.y);
      });
      return b.y<a.y-1 && v.front && (choice!=="Large" || b.y<v.above.y+v.above.h-1);
    });
    previous=now;
  }
}
const moveKey = /^(nudge|offset)(_[xy])?$/i;
function oneMove(saved:Obj,x:number,y:number) {
  const values = store(saved,moveKey), paths = Object.keys(values);
  const owners = new Set(paths.map(k=>k.replace(/_[xy]$/,"")));
  const pair = values[[...owners][0]!] ?? {};
  const dx = pair.x ?? values[paths.find(k=>k.endsWith("_x"))!] ?? 0;
  const dy = pair.y ?? values[paths.find(k=>k.endsWith("_y"))!] ?? 0;
  check(owners.size===1 && dx===x && dy===y,"one stored move "+x+","+y,values);
}
async function note(r:Row) {
  const text = (await r.control.innerText()).split("Reset").at(-1)!.trim();
  return text.replace(/\s+/g," ");
}
async function adjust(r:Row) {
  const first = await r.scene();
  const wrong:string[] = [];
  const phones=special.includes(r.part);
  const moved = (now:Scene,x:number,y:number) => compare(first,now,`move ${x},${y} on ${special.includes(r.part)?"both":"Desktop only"}`,(k,a,b)=>{
    const moves = k.endsWith("1280")||phones;
    return near(b.x-a.x,moves?x:0)&&near(b.y-a.y,moves?y:0);
  });
  for (const [button,x,y] of [["→",4,0],["→",8,0],["↓",8,4]] as const) {
    await r.press(button);
    const said = await note(r);
    // 3609e70f5 (T309) supersedes T115's Offset line. Check both the caption
    // and the actual phone geometry independently (moved below).
    if (said !== `${x}px across, ${y}px down · ${phones ? "Phones too" : "Desktop only"}`)
      wrong.push(`wanted ${x} px across, ${y} px down, phones ${phones?"too":"unchanged"}, saw ${JSON.stringify(said)}`);
    oneMove(await r.save(!y),x,y);
    if (y) {
      await r.reload();
      check(await note(r)===said,"line after reload "+said,await note(r));
    }
    moved(await r.scene(y===4 && r.part==="button"),x,y);
  }
  for (let i=3;i<=13;i++) {
    const right = await byName(r.control,"→");
    if (i<13 || await right.isEnabled()) {
      check(await right.isEnabled(),"press "+i+" enabled",await note(r));
      await right.click();
      if (i>=11) await settle(r.p);
    }
    if (i>=11) {
      const dx=Math.min(i,12)*4;
      let previous, now;
      for(let n=0;n<15;n++) {
        await r.p.waitForTimeout(200);
        now=await r.canvas(1280);
        if(previous && same(previous.part,now.part) && near(now.part.x-first["canvas 1280"]!.part.x,dx)) break;
        previous=now;
      }
      moved({"canvas 1280":now!},dx,4);
    }
  }
  await r.press("Reset");
  const values=store(await r.save(false),moveKey);
  check(!Object.keys(values).length,"empty move",values);
  await r.reload();
  if (await note(r)!=="Not moved.") wrong.push("wanted Not moved. after Reset, saw "+await note(r));
  restored(first,await r.scene());
  if(wrong.length) throw new Error(wrong.join(" / "));
}
const position:Setting = {
  task:"T309.2",name:"Adjust position",slug:"fine-tune-position-up-to-48-px-each-way",parts:adjusts,run:adjust,
  prepare(part,body) {
    if (part==="sticky") delete body.content_json.components[1].props.dyn.stick;
  }
};
const lift:Setting={task:"T309.1",name:"Overlap above",slug:"pull-up-over-the-part-above",parts:all,absent:all.filter(k=>!lifts.includes(k)),prepare:position.prepare,run:overlap};
table([lift,position],4);
if(shard.index===1) interactions(lift,["Small","Medium","Large","None"]);
if(shard.index===2) interactions(position,["→","↓","←","↑","→","Reset"]);

const comparing = all.filter((k,i)=>i%4===shard.index && adjusts.includes(k) && (!ONLY.length || ONLY.includes(k)));
if (comparing.length) it("T309.2 row 1 same distance line across parts "+(shard.index+1), async()=>{
  // Use the same two references in every process. Compare whole lines within
  // each group and everything except the phone clause between groups.
  const refs = ONLY.length ? ONLY : ["button","create-account"];
  const lines:Record<string,string> = {};
  await withRows([...new Set([...refs,...comparing])],position,async r=>{
    for (const key of ["→","→","↓"]) await r.press(key);
    lines[r.part]=await note(r);
  });
  const group = (phones:boolean)=>new Set(Object.entries(lines).filter(([k])=>special.includes(k)===phones).map(([,v])=>v));
  const a=group(true), b=group(false);
  const distance = (s:string)=>s.split(/(?:[.,;·(]| — | - |\s+(?:on|including|also|except|but|not|for|and)\s+)(?=[^.,;·()]*\b(?:phones?|desktop|computers?)\b)/i)[0]!.trim();
  check(a.size===1 && b.size===1 && distance([...a][0]!)===distance([...b][0]!),"same words apart from phones",lines);
// withRows starts a fresh editor and makes three presses for each part in series.
},Math.max(110000, 12000 * new Set([...(ONLY.length ? ONLY : ["button","create-account"]), ...comparing]).size));

if (!shard.index) it("T309.2 pinned Sticky bar and Fine print stay at the edge", async()=>{
  const problems:unknown[]=[];
  await withRows(["sticky","legal"],{...position,prepare(_,body){
    const c=body.content_json.components[1];
    ((c.props??={}).dyn??={}).stick={to:"bottom"};
  }},async r=>{
    const before=await r.scene();
    await r.press("→"); await r.press("↓"); await r.save(false); await r.reload();
    for(const [where,v] of Object.entries(await r.scene())) {
      const old=before[where]!;
      if(old.edge < -1 || old.edge>16 || !near(v.edge,old.edge)||!same(old.part,v.part)) problems.push({part:r.part,where,old,v});
    }
  });
  check(!problems.length,"both pins stayed at bottom",problems);
},110000);

if(!shard.index) {
  it("T309 after repair 2 Exit offer adds the lift and move on canvas and page",async()=>{
    await withRows(["exit-offer"],position,async r=>{
      const base=await r.scene();
      r.body.dyn.popup_part.pull_up="lg";
      r.body.dyn.exit_offer.nudge={x:8,y:4};
      await r.seed(r.body);
      await r.reload();
      // Large lifted the unadjusted window by 32px at both widths on the start version.
      const now=await r.scene();
      compare(base,now,"8px across and 32px up then 4px down",(_,a,b)=>
        b.x===a.x+8 && b.y===a.y-32+4 && b.w===a.w && b.h===a.h);
    });
  },60000);

  it("T309 after repair 2 Exit offer reads and resets a move saved on popup_part",async()=>{
    await withRows(["exit-offer"],position,async r=>{
      const base=await r.scene();
      r.body.dyn.popup_part.nudge={x:8,y:4};
      await r.seed(r.body);
      await r.reload();
      const saved=await r.f.read();
      expect(saved.dyn.popup_part.nudge).toEqual({x:8,y:4});
      expect(saved.dyn.exit_offer?.nudge).toBeUndefined();
      expect(await note(r)).toMatch(/\b8\s*px\s*(across|right).*\b4\s*px\s*down/i);
      compare(base,await r.scene(),"old move",(_,a,b)=>b.x===a.x+8 && b.y===a.y+4);
      await r.press("Reset");
      expect(store(await r.save(false),moveKey)).toEqual({});
      await r.reload();
      expect(store(await r.f.read(),moveKey)).toEqual({});
      expect(await note(r)).toBe("Not moved.");
      restored(base,await r.scene());
    });
  },60000);
}
