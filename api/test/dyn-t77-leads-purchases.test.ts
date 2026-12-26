import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSales } from "./helpers/t56-sales";
import { leadEditor, paidVisit } from "./helpers/t77-pages";

let sales: Awaited<ReturnType<typeof startSales>>;
beforeAll(async () => { sales = await startSales(); }, 60_000);
afterAll(async () => { await sales?.close(); }, 60_000);

describe("T77.1 · Show when on a lead question", () => {
  for (const [row, screen, field, reason] of [
    [1, "Details", "Score", /calculation/i],
    [2, "Welcome", "Sale", /timer/i],
  ] as const) {
    it(`${row} · ${screen} Email ruled by ${field} blocks first publish and explains why`, async () => {
      const editor = await leadEditor(sales);
      const q = await editor.quote(screen);
      await q.rule(field);
      const result = await q.publish(true);
      expect.soft(result.enabled, JSON.stringify(result)).toBe(false);
      const reasons = result.blockers.filter(text => reason.test(text));
      expect(reasons, JSON.stringify(result)).toHaveLength(1);
      expect(reasons[0]).toMatch(/lead|email|question|answer|mapped/i);
      expect(reasons[0]).not.toMatch(/[.!?]\s+\S/);
    }, 60_000);
  }

  it("3 · removing Score from Email restores first publish", async () => {
    const q = await (await leadEditor(sales)).quote("Details");
    await q.rule("Score");
    await q.rule("Remove");
    expect(await q.publish(true)).toMatchObject({ enabled: true, blockers: [] });
  }, 60_000);

  it("4 · with no auction the mapped Email may depend on Score", async () => {
    const q = await (await leadEditor(sales)).quote("Details");
    await q.rule("Score");
    await q.noAuction();
    expect(await q.publish(true)).toMatchObject({ enabled: true, blockers: [] });
  }, 60_000);

  it("5 · live and previously live quotes only warn about Score", async () => {
    const editor = await leadEditor(sales);
    const live = await editor.quote("Details");
    const off = await editor.quote("Details");
    for (const q of [live, off]) expect(await q.publish(true)).toMatchObject({ enabled: true, blockers: [] });
    await new Promise(resolve => setTimeout(resolve, 2000));
    expect((await off.publish(false)).enabled).toBe(false);
    for (const q of [live, off]) await q.rule("Score");
    for (const [q, enabled] of [[live, true], [off, false]] as const) {
      const result = await q.inspect();
      expect.soft(result).toMatchObject({ enabled, blockers: [] });
      expect.soft(result.warnings).toContainEqual(expect.stringMatching(/score|calculation/i));
    }
  }, 120_000);
});

type Visit = Awaited<ReturnType<typeof paidVisit>>;
function verified(visit: Visit, purchases = visit.purchases()) {
  expect(purchases).toEqual([expect.objectContaining({
    event_id: visit.id,
    custom_data: expect.objectContaining({
      transaction_id: visit.id, value: 24.99, actual_amount: 24.99, currency: "USD",
    }),
  })]);
}

describe("T77.2 · Facebook server Purchase", () => {
  it("1 · an unused subscription throughout the request buys nothing", async () => {
    const visit = await paidVisit(sales);
    await visit.replay(visit.replaceId("sub_unused77"));
    expect(visit.purchases()).toEqual([]);
  }, 60_000);

  it("2 · an invented envelope ID cannot claim the real purchase", async () => {
    const visit = await paidVisit(sales);
    const changed = structuredClone(visit.original);
    changed.envelope.event_id = "sub_unused77";
    await visit.replay(changed);
    expect.soft(visit.purchases().map(p => p.event_id)).not.toContain("sub_unused77");
    await visit.replay(visit.original);
    verified(visit);
  }, 60_000);

  describe("the same charge and the same intercepted POST", () => {
    let visit: Visit, first: ReturnType<Visit["purchases"]>;
    beforeAll(async () => {
      visit = await paidVisit(sales);
      const changed = structuredClone(visit.original);
      changed.values["ready:m_amount"] = 99;
      await visit.replay(changed);
      first = visit.purchases();
    }, 60_000);

    it("3 · correct 99 to the charge", () => verified(visit, first));

    it("4 · replaying the original leaves one verified Purchase", async () => {
      await visit.replay(visit.original);
      expect(visit.purchases()).toEqual(first);
      verified(visit);
    }, 30_000);
  });

  it("5 · concurrent originals with unknown first purchase status reach Shop once per channel", async () => {
    const visit = await paidVisit(sales);
    await Promise.all([visit.replay(visit.original), visit.replay(visit.original)]);
    expect(visit.browserIds).toEqual([visit.id]);
    expect(visit.purchases().map(p => p.event_id)).toEqual([visit.id]);
  }, 60_000);

  it("6 · an existing subscription stopped before card confirmation buys nothing", async () => {
    const visit = await paidVisit(sales);
    const unpaid = await visit.stopBeforeConfirmation();
    await visit.replay(visit.replaceId(unpaid));
    expect(visit.purchases()).toEqual([]);
  }, 60_000);
});
