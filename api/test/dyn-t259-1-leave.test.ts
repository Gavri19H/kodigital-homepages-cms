import { describe, expect, it } from "vitest";
import { noteBreak, WAIT } from "./helpers/dyn-t242-offer";
import { ALWAYS, QUESTION, SWALLOW, type Left, type Way, type Width } from "./helpers/dyn-t254";
import { putShareBack, Spot, TYPED, type Place } from "./helpers/dyn-t259";

// T259: a new product offer, an auction's product split and the keys of an offer ask once, with the browser's own question, before something typed goes.
// 32 leaving trials: row 1 has 16, row 2 has 10, row 3 has 3, planted 3.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const LONG = WAIT * 2, say = (value: unknown) => JSON.stringify(value);
type Plant = (spot: Spot) => Promise<unknown>;
const none: Plant = async () => {};

class LeaveSpot extends Spot {
  // T342.2 puts the key's last four digits in the summary. The enclosing
  // status also includes the folded update date, with no text separator.
  override keyLine() { return super.keyLine().locator("summary"); }
}

/** One fresh shop; what is wrong comes back in words, so that a planted fault is heard by the same reading. */
async function trial(title: string, place: Place, width: Width, run: (s: Spot, wrong: string[], log: string[]) => Promise<void>): Promise<string[]> {
  const spot = new LeaveSpot(place, width), wrong: string[] = [], log: string[] = [];
  try {
    await spot.open();
    log.push("stored first " + await spot.kept());
    await run(spot, wrong, log);
    log.push("stored " + await spot.kept(), "writes " + say(spot.sent));
  } catch (error) {
    log.push("STOPPED " + String(error).slice(0, 300));
    throw error;
  } finally {
    const unknown = await spot.close();
    if (unknown.length) wrong.push("unexpected requests " + unknown.join(", "));
    console.log([`T259 ${title} ${place} at ${width}`, ...log, wrong.length ? "WRONG " + wrong.join(" ; ") : "right"].join(" | "));
  }
  return wrong;
}
const told = (left: Left, spot: Spot, log: string[]) => log.push("dialogs " + say(left.asked), left.gone ? "gone to " + new URL(spot.page.url()).pathname : "stayed");
function askedOnce(left: Left, at: string, wrong: string[]) {
  if (say(left.asked) !== say([QUESTION])) wrong.push(`${at}: QUESTION expected once, came ${say(left.asked)}`);
}
/** STAY: one question, the page still there with every typed value. */
async function stays(spot: Spot, way: Way, wrong: string[], log: string[]) {
  const before = await spot.holds();
  log.push("before " + say(before));
  for (const [key, value] of Object.entries(TYPED[spot.place])) if (before[key] !== value) wrong.push(`before leaving ${key} is ${say(before[key])}`);
  const left = await spot.leave(way, "stay");
  told(left, spot, log);
  askedOnce(left, way, wrong);
  if (left.gone) { wrong.push(`${way}: the page has gone in spite of STAY`); return false; }
  const after = await spot.holds();
  log.push("after " + say(after));
  for (const key of Object.keys(before)) if (before[key] !== after[key]) wrong.push(`${key} was ${say(before[key])}, after STAY it is ${say(after[key])}`);
  return true;
}
async function goesFreely(spot: Spot, wrong: string[], log: string[]) {
  log.push("before " + say(spot.place === "NEW" && spot.onOffer() && !spot.page.url().endsWith("/new") ? "the saved offer" : await spot.holds()));
  const at = spot.page.url(), left = await spot.leave("reload", "stay");
  told(left, spot, log);
  if (left.asked.length) wrong.push(`reload: no QUESTION expected, came ${say(left.asked)}`);
  if (!left.gone) wrong.push("reload: the page did not leave at the first try");
  else if (spot.page.url().split("#")[0] !== at.split("#")[0]) wrong.push("reload led to " + spot.page.url());
}

const PICTURE: Partial<Record<Place, string>> = { NEW: "offer-new", SPLIT: "offer-split", KEY: "offer-keys" };
const row1 = (place: Place, way: Way, width: Width, plant = none) => trial(`row 1 ${way}`, place, width, async (s, wrong, log) => {
  await s.type();
  if (place === "KEY" && way === "reload") {
    const bar = await s.bar();
    log.push("bar " + say(bar));
    if (bar.dot || bar.saveOn) wrong.push(`a typed key lights the bar: ${say(bar)}`);
  }
  // The pictures at 1280 come from this trial, so that they cost no leaving of their own: before it, and again after STAY.
  const screen = way === "reload" && width === 1280 && plant === none ? PICTURE[place] : undefined;
  if (screen) await s.shoot(screen);
  const kept = await s.kept();
  await plant(s);
  if (!await stays(s, way, wrong, log)) return;
  if (await s.kept() !== kept) wrong.push(`stored was ${kept}, is ${await s.kept()}`);
  if (screen) { await s.shoot(screen); log.push("picture after STAY"); }
});
const row2 = (place: Place, how: "untouched" | "typed back" | "saved", plant = none) => trial(`row 2 ${how}`, place, 1280, async (s, wrong, log) => {
  if (how !== "untouched") await s.type();
  if (how === "typed back") await s.typeBack();
  if (how === "saved") {
    if (place === "NEW") await s.product();
    await s.save();
    log.push("saved, dialogs on the way " + say(s.asked));
    if (s.asked.length) wrong.push(`the way after the Save: no QUESTION expected, came ${say(s.asked)}`);
    if (place === "NEW") await s.touch(); // the saved offer's page: untouched but clicked
  }
  await plant(s);
  await goesFreely(s, wrong, log);
});

const clean = (wrong: string[], what: string) => expect(wrong, what + ": " + wrong.join(" ; ")).toEqual([]);

describe("T259 leaving asks first", () => {
  for (const place of ["NEW", "SPLIT", "RULE", "KEY"] as const) {
    for (const way of ["reload", "back", "arrow"] as const)
      it(`row 1 ${place} ${way === "arrow" ? "link" : way} at 1280`, async () => clean(await row1(place, way, 1280), `row 1 ${place} ${way}`), LONG);
    it(`row 1 ${place} reload at 390`, async () => clean(await row1(place, "reload", 390), `row 1 ${place} reload`), LONG);
  }
  for (const how of ["untouched", "typed back"] as const) for (const place of ["NEW", "SPLIT", "KEY"] as const)
    it(`row 2 ${place} ${how}`, async () => clean(await row2(place, how), `row 2 ${place} ${how}`), LONG);
  for (const place of ["NEW", "SPLIT", "RULE", "KEY"] as const)
    it(`row 2 ${place} saved`, async () => clean(await row2(place, "saved"), `row 2 ${place} saved`), LONG);

  for (const place of ["NEW", "SPLIT"] as const) it(`row 3 ${place} LOST`, async () => clean(await trial("row 3 LOST", place, 1280, async (s, wrong, log) => {
    await s.type();
    if (place === "NEW") await s.product();
    const reply = await s.lose();
    await s.button(place === "NEW" ? "Save offer" : "Save shares").click();
    await expect.poll(() => reply.status, { timeout: 12_000, message: "SET-UP: the Save reached the server" }).toBeGreaterThan(0);
    if (reply.status >= 300) throw new Error("SET-UP: the Save was answered " + reply.status);
    await expect.poll(() => s.box().isEnabled(), { timeout: 12_000, message: "SET-UP: the form is open again" }).toBe(true);
    const kept = await s.kept();
    if (!/: 1$|shares 60$/.test(kept)) throw new Error("SET-UP: not stored, " + kept);
    log.push("LOST, " + kept, "the page says " + say((await s.page.locator("[role=status]:visible,[role=alert]:visible").allInnerTexts()).filter(Boolean)));
    await stays(s, "reload", wrong, log);
  }), `row 3 ${place} LOST`), LONG);
  it("row 3 SPLIT GO", async () => clean(await trial("row 3 GO", "SPLIT", 1280, async (s, wrong, log) => {
    await s.type();
    log.push("before " + say(await s.holds()));
    const left = await s.leave("arrow", "go");
    told(left, s, log);
    askedOnce(left, "link", wrong);
    if (!left.gone || !s.onAuctions()) wrong.push("GO: the auctions did not open, the page is " + s.page.url());
    if (await s.kept() !== "shares 100" || s.sent.length) wrong.push(`GO: ${await s.kept()} stored after ${say(s.sent)}`);
  }), "row 3 SPLIT GO"), LONG);
});

describe("T259 broken on purpose", () => {
  // The right page is proven above, in the same run: a planted trial leaves only once.
  const noticed = async (row: string, what: string, broken: Promise<string[]>, words: RegExp) => {
    const wrong = await broken, heard = wrong.find(one => words.test(one));
    expect(heard, `${row} notices "${what}": ${say(wrong)}`).toBeTruthy();
    noteBreak(row, what, heard!);
  };
  it("broken row 1: the question swallowed", () => noticed("row 1", "the page's question swallowed",
    row1("SPLIT", "reload", 1280, s => s.page.evaluate(SWALLOW)), /QUESTION expected once, came \[\]/), LONG);
  it("broken row 1: the typed value put back", () => noticed("row 1", "the typed value put back after STAY",
    row1("SPLIT", "reload", 1280, putShareBack), /share was "60", after STAY it is "100"/), LONG);
  it("broken row 2: a page that always asks", () => noticed("row 2", "a listener that always asks",
    row2("NEW", "untouched", s => s.page.evaluate(ALWAYS)), /no QUESTION expected, came \["beforeunload"\]/), LONG);
});
