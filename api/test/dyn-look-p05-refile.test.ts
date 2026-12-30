// P05 W18 · HO-109 (PLAN-P05 §2.4, §5.2 W18; S0 rows 1399, 1400): a map row filed as `behaviour` or `content` changes no
// look. 644 rows did on 79239cb64. All but 18 are refiled as listed-not-mapped; the 18 sit in files whose rows must be
// mapped, so each keeps its kind until the merge that maps it, and is named here.
//
// Two independent readings, because each misses what the other sees:
//   filed    the classification of 2026-12-22 (kept with the plan, not in this repo): every row it reads as a look
//   drawn    each row's own values written to the stored record its control writes, drawn in the four places at 390 and
//            1280, and compared element by element with the same drawing without the write. It sees looks at rest; how a
//            motion plays is W01's to measure.
// A row whose control writes more than one field (widget, action, no binding) is drawn from the real save captured by
// W01b: P05_STATE/oldside-*.json = { "<control>": { "<option or sample>": [{ owner, path, value }] } }, value null = the
// save removed it. No capture = not measured, and that is a failure, never a pass.
//
// Not in the full test run (vitest.config.ts; dyn-look-p05-proofs.test.ts guards that list). Both long proofs in full:
//   P05_PROOFS=1 P05_STATE=<M/state/P05> P05_CLASSIFICATION=<file> npx vitest run test/dyn-look-p05-refile.test.ts test/dyn-look-p05-asold.test.ts
// Env: P05_CLASSIFICATION, P05_STATE (see dyn-look-p05-generator.test.ts); P05_FINAL=1 = P05's final gate, where no row
// may be left; P05_ENTRY=<entry or control,…> draws only those (a local run, never a gate); P05_REFILE_OUT=<file> gets one
// line per entry as soon as it is drawn, so a stopped run keeps what it measured.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { lookHeldControls, lookPanelKinds } from "../src/admin/leadgen/look-panel/model";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { setup } from "./helpers/dyn-look-check7-pages";
import { ROOT, captures, planted, MOVING, WORDS, NAMES, closePages, differences, measure, part, put, same, still, valuesOf, type Drawing, type Write } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { cardListed, pressCase } from "./helpers/dyn-look-p05-press-cases";

type Obj = Record<string, any>;
/** S0 row 1399: look rows in files whose rows must be mapped. Each keeps its kind until the merge that maps it. */
const GUARDED = [
  "part-choice/style/side-picture-width", "part-choice/style/side-picture-height", "part-choice/style/circle-side",
  "part-choice/style/pictures-and-icons-on-the-answers/picture-fit", "part-choice/style/more-style/alignment",
  "part-choice/style/more-style/pull-up-over-the-part-above", "part-choice/animation/gap-between-answers",
  "part-choice/animation/when-an-answer-is-picked", "part-choice/animation/when-the-answer-is-wrong",
  "part-headline/style/more-placement/height", "part-headline/style/more-placement/side-by-side-with-the-next-part",
  "part-headline/style/more-placement/fine-tune-position-up-to-48-px-each-way",
  "part-headline/style/more-placement/pull-up-over-the-part-above", "part-headline/animation/starts",
  "part-headline/animation/count-up-when-shown", "part-headline/animation/keeps-drawing-attention",
  "theme-progress/style/style", "theme-progress/look/track-same-colour-as-chart-colours-track",
];
const LEFT = process.env.P05_FINAL === "1" ? 0 : GUARDED.length;
const FILED = ["behaviour", "content"];

const classification = (): { control: string; verdict: string }[] => {
  const file = process.env.P05_CLASSIFICATION;
  if (!file || !existsSync(file)) throw new Error("P05_CLASSIFICATION must name behaviour-classification-2026-12-22.json");
  return JSON.parse(readFileSync(file, "utf8")).rows;
};
/** Rows that do change a property and are still no look. The classification read each of the first group and judged it true
 *  behaviour; the last one is a content row. A row that is not named here fails. */
const NO_LOOK = [
  // where a part sticks on the screen
  "part-button/style/position", "part-legal/style/position", "part-sticky/style/stick-to", "part-card/style/more-placement/stick-to-the-screen",
  "part-group/style/more-placement/stick-to-the-screen", "part-columns/style/more-placement/stick-to-the-screen", "part-grid/style/more-placement/stick-to-the-screen",
  // which boxes the visitor fills, and a button that clears the answer
  "part-date/style/look", "part-date/style/clear-button-in-the-box", "part-address/style/layout-of-the-boxes",
  // what counts as progress
  "theme-progress/style/fills-by",
  // S0 row 1399, the P05 desk's list of 23 December, each with the classification's reason. Not here: the
  // whole-funnel buttons (REQUESTS.csv line 2057).
  "part-tick-box/style/look", // which control answers: box, switch or two buttons
  "part-loading-steps/animation/different-time-per-step", // how long each step fills
  "part-scale/style/zone-labels", // which words show
  "part-reviews/style/more-style/long-text", // a long review is cut, with a More button
  "part-reviews/animation/slides", // how the visitor moves between slides
  "part-reviews/animation/more-motion/wait-before-the-first-slide", // how the visitor moves between slides
  "part-reviews/animation/more-motion/move-between-cards-with", // how the visitor moves between slides
  "part-reviews/animation/more-motion/pause-while-touched", // how the visitor moves between slides
  "part-timer/style/position", // where it sticks on the screen
  "part-plan-stages/animation/auto-play", // when the next stage shows
  "part-story/animation/wait-before-the-first-slide", // when the next slide shows
  // S0, line 2066: half a look, and behaviour as a whole, because one control writes one stored value and has one owner.
  "part-reviews/style/layout", // a stack, a grid or slides the visitor moves through; leaving the slides clears their settings
  "part-loading-steps/style/more-style/steps-not-started-yet", // which steps show: later ones are dimmed or stay away until their turn
  "theme-frame/logos/show-on", // S0, line 2176: decides which screens show the logo strip (visibility logic)
];
/** Their press is meant to change the drawing of the kind, so this test cannot judge them (S0, line 2067). One that changes the
 *  drawing is accepted only by the name of the case that presses it in dyn-look-p05-theme-first.test.ts: without a case, or
 *  with a held one, it is reported. */
const BUTTON = /\/look-for-the-whole-funnel$/;
/** S0, line 2176, under PLAN-P05.md:971: nobody can press the button on Card until info_card is listed (line 2101), so its row is
 *  HELD: printed as NOT RUN, never as passed. The hold ends by itself when look/funnel-look-roles.json lists info_card, never
 *  passes the final gate, and counts only while this case of dyn-look-p05-box.test.ts is green. */
const CARD = "part-card/style/look-for-the-whole-funnel";
const CARD_REASON = "on Card at %i no Use for whole funnel and no heading, only Reset to theme, while info_card is not listed";
const heldCard = (control: string) => control === CARD && !cardListed() && process.env.P05_FINAL !== "1";
/** Which words show: a hidden label is clipped, so screen readers keep it. Its 13 sisters on the other questions do the same. */
const HIDDEN_WORDS = "part-name/style/question-label-on-the-page";
/** Rows S0 accepts by name for exactly the effect that was measured (REQUESTS.csv, file line of the answer). An effect is
 *  "<what> (<how>) [<value>, <place>]". Any other effect on the row is red. */
const more = (group: string, value: string) => (e: string) => {
  const m = /^number of (.*?) *\((\d+) → (\d+) elements\) \[(.*?), /.exec(e);
  return m?.[1] === group && Number(m[3]) === Number(m[2]) + 1 && m[4] === value;
};
const goesAway = (element: string, ...values: string[]) => (e: string) => values.some(v => e.startsWith(`display on ${element} (block → none) [${v}, `));
/** S0, line 2511: the one rule of the sticky progress row (frameProgressStickyRules) gives it three values, and its background is
 *  the page's own. So the funnel is drawn on a page of its own colour (BESIDE), and only that colour passes. */
const STICKS = "theme-progress/look/stays-on-top-while-scrolling", PAGE = [221, 238, 255];
const ACCEPTED: Record<string, ((e: string) => boolean)[]> = {
  // 2249: the picture's own element, and the colour of the layer behind it on a phone (designs/dyn-frame.ts:30).
  "theme-frame/background/background-image": [more("IMG lg-frame-bg-img", "Choose from the library"),
    e => /^background-color on DIV lg-frame-background\S*#0 \(rgba\(0, 0, 0, 0\) → rgb\(255, 255, 255\)\) \[Choose from the library, (page|canvas|preview|play) 390[,\]]/.test(e)],
  "part-number/style/show-live-value-above-the-number-field": [more("SPAN", "sample true"), more("SMALL", "sample true")], // 2265: the added value line
  // 2292: the loop wrapper. 2331, 2337 (closed: these 20 effects): it takes the slides' box over from the part's own box, so these three values move into it;
  // `deck` below names a wrapper that does not have them.
  "part-story/animation/at-the-last-slide": [more("DIV [loop deck]", "Loop"), e => /^min-width on DIV #0 \(0px → auto\) \[Loop, (page|play) (390|1280)[,\]]/.test(e),
    e => /^(display on DIV #0 \(grid → block\)|grid-template-columns on DIV #0 \(minmax\(0px, 1fr\) → none\)) \[Loop, (canvas|preview) (390|1280)[,\]]/.test(e)],
  // By the rule of 2265: these two only take one named element away until its condition or its screen, and the map rows say so.
  "theme-frame/buttons/show-this-button-when": [goesAway("DIV lg-frame-cta.lg-frame-cta--header_right.lg-frame-region#0", "Add condition")],
  "theme-frame/logos/images/show-on": [goesAway("DIV lg-frame-image.lg-frame-image--m.lg-frame-region#0", "First screen only", "A range of screens", "Chosen screens")],
  // Contract §6 rule 2, X20 and 2473: the stick itself is behaviour, and nothing else on the row.
  "theme-header/header/header-stays-on-top-while-scrolling": [e => /^position on HEADER lg-header#0 \(sticky → static\) \[sample false, /.test(e)],
  [STICKS]: [["position", "sticky", "relative"], ["z-index", "30", "1"], ["background-color", `rgb(${PAGE.join(", ")})`, "rgba(0, 0, 0, 0)"]].map(([name, on, off]) =>
    e => e.replace(/ on DIV lg-frame-progress\.\S*#0 /, " on ROW ").startsWith(`${name} on ROW (${on} → ${off}) [sample false, `)),
  // By the rule of 2265, the map row says so: another image adds the logo with its own box; the editor's mark for a missing logo
  // goes when there is an image or No logo is picked.
  "theme-header/header/logo": [e => /^number of (HEADER lg-header|DIV lg-header-inner|IMG lg-logo-img) *\(0 → 1 elements\) \[Another image from the Media library, /.test(e),
    e => /^number of (SPAN lg-frame-logo-fallback|rect) *\(1 → 0 elements\) \[(Another image from the Media library|No logo), (canvas|preview|play) /.test(e)],
  "part-reviews/style/more-style/stars": [e => /^number of (DIV lg-dyn-rating|SPAN|svg|path) *\(\d+ → 0 elements\) \[Hidden, /.test(e)], // 2292: the rating is left out
  // 2292: links the label to the field; without a typed label it writes Email (Phone) above it (components/presets.ts, contactInputLabel).
  "part-email/style/link-the-label-to-the-email-box": [more("LABEL lg-label", "sample true")],
};
/** HELD by S0 (line 2307): the editor puts a STYLE element between two answer grids, so 18 px come back there. The hold is
 *  printed, ends by itself when P06's fix is in (nothing left to hold is a failure), and never passes the final gate. */
const gap = (grid: string) => (e: string) => new RegExp(`^margin-top on DIV ${grid}#0 \\(0px → 18px\\) \\[off, (canvas|preview|play) 1280[,\\]]`).test(e);
const HELD_GAP: Record<string, (e: string) => boolean> = {
  "part-picture-answers/style/show-each-answer-s-small-line-under-its-label": gap("lg-card-grid"),
  "part-multi-select/style/show-each-answer-s-small-line-under-its-label": gap("lg-card-grid\\.lg-multi"),
};
const heldGap = (control: string, e: string) => process.env.P05_FINAL !== "1" && !!HELD_GAP[control]?.(e);
const expected = (control: string, e: string) => !!ACCEPTED[control]?.some(is => is(e)) || heldGap(control, e);
/** S0, line 2067: rows this test cannot draw, each with the reason it gives and the test that proves how it is filed. They
 *  count only while that test is green. Another reason is red. */
const ELSEWHERE = "dyn-look-p05-elsewhere.test.ts", FROM_PART = "it writes the section record from a part", NO_PLACE = (owner: string) => `the test cannot write the ${owner} record; a drawing of it is needed`;
const PROVEN: Record<string, [reason: string, by: string]> = {
  "part-answer-toast/style/icon": [NO_PLACE("part"), ELSEWHERE], "part-answer-toast/animation/stays-for": [NO_PLACE("part"), ELSEWHERE],
  "part-button/style/position": ["Stuck to the bottom: the part is not drawn on page 390", ELSEWHERE],
  "part-tick-box/style/card-around-it": [FROM_PART, ELSEWHERE], "part-line-chart/style/card-around-it": [FROM_PART, ELSEWHERE],
  "part-bars-chart/style/card-around-it": [FROM_PART, ELSEWHERE], "part-scale/style/card-around-it": [FROM_PART, ELSEWHERE],
  "part-rating/style/card-around-it": [FROM_PART, ELSEWHERE],
  "part-create-account/style/eye-to-show-the-password": [NO_PLACE("section"), ELSEWHERE],
  "screen-settings/look/show-as": [NO_PLACE("section"), "dyn-look-p05-show-as.test.ts"],
  "theme-frame/disclosure/disclosure-text": ['a "area" control whose row holds no option values; no captured save', "leadgen-disclosure-popup.test.ts"],
  "theme-frame/logos/images/btns-6": ["no binding; no captured save", "fbc-8b-18-bind-frame.test.ts"],
};
const looksByReading = () => new Set(classification().filter(r => r.verdict === "MISFILED-LOOK").map(r => r.control));

// ---- filed ---------------------------------------------------------------------------------------------------------------
const stillFiled = (rows: readonly MapRow[]) => {
  const looks = looksByReading();
  return rows.filter(r => FILED.includes(r.kind) && looks.has(r.control)).map(r => r.control);
};
/** R-i: the old controls the editor hides while a look for every kind is stored at the funnel. */
const hidden = (rows: readonly MapRow[]) => [...lookHeldControls(lookPanelKinds().map(k => k.role), rows).keys()];

describe("HO-109: rows that change a look are not filed as behaviour or content", () => {
  it("the classification holds the 643 rows, the 18 guarded rows among them", () => {
    const looks = looksByReading();
    // 644 until S0-1054: the Subheadline's count-up-when-shown switch is behaviour, not a look (T432).
    expect(looks.size).toBe(643);
    expect(GUARDED.filter(c => !looks.has(c))).toEqual([]);
    const behaviour = new Set(classification().filter(r => r.verdict === "TRUE-BEHAVIOUR").map(r => r.control));
    expect(NO_LOOK.filter(c => !behaviour.has(c)), "the exceptions are the classification's own").toEqual([]);
  });

  it(`at most ${LEFT} are left, and only guarded ones`, () => {
    const left = stillFiled(MAP_ROWS);
    expect(left.filter(c => LEFT === 0 || !GUARDED.includes(c)), `${left.length} left`).toEqual([]);
  });

  it("a refiled row waits with no kind, no role and a reason, or is mapped", () => {
    const looks = looksByReading();
    const wrong = MAP_ROWS.filter(r => looks.has(r.control) && !GUARDED.includes(r.control)
      && !(r.kind === "look" ? r.role && (r.look.length || Object.keys(r.options).length) : r.kind === "" && !r.role && r.why.trim()));
    expect(wrong.map(r => r.control)).toEqual([]);
  });

  it("the refile hides no control from the editor; a refiled row given a role would", () => {
    // Compared with the same rows as they stood before the refile: a few are hidden by their entry, whatever their kind
    // (model.ts KIND_LINKS), so the refile neither adds nor removes them.
    const looks = looksByReading(), before = new Set(hidden(MAP_ROWS.map(r => looks.has(r.control) ? { ...r, kind: "behaviour", role: "" } as MapRow : r)));
    const mine = (rows: readonly MapRow[]) => hidden(rows).filter(c => looks.has(c) && !before.has(c));
    expect(mine(MAP_ROWS)).toEqual([]);
    const row = MAP_ROWS.find(r => r.control === "part-dropdown/style/more-style/pull-up-over-the-part-above")!;
    expect(mine(MAP_ROWS.map(r => r === row ? { ...r, kind: "", role: "input" } as MapRow : r))).toEqual([row.control]);
  });
});

// ---- drawn ---------------------------------------------------------------------------------------------------------------
const PER_SCREEN = 12;
const TIMEOUT = 5_400_000;
const at = (o: Obj, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
afterAll(closePages);

type Result = { control: string; changes: string[]; unmeasured?: string };
const results = new Map<string, Result>();
/** What `drawn` has otherwise than `base`, apart from what already differs between two drawings of the same thing.
 *  Where the number of elements of a group changes, the P05 desk's rule of 23 December holds:
 *  - behaviour: a changed number is a changed drawing, and the elements that stay are compared as well;
 *  - content: a changed number is expected; an element is a change when no element of its group looked like it before;
 *  - content, and the group is empty on one side: there is nothing to compare, so the row is not measured (`empty`);
 *  - any row, and the number already differs between the two drawings of the same thing: not measured either. */
/** A band that sticks and one that does not are the same element with another class, so what differs on it is compared. */
const oneName = (d: Drawing): Drawing => {
  const out: Drawing = {};
  for (const [key, all] of Object.entries(d)) (out[key.replace(/\.[\w-]+--(sticky|static)(?![\w-])/g, "")] ??= []).push(...all);
  return out;
};
const compare = (kind: string, ...three: [base: Drawing, again: Drawing, drawn: Drawing]) => {
  const [base, again, drawn] = three.map(oneName) as typeof three;
  const noise = differences(base, again), empty: string[] = [], number: string[] = [];
  const found = new Map([...differences(base, drawn)].filter(([what]) => !noise.has(what)));
  for (const key of new Set([...Object.keys(base), ...Object.keys(again), ...Object.keys(drawn)])) {
    const was = base[key] ?? [], now = drawn[key] ?? [], how = `${was.length} → ${now.length} elements`, twin = again[key]?.length ?? 0;
    if (twin !== was.length) { empty.push(`${key}: ${was.length} and ${twin} elements without the value`); continue; }
    if (was.length === now.length) continue;
    number.push(`${key}: ${how}`);
    if (kind !== "content") {
      found.set(`number of ${key}`, how);
      // The elements that are on both sides still look the same: each of the smaller side is like one of the other side.
      const [few, many] = was.length < now.length ? [was, now] : [now, was];
      few.forEach((css, i) => {
        const [near] = many.map(o => css.flatMap((v, n) => same(v, o[n]!) ? [] : [[NAMES[n]!, few === was ? `${v} → ${o[n]}` : `${o[n]} → ${v}`] as const])).sort((a, b) => a.length - b.length);
        for (const [name, change] of near!) found.set(`${name} on ${key}, kept #${i}`, change);
      });
    }
    else if (!was.length || !now.length) empty.push(`${key}: ${how}`);
    else now.forEach((css, i) => {
      // The element before that is most like it; none of its differences is left when it is the same.
      const [near] = was.map(old => css.flatMap((v, n) => same(v, old[n]!) ? [] : [[NAMES[n]!, `${old[n]} → ${v}`] as const])).sort((a, b) => a.length - b.length);
      for (const [name, change] of near!) found.set(`${name} on ${key}, new look #${i}`, change);
    });
  }
  return { found, empty, number };
};
/** The Story part's loop wrapper beside the part's own box without it: what the box gave up and the wrapper does not have. */
const TAKEN = ["display", "min-width", "grid-template-columns"];
const deck = (base: Drawing, drawn: Drawing) => {
  const own = base["DIV "]?.[0], wrapper = drawn["DIV [loop deck]"]?.[0];
  return own && wrapper && !base["DIV [loop deck]"] ? TAKEN.map(p => [p, NAMES.indexOf(p)] as const).filter(([, n]) => !same(own[n]!, wrapper[n]!)).map(([p, n]) => [`${p} on the loop wrapper`, `${own[n]} → ${wrapper[n]}`] as const) : [];
};
type Changes = Record<string, Map<string, string>>;
/** Rows whose value changes the number of elements: each is named in the run, whatever comes of it. */
const numbers = new Map<string, Set<string>>();
const changes = (row: MapRow, option: string, where: string, base: Drawing, again: Drawing, drawn: Drawing) => {
  const { found, empty: all, number } = compare(row.kind, base, again, drawn);
  const empty = all.filter(e => !expected(row.control, `number of ${e.replace(/: (.*)$/, " ($1)")} [${option}, ${where}]`));
  if (number.length) numbers.set(row.control, new Set([...numbers.get(row.control) ?? [], ...number.map(n => `${n} [${option}, ${where}]`)]));
  if (empty.length) results.get(row.control)!.unmeasured ??= `${option}: nothing to compare with, ${empty.join("; ")} on ${where}`;
  for (const [what, how] of deck(base, drawn)) found.set(what, how);
  return found;
};
/** The whole funnel button of a kind is judged by name in the theme-first test, where its press case is. */
const pressed = (control: string) => BUTTON.test(control) && !!pressCase(control.split("/")[0]!);
const any = (c: Changes) => Object.values(c).some(m => m.size);
/** On a busy machine one drawing can be read before its motion has ended. A change of a look is there in both of two
 *  tries, and it is the same one where a try found the value still moving. */
const both = (a: Changes, b: Changes): Changes => Object.fromEntries(Object.entries(a).map(([where, m]) => [where, new Map([...m].filter(([what, how]) => {
  const then = b[where]?.get(what);
  return then !== undefined && (then === how || !`${how} ${then}`.includes(MOVING));
}))]));
const moves = (c: Changes) => Object.values(c).some(m => [...m.values()].some(how => how.includes(MOVING)));
/** What is there in the first try and in every later one. Two tries are enough for a value at rest. A loader on the screen
 *  moves and rests in turn, so a difference that is only "moving here, at rest there" must hold in five. */
const tried = async (first: Changes[], look: () => Promise<Changes[]>): Promise<Changes[]> => {
  let left = first;
  for (let n = 1; n < 5 && (n === 1 ? left.some(any) : left.some(moves)); n++) {
    const more = await look();
    left = left.map((c, i) => both(c, more[i]!));
  }
  return left;
};
/** Seen in the first try and not in every later one: no failure, but named in the run. */
const once = new Map<string, string[]>();
const note = (control: string, option: string, first: Changes, found: Changes) => {
  for (const [where, m] of Object.entries(first)) for (const [what, how] of m) {
    if (!found[where]!.has(what)) once.set(control, [...once.get(control) ?? [], `${what} (${how}) [${option}, ${where}]`]);
  }
  for (const [where, m] of Object.entries(found)) for (const [what, how] of m) results.get(control)!.changes.push(`${what} (${how}) [${option}, ${where}]`);
};

/** A Timer part is drawn for a visitor only when the funnel has its timer (Funnel › Values). */
const TIMERS = [{ area: "variables", settings: { v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Countdown", start: "lgs_p05", seconds: 125 }] } }];
const make = (entry: string, serial: number) => {
  const node = part(entry, serial);
  if (entry === "part-timer") put(node, "props.timer_id", "t1");
  return node;
};
/** A part drawn by a pack (Timer) carries its id under another name. */
/** Rows stored on a part: many copies of the part on one screen, one per value, beside two untouched copies. */
async function drawParts(entry: string, rows: MapRow[]) {
  const jobs = rows.flatMap(row => {
    const values = valuesOf(row);
    if (typeof values === "string") { results.get(row.control)!.unmeasured = values; return []; }
    const elsewhere = values.flatMap(v => v.writes).find(w => w.owner !== "part");
    if (elsewhere) { results.get(row.control)!.unmeasured = `it writes the ${elsewhere.owner} record from a part`; return []; }
    return values.map(v => ({ row, ...v }));
  });
  for (let i = 0; i < jobs.length; i += PER_SCREEN) {
    const batch = jobs.slice(i, i + PER_SCREEN);
    const nodes = [make(entry, 1), make(entry, 2), ...batch.map((job, n) => {
      const node = make(entry, n + 3), types = job.row.binding.typePaths ?? {};
      for (const w of job.writes) put(node, w.path === job.row.binding.path ? types[node.type] ?? w.path : w.path, w.value);
      return node;
    })];
    // Typed words are compared with other typed words: the first words in an empty field also bring their box.
    const other = new Map<number, number>();
    batch.forEach((job, n) => {
      if (job.option !== WORDS) return;
      const node = make(entry, nodes.length + 1);
      for (const w of job.writes) put(node, w.path === job.row.binding.path ? job.row.binding.typePaths?.[node.type] ?? w.path : w.path, "More words {n}");
      other.set(n, nodes.push(node) - 3); // its place among the drawings after the two untouched copies
    });
    const look = async (): Promise<Changes[]> => {
      const drawn = await measure(nodes.map(n => ROOT(n.question_id)), lookFixture({ parts: nodes, quoteAreas: entry === "part-timer" ? TIMERS : [] }));
      return batch.map((job, n) => Object.fromEntries(Object.entries(drawn).map(([where, [base, again, ...rest]]) => {
        const words = other.has(n) ? rest[other.get(n)!] : undefined;
        if (base && again && rest[n] && (words || !other.has(n))) {
          const [a, b] = words ? [words, words] : [base, again];
          return [where, changes(job.row, job.option, where, a, b, rest[n]!)];
        }
        results.get(job.row.control)!.unmeasured ??= `${job.option}: the part is not drawn on ${where}`;
        return [where, new Map<string, string>()];
      })));
    };
    const found = await look(), left = await tried(found, look);
    batch.forEach((job, n) => { if (any(found[n]!)) note(job.row.control, job.option, found[n]!, left[n]!); });
  }
}

const SHOWN = Object.keys(ADD_PART_TYPES).filter(id => !/popup|exit-offer|sticky|checkout|plan-cards|addon-offer|create-account/.test(id));
/** Rows stored on the funnel, the saved theme or the quote: the whole document, with one part of every kind on it. */
async function drawDocument(rows: MapRow[], done: Done) {
  const h = await setup() as Obj, nodes = SHOWN.map((id, n) => part(id, n + 1)), fixture = lookFixture({ parts: nodes });
  const draw = async () => Object.fromEntries(Object.entries(await measure(["body"], fixture)).map(([k, [d]]) => [k, d!]));
  const [base, again] = [await draw(), await draw()];
  for (const [n, row] of rows.entries()) {
    if (n && rows[n - 1]!.entry !== row.entry) done(rows[n - 1]!.entry);
    const values = row.control === STEP_NAMES ? otherNames(h) : valuesOf(row);
    if (typeof values === "string") { results.get(row.control)!.unmeasured = values; continue; }
    /** The row's own two drawings without the value, where it needs something beside it: the same for each of its values. */
    let beside: [typeof base, typeof base] | undefined;
    /** The document with the value, compared with `from` (two drawings of it without the value). */
    const look = async (v: (typeof values)[number], [first, second]: [typeof base, typeof base]): Promise<Changes> => {
      const undo: (() => void)[] = [];
      try {
        if (BESIDE[row.control]) {
          for (const w of BESIDE[row.control]!) undo.push(store(h, w));
          accepted(h);
          [first, second] = beside ??= [await draw(), await draw()];
        }
        for (const w of v.writes) undo.push(store(h, MORE_BLOCKS.includes(row.control) ? added(w, BESIDE[row.control]![0]!) : w));
        if (v.writes.some(w => w.owner === "frame")) accepted(h);
        const drawn = await draw();
        // Typed words are compared with other typed words: the first words in an empty record also create that record.
        if (v.option === WORDS) {
          for (const w of v.writes) undo.push(store(h, { ...w, value: "More words {n}" }));
          first = second = await draw();
        }
        return Object.fromEntries(Object.keys(base).map(where => [where, changes(row, v.option, where, first[where]!, second[where]!, drawn[where]!)]));
      } finally { while (undo.length) undo.pop()!(); }
    };
    for (const v of values) {
      try {
        const found = await look(v, [base, again]);
        // Every later try has new drawings without the value: one old drawing, taken while a loader rested, is no second look.
        const [left] = await tried([found], async () => { beside = undefined; return [await look(v, BESIDE[row.control] ? [base, again] : [await draw(), again])]; });
        if (any(found)) note(row.control, v.option, found, left!);
      } catch (e) {
        if (!(e instanceof NotStored)) throw e;
        results.get(row.control)!.unmeasured = e.message;
      }
    }
  }
  done(rows.at(-1)!.entry);
}
class NotStored extends Error {}
/** The captured save of "+ Add step" replaces the whole list by one step without screens, so no step is the current one any
 *  more. What the row holds is the names: the funnel gets two named steps, and the same steps are drawn with other names. */
const STEP_NAMES = "theme-progress/style/step-names-named-steps";
const steps = (h: Obj, name: string): Write[] => {
  const [first, ...rest] = (h.sections as Obj[]).map(s => String(s.public_id));
  const sections = { segments: [[first], rest].map((screens, i) => ({ label: `${name} ${i + 1}`, screens })), hide_on: [], hide_unmapped: false };
  const issues = progressArea.validate({ sections });
  if (!rest.length || issues.length) throw new Error(`the named steps are refused: ${JSON.stringify(issues)}`);
  return Object.entries(sections).map(([key, value]) => ({ owner: "quote-area:progress", path: `sections.${key}`, value }));
};
function otherNames(h: Obj): ReturnType<typeof valuesOf> {
  BESIDE[STEP_NAMES] = steps(h, "Step");
  return [{ option: "other names", writes: steps(h, "Other name") }];
}
/** These two values choose which element a block is. Added to a block that has every kind, each is compared with its own kind;
 *  put in its place, the other kinds would be gone with nothing to compare. */
const MORE_BLOCKS = ["theme-frame/buttons/free-text/block-type", "theme-frame/buttons/free-text/heading-level"];
const added = (w: Write, beside: Write): Write => {
  const [mine] = w.value as Obj[], [all] = beside.value as Obj[];
  return { ...w, value: [{ ...mine, blocks: [...all!.blocks, ...mine!.blocks] }] };
};
function freeText(...blocks: Obj[]): Write[] { return [{ owner: "frame", path: "free_text", value: [{ id: "sample", slot: "below_section", align: "center", blocks }] }]; }
function picture(own: Obj): Write[] { return captures()["theme-frame/logos/images/show-on"]!["Every screen"]!.map(w => ({ ...w, value: [{ ...(w.value as Obj[])[0], ...own }] })); }
/** What a control needs beside it before its value is a record the product accepts; both drawings have it. */
const LOGO: Write[] = [{ owner: "frame", path: "header.logo_media_id", value: "hero.webp" }, { owner: "frame", path: "header.logo_source", value: "manual" }];
const BESIDE: Record<string, Write[]> = {
  // The drawn site has no logo of its own, and the harness reads the site before the first drawing: so Site logo is the page as it
  // is, and the picture is stored without being chosen.
  "theme-header/header/logo": [LOGO[0]!],
  "theme-header/header/header-stays-on-top-while-scrolling": LOGO, // without a logo or a name the band is empty
  [STICKS]: [{ owner: "theme", path: "roles.page_bg", value: `#${PAGE.map(n => n.toString(16)).join("")}` }],
  "theme-header/extras/own-tagline": [{ owner: "frame", path: "header.tagline", value: "Other words" }],
  // Without a stored background the first picture also creates the record, and with it the page's own background colour.
  "theme-frame/background/background-image": [{ owner: "frame", path: "background", value: { role: "page_background", style: "flat" } }],
  "theme-frame/logos/show-on": [{ owner: "frame", path: "brand_logos", value: { enabled: true, layout: "row", items: [{ media_id: "hero.webp", alt: "Logo" }] } }],
  // The captured saves of these rows create the button, block, notice or picture they set. So both drawings have it: the button without
  // a condition, a block that holds every kind and level, to which a value adds its own, and the notice and picture with other words.
  "theme-frame/buttons/show-this-button-when": [{ owner: "frame", path: "cta_slots", value: [{ id: "sample", slot: "header_right", label: "Sample button", href: "/sample" }] }],
  "theme-frame/buttons/free-text/block-type": freeText({ type: "paragraph", html: "Sample words" }, { type: "heading", html: "Sample words", level: 2 }, { type: "list", items: ["Sample item"], style: "unordered" }),
  "theme-frame/buttons/free-text/heading-level": freeText(...[1, 2, 3, 4].map(level => ({ type: "heading", html: "Sample heading", level }))),
  "theme-frame/buttons/free-text/text-bold-italic-link": freeText({ type: "paragraph", html: "Other words" }),
  "theme-frame/disclosure/entry-text-selected-row": [{ owner: "frame", path: "disclosure.entries", value: [{ location: "bottom", text: "Other words", mode: "full" }] }],
  "theme-frame/logos/images/hover-caption": picture({ tooltip: "Other words" }),
  "theme-frame/logos/images/show-on": picture({}),
};
/** A frame the product refuses is dropped whole, and the page falls back to the default theme: that is no drawing of the value. */
function accepted(h: Obj) {
  const { config, problems } = validateFrameConfig(JSON.parse(h.db.prepare("SELECT frame_config_json AS json FROM leadgen_funnels WHERE id=?").get(h.funnel.id).json || "{}"));
  if (!config) throw new NotStored(`the product refuses the frame: ${problems.filter(p => p.severity === "error").map(p => p.path).join(", ")}`);
}
/** One write into the drawing harness's stored records; returns the way back. */
function store(h: Obj, w: Write): () => void {
  const area = /^quote-area:(.+)$/.exec(w.owner)?.[1];
  if (w.owner === "theme") {
    const before = structuredClone(h.record);
    put(h.record, w.path, w.value);
    return () => { for (const k of Object.keys(h.record)) delete h.record[k]; Object.assign(h.record, before); };
  }
  if (w.owner === "frame" || w.owner === "funnel-theme") {
    const column = w.owner === "frame" ? "frame_config_json" : "theme_json";
    const before = h.db.prepare(`SELECT ${column} AS json FROM leadgen_funnels WHERE id=?`).get(h.funnel.id).json;
    const next = JSON.parse(before || "{}");
    put(next, w.path, w.value);
    const set = h.db.prepare(`UPDATE leadgen_funnels SET ${column}=? WHERE id=?`);
    set.run(JSON.stringify(next), h.funnel.id);
    return () => set.run(before, h.funnel.id);
  }
  if (area) {
    const key = [h.funnel.quote_id, area];
    const before = h.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").get(...key);
    const next = JSON.parse(before?.json || "{}");
    put(next, w.path, w.value);
    const set = h.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)");
    set.run(...key, JSON.stringify(next));
    return () => before ? set.run(...key, before.json) : h.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").run(...key);
  }
  throw new NotStored(`the test cannot write the ${w.owner} record; a drawing of it is needed`);
}

const onPart = (r: MapRow) => Object.hasOwn(ADD_PART_TYPES, r.entry);
type Done = (entry: string) => void;
const drawings = (rows: readonly MapRow[]) => rows.reduce((n, r) => { const v = valuesOf(r); return n + (typeof v === "string" ? 0 : v.length); }, 0);
/** One line per drawn entry: its time, how many values were drawn, and each row that changed or was not measured. */
function writer(rows: readonly MapRow[], file: string): Done {
  let since = Date.now();
  const line = (o: Obj) => appendFileSync(file, JSON.stringify(o) + "\n");
  line({ entries: new Set(rows.map(r => r.entry)).size, rows: rows.length, values: drawings(rows), onParts: drawings(rows.filter(onPart)) });
  return entry => {
    const mine = rows.filter(r => r.entry === entry), seconds = Math.round((Date.now() - since) / 100) / 10;
    since = Date.now();
    line({ entry, seconds, rows: mine.length, part: onPart(mine[0]!), values: drawings(mine), found: mine.map(r => results.get(r.control)!)
      .filter(r => r.changes.length || r.unmeasured).map(r => ({ ...r, count: r.changes.length, changes: ACCEPTED[r.control] ? r.changes : r.changes.slice(0, 12) })),
      once: mine.filter(r => once.has(r.control)).map(r => `${r.control}: ${once.get(r.control)!.length}, first ${once.get(r.control)![0]}`) });
  };
}

async function drawRows(rows: readonly MapRow[], done: Done = () => {}): Promise<Result[]> {
  if (!existsSync(chromium.executablePath())) throw new Error("no Chromium: nothing was measured");
  for (const r of rows) results.set(r.control, { control: r.control, changes: [] });
  const rest = rows.filter(r => !onPart(r)).sort((a, b) => a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0);
  // One entry of the document goes first: it takes the longest per value, so the first times say how long the run is.
  const one = rest.find(r => drawings([r]))?.entry, head = rest.filter(r => r.entry === one), tail = rest.filter(r => r.entry !== one);
  if (head.length) await drawDocument(head, done);
  for (const entry of new Set(rows.filter(onPart).map(r => r.entry))) { await drawParts(entry, rows.filter(r => r.entry === entry)); done(entry); }
  if (tail.length) await drawDocument(tail, done);
  return rows.map(r => results.get(r.control)!);
}

describe("every behaviour and content row, drawn in the four places", () => {
  const only = process.env.P05_ENTRY?.split(",");
  const filed = MAP_ROWS.filter(r => FILED.includes(r.kind) && (!only || only.includes(r.entry) || only.includes(r.control)));

  it("no value of a row changes a look property, the guarded rows apart", async () => {
    const measured = await drawRows(filed, process.env.P05_REFILE_OUT ? writer(filed, process.env.P05_REFILE_OUT) : undefined);
    for (const r of measured) if (pressed(r.control)) console.log(`P05-refile ${r.control}: judged by dyn-look-p05-theme-first.test.ts > ${pressCase(r.control.split("/")[0]!)}`);
    for (const [control, found] of numbers) console.log(`P05-refile ${control} (${measured.find(r => r.control === control) && filed.find(r => r.control === control)!.kind}): the number of elements changes in ${new Set([...found].map(f => f.split(":")[0])).size} groups, first ${[...found][0]!.slice(0, 200)}`);
    if (measured.some(r => heldCard(r.control))) {
      expect(readFileSync(new URL("./dyn-look-p05-box.test.ts", import.meta.url), "utf8"), "the reason for the hold is tested").toContain(CARD_REASON);
      console.log(`P05-refile ${CARD}: NOT RUN, held by S0 (lines 2101, 2176) until info_card is listed; counts only while dyn-look-p05-box.test.ts > ${CARD_REASON} is green`);
    }
    const left = new Map(measured.map(r => [r.control, r.changes.filter(c => !expected(r.control, c))]));
    for (const r of measured) if (ACCEPTED[r.control]) console.log(`P05-refile ${r.control}: accepted by name (S0) for ${r.changes.length - left.get(r.control)!.length} effects, first ${r.changes.find(c => expected(r.control, c)) ?? "none"}`);
    const over = measured.filter(r => HELD_GAP[r.control] && process.env.P05_FINAL !== "1" && !r.changes.some(c => heldGap(r.control, c))).map(r => r.control);
    for (const r of measured) if (HELD_GAP[r.control] && !over.includes(r.control)) console.log(`P05-refile ${r.control}: HELD by S0 (line 2307) until P06 moves the STYLE element, ${r.changes.filter(c => heldGap(r.control, c)).length} effects, first ${r.changes.find(c => heldGap(r.control, c)) ?? "none"}`);
    expect(over, "nothing is left to hold: take the row out of HELD_GAP").toEqual([]);
    const changed = measured.filter(r => left.get(r.control)!.length && !pressed(r.control) && !heldCard(r.control) && ![HIDDEN_WORDS, ...NO_LOOK].includes(r.control));
    for (const r of changed) console.log(`P05-refile ${r.control}: ${new Set(left.get(r.control)!.map(c => c.split(" (")[0])).size} changes, first ${left.get(r.control)![0]!.slice(0, 200)}`);
    console.log(`refile_json ${JSON.stringify({ filed: filed.length, unmeasured: measured.filter(r => r.unmeasured).length, changed: changed.length, once: once.size, numbers: numbers.size })}`);
    expect(changed.map(r => r.control).filter(c => LEFT === 0 || !GUARDED.includes(c))).toEqual([]);
  }, TIMEOUT);

  it("every row was measured", () => {
    // The guarded rows are known looks that are filed wrong until their owner maps them.
    const proven = (r: Result) => PROVEN[r.control]?.[0] === r.unmeasured || LEFT > 0 && GUARDED.includes(r.control);
    for (const r of filed) if (PROVEN[r.control] && results.get(r.control)?.unmeasured) console.log(`P05-refile ${r.control}: not drawn here, counts only while ${PROVEN[r.control]![1]} is green`);
    const missing = filed.map(r => results.get(r.control)).filter(r => !r || r.unmeasured && !pressed(r.control) && !heldCard(r.control) && !proven(r));
    expect(missing.map(r => r && `${r.control}: ${r.unmeasured}`)).toEqual([]);
  });

  it("planted: taking a value away that is not there leaves the record as it was", () => {
    const record = { a: { b: 1 } };
    put(record, "x.y", null); put(record, "a.b.c", null);
    expect(record).toEqual({ a: { b: 1 } });
    put(record, "a.b", null); put(record, "x.y", 2);
    expect(record).toEqual({ a: {}, x: { y: 2 } });
  });

  it("planted: a value that moves between two readings is no difference, a value at rest is", async () => {
    const at = (width: string, colour: string): Drawing[] => [{ "SPAN ": [[width, colour]] }];
    const [a] = still(at("22.2%", "red"), at("22.1%", "red")), [b] = still(at("21.7%", "red"), at("21.6%", "red")), [c] = still(at("22.1%", "blue"), at("22.0%", "blue")), [d] = still(at("30%", "red"), at("30%", "red"));
    expect([b, c, d].map(x => differences(a!, x!).size)).toEqual([0, 1, 1]);
    const tries = (first: string, second?: string) => both({ page: new Map([["color", first]]) }, { page: new Map(second ? [["color", second]] : []) }).page!.size;
    expect([tries("red → blue"), tries(`red → ${MOVING}`, "red → blue"), tries("red → blue", "red → blue"), tries("red → blue", "red → green")]).toEqual([0, 0, 1, 1]);
    // What later tries find, one after the other: how many tries are drawn, and whether the change is left.
    const left = async (first: string, ...later: (string | undefined)[]) => {
      let n = 0;
      const [c] = await tried([{ page: new Map([["color", first]]) }], async () => { const how = later[n++]; return [{ page: new Map(how ? [["color", how]] : []) }]; });
      return [n, c!.page!.size];
    };
    const stops = `${MOVING} → red`;
    expect(await left("red → blue", "red → blue"), "at rest: two tries").toEqual([1, 1]);
    expect(await left("red → blue", undefined), "at rest, not there again").toEqual([1, 0]);
    expect(await left(stops, stops, undefined), "a loader that was moving twice").toEqual([2, 0]);
    expect(await left(stops, stops, stops, stops, stops), "a value that really ends a motion").toEqual([4, 1]);
  });

  it("planted: a behaviour row that takes an element away, a content row that adds an item in another colour, a group that was empty, a group whose number is not steady", () => {
    const at = NAMES.indexOf("color"), item = (colour: string) => NAMES.map((_, n) => n === at ? colour : ""), list = (...colours: string[]): Drawing => ({ "LI ": colours.map(item) });
    const of = (kind: string, a: Drawing, b: Drawing, again = a) => { const { found, empty, number } = compare(kind, a, again, b); return [[...found], empty, number.length]; };
    expect(of("behaviour", list("red", "red"), list("red")), "behaviour, one taken away").toEqual([[["number of LI ", "2 → 1 elements"]], [], 1]);
    expect(of("behaviour", list("red"), list("green", "blue")), "behaviour, one added and the old one changed").toEqual([[["number of LI ", "1 → 2 elements"], ["color on LI , kept #0", "red → green"]], [], 1]);
    expect(of("content", list("red"), list("red", "blue")), "content, one added in another colour").toEqual([[["color on LI , new look #1", "red → blue"]], [], 1]);
    expect(of("content", {}, list("red")), "content, empty before").toEqual([[], ["LI : 0 → 1 elements"], 1]);
    expect(of("content", list("red"), {}), "content, empty after").toEqual([[], ["LI : 1 → 0 elements"], 1]);
    expect(of("content", list("red"), list("red", "red")), "content, one added that looks the same").toEqual([[], [], 1]);
    expect(of("behaviour", list("red"), list("red")), "nothing changed").toEqual([[], [], 0]);
    for (const kind of ["behaviour", "content"]) expect(of(kind, list("red"), list("red", "red", "red"), list("red", "red")), `${kind}, 1 and 2 without the value, 3 with it`)
      .toEqual([[], ["LI : 1 and 2 elements without the value"], 0]);
  });

  it("planted: a row accepted by name is red for any other effect, and so is a held one", () => {
    const of = (control: string, ...effects: string[]) => effects.filter(e => !expected(control, e)), loop = "part-story/animation/at-the-last-slide", image = "theme-frame/background/background-image";
    const [line, multi] = Object.keys(HELD_GAP) as [string, string], colour = "background-color on DIV lg-frame-background.lg-frame-bg-style-flat#0 (rgba(0, 0, 0, 0) → rgb(255, 255, 255)) [Choose from the library, page";
    const good: [string, string][] = [[loop, "number of DIV [loop deck] (0 → 1 elements) [Loop, page 390]"], [image, "number of IMG lg-frame-bg-img (0 → 1 elements) [Choose from the library, page 1280]"], [image, `${colour} 390, the screen of the parts]`],
      ["part-reviews/style/more-style/stars", "number of svg  (5 → 0 elements) [Hidden, play 390]"], ["part-number/style/show-live-value-above-the-number-field", "number of SPAN  (1 → 2 elements) [sample true, page 390]"], ["part-email/style/link-the-label-to-the-email-box", "number of LABEL lg-label (0 → 1 elements) [sample true, page 390]"]];
    expect(good.flatMap(([c, e]) => of(c, e))).toEqual([]);
    const bad: [string, string][] = [[loop, "number of DIV  (5 → 6 elements) [Loop, page 390]"], [loop, "color on DIV #0 (red → blue) [Loop, page 390]"], [loop, "min-width on DIV #0 (0px → auto) [Loop, canvas 390]"], [loop, "min-width on DIV #1 (0px → auto) [Loop, play 390]"], [loop, "display on DIV #0 (grid → block) [Loop, play 390]"], [image, `${colour} 1280]`], [image, "opacity on IMG lg-frame-bg-img#0 (1 → 0.5) [Choose from the library, page 390]"],
      ["part-reviews/style/more-style/stars", "number of P  (5 → 0 elements) [Hidden, page 390]"], ["part-number/style/show-live-value-above-the-number-field", "number of SMALL  (0 → 2 elements) [sample true, page 390]"], ["part-email/style/link-the-label-to-the-email-box", "number of LABEL lg-label (1 → 0 elements) [sample true, page 390]"],
      [line, "margin-top on DIV lg-card-grid#0 (0px → 18px) [off, page 1280]"], [line, "margin-top on DIV lg-card-grid#0 (0px → 12px) [off, canvas 1280]"], [multi, "margin-top on DIV lg-card-grid.lg-multi#0 (0px → 18px) [off, canvas 390]"], ["part-choice/style/corners", "margin-top on DIV lg-card-grid#0 (0px → 18px) [off, canvas 1280]"]];
    expect(bad.filter(([c, e]) => !of(c, e).length)).toEqual([]);
    const row = "DIV lg-frame-progress.lg-frame-progress--align-center.lg-frame-region#0", at = "[sample false, page 390]", paint = (from: string) => `background-color on ${row} (${from} → rgba(0, 0, 0, 0)) ${at}`;
    expect(of(STICKS, `position on ${row} (sticky → relative) ${at}`, `z-index on ${row} (30 → 1) ${at}`, paint("rgb(221, 238, 255)")), "the sticky row").toEqual([]);
    const other = [paint("rgb(255, 255, 255)"), `position on ${row} (sticky → static) ${at}`, `min-height on ${row} (40px → 0px) ${at}`, `z-index on DIV lg-frame-steps#0 (30 → 1) ${at}`];
    expect(of(STICKS, ...other), "a fixed white, another value, a fourth effect, another element").toEqual(other);
    const css = (...v: string[]) => NAMES.map(n => v[TAKEN.indexOf(n)] ?? ""), story = (wrapper: string[]) => deck({ "DIV ": [css("grid", "0px", "minmax(0px, 1fr)")] }, { "DIV ": [css("block", "auto", "none")], "DIV [loop deck]": [wrapper] }).map(([p, how]) => `${p} (${how}) [Loop, canvas 390]`);
    expect(story(css("grid", "0px", "minmax(0px, 1fr)")), "the wrapper has what the part's box had").toEqual([]);
    expect(of(loop, ...story(css("block", "0px", "none"))), "the wrapper without its grid").toHaveLength(2);
    const held: [string, string][] = [[line, "margin-top on DIV lg-card-grid#0 (0px → 18px) [off, canvas 1280]"], [multi, "margin-top on DIV lg-card-grid.lg-multi#0 (0px → 18px) [off, play 1280]"]];
    expect(held.flatMap(([c, e]) => of(c, e)), "held before the final gate, red in it").toHaveLength(process.env.P05_FINAL === "1" ? 2 : 0);
  });

  it("planted: a part whose screen is not reached is not measured; on its own screen the page's scripts draw its look", async () => {
    const behaviour = MAP_ROWS.find(r => r.control === "part-ring-loader/animation/speed")!;
    planted.stay = true;
    const [never] = await drawRows([behaviour]).finally(() => { planted.stay = false; });
    expect(never!.unmeasured, "stays on the first screen").toMatch(/the part is not drawn on page/);
    const look = MAP_ROWS.find(r => r.control === "part-ring-loader/style/size")!;
    const [ring] = await drawRows([{ ...look, kind: "behaviour" } as MapRow]);
    expect(ring!.unmeasured).toBeUndefined();
    expect(ring!.changes.filter(c => /page (390|1280)/.test(c)), "a ring look filed as behaviour is caught on the visitor page").not.toEqual([]);
  }, TIMEOUT);

  it("planted: a mapped look row filed as behaviour is caught, a row that draws nothing is not", async () => {
    const look = MAP_ROWS.find(r => r.control === "part-choice/style/corners")!;
    const quiet = MAP_ROWS.find(r => r.control === "theme-frame/background/back-button/on-the-first-screen-go-back-to-the-previous-page")!;
    const [a, b] = await drawRows([{ ...look, kind: "behaviour" } as MapRow, quiet]);
    expect(a!.changes.join("\n")).toMatch(/border-top-left-radius/);
    expect(b).toEqual({ control: quiet.control, changes: [] });
  }, TIMEOUT);
});
