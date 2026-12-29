import { vi } from "vitest";
import { EXTRA, openShop, type Setup, type Shop } from "./t07-checkout";
import * as fixture from "./x06-a2-sqlite";

export const pay = ".lg-dyn-pay-submit:visible", add = "[data-l9-add]:visible";
export const card = "[data-l9-plan]:visible";
export const amounts = (text: string) => text.match(/\$\d+\.\d\d/g) ?? [];
export const longName = (name: string) => (name + " with personal coaching and an individual consultation every week for the whole year").slice(0, 80);
type Mode = "special" | "feature_unlock" | "comparison" | "empty" | "excluded" | "timer";
export async function visit(width: number, mode: Mode, end = 0) {
  const app = mode === "special" || mode === "feature_unlock";
  const timer = mode === "timer", sale = mode === "excluded" || mode === "empty";
  const regular = timer ? { regular: 2499, first: 1999 } : { regular: 2499 };
  const options: Setup = {
    width, source: app ? "app_account" : "offer", typed: regular, charged: regular,
    otherCharged: { regular: 5999 },
    ...(timer ? { sale: { typed: 1249, off: 1250, endsAt: new Date(end).toISOString() } }
      : { addon: app ? { typed: 1999, charged: 2499 } : sale ? { typed: 999, charged: 999 } : { typed: 3000, charged: 3000 } }),
    ...(sale && { halfOff: { products: mode === "empty" ? [] : ["A"] } }),
    async before(page) {
      if (timer) await page.clock.install({ time: end - 180_000 });
    },
    async arrange({ ok, card, sqlite, side, quote }) {
      const path = "/dyn/l8/offers/" + card, doc = await ok("GET", path);
      const [first, second, extra] = doc.products;
      if (sale) {
        second.name = longName("Twelve weeks");
        doc.price_lists[0].items.push({ product: second.key, price_cents: 2999, provider_ref: doc.price_lists[0].items[0].provider_ref });
      } else if (timer) {
        first.name = longName("Four weeks");
        side.coupon("flash", 1500);
        doc.price_lists.push({ key: "flash", name: "Early", kind: "extra",
          items: [{ product: first.key, price_cents: 999, provider_ref: "flash" }] });
        const start = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = 'Choose your plan'").get() as { public_id: string };
        await ok("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
          v: 1, samples: {}, calcs: [], timers: [{ id: "t1", label: "Offer", start: start.public_id, seconds: 60 }],
        });
      } else {
        extra.name = longName(EXTRA);
        if (app) extra.addon_route = mode;
      }
      await ok("PUT", path, doc);
    },
  };
  // Same create hook as T416. Keep T07's dynamically assigned product keys.
  const call = fixture.call;
  const change = vi.spyOn(fixture, "call").mockImplementation((...args) => {
    if (args[1] === "POST" && args[2].endsWith("/sections")) {
      const body = args[3] as { section_name: string; content_json: { components: { props: { products: string[] } }[] } };
      const props = body.content_json.components[0]!.props;
      if (timer && body.section_name === "Choose your plan") Object.assign(props, { timed_list: { list: "flash", timer: "t1" } });
      if (body.section_name === "One more thing") Object.assign(props, {
        texts: { button: "Add for {{v:amount}}" }, dyn: { vars: { spans: { amount: { var: "ready:addon_amount", format: "money" } } } },
        ...(mode === "comparison" && { items: { [props.products[0]!]: { compare_at_cents: 4800 } } }),
      });
    }
    return call(...args);
  });
  return openShop(options).finally(() => change.mockRestore());
}

export async function extraPage({ page }: Shop) {
  await page.locator(pay).click();
  await page.locator(add).waitFor();
  await page.locator(card).filter({ hasText: EXTRA }).first().waitFor();
}
