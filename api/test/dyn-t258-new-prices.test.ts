import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, least, like, LONG, most, print, twoDecimals, typeIn, WAIT } from "./helpers/dyn-t244-offer";
import {
  addProduct, box, fresh, holdPost, look, madeFaults, measure, NAMES, openWorld, planted, press, RULES, save, stopFaults, tell, whole, type Name, type World,
} from "./helpers/dyn-t258-new-offer";
import { setFold } from "./helpers/dyn-t282";

// T258: a new product offer is stored with the prices that were typed, or Save offer stops at the box (S0:PRICE-COMMA-NEW).
const REFUSED: [typed: string, said: (box: string) => string][] = [
  ["1,299", like], ["12,50,00", like], ["$29.99", like], ["1.000", twoDecimals], ["29.999", twoDecimals], ["-5", least], ["90071992547410", most]];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await openWorld(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  /** One amount that has to stop; a trial that made an offer starts afresh. */
  async function stops(world: World, row: string, name: Name, typed: string, said: string, how?: () => Promise<unknown>, nth = 0): Promise<string> {
    const at = box(world.page, name, nth);
    await typeIn(world.page, at, typed);
    const t = await press(world, at, typed, said, how);
    if (t.requests || !t.seen) await fresh(world);
    return tell(world, row, nth ? "second product, " + name : name, typed, stopFaults(t, said));
  }
  /** One amount that has to make one new offer. */
  async function makes(world: World, row: string, name: Name, typed: string, cents: number, how?: () => Promise<unknown>): Promise<string> {
    const at = box(world.page, name);
    await typeIn(world.page, at, typed);
    return tell(world, row, name, typed, madeFaults(await press(world, at, typed, "", how), name, cents));
  }

  for (const name of NAMES) {
    it(`T258.1 row 1 ${name}: a comma is taken as the decimal point [S0:PRICE-COMMA-NEW]`, async () => {
      const world = await open(), { page } = world, at = box(page, name), findings: string[] = [];
      for (const [typed, shown] of [["1.299,00", "1299.00"], ["2,499.00", "2499.00"], ["29,99", "29.99"]] as const) {
        await typeIn(page, at, typed);
        await page.keyboard.press("Tab");
        let value = await at.inputValue();
        for (const end = Date.now() + 1500; value !== shown && Date.now() < end;) value = await at.inputValue();
        const { red } = await look(at, "");
        findings.push(tell(world, "row 1 left", name, typed, [...value === shown ? [] : [`the box shows ${JSON.stringify(value)} instead of ${JSON.stringify(shown)}`],
          ...red.length ? [`the page says ${JSON.stringify(red)}`] : []]));
      }
      findings.push(tell(world, "row 1 saved", name, "29,99", madeFaults(await press(world, at, "29,99", ""), name, 2999)));
      judgeAll(findings);
    }, LONG);

    it(`T258.1 row 2 ${name}: what can't be read stops at the box, then 29,99 makes the offer [S0:PRICE-COMMA-NEW]`, async () => {
      const world = await open(), findings: string[] = [];
      for (const [typed, said] of REFUSED) findings.push(await stops(world, "row 2", name, typed, said(name)));
      findings.push(await makes(world, "row 2 end", name, "29,99", 2999));
      judgeAll(findings);
    }, LONG);
  }

  it("T258.1 row 2 second product: the same lines, and a stop at another box leaves none of them [S0:PRICE-COMMA-NEW]", async () => {
    const world = await open(), { page } = world, findings: string[] = [], name = "Regular price";
    for (const [typed, said] of [["29.999", twoDecimals], ["1,299", like]] as const) {
      await addProduct(page, 1, "Extra B", "9.99");
      findings.push(await stops(world, "row 2 second", name, typed, said(name), undefined, 1));
      if (typed === "29.999") await fresh(world);
    }
    // Afresh when an offer was made; the other box is Cache seconds, at most 3600.
    if (await box(page, name, 1).count()) await typeIn(page, box(page, name, 1), "9.99");
    await setFold(page, "Value forecast", true); // T282: it stands in a closed fold
    await typeIn(page, box(page, "Cache seconds"), "99999");
    const count = world.sent.length;
    await save(page).click();
    const bubbles = () => page.evaluate("window.__t258.filter(([n]) => n === 'cache_seconds').length") as Promise<number>;
    // T282: the browser's bubble, or the box's own red line with nothing sent.
    const ownLine = async () => world.sent.length === count && (await look(box(page, "Cache seconds"), "")).red.some(words => !/price/i.test(words));
    for (const end = Date.now() + 3000; !await bubbles() && !await ownLine() && world.sent.length === count && Date.now() < end;) await page.waitForTimeout(40);
    await page.waitForTimeout(400);
    const red = (await look(box(page, name), "")).red.filter(words => /price:/i.test(words));
    findings.push(tell(world, "row 2 other box", "Cache seconds", "99999", [...await bubbles() || await ownLine() ? [] : ["SET-UP: Cache seconds did not stop the press"], ...red.length ? [`red words are left: ${JSON.stringify(red)}`] : []]));
    judgeAll(findings);
  }, LONG);

  it("T258.1 row 3 Regular price: Enter, and two presses at once [S0:PRICE-COMMA-NEW]", async () => {
    const world = await open(), { page } = world, name = "Regular price", findings: string[] = [], enter = () => page.keyboard.press("Enter");
    findings.push(await stops(world, "row 3 Enter", name, "1,299", like(name), enter));
    findings.push(await makes(world, "row 3 Enter", name, "29,99", 2999, enter));
    await fresh(world);
    // The POST is held in the browser, so the second press falls while the first one is out.
    const go = await holdPost(page);
    findings.push(await makes(world, "row 3 twice", name, "19,99", 1999, async () => {
      await save(page).scrollIntoViewIfNeeded();
      const at = (await save(page).boundingBox())!, count = world.sent.length;
      await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
      for (const end = Date.now() + 3000; world.sent.length === count && Date.now() < end;) await page.waitForTimeout(40);
      await page.waitForTimeout(500);
      go();
    }));
    judgeAll(findings);
  }, LONG);

  // 29.999 is refused on the version before too (by the browser), so the form still stands and every rule can be measured there.
  for (const rule of RULES) it(`Design ${rule} offer-new ${width} (DESIGN.md, ${rule})`, async () => {
    const world = await open(), { page } = world, at = box(page, "Regular price"), said = twoDecimals("Regular price"), findings: string[] = [];
    await typeIn(page, at, "29.999");
    const t = await press(world, at, "29.999", said);
    if (!t.seen) throw new Error("29.999 did not stop, nothing to measure: " + JSON.stringify(t));
    if (rule === "Look") findings.push(...await whole(at, said, "offer-new"));
    findings.push(...(await measure(at, said)).filter(f => f.rule === rule).map(f => f.says));
    print(`T258 | Design ${rule} | ${width} | ${findings.length ? "WRONG: " + findings.join("; ") : "ok"}`);
    findings.push(await keepBreaks(() => planted(at, said, rule)));
    judgeAll(findings);
  }, LONG);

  for (const [screen, products, typed, sentence] of [["offer-new-first", 1, "29.999", twoDecimals], ["offer-new-fullest", 2, "90071992547410", most]] as const)
    it(`Design ${products === 2 ? "FULLEST" : "Look"} ${screen} ${width}: a refused First price (DESIGN.md)`, async () => {
      const world = await open(), { page } = world, at = box(page, "First price", products - 1), said = sentence("First price");
      if (products === 2) await addProduct(page, 1, "Extra B", "9.99");
      await typeIn(page, at, typed);
      const t = await press(world, at, typed, said), findings = stopFaults(t, said);
      if (t.seen) findings.push(...await whole(at, said, screen), ...(await measure(at, said, products)).map(f => `${f.rule}: ${f.says}`));
      tell(world, "Design " + screen, "First price", typed, findings);
      judgeAll(findings);
    }, LONG);
});
