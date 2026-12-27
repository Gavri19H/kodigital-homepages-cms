// T230.2: every place that puts a note above the side panel: exactly these words, one of two looks.
// Written from the page of the task and DESIGN.md, before any product code of the subject was read.
import { describe, it } from "vitest";
import { design, dump, go, GONE, headline, INTER, lineUnder, note, pick, press, rowsOf, trial, whiteButton, words, type Case, type Note, type Screen, type Setup } from "./dyn-t230-page";

const title = () => headline({ bind: "section_headline" });
const zip = (jobs: object) => ({ type: "ZIPInputQuestion", question_id: "zip", question_key: "zip", internal_field: "zip", answer_type: "string", required: true, props: { label: "ZIP code", maps: { enabled: true, jobs } } });
const answers = { type: "ButtonAnswerGroup", question_id: "goal", question_key: "goal", internal_field: "goal", answer_type: "enum", props: { label: "Goal", dyn: { after_answer: { then: "go_to", go_to: { yes: GONE, no: GONE } } } },
  choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] };
const setup = (parts: Setup["parts"], pick: string, live = false): Setup => ({ headline: "Tell us about you", parts, pick, live, straight: true });
interface Place { at: string; screen: string; what: string; setup: Setup; want: string[] }
const PLACES: Place[] = [
  { at: "a", screen: "note-offline", what: "Title, maps offline", setup: setup([title(), go(), zip({ validate: true })], "title", true), want: ["Maps offline · Manual entry"] },
  { at: "b", screen: "note-maps", what: "Title, maps without a task", setup: setup([title(), go(), zip({})], "title"), want: ["Maps offline · Manual entry", "Maps · Choose a task", "Fix ›"] },
  { at: "c", screen: "note-frame", what: "Progress bar", setup: setup([title(), go(), { type: "ProgressBar", question_id: "bar", props: { mode: "percent" } }], "bar"), want: ["Belongs to the page frame.", "Move there", "Keep here"] },
  { at: "d", screen: "note-button", what: "Button to a deleted screen", setup: setup([title(), go({ button_action: { do: "go_to", screen: GONE } })], "go"), want: ["Goes to a deleted screen."] },
  { at: "e", screen: "note-popup", what: "Button to a deleted pop-up", setup: setup([title(), go({ button_action: { do: "popup_open", popup: GONE } })], "go"), want: ["Opens a deleted pop-up."] },
  { at: "f", screen: "note-answers", what: "answers to a deleted screen", setup: setup([title(), go(), answers], "goal"), want: ["Goes to a deleted screen."] },
];
const FRAME = PLACES[2]!, BUTTON = PLACES[3]!;

/** A warning: a strip as wide as the boxes; Fix › at its right edge. */
function strips(c: Case, n: Note) {
  const texts = n.pieces.filter(x => x.kind === "text"), tops: { t: number; b: number; name: string }[] = [];
  for (const x of texts) {
    c.is(`"${x.words}": size, weight, colour`, [x.size, x.weight, x.color], [11.5, "400", "#8A5A00"]);
    const s = x.strip; if (!s) { c.ok(`"${x.words}" stands on no strip`, false, x.ground); continue; }
    c.is(`strip of "${x.words}": ground, corners, frame`, [s.bg, s.radius, s.lines], ["#FBF1DC", "8px", ["", "", "", ""]]);
    c.near(`strip of "${x.words}", left edge from the boxes'`, s.box.l - n.boxes.l, 0, 0); c.near(`strip of "${x.words}", right edge from the boxes'`, n.boxes.r - s.box.r, 0, 0);
    const fix = n.pieces.filter(y => y.kind === "button" && y.box.t < s.box.b && y.box.b > s.box.t), high = [x.at, ...fix.map(y => y.box)], seen = [Math.min(...high.map(y => y.t)) - s.box.t, x.at.l - s.box.l, s.box.b - Math.max(...high.map(y => y.b))];
    c.ok(`strip of "${x.words}" is not 8 inside`, s.pad.every(v => Math.abs(v - 8) < 0.6) || seen.every(v => Math.abs(v - 8) <= 1), { padding: s.pad, "seen above, left, below": seen });
    for (const y of fix) { c.is(`${y.words}: size, weight, colour`, [y.size, y.weight, y.color], [11.5, "600", "#2A5D93"]); c.is(`${y.words}: ground, frame`, [y.skin.bg, y.skin.lines], ["", ["", "", "", ""]]); c.near(`${y.words} from the strip's right edge`, s.box.r - y.box.r, 0, 8); }
    tops.push({ ...s.box, name: x.words });
  }
  if (n.used) tops.push({ ...n.used, name: "Used in 1 live funnel" });
  tops.sort((a, b) => a.t - b.t); tops.slice(1).forEach((s, i) => c.near(`between the strips "${tops[i]!.name}" and "${s.name}"`, s.t - tops[i]!.b, 4, 8));
}
/** The plain note of the page frame. */
function plain(c: Case, n: Note) {
  const [text, ...buttons] = n.pieces, rows = rowsOf(n);
  if (text) c.is(`"${text.words}": size, weight, colour, ground`, [text.size, text.weight, text.color, text.ground], [10.5, "400", "#8A93A3", "#FFFFFF"]);
  c.is("NOTE has a ground or a frame", n.frames, []);
  c.is("rows", rows.map(r => r.pieces.map(x => x.words)), [["Belongs to the page frame."], ["Move there", "Keep here"]]);
  for (const b of buttons) whiteButton(c, b);
  if (buttons[0]) c.near("the first button from the boxes' left edge", buttons[0].box.l - n.boxes.l, 0, 0);
  if (buttons[0] && buttons[1]) c.near("between the buttons", buttons[1].box.l - buttons[0].box.r, 4, 6);
  lineUnder(c, n);
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const { at, what, setup, want } of PLACES) it(`T230.2 row 1 (${at}) ${what} ${width}`, () => trial(`T230.2 row 1 (${at}) ${what}`, width, setup, async ({ p }, c) => {
    const n = await note(p, want); await dump(p, `place-${at}-${width}`);
    c.is("NOTE", words(n), want);
    if (at === "a") c.ok("the yellow Used in 1 live funnel doesn't stand under NOTE", !!n.used && n.pieces.every(x => x.box.b <= n.used!.t), n.used);
    for (const x of n.pieces) {
      c.is(`"${x.words}": lines, cut`, [x.rows, x.cut], [1, false]); c.ok(`"${x.words}" isn't in Inter`, INTER.test(x.font), x.font);
      if (x.kind === "button" && !/^Fix/.test(x.words)) c.is(`"${x.words}" is spoken`, x.spoken, x.words); // Fix › is known by its visible words
    }
    if (at === "c") plain(c, n); else strips(c, n);
  }), 90_000);

  it(`T230.2 row 2 (c) Keep here: NOTE goes, the Progress bar stays picked ${width}`, () => trial("T230.2 row 2 (c)", width, FRAME.setup, async ({ p, row }, c) => {
    const before = JSON.stringify(row()), n = await note(p, FRAME.want);
    c.is("NOTE at first", words(n), FRAME.want); c.ok("the panel doesn't speak of the Progress bar", /progress/i.test(n.head), n.head);
    await press(p, "Keep here");
    const after = await note(p, []); c.is("NOTE after Keep here", words(after), []); c.is("picked after Keep here", after.head, n.head);
    await p.waitForTimeout(600); c.is("the stored section is as before", JSON.stringify(row()) === before, true);
  }), 90_000);

  it(`T230.2 row 2 (d) Title, then Button again: NOTE goes and is back ${width}`, () => trial("T230.2 row 2 (d)", width, BUTTON.setup, async ({ p, row }, c) => {
    const before = JSON.stringify(row());
    c.is("NOTE at first", words(await note(p, BUTTON.want)), BUTTON.want);
    await pick(p, "title"); c.is("NOTE at Title", words(await note(p, [])), []);
    await pick(p, "go"); c.is("NOTE at Button again", words(await note(p, BUTTON.want)), BUTTON.want);
    await p.waitForTimeout(600); c.is("the stored section is as before", JSON.stringify(row()) === before, true);
  }), 90_000);

  design(Object.fromEntries(PLACES.map(x => [x.screen, { setup: x.setup, want: x.want } satisfies Screen])), width);
});
