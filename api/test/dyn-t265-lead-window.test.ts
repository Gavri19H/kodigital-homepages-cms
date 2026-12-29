import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, like, LONG, most, print, twoDecimals, typeIn, WAIT } from "./helpers/dyn-t244-offer";
import {
  BOX, box, cancel, choose, create, fresh, holdPost, look, madeFaults, measure, openWorld, plantedRules, plantedStops, press, stand, stopFaults, tell, whole, win, type Trial, type World,
} from "./helpers/dyn-t265-lead";

// T265: a new lead offer is stored with the price that was typed, or Create Offer stops at the box (S0:PRICE-COMMA-LEAD-WINDOW).
const LIKE = like(BOX), TWO = twoDecimals(BOX), MOST = most(BOX), ABOVE = `${BOX}: enter a price above 0.`;
const REFUSED = [["1,299", LIKE], ["12,50,00", LIKE], ["$29.99", LIKE], ["1.000", TWO], ["29.999", TWO], ["0", ABOVE], ["0,00", ABOVE], ["-5", ABOVE], ["90071992547410", MOST]] as const;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await openWorld(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  /** One amount that has to stop. */
  async function stops(world: World, row: string, typed: string, said: string, how?: () => Promise<unknown>): Promise<[string, Trial]> {
    await typeIn(world.page, box(world.page), typed);
    const t = await press(world, box(world.page), typed, said, how);
    return [tell(world, row, t, said, stopFaults(t, said)), t];
  }
  /** One amount that has to make one new offer. */
  async function makes(world: World, row: string, typed: string, stored: number, how?: () => Promise<unknown>): Promise<string> {
    await typeIn(world.page, box(world.page), typed);
    const t = await press(world, box(world.page), typed, "", how);
    return tell(world, row, t, "", madeFaults(t, stored));
  }
  const made = (t: Trial) => t.made.length > 0 || !t.seen;

  it(`T265.1 row 1 at ${width}: a comma is taken as the decimal point [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), { page } = world, at = box(page), findings: string[] = [];
    for (const [typed, shown] of [["1.299,00", "1299.00"], ["2,499.00", "2499.00"], ["29,99", "29.99"]] as const) {
      await typeIn(page, at, typed);
      await page.keyboard.press("Tab");
      let value = await at.inputValue();
      for (const end = Date.now() + 1500; value !== shown && Date.now() < end; await page.waitForTimeout(40)) value = await at.inputValue();
      const { red } = await look(at, ""), bad = [...value === shown ? [] : [`the box shows ${JSON.stringify(value)} instead of ${JSON.stringify(shown)}`], ...red.length ? [`the window says ${JSON.stringify(red)}`] : []];
      print(`T265 | row 1 left | ${width} | ${JSON.stringify(typed)} | value ${JSON.stringify(value)} | ${bad.length ? "WRONG: " + bad.join("; ") : "ok"}`);
      if (bad.length) findings.push(`row 1 left, typed ${JSON.stringify(typed)}: ${bad.join("; ")}`);
    }
    const t = await press(world, at, "29,99", "");
    findings.push(tell(world, "row 1 made", t, "", madeFaults(t, 29.99)));
    judgeAll(findings);
  }, LONG);

  it(`T265.1 row 2 at ${width}: what can't be read stops at the box, then 29,99 makes the offer [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), findings: string[] = [];
    for (const [typed, said] of REFUSED) {
      const [finding, t] = await stops(world, "row 2", typed, said);
      findings.push(finding);
      if (made(t)) await fresh(world);
    }
    findings.push(await makes(world, "row 2 end", "29,99", 29.99));
    judgeAll(findings);
  }, LONG);

  it(`T265.1 row 3 Enter at ${width}: Enter in the box is Create Offer [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), enter = () => world.page.keyboard.press("Enter"), [finding, t] = await stops(world, "row 3 Enter", "1,299", LIKE, enter);
    if (made(t)) await fresh(world);
    judgeAll([finding, await makes(world, "row 3 Enter", "29,99", 29.99, enter)]);
  }, LONG);

  it(`T265.1 row 3 twice at ${width}: two presses at once make one offer [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), { page } = world, go = await holdPost(page);
    // The POST is held in the browser, so the second press falls while the first one is out.
    judgeAll([await makes(world, "row 3 twice", "19,99", 19.99, async () => {
      await create(page).scrollIntoViewIfNeeded();
      const at = (await create(page).boundingBox())!, count = world.sent.length;
      await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
      for (const end = Date.now() + 3000; world.sent.length === count && Date.now() < end;) await page.waitForTimeout(40);
      await page.waitForTimeout(500);
      go();
    })]);
  }, LONG);

  it(`T265.1 row 4 mode at ${width}: a refused price is no part of an offer that asks the partner [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), { page } = world;
    await choose(page, "sends");
    const [finding, first] = await stops(world, "row 4 mode", "-5", ABOVE);
    if (made(first)) { await fresh(world); await choose(page, "sends"); await typeIn(page, box(page), "-5"); }
    await choose(page, "asks");
    const t = await press(world, box(page), "-5", "");
    judgeAll([finding, tell(world, "row 4 asks", t, "", madeFaults(t, null))]);
  }, LONG);

  it(`T265.1 row 4 Cancel at ${width}: a refused price can be thrown away [S0:PRICE-COMMA-LEAD-WINDOW]`, async () => {
    const world = await open(), [finding, t] = await stops(world, "row 4 Cancel", "-5", ABOVE);
    if (made(t)) { await fresh(world); await typeIn(world.page, box(world.page), "-5"); }
    judgeAll([finding, ...await cancel(world)]);
  }, LONG);

  // S0's FULLEST. A version that doesn't stop is red by its rows; its measures are still proven, on right lines of the test's own.
  it(`Design lead-offer-new at ${width}: a refused Fixed price (bid) (DESIGN.md)`, async () => {
    const world = await open(), { page } = world, typed = "90071992547410", findings: string[] = [];
    await fresh(world, true);
    const [finding, t] = await stops(world, "Design", typed, MOST);
    findings.push(finding);
    if (t.seen) {
      findings.push(...await whole(box(page), MOST, "lead-offer-new"));
      const measured = await measure(box(page), MOST);
      // T356 shortened the new offer's mode legend. Check the actual radio
      // group here, since the shared measure still looks for the longer name.
      const price = await win(page).locator('fieldset:has(input[name="auction_mode"]) > legend').evaluateAll(legends =>
        legends.filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1)
          .map(e => e.textContent?.trim()));
      if (price.length !== 1 || price[0] !== "Price *") findings.push(`Minimal: expected one open Price * legend, saw ${JSON.stringify(price)}`);
      for (const f of measured) {
        if (f.rule === "Minimal" && f.says === "the common setting How it gets a price does not stand open") continue;
        findings.push(`${f.rule}: ${f.says}`);
      }
    }
    const put = await stand(world, t, MOST, true);
    findings.push(...await keepBreaks(() => plantedRules(box(page), MOST, put)));
    print(`T265 | Design | ${width} | ${findings.filter(Boolean).length ? "WRONG: " + findings.filter(Boolean).join("; ") : "ok"}`);
    judgeAll(findings);
  }, LONG);

  it(`T265.1 planted faults at ${width}: the judge of the rows sees each of them`, async () => {
    const world = await open(), [, t] = await stops(world, "planted, before", "29.999", TWO);
    judgeAll(await plantedStops(world, t, TWO));
  }, LONG);
});
