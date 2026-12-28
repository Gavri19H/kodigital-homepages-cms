// T355, the one Save of Templates > Layout: the progress bar's Width goes by a frame request of its own, and that one is refused;
// and another window adds a picture or a text in between: after my Save the panel shows it, and my next Save keeps it.
import { describe, expect, it } from "vitest";
import { dot, enter, go, inWorld, openFolds, press, put, reads, says, scan, stored, until, type World } from "./helpers/dyn-t127-page";
import { SETTINGS, changed, control, use, type Setting } from "./helpers/dyn-t355-2";
import { asks, foreign, lines, pressSave } from "./helpers/dyn-t355-3";
const T = { timeout: 200_000 }, NOT = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.", WIDTH = /row_width$|progress\.width$/, LOGO = /header_logo\.place\.variant$|header\.logo_size$/;
const end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG\n${out.join("\n")}`); expect(out).toEqual([]); };
const LOST = () => ({ to: /./, as: "lost", times: 99 }) as World["answer"];
/** Picks another choice than the one that stands there. */
const other = async (w: World, s: Setting) => { const c = await control(w, s), v = c.opts.find(o => o !== reads(c) && !/theme|template|own/i.test(o))!; await use(w, c, v); return v; };

for (const width of [1280, 390]) describe(width + "px", () => {
  it(`T355-save-tpl-1 ${width}: the request of Width refused: its line, the pick and the dot stay, the next press stores it once`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; for (const [row, as, logo] of [["Width alone, 400", "400", ""], ["Width alone, 500", "500", ""], ["Logo size and Width, the second 400", "400", "with"], ["Logo size with its answer lost, then Width, 400", "400", "lost"]] as const) {
      const base = stored(w), bad = (x: string) => out.push(`${row}: ${x}`), from = w.writes.length; if (logo) await other(w, SETTINGS.size); if (logo === "lost") { w.answer = LOST(); await pressSave(w); w.answer = null; }
      const picked = await other(w, SETTINGS.width), n = w.writes.length; let k = 0; w.answer = { to: logo === "with" ? { test: () => ++k === 2 } as unknown as RegExp : /./, as, times: 99 }; await pressSave(w); w.answer = null;
      const said = (await says(w.page)).filter(t => /not saved|not confirmed|try again|unsaved changes in/i.test(t)), line = as === "500" ? UNSURE : NOT, first = w.writes.slice(from).map(asks); console.log(`[second] ${width} ${row}: says ${JSON.stringify(said)}, dot ${await dot(w)}, sent ${w.writes.slice(n).map(x => x.path.split("/").pop())}, stored ${changed(base, stored(w))}`);
      if (logo === "with" && k < 2) throw new Error("the Save sends one request only"); if (!said.some(t => t.includes(line))) bad(`the page says ${JSON.stringify(said)} instead of ${line}`); if (said.some(t => /unsaved changes in/i.test(t))) bad("it names a place: " + said); (await foreign(w)).forEach(bad);
      if (!await dot(w)) bad("the dot is off"); if (changed(base, stored(w)).some(p => WIDTH.test(p))) bad("Width is stored"); if (logo && !changed(base, stored(w)).some(p => LOGO.test(p))) bad("Logo size isn't stored"); const shown = reads(await control(w, SETTINGS.width)); if (shown !== picked) bad(`the panel says ${shown} instead of ${picked}`);
      const m = w.writes.length; await pressSave(w); const sent = w.writes.slice(m).map(asks), keys = changed(base, stored(w)); if ((await lines(w)).length) bad("after the next press: " + await lines(w)); if (await dot(w)) bad("after the next press the dot is on");
      if (sent.length !== 1) bad(`the next press sends ${sent.length} requests`); if (logo && sent.includes(first[0]!)) bad("Logo size is sent again"); if (keys.filter(p => WIDTH.test(p)).length !== 1) bad(`Width is stored in ${keys.filter(p => WIDTH.test(p)).length} places`);
      await enter(w); const back = reads(await control(w, SETTINGS.width)); if (back !== picked) bad(`after a reload the panel says ${back} instead of ${picked}`);
    }
    end("second " + width, out);
  }));
  // ---- another window ----
  const picture = (id: string) => ({ url: `https://pictures.example/${id}.png`, of: { id: "img_" + id, url: `https://pictures.example/${id}.png`, alt: id, slot: "above_section", size: "m", align: "left" } }), words = (id: string) => ({ url: `Words of ${id}`, of: { id: "ft_" + id, slot: "above_section", align: "left", blocks: [{ type: "paragraph", text: `Words of ${id}` }] } });
  const show = async (w: World, place: string) => { await go(w, "Layout " + place); await openFolds(w.page); }, has = async (w: World, v: string) => (await scan(w.page)).some(c => c.value === v), kept = (w: World, v: string) => Object.values(stored(w)).filter(x => x === JSON.stringify(v)).length;
  const theirs = async (w: World, key: "images" | "free_text", entry: object, v: string) => { const f = w.row().frame as any; await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: { ...f, [key]: [...f[key] ?? [], entry] } }); if (!kept(w, v)) throw new Error("the other window's Save isn't stored"); };
  const mine = async (w: World, place: string, v: string) => { await show(w, place); const add = (await scan(w.page)).filter(c => c.kind === "button" && /^\+|^add\b/i.test(c.name) && !/theme|variable|block/i.test(c.name)).pop()!; await press(w, add); await w.page.waitForTimeout(400); await openFolds(w.page);
    for (const [name, x] of place === "Images" ? [[/address|url/i, v], [/description|alt/i, "Mine"]] as const : [[/^text$|words/i, v]] as const) { const c = (await scan(w.page)).filter(c => c.kind === "text" && name.test(c.name) && !c.value).pop(); if (!c) throw new Error(`no empty ${name} in ${place}`); await put(w, c, x); } };
  for (const [place, key, make] of [["Images", "images", picture], ["Free text", "free_text", words]] as const) it(`T355-save-tpl-3 ${width}: another window adds one under ${place}: after my Save it stands in my panel, and my own beside it`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; for (const how of ["ordinary", "lost"]) {
      const a = make("theirs" + how), b = make("mine" + how), bad = (x: string) => out.push(`${how}: ${x}`); await show(w, place); await other(w, SETTINGS.size); if (how === "lost") { w.answer = LOST(); await pressSave(w); w.answer = null; }
      await theirs(w, key, a.of, a.url); await pressSave(w); if ((await lines(w)).length) bad("my Save says " + await lines(w)); if (!kept(w, a.url)) bad("my Save takes theirs away"); await show(w, place); if (!await has(w, a.url)) bad("theirs isn't in my panel");
      await mine(w, place, b.url); await pressSave(w); if ((await lines(w)).length) bad("the Save of mine says " + await lines(w)); for (const [who, x] of [["theirs", a], ["mine", b]] as const) if (kept(w, x.url) !== 1) bad(`${who} is stored ${kept(w, x.url)} times after the Save of mine`); await enter(w);
    }
    end(`their ${place} ${width}`, out);
  }));
  it(`T355-save-tpl-3 ${width}: typed while the panel takes over the other window's picture: nothing of it is lost`, T, () => inWorld(width, {}, async w => {
    const out: string[] = []; for (const how of ["ordinary", "lost"]) {
      const a = picture("theirs" + how), b = picture("mine" + how), wide = how === "lost" ? "840" : "820", bad = (x: string) => out.push(`${how}: ${x}`); await show(w, "Images"); await other(w, SETTINGS.size); if (how === "lost") { w.answer = LOST(); await pressSave(w); w.answer = null; } await theirs(w, "images", a.of, a.url);
      let go = () => {}, held = 0; const gate = new Promise<void>(ok => { go = ok; }), wait = async (r: any) => { held++; await gate; await r.fallback(); }; await w.page.route(/\/frame(\?.*)?$/, wait); const saved = pressSave(w); if (!await until(w.page, () => held, Boolean, 5000)) throw new Error("the Save asks for no frame");
      try { await use(w, await control(w, SETTINGS.content), wide); await mine(w, "Images", b.url); } finally { go(); } await saved; await until(w.page, () => w.busy, x => x === 0); await w.page.waitForTimeout(800); await w.page.unroute(/\/frame(\?.*)?$/, wait);
      if (!await dot(w)) bad("the dot is off"); const shown = reads(await control(w, SETTINGS.content)); if (shown !== wide) bad(`Content width says ${shown} instead of ${wide}`); await show(w, "Images"); for (const [who, x] of [["theirs", a], ["mine", b]] as const) if (!await has(w, x.url)) bad(`${who} isn't in my panel`);
      const n = w.writes.length; await pressSave(w); console.log(`[typed] ${width} ${how}: says ${JSON.stringify(await lines(w))}, dot ${await dot(w)}, sent ${w.writes.length - n}`); if ((await lines(w)).length) bad("the next Save says " + await lines(w)); for (const [who, x] of [["theirs", a.url], ["mine", b.url]] as const) if (kept(w, x) !== 1) bad(`${who} is stored ${kept(w, x)} times`); if (!Object.entries(stored(w)).some(([p, v]) => /max_width_px$/.test(p) && v === wide)) bad("Content width isn't stored"); await enter(w);
    }
    end(`typed ${width}`, out);
  }));
});
