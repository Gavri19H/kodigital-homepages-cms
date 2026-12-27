import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, least, like, LONG, most, print, twoDecimals, typeIn, WAIT } from "./helpers/dyn-t244-offer";
import { addProduct, box, fresh, holdPost, look as look258, openWorld, save, whole, type World } from "./helpers/dyn-t258-new-offer";
import {
  addList, any, coupon, freshList, freshRenamed, lineCounts, listStored, madeFaults, measure, planted, press, show, stopFaults, tell, type Press, type Want,
} from "./helpers/dyn-t264-more-offer";

// T264: Save offer never stops in silence, and a list's price is stored as typed: boxes in a closed More on New product offer.
const PRICE = "Price for Plan A", BILLING = "Billing period", TRIAL = "Trial days", LONG_NAME = "Yearly plan with everything";
const SIXTY = "Billing period: enter a whole number from 1 to 52.", MINUS = "Trial days: enter a whole number, 0 or more.";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await openWorld(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  /** One amount that has to stop; a trial that made an offer starts afresh. */
  async function stops(world: World, row: string, name: string, typed: string, said: string, again: () => Promise<unknown>, nth = 0, o?: Press): Promise<string> {
    const at = any(world.page, name, nth);
    await show(at);
    await typeIn(world.page, at, typed);
    const t = await press(world, at, typed, said, o);
    if (t.requests || !t.seen) await again();
    return tell(world, row, name, typed, stopFaults(t, said));
  }

  it("T264.1 row 1 a list's price with a comma: shown and stored as typed, two presses make one offer [S0:PRICE-COMMA-NEW-OFFER-LIST]", async () => {
    const world = await open(), { page } = world, at = any(page, PRICE), findings: string[] = [];
    await freshList(world);
    await show(at);
    for (const [typed, shown] of [["1.299,00", "1299.00"], ["29,99", "29.99"]] as const) {
      await typeIn(page, at, typed);
      await page.keyboard.press("Tab");
      let value = await at.inputValue();
      for (const end = Date.now() + 1500; value !== shown && Date.now() < end;) value = await at.inputValue();
      const { red } = await look258(at, "");
      findings.push(tell(world, "row 1 left", PRICE, typed, [...value === shown ? [] : [`the box shows ${JSON.stringify(value)} instead of ${JSON.stringify(shown)}`],
        ...red.length ? [`the page says ${JSON.stringify(red)}`] : []]));
    }
    // The POST is held in the browser, so the second press falls while the first one is out.
    const go = await holdPost(page);
    const t = await press(world, at, "29,99", "", { how: async () => {
      await save(page).scrollIntoViewIfNeeded();
      const spot = (await save(page).boundingBox())!, count = world.sent.length;
      await page.mouse.dblclick(spot.x + spot.width / 2, spot.y + spot.height / 2);
      for (const end = Date.now() + 3000; world.sent.length === count && Date.now() < end;) await page.waitForTimeout(40);
      await page.waitForTimeout(500);
      go();
    } });
    findings.push(tell(world, "row 1 saved twice", PRICE, "29,99", madeFaults(t, listStored)));
    judgeAll(findings);
  }, LONG);

  it("T264.1 row 2 a list's price that can't be read stops at its box, then 29,99 makes the offer [S0:PRICE-COMMA-NEW-OFFER-LIST]", async () => {
    const world = await open(), { page } = world, findings: string[] = [], again = () => freshList(world);
    await again();
    for (const [typed, said] of [["1,299", like], ["29.999", twoDecimals], ["-5", least], ["90071992547410", most]] as const)
      findings.push(await stops(world, "row 2", PRICE, typed, said(PRICE), again));
    const at = any(page, PRICE);
    await show(at);
    await typeIn(page, at, "29,99");
    findings.push(tell(world, "row 2 end", PRICE, "29,99", madeFaults(await press(world, at, "29,99", ""), listStored)));
    judgeAll(findings);
  }, LONG);

  it("T264.1 row 3 a second product's Billing period and Trial days stop at their boxes, Plan A's More stays closed [S0:NEW-OFFER-MORE-SILENT]", async () => {
    const world = await open(), { page } = world, findings: string[] = [], billing = any(page, BILLING, 1), trial = any(page, TRIAL, 1);
    const again = async () => { await fresh(world); await addProduct(page, 1, "Plan B", "9.99"); };
    await again();
    findings.push(await stops(world, "row 3 billing", BILLING, "60", SIXTY, again, 1));
    await show(billing);
    await typeIn(page, billing, "4");
    findings.push(await stops(world, "row 3 trial", TRIAL, "-1", MINUS, again, 1, { leave: true }));
    await show(trial);
    await typeIn(page, billing, "4");
    await typeIn(page, trial, "7");
    const t = await press(world, trial, "7", "");
    print(`T264 | row 3 stored | ${width} | ${JSON.stringify(t.stored?.products)}`);
    findings.push(tell(world, "row 3 end", TRIAL, "7", madeFaults(t, offer => [["Plan A's name", offer.products[0]?.name, "Plan A"], ["Plan B's name", offer.products[1]?.name, "Plan B"], ["Plan B's Regular price", offer.products[1]?.regular_cents, 999],
      ["Plan B's Billing period", offer.products[1]?.interval, { unit: "week", count: 4 }], ["Plan B's Trial days", offer.products[1]?.trial_days, 7]])));
    judgeAll(findings);
  }, LONG);

  it("T264.1 row 4 a list older than its product, the product renamed: the line names Gold, Enter in the box makes the offer [S0:PRICE-COMMA-NEW-OFFER-LIST]", async () => {
    const world = await open(), { page } = world, findings: string[] = [], name = "Price for Gold", again = () => freshRenamed(world);
    await again();
    findings.push(await stops(world, "row 4", name, "1,299", like(name), again));
    const at = any(page, name);
    await show(at);
    await typeIn(page, at, "29,99");
    const t = await press(world, at, "29,99", "", { how: () => page.keyboard.press("Enter"), leave: true });
    print(`T264 | row 4 stored | ${width} | ${JSON.stringify(t.stored?.price_lists)}`);
    findings.push(tell(world, "row 4 Enter", name, "29,99", madeFaults(t, listStored)));
    judgeAll(findings);
  }, LONG);

  // 29.999 and 60 are refused on the version before too (by the browser, in silence), so the form still stands and every rule can be measured there.
  for (const [screen, name, typed, said, nth, boxes] of [
    ["offer-new-list", PRICE, "29.999", twoDecimals(PRICE), 0, { [PRICE]: 1, "Regular price": 1, "First price": 1 }],
    ["offer-new-more", BILLING, "60", SIXTY, 1, { [BILLING]: 2, "Regular price": 2, "First price": 2 }]] as const)
    it(`Design ${screen} ${width}: the red lines, the refused box, only its More open, every planted fault seen (DESIGN.md) [${nth ? "S0:NEW-OFFER-MORE-SILENT" : "S0:PRICE-COMMA-NEW-OFFER-LIST"}]`, async () => {
      const world = await open(), { page } = world, at = any(page, name, nth), want: Want = { boxes };
      if (nth) await addProduct(page, 1, "Plan B", "9.99"); else await freshList(world);
      await show(at);
      await typeIn(page, at, typed);
      const t = await press(world, at, typed, said), findings = stopFaults(t, said);
      if (!t.seen) throw new Error(`${typed} did not stop, nothing to measure: ${findings.join("; ")}`);
      findings.push(...await whole(at, said, screen), ...(await measure(at, said, want)).map(f => `${f.rule}: ${f.says}`));
      print(`T264 | Design ${screen} | ${width} | lines: ${await lineCounts(page)}`);
      const all = [tell(world, "Design " + screen, name, typed, findings)];
      all.push(...await keepBreaks(() => planted(at, said, want, screen)));
      judgeAll(all);
    }, LONG);

  it(`Design FULLEST ${width}: two products and a list, each More open, the long name's price refused (DESIGN.md, rulings FULLEST) [S0:PRICE-COMMA-NEW-OFFER-LIST]`, async () => {
    const world = await open(), { page } = world, name = "Price for " + LONG_NAME, typed = "90071992547410", said = most(name), at = any(page, name);
    await addProduct(page, 1, LONG_NAME, "9.99");
    await addList(page);
    await coupon(page, "Plan A");
    // Only one box is wrong: Plan A has a right price.
    await typeIn(page, any(page, PRICE), "19.99");
    await coupon(page, LONG_NAME, "SALE2");
    await show(any(page, BILLING, 0));
    await show(any(page, BILLING, 1));
    await show(at);
    await typeIn(page, at, typed);
    const t = await press(world, at, typed, said, { leave: true }), findings = stopFaults(t, said).filter(one => !one.startsWith("another More opened"));
    if (t.seen) {
      findings.push(...await whole(at, said, "FULLEST"), ...(await measure(at, said, { boxes: { "Price for ": 2, "Regular price": 2 }, manyOpen: true })).map(f => `${f.rule}: ${f.says}`));
      print(`T264 | Design FULLEST | ${width} | lines: ${await lineCounts(page)}`);
    }
    judgeAll([tell(world, "Design FULLEST", name, typed, findings)]);
  }, LONG);
});
