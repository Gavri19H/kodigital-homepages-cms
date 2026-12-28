// T230.1: the note above the side panel for a title (and a subtitle) with words of its own beside the section's.
// Written from the page of the task and DESIGN.md, before any product code of the subject was read.
import { describe, it } from "vitest";
import { design, DETAILS, DETAILS_TITLE, dump, inBox, INTER, layer, lineUnder, note, phone, press, pressTwice, read, redo, rowsOf, save, stored, SUPPER, SUPPER_OWN, SUPPER_SUB, SUPPER_TITLE, trial, typeTitle, undo, whiteButton, words, type Case, type Note } from "./dyn-t230-page";

const SAME = ["Same words as the section’s title.", "Link"];
const TITLE = ["Two texts for the title. Choose one.", SUPPER_TITLE, "Use section’s", SUPPER_OWN, "Use this part’s"];
const SUBTITLE = ["Two texts for the subtitle. Choose one.", "Empty", "Use section’s", SUPPER_SUB, "Use this part’s"];
const BOTH = [...TITLE, ...SUBTITLE];
const TYPED = "What’s on the table tonight?";
const BOTH_TYPED = BOTH.map(x => x === TITLE[1] ? TYPED : x);

/** Row 3, the same for both sections: buttons, ground, edges, gaps, line, font. */
function looks(c: Case, n: Note) {
  const rows = rowsOf(n), buttons = n.pieces.filter(x => x.kind === "button");
  c.ok("NOTE has no button", buttons.length > 0, words(n));
  for (const b of buttons) whiteButton(c, b);
  c.is("NOTE has a ground or a frame", n.frames, []);
  for (const r of rows) c.near(`left edge of "${r.pieces[0]!.words}" from the boxes' left edge`, r.pieces[0]!.box.l - n.boxes.l, 0, 0);
  // Inside a group 4 to 8 px. Between the two groups the page gives no number of its own: DESIGN.md, 3 to 16.
  rows.slice(1).forEach((r, i) => { const head = /Choose one\.$/.test(r.pieces[0]!.words); c.near(`between "${rows[i]!.pieces[0]!.words}" and "${r.pieces[0]!.words}"`, r.t - rows[i]!.b, head ? 3 : 4, head ? 16 : 8); });
  lineUnder(c, n);
  for (const x of n.pieces) c.ok(`"${x.words}" isn't in Inter`, INTER.test(x.font), x.font);
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T230.1 row 1 Details: the same words, one row with Link ${width}`, () => trial("T230.1 row 1", width, DETAILS, async ({ p }, c) => {
    const n = await note(p, SAME); await dump(p, `details-${width}`);
    c.is("NOTE", words(n), SAME); c.is("rows", rowsOf(n).map(r => r.pieces.map(x => x.words)), [SAME]);
    const text = n.pieces.find(x => x.kind === "text"), link = n.pieces.find(x => x.kind === "button");
    if (text) c.is("the words: lines, cut, size, weight, colour", [text.rows, text.cut, text.size, text.weight, text.color], [1, false, 10.5, "400", "#8A93A3"]);
    if (link) { c.is("the button is spoken", link.spoken, "Link"); c.near("Link from the boxes' right edge", n.boxes.r - link.box.r, 0, 0); }
  }), 90_000);

  it(`T230.1 row 2 SUPPER: two groups, each text with its button ${width}`, () => trial("T230.1 row 2", width, SUPPER, async ({ p }, c) => {
    const n = await note(p, BOTH); await dump(p, `supper-${width}`);
    c.is("NOTE", words(n), BOTH);
    const pairs = (g: string[]) => [[g[0]], [g[1], g[2]], [g[3], g[4]]];
    c.is("rows", rowsOf(n).map(r => r.pieces.map(x => /…$/.test(x.words) && x.title ? x.title : x.words)), [...pairs(TITLE), ...pairs(SUBTITLE)]);
    for (const x of n.pieces) {
      if (x.kind === "button") { c.is(`the button "${x.words}" is spoken`, x.spoken, x.words); c.near(`"${x.words}" from the boxes' right edge`, n.boxes.r - x.box.r, 0, 0); continue; }
      c.is(`"${x.words}" stands in lines`, x.rows, 1);
      if (/Choose one\.$/.test(x.words)) { c.ok(`"${x.words}" is cut`, !x.cut); continue; }
      c.is(`"${x.words}": size, weight, colour`, [x.size, x.weight, x.color], [11.5, "400", x.words === "Empty" ? "#8A93A3" : "#1A1F36"]);
      if (x.cut) c.is(`"${x.words}" is too long: ends in …, title`, [x.dots, x.title], [true, x.words]);
    }
  }), 90_000);

  for (const [name, setup, want] of [["Details", DETAILS, SAME], ["SUPPER", SUPPER, BOTH]] as const)
    it(`T230.1 row 3 ${name}: buttons, ground, edges, line and font ${width}`, () => trial(`T230.1 row 3 ${name}`, width, setup, async ({ p }, c) => {
      const n = await note(p, want); c.is("NOTE", words(n), want); looks(c, n);
    }), 90_000);

  it(`T230.1 row 4 SUPPER: each press takes its group away, saved and reloaded ${width}`, () => trial("T230.1 row 4 SUPPER", width, SUPPER, async ({ p, reopen }, c) => {
    c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await press(p, "Use section’s", 0); c.is("NOTE after Use section’s at the title", words(await note(p, SUBTITLE)), SUBTITLE);
    await press(p, "Use this part’s", 0); c.is("NOTE after Use this part’s at the subtitle", words(await note(p, [])), []);
    const shows = async (when: string) => { for (const [qid, t] of [["title", SUPPER_TITLE], ["sub", SUPPER_SUB]] as const) { c.is(`${when}: the phone with ${JSON.stringify(t)}`, await phone(p, t), ""); c.is(`${when}: Layers`, await layer(p, qid, t), ""); } };
    await shows("before Save"); await save(p); await reopen();
    c.is("NOTE after reload", words(await note(p, [])), []); await shows("after reload");
  }), 120_000);

  it(`T230.1 row 4 Details: Link, saved and reloaded ${width}`, () => trial("T230.1 row 4 Details", width, DETAILS, async ({ p, reopen }, c) => {
    c.is("NOTE at first", words(await note(p, SAME)), SAME);
    await press(p, "Link"); c.is("NOTE after Link", words(await note(p, [])), []);
    const shows = async (when: string) => { c.is(`${when}: the phone with its title`, await phone(p, DETAILS_TITLE), ""); c.is(`${when}: Layers`, await layer(p, "title", DETAILS_TITLE), ""); };
    await shows("before Save"); await save(p); await reopen();
    c.is("NOTE after reload", words(await note(p, [])), []); await shows("after reload");
  }), 120_000);

  for (const [name, title] of [["Use section’s", SUPPER_TITLE], ["Use this part’s", SUPPER_OWN]] as const)
    it(`T230.1 row 5 double press on ${name}: only the title's group goes ${width}`, () => trial(`T230.1 row 5 ${name}`, width, SUPPER, async (w, c) => {
      const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
      const sub = async () => [await phone(p, SUPPER_SUB), await layer(p, "sub", SUPPER_SUB)], seen = await sub(), was = stored(w);
      console.log(`T230.1 row 5 ${width}: after the double press on ${name} its place holds ${JSON.stringify(await pressTwice(p, name))}`);
      await p.waitForTimeout(400);
      c.is("NOTE after the double press", words(await note(p, SUBTITLE)), SUBTITLE);
      c.is("the phone with the title", await phone(p, title), ""); c.is("the subtitle on the phone and in Layers", await sub(), seen);
      await save(p); const now = stored(w);
      c.is("stored: the section's title", now.title, title); c.is("stored: the section's subtitle", now.subtitle, was.subtitle); c.ok("stored: the part's subtitle isn't its own any more", now.ownSubtitle.includes(SUPPER_SUB), now.ownSubtitle);
      await w.reopen(); c.is("NOTE after reload", words(await note(p, SUBTITLE)), SUBTITLE);
    }), 120_000);

  it(`T230.1 row 6 undo: Use this part’s taken back offers both texts again ${width}`, () => trial("T230.1 row 6 undo", width, SUPPER, async (w, c) => {
    const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await press(p, "Use this part’s", 0); c.is("NOTE after Use this part’s at the title", words(await note(p, SUBTITLE)), SUBTITLE);
    await undo(p); c.is("NOTE after Undo", words(await note(p, BOTH)), BOTH);
    await save(p, true); const now = stored(w);
    c.is("stored: the section's title", now.title, SUPPER_TITLE); c.ok("stored: the part has no words of its own", now.ownTitle.includes(SUPPER_OWN), now.ownTitle);
    await w.reopen(); c.is("NOTE after reload", words(await note(p, BOTH)), BOTH);
  }), 120_000);

  it(`T230.1 row 6 undo, the other way: what is typed after Use this part’s outlives one Ctrl+Z ${width}`, () => trial("T230.1 row 6 typed after", width, SUPPER, async (w, c) => {
    const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await press(p, "Use this part’s", 0); c.is("NOTE after Use this part’s at the title", words(await note(p, SUBTITLE)), SUBTITLE);
    await typeTitle(p, TYPED); c.is("the phone with what was typed", await phone(p, TYPED), "");
    // Two texts for the title or none, both can be right here. With two the section's one is what was typed; with none the title on the phone is the section's.
    const stands = async (when: string) => {
      c.is(`${when}: the box Headline`, await inBox(p, TYPED), TYPED);
      const says = words(await read(p)), two = says.indexOf(TITLE[0]!); console.log(`T230.1 row 6 typed after ${width}: ${when} NOTE says ${JSON.stringify(says)}`);
      if (two >= 0) c.is(`${when}: the section's text in NOTE`, says[two + 1], TYPED); else c.is(`${when}: the phone with what was typed`, await phone(p, TYPED), "");
      c.ok(`${when}: NOTE shows the title the section had before`, !says.includes(TITLE[1]!), says);
    };
    // Nothing has to move after this Undo, so there is nothing to wait for but time.
    await undo(p); await p.waitForTimeout(1500); await stands("after Undo");
    await save(p, true); c.is("stored: the section's title", stored(w).title, TYPED);
    await w.reopen(); await stands("after reload");
  }), 120_000);

  it(`T230.1 row 6 undo after typing first: both texts again, the section's is the typed one ${width}`, () => trial("T230.1 row 6 typed before", width, SUPPER, async (w, c) => {
    const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await typeTitle(p, TYPED); c.is("NOTE after typing", words(await note(p, BOTH_TYPED)), BOTH_TYPED);
    await press(p, "Use this part’s", 0); c.is("NOTE after Use this part’s at the title", words(await note(p, SUBTITLE)), SUBTITLE);
    await undo(p); c.is("NOTE after Undo", words(await note(p, BOTH_TYPED)), BOTH_TYPED); c.is("the box Headline after Undo", await inBox(p, TYPED), TYPED);
    await save(p, true); const now = stored(w);
    c.is("stored: the section's title", now.title, TYPED); c.ok("stored: the part has no words of its own", now.ownTitle.includes(SUPPER_OWN), now.ownTitle);
    await w.reopen(); c.is("NOTE after reload", words(await note(p, BOTH_TYPED)), BOTH_TYPED);
  }), 120_000);

  it(`T230.1 row 6 undo at the subtitle: the section's is empty again, the part's is offered ${width}`, () => trial("T230.1 row 6 subtitle", width, SUPPER, async (w, c) => {
    const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await press(p, "Use this part’s", 1); c.is("NOTE after Use this part’s at the subtitle", words(await note(p, TITLE)), TITLE);
    await undo(p); c.is("NOTE after Undo", words(await note(p, BOTH)), BOTH);
    await save(p, true); const now = stored(w);
    c.is("stored: the section's subtitle", now.subtitle, ""); c.ok("stored: the part's subtitle has no words of its own", now.ownSubtitle.includes(SUPPER_SUB), now.ownSubtitle);
    await w.reopen(); c.is("NOTE after reload", words(await note(p, BOTH)), BOTH);
  }), 120_000);

  it(`T230.1 row 6 redo: Use this part’s taken back and done again ${width}`, () => trial("T230.1 row 6 redo", width, SUPPER, async (w, c) => {
    const { p } = w; c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await press(p, "Use this part’s", 0); c.is("NOTE after Use this part’s at the title", words(await note(p, SUBTITLE)), SUBTITLE);
    await undo(p); c.is("NOTE after Undo", words(await note(p, BOTH)), BOTH);
    const keys = await redo(p); console.log(`T230.1 row 6 redo ${width}: the editor took ${keys || "neither Ctrl+Shift+Z nor Ctrl+Y"}`);
    c.is("NOTE after redo", words(await note(p, SUBTITLE)), SUBTITLE); c.is("the box Headline after redo", await inBox(p, SUPPER_OWN), SUPPER_OWN); c.is("the phone after redo", await phone(p, SUPPER_OWN), "");
    await save(p, true); c.is("stored: the section's title", stored(w).title, SUPPER_OWN);
    await w.reopen(); c.is("NOTE after reload", words(await note(p, SUBTITLE)), SUBTITLE);
  }), 120_000);

  it(`T230.1 row 7 typed: NOTE shows the section's new title at once, Use section’s takes it ${width}`, () => trial("T230.1 row 7", width, SUPPER, async (w, c) => {
    const { p } = w, want = BOTH.map(x => x === SUPPER_TITLE ? TYPED : x); c.is("NOTE at first", words(await note(p, BOTH)), BOTH);
    await typeTitle(p, TYPED); c.is("NOTE while the caret is still in the box", words(await note(p, want, 1500)), want);
    await press(p, "Use section’s", 0); c.is("NOTE after Use section’s", words(await note(p, SUBTITLE)), SUBTITLE);
    c.is("the phone", await phone(p, TYPED), ""); await save(p); c.is("stored: the section's title", stored(w).title, TYPED);
    await w.reopen(); c.is("NOTE after reload", words(await note(p, SUBTITLE)), SUBTITLE); c.is("after reload: the phone", await phone(p, TYPED), ""); c.is("after reload: Layers", await layer(p, "title", TYPED), "");
  }), 120_000);

  design({ "title-note-same": { setup: DETAILS, want: SAME, layers: true }, "title-note-other": { setup: SUPPER, want: BOTH }, "title-note-picked": { setup: SUPPER, want: SUBTITLE, first: { want: BOTH, press: "Use section’s" } } }, width);
});
