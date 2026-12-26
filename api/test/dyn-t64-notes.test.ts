// Throwaway: what is measured beside the page's rows, and the walk by hand with pictures.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, openClub, THANKS, type Club, type Sold } from "./helpers/dyn-t64-club";
import { DAY } from "./helpers/t20-card-company";

const TEXT = "7 days free, then $4.99 for one week, then $24.99 every four weeks.", out: string[] = [];
let club: Club | undefined;
afterEach(async () => { await club?.close(); club = undefined; });
afterAll(async () => { await closeBrowser(); process.stdout.write("\n" + out.join("\n") + "\n"); });
const seen = async (name: string, ms = 20_000) => club!.page.getByText(name, { exact: name === "Try again" }).first().waitFor({ timeout: ms }).then(() => true, () => false);
async function ready(sold: Partial<Sold> = {}) {
  club = await openClub({ spring: true, trialDays: 7, text: TEXT, ...sold });
  await club.page.getByRole("textbox").fill(club.email);
}
const next = () => club!.page.getByRole("button", { name: "Continue" }).click();
const pay = () => club!.page.getByRole("button", { name: /^Pay\b/ });
function tell(what: string, more = "") {
  const { side } = club!, { cardCompany: bank } = side, start = bank.subs[0]!.start;
  bank.settle(start + 45 * DAY);
  out.push(`T64 NOTE ${what}: ${bank.charges.map(one => `day ${Math.round((one.at - start) / DAY)} ${(one.cents / 100).toFixed(2)}`).join(", ")} | subscriptions ${bank.subs.length}, schedules ${bank.schedules.length}, uses ${side.spring.uses}${more}` +
    `${bank.refused.length ? " | refused " + bank.refused.join("; ") : ""}${bank.beyond.length ? " | BEYOND " + bank.beyond.join("; ") : ""}`);
}

describe.skip("T64 notes", () => {
  for (const [name, coupon] of Object.entries({ "once, the free invoice uses it up": { once: "any invoice" }, "once, only a paid invoice uses it up": { once: "a paid invoice" },
    "forever, off every product": { products: ["prod_A", "prod_B"] } } as const)) {
    it(name, async () => {
      await ready({ ...({ coupon } as object) });
      await next(); await pay().click();
      tell(name, " | Thanks " + await seen(THANKS));
    }, 90_000);
  }
  for (const [name, stuck] of [["the schedule's update", /^POST \/v1\/subscription_schedules\/[^/]+$/], ["making the schedule", /^POST \/v1\/subscription_schedules$/]] as const) {
    it("a 500 kept under its key: " + name, async () => {
      await ready(); Object.assign(club!.side, { stuck });
      await next(); await pay().click();
      let presses = 0;
      while (presses < 4 && await seen("Try again", 8000) && !await seen(THANKS, 500)) { await club!.page.getByRole("button", { name: "Try again" }).click(); presses++; await club!.page.waitForTimeout(1500); }
      const came = await seen(THANKS, 3000);
      tell("500 kept under its key, " + name, ` | 'Try again' pressed ${presses} times, 500 given ${0} times (${[...new Set([] as string[])].map(key => key.replace(/-.*-/, "-…-").slice(0, 14)).join(",")}) | Thanks ${came}`);
    }, 90_000);
  }
});

const folder = process.env.HAND_PICTURES;
describe.runIf(folder)("T64 by hand", () => {
  for (const width of [390, 1280]) {
    it("a walk at " + width, async () => {
      mkdirSync(folder!, { recursive: true });
      const shot = (name: string) => club!.page.screenshot({ path: `${folder}/${width}-${name}.png`, fullPage: true });
      await ready({ width }); await shot("1-email");
      await next(); await expect.poll(() => pay().isEnabled(), { timeout: 20_000 }).toBe(true); await club!.page.waitForTimeout(800);
      await shot("2-before-pay"); out.push(`T64 HAND ${width} before Pay: ` + (await club!.page.locator("body").innerText()).replace(/\s+/g, " "));
      club!.side.trip = { method: "POST", path: /^\/subscription_schedules\/[^/]+$/ };
      club!.side.hold = 1500;
      await pay().click(); await club!.page.waitForTimeout(500); await shot("3-paying");
      expect(await seen("Try again")).toBe(true); await club!.page.waitForTimeout(500); await shot("4-try-again");
      out.push(`T64 HAND ${width}: ` + (await club!.page.locator("body").innerText()).replace(/\s+/g, " "));
      club!.side.hold = 0;
      await club!.page.getByRole("button", { name: "Try again" }).click();
      expect(await seen(THANKS)).toBe(true); await club!.page.waitForTimeout(500); await shot("5-thanks");
      tell("walk at " + width);
    }, 90_000);
  }
});
