// Batch T68, table T68.1: pay while the other tab is paying. Written from the page alone (tasks/T68-tester.md). The real
// worker, a real browser window with two tabs, stand-ins for the card company and the app (helpers/dyn-t68-till.ts).
// Judged by what the tabs show and by four lists, each counted by itself: charges, active subscriptions, succeeded payment
// attempts, and the browser's purchase events of both tabs together.
// Reading: "release on its answer or after two seconds" = the first reply the second tab gets from the till after its press,
// or two seconds after the press. Where a tab offers no Pay any more, the press is left out and only the outcome counts.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { BUYER, CHECKOUT, closeBrowser, count, DOWNLOAD, Gate, lists, next, ONE, openTill, pay, proven, retry, setUp, THANKS, toCheckout, until, wait, words, wrongMoney,
  type Counts, type Name, type Setup, type Till } from "./helpers/dyn-t68-till";

const MEMBER = "You already have an active membership. Open Account to manage your plan instead of checking out again.";
let till: Till | undefined, runs = 0;
afterEach(async () => { const last = till; till = undefined; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

async function twoTabs(payer: Name, setup: Partial<Setup> = {}, twoEmails = false) {
  const now = till = await openTill({ identity: "email", payer, ...setup });
  const email = now.setup.identity === "app_account" ? BUYER.email : `buyer${++runs}@example.com`;
  await toCheckout(now, "tab one", email);
  await toCheckout(now, "tab two", twoEmails ? `other${runs}@example.com` : email);
  await proven(now);
  if (Object.values(count(now)).some(Boolean)) throw await setUp(now, "something is paid before anybody pressed Pay");
  return now;
}
/** The one press of the paying tab. */
async function press(now: Till) {
  await now.tabs[now.payer].bringToFront();
  await pay(now.tabs[now.payer]).click();
}
/** The press in the other tab; false where no Pay is offered. */
async function pressOther(now: Till) {
  const tab = now.tabs[now.other];
  await tab.bringToFront();
  return pay(tab).click({ timeout: 2500 }).then(() => true, () => false);
}
async function reached(now: Till, gate: Gate, what: string) { if (!await until(10_000, () => gate.came)) throw await setUp(now, `${what} never came by`); }
/** Rows 2 to 4: while `gate` holds the first operation, press in the other tab, then let go. */
async function against(now: Till, gate: Gate, what: string) {
  await press(now);
  await reached(now, gate, what);
  const from = Date.now(), pressed = await pressOther(now);
  const answered = pressed && await until(2000, () => now.asked.some(one => one.tab === now.other && one.at >= from && one.answered));
  const at = Date.now() - from;
  gate.release();
  return `${what} held; Pay in the other tab ${pressed ? "pressed" : "NOT OFFERED"}; released after ${at} ms, ${answered ? "on its answer" : "without an answer"}`;
}

async function at(now: Till, name: Name, line: string, not: string[]) {
  const tab = now.tabs[name], there = async () => { const said = await words(tab); return said.includes(line) && !not.some(one => said.includes(one)); };
  await until(10_000, there);
  await wait(700);
  return await there() ? [] : [`${name} isn't at "${line}"; it says "${(await words(tab)).slice(0, 260)}"`];
}
const thanks = (now: Till, name: Name) => at(now, name, THANKS, [CHECKOUT]);
async function member(now: Till, name = now.other) {
  const tab = now.tabs[name];
  await until(10_000, async () => (await words(tab)).includes(MEMBER));
  await wait(1000);
  const said = await words(tab), wrong: string[] = [], on = await next(tab).count();
  if (said.split(MEMBER).length !== 2) wrong.push(`the membership sentence stands there ${said.split(MEMBER).length - 1} times`);
  if (on !== 1) wrong.push(`${on} buttons 'Continue'`);
  if (await pay(tab).count()) wrong.push("a Pay button is there");
  return wrong.length ? [`${name} isn't MEMBER: ${wrong.join(", ")}; it says "${said.slice(0, 300)}"`] : [];
}
async function judge(row: string, now: Till, wrong: string[], note = "") {
  const said = [];
  for (const name of [now.payer, now.other]) said.push(`${name === now.payer ? "PAYING" : "OTHER"} ${name}: "${(await words(now.tabs[name]).catch(() => "?")).slice(0, 170)}"`);
  // The set-up's own proof: one visitor, and no sign-in on an email payment.
  const sids = new Set(now.asked.map(one => one.sid)), signed = now.asked.filter(one => one.auth).length;
  const attempts = new Set(now.asked.map(one => one.body.attempt_id ?? one.body.attempt).filter(Boolean));
  console.error(`T68.1 row ${row} | ${now.payer} pays | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${note} | ${said.join(" ")} | visitors ${sids.size}, attempts named ${attempts.size}, signed ${signed} | ${lists(now)}`);
  if (sids.size > 1 || (now.setup.identity === "email" && signed)) throw await setUp(now, "two visitors, or a sign-in on an email payment");
  expect(wrong).toEqual([]);
}

/** Row 5's state: the first receipt reply broke off midway. */
async function broken(now: Till) {
  now.cut.add(now.payer);
  await press(now);
  if (!await until(12_000, () => now.cuts.length === 1)) throw await setUp(now, "the receipt reply was never cut");
  await now.quiet();
  if (now.side.charges.length !== 1) throw await setUp(now, "not one charge at the cut");
}
const NONE_TOLD: Counts = { ...ONE, purchases: 0 };

/** The rows that end at MEMBER; each gives what is wrong and how it went. */
const ENDS_AT_MEMBER = {
  "4": async (payer: Name, setup: Partial<Setup> = {}) => {
    const now = await twoTabs(payer, setup), gate = new Gate();
    now.hold.request = { tab: payer, gate };
    const note = await against(now, gate, "the receipt request");
    if (now.side.charges.length < 1) throw await setUp(now, "nothing was charged before the receipt");
    const wrong = await member(now);
    await now.quiet();
    return { now, note, counts: ONE, wrong: [...wrong, ...wrongMoney(now)] };
  },
  "5": async (payer: Name) => {
    const now = await twoTabs(payer);
    await broken(now);
    const pressed = await pressOther(now), wrong = await member(now);
    await now.quiet();
    return { now, note: `Pay in the other tab ${pressed ? "pressed" : "NOT OFFERED"}`, counts: NONE_TOLD, wrong: [...wrong, ...wrongMoney(now, NONE_TOLD)] };
  },
  "7": (payer: Name) => afterThanks(payer, { blockLocal: true }),
  "8": (payer: Name) => afterThanks(payer, { blockLocal: true, identity: "app_account" }),
};
async function atThanks(now: Till) {
  await press(now);
  const wrong = [...await thanks(now, now.payer), ...wrongMoney(now)];
  if (wrong.length) throw await setUp(now, "the first tab didn't buy: " + wrong.join("; "));
}
async function afterThanks(payer: Name, setup: Partial<Setup>) {
  const now = await twoTabs(payer, setup);
  await atThanks(now);
  const pressed = await pressOther(now), wrong = await member(now);
  await now.quiet();
  return { now, note: `first tab at Thanks; Pay in the other tab ${pressed ? "pressed" : "NOT OFFERED"}`, counts: ONE, wrong: [...wrong, ...wrongMoney(now)] };
}

describe.runIf(hasBrowser)("T68.1 pay while the other tab is paying", () => {
  describe.each(["tab one", "tab two"] as const)("%s pays first", payer => {
    it("row 1: a double click on Pay: Thanks and ONE", async () => {
      const now = await twoTabs(payer);
      await now.tabs[payer].bringToFront();
      await pay(now.tabs[payer]).dblclick();
      const wrong = await thanks(now, payer);
      await now.quiet();
      await judge("1", now, [...wrong, ...wrongMoney(now)]);
    }, 90_000);

    it("row 2: the reply creating the subscription is held, Pay in the other tab: ONE", async () => {
      const now = await twoTabs(payer), gate = now.hold.created = new Gate();
      const note = await against(now, gate, "the subscription's reply");
      await now.quiet(2500);
      await judge("2", now, wrongMoney(now), note);
    }, 90_000);

    it("row 3: the confirmation is held before charging, Pay in the other tab: ONE", async () => {
      const now = await twoTabs(payer), gate = now.hold.confirm = new Gate();
      const note = await against(now, gate, "the confirmation");
      await now.quiet(2500);
      await judge("3", now, wrongMoney(now), note);
    }, 90_000);

    for (const [row, what] of [["4", "the receipt request is held: MEMBER and ONE"], ["5", "the receipt reply is cut: MEMBER, one charge, no purchase yet"],
      ["7", "local storage blocked, first tab at Thanks: MEMBER and ONE"], ["8", "as row 7 with an app account: MEMBER and ONE"]] as const) it(`row ${row}: ${what}`, async () => {
      const { now, wrong, note } = await ENDS_AT_MEMBER[row](payer);
      await judge(row, now, wrong, note);
    }, 90_000);

    it.each(["4", "5", "7", "8"] as const)("row 9: Continue on the membership message of row %s: Download, counts unchanged", async row => {
      const { now, wrong, counts } = await ENDS_AT_MEMBER[row](payer);
      if (wrong.length) return judge(`9 from ${row}`, now, ["no MEMBER to go on from: " + wrong.join("; ")]);
      const tab = now.tabs[now.other], seen: string[] = [];
      await tab.exposeFunction("__t68Screen", (line: string) => { seen.push(line); });
      await tab.evaluate(line => {
        const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
        const look = () => { if (String(win.document.body.innerText).includes(line)) win.__t68Screen(line); else win.requestAnimationFrame(look); };
        look();
      }, THANKS);
      await next(tab).click();
      const gone = await at(now, now.other, DOWNLOAD, [THANKS, CHECKOUT]);
      await now.quiet();
      await judge(`9 from ${row}`, now, [...gone, ...(seen.length ? ["Thanks was shown on the way"] : []), ...wrongMoney(now, counts)]);
    }, 90_000);

    it("row 6: the receipt reply is cut, Try again in the same tab: Thanks and ONE", async () => {
      const now = await twoTabs(payer), tab = now.tabs[payer];
      await broken(now);
      if (!await until(10_000, async () => await retry(tab).count() === 1)) throw await setUp(now, "no 'Try again' after the cut reply");
      await retry(tab).click();
      const wrong = await thanks(now, payer);
      await now.quiet();
      await judge("6", now, [...wrong, ...wrongMoney(now)]);
    }, 90_000);

    it("row 10: as row 7 with two email addresses: two charges, two purchases", async () => {
      const now = await twoTabs(payer, { blockLocal: true }, true), two = { charges: 2, subscriptions: 2, attempts: 2, purchases: 2 };
      await atThanks(now);
      const pressed = await pressOther(now);
      await until(10_000, () => now.sales.length === 2);
      await now.quiet();
      await judge("10", now, wrongMoney(now, two), `Pay in the other tab ${pressed ? "pressed" : "NOT OFFERED"}`);
    }, 90_000);

    it("row 11: the first confirmation is declined, Try again, Pay: Thanks and ONE", async () => {
      const now = await twoTabs(payer), tab = now.tabs[payer];
      now.declineNext();
      await press(now);
      if (!await until(10_000, () => now.confirms.length === 1) || now.confirms[0]!.said !== "card_declined") throw await setUp(now, "the card wasn't declined");
      const wrong: string[] = [];
      if (!await until(10_000, async () => await retry(tab).count() === 1)) wrong.push("no 'Try again' after the refused card");
      else {
        await retry(tab).click();
        if (!await until(8000, async () => /\$12\.99/.test(await pay(tab).innerText({ timeout: 200 })) && await pay(tab).isEnabled())) wrong.push("'Try again' doesn't bring Pay back");
        await now.quiet();
        wrong.push(...wrongMoney(now, { charges: 0, subscriptions: 0, attempts: 0, purchases: 0 }).map(one => "after Try again: " + one));
        if (!wrong.length) { await pay(tab).click(); wrong.push(...await thanks(now, payer)); }
      }
      await now.quiet();
      await judge("11", now, [...wrong, ...wrongMoney(now)]);
    }, 90_000);

    it("row 12: after row 5, Try again in the paying tab: Thanks and ONE over both tabs", async () => {
      const { now, wrong: before, note } = await ENDS_AT_MEMBER["5"](payer), tab = now.tabs[payer];
      await tab.bringToFront();
      const offered = await until(5000, async () => await retry(tab).count() === 1);
      if (offered) await retry(tab).click();
      const wrong = offered ? await thanks(now, payer) : ["no 'Try again' in the paying tab"];
      await now.quiet();
      await judge("12", now, [...before.map(one => "row 5: " + one), ...wrong, ...wrongMoney(now)], note);
    }, 90_000);

    // Not rows of the page: asked for after the review.
    // While the other tab's own payment is still under way, the first tab can't count on "Payment successful!" from there.
    it.each([["", false], [", and the other tab's payment is still under way when it comes", true]] as const)("extra: our own server's answer to the first press is held on its way, Pay in the other tab%s: ONE, and every tab has a sentence and a way on", async (_, open) => {
      const now = await twoTabs(payer), gate = new Gate(), other = new Gate(), names = ["tab one", "tab two"] as const, wrong: string[] = [];
      const before = Object.fromEntries(await Promise.all(names.map(async name => [name, await words(now.tabs[name])]))) as Record<Name, string>;
      const stands = async (name: Name, when: string) => {
        const tab = now.tabs[name], said = await words(tab), ways: string[] = [];
        for (const [way, button] of [["Continue", next(tab)], ["Try again", retry(tab)], ["Pay", pay(tab)]] as const) if (await button.count() && await button.first().isEnabled()) ways.push(way);
        // At the Checkout a sentence has to stand there that wasn't there before the press.
        const told = !said.includes(CHECKOUT) || said.replace(before[name], "").split(/[.!?]/).some(one => !before[name].includes(one.trim()) && one.trim().split(" ").length > 1);
        if (!told || !ways.length) wrong.push(`${when} ${name} stands there ${told ? "" : "without a sentence "}${ways.length ? "" : "without a way on"}; it says "${said.slice(0, 260)}"`);
      };
      now.hold.intent = { tab: payer, gate };
      if (open) {
        await press(now);
        await reached(now, gate, "our answer to the first press");
        now.hold.confirm = other;
        await pressOther(now);
        await until(2000, () => other.came);
        gate.release();
        await wait(4000);
        if (other.came) await stands(payer, "while the other tab pays,");
        other.release();
      }
      const note = open ? `our answer to the first press held; the other tab's payment ${other.came ? "held" : "NOT BEGUN"}` : await against(now, gate, "our answer to the first press");
      await now.quiet(2500);
      for (const name of names) await stands(name, "at the end");
      await judge("extra x" + (open ? "2" : ""), now, [...wrong, ...wrongMoney(now)], note);
    }, 90_000);

    it("extra: two plans, the other plan is chosen under the membership message and Pay pressed: no second charge", async () => {
      const { now, wrong: before, note } = await ENDS_AT_MEMBER["4"](payer, { twoPlans: true }), tab = now.tabs[now.other];
      if (before.length) return judge("extra y", now, ["row 4 with two plans: " + before.join("; ")], note);
      await tab.bringToFront();
      const chosen = await tab.locator("[data-l9-plan]:visible").filter({ hasText: "Twelve weeks" }).first().click({ timeout: 3000 }).then(() => true, () => false);
      await wait(800);
      const pressed = chosen && await pressOther(now);
      await wait(1000);
      await now.quiet(2500);
      await judge("extra y", now, wrongMoney(now), `${note}; the other plan ${chosen ? "chosen" : "NOT CHOSEN"}, Pay ${pressed ? "pressed" : "NOT OFFERED"}`);
    }, 90_000);
  });
});
