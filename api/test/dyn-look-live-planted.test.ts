// The proof of the live-page layer, part 2: faults put into the code one by one, each must turn it red at the right place.
// The newer engine: the 14 movement faults two readers found (their repairs taken back, on the commit that holds them all).
// The older engine: eight faults a visitor or a report would feel. Run: cd api && npx vitest run test/dyn-look-live-planted.test.ts
import { afterAll, describe, expect, it } from "vitest";
import { codeOf, type Code, type Plant } from "./helpers/dyn-look-live-code";
import { causes, compare, type Difference } from "./helpers/dyn-look-live-compare";
import { entries, type Funnels } from "./helpers/dyn-look-live-data";
import { byTheme, movements, older, onlyMove } from "./helpers/dyn-look-live-madeup";
import { closeBrowser, startSide, type Trace } from "./helpers/dyn-look-live-walk";

const MOVES = "625ddf598"; // all 14 repairs
type Case = { nr: string; what: string; funnel: () => Promise<Funnels>; plants: Plant[]; width?: number; /** Where it must be told. */ at: (d: Difference) => boolean };
const L = "public/leadgen/", on = (element: RegExp, what: RegExp) => (d: Difference) => element.test(d.element) && what.test(d.what);
const NEWER: Case[] = [
  { nr: "1a", what: "a headline that does not count starts to count", funnel: movements, at: on(/./, /its words|attribute|name/), plants: [{ file: `${L}look/reader.ts`, from: "if (!isObj(dyn) || !isObj(dyn.count_up)) return;", to: "if (!isObj(dyn) || !isObj(dyn.count_up)) return { stored };" }] },
  { nr: "2", what: "a loop's time alone gives a plain part an entrance", funnel: movements, at: on(/lg-/, /movement|attribute data-lg-motion/), plants: [{ file: `${L}dynamic/l5/client/motion.ts`, from: '!((loop || loopMs !== undefined || untilTouch) && (part.dyn?.motion?.loop ?? "none") !== "none")) return;', to: "loopMs === undefined && !untilTouch) return;" }] },
  { nr: "3", what: "the funnel's own page speed and entrance are ignored", funnel: movements, at: on(/./, /movement|--lg|animation/), plants: [{ file: `${L}designs/theme-dyn.ts`, from: "{ ...saved?.page, ...funnel?.page }", to: "{ ...saved?.page }" }] },
  { nr: "4", what: "a page whose only movement is a look doesn't load the player", funnel: onlyMove, at: on(/./, /movement|attribute|is there/), plants: [{ file: `${L}dynamic/registry.ts`, from: 'if (hasPartMotion((component as { look?: Looks }).look)) yield "l5";', to: "" }] },
  { nr: "5", what: "the running line drops a stored fine-tune", funnel: movements, at: on(/./, /movement lg-dyn-marquee/), plants: [{ file: `${L}dynamic/l5/client/motion.ts`, from: "@keyframes lg-dyn-marquee{from{transform:translateX(100%);clip-path:inset(0 100% 0 0)}50%{transform:none;clip-path:inset(0)}to{transform:translateX(-100%);clip-path:inset(0 0 0 100%)}}",
    to: "@keyframes lg-dyn-marquee{from{translate:100%;clip-path:inset(0 100% 0 0)}50%{translate:0;clip-path:inset(0)}to{translate:-100%;clip-path:inset(0 0 0 100%)}}" }] },
  { nr: "6", what: "a loop's time stretches the Continue button's glow", funnel: movements, at: on(/button/, /movement|animation-duration/), plants: [{ file: `${L}dynamic/l5/client/motion.ts`, from: "animation-duration:var(--lg-loop-ms),var(--lg-dyn-motion-ms,300ms)!important", to: "animation-duration:var(--lg-loop-ms)!important" }] },
  { nr: "7", what: "the running line cuts off its neighbours", funnel: movements, at: on(/./, /overflow/), plants: [{ file: `${L}dynamic/l5/client/motion.ts`, from: ":root:has(${on}=marquee]),:root:has(${on}=marquee]) body,.lg-dyn-popup-host :has(>${on}=marquee]){overflow-x:clip}", to: ":has(>${on}=marquee]){overflow-x:clip}" }] },
  { nr: "8", what: "Grow on a pinned bar comes as a plain fade", funnel: movements, at: on(/./, /movement|attribute data-lg-stick/), plants: [{ file: `${L}dynamic/l3/client/stick.ts`, from: 'if (type === "scale" || type === "pop" || type === "grow") {', to: 'if (type === "scale" || type === "pop") {' }] },
  { nr: "9", what: "a group's own movement stands still", funnel: movements, at: on(/./, /movement|attribute data-lg/), plants: [{ file: `${L}config-dto.ts`, from: "const moves = hasPartMotion(node.look as Looks | undefined);", to: "const moves = false as boolean;" }] },
  { nr: "10", what: "half the room is kept free for a growing bar", funnel: movements, at: on(/./, /padding|--lg|box|height|scroll/), plants: [{ file: `${L}dynamic/l3/client/stick.ts`, from: '/-(scale|grow)/.test(el.getAttribute(motionAttr) ?? "") || el.getAttribute("data-lg-motion") === "in" ? el.offsetHeight', to: 'el.getAttribute(motionAttr)?.includes("-scale") ? el.offsetHeight' }] },
  { nr: "11", what: "a layout's movement is lost on a page that is newer only by its theme", funnel: byTheme, at: on(/./, /movement|attribute data-lg/), plants: [{ file: `${L}config-dto.ts`, from: "          delete c.conditional;\n          c.moves_only = true;\n          return true;", to: "          return false;" }] },
  { nr: "12", what: "a moving group keeps an otherwise empty screen", funnel: movements, at: d => d.element === "the visit" || d.what === "is there" || /words/.test(d.what), plants: [{ file: `${L}runtime/dependencies.ts`, from: "section.components.filter(c => !(c as { moves_only?: true }).moves_only)", to: "section.components.filter(() => true)" }] },
  { nr: "13", what: "a loop's time and repeat leak into the pinned bar's arrival and the glow", funnel: movements, at: on(/./, /movement|animation/), plants: [{ file: `${L}look/css.ts`, from: ":not([data-lg-loop=shine],[data-lg-stick-motion],[data-lg-stick-arriving])", to: ":not([data-lg-loop=shine])" }, { file: `${L}look/css.ts`, from: '"infinite,1"', to: '"infinite"' },
    { file: `${L}dynamic/l5/client/motion.ts`, from: "=shine],[data-lg-stick-motion],[data-lg-stick-arriving])", to: "=shine])" }] },
  { nr: "14", what: "loop “None” alone gives an entrance", funnel: movements, at: on(/lg-/, /movement|attribute data-lg-motion/), plants: [{ file: `${L}dynamic/l5/client/motion.ts`, from: '(!loop || loop === "none") &&', to: "!loop &&" }, { file: `${L}dynamic/l5/client/motion.ts`, from: '!((loop || loopMs !== undefined || untilTouch) &&', to: "!((loopMs !== undefined || untilTouch) &&" }] },
];
const CSS = `${L}designs/default-funnel/styles.ts`, ENGINE = `${L}runtime/engine.ts`;
/** Older: the page's own script (runtime/) and what the server draws. */
const OLDER: Case[] = [
  { nr: "margin", what: "a changed margin", funnel: older, width: 1280, at: on(/button/, /^margin/), plants: [{ file: CSS, from: '"margin-top": "26px",\n      "margin-left": "auto",', to: '"margin-top": "34px",\n      "margin-left": "auto",' }, { file: CSS, from: '{ "margin-top": "26px" }', to: '{ "margin-top": "34px" }' }] },
  { nr: "border", what: "a lost border", funnel: older, at: on(/input/, /^border/), plants: [{ file: CSS, from: 'padding: input.padding,\n      border: input.border,', to: 'padding: input.padding,\n      border: "0",' }] },
  { nr: "word", what: "a word", funnel: older, at: on(/./, /its words/), plants: [{ file: `${L}components/presets.ts`, from: 'propStr(node, "yesLabel") ?? "Yes"', to: 'propStr(node, "yesLabel") ?? "Yep"' }] },
  { nr: "throws", what: "a script that throws", funnel: older, at: d => d.element === "what is sent" || d.element === "the visit", plants: [{ file: ENGINE, from: "private advance(): void {", to: 'private advance(): void {\n    if (this.si === 2) throw new TypeError("planted");' }] },
  { nr: "event", what: "an event not sent", funnel: older, at: d => d.element === "what is sent", plants: [{ file: ENGINE, from: 'this.enqueue("section_continue", section, {\n      continued_to_next_section: true,\n    });', to: "" }] },
  { nr: "answer", what: "an answer sent under another name", funnel: older, at: d => /lg\/auction/.test(d.element) && /answers\.zip/.test(d.what), plants: [{ file: ENGINE, from: "answers: this.store.auctionAnswers(hidden),", to: 'answers: Object.fromEntries(Object.entries(this.store.auctionAnswers(hidden)).map(([k, v]) => [k === "zip" ? "zip_code" : k, v])),' }] },
  { nr: "pop-up", what: "a pop-up that doesn't open", funnel: older, at: d => /notice/.test(d.where) && /details|panel/.test(d.element), plants: [{ file: `${L}components/presets.ts`, from: "`<details class=\"lg-disclosure-wrap\"${hydration(node)}>`", to: "`<details class=\"lg-disclosure-wrap\" onclick=\"event.preventDefault()\"${hydration(node)}>`" }] },
  { nr: "wide", what: "a page wider than the screen", funnel: older, at: d => d.element === "the page" && d.what === "width", plants: [{ file: CSS, from: 'padding: input.padding,\n      border: input.border,', to: 'padding: input.padding,\n      "min-width": "480px",\n      border: input.border,' }] },
];
const clean = new Map<string, Promise<Code>>(), made = new Map<unknown, Promise<Funnels>>(), traces = new Map<unknown, Promise<Trace>>();
const cleanCode = (at: string | null) => { const key = at ?? "here"; if (!clean.has(key)) clean.set(key, codeOf(at)); return clean.get(key)!; };
async function walk(code: Code, funnels: Funnels, width: number): Promise<Trace> {
  const side = startSide({ ...code, free() {} }, funnels);
  try { return await side.walk(entries(side.db)[0]!, width); } finally { await side.stop(); }
}
afterAll(async () => { await closeBrowser(); for (const c of clean.values()) (await c).free(); });

async function planted(c: Case, at: string | null) {
  if (!made.has(c.funnel)) made.set(c.funnel, c.funnel());
  const width = c.width ?? 390, funnels = await made.get(c.funnel)!, key = `${[...made.keys()].indexOf(c.funnel)} ${width}`;
  if (!traces.has(key)) traces.set(key, cleanCode(at).then(async code => {
    // First without a fault, the scripts built again all the same: no difference. So whatever is told below comes from the fault.
    const first = await walk(code, funnels, width), again = await codeOf(at, [{ file: ENGINE, from: "private advance(): void {", to: "private advance(): void {\n" }]);
    try { const none = compare(first, await walk(again, funnels, width)); if (none.length) throw new Error(`SETUP (not a red): different without a fault\n${causes(none)}`); } finally { again.free(); }
    return first;
  }));
  const was = await traces.get(key)!, code = await codeOf(at, c.plants);
  try {
    const differences = compare(was, await walk(code, funnels, width));
    console.log(`PLANTED ${c.nr}: ${differences.length} differences, at the right place ${differences.filter(c.at).length}\n${causes(differences, 4)}`);
    expect(differences.length, "it is seen").toBeGreaterThan(0);
    expect(differences.filter(c.at).length, "at the right place").toBeGreaterThan(0);
  } finally { code.free(); }
}
describe("planted in the newer engine", () => {
  it.each(NEWER)("$nr $what", c => planted(c, MOVES), 240_000);
});
describe("planted in the older engine", () => {
  it.each(OLDER)("$nr $what", c => planted(c, null), 240_000);
});
