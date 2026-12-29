// T344.1: a corrected product offer saves after a refused repeat. Two windows of one offer, the real editor and the real store.
import { afterEach, describe, expect, it } from "vitest";
import { B, appId, field, fold } from "./helpers/dyn-t242-offer";
import { LINE, LOST, PLACES, SAVED, copy, planA, standing, storedWrong, typedWrong, type Whole } from "./helpers/dyn-t278";
import { REFUSED, openWire, priceA, save, setPriceA, type Wire } from "./helpers/dyn-t344-offer";
import { designOffer, plantEight } from "./helpers/dyn-t344-design";

const LONG = 190_000;
describe.each([390, 1280] as const)("%ipx", width => {
  let w: Wire | undefined;
  afterEach(async () => { const unknown = [...(w?.two.shop.unknown ?? [])]; await w?.two.close(); w = undefined; expect(unknown, "unexpected requests").toEqual([]); }, 60_000);
  const price = (o: Whole, cents: number) => { const n = copy(o); n.products[0].regular_cents = cents; return n; };
  const canSave = async (what: string, words: string, shown: string) => {
    const s = await standing(w!.page);
    expect({ on: s.on, dot: s.dot, conflict: s.count, price: await priceA(w!.page) }, `${what}: ${words}`).toEqual({ on: true, dot: 1, conflict: 0, price: shown });
  };
  /** Line 1: 19.99 is stored, its answer lost. */
  async function lose() {
    w = await openWire(width); const before = await w.two.stored();
    await setPriceA(w.page, "19.99"); w.two.loseNext();
    expect(await save(w.page, LOST), "the lost Save").toBe("");
    expect(storedWrong(await w.two.stored(), price(before, 1999)), "the lost Save is stored").toEqual([]);
    return before;
  }
  /** Line 2: 18.99 typed, the repeat of the lost Save refused. */
  async function refuse(typed = "18.99") {
    if (typed) await setPriceA(w!.page, typed);
    w!.refuseNext(); const from = w!.sent.length;
    expect(await save(w!.page, REFUSED), "the refused repeat").toBe("");
    const [first, again] = [w!.sent[from - 1]!, w!.sent[from]!];
    expect(w!.sent.length - from, "one press, one request").toBe(1);
    expect([again.body === first.body, again.match], "the lost Save is repeated unchanged").toEqual([true, first.match]);
  }

  it("T344.1 line 1 the answer is lost after the price is stored", async () => { await lose(); await canSave("line 1", LOST, "19.99"); }, LONG);

  it("T344.1 line 2 the repeat is refused: the third price stays and Save can be pressed", async () => {
    await lose(); await refuse(); await canSave("line 2", REFUSED, "18.99");
  }, LONG);

  it("T344.1 line 3 Save again stores the third price", async () => {
    const before = await lose(); await refuse();
    expect(await save(w!.page, SAVED), "Save again").toBe("");
    const s = await standing(w!.page); expect([s.dot, s.count, s.lost], "no dot, no refusal").toEqual([0, 0, false]);
    expect(storedWrong(await w!.two.stored(), price(before, 1899)), "stored").toEqual([]);
    await w!.two.reload(); expect(await priceA(w!.page), "after the reload").toBe("18.99");
  }, LONG);

  it("T344.1 line 4 a real second window saved another name: refused, nothing overwritten", async () => {
    const before = await lose(); await refuse();
    const other = (await w!.two.shop.offerEditor("stripe")).page;
    await field(other, "Offer name").fill("There"); expect(await save(other, SAVED), "the second window").toBe("");
    const want = price(before, 1999); want.name = "There";
    for (const press of ["first", "second"]) {
      expect(await save(w!.page, LINE), press + " press after it").toBe("");
      expect(storedWrong(await w!.two.stored(), want), press + " press, stored").toEqual([]);
      expect(await priceA(w!.page), press + " press, typed").toBe("18.99");
    }
  }, LONG);

  it("T344.1 line 3 a lost Save that was never stored: refused repeat, then the third price is stored", async () => {
    w = await openWire(width); const before = await w.two.stored();
    await setPriceA(w.page, "19.99"); w.offline(true); expect(await save(w.page, LOST), "never arrived").toBe(""); w.offline(false);
    expect(storedWrong(await w.two.stored(), before), "nothing stored").toEqual([]);
    await refuse(); expect(await save(w.page, SAVED), "Save again").toBe("");
    expect(storedWrong(await w.two.stored(), price(before, 1899)), "stored").toEqual([]);
  }, LONG);

  it("T344.1 line 3 no connection at all after the refused repeat, then back", async () => {
    const before = await lose(); await refuse();
    w!.offline(true); expect(await save(w!.page, LOST), "no connection").toBe(""); await canSave("no connection", LOST, "18.99"); w!.offline(false);
    expect(await save(w!.page, SAVED), "the connection is back").toBe("");
    expect(storedWrong(await w!.two.stored(), price(before, 1899)), "stored").toEqual([]);
  }, LONG);

  it("T344.1 line 3 pressed twice at once stores it once", async () => {
    const before = await lose(); await refuse(); const from = w!.sent.length, answered = w!.two.asked.length;
    expect(await save(w!.page, SAVED, 2), "Save pressed twice").toBe("");
    // T327.1: the lost Save advanced the revision. Only the identical retry
    // with the fresh tag can write the corrected price.
    const sent = w!.sent.slice(from), replies = w!.two.asked.slice(answered);
    expect(replies.filter(r => r.status === 200).length, "successful writes of the two presses").toBe(1);
    expect(replies.map(r => r.status), "revision check then one Save").toEqual([412, 200]);
    expect(sent.map(r => r.how)).toEqual(["passed", "passed"]);
    expect(sent[0]!.match).toBe(w!.sent[from - 1]!.match);
    expect(sent[1]!.match).toBeTruthy();
    expect(sent[1]!.match).not.toBe(sent[0]!.match);
    expect(sent[1]!.body).toBe(sent[0]!.body);
    expect(storedWrong(await w!.two.stored(), price(before, 1899)), "stored").toEqual([]);
  }, LONG);

  it("T344.1 leave alone 1 an ID emptied after the lost Save is empty in the store", async () => {
    w = await openWire(width); const before = await w.two.stored();
    await fold(planA(w.page), true); await appId(planA(w.page)).fill(B); w.two.loseNext();
    expect(await save(w.page, LOST), "the lost Save").toBe(""); expect((await w.two.stored()).products[0].app_plan_id, "stored by the lost Save").toBe(B);
    await fold(planA(w.page), true); await appId(planA(w.page)).fill(""); await refuse("");
    expect(await save(w.page, SAVED), "Save again").toBe("");
    const now = await w.two.stored(); expect(now.products[0].app_plan_id ?? "", "the emptied ID in the store").toBe("");
    const rest = (o: Whole) => { const n = copy(o); delete n.products[0].app_plan_id; return n; };
    expect(storedWrong(rest(now), rest(before)), "the rest").toEqual([]);
  }, LONG);

  it("T344.1 leave alone 2 a plan added in the lost Save stands once", async () => {
    w = await openWire(width); const before = await w.two.stored(), plan = PLACES.find(p => p.key === "c")!;
    await plan.type(w.page); w.two.loseNext(); expect(await save(w.page, LOST), "the lost Save").toBe("");
    const kept = (await w.two.stored()).products.find((p: Whole) => p.name === "Plan Here"); expect(kept?.key, "the plan is stored").toBeTruthy();
    await refuse(); expect(await save(w.page, SAVED), "Save again").toBe("");
    const now = await w.two.stored(); expect(storedWrong(now, price(before, 1899), { planHere: true }), "stored").toEqual([]);
    const same = now.products.find((p: Whole) => p.name === "Plan Here"); expect([same.key, same.id], "the same plan").toEqual([kept.key, kept.id]);
    expect(typedWrong(await plan.typed(w.page), plan.want), "the plan on the page").toEqual([]);
  }, LONG);

  it("T344.1 leave alone 3 a window really out of date is refused and overwrites nothing", async () => {
    w = await openWire(width); const want = await w.two.store(o => { o.name = "There"; }, "another window");
    await setPriceA(w.page, "19.99");
    for (const press of ["first", "second"]) { expect(await save(w.page, LINE), press + " press").toBe(""); expect(storedWrong(await w.two.stored(), want), press + " press, stored").toEqual([]); }
    expect(await priceA(w.page), "typed").toBe("19.99");
  }, LONG);

  it("T344.1 design offer-plans and offer-prices", async () => { w = await openWire(width); expect(await designOffer(w.page, width)).toEqual([]); }, LONG);
  if (width === 1280) it("T344.1 design planted faults of the eight rules on offer-plans", async () => { w = await openWire(width); expect(await plantEight(w.page), "faults the reading did not notice").toEqual([]); }, LONG);
});
