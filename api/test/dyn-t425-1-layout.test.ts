import { describe, afterAll, beforeAll } from "vitest";
import { openStage, put, open, find, press, save, partOf, reload, says, snapCanvas, visit, columns,
  type Stage, type Obj, type Ed } from "./helpers/dyn-t317-table";
import { TWO, THREE, corner } from "./helpers/dyn-t317-rows";
import { canvas } from "./helpers/dyn-t317-pieces";
import { openEditor, phone } from "./helpers/dyn-t226-page";
import { text, visitor, type Page, type Frame } from "./helpers/t41-stage";
import { record, screen, widths, type Issues } from "./helpers/dyn-t425-report";

const prose = "This sentence needs enough room to show every word, including the last one. ";
const block = (id:string,at:string) => ({question_id:id,type:"CardPanel",props:{dyn:{corner:{at}}},
  children:[text(id+"_text",id==="p_part"?"New":"Also")]});
const own = (q:string)=>`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
const rect = async (p:Page|Frame,q:string) => {
  const el=p.locator(own(q)).filter({visible:true}).first();
  return el.evaluate((e:any)=>{
    const {x,y,width:w,height:h}=e.getBoundingClientRect();
    return {x,y,w,h};
  });
};
const at = (width:number) => width===390?"Phone":"Desktop";
const frameOf = async (p:Ed,width:number) => {
  await canvas(p,at(width));
  return (await (await p.locator(phone).elementHandle())!.contentFrame())!;
};

for (const [index,width] of widths.entries()) describe("piece "+(4+index),()=>{
  let s:Stage;
  beforeAll(async()=>{s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});},90000);
  afterAll(async()=>{await s?.close();},30000);

  // T317's real section, upgraded funnel, editor and visitor. Extra siblings are
  // inserted before either drawing so both use exactly the same saved revision.
  function page(start:Obj,words:string[],run:(p:Ed,slug:string,section:string,log:Issues)=>Promise<void>,
    prepare?:(parts:Obj[])=>void,above?:Obj) {
    return screen(width,async log=>{
      const f=await put(s,{start,words,...(above?{above}:{})});
      if (prepare) {
        const path="/sections/"+f.section;
        const {content_json}=await s.send("GET",path);
        prepare(content_json.components);
        await s.send("PATCH",path,{content_json});
      }
      const p=await openEditor(s,{edit:f.edit} as never,width);
      try { await run(p,f.slug,f.section,log); }
      finally { await p.context().close(); }
    });
  }
  const compare = async (p:Ed,slug:string,fn:(view:Page|Frame,where:string)=>Promise<void>)=>{
    const v=await visitor(s,slug,width,{still:true});
    try {
      for (const [view,where] of [[v,"visitor"],[await frameOf(p,width),"canvas"]] as const) {
        await view.evaluate("document.fonts.ready.then(()=>true)");
        await fn(view,where);
      }
    } finally { await v.context().close(); }
  };

  for (const pair of [false,true]) page(block("p_part","bottom_left"),["New"],async (p,slug,_id,log)=>{
    let want:number[]=[];
    await compare(p,slug,async (view,where)=>{
      const above=await rect(view,"p_above"), first=await rect(view,"p_part");
      const result=[first.w,first.x-above.x,first.y+first.h-above.y-above.h];
      if(pair) {
        const other=await rect(view,"second_corner");
        result.push(other.w,other.x-above.x,other.y-above.y);
        if (other.y+other.h>first.y+1 || Math.abs(other.x-first.x)>1)
          record(log,1,where+" add Top left",{first,other},"two distinct left corners");
      }
      if(where==="visitor") want=result;
      if (!first.w || result.some((n,i)=>Math.abs(n-want[i]!)>1))
        record(log,1,where+" Bottom left",{result,want},"same card widths and offsets as visitor");
    });
  },parts=>{if(pair) parts.splice(2,0,block("second_corner","top_left"));},
  text("p_above",prose.repeat(8)))(1,"T425.1-1 S0:CARD-CORNER-CANVAS "+(pair?"two left corners":"one"));

  const settings = async (p:Ed,section:string,name:string,value:string) => {
    await find(p,name); await press(p,name,value);
    const status=await save(p,section);
    if(status!==200) throw new Error(name+" "+value+" → Save "+status+" → expected 200");
    await reload(p,"Style"); await find(p,name);
    const shown=await says(p,name);
    if (shown.word!==value && !(value==="Keep side by side" && shown.word==="Side by side")) throw new Error(name+" "+value+" → reloaded "+shown.word+" → expected "+value);
  };
  page({type:"Columns",props:{ratio:"60/40",align:"center",mobile:"stack"}},TWO,async(p,slug,id,log)=>{
    await open(p,"Style");
    for (const mode of ["Keep side by side","Stack"]) {
      await settings(p,id,"On phones",mode);
      const stored=partOf(s,id);
      for(const drawing of [await snapCanvas(p,{words:TWO},at(width)),await visit(s,slug,{words:TWO},width)]) {
        const [l,r]=drawing.cells;
        const count=width===390 && mode==="Stack"?1:2;
        if (!l || !r || columns(drawing)!==count || (count===2 && Math.abs(l.w/(l.w+r.w)-0.6)>0.02) ||
            (stored.props.ratio!=="60/40" && !JSON.stringify(stored.look??{}).includes("60/40")))
          record(log,2,"On phones "+mode,{ratio:stored.props.ratio,cells:drawing.cells.map(c=>[c.x,c.w])},"60 / 40 retained and "+count+" columns");
      }
    }
  })(2,"T425.1-2 P03:ST-172 preserve Split");

  const group={type:"Stack",props:{direction:"horizontal",mobile:"keep",gap:"s"}};
  const anchor=corner("Group",{type:"Stack",props:{}});
  // Each press saves, reloads and measures two drawings. Give each adjacent
  // transition its own run so no case has to fit four reloads into one timeout.
  const corners=["Top right","Bottom left","Bottom right","Top left","No"];
  for(const picks of corners.slice(1).map((next,i)=>[corners[i]!,next]))
    page(anchor.start,anchor.words,async(p,slug,id,log)=>{
    await open(p,"Style");
    const old=await visit(s,slug,anchor,width);
    for (const name of picks) {
      await settings(p,id,anchor.setting,name);
      const canvasView=await snapCanvas(p,anchor,at(width));
      const visitorView=await visit(s,slug,anchor,width);
      for (const [where,drawing] of [["canvas",canvasView],["visitor",visitorView]] as const) {
        const error=old.missing || drawing.missing || anchor.page(old,drawing,width,name);
        if (error) record(log,3,where+" "+name,error,"chosen corner after reload");
      }
    }
  },undefined,anchor.above)(3,"T425.1-3 P03:ST-154 Overlap corner "+picks.join(" to "));

  const sentence=["72%","This sentence starts after the first column."];
  // At this fixture's 21px inset the reference x=146 requires a 25px gap.
  // Exercise the existing exact gap independently of the new column width.
  page({...group,props:{...group.props,gap_px:25}},sentence,async(p,slug,id,log)=>{
    await open(p,"Style");
    await settings(p,id,"First column","100");
    await compare(p,slug,async(view,where)=>{
      const a=await rect(view,"p_in1"),b=await rect(view,"p_in2");
      if(Math.abs(a.w-100)>1 || Math.abs(b.x-a.x-a.w-25)>1 || a.y+a.h<=b.y || (width===390 && Math.abs(b.x-146)>1))
        record(log,5,where+" First column 100px",{a,b},"100px first cell, sentence beside it at x 146 on phone");
    });
  })(5,"T425.1-5 P08:R7-162 First column");

  page(group,TWO,async(p,slug,id,log)=>{
    await open(p,"Style");
    const initial=await visit(s,slug,{words:TWO},width);
    const gap=(cells:typeof initial.cells)=>cells[1]!.x-cells[0]!.x-cells[0]!.w;
    if(columns(initial)!==2) record(log,6,"Read older Keep",columns(initial),"two columns");
    await settings(p,id,"Space between parts","Large");
    const changed=await visit(s,slug,{words:TWO},width);
    if(gap(changed.cells)<=gap(initial.cells)) record(log,6,"Small to Large",gap(changed.cells),"larger than "+gap(initial.cells));
    await settings(p,id,"On phones","Stack");
    const stacked=await visit(s,slug,{words:TWO},width);
    if(columns(stacked)!==(width===390?1:2)) record(log,6,"Stack",columns(stacked),"stack on phones only");
  })(6,"T425.1-6 P03:ST-175 older group");

  // The Check 7 joined slot inside a Card. Measure the actual outgoing gap,
  // including an adjacent part after the row and the page's scroll width.
  for(const bleed of [false,true]) page({type:"CardPanel",props:{}},THREE,async(p,slug,_id,log)=>{
    await compare(p,slug,async(view,where)=>{
      const seen=await view.locator(own("p_in1")).first().evaluate((e:any)=>{
        const row=e.closest(".lg-el-row");
        if(!row) return null;
        const [a,b]=[...row.children].map((x:any)=>x.getBoundingClientRect());
        const r=row.getBoundingClientRect(),doc=e.ownerDocument.documentElement;
        const gap=parseFloat(e.ownerDocument.defaultView.getComputedStyle(row).columnGap)||0;
        return {width:a.width,left:a.left-r.left,space:b.left-a.right,gap,right:r.right-b.right,
          overlap:Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top),overflow:doc.scrollWidth-doc.clientWidth};
      });
      if(!seen || seen.left < -1 || seen.right < -1 || seen.overlap<=0 || Math.abs(seen.space-seen.gap)>1 ||
        seen.overflow>1 || (!bleed && Math.abs(seen.width-93)>1))
        record(log,7,where+(bleed?" bleed":" 93px")+" in kept row",seen,"joined, bounded slots with just the configured gap");
    });
  },parts=>{
    const [one,two]=parts[1]!.children;
    one.layout={row:"pair",mobile:"keep"}; two.layout={row:"pair",mobile:"keep"};
    one.look={slot:bleed?{"place.bleed":true}:{"size.width":"93px"}};
  })(7,"T425.1-7 P05:TR-106 "+(bleed?"bleed":"width"));

  const six=["Tile one","Tile two","Tile three","Tile four","Tile five","Tile six"];
  page({type:"GridContainer",props:{dyn:{tablet_columns:3}}},six,async(p,slug,id,log)=>{
    await open(p,"Style"); await find(p,"Columns on tablets");
    const state=await says(p,"Columns on tablets");
    const n=columns(await visit(s,slug,{words:six},768));
    if (!state.offered.length || n!==3 || partOf(s,id).props.dyn.tablet_columns!==3)
      record(log,8,"Open saved Grid",{state,n},"working Columns on tablets and three columns at 768");
  })(8,"T425.1-8 S0:OLD-EDITOR-TABLET working Grid");

  for (const [type,role] of [["CardPanel","info_card"],["Stack","group_box"]] as const)
    page({type,props:{}},[prose.repeat(6),prose.repeat(3)],async(p,slug,_id,log)=>{
      await compare(p,slug,async(view,where)=>{
        const a=await rect(view,"p_part"),last=await rect(view,"p_in2"),next=await rect(view,"p_go");
        if (a.h<=71 || last.y+last.h>next.y+1 || a.y+a.h>next.y+1)
          record(log,12,where+" save "+type+" 71px",{a,last,next},"grows to contain text before Continue");
      });
    },parts=>{parts[1]!.look={[role]:{"size.height":"71px"}};})(12,"T425.1-12 P01:P01-B5 "+type);

  const pin=page({type:"CardPanel",props:{}},[prose.repeat(45)],async(p,slug,_id,log)=>{
    const v=await visitor(s,slug,width);
    try {
      const b=v.locator("[data-lg-pin-fade]:visible").first();
      await b.waitFor({timeout:3500});
      const read=()=>b.evaluate((el:any)=>{
        const win=el.ownerDocument.defaultView,box=el.getBoundingClientRect();
        let host=el.parentElement, fade=null;
        while(host && !fade) {
          for(const pseudo of ["::before","::after"]) {
            const c=win.getComputedStyle(host,pseudo);
            if(c.backgroundImage.includes("linear-gradient") && c.content!=="none")
              fade={width:parseFloat(c.width),height:parseFloat(c.height),section:host.matches("[data-lg-section]"),position:c.position};
          }
          host=host.parentElement;
        }
        return {fade,y:box.y,w:box.width,h:box.height,position:win.getComputedStyle(el).position,
          sticky:!![el,el.parentElement,el.parentElement.parentElement].find(x=>win.getComputedStyle(x).position==="sticky"),
          scroll:win.scrollY,bottom:box.bottom,screen:win.innerHeight};
      });
      const first=await read();
      await v.evaluate("scrollBy(0,240)");
      await v.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
      const last=await read();
      for (const a of [first,last]) {
        if (!a.fade || a.fade.section || !Number.isFinite(a.fade.width) || Math.abs(a.fade.width-a.w)>1 || a.fade.height<a.h)
          record(log,13,"Pinned Next with fade",a,"fade on measured footer spanning its width and height");
      }
      if ([first,last].some(a=>!a.sticky || a.position==="fixed" || a.bottom>a.screen+1) || last.scroll<=first.scroll)
        record(log,16,"Scroll past Next",{first,last},"sticky in card, visible while scrolling");
    } finally { await v.context().close(); }
  },parts=>{
    const b=parts.at(-1)!;
    b.props={label:"Next",dyn:{stick:{to:"bottom"},button_look:{fade:true,inset_px:20,bottom_px:16,max_width_px:448}}};
  });
  pin(13,"T425.2-13 P06:HO-140 measured footer");
  pin(16,"T425.2-16 P06:R7-136 sticky Next");
});
import "./helpers/dyn-t425-save";
