// T323, the ways test A doesn't see: the editor opened by other addresses, another funnel on the canvas, another screen, a half filled row,
// two quick presses, nothing stored without a Save, a pop-up's Preview. Written blind, from the batch page alone.
// RUN (from api): npx vitest run test/dyn-t323-7-ways.test.ts -t "ways: opened" (or "another", "half filled", "quick|stored|pop-up").
import { afterEach, describe, it } from "vitest";
import { openKit, type Obj } from "./helpers/t02-nothing-lost";
import { BESIDE, Funnel, Lines, N, ROLE, WIDTHS, drawn, fits, setting, wanted, type Choice, type Key, type Kit, type Seen } from "./helpers/dyn-t323-screens";
import { ADDRESS, HIDE, bytes, chooseFunnel, holdNext, kept, openAt, otherScreen, over, panel, popup, previewed } from "./helpers/dyn-t323-ways";

const TIME = 220_000;
let kit: Kit | null = null;
afterEach(async () => { await kit?.close(); kit = null; }, 60_000);
const start = async (width: number, screen: Obj = {}) => { kit = await openKit({ hasTouch: width === 390 }); return Funnel.make(kit, width, screen); };
const choice = (key: Key, name: string): Choice => setting(key).choices.find(c => c.name === name)!;
const sorted = (o: object) => N(Object.entries(o).sort());

/** The canvas of the freshly opened editor shows header, logo and Back; without them a trial proves nothing. */
async function begin(say: Lines, f: Funnel): Promise<Seen> {
  const w: Partial<Seen> = { screen: f.middle, header: true, logo: true, side: "centre", back: "words", image: "none" }, s = await f.canvas(x => fits(x, w));
  drawn(say, "to begin with, the canvas", s, w); return s;
}
/** One press, and the canvas before any Save. */
async function follows(say: Lines, f: Funnel, before: Seen, key: Key, c: Choice, what = `${setting(key).name} '${c.name}'`): Promise<Seen> {
  if (!await f.pick(say, key, c)) return before;
  say.is(`${what}: the panel says`, c.kind === "colour" ? `${c.name} ${ROLE}` : c.name, await f.says(key));
  const w = wanted(before, c, c.kind === "colour" ? await f.themeColour("canvas") : "");
  drawn(say, `${what}: before Save the canvas`, await f.canvas(x => fits(x, w)), w);
  if (c.kind === "colour") say.is(`${what}: another colour than before`, "not " + before.colour, w.colour, !!w.colour && w.colour !== before.colour);
  return over(before, w);
}
/** Header in the panel and on the canvas tell the same. */
async function agree(say: Lines, f: Funnel, what: string) {
  const no = await panel(f, "header"), says = no || await f.says("header"), hidden = says.includes(HIDE);
  const s = await f.canvas(x => x.header === !hidden);
  if (no) return say.note(what, `the canvas ${s.header ? "draws" : "hides"} the header; Header: ${no}`);
  say.is(`${what}: panel and canvas say the same`, `panel '${says}', canvas ${hidden ? "hides" : "draws"} the header`, `panel '${says}', canvas ${s.header ? "draws" : "hides"} the header`);
}
/** Background 'A theme colour' pressed, no colour picked. Gives the list of colours. */
async function halfFilled(say: Lines, f: Funnel) {
  const row = f.row("background");
  await f.press(row.getByRole("button", { name: "A theme colour", exact: true }).filter({ visible: true }).first()); await f.editor!.waitForTimeout(900);
  const list = row.locator('select[name="background_role"]').filter({ visible: true }).first(), there = await list.count() > 0;
  say.is("'A theme colour' shows its list", true, there);
  say.note("the colour that stands there before one is picked", there && await list.inputValue() || "none");
  return there ? list : null;
}
/** A second funnel, of a second quote, that shows the same middle screen with its logo on the right. */
async function second(f: Funnel): Promise<Funnel> {
  const g = await Funnel.make(kit!, f.width, null); g.q.sections[1] = f.middle;
  // On, as the real database has them. openKit's fixture leaves them off; the old screens' rows then outlive their pages and a second save of the pages meets them (500).
  kit!.database.exec("PRAGMA foreign_keys = ON");
  await kit!.send("PUT", `/variants/${g.q.variant}`, { pages: g.q.sections.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
  await g.seed({ logo_align: "right" }); return g;
}

for (const width of WIDTHS) describe(`${width}`, () => {
  for (const [key, name] of [["header", HIDE], ["logo-alignment", "Left"]] as [Key, string][]) {
    const c = choice(key, name), row = setting(key).name;
    it(`T323 ways: opened from the Sections list, ${row} ${width}`, async () => {
      const say = new Lines(`opened from the Sections list, ${row}`, width), f = await start(width);
      await openAt(f, ADDRESS.list(f)); const before = await begin(say, f), no = await panel(f, key);
      if (say.is(`the panel offers ${row}`, "yes", no || "yes")) {
        const w = wanted(before, c, ""); await follows(say, f, before, key, c);
        const wrote = await f.save(); say.is("Save writes the funnel's screens once", [200], wrote.map(x => x.status));
        const stored = { ...BESIDE, ...c.stored }; say.is("stored on this screen, the rest of its row kept", stored, f.mine(), sorted(stored) === sorted(f.mine()));
        await openAt(f, ADDRESS.list(f)); const gone = await panel(f, key);
        say.is("after Save and reload the panel says", c.name, gone || await f.says(key));
        drawn(say, "after Save and reload the canvas", await f.canvas(x => fits(x, w)), w);
        const { header, logo, side } = w; drawn(say, "after Save the visitor's page", (await f.visit()).middle, { header, logo, side });
      }
      say.end();
    }, TIME);
  }

  for (const [by, way] of [["number", ADDRESS.number], ["public id", ADDRESS.public]] as const) it(`T323 ways: opened from the quote editor by its ${by} ${width}`, async () => {
    const say = new Lines(`opened from the quote editor by its ${by}`, width), f = await start(width), was = await bytes(kit!, f), from = kit!.sent.length;
    await openAt(f, way(f)); let now = await begin(say, f);
    for (const [key, name] of [["back-button", HIDE], ["background", "A theme colour"]] as [Key, string][]) {
      const no = await panel(f, key);
      if (say.is(`the panel offers ${setting(key).name}`, "yes", no || "yes")) now = await follows(say, f, now, key, choice(key, name));
    }
    for (const key of ["header", "logo", "logo-alignment"] as Key[]) say.note(`${setting(key).name} offered here`, await f.row(key).count() ? "yes" : await panel(f, key));
    // Where the panel offers Header after all, it has to follow as well.
    if (await f.row("header").count()) await follows(say, f, now, "header", choice("header", HIDE));
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);

  it(`T323 ways: another funnel picked keeps its own look ${width}`, async () => {
    const say = new Lines("another funnel picked keeps its own look", width), f = await start(width), g = await second(f), was = await bytes(kit!, f, g), from = kit!.sent.length;
    await f.open(); const before = await begin(say, f); await f.settings();
    await f.pick(say, "header", choice("header", HIDE)); say.note("before the choice the canvas", `header ${(await f.canvas(x => !x.header)).header}`);
    const no = await chooseFunnel(f, g.q.funnel);
    if (no) say.note("NOT HERE", no);
    else {
      const w: Partial<Seen> = { screen: f.middle, header: true, logo: true, side: "right", back: "words", words: before.words };
      drawn(say, "the second funnel on the canvas, as saved", await f.canvas(x => fits(x, w)), w);
      say.note("the second funnel, the panel's Header", await panel(f, "header") || await f.says("header"));
      say.is("back to the first funnel by the same choice", "", await chooseFunnel(f, f.q.funnel));
      const s = await f.canvas(x => x.side !== "right"); say.is("back to the first: not the second's look", "the logo not on the right", s.side === "right" ? "the logo on the right" : "the logo not on the right");
      await agree(say, f, "back to the first funnel");
    }
    await kept(say, kit!, was, from, f, g); say.end();
  }, TIME);

  for (const [key, name, title] of [["header", HIDE, "half filled"], ["back-button", "Arrow only", "half filled, Arrow only first"]] as [Key, string, string][]) it(`T323 ways: ${title} ${width}`, async () => {
    const say = new Lines(title, width), f = await start(width), was = await bytes(kit!, f), from = kit!.sent.length;
    await f.open(); const before = await begin(say, f); await f.settings();
    const first = await follows(say, f, before, key, choice(key, name)), p = f.editor!, list = await halfFilled(say, f);
    const { header, logo, side, back } = over(before, choice(key, name).draws), half = { header, logo, side: logo ? side : "none", back, words: before.words };
    drawn(say, `'A theme colour' with no colour picked: the canvas keeps ${setting(key).name} '${name}'`, await f.canvas(x => fits(x, half)), half);
    say.is(`'A theme colour' with no colour picked: the panel keeps ${setting(key).name}`, name, await f.says(key));
    if (list) {
      await list.selectOption(ROLE); await p.waitForTimeout(400);
      const w = wanted(over(first, half), choice("background", "A theme colour"), await f.themeColour("canvas"));
      drawn(say, `a colour picked: the canvas draws both`, await f.canvas(x => fits(x, w)), w);
      say.is("a colour picked: another colour than before", "not " + before.colour, w.colour, !!w.colour && w.colour !== before.colour);
      say.is("a colour picked: the panel says both", [name, `A theme colour ${ROLE}`], [await f.says(key), await f.says("background")]);
    }
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);

  it(`T323 ways: half filled, the colour row first ${width}`, async () => {
    const say = new Lines("half filled, the colour row first", width), f = await start(width), was = await bytes(kit!, f), from = kit!.sent.length;
    await f.open(); const before = await begin(say, f); await f.settings(); await halfFilled(say, f);
    const { header, logo, side, back, words } = before, stands = { header, logo, side, back, words }, hides = { header: false, logo: false, side: "none", back, words };
    drawn(say, "'A theme colour' with no colour picked: the canvas keeps its header", await f.canvas(x => fits(x, stands)), stands);
    if (await f.pick(say, "header", choice("header", HIDE))) {
      say.is("then Header: the panel says", HIDE, await f.says("header"));
      drawn(say, "then Header 'Hide on this screen': the canvas hides it", await f.canvas(x => fits(x, hides)), hides);
    }
    if (await f.pick(say, "header", "Theme")) drawn(say, "Header back to Theme: it stands again on the canvas", await f.canvas(x => fits(x, stands)), stands);
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);

  it(`T323 ways: another screen ${width}`, async () => {
    const say = new Lines("another screen", width), f = await start(width), was = await bytes(kit!, f), from = kit!.sent.length, last = f.q.sections[2]!;
    await f.open(); await begin(say, f); await f.settings();
    await f.pick(say, "header", choice("header", HIDE)); say.note("before the next screen the canvas", `header ${(await f.canvas(x => !x.header)).header}`);
    const no = await otherScreen(f, last);
    if (no) say.note("NOT HERE", no);
    else {
      const w: Partial<Seen> = { screen: last, header: true, logo: true, side: "centre", back: "words" };
      say.note("the page's own address for the next screen", new URL(f.editor!.url()).search || "bare");
      drawn(say, "the next screen on the canvas, as saved", await f.canvas(x => fits(x, w)), w);
      say.is("back to the middle screen by the same list", "", await otherScreen(f, f.middle));
      say.is("the middle screen is on the canvas again", f.middle, (await f.canvas(x => x.screen === f.middle)).screen);
      await agree(say, f, "back on the middle screen");
      // That address may not offer Header: the first one, in the same window, does.
      await f.open(); await agree(say, f, "the middle screen by the first address");
    }
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);

  it(`T323 ways: two quick presses ${width}`, async () => {
    const say = new Lines("two quick presses", width), f = await start(width), was = await bytes(kit!, f), from = kit!.sent.length;
    await f.open(); const before = await begin(say, f); await f.settings();
    const press = (name: string) => f.press(f.row("logo-alignment").getByRole("button", { name, exact: true }).filter({ visible: true }).first());
    const ends = async (what: string, name: string) => {
      const w = wanted(before, choice("logo-alignment", name), "");
      say.is(`${what}: the panel says`, name, await f.says("logo-alignment"));
      await f.canvas(x => fits(x, w)); await f.editor!.waitForTimeout(2500); // a late drawing has come by then
      drawn(say, `${what}: the canvas ends at ${name}`, await f.canvas(x => fits(x, w)), w);
    };
    await press("Left"); await press("Right"); await ends("Left, then Right at once", "Right");
    const held = await holdNext(f.editor!, 2000);
    await press("Left"); for (const end = Date.now() + 1500; !held.path && Date.now() < end;) await f.editor!.waitForTimeout(50);
    await press("Centre"); say.note("the request of the first press that was held for 2 s", held.path || "none was sent");
    await ends("Left, its answer late, then Centre", "Centre");
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);

  it(`T323 ways: leaves nothing stored ${width}`, async () => {
    const say = new Lines("leaves nothing stored", width), f = await start(width), g = await second(f), was = await bytes(kit!, f, g), from = kit!.sent.length;
    await openAt(f, ADDRESS.list(f)); if (!await panel(f, "header")) await f.pick(say, "header", choice("header", HIDE));
    await openAt(f, ADDRESS.number(f)); if (!await panel(f, "back-button")) await f.pick(say, "back-button", choice("back-button", HIDE));
    await f.open(); await f.settings();
    await f.pick(say, "logo-alignment", choice("logo-alignment", "Left")); await f.pick(say, "logo-alignment", choice("logo-alignment", "Right"));
    await f.pick(say, "header", choice("header", HIDE)); await f.pick(say, "background", choice("background", "A theme colour"));
    say.note("another funnel", await chooseFunnel(f, g.q.funnel) || "chosen"); say.note("back to the first", await chooseFunnel(f, f.q.funnel) || "chosen");
    say.note("another screen", await otherScreen(f, f.q.sections[2]!) || "opened"); await f.editor!.waitForTimeout(1500);
    await kept(say, kit!, was, from, f, g); say.end();
  }, TIME);

  it(`T323 ways: a pop-up ${width}`, async () => {
    const say = new Lines("a pop-up", width), f = await start(width), id = await popup(f, { header: "hide" }), was = await bytes(kit!, f), from = kit!.sent.length;
    say.is("the pop-up's row is stored", { header: "hide" }, (({ section: _, ...rest }) => rest)(f.screens().find(s => s.section === id) ?? { section: "" }));
    await f.open(id); const pages = await previewed(f);
    say.is("Preview draws both its pages", ["desktop", "phone"], Object.keys(pages).sort());
    for (const page of ["phone", "desktop"]) say.is(`Preview, ${page}: the header, the logo and all the rest at their places`, PREVIEW[page], pages[page] ?? "not drawn");
    await kept(say, kit!, was, from, f);
    // The same pop-up once more, with no row among the funnel's screens: its Preview is the same, letter by letter.
    await f.seed(f.mine()); say.is("beside it: the pop-up has no row", [f.middle], f.screens().map(s => s.section));
    await f.open(id); const plain = await previewed(f);
    for (const page of ["phone", "desktop"]) {
      say.is(`Preview, ${page}, the pop-up with no row: at the same places`, PREVIEW[page], plain[page] ?? "not drawn");
      say.is(`Preview, ${page}: with the hidden header as with no row`, plain[page] ?? "not drawn", pages[page] ?? "nothing");
    }
    say.end();
  }, TIME);

  it(`T323 ways: a pop-up not saved yet ${width}`, async () => {
    const say = new Lines("a pop-up not saved yet", width), f = await start(width, { header: "hide" }), was = await bytes(kit!, f), from = kit!.sent.length;
    await f.open(); await f.settings();
    const saved: Partial<Seen> = { header: false, logo: false, back: "words" }; drawn(say, "to begin with, the canvas as saved", await f.canvas(x => fits(x, saved)), saved);
    await f.press(f.row("show-as").getByRole("button", { name: "A pop-up", exact: true }).filter({ visible: true }).first()); await f.editor!.waitForTimeout(900);
    say.is("Show as: the panel says", "A pop-up", await f.says("show-as"));
    const both: Partial<Seen> = { header: true, logo: true }, before = await f.canvas(x => fits(x, both));
    drawn(say, "'A pop-up' not saved: the canvas draws header and logo", before, both);
    const no = await panel(f, "background"), c = choice("background", "A theme colour");
    if (no) say.note("NOT HERE", `Background on a pop-up: ${no}`);
    else {
      // A pop-up never paints the page behind it, not saved either: the ground stays the one this same draft had without the choice.
      // On a screen the same choice does change the ground: "ways: opened from the quote editor" and "ways: half filled" above.
      const at = kit!.sent.length;
      if (await f.pick(say, "background", c)) {
        const colour = await f.themeColour("canvas"), w: Partial<Seen> = { ...both, colour: before.colour };
        say.is("Background: the panel says", `${c.name} ${ROLE}`, await f.says("background"));
        say.is("Background: another colour than the ground", "not " + before.colour, colour, !!before.colour && !!colour && colour !== before.colour);
        // The ground is right before the canvas is drawn anew, so the drawing that was asked for with this choice is awaited first.
        const asked = () => kit!.sent.slice(at).some(s => s.status === 200 && s.body?.canvas_screen?.popup === true && s.body.canvas_screen.row?.background === "role" && s.body.canvas_screen.row.background_role === ROLE);
        for (const end = Date.now() + 7000; !asked() && Date.now() < end;) await f.editor!.waitForTimeout(100);
        say.is("Background: the canvas was drawn anew with the choice, as a pop-up", true, asked());
        await f.editor!.waitForTimeout(2500); // a late drawing has come by then
        drawn(say, "Background 'A theme colour' on a pop-up, not saved: the canvas keeps header, logo and its ground", await f.canvas(x => fits(x, w)), w);
      }
    }
    const mode = (kit!.database.prepare("SELECT display_mode FROM leadgen_sections WHERE public_id = ?").get(f.middle) as Obj).display_mode;
    say.is("the section is still stored as a screen", "screen", mode ?? "screen");
    await kept(say, kit!, was, from, f); say.end();
  }, TIME);
});

/** The Preview of the pop-up, whatever the window's width. Sections, pop-up, ground and words as the start version 44786ac7a draws them.
 *  That version lost the header of a pop-up whose row says "hide"; visitors see it (a pop-up is no screen: headerScreenFor, l6/progress-types.ts),
 *  so header and logo stand here: across the whole page, the logo (48 wide) in its middle. */
const PREVIEW: Record<string, string> = {
  phone: "header 0,0,390,64; logo 171,16,48,32; back -; sections 24,325,342,194; pop-up 0,0,390,844; ground rgba(0, 0, 0, 0); words A pop-up Words of the pop-up Continue ✕",
  desktop: "header 0,0,1280,64; logo 616,16,48,32; back -; sections 430,295,420,211; pop-up 0,0,1280,800; ground rgba(0, 0, 0, 0); words A pop-up Words of the pop-up Continue ✕",
};
