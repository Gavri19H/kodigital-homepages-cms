// T355, the one Save of Templates > Layout after a change in each of the six screens: refused, its answer lost, another window in between.
import { describe, expect, it } from "vitest";
import { dot, enter, inWorld, pick, stored, type World } from "./helpers/dyn-t127-page";
import { changed, control } from "./helpers/dyn-t355-2";
import { SIX, asks, ended, foreign, kept, lines, missing, pressSave, six, unstore } from "./helpers/dyn-t355-3";
import { plantText, type World as W125 } from "./helpers/dyn-t125-page";
const T = { timeout: 200_000 }, end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG ${out.join("\n")}`); expect(out).toEqual([]); };
const NOT = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
for (const width of [1280, 390]) describe(width + "px", () => {
  it(`T355-save-tpl-1 ${width}: refused: its line, nothing lost, nothing stored; the next press stores all six`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], base = stored(w); await six(w); for (const [as, line] of [["400", NOT], ["500", UNSURE]] as const) {
      w.answer = { to: /./, as, times: 99 }; await pressSave(w); const said = await lines(w); if (!said.some(t => t.includes(line))) out.push(`${as}: the page says ${JSON.stringify(said)} instead of ${line}`); out.push(...await foreign(w)); if (!await dot(w)) out.push(as + ": the dot is off"); if (changed(base, stored(w)).length) out.push(as + ": something is stored"); out.push(...(await missing(w)).map(x => `${as}: gone from the panel: ${x}`));
    }
    w.answer = null; await pressSave(w); if ((await lines(w)).length) out.push("after the good Save: " + await lines(w)); if (await dot(w)) out.push("after the good Save the dot is on"); out.push(...kept(w)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-1 " + width, out);
  }));
  it(`T355-save-tpl-2 ${width}: stored but the answer lost, then Save again: all six stored once, the line gone`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; await six(w); w.answer = { to: /./, as: "lost", times: 99 }; const from = w.writes.length; await pressSave(w); const said = await lines(w), first = w.writes.slice(from).map(x => x.method + x.path + x.body); console.log(`save-2 ${width}: the page says ${JSON.stringify(said)}; writes ${w.writes.slice(from).map(x => x.method + " " + x.path).join(", ")}`);
    if (said.some(t => t.includes(NOT))) out.push("it says not saved, and it is stored"); if (said.length && !said.some(t => t.includes(UNSURE))) out.push("it says " + said); if (!said.length && await dot(w)) out.push("no line, and the dot is on"); out.push(...await foreign(w), ...(await missing(w)).map(x => "gone from the panel: " + x));
    w.answer = null; const n = w.writes.length; await pressSave(w); const twice = w.writes.slice(n).filter(x => first.includes(x.method + x.path + x.body)).map(x => x.path); if (twice.length) out.push("sent a second time though stored: " + twice); if ((await lines(w)).length) out.push("after the second press: " + await lines(w)); if (await dot(w)) out.push("after the second press the dot is on");
    out.push(...kept(w)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-2 " + width, out);
  }));
  it(`T355-save-tpl-3 ${width}: another window saved in between: neither change is lost without a word`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; await six(w); await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { ...w.row().frame, back: { ...w.row().frame.back, label: "Otherwindow" } } });
    const other = () => Object.values(stored(w)).some(v => v.includes("Otherwindow")); if (!other()) throw new Error("the other window's Save isn't stored"); await pressSave(w); const said = await lines(w); console.log(`save-3 ${width}: the page says ${JSON.stringify(said)}; the other's label ${other() ? "stands" : "is gone"}; mine: ${kept(w).join(", ") || "stored"}`);
    if (!other()) out.push("the other window's label is overwritten" + (said.length ? "" : " without a word")); if (kept(w).length && !said.length) out.push("mine isn't stored, and no word: " + kept(w)); out.push(...(await missing(w)).map(x => "gone from the panel: " + x));
    await pressSave(w); const last = await lines(w); if (last.length) out.push("after the second press: " + last); if (!other()) out.push("the second press overwrites the other window's label"); out.push(...kept(w).map(x => "after the second press: " + x)); await enter(w); out.push(...(await missing(w)).map(x => "after a reload: " + x)); end("save-3 " + width, out);
  }));
  const said = async (w: World, row: string, what: string, from: number) => { const l = await lines(w); console.log(`${row} ${width}, ${what}: says ${JSON.stringify(l)}, dot ${await dot(w)}, sent ${w.writes.slice(from).map(x => x.method + " " + x.path.split("/").pop()).join(", ") || "nothing"}`); return l; };
  const lost = { to: /./, as: "lost", times: 99 } as NonNullable<W125["answer"]>;
  const unsure = async (w: World, what: string, l: string[]) => [...l.some(t => t.includes(UNSURE)) ? [] : [`${what}: the page says ${JSON.stringify(l)} instead of ${UNSURE}`], ...await dot(w) ? [] : [what + ": the dot is off"], ...await foreign(w)];
  /** The last press, then everything a person and the store must show, also after a reload. */
  const finish = async (w: World, row: string, before: string[]) => { w.answer = null; const n = w.writes.length; await pressSave(w); await said(w, row, "the last press", n); const out = (await ended(w, before, n, dot)).map(x => "after the last press: " + x); await enter(w); return [...out, ...(await missing(w)).map(x => "after a reload: " + x)]; };
  it(`T355-save-tpl-2 ${width}: only the answer of the second request lost: the next press sends nothing twice`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; await six(w); let k = 0; const n = w.writes.length; w.answer = { to: { test: () => ++k === 2 } as unknown as RegExp, as: "lost", times: 1 }; await pressSave(w); const l = await said(w, "second-lost", "first press", n);
    if (k < 2) throw new Error("the Save sends one request only: no second answer to lose"); if (l.some(t => t.includes(NOT))) out.push("it says not saved, and it is stored"); if (l.length) out.push(...await unsure(w, "first press", l)); else if (await dot(w)) out.push("no line, and the dot is on"); out.push(...kept(w).map(x => "after the first press: " + x), ...(await missing(w)).map(x => "gone from the panel: " + x));
    out.push(...await finish(w, "second-lost", w.writes.slice(n).map(asks))); end("second-lost " + width, out);
  }));
  it(`T355-save-tpl-2 ${width}: the answer lost and the reading after it fails too: line and dot stay, nothing is sent, the next press finishes`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; let cut = false, reads = 0; await w.page.route(/\/api\//, async r => { if (cut && r.request().method() === "GET") { reads++; return r.abort("connectionreset"); } return r.fallback(); });
    await six(w); const n = w.writes.length; w.answer = { ...lost }; cut = true; await pressSave(w); out.push(...await unsure(w, "answer and reading lost", await said(w, "no-read", "first press", n))); const before = w.writes.slice(n).map(asks); w.answer = null;
    for (const what of ["second press, still no reading", "third press, still no reading"]) { const m = w.writes.length, r = reads; await pressSave(w); out.push(...await unsure(w, what, await said(w, "no-read", what, m))); if (w.writes.length > m) out.push(what + ": sent without knowing what is stored"); if (reads === r) out.push(what + ": it doesn't read first"); }
    cut = false; out.push(...(await missing(w)).map(x => "gone from the panel: " + x), ...await finish(w, "no-read", before)); end("no-read " + width, out);
  }));
  it(`T355-save-tpl-2 ${width}: the connection drops and nothing is stored: line and dot stay, the next press stores all six`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], base = stored(w); await six(w); const n = w.writes.length; w.answer = { ...lost, as: "dropped" }; await pressSave(w); out.push(...await unsure(w, "dropped", await said(w, "dropped", "first press", n))); if (changed(base, stored(w)).length) throw new Error("something is stored: this row proves nothing");
    out.push(...(await missing(w)).map(x => "gone from the panel: " + x), ...await finish(w, "dropped", [])); end("dropped " + width, out);
  }));
  /** Another window reads what is stored and saves a change of its own. */
  const other = async (w: World, change: (f: any) => void) => { const r = await w.kit.send("GET", `/funnels/${w.funnel}/frame`) as any, b = typeof r.json === "function" ? await r.json() : r.body ?? r, f = (typeof b === "string" ? JSON.parse(b) : b).frame_config; change(f); await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: f }); };
  for (const [what, value, change] of [["the same setting", "Theirs", (f: any) => { f.images[0].alt = "Theirs"; }], ["another setting", "Otherwindow", (f: any) => { f.back = { ...f.back, label: "Otherwindow" }; }]] as const) it(`T355-save-tpl-3 ${width}: the answer lost, then another window changes ${what}: never overwritten without a word`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], theirs = () => Object.values(stored(w)).includes(JSON.stringify(value)); await six(w); let n = w.writes.length; w.answer = { ...lost }; await pressSave(w); await said(w, "lost+other", "first press", n); w.answer = null; await other(w, change); if (!theirs()) throw new Error("the other window's Save isn't stored");
    for (const press of ["second press", "third press"]) { n = w.writes.length; await pressSave(w); const l = await said(w, "lost+other", `${press}, ${what}, theirs ${theirs() ? "stands" : "is gone"}`, n); if (!theirs()) { out.push(`${press}: the other window's ${value} is overwritten, the page says ${JSON.stringify(l)}`); break; } if (value === "Theirs" && !l.length) out.push(press + ": the other window's word stands, mine isn't stored, and no word of it"); out.push(...(await foreign(w)).filter(t => !/changed in another tab or by someone else/.test(t))); /* the page's own sentence, and here it is true */ }
    if (value === "Otherwindow") out.push(...await finish(w, "lost+other", [])); else if (kept(w).length && !(await lines(w)).length) out.push("not all six are stored, and no word: " + kept(w)); end("lost+other " + width, out);
  }));
  it(`T355-save self test ${width}: each check of the Save sees its planted fault`, T, () => inWorld(width, {}, async w => {
    await six(w); let n = w.writes.length; await pressSave(w); const good = await ended(w, [], n, dot); expect(good).toEqual([]); const before = w.writes.slice(n).map(asks), blind: string[] = [], seen = async (what: string, re: RegExp, first: string[] = []) => { const x = await ended(w, first, n, dot); if (!x.some(t => re.test(t))) blind.push(`${what}: ${x.join(", ") || "nothing seen"}`); };
    const row = w.row() as { frame: unknown; theme: unknown }, back = () => w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(row.frame), JSON.stringify(row.theme), w.funnel); console.log(`stored ${width}: ` + Object.entries(stored(w)).filter(([k, v]) => SIX.some(([, is]) => is(k, v))).map(x => x.join("=")).join(", ").slice(0, 900));
    for (const [what, is] of SIX) { unstore(w, is); await seen(what + " not stored", { "Free text": /words stand 0/, Images: /picture stands 0/ }[what] ?? new RegExp(what + " isn't stored")); back(); }
    const last = w.writes[w.writes.length - 1]!; w.writes.push({ ...last }); await seen("sent twice in one press", /sent twice/); w.writes.pop(); n = w.writes.length; w.writes.push({ ...last }); await seen("sent again by the next press", /sent twice/, before); w.writes.pop();
    await plantText(w.page, UNSURE); await seen("the line of a lost answer left", /the line stays/); await enter(w); await plantText(w.page, NOT); await seen("the line of a refusal left", /the line stays/);
    await enter(w); if (await dot(w)) blind.push("the dot is on after a reload"); await pick(w, await control(w, { place: "Layout Background", name: /^Style$/, kind: /choice|list/ }), /^Flat$/); await seen("the dot left on", /the dot stays on/); expect(blind).toEqual([]);
  }));
});
