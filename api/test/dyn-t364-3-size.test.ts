import {describe} from "vitest";
import {reload, quiet, j} from "./helpers/dyn-t121-themes";
import {picture} from "./helpers/cms-design";
import {themes,widths,row,sizeCase,check,box,change,mixed,sizes,drawing,saved} from "./helpers/dyn-t364-c";

for(const width of widths)describe(width+"px",()=>{
  row(sizeCase,"after 1",width,async()=>{
    const errors:unknown[]=[];
    await themes(width,async({page:p})=>{
      for(const s of sizes){
        const b=await box(p,s), d=await b.describe();
        if(d.count!==1||d.old||d.number.length||!b.exact||!s.steps.every(step=>d.options.some(o=>o.value===step)))errors.push(d);
        if(s.key==="min_height"||s.where==="cards"){
          await b.list.first().focus();
          await picture(p,"sizes-"+s.where);
        }
      }
    });
    check(!errors.length,"one row with steps and Exact… for each size",errors);
    return "all three have their steps and Exact… once";
  });

  row(sizeCase,"after 2",width,async()=>{
    const errors:unknown[]=[];
    await themes(width,async w=>{
      const p=w.page;
      const first=await drawing(w);
      let large=first;
      for(const mode of ["large","exact","small","base"] as const){
        const n=w.writes.length;
        for(const s of sizes){
          const value=mode==="large"?s.steps[2]:mode==="exact"?s.px:mode==="small"?s.steps[0]:"";
          await change(p,s,value);
          await quiet(w);
        }
        await saved(w,n);
        const store=w.theme(w.a), live=await drawing(w);
        await reload(w);
        const after=await drawing(w);
        const boxes=[];
        if(j(live)!==j(after))errors.push({mode,live,after});
        for(const s of sizes){
          const b=await box(p,s),d=await b.describe();
          boxes.push({name:s.label,picked:d.picked,number:d.number});
          const value=mode==="large"?s.steps[2]:mode==="small"?s.steps[0]:"";
          const stored=store[s.scope]??{},number=stored[s.key+"_px"];
          if(mode==="exact"){
            if(number!==s.px||d.number.join()!==String(s.px)||d.old||!b.exact||d.picked[0]!==b.exact.label)errors.push({mode,d,stored});
          }else if((stored[s.key]??"")!==value||number!=null||d.picked[0]!==d.options.find(o=>o.value===value)?.label||d.number.length)
            errors.push({mode,d,stored});
        }
        console.log("sizes",width,mode,j({store,live,after,boxes,writes:w.writes.length-n}));
        if(mode==="exact"&&(after.height!==63||after.corner!==17||after.field!==63||after.fieldCorner!==17))errors.push({mode,after});
        if(after.card<0||mode==="exact"&&after.card!==21)errors.push({mode,after});
        if(mode==="base"&&j(first)!==j(after))errors.push({first,after});
        if(mode==="large")large=after;
        if(mode==="small"&&(after.height>=large.height||after.corner>=large.corner))errors.push({mode,large,after});
        if(mode==="small"&&after.card>=large.card)errors.push({mode,large,after});
        if(mode==="small")await picture(p,"sizes-"+mode);
      }
    },{},false,true);
    check(!errors.length,"step, exact, step and inheritance agree after reload",errors);
    return "phone, field, boxes and storage agree through four reloads";
  });

  row(sizeCase,"after 3",width,async()=>{
    const errors:unknown[]=[];
    await themes(width,async w=>{
      const p=w.page, raw=w.raw(w.a),before=await drawing(w),boxes=[];
      await picture(p,"mixed-before");
      for(const s of sizes){
        const b=await box(p,s),d=await b.describe();
        boxes.push({name:s.label,picked:d.picked,number:d.number});
        if(d.old||d.count!==1||d.number.join()!==String(s.px)||!b.exact||d.picked[0]!==b.exact.label)errors.push(d);
        if(s.key==="min_height")await b.list.first().focus();
      }
      const after=await drawing(w);
      console.log("mixed",width,j({store:w.theme(w.a),before,after,boxes,writes:w.writes.length}));
      await picture(p,"mixed-after");
      if(j(before)!==j(after)||after.height!==63||after.corner!==17||after.field!==63||after.fieldCorner!==17)errors.push({before,after});
      if(after.card!==21)errors.push({before,after});
      if(w.writes.length||raw!==w.raw(w.a))errors.push({raw,now:w.raw(w.a),writes:w.writes});
    },mixed,false,true);
    check(!errors.length,"stored pixels win before and after opening, zero writes",errors);
    return "all three exact values shown, drawing unchanged, no writes";
  });
});
