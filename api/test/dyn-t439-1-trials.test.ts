// T20's schedule clock and T48's observations of every change to the checkout.
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as t20 from "./helpers/t20-shop";
import * as t48 from "./helpers/dyn-t48-shop";
import { check, widths } from "./helpers/dyn-t439-check";

let shop: t20.Shop | t48.Shop | undefined;
afterEach(async () => { const last = shop; shop = undefined; await last?.close(); }, 30_000);
afterAll(async () => { await t20.closeBrowser(); await t48.closeBrowser(); }, 30_000);
async function trial(width: number) {
  const s = shop = await t20.openShop("A", 7);
  await s.page.setViewportSize({ width, height: 900 });
  const pay = s.page.locator(".lg-dyn-pay-submit:visible:enabled");
  await s.page.getByText("Test card").first().waitFor();
  await pay.waitFor();
  const thanked = () => s.page.getByText(t20.THANKS).isVisible();
  const retry = s.page.getByRole("button", { name: /try again|retry/i }).first();
  return { ...s, pay, thanked, retry };
}

describe("piece 3", () => {
  for (const width of widths) {
    it(`T439.1-4 S0:TRIAL-STAMP-ALERT ${width}`, async () => {
      const s = await trial(width);
      await s.pay.click();
      await s.page.getByText(t20.THANKS).waitFor();
      const warnings = vi.mocked(console.warn).mock.calls.flat().map(String);
      check("Start seven free days and reach Thanks with a saved card", [
        [!!s.side.cardCompany.subs[0]?.card && !s.side.cardCompany.charges.length, s.side.cardCompany.charges, "setup only"],
        [!warnings.some(w => w.includes("ANALYTICS_STAMP_FAILED")), warnings, "no payment stamp warning"],
      ]);
    }, 120_000);

    it(`T439.1-8 S0:FREE-START-NO-CARD ${width}`, async () => {
      const s = await trial(width);
      const original = s.side.browser.bind(s.side);
      let lost = 0;
      s.side.browser = (operation, secret, wallet) => {
        if (operation === "read") return original(operation, secret, wallet);
        lost++;
        return { error: { type: "api_connection_error", code: "connection_error", message: "Connection lost" } };
      };
      const events: string[] = [];
      s.page.on("request", r => { if (r.url().includes("/dyn/events")) events.push(r.postData() ?? ""); });
      await s.pay.click();
      await s.page.waitForTimeout(3000);
      const words = await s.page.locator("body").innerText();
      const confirmed = s.posts.filter(line => /finalize 200/.test(line));
      check("Start trial, lose the connection before the card is stored", [
        [lost > 0 && s.side.cardCompany.subs[0]?.card === false, lost, "setup interrupted without a stored card"],
        [!await s.thanked() && !confirmed.length && !events.some(e => e.includes('"purchase"')), [words, confirmed], "no receipt, Thanks or Purchase"],
        [/try again|retry|check (your|the)|another card/i.test(words), words, "a recovery instruction"],
      ]);
    }, 120_000);

    it(`T439.3-13 S0:OPEN-BALANCE-TRIAL ${width}`, async () => {
      const s = await trial(width);
      // T34's $5 balance on T20's setup invoice. Total excludes the old debt.
      let changed = 0;
      const answer = s.side.answer.bind(s.side);
      s.side.answer = async req => {
        const response = await answer(req);
        if (!response.ok || req.method !== "POST" || !req.url.endsWith("/v1/subscriptions")) return response;
        const row = await response.json() as { latest_invoice: { total: number; amount_due: number } };
        if (row.latest_invoice.total === 0) {
          Object.assign(row.latest_invoice, { amount_due: 500, starting_balance: 500, amount_remaining: 500, paid: false, status: "open" });
          changed++;
        }
        return Response.json(row);
      };
      await s.pay.click();
      await s.page.waitForTimeout(3000);
      const words = await s.page.locator("body").innerText();
      check("Start $0 trial with $5 still due on its invoice", [
        [changed > 0, changed, "a zero subtotal and $5 due"],
        [!s.side.confirmations && !await s.thanked() && /try again|retry|unable|couldn.t|failed|\$5\.00/i.test(words),
          [s.side.confirmations, words], "refuse inconsistent total before confirmation and tell the buyer"],
      ]);
    }, 120_000);
  }
});

describe("piece 4", () => {
  for (const width of widths) {
    it(`T439.1-7 S0:LATE-FINISH-VALUE ${width}`, async () => {
      const s = await trial(width);
      s.side.failAfterPay = "card company";
      await s.pay.click();
      await expect.poll(() => s.side.failed.length, { timeout: 20_000 }).toBeGreaterThan(0);
      await s.page.waitForTimeout(3000);
      await s.later(8 * 86_400_000);
      s.side.failing = undefined;
      s.side.cardCompany.settle();
      const sub = s.side.cardCompany.subs[0]!;
      const first = { id: "in_" + sub.id, object: "invoice", billing_reason: "subscription_create", currency: "usd",
        subscription: sub.id, created: sub.start, amount_due: 0, amount_paid: 0, total: 0, status: "paid", paid: true,
        payments: { object: "list", has_more: false, data: [] } };
      const answer = s.side.answer.bind(s.side);
      s.side.answer = async req => {
        const url = new URL(req.url);
        if (url.pathname === "/v1/invoices/" + first.id) return Response.json(first);
        if (url.pathname === "/v1/invoices" && url.searchParams.get("subscription") === sub.id)
          return Response.json({ object: "list", has_more: false, data: [first] });
        return answer(req);
      };
      if (await s.retry.isVisible()) await s.retry.click();
      await s.page.waitForTimeout(3000);
      const receipt = s.posts.filter(p => /finalize 200/.test(p)).at(-1) ?? "";
      check("Retry the $0 setup on day eight after the $6.99 renewal", [
        [s.side.cardCompany.charges[0]?.cents === 699, s.side.cardCompany.charges, "$6.99 actually renewed"],
        [await s.thanked() && /"amountCents":0\b/.test(receipt), receipt || s.posts.slice(-2), "Thanks with a $0 original receipt"],
      ]);
    }, 120_000);
  }
});

describe("piece 5", () => {
  for (const width of widths) describe(`trial plans at ${width}`, () => {
    let journey: Promise<{ initial: t48.Moment; picked: t48.Moment; history: t48.Moment[] }> | undefined;
    async function visit() {
      const s = await t48.openShop({ width, plans: ["T", "E"], typedT: 2999 });
      try {
        const initial = await s.payable(0, "T");
        const picked = await s.payable(await s.pick("E"), "E");
        const line = (await s.page.locator("[data-l9-renewal]:visible").allInnerTexts()).join(" ");
        return { initial, picked: { ...picked, line: line || picked.line }, history: [...s.moments] };
      } finally { await s.close(); }
    }
    const read = () => journey ??= visit();
    it(`T439.5-20 S0:TRIAL-WORDS ${width}`, async () => {
      const { initial, picked, history } = await read();
      const stale = history.filter(m => m.text.includes("Morning plan") && m.text.includes("$29.99") && !m.text.includes("$0.00"));
      check("Open Morning and Starter, then choose Starter", [
        [initial.text.filter(t => t.includes("$0.00")).length >= 2 && !stale.length, stale[0]?.text ?? initial.text, "$0 today on both plans even while loading"],
        ...[initial, picked].map((m): [boolean, unknown, string] => {
          const words = m.text.join(" ");
          return [!/(confirm this amount|pay\s*\$0\.00)/i.test(words) && /trial|free/i.test(words) && words.includes("$0.00"), m.text, "start a free trial with $0 due today"];
        }),
      ]);
    }, 120_000);
    it(`T439.5-21 S0:PLAN-LINE ${width}`, async () => {
      const { picked } = await read();
      check("Choose Starter and read the line below it", [
        [/(7 days?|7-day|one week|1 week)/i.test(picked.line) && /free|trial|\$0\.00/i.test(picked.line)
          && /\$6\.99.*(week|7 days).*\$34\.99.*4 weeks/i.test(picked.line),
        picked.line, "7 free days, $6.99 for a week, then $34.99 every 4 weeks"],
      ]);
    }, 120_000);
    it(`T439.5-22 S0:TOTAL-CONFIRM-UNCHANGED ${width}`, async () => {
      const { initial, history } = await read();
      const prompt = history.flatMap(m => m.text).find(t => /confirm this amount|your total is now/i.test(t));
      check("Open a seven-day trial with an unchanged zero total", [
        [initial.payable && !prompt, prompt ?? initial.text, "trial available without a changed-total prompt"],
      ]);
    }, 120_000);
  });
});
