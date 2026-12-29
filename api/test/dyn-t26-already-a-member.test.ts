// Batch T26: a buyer who already has the running membership isn't charged again, is told so, and gets to the app. Judged
// only by what the card company and the PayPro shop were asked for, what the partner was told, and what the page painted.
// The membership is a real card purchase made earlier in the same test; see helpers/t26-member.ts.
import { exactWait } from "./helpers/page-ready";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser } from "./helpers/t07-checkout";
import { BUYERS, GO, openShop, PRICE, type Screen, type Setup, type Shop } from "./helpers/t26-member";

type Way = "card" | "wallet" | "PayPro";
const CARD_SENTENCE = "You already have an active membership. Open Account to manage your plan instead of checking out again.";
const PAYPRO_SENTENCE = "You already have an active membership.";
const PAY = /\b(pay|buy|subscribe|purchase|paypal|wallet)\b/i;
const FULL: Screen[] = ["create account", "extra offer", "get the app", "last"];
const NO_APP: Screen[] = ["create account", "extra offer", "plain", "last"];

let shop: Shop;
afterEach(async () => { const last = shop as Shop | undefined; shop = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

const button = (name: RegExp | string) => shop.page.getByRole("button", { name, ...(typeof name === "string" && { exact: true }) }).filter({ visible: true }).first();
const onward = () => button("Continue");
const now = () => shop.painted.at(-1) ?? { screens: [], buttons: [], text: "", at: 0 };
const stands = () => now().screens.join(" + ") || "no known screen";
const wait = (ms: number) => shop.page.waitForTimeout(ms);
async function until(ms: number, what: () => boolean | Promise<boolean>) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await what()) return true; await wait(50); }
  return false;
}
/** Every screen painted since a point, in order, also those that stood there only for a moment. */
const way = (from: number) => shop.painted.slice(from).flatMap(one => one.screens).filter((one, i, all) => one !== all[i - 1]);
const told = () => shop.partner.filter(one => one.moment === "purchase").length;
const money = () => ({ charges: shop.side.charges.length, sheets: shop.side.payproOpened, told: told() });
type Money = ReturnType<typeof money>;
function sameMoney(before: Money) {
  const after = money(), wrong: string[] = [];
  if (after.charges !== before.charges) wrong.push(`charged again: ${JSON.stringify(shop.side.charges.slice(before.charges))}`);
  if (after.sheets !== before.sheets) wrong.push(`the PayPro shop opened ${after.sheets - before.sheets}x`);
  if (after.told !== before.told) wrong.push(`the partner was told ${after.told - before.told} purchase(s)`);
  return wrong;
}
function judge(row: string, name: string, wrong: string[], note = "") {
  console.error(`T26 row ${row} | ${name} | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${note}`);
  expect(wrong).toEqual([]);
}
const setUp = (what: string) => new Error(`SET-UP: ${what}; it stands on ${stands()}: "${now().text.slice(0, 500)}" [${now().buttons.join(" | ")}] ${shop.side.unknown.join(", ")} ${shop.pageErrors().join("; ")}`);
const payable = () => button(PAY).isEnabled({ timeout: 100 }).catch(() => false);

/** Opens the funnel and goes to the checkout, until Pay can be pressed. */
async function toCheckout(address = shop.address, answer?: string) {
  await shop.page.goto(address);
  if (!await until(10_000, () => now().screens.includes("first"))) throw setUp("the funnel doesn't open on its first screen");
  if (answer) { await shop.page.getByText(answer, { exact: true }).filter({ visible: true }).first().click(); await wait(700); }
  if (now().screens.includes("first")) await button(GO).click();
  if (!await until(15_000, async () => now().screens.includes("checkout") && await payable())) throw setUp("the checkout can't be paid");
  await wait(500);
}
async function press(by: Way) {
  if (by === "wallet") await shop.page.locator("[data-stand-in-wallet]").filter({ visible: true }).first().click();
  else await button(/\b(pay|buy|subscribe|purchase|paypal)\b/i).click();
}

/** A real purchase by card; the buyer has a running membership from here on. Then the browser is emptied, or stays. */
async function member(setup: Setup, answer?: string, stay = false) {
  shop = await openShop(setup);
  // The page is already open at the checkout, and a funnel goes on where its browser left it.
  await shop.empty();
  await toCheckout(shop.cards, answer);
  await press("card");
  if (!await until(12_000, () => shop.side.charges.length === 1)) throw setUp("the first purchase didn't go through");
  if (setup.after.length && !await until(10_000, () => !now().screens.includes("checkout") && now().screens.length > 0)) throw setUp("the first purchase led nowhere");
  await wait(1000);
  if (shop.side.charges[0]!.cents !== PRICE || (!setup.paypro && told() !== 1)) throw setUp(`the first purchase: ${JSON.stringify(shop.side.charges)}, told ${told()}x`);
  if (!stay) await shop.empty();
}

/** Presses Pay as a member and waits until the page has answered; then a moment more, for a late charge. */
async function pressAsMember(by: Way) {
  const before = money(), from = shop.painted.length;
  await press(by);
  await until(10_000, () => now().text.includes(PAYPRO_SENTENCE) || !now().screens.includes("checkout") || shop.side.charges.length > before.charges || shop.side.payproOpened > before.sheets);
  await wait(1500);
  return { before, from };
}
/** Row 1 from the press on; "none" is row 5, where nothing follows the checkout. */
function row1(by: Way, before: Money, next: "Continue" | "none" = "Continue") {
  const wrong = sameMoney(before), { text, buttons, screens } = now();
  if (screens.join() !== "checkout") wrong.push(`it stands on ${stands()}, not on the checkout`);
  const said = by === "PayPro" ? text.includes(PAYPRO_SENTENCE) && !text.includes("Open Account to manage") : text.includes(CARD_SENTENCE);
  if (!said) wrong.push(`the sentence isn't there; it says "${/[^.]*\bmembership\b.*/i.exec(text)?.[0].slice(0, 160) ?? text.slice(0, 200)}"`);
  const has = buttons.filter(one => one === "Continue").length;
  if (next === "Continue" ? has !== 1 : has !== 0) wrong.push(`${has} buttons 'Continue'`);
  const pay = buttons.filter(one => PAY.test(one));
  if (pay.length) wrong.push(`a pay button still there: ${pay.join(", ")}`);
  return wrong;
}
const buttonsNow = () => `buttons: ${now().buttons.join(" | ") || "none"}`;

type Presses = "once" | "twice, 40 ms apart" | "twice, 250 ms apart";
/** 'Continue' as a finger presses it. The second press meets the worst that a layout can put under the finger by then:
 *  the new screen's own button, which would lead one screen further. Where that isn't there yet, the same spot. */
async function goOn(times: Presses, wanted: Screen, never: Screen[]) {
  const before = money(), from = shop.painted.length, wrong: string[] = [];
  if (!await onward().isVisible().catch(() => false)) return { wrong: [`no button 'Continue' to press; ${buttonsNow()}`], note: "" };
  await onward().scrollIntoViewIfNeeded();
  const box = (await onward().boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  const started = Date.now();
  await shop.page.mouse.click(x, y);
  let second = "";
  if (times !== "once") {
    await exactWait(shop.page, times === "twice, 40 ms apart" ? 20 : 200);
    const under = await button("Later").boundingBox({ timeout: 30 }).catch(() => null);
    second = `; second press on ${under ? "the new screen's button" : "the same spot"}`;
    if (under) await shop.page.mouse.click(under.x + under.width / 2, under.y + under.height / 2); else await shop.page.mouse.click(x, y);
  }
  const took = Date.now() - started;
  if (times !== "once" && took > 300) throw setUp(`the two presses took ${took} ms`);
  const came = await until(10_000, () => now().screens.join() === wanted);
  await wait(2000);
  const seen = way(from);
  if (!came || now().screens.join() !== wanted) wrong.push(`it ends on ${stands()}, not on ${wanted}${came ? " (it was there for a moment)" : ""}`);
  const passed = never.filter(one => seen.includes(one));
  if (passed.length) wrong.push(`shown on the way: ${passed.join(", ")}`);
  wrong.push(...sameMoney(before));
  if (shop.page.context().pages().length > 1) wrong.push("another tab opened");
  return { wrong, note: `painted: ${seen.join(" > ") || "nothing new"}${second}` };
}

/** Another buyer, without a membership, opens the funnel in this browser and pays. Gives what was seen. */
async function otherBuyer(by: Way, tab: "the same tab" | "a new tab" | "an emptied browser", wrong: string[]) {
  await shop.become(BUYERS[1]);
  if (tab === "a new tab") await shop.newTab();
  if (tab === "an emptied browser") await shop.empty();
  const before = money(), from = shop.painted.length;
  await shop.page.goto(shop.address);
  await until(10_000, () => shop.painted.length > from && now().screens.length > 0);
  await wait(1000);
  const opened = stands();
  if (now().screens.includes("first")) await button(GO).click();
  let backs = 0;
  while (backs < 4 && !await until(3000, () => now().screens.includes("checkout"))) {
    backs++;
    await shop.page.evaluate(() => { (globalThis as unknown as { history: { back(): void } }).history.back(); }).catch(() => {});
  }
  if (!await until(15_000, async () => now().screens.join() === "checkout" && await payable())) wrong.push(`the checkout doesn't ask for payment; it stands on ${stands()}: "${now().text.slice(0, 200)}" [${now().buttons.join(" | ")}] ${shop.side.unknown.join(", ")} ${shop.pageErrors().join("; ")} last asked: ${shop.side.calls.slice(-6).join(", ")}`);
  else {
    if (now().text.includes(PAYPRO_SENTENCE)) wrong.push("this buyer is told of a membership");
    await wait(500);
    await press(by);
    await until(12_000, () => now().screens.join() === "create account");
    await wait(1500);
    if (now().screens.join() !== "create account") wrong.push(`after paying it stands on ${stands()}`);
    const after = money();
    if (after.charges !== before.charges + 1) wrong.push(`${after.charges - before.charges} charges`);
    if (after.told !== before.told + 1) wrong.push(`${after.told - before.told} purchases told`);
  }
  return `opened on ${opened}; ${backs}x Back; painted: ${way(from).join(" > ")}`;
}

describe.runIf(hasBrowser)("T26 a buyer who already has the membership", () => {
  describe.each([["1", "2", "card", false], ["1", "2", "wallet", false], ["6 (1)", "6 (2)", "PayPro", true]] as const)("rows %s and %s: %s%s", (first, second, by, paypro) => {
    it(`row ${first}: ${by}: nothing is charged or told, the sentence and 'Continue' stand there`, async () => {
      await member({ after: FULL, paypro });
      await toCheckout();
      const { before, from } = await pressAsMember(by);
      judge(first, by, row1(by, before), `painted: ${way(from).join(" > ") || "nothing new"}; ${buttonsNow()}; ${JSON.stringify(money())}`);
    }, 120_000);
    const presses: Presses[] = by === "wallet" ? ["once"] : ["once", "twice, 40 ms apart", "twice, 250 ms apart"];
    it.each(presses)(`row ${second}: ${by}, 'Continue' %s: the screen with 'Get the app' and nothing else on the way`, async times => {
      await member({ after: FULL, paypro });
      await toCheckout();
      await pressAsMember(by);
      const { wrong, note } = await goOn(times, "get the app", ["create account", "extra offer", "last"]);
      judge(second, `${by}, ${times}`, wrong, note);
    }, 120_000);
  });

  it("row 3: a reload shows the same screen; Back shows the checkout, where Pay ends as row 1", async () => {
    await member({ after: FULL });
    await toCheckout();
    await pressAsMember("card");
    const { wrong, note } = await goOn("once", "get the app", []);
    if (wrong.length) return judge("3", "reload, then Back", ["not reached: " + wrong.join("; ")], note);
    let from = shop.painted.length;
    await shop.page.reload();
    await until(10_000, () => shop.painted.length > from && now().screens.join() === "get the app");
    await wait(1500);
    const reloaded = way(from).join(" > ");
    if (now().screens.join() !== "get the app") wrong.push(`after the reload it stands on ${stands()}`);
    from = shop.painted.length;
    await shop.page.evaluate(() => { (globalThis as unknown as { history: { back(): void } }).history.back(); });
    await until(10_000, () => now().screens.join() === "checkout");
    await wait(1500);
    const back = way(from).join(" > ");
    if (now().screens.join() !== "checkout") wrong.push(`after Back it stands on ${stands()}`);
    else {
      // Pay is pressed where it is offered. A checkout that still says what row 1 says has nothing to press; noted.
      const offered = await until(8000, payable), before = money();
      if (offered) await pressAsMember("card");
      wrong.push(...row1("card", before).map(one => `after Back${offered ? " and Pay" : " (no Pay offered)"}: ${one}`));
      return judge("3", "reload, then Back", wrong, `reload: ${reloaded}; Back: ${back}; Pay offered after Back: ${offered}`);
    }
    judge("3", "reload, then Back", wrong, `reload: ${reloaded}; Back: ${back}`);
  }, 120_000);

  it.each([
    ["no screen has the part", { after: NO_APP }, undefined, "last"],
    ["a rule hides the screen with the part for this visitor", { after: FULL, onlyForYes: ["get the app"] }, "No", "last"],
    ["no part, and a rule hides the last screen", { after: NO_APP, onlyForYes: ["last"] }, "No", "plain"],
    ["the same rule, a visitor it doesn't hide the screen from", { after: FULL, onlyForYes: ["get the app"] }, "Yes", "get the app"],
  ] as [string, Setup, string | undefined, Screen][])("row 4: %s", async (name, setup, answer, wanted) => {
    await member(setup, answer);
    await toCheckout(shop.address, answer);
    await pressAsMember("card");
    const { wrong, note } = await goOn("once", wanted, [...setup.after].filter(one => one !== wanted));
    judge("4", name, wrong, note);
  }, 120_000);

  it("row 5: the checkout is the last screen: the sentence, no button", async () => {
    await member({ after: [] });
    await toCheckout();
    const { before } = await pressAsMember("card");
    judge("5", "the checkout is the last screen", row1("card", before, "none"), buttonsNow());
  }, 120_000);

  it("row 7: a new buyer pays: one charge, one purchase, then create account", async () => {
    shop = await openShop({ after: FULL });
    await shop.empty();
    await toCheckout();
    const from = shop.painted.length, wrong: string[] = [];
    await press("card");
    await until(12_000, () => now().screens.join() === "create account");
    await wait(1500);
    if (now().screens.join() !== "create account") wrong.push(`it stands on ${stands()}`);
    if (JSON.stringify(shop.side.charges) !== JSON.stringify([{ way: "card", cents: PRICE, currency: "usd" }])) wrong.push(`charges: ${JSON.stringify(shop.side.charges)}`);
    if (told() !== 1) wrong.push(`told ${told()} purchases`);
    const note = `painted: ${way(from).join(" > ")}`;
    // Only written down: where the address leads in the same browser after a purchase.
    await shop.page.goto(shop.address); await wait(3000);
    judge("7", "a new buyer", wrong, `${note}; ${JSON.stringify(shop.partner.map(one => one.moment))}; the address opened again in this browser: ${stands()}`);
  }, 120_000);

  it("a declined card of a new buyer: 'Try again', no 'Continue', no word of a membership; the next press pays", async () => {
    shop = await openShop({ after: FULL });
    await shop.empty();
    await toCheckout();
    shop.bank.declines = true;
    await press("card");
    const offered = await until(10_000, () => now().buttons.some(one => /^try again$/i.test(one)));
    await wait(1000);
    const { text, buttons } = now(), wrong: string[] = [], note = `${buttonsNow()}; "${/[^.]*declin.*?\./i.exec(text)?.[0].slice(-120) ?? ""}"`;
    if (!offered) wrong.push("no 'Try again'");
    if (buttons.includes("Continue")) wrong.push("a button 'Continue'");
    if (text.includes(PAYPRO_SENTENCE)) wrong.push("told of a membership");
    if (now().screens.join() !== "checkout") wrong.push(`it stands on ${stands()}`);
    if (shop.side.charges.length || told()) wrong.push(`charged or told: ${JSON.stringify(money())}`);
    shop.bank.declines = false;
    if (offered) await button(/^try again$/i).click();
    if (!await until(3000, () => shop.side.charges.length > 0) && await payable()) await press("card");
    await until(10_000, () => now().screens.join() === "create account");
    if (shop.side.charges.length !== 1 || now().screens.join() !== "create account") wrong.push(`afterwards ${shop.side.charges.length} charges, on ${stands()}`);
    judge("decline", "a new buyer's card is declined", wrong, note);
  }, 120_000);

  // A funnel goes on where its browser left it (seen in row 7's note, on the version before the build), also for another
  // buyer. So the screen it opens on is only written down; whoever lands behind the checkout goes Back to it.
  it.each([["card", "the same tab"], ["wallet", "a new tab"]] as const)("one more: after 'Continue' another buyer without a membership opens the funnel in the same browser and still has to pay (%s, %s)", async (by, tab) => {
    await member({ after: FULL });
    await toCheckout();
    await pressAsMember("card");
    const { wrong, note } = await goOn("once", "get the app", []);
    if (wrong.length) return judge("another buyer", `${by}, ${tab}`, ["not reached: " + wrong.join("; ")], note);
    const note2 = await otherBuyer(by, tab, wrong);
    judge("another buyer", `${by}, ${tab}`, wrong, note2);
  }, 120_000);

  // Written down, not judged: what today's funnel does with another buyer after an ORDINARY purchase in the same browser.
  // Nobody asked for that here; it tells an old habit of the funnel from something the way on for a member brought.
  it.each(["the same tab", "a new tab"] as const)("noted: the same walk of another buyer after an ordinary purchase, %s", async tab => {
    await member({ after: FULL }, undefined, true);
    const seen: string[] = [], note = await otherBuyer("card", tab, seen);
    console.error(`T26 noted | another buyer after an ordinary purchase, ${tab} | ${seen.join("; ") || "asked for payment, and paid once"} | ${note}`);
    expect(shop.side.charges.length).toBeLessThanOrEqual(2);
  }, 120_000);

  // What the cases above stand on, shown on its own: true on the version before the build too.
  it("control: another buyer in an emptied browser is asked for payment, and pays once", async () => {
    await member({ after: FULL });
    const wrong: string[] = [];
    const note = await otherBuyer("card", "an emptied browser", wrong);
    judge("control", "another buyer in an emptied browser", wrong, note);
  }, 120_000);

  it.each([["No", "last"], ["Yes", "get the app"]] as const)("control: the rule of row 4 for a new buyer who answers %s", async (answer, wanted) => {
    await member({ after: ["get the app", "last"], onlyForYes: ["get the app"] }, answer, true);
    judge("control", `the rule, ${answer}`, now().screens.join() === wanted ? [] : [`it stands on ${stands()}`]);
  }, 120_000);

  it("control: PayPro opens for a buyer without a membership, and the partner hears that funnel", async () => {
    shop = await openShop({ after: FULL, paypro: true });
    await shop.empty();
    await toCheckout();
    await press("PayPro");
    await until(10_000, () => shop.side.payproOpened > 0);
    await wait(500);
    const wrong = shop.side.payproOpened === 1 ? [] : [`PayPro opened ${shop.side.payproOpened}x: "${now().text.slice(0, 200)}"`];
    if (!shop.partner.length) wrong.push("the partner heard nothing");
    judge("control", "PayPro, a new buyer", wrong, `${shop.partner.length} moments; charges ${shop.side.charges.length}`);
  }, 120_000);
});
