// T355, the one Save of Templates > Layout after a change in each of the six screens: refused, its answer lost, another window in between.
import { describe, expect, it } from "vitest";
import { dot, enter, inWorld, pick, stored, type World } from "./dyn-t127-page";
import { changed, control } from "./dyn-t355-2";
import { SIX, asks, ended, foreign, kept, lines, missing, pressSave, six, unstore } from "./dyn-t355-3";
import { plantText, until, type World as W125 } from "./dyn-t125-page";
const T = { timeout: 200_000 }, end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG ${out.join("\n")}`); expect(out).toEqual([]); };
const NOT = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
export function recovery(){
for (const width of [1280, 390]) describe(width + "px", () => {
  it(`T424.1-3 S0:FRAME-RETRY-OWN-CONFLICT refused ${width}: refused: its line, nothing lost, nothing stored; the next press stores all six`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], base = stored(w); await six(w); for (const [as, line] of [["400", NOT], ["500", UNSURE]] as const) {
      w.answer = { to: /./, as, times: 99 }; await pressSave(w); const said = await lines(w); if (!said.some(t => t.includes(line))) out.push(`${as}: the page says ${JSON.stringify(said)} instead of ${line}`); out.push(...await foreign(w)); if (!await dot(w)) out.push(as + ": the dot is off"); if (changed(base, stored(w)).length) out.push(as + ": something is stored"); out.push(...(await missing(w)).map(x => `${as}: gone from the panel: ${x}`));
    }
    w.answer = null; await pressSave(w); if ((await lines(w)).length) out.push("after the good Save: " + await lines(w)); if (await dot(w)) out.push("after the good Save the dot is on"); out.push(...kept(w)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-1 " + width, out);
  }));
  it(`T424.1-3 S0:FRAME-RETRY-OWN-CONFLICT lost ${width}: stored but the answer lost, then Save again: all six stored once, the line gone`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; await six(w); w.answer = { to: /./, as: "lost", times: 99 }; const from = w.writes.length; await pressSave(w); const said = await lines(w), first = w.writes.slice(from).map(x => x.method + x.path + x.body); console.log(`save-2 ${width}: the page says ${JSON.stringify(said)}; writes ${w.writes.slice(from).map(x => x.method + " " + x.path).join(", ")}`);
    if (said.some(t => t.includes(NOT))) out.push("it says not saved, and it is stored"); if (said.length && !said.some(t => t.includes(UNSURE))) out.push("it says " + said); if (!said.length && await dot(w)) out.push("no line, and the dot is on"); out.push(...await foreign(w), ...(await missing(w)).map(x => "gone from the panel: " + x));
    w.answer = null; const n = w.writes.length; await pressSave(w); const twice = w.writes.slice(n).filter(x => first.includes(x.method + x.path + x.body)).map(x => x.path); if (twice.length) out.push("sent a second time though stored: " + twice); if ((await lines(w)).length) out.push("after the second press: " + await lines(w)); if (await dot(w)) out.push("after the second press the dot is on");
    out.push(...kept(w)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-2 " + width, out);
  }));
});
}
