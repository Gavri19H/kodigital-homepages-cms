import { afterEach, describe, it } from "vitest";
import { check, keepBreaks, like, LONG, print, WAIT } from "./helpers/dyn-t244-offer";
import { addProduct, box, fresh, openWorld, shot, whole, type World } from "./helpers/dyn-t258-new-offer";
import { addList, any, freshList, lineCounts, listStored, madeFaults, measure, planted, show, type Want } from "./helpers/dyn-t264-more-offer";
import { addExtra, answeredFaults, appAccount, fill, held, judgeAll, plantedTwo, press, redLines, tell, twoAnswered } from "./helpers/dyn-t273-refused-offer";

// T273: a new offer the server refuses leads to its box, with a true sentence.
const PRICE = "Price for Plan A", COUPON = "Coupon or price ID for Plan A", REGULAR = "Regular price", APP = "App plan ID", LONG_NAME = "Yearly plan with everything";
const MISSING = COUPON + ": fill this in.", NO_APP = "With App account buyers, every plan needs its App plan ID.";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | undefined;
  const open = async () => w = await openWorld(width);
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);

  it("T273.1 row 1 a list's empty price: refused at its box, then 29,99 makes the offer [S0:NEW-OFFER-SERVER-REFUSAL-FOLD]", async () => {
    const world = await open(), { page } = world, at = any(page, PRICE), findings: string[] = [];
    await freshList(world);
    findings.push(tell(world, "row 1 empty", PRICE, answeredFaults(await press(world, at, "", like(PRICE)), like(PRICE))));
    await fill(page, PRICE, "29,99");
    findings.push(tell(world, "row 1 end", PRICE, madeFaults(await press(world, at, "29,99", ""), listStored)));
    judgeAll(findings);
  }, LONG);

  it("T273.1 row 2 two lists without a coupon: both boxes, then Extra's alone, then one offer [S0:NEW-OFFER-SERVER-REFUSAL-FOLD]", async () => {
    const world = await open(), { page } = world, sale = any(page, COUPON), extra = any(page, COUPON, 1), findings: string[] = [];
    await addList(page);
    await addExtra(page);
    for (const nth of [0, 1]) await fill(page, PRICE, "19.99", nth);
    findings.push(tell(world, "row 2 both", COUPON, await twoAnswered(world, COUPON, MISSING, "FULLEST-coupons")));
    await fill(page, COUPON, "SALE1");
    const t = await press(world, extra, "", MISSING), bad = answeredFaults(t, MISSING);
    if (t.seen) {
      await show(sale);
      const lines = await sale.evaluate((e: any, said) => [...e.closest("details").querySelectorAll("*")].filter((x: any) => x.checkVisibility() && !x.children.length && x.textContent.trim() === said).length, MISSING);
      if (lines) bad.push("the line still stands under Sale's box");
    }
    findings.push(tell(world, "row 2 Extra", COUPON, bad));
    await fill(page, COUPON, "SALE2", 1);
    findings.push(tell(world, "row 2 end", COUPON, madeFaults(await press(world, extra, "SALE2", ""), offer => [
      ["the list Sale", held(offer, "Sale"), { cents: 1999, coupon: "SALE1" }], ["the list Extra", held(offer, "Extra"), { cents: 1999, coupon: "SALE2" }]])));
    judgeAll(findings);
  }, LONG);

  it("T273.1 row 3 App account buyers without an App plan ID: refused at its box, then plan-a makes the offer [S0:NEW-OFFER-SERVER-REFUSAL-FOLD]", async () => {
    const world = await open(), { page } = world, at = any(page, APP), findings: string[] = [];
    await appAccount(page);
    findings.push(tell(world, "row 3 empty", APP, answeredFaults(await press(world, at, "", NO_APP), NO_APP)));
    await fill(page, APP, "plan-a");
    const t = await press(world, at, "plan-a", "");
    print(`T273 | row 3 stored | ${width} | ${JSON.stringify(t.stored?.products)}`);
    findings.push(tell(world, "row 3 end", APP, madeFaults(t, offer => [["the products", offer.products.map(p => p.name), ["Plan A"]],
      ["Plan A's App plan ID", JSON.stringify(offer.products[0]).includes('"plan-a"'), true]])));
    judgeAll(findings);
  }, LONG);

  it("T273.1 row 4 a second product without its Regular price: refused at its box, removed, one offer with Plan A alone [S0:NEW-OFFER-REFUSED-REMOVED]", async () => {
    const world = await open(), { page } = world, at = box(page, REGULAR, 1), findings: string[] = [];
    await addProduct(page, 1, "Plan B", "");
    findings.push(tell(world, "row 4 empty", REGULAR, answeredFaults(await press(world, at, "", like(REGULAR)), like(REGULAR))));
    const inMore = any(page, "Billing period", 1);
    await show(inMore);
    await inMore.locator("xpath=ancestor::details[1]").locator("button:visible").filter({ hasText: /^\s*Remove product\s*$/ }).click();
    await at.waitFor({ state: "detached" });
    const t = await press(world, box(page, REGULAR), "24.99", ""), bad = madeFaults(t, offer => [
      ["the products", offer.products.map(p => [p.name, p.regular_cents]), [["Plan A", 2499]]]]);
    if (t.opened) {
      await box(page, "Product name").waitFor();
      const red = await redLines(page);
      if (red.length) bad.push(`red lines on the new offer's page: ${JSON.stringify(red)}`);
      await shot(page, "row4-new-offer");
    }
    findings.push(tell(world, "row 4 end", REGULAR, bad));
    judgeAll(findings);
  }, LONG);

  for (const [screen, name, said, boxes] of [
    ["offer-new-list", PRICE, like(PRICE), { [PRICE]: 1, "List name": 1, "List kind": 1, [REGULAR]: 1, "First price": 1 }],
    ["offer-new-more", APP, NO_APP, { [APP]: 2, "Product name": 2, [REGULAR]: 2, "First price": 2 }]] as const)
    it(`Design ${screen} ${width}: the red lines, the refused box, only its More open, every planted fault seen (DESIGN.md) [S0:NEW-OFFER-SERVER-REFUSAL-FOLD]`, async () => {
      const world = await open(), { page } = world, at = any(page, name), want: Want = { boxes };
      if (name === PRICE) await freshList(world);
      else { // Plan B is right: its More is the one that has to stay closed.
        await addProduct(page, 1, "Plan B", "9.99");
        await appAccount(page);
        await fill(page, APP, "plan-b", 1);
      }
      const t = await press(world, at, "", said), findings = answeredFaults(t, said);
      if (!t.seen) throw new Error(`nothing was refused, nothing to measure: ${findings.join("; ")}`);
      // Lines that are missing and strange words are told by answeredFaults already.
      const told = (says: string) => /^(no line |other words of refusal)/.test(says);
      // T264's measure takes the box's name from in front of the colon; the server's sentence about App plan ID has none.
      const nameless = (says: string) => name === APP && says.startsWith("the line names ");
      findings.push(...await whole(at, said, screen), ...(await measure(at, said, want)).filter(f => !told(f.says) && !nameless(f.says)).map(f => `${f.rule}: ${f.says}`));
      print(`T273 | Design ${screen} | ${width} | lines: ${await lineCounts(page)}`);
      const all = [tell(world, "Design " + screen, name, findings)];
      all.push(...await keepBreaks(() => planted(at, said, want, screen)));
      judgeAll(all);
    }, LONG);

  it(`Design FULLEST ${width}: the long product name in two lists, each price empty (DESIGN.md, rulings FULLEST) [S0:NEW-OFFER-SERVER-REFUSAL-FOLD]`, async () => {
    const world = await open(), { page } = world, name = "Price for " + LONG_NAME, coupon = "Coupon or price ID for " + LONG_NAME;
    await fresh(world);
    await box(page, "Product name").fill(LONG_NAME); // typeIn only adds to what stands there on a Mac
    await page.keyboard.press("Tab");
    await addList(page);
    await addExtra(page);
    await fill(page, coupon, "SALE1");
    await fill(page, coupon, "SALE2", 1);
    const all = [tell(world, "Design FULLEST", name, await twoAnswered(world, name, like(name), "FULLEST"))];
    all.push(...await keepBreaks(() => plantedTwo(world, name, like(name), "FULLEST")));
    judgeAll(all);
  }, LONG);
});
