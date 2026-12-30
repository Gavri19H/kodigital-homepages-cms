// T28.4: 'Email given' is told once and before 'Paywall seen'; 'Account made' once, only when the app account took the password;
// the password itself reaches no partner.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { AFTER_ACCOUNT, BUYER, closeBrowser, hasBrowser, GO, MAKE, openShop, type Moments, type Setup, type Shop } from "./helpers/t28-shop";

const PASSWORD = "Tamberlyn-quay-77", NAME = "Wexcombe";
const moments: Moments = { email_given: ["email"], account_made: ["email"], paywall_seen: [] };
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

const open = async (more: Partial<Setup> = {}) => shop = await openShop({ registers: true, account: true, moments, ...more });
/** The plan is bought and the account screen is filled in. */
async function filled(more: Partial<Setup> = {}) {
  const it = await open(more);
  await it.toCheckout();
  await it.buy();
  await it.page.getByRole("button", { name: MAKE }).waitFor();
  await it.quiet(1500);
  await it.page.locator("input:visible:not([type=password])").first().pressSequentially(NAME, { delay: 10 });
  for (const box of await it.page.locator("input[type=password]:visible").all()) await box.pressSequentially(PASSWORD, { delay: 10 });
  return it;
}
const made = (it: Shop) => it.told().filter(one => one.moment === "account_made");
const nobodyKnows = (it: Shop) => { for (const one of it.raw()) for (const form of [PASSWORD, encodeURIComponent(PASSWORD), Buffer.from(PASSWORD).toString("base64")]) expect(one).not.toContain(form); };

describe.skipIf(!hasBrowser)("T28.4 email and account", () => {
  it("row 1: the email is typed and Continue pressed: 'Email given' once, before 'Paywall seen'", async () => {
    const it = await open();
    await it.toCheckout();
    await it.quiet();
    expect(it.told()).toEqual([{ moment: "email_given", email: BUYER }, { moment: "paywall_seen" }]);
  }, 60_000);
  it("row 2: the email comes from the link and stands in the field, Continue: the same", async () => {
    const it = await open({ link: "email=" + encodeURIComponent(BUYER) });
    await expect.poll(() => it.page.locator("input:visible").first().inputValue(), { message: "the link's email stands in the field" }).toBe(BUYER);
    await it.press(GO);
    await it.sees("$24.99");
    await it.quiet();
    expect(it.told()).toEqual([{ moment: "email_given", email: BUYER }, { moment: "paywall_seen" }]);
  }, 60_000);
  it("row 3: password typed, button pressed: the app account gets it once, 'Account made' once with the email, no partner gets the password", async () => {
    const it = await filled();
    expect(made(it)).toEqual([]);
    await it.press(MAKE);
    await it.sees(AFTER_ACCOUNT);
    await it.quiet();
    expect(it.side.passwords().map(one => JSON.parse(one.body).password)).toEqual([PASSWORD]);
    expect(it.told()).toEqual([{ moment: "email_given", email: BUYER }, { moment: "paywall_seen" }, { moment: "account_made", email: BUYER }]);
    nobodyKnows(it);
  }, 90_000);
  it("row 3: the partner hears every moment there is, answers too: the password isn't among them", async () => {
    const it = await filled({ moments: Object.fromEntries(DYN_MOMENTS.map(moment => [moment, moment === "part_seen" ? [] : ["answer", "answer_words", "email", "text", "label"]])) });
    await it.press(MAKE);
    await it.sees(AFTER_ACCOUNT);
    await it.quiet();
    expect(it.told().some(one => JSON.stringify(one).includes(NAME)), "SET-UP: this partner does hear answers").toBe(true);
    expect(made(it)).toHaveLength(1);
    nobodyKnows(it);
  }, 90_000);
  // Since T455 a refusal is told with its reason as soon as it is there (it was "This is taking longer than usual" after 15 seconds).
  // The first answer takes 6 seconds, so that a second press still falls into the wait: it sends nothing.
  it("row 4: the app account answers 500 first, then takes it: told at once, no 'Account made' after the first press, once after the second", async () => {
    const it = await filled(), body = () => it.page.locator("body").innerText(), answer = it.side.answer.bind(it.side);
    const button = (await it.page.getByRole("button", { name: MAKE }).elementHandle())!; // its words are hidden behind the ring while it waits
    let refusedAt = 0;
    it.side.refusals = 1;
    it.side.answer = async request => {
      const first = it.side.refusals === 1 && request.method !== "GET" && /password/i.test(await request.clone().text());
      const reply = await answer(request);
      if (first) { await new Promise(done => setTimeout(done, 6000)); refusedAt = Date.now(); }
      return reply;
    };
    await it.press(MAKE);
    await it.page.waitForTimeout(3000);
    await button.click();
    expect(refusedAt, "SET-UP: the second press falls into the wait").toBe(0);
    await expect.poll(body, { timeout: 40_000 }).toContain("Something went wrong on our side and your password wasn't saved. Please try again.");
    expect(Date.now() - refusedAt, "ms from the refusal to its sentence").toBeLessThan(2000);
    expect(await body()).not.toContain("This is taking longer than usual");
    await it.quiet();
    expect(it.side.passwords()).toHaveLength(1);
    expect(made(it), "after the first press").toEqual([]);
    await it.press(MAKE);
    await it.sees(AFTER_ACCOUNT);
    await it.quiet();
    expect(it.side.passwords().map(one => JSON.parse(one.body).password)).toEqual([PASSWORD, PASSWORD]);
    expect(made(it), "after the second press").toEqual([{ moment: "account_made", email: BUYER }]);
    nobodyKnows(it);
  }, 120_000);
});
