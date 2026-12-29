import { isDeepStrictEqual } from "node:util";
import { it } from "vitest";

const keys = ["", "3-07", "7-476", "7-480", "7-470", "7-462", "8-067", "8-072",
  "8-074", "8-073", "8-075", "8-076", "8-078", "8-080", "8-081", "8-085",
  "8-084", "8-083", "8-086", "8-087", "8-090", "8-165", "8-088", "8-091", "8-089"];
const show = (x: unknown) => (JSON.stringify(x) ?? String(x)).slice(0, 240);
export function same(action: string, seen: unknown, expected: unknown) {
  if (!isDeepStrictEqual(seen, expected)) throw Error(action+" saw "+show(seen)+" expected "+show(expected));
}
export function row(n: number, name: string, body: (width: number) => Promise<void>, widths = [390,1280]) {
  for (const width of widths) it(`T469.1-${n} P10:R${keys[n]} ${name} ${width}`, async () => {
    try { await body(width); }
    catch (e) { throw Error(name+" "+width+" — "+String(e).replace(/\s+/g," ").slice(0,600)); }
  });
}
export async function each<T>(items: readonly T[], run: (item:T,index:number)=>Promise<void>) {
  const errors:string[]=[];
  for(const [i,item] of items.entries()) {
    try { await run(item,i); }
    catch(e) { errors.push(show(item).slice(0,65)+" "+String(e).replace(/\s+/g," ").slice(0,180)); }
  }
  if(errors.length) throw Error(errors.join(" | "));
}
