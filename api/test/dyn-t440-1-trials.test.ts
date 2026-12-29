import { afterAll, describe, it, vi } from "vitest";
import { closeBrowser, openShop, TRIAL_DAYS } from "./helpers/dyn-t48-shop";
import * as fixture from "./helpers/x06-a2-sqlite";
import { longName } from "./helpers/dyn-t440-shop";
import { check, checkoutView } from "./helpers/dyn-t440-screen";

afterAll(closeBrowser);

function longest(args: Parameters<typeof fixture.call>) {
  if (args[1] !== "POST" || !args[2].endsWith("/sections")) return;
  const section = args[3] as { content_json: { components: { type: string; props: { products: string[] } }[] } };
  for (const part of section.content_json.components) if (part.type === "Checkout") {
    Object.assign(part.props, { items: { [part.props.products[0]!]: { name: longName("Membership") } } });
  }
}

describe("piece 2", () => {
  for (const width of [390, 1280]) {
    it(`T440.1-7 S0:TRIAL-COUPON-FOREVER ${width}`, async () => {
      // T416's fixture hook changes only the editor input to T48, before the real offer is stored.
      const call = fixture.call;
      const change = vi.spyOn(fixture, "call").mockImplementation((...args) => {
        longest(args);
        if (args[1] === "POST" && args[2].endsWith("/dyn/l8/offers")) {
          Object.assign(args[3] as object, { price_lists: [{ key: "new_9", name: "Members", kind: "sale",
            items: [{ product: "new_2", price_cents: 1999, provider_ref: "members" }] }] });
        }
        return call(...args);
      });
      const shop = await openShop({ width, plans: ["T"], before(side) {
        side.saleCoupon("members", { valid: true, duration: "forever", duration_in_months: null, currency: "usd",
          amount_off: 500, percent_off: null });
      } }).finally(() => change.mockRestore());
      try {
        await shop.payable();
        await checkoutView(shop.page, "T440-7-" + width);
        await shop.press();
        const subs = shop.side.sent.filter(s => s.line === "POST /v1/subscriptions" && s.status === 200);
        check("Pay $0, trial days", shop.side.trialDays(), [TRIAL_DAYS]);
        check("Pay $0, bill the actual $29.99 plan less $5 forever", subs.map(({ form }) =>
          [form["items[0][price]"], form["discounts[0][coupon]"] ?? form.coupon]), [["price_t48_T", "members"]]);
        check("Open trial, all payable renewal lines", [...new Set(shop.moments.filter(m => m.payable).map(m => m.line))],
          ["Renews at $24.99 every 4 weeks"]);
        check("Start free trial, immediate charges", shop.side.charges, []);
      } finally { await shop.close(); }
    }, 60_000);

    it(`T440.1-8 S0:TRIAL-FIRST-PRICE-COUPON ${width}`, async () => {
      const call = fixture.call;
      const change = vi.spyOn(fixture, "call").mockImplementation((...args) => {
        longest(args);
        return call(...args);
      });
      const shop = await openShop({ width, plans: ["F"] }).finally(() => change.mockRestore());
      try {
        const now = await shop.payable();
        check("Open trial, recurring price after introductory bill", now.line, "Renews at $29.99 every 4 weeks");
        await checkoutView(shop.page, "T440-8-" + width);
        await shop.press();
        check("Start free trial, days", shop.side.trialDays(), [TRIAL_DAYS]);
        check("Start free trial, immediate charges", shop.side.charges, []);
        const posts = shop.side.sent.filter(s => s.status === 200);
        const coupons = posts.filter(s => s.line === "POST /v1/coupons");
        check("Pay, first bill from $29.99 less one introductory discount", coupons.map(({ form }) =>
          [form.duration, form.currency, 2999 - Number(form.amount_off)]), [["once", "usd", 1299]]);
        check("Pay, subscription using the introductory coupon", posts.filter(s => s.line === "POST /v1/subscriptions")
          .map(({ form }) => [form["items[0][price]"], !!(form["discounts[0][coupon]"] ?? form.coupon)]), [["price_t48_F", true]]);
      } finally { await shop.close(); }
    }, 60_000);
  }
});
