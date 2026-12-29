import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { pairCards } from "../../scripts/looks-copy/pair";
import { observeCopyPair } from "../../scripts/looks-copy/to-v1";
import type { CaptureCard, Inv, ObsRow } from "../../scripts/looks-copy/types";
import { check } from "./dyn-t466-capture";

// Conductor archives only. No navigation, form submission, writes or provider access.
// T466_RUN points to a full measure.sh run, T466_B to its independent repeat.
// T466_STATE is the local copy's Miniflare state directory.
export const mission = process.env.MISSION || fileURLToPath(new URL("../../../../../", import.meta.url));
export const tool = (name:string) => createRequire(import.meta.url)(join(mission,"tools",name+".cjs"));
export const read = (path:string) => JSON.parse(readFileSync(path,"utf8"));
export const run = process.env.T466_RUN || join(mission,"local/runs/20261223T151800Z-full");
export const state = process.env.T466_STATE || join(run,"state");
export type Shot = CaptureCard & { url:string; frames:[number,number,string][]; picks?: Array<{
  what:string; inv?:Inv; inv150?:Inv; shots:string[];
}> };
type Walk = { cards:Shot[]; target?:string; stop:string; dir:string };
const loaded = new Map<string,Walk>();
export function load(dir:string):Walk {
  if (!loaded.has(dir)) {
    check("read measurement",dir,"cards.json in capture directory",existsSync(join(dir,"cards.json")));
    loaded.set(dir,{...read(join(dir,"cards.json")),dir});
  }
  return loaded.get(dir)!;
}
export type Funnel = "walk"|"wf";
export function walks(w:number,f:Funnel="walk",repeat=false) {
  const ref = load(join(mission,"evidence/measure/cap",f+"-orig-"+w));
  const dir = repeat ? process.env.T466_B ? join(process.env.T466_B,"cap") :
    join(mission,"local/caps/walk-ours-e8b2b564") : join(run,"cap");
  const local = load(join(dir,f+"-ours-"+w));
  check("verify local replay "+f,local.target,"local capture",/^local\b/.test(local.target||""));
  const pairs = pairCards(local.cards,ref.cards);
  return { ref,local,pairs };
}
export function inventory(c:CaptureCard) {
  const inv = c.inv || c.inv400;
  if (!inv) throw new Error("inspect "+c.n+" | saw no inventory | expected rendered boxes");
  return inv;
}
export function tapped(c:Shot) {
  const p = c.picks?.[0];
  const inv = p?.inv || p?.inv150;
  if (!inv) throw new Error("tap "+c.n+" | saw no answer inventory | expected picked boxes");
  return inv;
}
export function allChecks(actions:(()=>void)[]) {
  const errors:string[] = [];
  for (const action of actions) try {action()} catch(e) {
    errors.push(String(e instanceof Error ? e.message : e).split("\n")[0]!);
  }
  if (errors.length) throw new Error(errors.slice(0,3).join(" / ")+(errors.length>3 ? " +"+(errors.length-3)+" more" : ""));
}
export function samples(w:number, ids:(b:boolean)=>number[], measure:(o:Shot,u:Shot,rows:ObsRow[],label:string)=>void) {
  allChecks([false,true].flatMap(b=>ids(b).map(id=>()=>{
    const label = (b?"B":"A")+"-"+w+"-"+String(id).padStart(3,"0");
    const {pairs} = walks(w,"walk",b);
    const hits = pairs.filter(([,o])=>Number(o?.n)===id);
    const [u,o] = hits[0] || [];
    if (!u || !o || hits.length!==1) throw new Error("pair "+label+" | saw "+(u?hits.length:0)+" matches | expected one");
    measure(o,u,observeCopyPair(o,u,w),label);
  })));
}
export function stored<T>(sql:string):T[] {
  const dir=join(state,"v3/d1/miniflare-D1DatabaseObject");
  check("read local stored settings",dir,"D1 snapshot",existsSync(dir));
  const dbs=readdirSync(dir).filter(x=>x.endsWith(".sqlite"));
  for (const db of dbs) {
    const query=(q:string)=>execFileSync("sqlite3",["-init","/dev/null","-batch","-readonly","-json",join(dir,db),q],{encoding:"utf8",maxBuffer:16*1024*1024});
    if(query("select name from sqlite_master where name='leadgen_dyn_quote_settings'").trim()) return JSON.parse(query(sql)||"[]");
  }
  throw new Error("read settings | saw no funnel database | expected replay D1");
}
