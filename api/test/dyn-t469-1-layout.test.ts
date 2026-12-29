import { describe } from "vitest";
import { SIDE_BY_SIDE_TEXT } from "../src/admin/leadgen/inspector/widgets/r6/m03";
import { row, same, each } from "./helpers/dyn-t469-check";
import { stage, use, reveal, own, box, visible, control, choose, type Surface } from "./helpers/dyn-t469-stage";
import { text, play, funnelRow, type Obj } from "./helpers/t41-stage";
import { frames } from "./helpers/dyn-t226-page";

const widths=[390,1280,375];
const beside="side-by-side-with-the-next-part";
async function position(v:Surface,a:string,b:string,together:boolean){
  const x=await box(v,a),y=await box(v,b);
  same("pair "+JSON.stringify([x,y])+(together?" in row":" stacked"),
    together? x.x+x.width<=y.x+1 && Math.min(y.y+y.height,x.y+x.height)>Math.max(x.y,y.y)
    : x.y+x.height<=y.y+1,true);
}
describe("piece 1",()=>{
  const open=stage("choice button text");
  row(8,"disabled Beside next part reasons",width=>use(open("text",width,(_,cs)=>{
    const group=(id:string)=>[1,2,3].map(n=>({...text(id+n,id+n),layout:{row:id}}));
    cs.splice(2,cs.length,text("before_auto","Above"),{type:"AutoAdvanceButton",question_id:"auto1",props:{label:"Skip ahead"}},
      ...group("first"),...group("second"),text("tail","End"));
  }),async({p,select})=>{
    await each([["tail","last"],["before_auto","excluded"],["first3","otherRow"],["second3","full"]] as const,async ([q,key])=>{
      await select(q);
      const c=await control(p,beside);
      const yes=c.locator('button,option').filter({hasText:/^Yes/}).first();
      same(q+" Yes disabled",await yes.isDisabled(),true);
      same(q+" reason",(await c.locator("[data-m03-note]").innerText()).trim(),SIDE_BY_SIDE_TEXT[key]);
    });
  }));
  for(const [n,kind] of [[9,"choice"],[10,"button"]] as const){
    row(n,kind+" beside neighbour, Save, Play, undo",width=>use(open(kind,width,(_,cs)=>{
      cs.splice(2,kind==="button"?1:0,text("beside","Beside me"));
    }),async({p,f,select,quote,read,persist,frame,visit})=>{
      for(const name of ["Yes","Keep on phones","No"]){
        const c=await control(p,beside);
        await choose(c,name);
        const node=await persist();
        const id=node.layout?.row;
        same(name+" saved row",!!id,name!=="No");
        same(name+" neighbour",read()[2]!.layout?.row,id);
        const again=await control(p,beside);
        same(name+" reloaded",await again.locator('option:checked,[aria-pressed=true],[aria-checked=true]').allTextContents().then(a=>a.map(x=>x.trim()).includes(name)),true);
        const together=name==="Keep on phones"||name==="Yes"&&width>=1000;
        for(const v of [await frame(),await visit()]) await position(v,f.q,"beside",together);
        const show=await play(p,f.id,quote,f.funnel,width);
        try{await position(show.frame,f.q,"beside",together);}finally{show.stop();}
        if(name!=="No"){await p.goto(f.edit);await select();}
      }
    }),widths);
  }
});

describe("piece 2",()=>{
  const open=stage("headline subheadline text");
  row(6,"save a named look and apply to another part",width=>each(["headline","subheadline","text"],async kind=>{
    const name="Compact "+kind+" "+width;
    await use(open(kind,width,(c,cs)=>{
      cs.splice(2,0,{...structuredClone(c),question_id:"recipient"});
      c.design_overrides={size:{width:{custom_px:244}}};
    }),async({p,select,persist,visit,frame,f})=>{
      await (await reveal(p,"[data-m01-save]")).click();
      await visible(p,"[data-m01-name]").fill(name);
      await visible(p,"[data-m01-save-confirm]").click();
      await p.locator("[data-m01-status]").filter({hasText:"Saved “"+name}).first().waitFor();
      await p.reload();await select("recipient");
      await (await reveal(p,"[data-m01-apply]")).click();
      const list=visible(p,"[data-m01-looks]");
      const label=await list.locator("option").filter({hasText:name}).innerText();
      await list.selectOption({label});
      same("Apply "+name,(await persist("recipient")).design_overrides.size.width,{custom_px:244});
      await (await reveal(p,"[data-m01-apply]")).click();
      await visible(p,"[data-m01-looks]").locator("option").filter({hasText:name}).filter({hasText:"in use"}).waitFor({state:"attached"});
      for(const view of [await frame(),await visit()]) for(const q of [f.q,"recipient"])
        same(name+" "+q,Math.round(await visible(view,own(q)).evaluate((e:any)=>e.getBoundingClientRect().width)),244);
    });
  }),widths);
  row(7,"Use for one funnel, reset this part",width=>use(open("text",width,c=>{
    c.design_overrides={featureColor:"accent"};
  }),async({s,p,f,persist,visit,frame})=>{
    const other=await s.funnel("Also "+width,await s.section("Start "+width,[text("welcome","Welcome")]),[f.id],"Sample");
    const otherBefore=funnelRow(s,other.funnel);
    await p.goto(f.edit.split("?")[0]!);
    await p.locator(`[data-outline-qid="${f.q}"] [data-outline-row]`).first().evaluate((e:any)=>e.click());
    const list=await reveal(p,"[data-m02-funnel]");
    await list.selectOption(f.funnel);
    await visible(p,"[data-m02-use]").click();
    await p.getByRole("button",{name:"Use",exact:true}).filter({visible:true}).last().click();
    await p.locator("[data-m02-note]").filter({hasText:"Saved for"}).first().waitFor();
    const chosen=()=>funnelRow(s,f.funnel).theme.part_looks["part-text"];
    same("Use chosen",chosen()["design_overrides.featureColor"],"accent");
    same("Use unchosen",funnelRow(s,other.funnel),otherBefore);
    await visible(p,"[data-m02-reset]").click();
    same("Reset part",(await persist()).design_overrides?.featureColor,undefined);
    same("Reset unchosen",funnelRow(s,other.funnel),otherBefore);
    same("Reset preserves funnel default",chosen()["design_overrides.featureColor"],"accent");
    const colour=(v:Surface)=>visible(v,own(f.q)).evaluate((e:any)=>getComputedStyle(e).color);
    same("Inherited text colour",await colour(await frame()),await colour(await visit()));
  }));
});

const kinds="address amount car choice date dropdown email free-text headline multi-select name number phone picture picture-answers slider subheadline text zip yes-no".split(" ");
for(let i=0;i<4;i++)describe("piece "+(3+i),()=>{
  const set=kinds.slice(i*5,i*5+5);
  const open=stage(set.join(" "));
  row(11,"drag width "+set.join(", "),width=>each(set,async(kind,j)=>{
    await use(open(kind,width),async({p,f,frame,visit,persist})=>{
      const view=await frame();
      if(kind==="picture")await choose(await control(p,"width"),"Custom (drag the edge)");
      await visible(view,own(f.q)).click();
      const handle=visible(view,`[data-field-resize-handle="${f.q}"][data-fr-wside="right"][data-fr-hside=""]`);
      await handle.scrollIntoViewIfNeeded();
      const b=(await handle.boundingBox())!;
      const target=j===0?175:j===1&&width===1280?660:253;
      const scale=await p.locator("#lg-studio-canvas-frame").evaluate((e:any)=>e.getBoundingClientRect().width/e.offsetWidth);
      const start=await visible(view,own(f.q)).evaluate((e:any)=>e.getBoundingClientRect().width);
      await p.mouse.move(b.x+b.width/2,b.y+b.height/2);
      await p.mouse.down();
      await p.mouse.move(b.x+b.width/2+(target-start)*scale,b.y+b.height/2,{steps:6});
      await p.mouse.up();await frames(p);
      const want=Math.max(200,Math.min(600,Math.round(target/4)*4));
      same(kind+" drag to "+target,(await persist()).design_overrides?.size?.width,{custom_px:want});
      if(kind!=="yes-no"){
        const field=await control(p,"width");
        same("Custom chip "+kind,await field.locator('[aria-pressed=true],option:checked').allTextContents().then(a=>a.join("").includes("Custom")),true);
      }
      for(const v of [await frame(),await visit()]){
        const size=await visible(v,own(f.q)).evaluate((e:any)=>e.getBoundingClientRect().width);
        same(kind+" drawn px "+size,Math.abs(size-want)<=1,true);
      }
    });
  }));
});
