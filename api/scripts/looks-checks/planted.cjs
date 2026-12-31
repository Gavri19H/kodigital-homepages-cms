#!/usr/bin/env node
// Nine holes check 4 once had, each planted again: check 4 must be red with the plant and green without. One line per hole.
// node api/scripts/looks-checks/planted.cjs <version folder>   Exit 0: all nine hold; 1: a hole is open again.
// 1a and 5a run in the editor; the others run the real checkRow over stubbed readers. The plants change no file.
const fs = require("node:fs"), path = require("node:path"), Module = require("node:module");
const file = path.join(__dirname, "shown-saved-page.cjs"), real = require(file);

/** Check 4 once more, with its readers open to stubs. */
function stubbed(edit = s => s) {
  const names = "openRow, storedOf, shown, calm, openPage, act, until, reopen, openAgain", m = new Module(file, module);
  m.filename = file; m.paths = module.paths;
  m._compile(edit(fs.readFileSync(file, "utf8")).replace(/^#!.*/, "").replace("const shown = h =>", "let shown = h =>")
    .replace("module.exports = {", `module.exports = { set: o => { ({ ${names} } = { ${names}, ...o }); },`), file);
  return m.exports;
}
/** One row over made-up readings: a list per reading, one entry per state (at first, after "named", after "exact"). */
async function rowOf({ canvas, page, shows = ["", "13", "7"], kind = "scalar", refuse, noPage, late = 0, edit }) {
  const C = stubbed(edit), lines = [], say = C.reporter(l => lines.push(l)); let state = 0, reads = 0; // late: so many readings after a reload still show other words
  say.lacks = () => {};
  const at = list => list[Math.min(state, list.length - 1)], draws = width => ({ style: { "div words": "x" }, size: { "div width": width } });
  C.set({ openRow: async (walk, row) => ({ walk, row, place: {}, kind: "looks", box: {} }), storedOf: () => ({ value: [0, 13, 7][state] }), until: async (read, fits) => { let v; for (let i = 0; i < 9; i++) if (fits(v = await read())) break; return v; }, reopen: async () => { reads = late; }, openAgain: async () => {},
    shown: async () => { const v = reads-- > 0 ? "Saved screen" : at(shows); return { named: v, exact: v, refused: "" }; }, calm: async () => draws(at(canvas)),
    openPage: async () => { if (noPage) throw Error("the page never got ready"); return draws(at(page)); },
    act: async (h, step) => { const to = { named: 1, exact: 2 }[step]; if (!to) return null; state = to; return { want: shows[Math.min(to, shows.length - 1)] }; } });
  const walk = { width: 390, p: { evaluate: async () => true }, kit: { shared: { saveSection: async () => { if (refuse) throw Error("expected PATCH response"); } } } };
  await C.checkRow(walk, { part: "Stub", id: "stub/row", control: { t: "size" }, binding: { kind }, map: {} }, say);
  say.end(); return { n: say.n, lines };
}
/** An old line of the check put back; a line that is no longer there stops the proof. */
const back = (now, old) => s => { if (s.split(now).length !== 2) throw Error("the check no longer has the line " + now); return s.replace(now, () => old); };
/** A number box over a right product whose part draws `own` px by itself: exact, emptied, left. loses: the box goes back and Save has nothing to send. gone: emptied, the box goes away and the row shows these words. */
async function numberRow({ own, loses, gone, edit }) {
  const C = stubbed(edit), lines = [], say = C.reporter(l => lines.push(l)); let value = null, typed, away = false;
  say.lacks = () => {};
  const draws = async () => ({ style: { "div words": "x" }, size: { "div height": `${value ?? own}px` } });
  C.set({ openRow: async (walk, row) => ({ walk, row, place: {}, kind: "looks", box: {} }), storedOf: () => value === null ? {} : { value }, until: async read => read(), reopen: async () => {}, openAgain: async () => {},
    shown: async () => away ? { named: gone, exact: null, refused: "" } : { named: gone ? "Not set" : "", exact: value === null ? "" : String(value), refused: "" }, calm: draws, openPage: draws,
    act: async (h, step) => {
      const field = { evaluate: async f => /localName/.test(String(f)) ? { number: true, lines: false } : away ? Promise.reject(Error("Timeout: the box is gone")) : true, count: async () => away ? 0 : 1 };
      if (step === "exact") { typed = value === 13 ? 17 : 13; return { want: String(typed), field, number: true }; }
      if (step !== "emptied" || value === null) return null;
      typed = null; return { want: "", field };
    } });
  const press = async () => { if (typed !== undefined && !loses) { value = typed; away = !!gone && typed === null; } typed = undefined; };
  const walk = { width: 390, p: { evaluate: async () => true, keyboard: { press }, frameLocator: () => ({ locator: () => ({ evaluate: draws }) }) },
    kit: { shared: { saveSection: async () => { if (loses) throw Error("expected PATCH response"); } } } };
  await C.checkRow(walk, { part: "Stub", id: "stub/number", control: { t: "size" }, binding: { kind: loses === undefined ? "scalar" : "widget" }, map: {} }, say);
  say.end(); return { n: say.n, lines };
}
const drawnWell = { canvas: ["10px", "13px", "7px"], page: ["10px", "13px", "7px"] };

const holes = [
  ["1b a stored exact value that nothing draws", async plant => {
    const r = await rowOf(plant ? { canvas: ["10px", "13px", "13px"], page: ["10px", "13px", "13px"] } : drawnWell);
    return { red: r.n.wrong === 1 && r.lines.some(l => /\| exact \|.*neither canvas nor page/.test(l)), green: r.n.right === 1, lines: r.lines };
  }],
  ["1c an edit of a widget row that the editor loses", async plant => {
    const r = await rowOf({ ...drawnWell, kind: "widget", refuse: true, shows: plant ? undefined : [""] });
    return { red: r.n.wrong === 1 && r.lines.some(l => /the edit is lost/.test(l)), green: r.n.wrong === 0 && r.lines.some(l => /a tool, not a value/.test(l)), lines: r.lines };
  }],
  ["1b the first number typed is the size already drawn, at step left", async plant => {
    // the plant is the old line: a second number for step exact only
    const r = await numberRow({ own: 13, edit: plant ? back(`["exact", "left"].includes(step) && did.number`, `step === "exact" && did.number`) : undefined });
    return { red: r.n.wrong === 1 && r.lines.some(l => /\| left \|.*neither canvas nor page/.test(l)), green: r.n.right === 1 && r.n.wrong === 0, lines: r.lines };
  }],
  ["1c a number typed, and the box goes back to the old value", async plant => {
    const r = await numberRow({ own: 10, loses: plant }), lost = l => /\| exact \|.*the edit is lost: "13" was picked or typed/.test(l);
    // with the old line back the check doesn't see it
    const old = await numberRow({ own: 10, loses: true, edit: back("(picked || after.named", "(after.named") });
    return { red: r.n.wrong === 1 && r.lines.some(lost) && old.n.wrong === 0, green: r.n.right === 1 && r.n.wrong === 0, lines: r.lines };
  }],
  ["1e the emptied box goes away, and the row shows a value instead of \"Not set\"", async plant => {
    const r = await numberRow({ own: 10, gone: plant ? "Small" : "Not set" }), went = l => /\| emptied \| shown "?Small.*the box went away on emptying and Enter/.test(l);
    // the old line asked the box that is gone for the cursor: red on a right row
    const old = await numberRow({ own: 10, gone: "Not set", edit: back(`step === "emptied" && !await did.field.count()`, "false") });
    return { red: r.n.wrong === 1 && r.lines.some(went) && old.n.wrong === 1, green: r.n.right === 1 && r.n.wrong === 0, lines: r.lines };
  }],
  ["1f the picked value never comes back after the reload", async plant => {
    const r = await rowOf({ ...drawnWell, late: plant ? Infinity : 2 }), other = l => /\| named \| shown "?Saved screen.*after Save the row shows another value/.test(l);
    // the old line read once: red on a row that only shows it late
    const old = await rowOf({ ...drawnWell, late: 2, edit: back("const back = await until(() => shown(h), v => !", "const back = await shown(h); (v => !") });
    return { red: r.n.wrong === 1 && r.lines.some(other) && old.n.wrong === 1, green: r.n.right === 1 && r.n.wrong === 0, lines: r.lines };
  }],
  ["1d one page that never gets ready", async plant => {
    const r = await rowOf({ ...drawnWell, noPage: plant });
    return { red: r.n.not === 1 && r.lines.some(l => /first reading ended/.test(l)), green: r.n.right === 1, lines: r.lines };
  }],
];
const browser = [
  ["1a a width the page takes and the canvas ignores", async (plant, walk) => {
    const row = real.listRows(walk.kit, { only: "part-button/style/width" }).find(r => !r.cannot), lines = [], say = real.reporter(l => lines.push(l));
    say.lacks = () => {};
    // the plant: while the mark is set, the canvas's own document holds a rule that keeps every button 320 px wide
    if (!walk.canPlant) { walk.canPlant = true; await walk.p.addInitScript(() => {
      const put = () => { try {
        const doc = sessionStorage.getItem("planted") && document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
        if (doc?.head && !doc.getElementById("planted")) doc.head.append(Object.assign(doc.createElement("style"), { id: "planted",
          textContent: "button:is([data-question-id],[data-question-id] *){width:320px!important;max-width:320px!important;min-width:0!important}" }));
      } catch { /* the frame loads */ } requestAnimationFrame(put); };
      if (window === top) put();
    }); }
    await walk.p.evaluate(on => on ? sessionStorage.setItem("planted", "1") : sessionStorage.removeItem("planted"), plant);
    try { await real.checkRow(walk, row, say); } finally { await walk.p.evaluate(() => sessionStorage.removeItem("planted")); }
    return { red: say.n.wrong === 1 && lines.some(l => /canvas has another size/.test(l)), green: say.n.right === 1, lines };
  }],
  ["5a a row whose catalogue tab the panel doesn't have", async (plant, walk) => {
    const row = real.listRows(walk.kit, { only: "part-choice/action/" }).find(r => !r.cannot);
    // the plant takes the row out of the panel: then it must be a line of its own, never opened
    const h = await real.openRow(walk, plant ? { ...row, id: row.id + "/gone", map: undefined } : row);
    return { red: /can't be opened/.test(h.why ?? ""), green: !h.why && await h.box.isVisible(), lines: [`${row.id}, tab ${row.tab}: ${h.why ?? "opened"}`] };
  }],
];

async function main() {
  const { api } = real.readArgs(); let open = 0;
  const judge = async ([name, run], walk) => {
    let bad, good;
    try { bad = await run(true, walk); good = await run(false, walk); } catch (e) { bad ??= { lines: [String(e.message).slice(0, 300)] }; good ??= { lines: [String(e.message).slice(0, 300)] }; }
    const holds = !!bad.red && !!good.green; if (!holds) open++;
    console.log(`${holds ? "HOLDS" : "OPEN"} | ${name} | with the plant ${bad.red ? "red" : "NOT RED"} | without ${good.green ? "green" : "NOT GREEN"}`);
    if (!holds) console.log([...bad.lines, "--", ...good.lines].map(l => "  " + l).join("\n"));
  };
  for (const hole of holes) await judge(hole);
  const kit = await real.load(api);
  try { const walk = await real.openWalk(kit, 390); try { for (const hole of browser) await judge(hole, walk); } finally { await walk.close(); } } finally { await kit.stop(); }
  console.log(`COUNT | ${holes.length + browser.length} holes | open ${open}`);
  return open ? 1 : 0;
}
main().then(code => process.exit(code), e => { console.error(`STOPPED | ${e.message}`); process.exit(2); });
