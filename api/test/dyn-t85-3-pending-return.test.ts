import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, type Club, hasBrowser, MINUTE, openClub, THANKS, type Window } from "./helpers/dyn-t85-club";

let club: Club;
afterEach(async () => { await club?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

async function sale(yes = true) {
  club = await openClub();
  const buyer = await club.toBank();
  return { buyer, address: club.decide(buyer.payment, yes) };
}
async function holdJob() {
  const hold = club.side.holdFirstUpdate();
  club.forward(5 * MINUTE);
  const job = club.job();
  await Promise.race([hold.arrived, job]);
  expect(hold.met, club.trace()).toBe(true);
  return async () => { hold.release(); await job; };
}
const checks = (w: Window) => w.asked.filter(row => row.path.endsWith("/stripe/finalize"));
const processing = (w: Window) => w.page.getByText("Processing", { exact: true }).first();
async function finished(w: Window) {
  await w.page.getByText(THANKS, { exact: true }).first().waitFor({ timeout: 20_000 });
  expect(club.counts().charges).toEqual(["699 usd day 0"]);
  expect(club.counts().receipts).toHaveLength(1);
}

describe.skipIf(!hasBrowser)("T85.3 bank return", () => {
  it.each([390, 1280])("private window at %i shows Processing through 20 seconds and a reload, then Thanks", async width => {
    const { address } = await sale(), release = await holdJob();
    const w = await club.open(width);
    const { page } = w;
    try {
      await page.goto(address);
      await page.waitForTimeout(5000);
      await page.reload();
      await page.waitForTimeout(15_000);
      expect(w.seen.filter(row => row.text).map(row => row.text), club.trace()).toEqual(expect.arrayContaining(["Processing"]));
      expect(w.seen.filter(row => row.text && row.text !== "Processing"), club.trace()).toEqual([]);
      expect(await processing(w).isVisible()).toBe(true);
      expect(checks(w).length).toBeGreaterThan(4);
      expect(page.url()).not.toMatch(/payment_intent|lg_pay/);
      expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain("_secret_");
      expect(club.repeats()).toEqual([]);
    } finally { await release(); }
    await finished(w);
  }, 70_000);

  it("both windows wait for the same lock for 90 seconds", async () => {
    const { buyer, address } = await sale(), release = await holdJob();
    const heldAt = Date.now(), windows = [buyer, await club.open()];
    try {
      for (const w of windows) {
        await w.page.clock.install();
        await w.page.goto(address);
        await expect.poll(() => checks(w).some(r => r.status === 409) || club.trace()).toBe(true);
        await w.page.clock.pauseAt(await w.page.evaluate(() => Date.now()) + 200);
      }
      for (let i = 0; i < 9; i++) {
        // The worker clock also ticks in real time. Advance it to the same instant as the paused tabs.
        club.forward(heldAt + (i + 1) * 10_000 - Date.now());
        await Promise.all(windows.map(async w => {
          await w.page.clock.fastForward(10_000);
          await w.page.waitForTimeout(150);
          expect(await processing(w).isVisible(), [i, w.seen.at(-1)?.text, club.trace()].join(" ")).toBe(true);
        }));
      }
      for (const w of windows) expect(checks(w).length).toBeGreaterThan(5);
    } finally { await release(); }
    await Promise.all(windows.map(w => w.page.clock.resume()));
    await Promise.all(windows.map(finished));
    await club.quiet();
    expect(windows.flatMap(w => w.copies).filter(copy => copy.name === "Purchase")).toHaveLength(1);
  }, 60_000);

  it("a remembered refusal explains the decision and enables a new press", async () => {
    const { buyer: { page }, address } = await sale(false);
    await page.goto(address);
    await page.getByText(/did not approve|declined/).first().waitFor();
    const email = page.locator("input[type=email]:visible").first();
    if (await email.isVisible()) {
      await email.fill("another@example.com");
      await page.getByRole("button", { name: "Continue", exact: true }).first().tap();
    }
    await page.locator(".lg-dyn-pay-submit:visible:enabled").waitFor();
    expect(club.counts().charges).toEqual([]);
  }, 50_000);

  it("a blocked return pack offers a way to finish when the script recovers", async () => {
    const { address } = await sale();
    const w = await club.open();
    await w.page.route("**/pay/bank.js", route => route.abort(), { times: 1 });
    await w.page.goto(address);
    await w.page.getByRole("button", { name: "Try again" }).first().click();
    await finished(w);
  }, 50_000);

  it("a silent return in the bank tab offers a retry without another charge", async () => {
    const { buyer, address } = await sale();
    await buyer.page.route("**/pay/stripe/finalize", () => {}, { times: 1 });
    await buyer.page.goto(address);
    await buyer.page.getByRole("button", { name: "Try again" }).first().click();
    await finished(buyer);
  }, 50_000);

  it.each(["changed", "missing"])("a %s proof opens the ordinary page even in the bank tab", async kind => {
    const { buyer: { page }, address } = await sale();
    const url = new URL(address), key = "payment_intent_client_secret";
    if (kind === "changed") url.searchParams.set(key, url.searchParams.get(key) + "x");
    else url.searchParams.delete(key);
    await page.goto(url.href);
    await page.locator("input[type=email]:visible").first().waitFor();
    await page.waitForTimeout(1000);
    expect(await page.locator("input[type=email]:visible").count()).toBe(1);
    expect(club.counts().receipts).toEqual([]);
  }, 40_000);
});
