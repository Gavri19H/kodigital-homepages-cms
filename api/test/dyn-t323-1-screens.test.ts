// T323.1, cases 1, 3, 4, 5, 6: each choice of Back button, Background, Header, Logo and Logo alignment, from the press to the visitor's page.
// Written blind, from the batch page alone. RUN (from api): npx vitest run test/dyn-t323-1-screens.test.ts -t "T323.1-4" (or "390", "T323 stays").
import { afterEach, describe, it } from "vitest";
import { openKit, type Obj } from "./helpers/t02-nothing-lost";
import { BEFORE, BESIDE, Funnel, Lines, N, PANEL, ROLE, SETTINGS, WIDTHS, drawn, fits, neighbours, numbers, setting, wanted, type Choice, type Key, type Kit, type Seen } from "./helpers/dyn-t323-screens";

const TIME = 220_000;
let kit: Kit | null = null;
afterEach(async () => { await kit?.close(); kit = null; }, 60_000);
const start = async (width: number, screen: Obj | null = {}, call = false) => { kit = await openKit({ hasTouch: width === 390 }); return Funnel.make(kit, width, screen, call); };
const label = (c: Choice) => c.kind === "colour" ? `${c.name} brand_primary` : c.kind === "image" ? `${c.name} hero.webp` : c.name;
/** Save, reload, then the panel, the store, the canvas and the visitor's page. */
async function saved(say: Lines, f: Funnel, key: Key, c: Choice, before: { canvas: Seen; walk: Awaited<ReturnType<Funnel["visit"]>>; progress: string; places: Record<string, string[]>; mine?: Obj }) {
  const s = setting(key), what = c.name;
  const wrote = await f.save(); say.is(`${what}: Save writes the funnel's screens once`, [200], wrote.map(w => w.status));
  say.is(`${what}: stored on this screen, the rest of its row kept`, { ...(before.mine ?? BESIDE), ...c.stored }, f.mine(), same({ ...(before.mine ?? BESIDE), ...c.stored }, f.mine()));
  say.is(`${what}: one row for this screen, none for the others`, [f.middle], f.screens().map(x => x.section));
  say.is(`${what}: stored in one place`, ["leadgen_dyn_quote_settings:flow"], f.added(s.fields, before.places[key]!));
  say.is(`${what}: Counter and Progress stored as before`, before.progress, f.words("progress"));
  await f.open(); await f.settings();
  say.is(`${what}: after reload the panel says`, label(c), await f.says(key));
  const paint = c.kind === "colour" ? await f.themeColour("canvas") : "", w = wanted(before.canvas, c, paint);
  drawn(say, `${what}: after reload the canvas`, await f.canvas(x => fits(x, w)), w);
  let colour = ""; const walk = await f.visit(async p => { if (c.kind === "colour") colour = await f.themeColour(p); });
  const v = wanted(before.walk.middle, c, colour);
  drawn(say, `${what}: the visitor's page`, walk.middle, v); drawn(say, `${what}: the visitor's page after Back`, walk.again, v);
  if (c.kind) {
    if (walk.edges.middle === "covered") say.note(`${what}: a bare spot of the background`, "none in the window: judged by its computed style above");
    else say.is(`${what}: a bare spot of the background is painted anew, forward and after Back`, [true, true], [walk.edges.middle !== before.walk.edges.middle, walk.edges.again !== before.walk.edges.again]);
    if (c.kind === "colour") say.is(`${what}: another colour than before`, "not " + before.walk.middle.colour, colour, !!colour && colour !== before.walk.middle.colour);
    else say.is(`${what}: the picture is asked for`, "at least once", walk.pictures, walk.pictures > 0);
  }
  neighbours(say, what, before.walk, walk);
}
const same = (a: Obj, b: Obj) => N(Object.entries(a).sort()) === N(Object.entries(b).sort());
async function ready(f: Funnel) {
  const walk = await f.visit(), progress = f.words("progress"), flow = f.words("flow");
  const places = Object.fromEntries(SETTINGS.map(s => [s.key, f.places(s.fields)]));
  await f.open(); await f.settings();
  return { walk, progress, flow, places, canvas: await f.canvas() };
}
/** The trials below prove nothing where the funnel doesn't show a logo and Back to begin with. */
function shows(say: Lines, b: { walk: { middle: Seen }; canvas: Seen }, call = false) {
  const w: Partial<Seen> = { header: true, logo: true, ...(call ? { call } : { side: "centre" }), back: "words", image: "none" };
  drawn(say, "to begin with, the visitor's page", b.walk.middle, w); drawn(say, "to begin with, the canvas", b.canvas, w);
}

for (const width of WIDTHS) describe(`${width}`, () => {
  it(`T323 opening: every control and every place that is read ${width}`, async () => {
    const say = new Lines("opening", width), f = await start(width), b = await ready(f); shows(say, b);
    for (const s of SETTINGS) {
      const names = await f.row(s.key).getByRole("button").filter({ visible: true }).allInnerTexts();
      say.is(`${s.name} offers its choices`, ["Theme", ...s.choices.map(c => c.name)].sort(), names.map(n => n.trim()).filter(n => !/^Reset/.test(n)).sort());
    }
    say.note("the canvas", N(b.canvas)); for (const k of ["first", "middle", "last", "again"] as const) say.note(`the page, ${k}`, N(b.walk[k]));
    say.note("panel", (await f.editor!.locator(PANEL).filter({ visible: true }).first().innerText()).replace(/\s+/g, " ").slice(0, 500));
    say.end();
  }, TIME);

  for (const s of SETTINGS) {
    for (const c of s.choices) it(`${s.id} ${s.name}: ${c.name}, picked, saved, loaded again ${width}`, async () => {
      const say = new Lines(s.id, width), f = await start(width, {}, s.key === "logo"), b = await ready(f); shows(say, b, s.key === "logo");
      say.is(`${c.name}: before the press the panel says`, "Theme", await f.says(s.key));
      await f.pick(say, s.key, c);
      say.is(`${c.name}: the panel says`, label(c), await f.says(s.key));
      const paint = c.kind === "colour" ? await f.themeColour("canvas") : "", w = wanted(b.canvas, c, paint);
      drawn(say, `${c.name}: the canvas follows before Save`, await f.canvas(x => fits(x, w)), w);
      await saved(say, f, s.key, c, b); say.end();
    }, TIME);

    it(`${s.id} ${s.name}: back to Theme is as before the first press ${width}`, async () => {
      const say = new Lines(s.id, width), f = await start(width, {}, s.key === "logo"), b = await ready(f), c = s.choices[0]!; shows(say, b, s.key === "logo");
      await f.pick(say, s.key, c); await f.save(); say.is(`${c.name} was stored first`, true, s.fields.some(k => k in f.mine()));
      await f.open(); await f.settings(); await f.pick(say, s.key, "Theme");
      say.is("Theme: the panel says", "Theme", await f.says(s.key));
      drawn(say, "Theme: the canvas before Save", await f.canvas(x => N(x) === N(b.canvas)), b.canvas);
      say.is("Theme: Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
      say.is("Theme: the store as before the first press", b.flow, f.words("flow")); say.is("Theme: nothing of it is left", [], f.added(s.fields, b.places[s.key]!));
      say.is("Theme: Counter and Progress stored as before", b.progress, f.words("progress"));
      await f.open(); await f.settings(); say.is("Theme: after reload the panel says", "Theme", await f.says(s.key));
      drawn(say, "Theme: after reload the canvas", await f.canvas(x => N(x) === N(b.canvas)), b.canvas);
      const walk = await f.visit(); say.is("Theme: the visitor's page as before", b.walk.middle, walk.middle); say.is("Theme: the visitor's page after Back as before", b.walk.again, walk.again);
      say.is("Theme: the edge of the window painted as before", true, walk.edges.middle === b.walk.edges.middle); neighbours(say, "Theme", b.walk, walk); say.end();
    }, TIME);

    it(`${s.id} ${s.name}: Undo and Redo ${width}`, async () => {
      const say = new Lines(s.id, width), f = await start(width, {}, s.key === "logo"), c = s.choices[0]!; await f.open(); await f.settings();
      const canvas = await f.canvas(); await f.pick(say, s.key, c);
      const paint = c.kind === "colour" ? await f.themeColour("canvas") : "", w = wanted(canvas, c, paint); drawn(say, `${c.name}: the canvas`, await f.canvas(x => fits(x, w)), w);
      // Background takes two presses (the kind, then its colour): Undo until the panel says Theme, at most twice.
      let steps = 0, did = { how: "", no: "" };
      do { did = await f.step("undo", s.key); if (did.no) break; steps++; say.note("Undo", `through ${did.how}`); } while (c.kind && steps < 2 && await f.says(s.key) !== "Theme");
      say.is("Undo can be done", "yes", did.no || "yes"); if (!steps) return say.end();
      say.is("Undo: the panel says", "Theme", await f.says(s.key)); drawn(say, "Undo: the canvas as before", await f.canvas(x => N(x) === N(canvas)), canvas);
      for (let i = 0; i < steps; i++) { did = await f.step("redo", s.key); if (did.no) break; say.note("Redo", `through ${did.how}`); }
      say.is("Redo can be done", "yes", did.no || "yes");
      await f.settings(); say.is("Redo: the panel says", label(c), await f.says(s.key)); drawn(say, "Redo: the canvas", await f.canvas(x => fits(x, w)), w); say.end();
    }, TIME);
  }

  /** Two rows at once: `held` is stored before, `press` is picked, `then` is what must be drawn. */
  const together: [id: string, name: string, held: Obj, key: Key, choice: string, rows: [Key, string][], then: Partial<Seen>][] = [
    ["T323.1-4 Header", "hidden with a Logo alignment stored", { logo_align: "right" }, "header", "Hide on this screen", [["header", "Hide on this screen"], ["logo-alignment", "Right"], ["logo", "Theme"]], { header: false, logo: false }],
    ["T323.1-4 Header", "shown again, the Logo alignment is still there", { header: "hide", logo_align: "right" }, "header", "Theme", [["header", "Theme"], ["logo-alignment", "Right"]], { header: true, logo: true, side: "right" }],
    ["T323.1-5 Logo", "hidden with the Header shown again", { header: "hide", logo: "hide" }, "header", "Theme", [["header", "Theme"], ["logo", "Hide on this screen"]], { header: true, call: true, logo: false }],
    ["T323.1-1 Back button", "Arrow only, then hidden", { back_button: "arrow_only" }, "back-button", "Hide on this screen", [["back-button", "Hide on this screen"]], { back: "hidden" }],
    ["T323.1-6 Logo alignment", "Left, then Right", { logo_align: "left" }, "logo-alignment", "Right", [["logo-alignment", "Right"]], { logo: true, side: "right" }],
    ["T323.1-3 Background", "a theme colour, then an image", { background: "role", background_role: ROLE }, "background", "An image", [["background", "An image hero.webp"]], { image: "picture" }],
  ];
  for (const [id, name, held, key, choice, rows, then] of together) it(`${id}: ${name} ${width}`, async () => {
    const say = new Lines(id.split(" ")[0]!, width), f = await start(width, {}, id.endsWith("Logo")), plain = await f.visit(); await f.seed({ ...BESIDE, ...held });
    await f.open(); await f.settings(); const s = setting(key), c = choice === "Theme" ? "Theme" as const : s.choices.find(x => x.name === choice)!;
    for (const x of SETTINGS) { const kept = x.choices.find(y => Object.entries(y.stored).every(([k, v]) => held[k] === v)); say.is(`${name}: saved before, '${x.name}' says`, kept ? label(kept) : "Theme", await f.says(x.key)); }
    await f.pick(say, key, c); drawn(say, `${name}: the canvas before Save`, await f.canvas(x => fits(x, then)), then);
    say.is(`${name}: Save writes the funnel's screens once`, [200], (await f.save()).map(w => w.status));
    const want: Obj = { ...BESIDE, ...held }; for (const k of s.fields) delete want[k]; if (c !== "Theme") Object.assign(want, c.stored);
    say.is(`${name}: stored`, want, f.mine(), same(want, f.mine()));
    await f.open(); await f.settings(); for (const [k, words] of rows) say.is(`${name}: after reload '${setting(k).name}' says`, words, await f.says(k));
    drawn(say, `${name}: after reload the canvas`, await f.canvas(x => fits(x, then)), then);
    const walk = await f.visit(); drawn(say, `${name}: the visitor's page`, walk.middle, then); drawn(say, `${name}: the visitor's page after Back`, walk.again, then); neighbours(say, name, plain, walk); say.end();
  }, TIME);

  /* ---------- leave alone ---------- */
  const old: [string, Obj | null, Choice?][] = [["no screen row", null], ...SETTINGS.flatMap(s => s.choices.map(c => [`${s.name} ${c.name}`, c.stored, c] as [string, Obj, Choice]))];
  it(`T323 stays: funnels saved before draw as on the start version ${width}`, async () => {
    const say = new Lines("stays", width);
    for (const [name, screen, c] of old) {
      let colour = ""; const f = await start(width, screen), walk = await f.visit(async p => { if (c?.kind === "colour") colour = await f.themeColour(p); }), saw = numbers(walk), key = `${name} ${width}`; await kit!.close(); kit = null;
      // What is stored must be seen on the middle screen, or this trial proves nothing. A header that holds only the logo goes with it.
      if (c) { const { header, call, ...rest } = c.draws, w: Partial<Seen> = { ...(c.draws.logo === false && header ? rest : c.draws), ...(colour && { colour }) }; drawn(say, `${name}: seen on the middle screen`, walk.middle, w); }
      process.stdout.write(`T323 | BEFORE | ${key} | ${saw}\n`);
      if (BEFORE[key]) say.is(`${name}: drawn as before`, BEFORE[key], saw); else say.note(name, "no line of the start version in the table yet: NOT JUDGED");
    }
    say.end();
  }, TIME);

  it(`T323 stays: Counter, Progress and 'Keep on top' keep their values ${width}`, async () => {
    const say = new Lines("stays", width), f = await start(width); await f.open(); await f.settings();
    const rows = await f.editor!.locator(`${PANEL} [data-insp-control]`).evaluateAll((es: any[]) => es.map(e => e.dataset.inspControl as string).filter(k => /\/look\/(counter|progress|count-this|keep-on-top)/.test(k)));
    const read = async () => { const out: Obj = {}; for (const k of rows) out[k.split("/").at(-1)!.slice(0, 24)] = await f.says(k.split("/").at(-1)!); return out; };
    const was = await read(), progress = f.words("progress"); say.is("rows found", "at least 4", rows.length, rows.length >= 4); say.note("the rows say", N(was));
    for (const s of SETTINGS) {
      await f.pick(say, s.key, s.choices[0]!); say.is(`${s.name} saved`, [200], (await f.save()).map(w => w.status));
      const mine = f.mine(); say.is(`${s.name}: Counter number and 'Keep on top' stored as before`, BESIDE, { counter_number: mine.counter_number, keep_on_top: mine.keep_on_top });
      say.is(`${s.name}: Counter and Progress stored as before`, progress, f.words("progress"));
      await f.open(); await f.settings(); say.is(`${s.name}: the rows say the same`, was, await read());
    }
    say.end();
  }, TIME);
});
