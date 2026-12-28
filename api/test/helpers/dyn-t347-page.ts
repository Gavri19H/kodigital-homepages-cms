import { afterAll, describe, it } from "vitest";
import { openEditor, world, panel, quiet, frames, toPanel, reload, vis, N, type Ed, type World, type One } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
import { title } from "./dyn-t347-cases";
import { judge, picture, labels, twice, type Region } from "./cms-design";
import { answers } from "./dyn-t308-pieces";
import { API } from "./t39-stage";

export const parts = ["text","choice","yes-no","free-text","picture","slider","multi-select","dropdown","picture-answers","number","tick-box","zip","phone","card","scratch","sticky","loading-steps","spacer","legal","in-page-progress","addon-offer","section"];
export const entry = (part:string) => "part-" + (part==="section"?"headline":part==="spacer"?"divider":part);
export type Visit = {p:Ed; w:World; one:One; part:string; width:number; wire:Awaited<ReturnType<typeof answers>>};
export const path = (one:One) => "/sections/"+one.id;
export const mine = (one:One) => (m:string,url:string) => m==="PATCH" && url===API+path(one);
export const read = async ({w,one}:Visit) => (await w.s.send("GET",path(one))).content_json.components;
export const area = (p:Ed) => p.locator(panel);
export async function pick(v:Visit, tab="Content") {
  const {p,part,one}=v;
  const sel=part==="section"?"[data-outline-current-section]":`[data-outline-qid="${one.q}"] [data-outline-row]`;
  await p.locator(sel).first().evaluate((e:any)=>e.click());
  await frames(p);
  const t=vis(p,`[data-insp-tab-btn="${tab}"]`).first();
  if(await t.count()) await t.click();
  else if(tab!=="Content")throw Error("expected "+tab+" tab");
  await quiet(p);
  await toPanel(p);
}
export async function folds(p:Ed) {
  await area(p).locator("details").evaluateAll((els:any[])=>els.forEach(e=>e.open=true));
  await frames(p);
}
export async function saveAgain(v:Visit, tab="Content"){
  await saveSection(v.p);
  await reload(v.p);
  await pick(v,tab);
}
export const say=(s:unknown)=>String(s).replace(/\s+/g," ").slice(0,440);
export function requireThat(ok:unknown, pressed:string, saw:unknown, expected:unknown):asserts ok {
  if(!ok) throw Error(pressed+" | saw "+say(N(saw))+" | expected "+say(N(expected)));
}
export class Checks {
  bad:string[]=[];
  test(ok:unknown,action:string,saw:unknown,want:unknown){
    if(!ok)this.bad.push(action+" saw "+say(N(saw))+" expected "+say(N(want)));
  }
  async step(action:string,run:()=>Promise<unknown>){
    try {await run()}catch(e){this.bad.push(action+" "+say(e))}
  }
  end(){if(this.bad.length)throw Error(this.bad.join(" / "))}
}
export async function design(p:Ed,screen:string,region:Region={root:panel,panelSpacing:true,fits:true},shot=true){
  if(shot)await picture(p,screen);
  const issues=await judge(p,region);
  if(region.root===panel)issues.push(...twice(await labels(p,panel)));
  requireThat(!issues.length,"inspect "+screen,issues,"CMS design");
}
type Run=(v:Visit)=>Promise<void>;
type Row=(index:number,part:string,action:string,run:Run,fresh?:boolean)=>void;
// T261's lazy shop per describe. A failed action discards only its tab.
// Unchanged rows sharing a part reuse the live editor. Each piece owns its stage.
export function piece(n:number,width:number,hosts:string[],plan:(row:Row)=>void){
  describe("piece "+n+" "+width,()=>{
    let shop:Promise<World>|undefined, current:Visit|undefined;
    const seeded=new Set<string>();
    const originals=new Map<string,any>();
    async function at(part:string,fresh:boolean){
      if(!fresh && current?.part===part)return current;
      const old=current; current=undefined; await old?.p.close();
      const w=await (shop??=world([...new Set(hosts.map(entry))]));
      const key=entry(part), one=w.parts.get(key);
      if(!one)throw Error("open "+key+" "+w.failed.get(key));
      if(!seeded.has(part)){
        const data=await w.s.send("GET",path(one)), content=data.content_json;
        const c=content.components, a=c.find((x:any)=>x.question_id===one.q);
        if(part==="picture-answers")w.s.db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES ('right.webp','allparts/right.webp','image/png')").run();
        if(part==="spacer"){a.type="Spacer"; a.props={};delete a.design_overrides}
        if(part==="text" && hosts.includes("choice")){
          const choice=w.parts.get("part-choice")!;
          const source=(await w.s.send("GET",path(choice))).content_json.components[1];
          // Two answers share the available row above the selected text.
          delete source.props.dyn.choice_look;
          c.splice(c.indexOf(a),0,source);
        }
        if(part==="spacer"||part==="text"&&hosts.includes("choice"))await w.s.send("PATCH",path(one),{content_json:content});
        originals.set(part,content);
        seeded.add(part);
      }else if(fresh&&n===19){
        // Each retry starts from the untouched Text, without earlier inserted spans.
        await w.s.send("PATCH",path(one),{content_json:originals.get(part)});
      }
      let wire!:Visit["wire"];
      const p=await openEditor(w.s,one,width,async tab=>{wire=await answers(w.s,tab,mine(one))});
      const v={p,w,one,width,part,wire};
      current=v;
      return v;
    }
    afterAll(async()=>{await current?.p.close(); if(shop)await (await shop).close()},60000);
    plan((i,part,action,run,fresh=false)=>{
      it(title(i,width,part+" "+action),async()=>{
        try{
          const v=await at(part,fresh);
          await pick(v);
          await run(v);
        }catch(e){
          const failed=current;current=undefined;
          const seen=await failed?.p.locator(panel).first().innerText({timeout:500}).catch(()=>"");
          await failed?.p.close().catch(()=>{});
          throw Error(`${part} ${action} | ${say(e)} | saw ${say(seen)} | expected ${action}`);
        }
      },60000);
    });
  });
}
