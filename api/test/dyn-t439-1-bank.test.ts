// T85.1/2: the registered job, the buyer's own return address and independent windows.
import { afterAll, afterEach, describe, it } from "vitest";
import { closeBrowser, done, HOUR, openClub, THANKS, type Club, type Window } from "./helpers/dyn-t85-club";
import { check, widths } from "./helpers/dyn-t439-check";

let club: Club | undefined;
afterEach(async () => { const c = club; club = undefined; await c?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

async function bank(width: number) {
  const c = club = await openClub({ width });
  const buyer = await c.toBank();
  await c.quiet();
  const address = c.decide(buyer.payment);
  async function back(w: Window = buyer) {
    // Isolate attempt age in this in-memory fixture only. Keep the bank and schedule clock advanced.
    c.db.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = ? WHERE provider = 'stripe' AND kind = 'plan'")
      .run(new Date().toISOString().slice(0, 19).replace("T", " "));
    await c.setClock(w);
    await w.page.goto(address);
    await c.quiet();
    return w.page.getByText(THANKS, { exact: true }).first().isVisible();
  }
  const pixels = () => c.windows.flatMap(w => w.copies).filter(e => e.name === "Purchase");
  return { c, buyer, back, pixels };
}

describe("piece 1", () => {
  for (const width of widths) {
    it(`T439.1-2 S0:RETURN-PIXEL-AGAIN ${width}`, async () => {
      const { c, back, pixels } = await bank(width);
      const thanks = [await back()];
      const counts = () => [pixels().length, c.counts().purchases.length];
      const visits = [counts()];
      for (const hours of [1, 49]) {
        c.forward(hours * HOUR);
        thanks.push(await back(await c.open()));
        visits.push(counts());
      }
      check("Pay $6.99 then reopen the successful return in fresh browsers at 1h and 50h", [
        [thanks.every(Boolean), thanks, "Thanks on every return"],
        [visits.every(([n]) => n === 1), visits, "one browser Purchase in total (first column)"],
        [visits.every(([, n]) => n === 1), visits, "one server Purchase in total (second column)"],
      ]);
    }, 120_000);

    it(`T439.3-12 S0:RENEWAL-CHANGED-AT-BANK ${width}`, async () => {
      const { c, back } = await bank(width);
      const change = c.db.prepare("UPDATE leadgen_dyn_products SET provider_ref='price_replacement' WHERE provider_ref='price_four'").run();
      const thanks = await back();
      check("Pay One, change Four's reference at the bank, return", [
        [Number(change.changes) === 1, change.changes, "one changed renewal reference"],
        [thanks && !done(c).length, [thanks, c.counts(), c.side.sent.filter(s => s.line.includes("subscription_schedules/")).map(s => s.body)], "Thanks, price_four from day 7 and one paid purchase"],
      ]);
    }, 120_000);

    it(`T439.1-6 S0:REFUNDED-FIRST-PAYMENT ${width}`, async () => {
      const { c, buyer, back, pixels } = await bank(width);
      // A refund does not undo invoice.amount_paid or change the succeeded intent.
      const charge = { id: "ch_returned", object: "charge", payment_intent: buyer.payment,
        paid: true, status: "succeeded", refunded: true, amount: 699, amount_refunded: 699, currency: "usd" };
      const original = c.side.answer.bind(c.side);
      c.side.answer = async request => {
        const path = new URL(request.url).pathname;
        if (path === "/v1/charges/ch_returned") return Response.json(charge);
        if (path === "/v1/charges") return Response.json({ object: "list", data: [charge], has_more: false });
        return original(request);
      };
      const first = (c.side as unknown as { firsts: Map<unknown, Record<string, unknown>> }).firsts.values().next().value!;
      first.latest_charge = charge;
      await buyer.context.close();
      await c.runTo(1);
      const job = c.counts();
      await back(await c.open());
      const end = c.counts();
      check("Refund the first $6.99, run finish-paid, then open the bank return", [
        [job.charges.length === 1 && !job.schedules.length && !job.purchases.length, job, "one refunded charge, no job schedule or server Purchase"],
        [!end.schedules.length && !end.purchases.length && !pixels().length, [end, pixels()], "no follow-up plan or Purchase on either channel"],
      ]);
    }, 120_000);
  }
});

describe("piece 2", () => {
  for (const width of widths) for (const released of [false, true]) {
    const key = released ? "T439.3-11 S0:TRIAL-SCHEDULE-RELEASED" : "T439.1-3 S0:FINISH-AFTER-A-DAY";
    it(`${key} ${width}`, async () => {
      const { c, buyer, back } = await bank(width);
      const { side } = c;
      side.failing = "the schedule's update";
      await back();
      const failed = side.failed.length;
      side.failing = undefined;
      const hours = released ? 8 * 24 : 25;
      c.forward(hours * HOUR);
      side.settle();
      const state = side.cardCompany.schedules[0]?.status;
      await back();
      const retry = buyer.page.getByRole("button", { name: /^(try again|retry|check again)/i }).first();
      if (await retry.isVisible()) { await retry.click(); await c.quiet(); }
      const thanks = await buyer.page.getByText(THANKS, { exact: true }).first().isVisible();
      const replies = buyer.asked.filter(r => r.path.includes("finalize")).map(r => [r.status, r.reply?.slice(0, 95)]);
      c.forward(35 * 24 * HOUR);
      const charges = c.counts().charges;
      check(`Pay One, interrupt schedule update, return and retry after ${hours} hours`, [
        [failed > 0 && (!released || state === "released"), [failed, state], released ? "a released single phase" : "an interrupted update"],
        [thanks, replies.slice(-2), "Thanks for the original buyer"],
        [charges.at(-1)?.startsWith("2499 ") === true && (released || charges[1] === "2499 usd day 7"), charges, "Four at $24.99 every four weeks after recovery"],
      ]);
    }, 120_000);
  }
});
