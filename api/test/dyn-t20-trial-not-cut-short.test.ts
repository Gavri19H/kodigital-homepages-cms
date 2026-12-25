// Batch T20: a free trial isn't cut short by the plan that follows. Judged by one thing: what the card company charges,
// on which day and how much, over 120 days. The card company is a stand-in with its own clock (helpers/t20-card-company.ts).
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { CardCompany, DAY, unfold, WEEK, type Fields } from "./helpers/t20-card-company";
import { closeBrowser, openShop, THANKS, type Name, type Sent, type Shop } from "./helpers/t20-shop";

const DAYS = 120;
const line = (day: number, cents: number) => `day ${day} $${(cents / 100).toFixed(2)}`;
/** The first charge of the next plan and every 28 days after it, up to day 120. */
const fourWeekly = (from: number) => { const out: string[] = []; for (let day = from; day <= DAYS; day += 28) out.push(line(day, 2499)); return out; };

// What the card company was asked at c68ec6663 for a plan without trial days, recorded there by this same file.
const RECORD: Partial<Record<Name, string[]>> = {};

describe("the stand-in card company does what its public pages say", () => {
  const tariffs = [{ id: "one", cents: 699, weeks: 1 }, { id: "four", cents: 2499, weeks: 4 }];
  function bank(trialDays: number) {
    let now = 1_800_000_000;
    const start = now, company = new CardCompany(id => tariffs.find(row => row.id === id), () => now);
    const ask = (method: string, path: string, form = "", query = "") => company.request(method, path, unfold(new URLSearchParams(form)), unfold(new URLSearchParams(query)));
    const sub = ask("POST", "/subscriptions", `customer=c&items[0][price]=one${trialDays ? "&trial_period_days=" + trialDays : ""}`)[1].id as string;
    company.carded(company.subs[0]!, trialDays ? 0 : 699);
    const day = (n: number) => start + n * DAY;
    return { company, ask, sub, day, go: (n: number) => { now = day(n); },
      schedule: () => ask("POST", "/subscription_schedules", "from_subscription=" + sub)[1].id as string,
      charges: (until = 50) => { company.settle(day(until)); return company.charges.map(row => line((row.at - start) / DAY, row.cents)); } };
  }
  const first = (from: number, rest: string) => `phases[0][items][0][price]=one&phases[0][start_date]=${from}${rest}`;
  const next = "&phases[1][items][0][price]=four";

  it("a schedule from a subscription holds one phase, the trial; left alone it changes nothing", () => {
    const one = bank(7), id = one.schedule();
    expect(one.ask("GET", "/subscription_schedules/" + id)[1].phases).toMatchObject([{ start_date: one.day(0), end_date: one.day(7), trial_end: one.day(7) }]);
    expect(one.ask("GET", "/subscriptions/" + one.sub)[1]).toMatchObject({ status: "trialing", schedule: id });
    expect(one.ask("GET", "/subscriptions/" + one.sub, "", "expand[]=schedule")[1].schedule.phases).toHaveLength(1);
    expect(one.ask("POST", "/subscription_schedules", "from_subscription=" + one.sub)[0]).toBe(400);
    expect(one.charges(22)).toEqual([line(7, 699), line(14, 699), line(21, 699)]);
  });
  it("a trial that is passed again is kept", () => {
    const one = bank(7), id = one.schedule();
    expect(one.ask("POST", "/subscription_schedules/" + id, first(one.day(0), `&phases[0][end_date]=${one.day(14)}&phases[0][trial_end]=${one.day(7)}`) + next)[0]).toBe(200);
    expect(one.charges()).toEqual([line(7, 699), line(14, 2499), line(42, 2499)]);
  });
  it("a trial left out of the update is gone, and the charge comes at once", () => {
    const one = bank(7), id = one.schedule();
    one.go(1);
    expect(one.ask("POST", "/subscription_schedules/" + id, first(one.day(0), `&phases[0][end_date]=${one.day(7)}`) + next)[0]).toBe(200);
    expect(one.charges(6)).toEqual([line(1, 699)]);
  });
  it("a trial isn't carried into the next phase", () => {
    const one = bank(7), id = one.schedule();
    one.ask("POST", "/subscription_schedules/" + id, first(one.day(0), `&phases[0][end_date]=${one.day(3)}&phases[0][trial_end]=${one.day(3)}`) + next);
    expect(one.charges(30)).toEqual([line(3, 2499)]);
  });
  it("refuses a length beside an end, a trial_end outside its phase, phase_start with a trial, a setting beside from_subscription", () => {
    const one = bank(7);
    expect(one.ask("POST", "/subscription_schedules", `from_subscription=${one.sub}&end_behavior=release`)[0]).toBe(400);
    const id = one.schedule(), change = (rest: string) => one.ask("POST", "/subscription_schedules/" + id, first(one.day(0), rest))[0];
    expect(change(`&phases[0][end_date]=${one.day(7)}&phases[0][duration][interval]=week`)).toBe(400);
    expect(change(`&phases[0][duration][interval]=day&phases[0][trial_end]=${one.day(7)}`)).toBe(400);
    expect(change(`&phases[0][end_date]=${one.day(7)}&phases[0][trial_end]=${one.day(7)}&phases[0][billing_cycle_anchor]=phase_start`)).toBe(400);
    expect(one.charges(8)).toEqual([line(7, 699)]);
  });
  it("phase_start charges at once and ends the old plan", () => {
    const one = bank(0), id = one.schedule();
    one.ask("POST", "/subscription_schedules/" + id, first(one.day(0), `&phases[0][end_date]=${one.day(3)}`) + next + "&phases[1][billing_cycle_anchor]=phase_start&phases[1][proration_behavior]=none");
    expect(one.charges(32)).toEqual([line(0, 699), line(3, 2499), line(31, 2499)]);
  });
});

describe("T20.1 trial, first plan, next plan", () => {
  let shop: Shop | undefined;
  const report: string[] = [];
  // The shop keeps the console quiet while it is open, so the lines come after it.
  afterEach(async () => { await shop?.close(); shop = undefined; for (const text of report.splice(0)) console.log(text); }, 30_000);
  afterAll(closeBrowser, 30_000);

  const words = async () => (await shop!.page.evaluate(() => (globalThis as unknown as Fields).document.body.innerText as string)).replace(/\s+/g, " ").slice(0, 500);
  const again = () => shop!.page.getByRole("button", { name: /try again/i }).filter({ visible: true }).first();
  const thanked = () => shop!.page.getByText(THANKS).isVisible();

  /** Opens the checkout and presses Pay, once. */
  async function buy(name: Name, trialDays = 0, before?: (shop: Shop) => void) {
    shop = await openShop(name, trialDays);
    before?.(shop);
    const pay = shop.page.getByRole("button").filter({ visible: true }).filter({ hasNotText: /One week|Four weeks|Twelve weeks/ }).last();
    await expect.poll(async () => (await words()).includes("Test card") && await pay.isEnabled().catch(() => false), { timeout: 20_000, message: "the card form" }).toBe(true);
    await shop.page.waitForTimeout(500);
    await pay.click();
  }
  /** The buyer waits for the thank-you screen and presses 'Try again' where it is offered. */
  async function finish() {
    await expect.poll(async () => {
      if (await thanked()) return "thanked";
      if (await again().isVisible()) await again().click({ timeout: 2000 }).catch(() => {});
      return words();
    }, { timeout: 40_000, interval: 500, message: "the thank-you screen; asked: " + JSON.stringify(shop!.posts.slice(-6)) }).toBe("thanked");
  }
  /** 120 days go by: every charge, with its day counted from the purchase. */
  function charges(row: string) {
    const { side } = shop!, { cardCompany } = side;
    cardCompany.settle(side.paidAt + DAYS * DAY);
    const list = cardCompany.charges.map(one => line(Math.round((one.at - side.paidAt) / DAY * 100) / 100, one.cents));
    report.push(`T20 ROW ${row}: ${list.join(", ") || "no charge"} | schedules ${cardCompany.schedules.length}, subscriptions ${cardCompany.subs.length}` +
      (cardCompany.refused.length ? ` | refused: ${cardCompany.refused.join("; ")}` : ""));
    expect(side.paidAt, "the card went through").toBeGreaterThan(0);
    expect(cardCompany.beyond, "asked what the stand-in can't do: this case proves nothing").toEqual([]);
    expect(cardCompany.subs.filter(sub => sub.state === "running"), "one running subscription").toHaveLength(1);
    return list;
  }
  const ROW1 = [line(7, 699), ...fourWeekly(14)];

  it("row 1: plan A with 7 free days", async () => {
    await buy("A", 7);
    await finish();
    expect(charges("1")).toEqual(ROW1);
    expect(shop!.side.cardCompany.schedules).toHaveLength(1);
  }, 120_000);

  it("row 2: plan B with 3 free days", async () => {
    await buy("B", 3);
    await finish();
    expect(charges("2")).toEqual([line(3, 4999), ...fourWeekly(87)]);
    expect(shop!.side.cardCompany.schedules).toHaveLength(1);
  }, 120_000);

  it("row 3: the schedule is made, its update fails once, the page finishes again", async () => {
    await buy("A", 7, ({ side }) => { side.trip = { method: "POST", path: /^\/subscription_schedules\/[^/]+$/ }; });
    await finish();
    const { side, page } = shop!;
    // Thanked although the next plan was never set: then "finishes again" is the buyer loading the page once more.
    if (side.tripped && side.cardCompany.schedules[0]?.phases.length === 1) { await page.reload(); await page.waitForTimeout(8000); }
    const list = charges(`3 (failed once: ${side.tripped || "nothing, no such request came"})`);
    expect(side.tripped, "the update of the schedule failed once").not.toBe("");
    expect(list).toEqual(ROW1);
    expect(side.cardCompany.schedules).toHaveLength(1);
  }, 120_000);

  for (const who of ["page's requests", "card company"] as const) {
    it(`row 4: every finishing request fails for 20 hours (${who}), then 'Try again'`, async () => {
      await buy("A", 7, ({ side }) => { side.failAfterPay = who; });
      const { side, page } = shop!;
      await expect.poll(() => side.failed.length, { timeout: 20_000, message: "a finishing request that fails" }).toBeGreaterThan(0);
      await page.waitForTimeout(3000);
      await shop!.later(20 * 3_600_000);
      await expect.poll(async () => await thanked() || await again().isVisible() || words(), { timeout: 40_000, message: "'Try again' on the page" }).toBe(true);
      const early = await thanked();
      side.failing = undefined;
      if (!early) await again().click();
      await finish();
      const list = charges(`4 (${who}; ${side.failed.length} failed${early ? "; thanked while everything failed" : ""})`);
      expect(early, "thanked while every finishing request failed").toBe(false);
      expect(list).toEqual(ROW1);
      expect(side.cardCompany.schedules).toHaveLength(1);
    }, 150_000);
  }

  /** Every request as it was sent, with only what differs from visit to visit replaced: times as seconds from the purchase, made-up ids by number. */
  function plain(sent: Sent[], start: number) {
    const seen: string[] = [];
    return sent.map(one => `${one.line} | ${one.body} | key ${one.key || "none"} | version ${one.version || "none"}`
      .replace(/account\d+\.example/g, "account.example").replace(/((?:%3A|:))\d{4,5}(?=%2F|\/)/g, "$1<port>")
      .replace(/(?<!\d)1[789]\d{8}(?!\d)/g, at => `<start+${Number(at) - start}>`)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![0-9a-zA-Z])[0-9a-f]{16,}(?![0-9a-zA-Z])/g, id => {
        if (/^[01]0{10,}/.test(id)) return id;
        if (!seen.includes(id)) seen.push(id);
        return `<id${seen.indexOf(id) + 1}>`;
      }));
  }
  for (const [name, weeks, cents] of [["A", 1, 699], ["B", 12, 4999]] as const) {
    it(`row 5: plan ${name} without free days`, async () => {
      await buy(name);
      await finish();
      await shop!.page.waitForTimeout(1500);
      const { side } = shop!, asked = plain(side.sent, side.cardCompany.subs[0]!.start);
      const list = charges("5 plan " + name);
      if (!RECORD[name]) report.push(`T20 RECORD ${name} ${JSON.stringify(asked)}`);
      expect(list).toEqual([line(0, cents), ...fourWeekly(weeks * WEEK / DAY)]);
      expect(asked).toEqual(RECORD[name]);
    }, 120_000);
  }

  it("row 6: the 4-week plan with 7 free days and no next plan", async () => {
    await buy("four", 7);
    await finish();
    expect(charges("6")).toEqual(fourWeekly(7));
    expect(shop!.side.cardCompany.schedules).toHaveLength(0);
    expect(shop!.side.sent.filter(one => one.line.startsWith("POST /v1/subscription_schedules"))).toEqual([]);
  }, 120_000);
});
