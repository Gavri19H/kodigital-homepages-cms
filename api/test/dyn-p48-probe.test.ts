import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { closeBrowser, openTill, type Order, type Till } from "./helpers/dyn-t21-till";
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
it("late: the plans with the line appear after Pay", async () => {
  g.P48 = { noFirst: true, hide: true };
  const t = await open({ picked: "A", apart: true });
  try {
    await t.firstPayable();
    const before = reads(t).length, from = t.moments.length;
    await t.page.evaluate(() => { (globalThis as any).p48done.hidden = false; }); // eslint-disable-line
    await t.until("the line", m => m.payable && !!m.line, from);
    await t.untouched();
    process.stdout.write("\nP48 before " + before + "\n");
    expect(before).toBe(0); expect(lines(t)).toEqual(["", R]); expect(t.preparations()).toBe(2); expect(reads(t).length).toBe(1);
  } finally { tell("late", t); }
}, M);
