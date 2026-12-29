import { describe,it } from "vitest";
import { norm } from "../scripts/looks-copy/pair";
import { observeCopyPair } from "../scripts/looks-copy/to-v1";
import type { Inv, InvRow, ObsRow } from "../scripts/looks-copy/types";
import { check,widths } from "./helpers/dyn-t466-capture";
import { inventory,samples,stored,tapped,walks } from "./helpers/dyn-t466-walk";

function compared(label:string, rows:ObsRow[],prop:string, tolerance=0) {
  const values=rows.filter(r=>r.prop===prop);
  const bad=values.filter(r=>r.orig!==r.ours&&!(tolerance&&Math.abs(parseFloat(r.orig)-parseFloat(r.ours))<=tolerance));
  check(label+" "+prop,values.length?bad.slice(0,2).map(r=>[r.item,r.ours,r.orig]):"absent","matched within "+tolerance,values.length>0&&!bad.length);
  return values;
}
function contains(a:InvRow,b:InvRow) {
  const [x,y,w,h]=a.box,[l,t,u,v]=b.box;
  return x<=l+1&&y<=t+1&&x+w>=l+u-1&&y+h>=t+v-1;
}
const visible=(inv:Inv)=>inv.rows.filter(r=>!r.pseudo&&!/^(fixed|sticky)/.test(r.pos||"")&&
  !/data-frame-region=(header|progress|background)/.test((r.da||"")+(r.anc||""))&&
  (r.t?.trim()||/^(img|svg|video|canvas)$/.test(r.tag)||r.role==="img")&&r.box[2]>1&&r.box[3]>1&&r.box[1]>=0);
function leading(inv:Inv) {
  const row=visible(inv).sort((a,b)=>a.box[1]-b.box[1])[0];
  if(!row)throw new Error("inspect leading owner | saw none | expected visible content");
  const stacks=inv.rows.filter(r=>r!==row&&contains(r,row)).map(r=>(r as InvRow&{disp?:string}).disp||"");
  return {owner:norm(row.t)||row.role||row.tag,box:row.box,center:stacks.some(d=>/column/.test(d)?/j:center/.test(d):/a:center/.test(d))};
}
function edges(label:string,o:Inv,u:Inv,alignment:boolean) {
  const a=leading(o),b=leading(u);
  check(label+" inspect leading owner and first edge",b,a,a.owner===b.owner&&(!alignment||a.center===b.center)&&
    Math.abs(a.box[1]-b.box[1])<=2&&Math.abs(a.box[0]-b.box[0])<=2&&Math.abs(a.box[2]-b.box[2])<=2&&Math.abs(a.box[3]-b.box[3])<=2);
}
function rings(inv:Inv) {
  const round=(r:InvRow)=>!r.t&&Math.abs(r.box[2]-r.box[3])<=1&&parseFloat(r.br||"0")>=r.box[2]/2;
  return inv.rows.filter(r=>r.tag==="button"&&!r.pseudo).flatMap(b=>{
    const kids=inv.rows.filter(r=>r!==b&&contains(b,r)&&round(r));
    return kids.filter(r=>r.b&&r.b!=="none").map(r=>({
      label:norm(b.t||inv.rows.find(z=>z.t&&contains(b,z)&&!z.pseudo)?.t),
      side:r.box[0]<b.box[0]+b.box[2]/2?"left":"right",size:r.box.slice(2),border:r.b,fill:r.bg,
      dot:kids.filter(d=>d!==r&&contains(r,d)&&d.bg).map(d=>[d.bg,...d.box.slice(2)]),
    }));
  });
}
function gapEvidence(w:number) {
  const {pairs}=walks(w);
  const targets=[-333,-173,408,435,436,494];
  const found=new Set<number>();
  for(const [u,o] of pairs) if(u&&o) {
    const rows=observeCopyPair(o,u,w);
    const orig=visible(inventory(o)),local=visible(inventory(u));
    for(const r of rows.filter(z=>z.prop==="space.above")) {
      const value=parseFloat(r.orig);
      if(!targets.includes(value)||value===-333&&!/button/i.test(r.role)||value===-173&&!/info card/i.test(r.role))continue;
      function trace(boxes:InvRow[]) {
        const item=boxes.find(z=>norm(z.t).startsWith(norm(r.item)));
        if(!item || !norm(r.item)) return;
        const [x,y,width]=item.box;
        const prior=boxes.filter(z=>z!==item&&z.box[1]+z.box[3]<=y&&z.box[0]<x+width&&z.box[0]+z.box[2]>x)
          .sort((a,b)=>b.box[1]+b.box[3]-a.box[1]-a.box[3])[0];
        if(!prior)return;
        return {owner:norm(prior.t)||prior.tag,gap:y-prior.box[1]-prior.box[3],previous:prior.box,current:item.box};
      }
      const a=trace(orig),b=trace(local);
      check(o.n+" trace "+value+" using visible predecessors",b,a,!!a&&!!b&&a.owner===b.owner&&Math.abs(a.gap-b.gap)<=2&&Math.abs(a.gap-value)>2);
      found.add(value);
    }
  }
  return found;
}

// A and B are independent runs. IDs are reference numbers from the W5 joint table.
describe("piece 4",()=>{
  for(const w of widths) {
    it(`T466.1-2 P10:HO-151 both chart axes on all owners ${w}`,()=>{
      samples(w,b=>[18,25,27,!b&&w===390?34:33],(_o,_u,rows,label)=>{
        const charts=rows.filter(r=>r.el==="chart drawing"&&r.prop==="picture.size");
        check(label+" measure chart owners",charts.length,">0",charts.length>0);
        for(const r of charts) {
          const a=r.orig.split("x"),b=r.ours.split("x");
          check(label+" chart width and height",b,a,a.length===2&&b.length===2&&a.every((v,i)=>v==="fill"?b[i]===v:Math.abs(+v-Number(b[i]))<=2));
        }
      });
    });
    it(`T466.1-3 P10:HO-159 measure enclosing sheet and signed overlap ${w}`,()=>{
      samples(w,()=>[9,30],(_o,_u,rows,label)=>{
        for(const prop of ["sheet.width","sheet.above","sheet.padding"])compared(label,rows,prop,prop.endsWith("padding")?0:2);
      });
    });
    it(`T466.1-4 P10:HO-176 compare centred stacks and leading rectangles ${w}`,()=>{
      samples(w,()=>w===390?[6,12]:[5,6,8,10,11,12,13,14,15,16,17,20,22,23,25,26],(o,u,_rows,label)=>{
        edges(label,inventory(o),inventory(u),true);
      });
    });
    it(`T466.1-5 P10:SS-S3-06 recount open headline, body and legal causes ${w}`,()=>{
      const {pairs}=walks(w);
      const rows=pairs.flatMap(([u,o])=>u&&o?observeCopyPair(o,u,w):[]).filter(r=>["headline","body text","legal text"].includes(r.el)&&r.prop.startsWith("text."));
      const open=rows.filter(r=>!r.noise&&r.orig!==r.ours);
      const smoothing=rows.filter(r=>r.prop==="text.smoothing");
      const roles=new Set(smoothing.map(r=>r.el));
      check("recount S3 text after smoothing",[...roles,open.length,open.slice(0,2).map(r=>[r.origCard,r.prop,r.ours,r.orig])],
        "all three roles, all 59 causes closed",roles.size===3&&!open.length&&pairs.filter(([u,o])=>u&&o).length===43);
    });
    it(`T466.1-6 P10:HO-161 read back located first gap and measure saved edge ${w}`,()=>{
      samples(w,()=>[1],(o,u,rows,label)=>{
        const [r]=compared(label,rows,"space.first-top",2);
        check(label+" resolve first part",r?.section,"section and part",!!r?.section&&r.partIndex!=null&&/^[\w-]+$/.test(r.section));
        const [doc]=stored<{content_json:string}>("select content_json from leadgen_sections where public_id='"+r!.section+"'");
        const parts=JSON.parse(doc?.content_json||"{}").components||[];
        const part=parts.filter((c:{type:string})=>c.type===r!.partType)[r!.partIndex!];
        const gaps:number[]=[];
        JSON.stringify(part,(_k,v)=>{
          if(v&&typeof v==="object"&&"place.above" in v)gaps.push(parseFloat((w===1280?v["place.above@desktop"]:undefined)??v["place.above"]));
          return v;
        });
        check(label+" read stored place.above",gaps,[parseFloat(r!.orig)]);
        edges(label,inventory(o),inventory(u),false);
      });
    });
    it(`T466.1-7 P10:HO-173 first edge settled and tapped ${w}`,()=>{
      samples(w,()=>[1],(o,u,_rows,label)=>{
        edges(label+" settled",inventory(o),inventory(u),false);
        edges(label+" tap",tapped(o),tapped(u),false);
      });
    });
    it(`T466.1-9 P10:HO-158 picked and unpicked child rings ${w}`,()=>{
      samples(w,()=>[1,17],(o,u,rows,label)=>{
        for(const prop of ["circle.variant","circle.side","circle.size"])compared(label,rows,prop);
        const before=rings(inventory(o)),after=rings(tapped(o));
        check(label+" confirm selection changed",after.length,"multiple rings, changed drawing",before.length>1&&before.length===after.length&&JSON.stringify(before)!==JSON.stringify(after));
        check(label+" inspect unpicked child marks",rings(inventory(u)),before);
        check(label+" tap and inspect selected child marks",rings(tapped(u)),after);
      });
    });
    it(`T466.1-12 P10:ST-176 trace six anomalous gaps to visible predecessors ${w}`,()=>{
      const here=gapEvidence(w),both=new Set([...here,...gapEvidence(w===390?1280:390)]);
      check("trace paired original and local boxes",Array.from(both).sort((a,b)=>a-b),[-333,-173,408,435,436,494]);
    });
  }
  it("T466.1-10 P10:HO-144 hover 26 desktop actions 1280",()=>{
    samples(1280,()=>[10,11,12,13,14,15,16,17,18,27,30,31,35],(_o,_u,rows,label)=>{
      compared(label+" hover action",rows,"state.hover.fill");
    });
  });
});
