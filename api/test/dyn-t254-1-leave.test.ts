import { describe, expect, it } from "vitest";
import { choice, noteBreak, visible, WAIT } from "./helpers/dyn-t242-offer";
import { ALWAYS, NEW, OLD, QUESTION, SWALLOW, Trial, putBack, type Left, type Stand, type State, type Way, type Width } from "./helpers/dyn-t254";

// T254: leaving a saved product offer with a change its Save hasn't surely stored asks first, once, with the browser's own question.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Plant = (trial: Trial) => Promise<unknown>;
const none: Plant = async () => {};
const swallow: Plant = t => t.page.evaluate(SWALLOW), always: Plant = t => t.page.evaluate(ALWAYS);
const say = (value: unknown) => JSON.stringify(value);

/** One fresh shop; what is wrong comes back in words, so that a planted fault can be heard by the same reading. */
async function trial(title: string, width: Width, run: (t: Trial, wrong: string[], log: string[]) => Promise<void>): Promise<string[]> {
  const t = new Trial(width), wrong: string[] = [], log: string[] = [];
  try {
    await t.open();
    await run(t, wrong, log);
    log.push("stored " + say(await t.stored()));
  } finally {
    const unknown = await t.close();
    if (unknown.length) wrong.push("unexpected requests " + unknown.join(", "));
    console.log([`T254 ${title} at ${width}`, ...log, wrong.length ? "WRONG " + wrong.join(" ; ") : "right"].join(" | "));
  }
  return wrong;
}
/** Exactly one question, and the page still there. */
function askedOnce(left: Left, at: string, wrong: string[]) {
  if (say(left.asked) !== say([QUESTION])) wrong.push(`${at}: QUESTION expected once, came ${say(left.asked)}`);
  if (left.gone) wrong.push(`${at}: the page has gone in spite of STAY`);
}
function same(before: Stand, after: Stand, at: string, wrong: string[]) {
  for (const key of ["name", "price", "dot", "line"] as const)
    if (before[key] !== after[key]) wrong.push(`${at}: ${key} was ${say(before[key])}, after STAY it is ${say(after[key])}`);
}
const leftFreely = (left: Left, at: string, wrong: string[]) => {
  if (left.asked.length) wrong.push(`${at}: no QUESTION expected, came ${say(left.asked)}`);
  if (!left.gone) wrong.push(`${at}: the page did not leave at the first try`);
};

const TYPED: Partial<Record<State, [string, string]>> = {
  a: ["Spring", OLD], b: ["Shop", NEW], c: ["Shop", ""], d: ["Shop", NEW], e: ["Shop", OLD], f: ["Shop", OLD], g: ["Shop", "17.99"],
};
const row1 = (state: State, way: Way, width: Width, plant = none) => trial(`row 1 state ${state} way ${way}`, width, async (t, wrong, log) => {
  const before = await t.into(state);
  log.push("before " + say(before));
  if (say([before.name, before.price]) !== say(TYPED[state])) wrong.push(`before leaving the boxes hold ${say(before)}`);
  if (state === "g" && !/Unsaved changes\./.test(before.line)) wrong.push(`before leaving the line at Save says ${say(before.line)}`);
  const kept = await t.stored();
  await plant(t);
  const left = await t.leave(way, "stay");
  log.push("dialogs " + say(left.asked), left.gone ? "gone to " + new URL(t.page.url()).pathname : "stayed");
  askedOnce(left, way, wrong);
  if (left.gone) return;
  const after = await t.stand();
  log.push("after " + say(after));
  same(before, after, way, wrong);
  if (say(await t.stored()) !== say(kept)) wrong.push(`${way}: stored was ${say(kept)}, is ${say(await t.stored())}`);
});
const row2 = (state: State, way: Way, width: Width, plant = none) => trial(`row 2 ${state} way ${way}`, width, async (t, wrong, log) => {
  log.push("before " + say(await t.into(state)));
  await plant(t);
  const left = await t.leave(way, "stay");
  log.push("dialogs " + say(left.asked), left.gone ? "gone to " + new URL(t.page.url()).pathname : "stayed");
  leftFreely(left, way, wrong);
  if (left.gone && !(way === "reload" ? t.onOffer() : t.onList())) wrong.push(`${way} led to ${t.page.url()}`);
});
/** STAY at a reload, STAY at the ‹, then the Save goes through and nothing is left to ask about. */
const row3 = (state: State, width: Width, plant = none) => trial(`row 3 state ${state} twice, then Save`, width, async (t, wrong, log) => {
  const before = await t.into(state);
  log.push("before " + say(before));
  await plant(t);
  for (const way of ["reload", "arrow"] as const) {
    const left = await t.leave(way, "stay");
    log.push(`${way} dialogs ${say(left.asked)}`, left.gone ? "gone" : "stayed");
    askedOnce(left, way, wrong);
    if (left.gone) return;
    const after = await t.stand();
    log.push(`after ${way} ${say(after)}`);
    same(before, after, way, wrong);
  }
  const writes = t.writes.length;
  await t.press();
  await t.says(/(^|\s)Saved\./, "row 3 Save after STAY").then(() => log.push("Saved."), error => wrong.push(String(error)));
  if (say(t.writes.slice(writes).map(w => w.status)) !== "[200]") wrong.push(`Save after STAY was answered ${say(t.writes.slice(writes))}`);
  if ((await t.stored()).price !== 1999) wrong.push(`after Save ${say(await t.stored())} is stored`);
  const last = await t.leave("reload", "stay");
  log.push("last reload dialogs " + say(last.asked));
  leftFreely(last, "last reload", wrong);
  if (!last.gone) return;
  await t.ready();
  const shown = await t.stand();
  if (shown.price !== NEW) wrong.push(`the last reload shows ${say(shown)}`);
});

const clean = (wrong: string[], what: string) => expect(wrong, what + ": " + wrong.join(" ; ")).toEqual([]);
/** The row is right without the fault, and says the expected words with it. */
async function noticed(row: string, what: string, right: () => Promise<string[]>, broken: () => Promise<string[]>, words: RegExp) {
  clean(await right(), `${row} before "${what}" is planted`);
  const said = (await broken()).find(one => words.test(one));
  expect(said, `${row} notices "${what}"`).toBeTruthy();
  noteBreak(row, what, said!);
}

for (const width of [390, 1280] as const) describe(`T254 ${width}px`, () => {
  for (const state of ["a", "b", "c", "d", "e", "f", "g"] as const)
    it(`row 1 state ${state} at ${width}`, async () => clean(await row1(state, "reload", width), `row 1 state ${state}`), WAIT * 2);
  for (const way of ["back", "arrow"] as const) for (const state of ["b", "d"] as const)
    it(`row 1 way ${way} ${state} at ${width}`, async () => clean(await row1(state, way, width), `row 1 way ${way} ${state}`), WAIT * 2);

  for (const state of ["untouched", "typed back", "saved"] as const) for (const way of ["reload", "back", "arrow"] as const)
    it(`row 2 ${state} way ${way} at ${width}`, async () => clean(await row2(state, way, width), `row 2 ${state} ${way}`), WAIT * 2);
  it(`row 2 Mode saved, the page loads itself anew at ${width}`, async () => clean(await trial("row 2 Mode", width, async (t, wrong, log) => {
    const { page } = t, was = (await t.stored()).mode, [label, value] = was === "live" ? ["Test", "test"] : ["Live", "live"];
    const list = visible(page.getByRole("combobox", { name: "Mode", exact: true }));
    if (await list.count()) await list.selectOption({ label });
    else await page.getByRole("group", { name: "Mode", exact: true }).getByText(label, { exact: true }).click();
    await choice(page, "Mode", label, "chosen");
    await page.evaluate("window.__t254mode = true");
    await t.press();
    await expect.poll(async () => page.evaluate("window.__t254mode === true").catch(() => true),
      { timeout: 20_000, message: "the page loads itself anew after Save" }).toBe(false);
    await t.ready();
    log.push("Mode was " + was, "dialogs " + say(t.asked));
    if (t.asked.length) wrong.push(`no QUESTION expected, came ${say(t.asked)}`);
    await choice(page, "Mode", label, "the new page");
    if ((await t.stored()).mode !== value) wrong.push(`stored is ${say(await t.stored())}`);
  }), "row 2 Mode"), WAIT * 2);

  for (const state of ["b", "d"] as const)
    it(`row 3 state ${state} at ${width}`, async () => clean(await row3(state, width), `row 3 state ${state}`), WAIT * 2);
  it(`row 3 GO at ${width}`, async () => clean(await trial("row 3 GO", width, async (t, wrong, log) => {
    await t.price().fill(NEW); // and away at once: the page compares a moment later
    const left = await t.leave("arrow", "go");
    log.push("dialogs " + say(left.asked), left.gone ? "gone to " + new URL(t.page.url()).pathname : "stayed");
    if (say(left.asked) !== say([QUESTION])) wrong.push(`arrow: QUESTION expected once, came ${say(left.asked)}`);
    if (!left.gone || !t.onList()) wrong.push("GO: the list did not open, the page is " + t.page.url());
    else if (!/\bShop\b/.test(await t.lists())) wrong.push("GO: the list shows " + await t.lists());
    if ((await t.stored()).price !== 2499 || t.writes.length) wrong.push(`GO: stored is ${say(await t.stored())} after ${t.writes.length} Saves`);
  }), "row 3 GO"), WAIT * 2);
});

describe("T254 broken on purpose", () => {
  const ASKED = /QUESTION expected once, came \[\]/, PRICE = /price was "19\.99", after STAY it is "24\.99"/;
  it("row 1 broken: the question swallowed", () => noticed("row 1", "the page's question swallowed", () => row1("b", "reload", 1280), () => row1("b", "reload", 1280, swallow), ASKED), WAIT * 2);
  it("row 1 broken: the typed value put back", () => noticed("row 1", "the typed value put back after STAY", () => row1("b", "reload", 390), () => row1("b", "reload", 390, putBack), PRICE), WAIT * 2);
  it("row 2 broken: a listener that always asks", () => noticed("row 2", "a listener that always asks", () => row2("untouched", "reload", 1280), () => row2("untouched", "reload", 1280, always), /no QUESTION expected, came/), WAIT * 2);
  it("row 3 broken: the question swallowed", () => noticed("row 3", "the page's question swallowed", () => row3("b", 1280), () => row3("b", 1280, swallow), ASKED), WAIT * 2);
  it("row 3 broken: the typed value put back", () => noticed("row 3", "the typed value put back after STAY", () => row3("b", 390), () => row3("b", 390, putBack), PRICE), WAIT * 2);
});
