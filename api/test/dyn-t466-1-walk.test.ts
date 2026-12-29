import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe,it } from "vitest";
import { pairCards, norm } from "../scripts/looks-copy/pair";
import { observePair } from "../scripts/looks-copy/observe";
import { roleOf } from "../scripts/looks-copy/roles";
import { pdiff, type Mask } from "../scripts/looks-copy/runner/pdiff";
import type { Inv, MotionSample } from "../scripts/looks-copy/types";
import { card,check,widths } from "./helpers/dyn-t466-capture";
import { allChecks, inventory, load, mission, stored, tool, walks, type Funnel, type Shot } from "./helpers/dyn-t466-walk";

const funnels = ["walk","wf"] as const;
function complete(w:number,f:Funnel) {
  const {ref,local,pairs}=walks(w,f);
  const missing=ref.cards.filter(o=>pairs.filter(([u,x])=>u && x===o).length!==1);
  const n=f==="walk"?43:49;
  check("pair "+f+" in screen order",[ref.cards.length,local.cards.length,pairs.length,missing.map(c=>c.n).join(",")],[n,n,n,""]);
  const wrong=pairs.filter(([u,o,s],i)=>!u||!o||ref.cards[i]!==o||local.cards[i]!==u||s<=0);
  check("verify bijection "+f,wrong.map(([u,o])=>[u?.n,o?.n]),[]);
  return pairs.map(([u,o])=>({u:u!,o:o!}));
}

function connections() {
  // The mission's D12 projection rebinds answers and retains Walk-fit's app account.
  const k3=tool("content/k3-connections");
  const plan=k3.builder("plan"),seed=k3.readSeed(plan);
  const docs=stored<{public_id:string,json:string}>("select q.public_id,d.json from leadgen_dyn_quote_settings d join leadgen_quotes q on q.id=d.quote_id where d.area='connectors'");
  const get=(id:string)=>JSON.parse(docs.find(d=>d.public_id===id)?.json||"null");
  const source=get(seed.sourceQuote), target=get(seed.targetQuote);
  check("read Walk and Walk-fit connections",!!source&&!!target,true);
  const projected=k3.project(plan,{...seed,source});
  k3.checkSource({...seed,source},projected,plan);
  // Compare the actual saved projection, keeping destination values out of failures.
  const shape=(doc:typeof target)=>[doc.connectors.map((c:{kind:string})=>c.kind),
    doc.plan.map((p:{moment:string,cells:{connector_id:string,op:string}[]})=>[p.moment,p.cells.map(c=>[
      doc.connectors.findIndex((d:{id:string})=>d.id===c.connector_id),c.op])])];
  check("compare D12 saved transports and event routing", [target.connectors.length,target.plan.length],
    [projected.out.connectors.length,projected.out.plan.length,"matching routing"], JSON.stringify(shape(target))===JSON.stringify(shape(projected.out)));
  k3.checkSource({...seed,source},{...projected,out:target},plan);
}

function motion(w:number,f:Funnel) {
  const orig=load(join(mission,"local/frozen",f+"-orig-motion16-"+w));
  const {local}=walks(w,f);
  const pairs=pairCards(local.cards,orig.cards);
  const moves=(c:Shot)=> (c.motion||[]).filter(m=>m.from&&m.to);
  const name=(m:MotionSample)=>norm(m.lab.match(/"([^"]+)"/)?.[1] || m.lab.split(".")[0]);
  const delta=(m:MotionSample,i:number)=>Number(m.to![i])-Number(m.from![i]);
  const issues:string[]=[];
  let compared=0;
  for(const o of orig.cards) {
    const u=pairs.find(([,r])=>r===o)?.[0];
    if(!u) {issues.push(o.n+" unpaired");continue;}
    const remaining=moves(u);
    for(const a of moves(o)) {
      const i=remaining.findIndex(b=>name(a)===name(b));
      if(i<0){issues.push(o.n+" missing "+name(a));continue;}
      const b=remaining.splice(i,1)[0]!;
      const diff=[Math.abs(a.first-b.first),Math.abs(a.last-b.last),Math.hypot(delta(a,1)-delta(b,1),delta(a,2)-delta(b,2))];
      if(!diff.every((v,j)=>v<=(j===2?4:50))) issues.push(o.n+" "+name(a)+" "+diff.join("/"));
      compared++;
    }
    if(remaining.length) issues.push(u.n+" extra "+remaining.length);
  }
  check("play "+f+" 16 ms entrances and transitions",[compared,issues.length,issues.slice(0,2)],"all paired, start/stop ≤50ms travel ≤4px",compared>0&&!issues.length);
}

describe("piece 2",()=>{
  for(const w of widths) {
    it(`T466.1-1 P10:CP-R02 compare paywall and checkout without purchase ${w}`,()=>{
      allChecks(funnels.map(f=>()=>{
        const {pairs,ref,local}=walks(w,f);
        const end=ref.cards.slice(-2);
        const seen=end.map(o=>pairs.find(([,x])=>x===o)?.[0]);
        check("reach "+f+" paywall and checkout",seen.map(u=>u?.n),end.map(o=>o.n));
        const last=seen[1]!;
        check("inspect "+f+" payment form",last.payment || /checkout|credit card|card number/i.test(last.key),true);
        if(f==="wf") check("Walk-fit reference route",end.map(c=>new URL(c.url).pathname),["/payment","/payment"]);
        check("stop before purchase "+f,local.stop,"payment form, nothing typed",/payment form reached \(nothing typed\)/i.test(local.stop));
        for(const [i,u] of seen.entries()) check("compare "+f+" "+end[i]!.n,observePair(end[i]!,u!,w).some(r=>r.state==="settled"),true);
      }));
    });
    it(`T466.1-8 P10:FL-2 compare every motion against 16 ms references ${w}`,()=>{
      // Controls at the first out-of-tolerance sample must not disappear as noise.
      const probe=(start:number,stop:number,travel:number)=>({...card(w,[{tag:"p",t:"Walking",box:[10,50,120,30]}]),
        motion:[{lab:'p "Walking"',first:start,last:stop,from:[1,0,0],to:[1,0,travel]}]});
      const base=probe(0,400,16);
      allChecks([()=>motion(w,"walk"),()=>motion(w,"wf"),()=>{
        const seen=[probe(64,400,16),probe(0,464,16),probe(0,400,21)].map(c=>{
          const m=observePair(base,c,w).find(r=>r.prop==="motion.enter");
          return !!m && !m.noise && m.orig!==m.ours;
        });
        check("introduce 64ms start/stop and 5px travel errors",seen,[true,true,true]);
      }]);
    });
    it(`T466.1-14 P10:HO-170 pair each Walk original exactly once ${w}`,()=>{
      const {pairs,ref}=walks(w);
      const ids=w===390?[32,33,34]:[3,19,32,34];
      const matches=ref.cards.map(o=>pairs.filter(([u,x])=>x===o&&u));
      check("pair formerly missing screens",ids.map(i=>matches[i-1]?.length),ids.map(()=>1));
      check("pair all distinct Walk originals",[ref.cards.length,matches.filter(m=>m.length===1).length,new Set(matches.flat().map(([u])=>u!.n)).size],[43,43,43]);
    });
    it(`T466.1-15 P10:CT-DF3 compare full Walk sequence and Hang tight loader ${w}`,()=>{
      const {ref,local}=walks(w);
      const loader=(cards:Shot[])=>cards.filter(c=>/hang tight/i.test(c.key)).map(c=>c.n);
      allChecks([()=>check("count Hang tight",loader(local.cards),["025"]),()=>{
        check("reference Hang tight",loader(ref.cards),["025"]);
        complete(w,"walk");
      }]);
    });
    it(`T466.1-16 P10:CP-E69 pair 49 local Walk-fit screens and D12 connections ${w}`,()=>{
      allChecks([connections,()=>{
        const pairs=complete(w,"wf");
        for(const [i,re] of [[45,/email/i],[47,/plan/i],[48,/get my plan/i],[49,/checkout|payment|credit card/i]] as const) {
          const c=pairs[i-1]!.u;
          check("inspect Walk-fit "+i,c.key.slice(0,65),String(re),re.test(c.key+" "+inventory(c).rows.map(r=>r.t).join(" ")));
        }
        check("inspect plan chart",inventory(pairs[46]!.u).rows.some(r=>/chart|graph/i.test([r.lc,r.da,r.anc].join(" "))),true);
      }]);
    });
  }
});

// Match measure/answer-area's fixed union, without aligning away a placement error.
function outsideAnswers(o:Inv,u:Inv):Mask[] | undefined {
  const boxes=u.rows.filter(r=>!r.pseudo&&/answer card/.test(roleOf(r,u.rows).el));
  if(!boxes.length) return;
  const inside=([x,y,w,h]:Mask,[l,t,a,b]:Mask)=>x>=l-1&&y>=t-1&&x+w<=l+a+1&&y+h<=t+b+1;
  const labels=new Set(u.rows.filter(r=>r.t&&boxes.some(b=>inside(r.box,b.box))).map(r=>r.t!.trim()));
  const orig=o.rows.filter(t=>t.t&&labels.has(t.t.trim())).map(t=>o.rows.filter(r=>!r.pseudo&&(r.bg||r.b||r.sh)&&inside(t.box,r.box))
    .sort((a,b)=>a.box[2]*a.box[3]-b.box[2]*b.box[3])[0]).filter(r=>!!r);
  check("locate original answers",orig.length,">0",orig.length>0);
  const both=[...boxes.map(r=>[r,u] as const),...orig.map(r=>[r,o] as const)];
  const l=Math.max(0,Math.min(...both.map(([r])=>r.box[0]))),t=Math.max(0,Math.min(...both.map(([r,i])=>r.box[1]-(i.sy||0))));
  const x=Math.min(o.iw,Math.max(...both.map(([r])=>r.box[0]+r.box[2]))),y=Math.min(o.ih,Math.max(...both.map(([r,i])=>r.box[1]+r.box[3]-(i.sy||0))));
  check("measure visible answer area",[l,t,x,y],"nonempty",x>l&&y>t);
  return [[0,0,o.iw,t],[0,y,o.iw,o.ih-y],[0,t,l,y-t],[x,t,o.iw-x,y-t]];
}
function dynamic(a:Inv,b:Inv):Mask[] {
  const other=new Set(b.rows.map(r=>r.t?.trim()));
  return a.rows.filter(r=>!r.pseudo&&(/lg-runtime-notice/.test(r.lc||"")||r.t&&/\d|\b(today|tomorrow|yesterday|am|pm)\b/i.test(r.t)&&
    (/\b\d{1,2}:\d{2}\b/.test(r.t)||!other.has(r.t.trim())))).map(r=>[r.box[0]-2,r.box[1]-(a.sy||0)-2,r.box[2]+4,r.box[3]+4]);
}
async function measure(w:number,f:Funnel,answers:boolean) {
  const {local,ref,pairs}=walks(w,f);
  if (!answers) complete(w,f);
  const {contentMasks,loadContentMasks}=tool("measure/content-masks");
  const plan=loadContentMasks(f);
  const bad:string[]=[];
  let count=0;
  for(const [u,o] of pairs) {
    if(!u||!o)continue;
    const io=inventory(o),iu=inventory(u);
    const area=answers?outsideAnswers(io,iu):[];
    if(!area)continue;
    count++;
    const score=async (a:string,b:string,frame:string,orig:Inv,ours:Inv)=>{
      const unresolved:unknown[]=[];
      const masks=contentMasks(plan,{card:o.n,width:w,frame,orig,ours,unresolved});
      const extra=answers?area:[...dynamic(orig,ours),...dynamic(ours,orig)];
      const d=await pdiff(join(ref.dir,a),join(local.dir,b),w,io.ih,[...extra,...masks]);
      if(unresolved.length||d.maskedPct>=100||d.pct>0.2||d.bigCells>12) bad.push(o.n+" "+frame+" "+d.pct.toFixed(3)+"%/"+d.bigCells+" cells, "+unresolved.length+" unresolved");
    };
    const settled=(dir:string,c:Shot)=>existsSync(join(dir,c.n+"-settled.jpg"))?c.n+"-settled.jpg":c.frames.at(-1)?.[2];
    const a=settled(ref.dir,o),b=settled(local.dir,u);
    if(a&&b) await score(a,b,o.inv?"settled":"inv400",io,iu);
    else bad.push(o.n+" missing settled");
    for(const [i,p] of (o.picks||[]).entries()){
      const q=u.picks?.[i];
      const j=(p.shots?.length||0)-1;
      const after=j>0?p.inv:p.inv150,copy=j>0?q?.inv:q?.inv150;
      const left=p.shots?.[j],right=q?.shots?.[j];
      if(!left||!right||!after||!copy)bad.push(o.n+" missing tap "+i);
      else await score(left,right,j>0?"600":"150",after,copy);
    }
  }
  return {count,bad};
}
describe("piece 3",()=>{
  // X61 counts 27 reference regions across the two inventories.
  const areas=new Map<number,ReturnType<typeof measure>>();
  for(const w of widths) {
    it(`T466.1-19 P10:CT-X61 all answer regions within 0.2% and 12 cells ${w}`,async()=>{
      const available=widths.map(width=>walks(width).pairs.filter(([u,o])=>u&&o&&
        inventory(u).rows.some(r=>!r.pseudo&&/answer card/.test(roleOf(r,inventory(u).rows).el))).length);
      check("locate Walk answer areas at 390 and 1280",available,"27 matched regions across both widths",available[0]!+available[1]!===27&&available.every(n=>n>0));
      for(const width of widths) if(!areas.has(width)) areas.set(width,measure(width,"walk",true));
      const results=await Promise.all(areas.values());
      const result=await areas.get(w)!;
      check("measure Walk answers",[results.reduce((n,r)=>n+r.count,0),result.count,result.bad.length,result.bad.slice(0,2)],"27 across both widths, none missing or over target",results[0]!.count>0&&results[1]!.count>0&&results[0]!.count+results[1]!.count===27&&!result.bad.length);
    });
    it(`T466.1-24 P10:FL-1 both walks settled and tapped ${w}`,async()=>{
      allChecks(funnels.map(f=>()=>{complete(w,f);}));
      const result=await Promise.all(funnels.map(async f=>({f,...await measure(w,f,false)})));
      check("compare all frames",result.map(r=>[r.f,r.count,r.bad.length,r.bad.slice(0,2)]),"43 and 49 complete, ≤0.2%, largest patch ≤12",result.every(r=>!r.bad.length));
    });
  }
});
