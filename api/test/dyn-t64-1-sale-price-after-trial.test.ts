// Batch T64.1: the sale price stands on the first bill after a free trial. Judged by the bills in the card company's
// records from day 0 (the subscription is made) to day 45. The card company is a stand-in: helpers/t20-card-company.ts.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { reads } from "./helpers/reads-first";
import { closeBrowser, COUPON, openClub, THANKS, type Club, type Sold } from "./helpers/dyn-t64-club";
import { CardCompany, DAY, unfold, type Coupon, type Money } from "./helpers/t20-card-company";

const DAYS = 45;
const bill = (day: number, cents: number, currency = "usd") => `day ${day} ${currency.toUpperCase()} ${(cents / 100).toFixed(2)}`;
const bills = (charges: Money[], start: number) => charges.map(one => bill(Math.round((one.at - start) / DAY * 100) / 100, one.cents, one.currency));

describe("the stand-in card company does with discounts what its public pages say", () => {
  function bank(trialDays: number, form = `&discounts[0][coupon]=${COUPON}`) {
    const start = 1_800_000_000, coupon: Coupon = { cents: 200, products: ["prod_one"], uses: 0 };
    const tariffs = [{ id: "one", cents: 699, weeks: 1 }, { id: "four", cents: 2499, weeks: 4 }];
    const company = new CardCompany(id => tariffs.find(row => row.id === id), () => start, new Map([[COUPON, coupon]]));
    const ask = (method: string, path: string, text = "") => company.request(method, path, unfold(new URLSearchParams(text)));
    ask("POST", "/subscriptions", `customer=c&items[0][price]=one${trialDays ? "&trial_period_days=" + trialDays : ""}${form}`);
    const sub = company.subs[0]!;
    company.carded(sub, sub.paid);
    const schedule = () => ask("POST", "/subscription_schedules", "from_subscription=" + sub.id)[1];
    // Two phases: the free days, if any, and one week of the first plan; then four weeks at a time.
    const change = (id: string, discount: string) => ask("POST", "/subscription_schedules/" + id, `phases[0][items][0][price]=one&phases[0][start_date]=${start}&phases[0][end_date]=${start + (trialDays + 7) * DAY}` +
      (trialDays ? `&phases[0][trial_end]=${start + 7 * DAY}` : "") + `${discount}&phases[1][items][0][price]=four`);
    return { company, coupon, sub, schedule, change, bills: () => { company.settle(start + DAYS * DAY); return bills(company.charges, start); } };
  }

  it("left alone, the coupon takes its amount off every bill of its own plan", () => {
    const one = bank(7);
    expect(one.bills()).toEqual([7, 14, 21, 28, 35, 42].map(day => bill(day, 499)));
    expect(bank(0, "").bills()).toEqual([0, 7, 14, 21, 28, 35, 42].map(day => bill(day, 699)));
    expect(one.coupon.uses).toBe(1);
  });
  it("a phase replaced without its discount loses it at once", () => {
    const one = bank(7), made = one.schedule(), id = made.phases[0].discounts[0].discount;
    expect(id).toMatch(/^di_/);
    expect(one.company.showSub(one.sub, []).discounts, "the schedule copies the subscription's own discount").toEqual([id]);
    expect(one.change(made.id, "")[0]).toBe(200);
    expect(one.company.showSub(one.sub, []).discounts).toEqual([]);
    // What was left out is gone: it can't be named again.
    expect(one.change(made.id, `&phases[0][discounts][0][discount]=${id}`)[0]).toBe(400);
    expect(one.bills()).toEqual([bill(7, 699), bill(14, 2499), bill(42, 2499)]);
  });
  it("a phase that names its discount keeps it, and the coupon takes nothing off another plan", () => {
    const one = bank(7), made = one.schedule(), named = `[discounts][0][discount]=${made.phases[0].discounts[0].discount}`;
    expect(one.change(made.id, `&phases[0]${named}&phases[1]${named}`)[0]).toBe(200);
    expect(one.bills()).toEqual([bill(7, 499), bill(14, 2499), bill(42, 2499)]);
    expect(one.coupon.uses).toBe(1);
  });
  it("a phase that names the coupon has the same bills, by another use of the coupon", () => {
    const one = bank(7), made = one.schedule();
    expect(one.change(made.id, `&phases[0][discounts][0][coupon]=${COUPON}`)[0]).toBe(200);
    expect(one.bills()).toEqual([bill(7, 499), bill(14, 2499), bill(42, 2499)]);
    expect(one.coupon.uses).toBe(2);
  });
  it("without a trial the first bill falls on day 0, and a discount left out later doesn't touch it", () => {
    const one = bank(0), made = one.schedule();
    expect(one.change(made.id, "")[0]).toBe(200);
    expect(one.bills()).toEqual([bill(0, 499), bill(7, 2499), bill(35, 2499)]);
  });
});

describe("T64.1 one week before four", () => {
  let club: Club | undefined;
  const report: string[] = [], uses = new Map<string, number>();
  afterEach(async () => { await club?.close(); club = undefined; });
  afterAll(async () => { await closeBrowser(); process.stdout.write("\n" + report.join("\n") + "\n"); });

  const TEXT = "7 days free, then $4.99 for one week, then $24.99 every four weeks.";
  const thanks = () => club!.page.getByText(THANKS);
  const again = () => club!.page.getByRole("button", { name: "Try again" });
  const words = async () => (await club!.page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400);

  /** Email, Continue, and Pay is ready to press. */
  async function toPay(amount: string, sold: Partial<Sold> = {}) {
    club = await openClub({ spring: true, trialDays: 7, text: TEXT, ...sold });
    const { page, email } = club;
    await page.getByRole("textbox").fill(email);
    await page.getByRole("button", { name: "Continue" }).click();
    const pay = page.getByRole("button", { name: /^Pay\b/ });
    await expect.poll(async () => await pay.isVisible() ? await pay.innerText() : words(), { timeout: 20_000, message: "the Pay button" }).toContain(amount);
    await expect.poll(() => pay.isEnabled(), { message: "Pay can be pressed" }).toBe(true);
    expect(await words()).toContain(sold.text ?? TEXT);
    await reads(page);
    return pay;
  }
  const landed = (what: () => Promise<boolean>, message: string) => expect.poll(async () => await what() || words(), { timeout: 30_000, message }).toBe(true);

  /** Thanks came; then the card company's clock runs to day 45. */
  async function judge(row: string, wanted: string[], sale = true) {
    const { side, posts } = club!, { cardCompany } = side;
    let came = true;
    await landed(() => thanks().isVisible(), "Thanks").catch(() => { came = false; });
    const start = cardCompany.subs[0]?.start ?? 0;
    cardCompany.settle(start + DAYS * DAY);
    const list = bills(cardCompany.charges, start);
    const updates = side.sent.filter(one => /^POST \/v1\/subscription_schedules\//.test(one.line));
    report.push(`T64 ROW ${row}: ${list.join(", ") || "no bill"} | Thanks ${came ? "came" : "did NOT come: " + await words()} | subscriptions ${cardCompany.subs.length}, schedules ${cardCompany.schedules.length}, coupon uses ${side.spring.uses}` +
      ` | schedule updates ${updates.map(one => one.status).join(",") || "none"}, their keys ${[...new Set(updates.map(one => one.key || "none"))].join(",") || "none"}` +
      (cardCompany.refused.length ? ` | refused: ${cardCompany.refused.join("; ")}` : "") + (came ? "" : ` | posts: ${posts.slice(-4).join(" || ")}`));
    expect(cardCompany.beyond, "asked what the stand-in can't do: this case proves nothing").toEqual([]);
    expect(side.unknown, "asked for something nobody here knows").toEqual([]);
    if (sale) uses.set(row, side.spring.uses); else expect(side.spring.uses, "no sale, no coupon").toBe(0);
    expect(list).toEqual(wanted);
    expect(cardCompany.subs, "one subscription").toHaveLength(1);
    expect(cardCompany.subs[0]!.state).toBe("running");
    expect(cardCompany.schedules, "one schedule").toHaveLength(1);
    expect(came, "Thanks").toBe(true);
  }
  const ROW1 = [bill(7, 499), bill(14, 2499), bill(42, 2499)];
  const UPDATE = /^\/subscription_schedules\/[^/]+$/;

  it("row 1: Pay $0.00", async () => {
    await (await toPay("$0.00")).click();
    await judge("1", ROW1);
  }, 120_000);

  it("row 2: a double-click on Pay while the first submission is pending", async () => {
    const pay = await toPay("$0.00"), { page, side } = club!;
    side.hold = 1500;
    const middle = async () => { const box = (await pay.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };
    await page.mouse.dblclick(...await middle());
    // "Processing" moves the button down: press it again where it stands now, so that a press surely meets it.
    await page.waitForTimeout(80);
    const at = await middle();
    expect(await page.evaluate(`document.elementFromPoint(${at})?.closest("button")?.textContent`), "the press meets Pay").toMatch(/^Pay/);
    await page.mouse.click(...at);
    expect(side.paidAt, "the first submission was still pending at the second press").toBe(0);
    expect(await thanks().isVisible()).toBe(false);
    await judge("2", ROW1);
  }, 120_000);

  it("row 3: the first schedule update fails before taking effect, then 'Try again'", async () => {
    const pay = await toPay("$0.00"), { side } = club!;
    side.trip = { method: "POST", path: UPDATE };
    await pay.click();
    await landed(async () => await again().isVisible() || await thanks().isVisible(), "'Try again'");
    expect(side.tripped, "the first schedule update failed").toMatch(/^POST /);
    const shown = await again().isVisible();
    if (shown) await again().click();
    await judge(`3 ('Try again' ${shown ? "pressed" : "never shown"})`, ROW1);
    expect(shown, "'Try again' was there to press").toBe(true);
  }, 120_000);

  it("row 4: the first schedule update succeeds, its reply stops halfway, then a reload at 'Try again'", async () => {
    const pay = await toPay("$0.00"), { side, page } = club!;
    side.cut = /^POST \/v1\/subscription_schedules\/[^/]+$/;
    await pay.click();
    await landed(async () => await again().isVisible() || await thanks().isVisible(), "'Try again'");
    expect(side.cutAt, "the first schedule update's reply was cut").toMatch(/^POST /);
    expect(side.cardCompany.schedules[0]!.phases.length, "and the update had taken effect").toBeGreaterThan(1);
    const shown = await again().isVisible();
    await page.reload();
    await landed(async () => await again().isVisible() || await thanks().isVisible(), "the page after the reload");
    const pressed = !await thanks().isVisible();
    if (pressed) await again().click();
    await judge(`4 ('Try again' ${shown ? "shown" : "never shown"}; after the reload ${pressed ? "pressed once more" : "Thanks by itself"})`, ROW1);
    expect(shown, "'Try again' was there at the reload").toBe(true);
  }, 120_000);

  it("row 5: without Spring", async () => {
    await (await toPay("$0.00", { spring: false, text: TEXT.replace("$4.99", "$6.99") })).click();
    await judge("5", [bill(7, 699), bill(14, 2499), bill(42, 2499)], false);
  }, 120_000);

  it("row 6: Spring without free days, Pay $4.99", async () => {
    await (await toPay("$4.99", { trialDays: 0, text: TEXT.replace("7 days free, then", "Today") })).click();
    await judge("6", [bill(0, 499), bill(7, 2499), bill(35, 2499)]);
  }, 120_000);

  // Beside the page's rows: the coupon of the page takes nothing off B by itself, so only one without a limit shows whether the discount goes on.
  it("with a coupon for every product the next plan is still billed in full", async () => {
    await (await toPay("$0.00", { couponOff: ["prod_A", "prod_B"] })).click();
    await judge("beside, a coupon for every product", ROW1);
  }, 120_000);

  // Beside the page's rows: a coupon may be limited in uses, so a buyer spends one and not two.
  it("each buyer used the coupon once", () => {
    report.push("T64 COUPON USES: " + [...uses].map(([row, count]) => `row ${row.slice(0, 1)}: ${count}`).join(", "));
    expect([...uses.values()]).toEqual([1, 1, 1, 1, 1, 1]);
  });
});
