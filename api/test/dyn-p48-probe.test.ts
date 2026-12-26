import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { closeBrowser, openTill, type Order, type Till } from "./helpers/dyn-t21-till";
import { publishChecks } from "./helpers/publish-checks";
const g = globalThis as any; // eslint-disable-line
const R = "Renews at $29.99 every 4 weeks", N = "Renews at $24.99 every 4 weeks";
let till: Till | undefined;
beforeEach(() => { g.P48 = { noFirst: true }; });
afterEach(async () => { await till?.close(); till = undefined; g.P48 = undefined; });
afterAll(closeBrowser);
const open = async (order: Order) => (till = await openTill(order));
const lines = (t: Till) => [...new Set(t.moments.filter(m => m.payable).map(m => m.line))];
const reads = (t: Till) => t.side.calls.filter(c => /prices\//.test(c));
function tell(name: string, t: Till) {
  process.stdout.write(`\nP48 ${name} | lines ${JSON.stringify(lines(t))} | crossed ${JSON.stringify([...new Set(t.moments.filter(m => m.payable).map(m => m.crossed.join()))])} | prepares ${t.preparations()} | reads ${JSON.stringify(reads(t))} | charges ${JSON.stringify(t.side.charges)}\n`);
}
const M = 180_000;
for (const [name, order] of Object.entries({ "1 one": {}, "4 apart": { apart: true }, "4 section": { apart: "section" }, "7 app": { source: "app_account" } }) as [string, Partial<Order>][])
  it(`row ${name}: T, E, T, then Pay`, async () => {
    const t = await open({ picked: "A", ...order });
    try {
      await t.firstPayable();
      await t.pick("B"); await t.pick("A");
      expect(lines(t)).toEqual([R]);
      const n = t.preparations(); await t.untouched(); expect(t.preparations()).toBe(n); expect(n).toBeLessThanOrEqual(4);
      expect(await t.press()).toBe("bought");
      expect(await t.laterCharge()).toEqual({ cents: 2999, currency: "usd", weeks: 4 });
      expect(t.side.charges.filter(c => c.cents)).toEqual([]);
    } finally { tell(name, t); }
  }, M);
it("row 3: F without the line", async () => {
  g.P48 = {};
  const t = await open({ picked: "A", line: false });
  try { const m = await t.firstPayable(); expect(m.crossed.join()).toContain("$29.99"); expect(m.text.join()).not.toContain("24.99"); } finally { tell("3", t); }
}, M);
for (const renewal of ["fails", "silent"] as const) it("row 5: " + renewal, async () => {
  const t = await open({ picked: "A", renewal });
  try {
    await t.until("try again or pay", m => m.tryAgain || m.payable);
    expect(lines(t)).toEqual([]);
    t.readableAgain(); await t.tryAgain();
    expect(lines(t)).toEqual([R]);
  } finally { tell("5 " + renewal, t); }
}, M);
it("row 6: no line, unreadable", async () => {
  const t = await open({ picked: "A", line: false, renewal: "fails" });
  try { await t.firstPayable(); expect(await t.press()).toBe("bought"); expect(reads(t)).toEqual([]); } finally { tell("6", t); }
}, M);
it("row 8: typed is real", async () => {
  const t = await open({ picked: "A", typed: 2999 });
  try { const m = await t.firstPayable(); process.stdout.write("\nP48TEXT " + JSON.stringify(m.text) + "\n"); expect(lines(t)).toEqual([R]); expect(await t.press()).toBe("bought"); } finally { tell("8", t); }
}, M);
const p = publishChecks();
it("split levels: draft, live, paused", async () => {
  const offers = [await p.offer("Club"), await p.offer("Pass")];
  const auction = await p.save("POST", "/auctions", { quote_id: p.quote.id, auction_name: "Plans split", auction_type: "static" }, 201);
  await p.save("PUT", `/dyn/l8/auctions/${auction.public_id}/members`, { members: offers.map(o => ({ offer: o.id, share: 50 })) });
  const plans = await p.section("Plans", [{ type: "Checkout", question_id: "pay", props: { source: { auction: auction.public_id } } }]);
  await p.place([plans]);
  const level = async () => (await p.rows("checkout_not_connected")).map((r: any) => r.severity).join(); // eslint-disable-line
  const seen: string[] = [await level()];
  const site = p.sqlite.prepare("SELECT site_id FROM sites LIMIT 1").get() as { site_id: string };
  p.sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, 'p48')").run(site.site_id, p.quote.id);
  seen.push(await level());
  p.sqlite.prepare("UPDATE leadgen_site_quotes SET enabled = 0, updated_at = '2099-01-01 00:00:00'").run();
  seen.push(await level());
  for (const name of ["stripe_secret_key", "stripe_publishable_key"]) p.sqlite.prepare("INSERT INTO leadgen_dyn_vault (owner_kind, owner_id, key_name, cipher, key_id) VALUES ('product_offer', ?, ?, 'sealed', 'k1')").run(offers[0].id, name);
  seen.push(await level());
  process.stdout.write("\nP48 levels " + JSON.stringify(seen) + "\n");
  expect(seen).toEqual(["error,error", "warning,warning", "error,error", "warning"]);
});
