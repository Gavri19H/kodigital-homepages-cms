import { beforeAll, afterAll } from "vitest";
import { setup } from "./dyn-t309-table";
import { world, openEditor, frames, type World, type Obj, type Ed } from "./dyn-t226-page";
import { canvas, pick, visitor, stored, save, type Frame, type Tab, type Locator } from "./t41-stage";
import { same } from "./dyn-t469-check";

export const own = (q:string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
export const visible = (p:Tab|Frame|Locator, sel:string) => p.locator(sel).filter({visible:true}).first();
export type Surface = Tab | Frame;
export type Seed = (node:Obj, cs:Obj[], data:Obj)=>void;

// The R6 unit fixtures use miniDocument. For the corresponding real screens use
// T226's editor and local visitor with T309's reset of the all-parts fixture.
export function stage(names:string) {
  let w:World;
  const parts=names.split(" ");
  const fixtures=new Map<string, Awaited<ReturnType<typeof setup>>>();
  beforeAll(async()=>{
    w=await world(parts.map(x=>"part-"+x));
    for(const name of parts) fixtures.set(name,await setup(w,name));
  });
  afterAll(async()=>{await w?.close();});
  return async (name:string,width:number,seed:Seed=()=>{})=>{
    const f=fixtures.get(name)!;
    const body=structuredClone(f.clean), cs:Obj[]=body.content_json.components;
    delete cs[1]!.layout;
    seed(cs[1]!,cs,body);
    await w.s.send("PATCH",f.path,body);
    const p=await openEditor(w.s,f,width);
    const quote=new URL(f.edit).searchParams.get("quote_id")!;
    const read=()=>stored(w.s,f.id).components as Obj[];
    const select=async(q=f.q,view?:string)=>{
      await pick(p,q,view);
      await frames(p);
    };
    await select();
    const pages:Tab[]=[p];
    const visit=async(still=false)=>{
      const v=await visitor(w.s,f.slug,width,{still}); pages.push(v);return v;
    };
    async function persist(q=f.q) {
      const start=p.sent.length;
      await save(p);
      same("Save section PATCH",p.sent.slice(start).filter(x=>x.method==="PATCH"&&x.path.endsWith(f.path)).length,1);
      const data=await f.read();
      same("GET matches stored components",data.content_json.components,read());
      await p.reload();await select(q);
      return read().find(c=>c.question_id===q)!;
    }
    return {p,f,quote,s:w.s,width,read,select,visit,persist,
      frame:()=>canvas(p,width,own(f.q)),close:()=>Promise.all(pages.map(v=>v.context().close()))};
  };
}
export type Study = Awaited<ReturnType<ReturnType<typeof stage>>>;
export async function use(study:Promise<Study>,body:(t:Study)=>Promise<void>) {
  const t=await study;
  try {await body(t);} finally {await t.close();}
}
export async function reveal(p:Ed,sel:string,tab="Style") {
  const panel=visible(p,".studio-cell-inspector [data-insp-entry]");
  const button=panel.locator(`[data-insp-tab-btn="${tab}"]`).first();
  if(await button.isVisible() && await button.getAttribute("aria-selected")!=="true") {
    await button.click();await frames(p);
  }
  const field=panel.locator(sel).first();
  for(let i=0;i<6&&!await field.isVisible();i++){
    const fold=field.locator("xpath=ancestor::details[not(@open)]").first().locator("xpath=./summary");
    if(!await fold.count()) break;
    await fold.click();await frames(p);
  }
  await field.waitFor({state:"visible"});
  return field;
}
export const control=(p:Ed,id:string,tab="Style")=>reveal(p,`[data-insp-control$="/${id}"]`,tab);
export async function choose(l:Locator,label:string) {
  const select=visible(l,"select");
  if(await select.count()) await select.selectOption({label});
  else await l.getByRole("button",{name:label,exact:true}).first().click();
}
export async function box(v:Surface,q:string){
  const b=await visible(v,own(q)).boundingBox();
  if(!b||!b.width||!b.height)throw Error("measure "+q+" saw "+JSON.stringify(b)+" expected visible box");
  return b;
}
