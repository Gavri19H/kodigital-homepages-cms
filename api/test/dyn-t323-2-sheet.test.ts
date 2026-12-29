// T323.1-2, -7, -8, -9: Sheet font and the three times of a pop-up that opens as a sheet; what stays. Written from the page alone.
// RUN (from api): npx vitest run -t "T323.1-7" test/dyn-t323-2-sheet.test.ts. Parts: "T323.1-2 ", "T323.1-7", "T323.1-8", "T323.1-9", "T323 stays", "T323 opens".
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { Case, NAME, ranFor, Sheet, times, WIDTHS, type Seen, type Time } from "./helpers/dyn-t323-sheet";

const T = 220_000, FONTS = [["Lexend", "lexend"], ["Roboto", "roboto"], ["Poppins", "poppins"]] as const;
let s: Sheet;
/** The movement a time belongs to, its real run, and the movements that are another setting's. */
const OWN: Record<Time, { of: (v: Seen) => number[]; ran: (v: Seen) => number[]; others: (v: Seen) => object }> = {
  enter_ms: { of: v => [v.open.sheet], ran: v => [v.open.sheetRan], others: v => ({ shadeIn: v.open.shade, down: v.close.sheet, shadeOut: v.close.shade }) },
  exit_ms: { of: v => [v.close.sheet], ran: v => [v.close.sheetRan], others: v => ({ up: v.open.sheet, shadeIn: v.open.shade }) },
  backdrop_ms: { of: v => [v.open.shade], ran: v => [v.open.shadeRan], others: v => ({ up: v.open.sheet, down: v.close.sheet }) },
};
const OTHERS = { backdrop_ms: 900, enter_ms: 600, exit_ms: 750 };

for (const width of WIDTHS) describe(`${width}px`, () => {
  beforeAll(async () => { s = await Sheet.start(width); }, 60_000);
  afterEach(() => s.done());
  afterAll(() => s?.kit.close());

  it(`T323 opens the screens and finds every control ${width}`, async () => {
    const c = new Case("opens", width), at = await s.place(), page = await s.editor(at);
    for (const key of ["font", "backdrop_ms", "enter_ms", "exit_ms"] as const) c.say(`row ${key}`, "in sight", !!await s.row(page, key), !!await s.row(page, key));
    c.note("font shown", await s.font(page)); c.note("canvas", await s.canvas(page));
    for (const shape of ["sheet", "sheet_card", null]) { const v = await s.visit(shape === "sheet" ? at : await s.place({ shape })); c.note(`shape asked ${shape}`, [v.shape, times(v)]); }
    c.end();
  }, T);

  it(`T323.1-7 Sheet font ${width}`, async () => {
    const c = new Case("T323.1-7 Sheet font", width), at = await s.place(), before = await s.visit(at), rest = s.rest(at), page = await s.editor(at), canvas = await s.canvas(page);
    c.same("set-up: opens as", "sheet", before.shape); c.same("first shown", "Theme", await s.font(page));
    for (const [name, stored] of FONTS) {
      await s.choose(page, name); c.same(`${name}: panel after the press`, name, await s.font(page));
      const drawn = await s.canvas(page); c.say(`${name}: canvas`, `every text in ${name}`, drawn, drawn.length > 0 && drawn.every(f => f.endsWith(": " + name)));
      c.same(`${name}: Save answers`, 200, await s.save(page, at)); await s.load(page, at);
      c.same(`${name}: panel after reload`, name, await s.font(page)); const again = await s.canvas(page); c.say(`${name}: canvas after reload`, `every text in ${name}`, again, again.length > 0 && again.every(f => f.endsWith(": " + name)));
      c.same(`${name}: stored, once`, stored, s.value(at, "font")); c.same(`${name}: nothing else stored`, true, s.rest(at) === rest);
      const v = await s.visit(at); c.say(`${name}: visitor's words in the sheet`, `every text in ${name}`, v.font, v.font.length > 0 && v.font.every(f => f.endsWith(": " + name)));
      c.say(`${name}: the font file is asked for`, `a file of ${name}`, v.files, v.files.some(f => f.toLowerCase().includes(stored)));
      c.same(`${name}: the movements stay`, times(before), times(v));
    }
    c.note("places outside the section that hold it", s.elsewhere());
    await s.choose(page, "Theme"); c.same("back: Save answers", 200, await s.save(page, at)); await s.load(page, at);
    c.same("back: panel", "Theme", await s.font(page)); c.same("back: stored", null, s.value(at, "font")); c.same("back: the rest of the row", true, s.rest(at) === rest);
    c.same("back: canvas", canvas, await s.canvas(page)); c.same("back: visitor", before.font, (await s.visit(at)).font);
    c.end();
  }, T);

  it(`T323.1-7 Sheet font: Undo and Redo ${width}`, async () => {
    const c = new Case("T323.1-7 Sheet font: Undo and Redo", width), page = await s.editor(await s.place()), first = await s.font(page);
    await s.choose(page, "Lexend"); c.same("the press", "Lexend", await s.font(page));
    await s.undoRedo(page, c, first, "Lexend", () => s.font(page)); c.end();
  }, T);

  for (const [n, key] of [["2", "backdrop_ms"], ["8", "exit_ms"], ["9", "enter_ms"]] as [string, Time][]) {
    it(`T323.1-${n} ${NAME[key]} ${width}`, async () => {
      const c = new Case(`T323.1-${n} ${NAME[key]}`, width), at = await s.place(), before = await s.visit(at), rest = s.rest(at), page = await s.editor(at), first = (await s.box(page, key)).value;
      c.same("set-up: opens as", "sheet", before.shape); c.note("before the first press", [first, times(before)]);
      for (const ms of [700, 0, 1, 5000]) {
        await s.type(page, key, String(ms)); c.same(`${ms}: box after typing`, String(ms), (await s.box(page, key)).value);
        c.same(`${ms}: Save answers`, 200, await s.save(page, at)); await s.load(page, at);
        c.same(`${ms}: box after reload`, String(ms), (await s.box(page, key)).value);
        c.same(`${ms}: stored, once`, ms, s.value(at, key)); c.same(`${ms}: nothing else stored`, [[key], true], [Object.keys(s.stored(at)[0]?.value ?? {}), s.rest(at) === rest]);
        const v = await s.visit(at), own = OWN[key]; c.same(`${ms}: visitor, computed`, own.of(v).map(() => ms), own.of(v));
        c.say(`${ms}: visitor, real movement`, own.of(v).map(() => ms), own.ran(v), own.ran(v).every(r => ranFor(r, ms)));
        c.same(`${ms}: the other movements stay`, own.others(before), own.others(v));
        // The closing fade alone is asked at S0: printed here, held strictly in "the other times set".
        if (key === "backdrop_ms") c.note(`${ms}: the shade on closing, Sheet slides down empty`, `${before.close.shade} before, ${v.close.shade} now, moved ${v.close.shadeRan}`);
        if (key === "exit_ms") c.note(`${ms}: the shade on closing, Backdrop fade empty`, `${before.close.shade} before, ${v.close.shade} now`);
      }
      c.note("canvas", "movement on the canvas is not measured by this trial"); c.note("places outside the section that hold it", s.elsewhere());
      await s.type(page, key, ""); c.same("back: Save answers", 200, await s.save(page, at)); await s.load(page, at);
      c.same("back: box", first, (await s.box(page, key)).value); c.same("back: stored", null, s.value(at, key)); c.same("back: the rest of the row", true, s.rest(at) === rest); c.same("back: visitor", times(before), times(await s.visit(at)));
      c.end();
    }, T);

    it(`T323.1-${n} ${NAME[key]}: Undo and Redo ${width}`, async () => {
      const c = new Case(`T323.1-${n} ${NAME[key]}: Undo and Redo`, width), page = await s.editor(await s.place()), read = async () => (await s.box(page, key)).value, first = await read();
      await s.type(page, key, "700"); c.same("the press", "700", await read());
      await s.undoRedo(page, c, first, "700", read); c.end();
    }, T);

    it(`T323.1-${n} ${NAME[key]}, the other times set ${width}`, async () => {
      const c = new Case(`T323.1-${n} ${NAME[key]}, others set`, width), at = await s.place({ sheet: { ...OTHERS, font: "roboto" } }), page = await s.editor(at), was = await s.visit(at);
      c.same("set-up: computed", { up: 600, shadeIn: 900, down: 750, shadeOut: 900 }, times(was));
      await s.type(page, key, "1200"); c.same("Save answers", 200, await s.save(page, at)); await s.load(page, at);
      c.same("stored", { ...OTHERS, font: "roboto", [key]: 1200 }, Object.fromEntries(Object.keys({ ...OTHERS, font: 0 }).map(k => [k, s.value(at, k)])));
      const now = { ...times(was), ...(key === "enter_ms" ? { up: 1200 } : key === "exit_ms" ? { down: 1200 } : { shadeIn: 1200, shadeOut: 1200 }) }, v = await s.visit(at);
      c.same("visitor: only its own movement", now, times(v)); c.same("visitor: the font stays", was.font, v.font);
      const less = await s.visit(at, true); c.note("asks for less movement", less);
      await s.type(page, key, ""); c.same("back: Save answers", 200, await s.save(page, at));
      c.same("back: only this one gone", { ...OTHERS, font: "roboto", [key]: null }, Object.fromEntries(Object.keys({ ...OTHERS, font: 0 }).map(k => [k, s.value(at, k)])));
      c.end();
    }, T);

    it(`T323.1-${n} ${NAME[key]}, what isn't allowed ${width}`, async () => {
      const c = new Case(`T323.1-${n} ${NAME[key]}, not allowed`, width), at = await s.place({ sheet: { [key]: 800 } }), page = await s.editor(at);
      for (const typed of ["5001", "-1", "1.5", "abc"]) {
        await s.type(page, key, typed); const said = await s.box(page, key), status = await s.save(page, at, 5000), after = await s.box(page, key).catch(() => null), kept = s.value(at, key);
        c.note(`"${typed}"`, { said, status, after, stored: kept });
        c.say(`"${typed}": what is stored`, "a whole number from 0 to 5000, or nothing", kept, kept === null || Number.isInteger(kept) && (kept as number) >= 0 && (kept as number) <= 5000);
        const shown = after ?? said; c.say(`"${typed}": the box and what is stored`, "the same, or the page says why", [shown.value, kept, shown.words || said.words, shown.invalid || said.invalid],
          shown.value === (kept === null ? "" : String(kept)) || !!(shown.words || said.words));
        await s.load(page, at); c.same(`"${typed}": after reload`, kept === null ? "" : String(kept), (await s.box(page, key)).value);
      }
      c.end();
    }, T);
  }

  it(`T323 stays: a pop-up without the rows, with each stored, and the theme's defaults ${width}`, async () => {
    const c = new Case("stays", width), plain = await s.visit(await s.place());
    c.note("without the rows", [plain.shape, plain.font, plain.open, plain.close]);
    c.same("without the rows: moves", STAYS, times(plain));
    for (const [key, sheet, want] of [["font", { font: "poppins" }, STAYS], ["up", { enter_ms: 1000 }, { ...STAYS, up: 1000 }], ["down", { exit_ms: 1000 }, { ...STAYS, down: 1000, shadeOut: 1000 }],
      ["fade", { backdrop_ms: 1000 }, { ...STAYS, shadeIn: 1000 }]] as const) {
      const v = await s.visit(await s.place({ sheet })); c.same(`stored ${key}: moves`, want, times(v));
      if (key === "font") c.say("stored font: words", "Poppins", v.font, v.font.every(f => f.endsWith(": Poppins"))); else c.same(`stored ${key}: words`, plain.font, v.font);
    }
    const theme = { shape: "sheet", font: "roboto", enter_ms: 1100, exit_ms: 1300, backdrop_ms: 1500 }, own = await s.visit(await s.place({ shape: null, theme }));
    c.same("theme's defaults, rows empty", { shape: "sheet", up: 1100, shadeIn: 1500, down: 1300, shadeOut: 1500 }, { shape: own.shape, ...times(own) }); c.say("theme's font, row empty", "Roboto", own.font, own.font.every(f => f.endsWith(": Roboto")));
    const mixed = await s.visit(await s.place({ shape: null, theme, sheet: { enter_ms: 400 } })); c.same("one row set, the others the theme's", { up: 400, shadeIn: 1500, down: 1300, shadeOut: 1500 }, times(mixed));
    c.end();
  }, T);
});
/** A sheet with no times of its own, read on the start version 44786ac7a, run t323-B1, the same at 390 and 1280. */
const STAYS = { up: 400, shadeIn: 0, down: 400, shadeOut: 0 };
